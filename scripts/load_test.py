"""Public WebSocket load test for Krikbuzz Live (M7 repair).

What it proves
--------------
1. Live fan-out: N clients (default 50) all connect, drain replay, pass an all-clients-ready
   barrier, then observe ONE shared sequence window [start_seq, end_seq] while all remain
   connected. Each client records its own ordered sequence list, duplicates, gaps and
   receive timestamps. The persisted PostgreSQL sequences for the window are compared with
   every client's set. Any worker loss, missing first/last event, mismatch, duplicate,
   ordering error, empty sample or live delay above 1 s fails the run.
2. Reconnect replay: R clients (default 10) are dropped for long enough to miss multiple
   balls, then reconnect with since=<last applied seq>. Every missed ball must arrive as
   replay before replay_complete, in order and with no gap; replay messages are NOT counted
   as live latency. Live delivery resumes after replay_complete.

Timestamp method and clock skew
-------------------------------
- Server stamp: ball["published_at"] is UTC (ISO-8601, millisecond precision) written in
  game.py immediately before the in-process hub publishes the ball, after DB commit.
- Client stamp: time.time() on this machine at the moment ws.recv() returns the ball.
- Latency = client receive time - published_at. On localhost both clocks are the same host,
  so skew is ~0. For a remote target, the script estimates HTTP Date-header skew once and
  records it in the report; the latency check assumes the target is NTP-synced.

Usage
-----
  python scripts/load_test.py --base http://127.0.0.1:8011 --clients 50 --target-balls 25 \
      --json-out reports/load_report.json --reconnect-out reports/reconnect_report.json

Requires: pip install httpx websockets
"""
from __future__ import annotations

import argparse
import asyncio
import json
import math
import os
import statistics
import sys
import time
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from urllib.parse import urlparse

import httpx
import websockets


def parse_ts(value: str) -> float:
    if "." in value:
        return datetime.strptime(value, "%Y-%m-%dT%H:%M:%S.%fZ").replace(tzinfo=timezone.utc).timestamp()
    return datetime.strptime(value, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc).timestamp()


def pct(sorted_ms: list[float], p: float) -> float | None:
    if not sorted_ms:
        return None
    idx = max(0, min(len(sorted_ms) - 1, math.ceil(p / 100.0 * len(sorted_ms)) - 1))
    return round(sorted_ms[idx], 1)


def latency_summary(latencies_s: list[float]) -> dict:
    ms = sorted(v * 1000.0 for v in latencies_s)
    return {
        "samples": len(ms),
        "p50": pct(ms, 50),
        "p95": pct(ms, 95),
        "max": round(ms[-1], 1) if ms else None,
        "over_1s": sum(1 for v in ms if v > 1000.0),
    }


async def fetch_snapshot(http: httpx.AsyncClient, match_id: str) -> dict:
    r = await http.get(f"/api/matches/{match_id}")
    r.raise_for_status()
    return r.json()


async def fetch_persisted_seqs(http: httpx.AsyncClient, match_id: str, since: int) -> list[int]:
    r = await http.get(f"/api/matches/{match_id}/balls", params={"since": since})
    r.raise_for_status()
    return sorted(int(b["seq"]) for b in r.json()["balls"])


def ws_url(ws_base: str, match_id: str, since: int) -> str:
    return f"{ws_base}/ws?matchId={match_id}&since={since}"


# ----------------------------------------------------------------- live fan-out


