from __future__ import annotations

import asyncio
import json
import random

import pytest
import websockets
from websockets.exceptions import ConnectionClosed, InvalidStatus

from app import runtime
from app.hub import ClientConn, MatchHub
from tests.conftest import admin_token, auth_headers, signup

ROLL_DOT = 0.10
ROLL_BOUNDARY = 0.75


def set_roll(roll: float) -> None:
    rng = random.Random(1234)
    rng.random = lambda: roll  # type: ignore[method-assign]
    runtime.game.rng = rng


async def step(n: int = 1) -> None:
    for _ in range(n):
        await runtime.game.step("demo")


async def recv(ws, timeout: float = 5.0) -> dict:
    return json.loads(await asyncio.wait_for(ws.recv(), timeout=timeout))


async def recv_until(ws, predicate, timeout: float = 5.0, max_messages: int = 200) -> list[dict]:
    collected = []
    deadline = asyncio.get_event_loop().time() + timeout
    while len(collected) < max_messages:
        remaining = deadline - asyncio.get_event_loop().time()
        if remaining <= 0:
            break
        msg = await recv(ws, remaining)
        collected.append(msg)
        if predicate(msg):
            return collected
    raise AssertionError(f"condition not met; got {collected[-5:]}")


async def ws_url(server, query: str) -> str:
    _, port = server
    return f"ws://127.0.0.1:{port}/ws?{query}"


async def test_ws_replay_watermark_and_live_order(api, server):
    set_roll(ROLL_DOT)
    await step(3)
    async with websockets.connect(await ws_url(server, "matchId=demo&since=0")) as ws:
        msgs = await recv_until(ws, lambda m: m["type"] == "replay_complete")
        balls = [m for m in msgs if m["type"] == "ball"]
        assert [b["seq"] for b in balls] == [1, 2, 3]
        assert all(b["type"] == "ball" and isinstance(b["seq"], int) for b in balls)
        rc = msgs[-1]
        assert rc == {"type": "replay_complete", "lastSeq": 3}
        # Live ball arrives after replay.
        await step(1)
        ball = await recv(ws)
        while ball["type"] != "ball":
            ball = await recv(ws)
        assert ball["seq"] == 4
        snap = (await api.get("/api/matches/demo")).json()
        assert snap["last_seq"] == 4


async def test_ws_since_omitted_is_live_only(api, server):
    set_roll(ROLL_DOT)
    await step(3)
    async with websockets.connect(await ws_url(server, "matchId=demo")) as ws:
        msgs = await recv_until(ws, lambda m: m["type"] == "replay_complete")
        assert not any(m["type"] == "ball" for m in msgs)
        assert msgs[-1] == {"type": "replay_complete", "lastSeq": 3}
        await step(1)
        ball = await recv(ws)
        while ball["type"] == "presence":
            ball = await recv(ws)
        assert ball["type"] == "ball" and ball["seq"] == 4


async def test_ws_missed_balls_reconnect_no_gaps_or_duplicates(api, server):
    set_roll(ROLL_DOT)
    await step(2)
    # Client saw seq 1,2 then disconnected. Three balls happen while it is away.
    last_seen = 2
    await step(3)
    async with websockets.connect(await ws_url(server, f"matchId=demo&since={last_seen}")) as ws:
        msgs = await recv_until(ws, lambda m: m["type"] == "replay_complete")
        replay = [m["seq"] for m in msgs if m["type"] == "ball"]
        assert replay == [3, 4, 5]
        assert msgs[-1] == {"type": "replay_complete", "lastSeq": 5}
        # Continue live: seq 6, 7 with no gap and no duplicate.
        await step(2)
        seqs = []
        while len(seqs) < 2:
            m = await recv(ws)
            if m["type"] == "ball":
                seqs.append(m["seq"])
        assert seqs == [6, 7]


async def test_ws_future_cursor_resets_to_head(api, server):
    set_roll(ROLL_DOT)
    await step(2)
    async with websockets.connect(await ws_url(server, "matchId=demo&since=9999")) as ws:
        msgs = await recv_until(ws, lambda m: m["type"] == "replay_complete")
        assert not any(m["type"] == "ball" for m in msgs)
        assert msgs[-1] == {"type": "replay_complete", "lastSeq": 2}
        await step(1)
        got = None
        while got is None:
            m = await recv(ws)
            if m["type"] == "ball":
                got = m["seq"]
        assert got == 3


