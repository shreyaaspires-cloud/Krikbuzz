"""Public WebSocket load test: 50 clients, latency, gaps, duplicates, reconnect.

Clients run in several OS processes (default 5 x 10) so one busy asyncio event loop
does not distort the latency numbers of the server under test.

Usage:
  python scripts/load_test.py --base http://127.0.0.1:8011 --clients 50 --duration 15 --reconnect 10

Requires: pip install httpx websockets
"""
from __future__ import annotations

import argparse
import asyncio
import json
import multiprocessing as mp
import statistics
import sys
import time
from datetime import datetime, timezone
from urllib.parse import urlparse

import httpx
import websockets


def parse_ts(value: str) -> float:
    if "." in value:
        return datetime.strptime(value, "%Y-%m-%dT%H:%M:%S.%fZ").replace(tzinfo=timezone.utc).timestamp()
    return datetime.strptime(value, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc).timestamp()


class Stats:
    def __init__(self) -> None:
        self.latencies: list[float] = []
        self.balls = 0
        self.live_balls = 0
        self.replayed_balls = 0
        self.gaps = 0
        self.duplicates = 0
        self.gap_details: list[str] = []
        self.reconnects = 0

    def merge(self, other: dict) -> None:
        self.latencies.extend(other["latencies"])
        self.balls += other["balls"]
        self.live_balls += other["live_balls"]
        self.replayed_balls += other["replayed_balls"]
        self.gaps += other["gaps"]
        self.duplicates += other["duplicates"]
        self.gap_details.extend(other["gap_details"])
        self.reconnects += other["reconnects"]

    def as_dict(self) -> dict:
        return {
            "latencies": self.latencies,
            "balls": self.balls,
            "live_balls": self.live_balls,
            "replayed_balls": self.replayed_balls,
            "gaps": self.gaps,
            "duplicates": self.duplicates,
            "gap_details": self.gap_details,
            "reconnects": self.reconnects,
        }


async def client_wrapper(
    client_id: int,
    ws_base: str,
    start_seq: int,
    stop_at: float,
    stats: Stats,
    reconnect_at: float | None,
    reconnect_delay: float,
) -> None:
    """Client that replays from its last applied seq after a disconnect or a gap."""
    last = start_seq
    url = f"{ws_base}/ws?matchId=demo&since={start_seq}"
    reconnect_due = reconnect_at
    while time.monotonic() < stop_at:
        try:
            async with websockets.connect(url, open_timeout=10) as ws:
                in_replay = True
                while time.monotonic() < stop_at:
                    if reconnect_due is not None and time.monotonic() >= reconnect_due:
                        reconnect_due = None
                        stats.reconnects += 1
                        break  # simulated disconnect; reconnect below with since=last
                    try:
                        raw = await asyncio.wait_for(ws.recv(), timeout=2.0)
                    except asyncio.TimeoutError:
                        continue
                    received = time.time()
                    msg = json.loads(raw)
                    mtype = msg.get("type")
                    if mtype == "replay_complete":
                        in_replay = False
                        continue
                    if mtype != "ball":
                        continue
                    seq = int(msg["seq"])
                    if seq <= last:
                        stats.duplicates += 1
                        continue
                    if seq > last + 1:
                        stats.gaps += 1
                        stats.gap_details.append(f"client {client_id}: expected {last + 1}, got {seq}")
                    last = seq
                    stats.balls += 1
                    if in_replay:
                        stats.replayed_balls += 1
                    else:
                        stats.live_balls += 1
                        ts = msg.get("published_at") or msg["created_at"]
                        stats.latencies.append(received - parse_ts(ts))
            # Connection closed (simulated disconnect or gap): reconnect from last applied seq.
            if time.monotonic() < stop_at:
                url = f"{ws_base}/ws?matchId=demo&since={last}"
                await asyncio.sleep(reconnect_delay if reconnect_due is None else 0.05)
                if reconnect_due is not None:
                    reconnect_due = time.monotonic() + 0.07
        except Exception:
            if time.monotonic() >= stop_at:
                break
            url = f"{ws_base}/ws?matchId=demo&since={last}"
            await asyncio.sleep(0.2)