async def live_client(
    cid: int,
    ws_base: str,
    match_id: str,
    initial_since: int,
    ctx: dict,
    res: dict,
) -> None:
    try:
        async with websockets.connect(ws_url(ws_base, match_id, initial_since), open_timeout=10, ping_interval=20) as ws:
            in_replay = True
            while in_replay:
                msg = json.loads(await asyncio.wait_for(ws.recv(), timeout=10))
                if msg.get("type") == "replay_complete":
                    in_replay = False
            res["replay_complete"] = True
            ctx["ready"] += 1
            if ctx["ready"] == ctx["total"]:
                ctx["ready_evt"].set()
            await asyncio.wait_for(ctx["go_evt"].wait(), timeout=30)
            res["connected"] = True
            start_seq = ctx["start_seq"]
            seen: set[int] = set()
            while not ctx["stop_evt"].is_set():
                try:
                    raw = await asyncio.wait_for(ws.recv(), timeout=1.0)
                except asyncio.TimeoutError:
                    continue
                recv = time.time()
                msg = json.loads(raw)
                if msg.get("type") != "ball":
                    continue
                seq = int(msg["seq"])
                if seq < start_seq:
                    continue  # arrived before the shared window started
                end_seq = ctx.get("end_seq")
                if end_seq is not None and seq > end_seq:
                    continue  # after the shared window closed; still connected, not counted
                if seq in seen:
                    res["duplicates"] += 1
                    continue
                if res["seqs"] and seq < res["seqs"][-1]:
                    res["order_errors"] += 1
                    continue
                seen.add(seq)
                res["seqs"].append(seq)
                if res["first_seq"] is None:
                    res["first_seq"] = seq
                    res["first_arrival"] = recv
                res["last_seq"] = seq
                res["last_arrival"] = recv
                if msg.get("published_at"):
                    res["latencies"].append(recv - parse_ts(msg["published_at"]))
                else:
                    res["missing_published_at"] += 1
            res["clean_exit"] = True
    except Exception as exc:  # noqa: BLE001
        res["error"] = f"{type(exc).__name__}: {exc}"
        res["worker_lost"] = True
        ctx["lost"] += 1