async def test_ws_invalid_params_and_unknown_match(api, server):
    with pytest.raises(ConnectionClosed) as exc:
        async with websockets.connect(await ws_url(server, "matchId=demo&since=abc")) as ws:
            await ws.recv()
    assert exc.value.rcvd is not None and exc.value.rcvd.code == 4400

    with pytest.raises(ConnectionClosed) as exc:
        async with websockets.connect(await ws_url(server, "matchId=demo&since=-1")) as ws:
            await ws.recv()
    assert exc.value.rcvd is not None and exc.value.rcvd.code == 4400

    with pytest.raises(ConnectionClosed) as exc:
        async with websockets.connect(await ws_url(server, "matchId=unknown&since=0")) as ws:
            await ws.recv()
    assert exc.value.rcvd is not None and exc.value.rcvd.code == 4404

    with pytest.raises(ConnectionClosed) as exc:
        async with websockets.connect(await ws_url(server, "since=0")) as ws:
            await ws.recv()
    assert exc.value.rcvd is not None and exc.value.rcvd.code == 4400


async def test_ws_non_ball_messages_do_not_advance_cursor(api, server):
    from app.ai import AIService

    class Allow:
        name = "allow"

        async def generate(self, system, user, timeout):
            return json.dumps({"decision": "allow"})

    runtime.ai.set_providers([Allow()])
    set_roll(ROLL_DOT)
    await step(1)
    fan = await signup(api, "wschat@example.com", "WS Chat")
    async with websockets.connect(await ws_url(server, "matchId=demo&since=1")) as ws:
        msgs = await recv_until(ws, lambda m: m["type"] == "replay_complete")
        assert msgs[-1]["lastSeq"] == 1
        r = await api.post("/api/matches/demo/chat", headers=auth_headers(fan["token"]), json={"text": "hello live"})
        assert r.status_code == 201
        types = []
        while "chat" not in types:
            m = await recv(ws)
            types.append(m["type"])
        await step(1)
        got = None
        while got is None:
            m = await recv(ws)
            if m["type"] == "ball":
                got = m["seq"]
        assert got == 2  # chat did not advance the ball cursor


async def test_ws_ring_miss_falls_back_to_db(api, server):
    set_roll(ROLL_BOUNDARY)
    await step(3)
    # Simulate a hub whose ring buffer lost old balls (only watermark remains).
    runtime.hub._ring["demo"].clear()  # type: ignore[attr-defined]
    async with websockets.connect(await ws_url(server, "matchId=demo&since=0")) as ws:
        msgs = await recv_until(ws, lambda m: m["type"] == "replay_complete")
        balls = [m for m in msgs if m["type"] == "ball"]
        assert [b["seq"] for b in balls] == [1, 2, 3]
        assert all(b["commentary_status"] == "pending" for b in balls)


async def test_hub_bounded_queue_overflow_and_gap_backfill(api):
    # Bounded queue: slow client overflows and is flagged for close 1013.
    hub = MatchHub(ring_size=10, queue_size=2)
    hub.init_match("m", 0, [])
    client = ClientConn()
    await hub.register("m", client)
    for seq in range(1, 6):
        hub.publish_locked("m", [{"type": "ball", "seq": seq, "runs": 0}])
    assert client.overflow is True
    drained = []
    while not client.queue.empty():
        drained.append(client.queue.get_nowait())
    assert None in drained  # sentinel wakes the writer to close 1013

    # Each client has a bounded queue and publishing never blocks the simulator.
    client2 = ClientConn()
    assert client2.queue.maxsize == 500

    # Non-ball messages never advance the ball cursor.
    hub2 = MatchHub()
    hub2.init_match("m2", 5, [])
    hub2.publish_locked("m2", [{"type": "chat", "id": "x", "name": "n", "text": "t", "at": "now"}])
    assert hub2.last_seq("m2") == 5
    hub2.publish_locked("m2", [{"type": "ball", "seq": 6, "runs": 1}])
    assert hub2.last_seq("m2") == 6
    # Duplicate ball seq is ignored (dedupe).
    hub2.publish_locked("m2", [{"type": "ball", "seq": 6, "runs": 1}, {"type": "ball", "seq": 7, "runs": 2}])
    assert hub2.last_seq("m2") == 7

    # Crash-gap backfill: DB has committed balls 1..3 but hub missed them.
    set_roll(ROLL_DOT)
    await step(3)
    runtime.hub.set_last_seq("demo", 0)
    fake = ClientConn()
    await runtime.hub.register("demo", fake)
    result = await runtime.game.step("demo")
    queued = []
    while not fake.queue.empty():
        queued.append(fake.queue.get_nowait())
    ball_seqs = [m["seq"] for m in queued if m and m["type"] == "ball"]
    assert ball_seqs == [1, 2, 3, 4], queued
    assert result["seq"] == 4
    assert runtime.hub.last_seq("demo") == 4