def run_worker(
    first_id: int,
    n_clients: int,
    reconnect_ids: list[int],
    ws_base: str,
    start_seq: int,
    duration: float,
    reconnect_delay: float,
    out_queue,
) -> None:
    stats = Stats()
    reconnect_set = set(reconnect_ids)

    async def run() -> None:
        lead = 0.8  # connection setup time before the measurement window
        base = time.monotonic()
        stop_at = base + lead + duration
        reconnect_at = base + lead + duration / 2.0
        tasks = [
            asyncio.create_task(
                client_wrapper(
                    first_id + i,
                    ws_base,
                    start_seq,
                    stop_at,
                    stats,
                    reconnect_at if (first_id + i) in reconnect_set and duration > 0 else None,
                    reconnect_delay,
                )
            )
            for i in range(n_clients)
        ]
        await asyncio.gather(*tasks)

    asyncio.run(run())
    out_queue.put(stats.as_dict())


async def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--base", default="http://127.0.0.1:8011")
    parser.add_argument("--ws-url", default="")
    parser.add_argument("--clients", type=int, default=50)
    parser.add_argument("--duration", type=float, default=15.0)
    parser.add_argument("--reconnect", type=int, default=10)
    parser.add_argument("--reconnect-delay", type=float, default=0.8)
    parser.add_argument("--procs", type=int, default=5, help="client processes (spread clients across CPU cores)")
    parser.add_argument("--json-out", default="")
    args = parser.parse_args()

    base = args.base.rstrip("/")
    if args.ws_url:
        ws_base = args.ws_url.rstrip("/")
    else:
        parsed = urlparse(base)
        ws_scheme = "wss" if parsed.scheme == "https" else "ws"
        ws_base = f"{ws_scheme}://{parsed.netloc}"

    procs = max(1, min(args.procs, args.clients))
    per_proc = [args.clients // procs + (1 if i < args.clients % procs else 0) for i in range(procs)]

    async with httpx.AsyncClient(base_url=base, timeout=10) as http:
        r = await http.get("/api/matches/demo")
        r.raise_for_status()
        snapshot = r.json()
        start_seq = int(snapshot["last_seq"])
        print(f"start: server last_seq={start_seq} base={base} ws={ws_base} procs={procs}", flush=True)

    ctx = mp.get_context("spawn")
    out_queue = ctx.Queue()
    processes = []
    first = 0
    for i, n in enumerate(per_proc):
        reconnect_ids = [cid for cid in range(first, first + n) if cid < args.reconnect]
        p = ctx.Process(
            target=run_worker,
            args=(first, n, reconnect_ids, ws_base, start_seq, args.duration, args.reconnect_delay, out_queue),
            daemon=True,
        )
        p.start()
        processes.append(p)
        first += n

    stats = Stats()
    for _ in range(procs):
        try:
            stats.merge(out_queue.get(timeout=args.duration + 30))
        except Exception as exc:  # pragma: no cover - defensive
            print(f"worker result missing: {exc}", file=sys.stderr)
    for p in processes:
        p.join(timeout=10)

    async with httpx.AsyncClient(base_url=base, timeout=10) as http:
        r = await http.get("/api/matches/demo")
        end_seq = int(r.json()["last_seq"])
        balls = (await http.get("/api/matches/demo/balls", params={"since": start_seq})).json()["balls"]

    emitted = [b["seq"] for b in balls if b["seq"] <= end_seq]
    dense = emitted == list(range(start_seq + 1, end_seq + 1))
    lat = sorted(stats.latencies)
    expected_live = len(emitted) * args.clients
    report = {
        "clients": args.clients,
        "client_processes": procs,
        "duration_s": args.duration,
        "start_seq": start_seq,
        "end_seq": end_seq,
        "balls_emitted": len(emitted),
        "balls_received": stats.balls,
        "live_balls": stats.live_balls,
        "replayed_balls": stats.replayed_balls,
        "reconnects": stats.reconnects,
        "delivery_ratio": round(stats.balls / max(1, expected_live), 3),
        "gaps": stats.gaps,
        "duplicates": stats.duplicates,
        "server_seq_dense": dense,
        "latency_ms": {
            "p50": round(1000 * statistics.median(lat), 1) if lat else None,
            "p95": round(1000 * lat[int(0.95 * (len(lat) - 1))], 1) if lat else None,
            "max": round(1000 * lat[-1], 1) if lat else None,
        },
        "over_1s": sum(1 for v in lat if v > 1.0),
        "gap_details": stats.gap_details[:5],
        "pass": bool(dense and stats.gaps == 0 and stats.duplicates == 0 and lat and lat[-1] < 1.0),
    }
    print(json.dumps(report, indent=2))
    if args.json_out:
        with open(args.json_out, "w", encoding="utf-8") as f:
            json.dump(report, f, indent=2)
    return 0 if report["pass"] else 1


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