async def run_live_phase(http: httpx.AsyncClient, base: str, ws_base: str, match_id: str, clients: int, target_balls: int, drain_timeout: float) -> dict:
    ctx = {
        "total": clients,
        "ready": 0,
        "lost": 0,
        "ready_evt": asyncio.Event(),
        "go_evt": asyncio.Event(),
        "stop_evt": asyncio.Event(),
        "start_seq": None,
        "end_seq": None,
    }
    initial = await fetch_snapshot(http, match_id)
    initial_since = int(initial["last_seq"])
    results = [
        {
            "client": cid,
            "connected": False,
            "replay_complete": False,
            "clean_exit": False,
            "worker_lost": False,
            "error": None,
            "seqs": [],
            "duplicates": 0,
            "order_errors": 0,
            "missing_published_at": 0,
            "latencies": [],
            "first_seq": None,
            "last_seq": None,
            "first_arrival": None,
            "last_arrival": None,
        }
        for cid in range(clients)
    ]
    tasks = [asyncio.create_task(live_client(cid, ws_base, match_id, initial_since, ctx, results[cid])) for cid in range(clients)]
    failures: list[str] = []

    try:
        await asyncio.wait_for(ctx["ready_evt"].wait(), timeout=25)
    except asyncio.TimeoutError:
        failures.append(f"not_all_clients_ready: {ctx['ready']}/{clients}")

    if not failures:
        # Shared window starts after every client is ready and connected.
        snap = await fetch_snapshot(http, match_id)
        start_seq = int(snap["last_seq"]) + 1
        ctx["start_seq"] = start_seq
        ctx["go_evt"].set()
        wait_deadline = time.time() + max(45.0, target_balls * 4.0)
        reached = False
        while time.time() < wait_deadline:
            await asyncio.sleep(0.1)
            if ctx["lost"] > 0:
                failures.append("client_lost_during_window")
                break
            snap = await fetch_snapshot(http, match_id)
            if int(snap["last_seq"]) >= start_seq + target_balls - 1:
                reached = True
                break
        if not reached and not failures:
            failures.append(f"timeout_waiting_for_target_balls: start_seq={start_seq} last_seq={snap['last_seq']}")

        # Fix the shared end sequence while all clients are still connected.
        snap_end = await fetch_snapshot(http, match_id)
        end_seq = int(snap_end["last_seq"])
        ctx["end_seq"] = end_seq if end_seq >= start_seq else None

        # Bounded drain: give clients time to receive up to end_seq.
        drain_deadline = time.time() + drain_timeout
        while time.time() < drain_deadline:
            if all(r["last_seq"] is not None and r["last_seq"] >= (ctx["end_seq"] or -1) for r in results):
                break
            await asyncio.sleep(0.05)

    ctx["stop_evt"].set()
    ctx["go_evt"].set()  # release any waiter before gather
    await asyncio.gather(*tasks, return_exceptions=True)

    start_seq = ctx["start_seq"]
    end_seq = ctx["end_seq"]
    all_latencies: list[float] = []
    first_arrivals: list[float] = []
    last_arrivals: list[float] = []
    persisted: list[int] = []
    expected: list[int] = []

    if start_seq is not None and end_seq is not None:
        persisted = [s for s in await fetch_persisted_seqs(http, match_id, start_seq - 1) if s <= end_seq]
        expected = list(range(start_seq, end_seq + 1))
        if persisted != expected:
            failures.append(f"persisted_window_not_dense: persisted={len(persisted)} expected={len(expected)}")

    for r in results:
        if r["worker_lost"] or r["error"]:
            failures.append(f"client_{r['client']}_worker_lost: {r['error']}")
            continue
        if not r["connected"] or not r["clean_exit"]:
            failures.append(f"client_{r['client']}_not_connected_through_window")
        if len(r["latencies"]) == 0:
            failures.append(f"client_{r['client']}_no_samples")
        if r["first_seq"] != start_seq:
            failures.append(f"client_{r['client']}_missing_first: got {r['first_seq']} expected {start_seq}")
        if r["last_seq"] != end_seq:
            failures.append(f"client_{r['client']}_missing_last: got {r['last_seq']} expected {end_seq}")
        if r["seqs"] != expected:
            missing = sorted(set(expected) - set(r["seqs"]))[:5]
            extra = sorted(set(r["seqs"]) - set(expected))[:5]
            failures.append(f"client_{r['client']}_set_mismatch: missing={missing} extra={extra}")
        if r["duplicates"]:
            failures.append(f"client_{r['client']}_duplicates={r['duplicates']}")
        if r["order_errors"]:
            failures.append(f"client_{r['client']}_order_errors={r['order_errors']}")
        if r["missing_published_at"]:
            failures.append(f"client_{r['client']}_missing_published_at={r['missing_published_at']}")
        all_latencies.extend(r["latencies"])
        if r["first_arrival"] is not None and r["last_arrival"] is not None:
            first_arrivals.append(r["first_arrival"])
            last_arrivals.append(r["last_arrival"])
        r["latencies"] = []

    lat = latency_summary(all_latencies)
    if lat["samples"] == 0:
        failures.append("no_latency_samples")
    if lat["over_1s"]:
        failures.append(f"live_delay_over_1s: {lat['over_1s']} samples, max={lat['max']}ms")
    if expected and len(expected) < 20:
        failures.append(f"fewer_than_20_live_deliveries: {len(expected)}")

    report = {
        "scenario": "live_fanout",
        "pass": not failures,
        "failures": failures,
        "clients": clients,
        "window": {
            "start_seq": start_seq,
            "end_seq": end_seq,
            "balls_emitted": len(expected),
            "expected_deliveries": len(expected) * clients if expected else 0,
            "observed_deliveries": sum(len(r["seqs"]) for r in results),
        },
        "per_client": [
            {
                "client": r["client"],
                "connected_through_window": r["connected"] and r["clean_exit"] and not r["worker_lost"],
                "first_seq": r["first_seq"],
                "last_seq": r["last_seq"],
                "count": len(r["seqs"]),
                "duplicates": r["duplicates"],
                "order_errors": r["order_errors"],
                "set_matches_persisted": r["seqs"] == expected and bool(expected),
            }
            for r in results
        ],
        "persisted_seq_count": len(persisted),
        "latency_ms": lat,
        "latency_method": {
            "server_stamp": "ball.published_at (UTC, ms precision) stamped in game.py just before hub publish",
            "client_stamp": "time.time() at ws.recv() return on the test machine",
            "formula": "client_receive_time - published_at",
            "clock_skew_assumption": "Same host/NTP-synced clocks; HTTP Date skew estimate is in clock_skew_estimate_ms",
        },
        "clock_skew_estimate_ms": None,
        "all_clients_connected_during_window": all(r["connected_through_window"] for r in results) if "connected_through_window" in (results[0] if results else {}) else all(r["connected"] and r["clean_exit"] for r in results),
        "duration_span_s": round(max(last_arrivals) - min(first_arrivals), 3) if first_arrivals and last_arrivals else None,
    }
    return report


# ------------------------------------------------------------- reconnect replay


async def reconnect_client(cid: int, ws_base: str, match_id: str, initial_since: int, ctx: dict, res: dict) -> None:
    try:
        # Phase 1: connected, learning initial_since (pre-drop).
        async with websockets.connect(ws_url(ws_base, match_id, initial_since), open_timeout=10, ping_interval=20) as ws:
            in_replay = True
            last = initial_since
            while in_replay:
                msg = json.loads(await asyncio.wait_for(ws.recv(), timeout=10))
                if msg.get("type") == "replay_complete":
                    in_replay = False
                elif msg.get("type") == "ball":
                    last = max(last, int(msg["seq"]))
            res["connected"] = True
            ctx["ready"] += 1
            if ctx["ready"] == ctx["total"]:
                ctx["ready_evt"].set()
            while not ctx["drop_evt"].is_set():
                try:
                    msg = json.loads(await asyncio.wait_for(ws.recv(), timeout=0.5))
                except asyncio.TimeoutError:
                    continue
                if msg.get("type") == "ball":
                    last = max(last, int(msg["seq"]))
        # Simulated drop: socket is now closed and balls are being missed.
        res["dropped_at_seq"] = last
        ctx["dropped"] += 1
        if ctx["dropped"] == ctx["total"]:
            ctx["dropped_evt"].set()
        await asyncio.wait_for(ctx["reconnect_evt"].wait(), timeout=60)

        # Phase 2: reconnect with since=last applied seq. Everything up to replay_complete is replay.
        async with websockets.connect(ws_url(ws_base, match_id, last), open_timeout=10, ping_interval=20) as ws:
            res["reconnected"] = True
            in_replay = True
            while in_replay:
                msg = json.loads(await asyncio.wait_for(ws.recv(), timeout=10))
                if msg.get("type") == "replay_complete":
                    in_replay = False
                    res["replay_complete"] = True
                    ctx["replayed"] += 1
                    if ctx["replayed"] == ctx["total"]:
                        ctx["replayed_evt"].set()
                elif msg.get("type") == "ball":
                    seq = int(msg["seq"])
                    if seq <= last:
                        res["duplicates"] += 1
                        continue
                    expected_next = (res["replay"][-1] if res["replay"] else res["dropped_at_seq"]) + 1
                    if seq != expected_next:
                        res["gaps"] += 1
                    res["replay"].append(seq)
                    last = seq
            # Phase 3: live deliveries after replay_complete (latency counted here only).
            while not ctx["stop_evt"].is_set():
                try:
                    raw = await asyncio.wait_for(ws.recv(), timeout=1.0)
                except asyncio.TimeoutError:
                    continue
                recv = time.time()
                msg = json.loads(raw)
                if msg.get("type") != "ball":
                    continue
                seq = int(msg["seq"])
                if seq <= last:
                    res["duplicates"] += 1
                    continue
                expected_next = (res["live"][-1] if res["live"] else (res["replay"][-1] if res["replay"] else res["dropped_at_seq"])) + 1
                if seq != expected_next:
                    res["gaps"] += 1
                res["live"].append(seq)
                if msg.get("published_at"):
                    res["live_latencies"].append(recv - parse_ts(msg["published_at"]))
                else:
                    res["missing_published_at"] += 1
                last = seq
            res["final_seq"] = last
            res["clean_exit"] = True
    except Exception as exc:  # noqa: BLE001
        res["error"] = f"{type(exc).__name__}: {exc}"


async def run_reconnect_phase(
    http: httpx.AsyncClient, ws_base: str, match_id: str, clients: int, miss_balls: int, live_after: int = 3, timeout: float = 45.0
) -> dict:
    ctx = {
        "total": clients,
        "ready": 0,
        "dropped": 0,
        "replayed": 0,
        "ready_evt": asyncio.Event(),
        "drop_evt": asyncio.Event(),
        "dropped_evt": asyncio.Event(),
        "reconnect_evt": asyncio.Event(),
        "replayed_evt": asyncio.Event(),
        "stop_evt": asyncio.Event(),
    }
    initial = await fetch_snapshot(http, match_id)
    initial_since = int(initial["last_seq"])
    results = [
        {
            "client": cid,
            "connected": False,
            "reconnected": False,
            "replay_complete": False,
            "clean_exit": False,
            "error": None,
            "dropped_at_seq": None,
            "replay": [],
            "live": [],
            "live_latencies": [],
            "gaps": 0,
            "duplicates": 0,
            "missing_published_at": 0,
            "final_seq": None,
        }
        for cid in range(clients)
    ]
    tasks = [asyncio.create_task(reconnect_client(cid, ws_base, match_id, initial_since, ctx, results[cid])) for cid in range(clients)]
    failures: list[str] = []
    missed_observed = 0
    try:
        await asyncio.wait_for(ctx["ready_evt"].wait(), timeout=25)
        await asyncio.sleep(0.4)  # let a few balls flow before dropping
        ctx["drop_evt"].set()
        await asyncio.wait_for(ctx["dropped_evt"].wait(), timeout=15)
        await asyncio.sleep(0.2)  # sockets fully closed, balls now being missed
        max_dropped = max((r["dropped_at_seq"] or 0) for r in results)
        deadline = time.time() + timeout
        target = max_dropped + miss_balls
        snap = initial
        while time.time() < deadline:
            await asyncio.sleep(0.1)
            snap = await fetch_snapshot(http, match_id)
            if int(snap["last_seq"]) >= target:
                break
        missed_observed = int(snap["last_seq"]) - max_dropped
        if missed_observed < miss_balls:
            failures.append(f"not_enough_missed_balls: {missed_observed} < {miss_balls}")
        ctx["reconnect_evt"].set()
        await asyncio.wait_for(ctx["replayed_evt"].wait(), timeout=timeout)

        # Keep clients on for a few live balls after replay; all clients stay connected.
        replay_end = max((r["replay"][-1] if r["replay"] else (r["dropped_at_seq"] or 0)) for r in results)
        target_live = replay_end + live_after
        deadline = time.time() + timeout
        while time.time() < deadline:
            await asyncio.sleep(0.1)
            if all(len(r["live"]) >= live_after for r in results):
                break
            snap = await fetch_snapshot(http, match_id)
            if int(snap["last_seq"]) >= target_live and all(len(r["live"]) >= 1 for r in results):
                break
        ctx["stop_evt"].set()
    except asyncio.TimeoutError:
        failures.append("reconnect_phase_timeout")
        ctx["stop_evt"].set()
        ctx["reconnect_evt"].set()
    await asyncio.gather(*tasks, return_exceptions=True)

    all_live_latencies: list[float] = []
    min_dropped = min((r["dropped_at_seq"] if r["dropped_at_seq"] is not None else initial_since) for r in results)
    persisted = await fetch_persisted_seqs(http, match_id, min_dropped)
    persisted_set = set(persisted)
    for r in results:
        cid = r["client"]
        if r["error"]:
            failures.append(f"client_{cid}_error: {r['error']}")
            continue
        if not (r["connected"] and r["reconnected"] and r["replay_complete"] and r["clean_exit"]):
            failures.append(f"client_{cid}_incomplete_lifecycle")
        if r["gaps"]:
            failures.append(f"client_{cid}_gaps={r['gaps']}")
        if r["duplicates"]:
            failures.append(f"client_{cid}_duplicates={r['duplicates']}")
        if r["missing_published_at"]:
            failures.append(f"client_{cid}_missing_published_at={r['missing_published_at']}")
        if not r["replay"]:
            failures.append(f"client_{cid}_no_replay_before_live")
        else:
            if r["replay"][0] != r["dropped_at_seq"] + 1:
                failures.append(f"client_{cid}_replay_start: {r['replay'][0]} != {r['dropped_at_seq'] + 1}")
            if r["live"] and r["live"][0] != r["replay"][-1] + 1:
                failures.append(f"client_{cid}_replay_to_live_gap: replay_end={r['replay'][-1]} live_start={r['live'][0]}")
        if not r["live"]:
            failures.append(f"client_{cid}_no_live_after_replay")
        combined = r["replay"] + r["live"]
        if r["dropped_at_seq"] is not None and combined:
            expected_range = list(range(r["dropped_at_seq"] + 1, combined[-1] + 1))
            if combined != expected_range:
                failures.append(f"client_{cid}_combined_not_contiguous: got {len(combined)} expected {len(expected_range)}")
            if not set(combined).issubset(persisted_set):
                failures.append(f"client_{cid}_replay_not_in_persisted_db")
        all_live_latencies.extend(r["live_latencies"])
        r["live_latencies"] = []

    lat = latency_summary(all_live_latencies)
    if lat["samples"] == 0:
        failures.append("no_live_latency_samples_after_replay")
    if lat["over_1s"]:
        failures.append(f"live_delay_over_1s: {lat['over_1s']} samples, max={lat['max']}ms")

    replay_report = {
        "scenario": "reconnect_replay",
        "pass": not failures,
        "failures": failures,
        "clients": clients,
        "missed_balls_requested": miss_balls,
        "missed_balls_observed": missed_observed,
        "replay_messages": sum(len(r["replay"]) for r in results),
        "live_messages_after_replay": sum(len(r["live"]) for r in results),
        "replay_counted_as_live_latency": False,
        "persisted_seq_coverage": {
            "from_seq": min_dropped,
            "to_seq": max((r["final_seq"] or min_dropped) for r in results),
            "persisted_rows_in_range": len(persisted),
        },
        "per_client": [
            {
                "client": r["client"],
                "dropped_at_seq": r["dropped_at_seq"],
                "replay_first": r["replay"][0] if r["replay"] else None,
                "replay_last": r["replay"][-1] if r["replay"] else None,
                "replay_count": len(r["replay"]),
                "live_first": r["live"][0] if r["live"] else None,
                "live_count": len(r["live"]),
                "gaps": r["gaps"],
                "duplicates": r["duplicates"],
            }
            for r in results
        ],
        "live_latency_ms_after_replay": lat,
    }
    return replay_report


async def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--base", default="http://127.0.0.1:8011")
    parser.add_argument("--ws-url", default="")
    parser.add_argument("--match-id", default="demo")
    parser.add_argument("--clients", type=int, default=50)
    parser.add_argument("--target-balls", type=int, default=25, help="shared live window size (>=20 required)")
    parser.add_argument("--drain-timeout", type=float, default=8.0)
    parser.add_argument("--reconnect-clients", type=int, default=10)
    parser.add_argument("--reconnect-miss", type=int, default=4)
    parser.add_argument("--skip-reconnect", action="store_true")
    parser.add_argument("--json-out", default="")
    parser.add_argument("--reconnect-out", default="")
    args = parser.parse_args()

    base = args.base.rstrip("/")
    if args.ws_url:
        ws_base = args.ws_url.rstrip("/")
    else:
        parsed = urlparse(base)
        ws_base = f"{'wss' if parsed.scheme == 'https' else 'ws'}://{parsed.netloc}"

    async with httpx.AsyncClient(base_url=base, timeout=10) as http:
        r = await http.get("/api/health")
        r.raise_for_status()
        if r.json() != {"status": "ok"}:
            raise SystemExit("health check failed")
        # HTTP Date-header skew estimate (1 second resolution): remote/laptop offset indicator.
        date_header = r.headers.get("date")
        skew_ms = None
        if date_header:
            try:
                skew_ms = round((time.time() - parsedate_to_datetime(date_header).timestamp()) * 1000.0)
            except Exception:
                skew_ms = None

        print(f"live fan-out: base={base} ws={ws_base} clients={args.clients} target_balls={args.target_balls}", flush=True)
        live_report = await run_live_phase(http, base, ws_base, args.match_id, args.clients, args.target_balls, args.drain_timeout)
        live_report["clock_skew_estimate_ms"] = skew_ms
        live_report["generated_at"] = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        print(json.dumps(live_report, indent=2))
        if args.json_out:
            os.makedirs(os.path.dirname(os.path.abspath(args.json_out)), exist_ok=True)
            with open(args.json_out, "w", encoding="utf-8") as f:
                json.dump(live_report, f, indent=2)

        ok = bool(live_report["pass"])
        if not args.skip_reconnect:
            print(f"reconnect replay: clients={args.reconnect_clients} miss_balls={args.reconnect_miss}", flush=True)
            rec_report = await run_reconnect_phase(http, ws_base, args.match_id, args.reconnect_clients, args.reconnect_miss)
            rec_report["clock_skew_estimate_ms"] = skew_ms
            rec_report["generated_at"] = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
            print(json.dumps(rec_report, indent=2))
            if args.reconnect_out:
                os.makedirs(os.path.dirname(os.path.abspath(args.reconnect_out)), exist_ok=True)
                with open(args.reconnect_out, "w", encoding="utf-8") as f:
                    json.dump(rec_report, f, indent=2)
            ok = ok and bool(rec_report["pass"])

    print("RESULT:", "PASS" if ok else "FAIL")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
