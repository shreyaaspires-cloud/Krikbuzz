from __future__ import annotations

import asyncio
import random

import pytest

from app import runtime
from app.config import get_settings
from app.scoring import BALLS_PER_INNINGS
from app.simulator import Simulator
from tests.conftest import db_conn


def enable_simulator(monkeypatch):
    monkeypatch.setenv("SIMULATOR_ENABLED", "true")
    get_settings.cache_clear()


async def test_simulator_advisory_lock_single_writer_and_restart_resume(api, monkeypatch):
    enable_simulator(monkeypatch)
    runtime.game.rng = random.Random(7)
    sim1 = Simulator(runtime.game, runtime.hub, None, interval=0.02)
    assert await sim1.start() is True
    try:
        # A second simulator instance must not become a writer.
        sim2 = Simulator(runtime.game, runtime.hub, None, interval=0.02)
        assert await sim2.start() is False
        await asyncio.sleep(0.25)
        seq_before = (await api.get("/api/matches/demo")).json()["last_seq"]
        assert seq_before >= 3, "simulator should be producing balls"
    finally:
        await sim1.stop()

    # Restart resumes from the DB without resetting seq (an in-flight ball may finish on stop).
    await asyncio.sleep(0.1)
    seq_after_stop = (await api.get("/api/matches/demo")).json()["last_seq"]
    assert seq_after_stop >= seq_before
    await asyncio.sleep(0.15)
    assert (await api.get("/api/matches/demo")).json()["last_seq"] == seq_after_stop, "simulator did not stop"
    sim3 = Simulator(runtime.game, runtime.hub, None, interval=0.02)
    assert await sim3.start() is True
    try:
        for _ in range(100):
            await asyncio.sleep(0.02)
            if (await api.get("/api/matches/demo")).json()["last_seq"] > seq_after_stop:
                break
        assert (await api.get("/api/matches/demo")).json()["last_seq"] > seq_after_stop
    finally:
        await sim3.stop()
    # After stopping, read a consistent snapshot: sequence is dense and continues from before.
    final = (await api.get("/api/matches/demo")).json()
    assert final["last_seq"] >= seq_after_stop + 1
    balls = (await api.get("/api/matches/demo/balls?since=0")).json()["balls"]
    assert [b["seq"] for b in balls] == list(range(1, final["last_seq"] + 1))
    get_settings.cache_clear()


async def test_simulator_runs_forever_across_innings_and_cycle(api, monkeypatch):
    enable_simulator(monkeypatch)
    runtime.game.rng = random.Random(11)
    sim = Simulator(runtime.game, runtime.hub, None, interval=0.02)
    assert await sim.start() is True
    try:
        deadline = asyncio.get_event_loop().time() + 40
        reached = False
        while asyncio.get_event_loop().time() < deadline:
            await asyncio.sleep(0.1)
            snap = (await api.get("/api/matches/demo")).json()
            if snap["cycle"] >= 2:
                reached = True
                break
        assert reached, "simulator did not roll over to a new cycle in time"
        # Check no duplicate/missing seq and that transitions were immediate (no big time gaps).
        with db_conn() as conn:
            rows = conn.execute(
                "SELECT seq, cycle_id, innings, created_at FROM krikbuzz.balls WHERE match_id='demo' ORDER BY seq"
            ).fetchall()
            completed_cycles = conn.execute(
                "SELECT count(*) FROM krikbuzz.cycles WHERE status='completed'"
            ).fetchone()[0]
        assert completed_cycles >= 1
        seqs = [r[0] for r in rows]
        assert seqs == list(range(1, len(seqs) + 1))
        assert {r[2] for r in rows} >= {1, 2}
        # Every transition ball exists for the ended innings (20.0 or all out) and the next ball starts fresh.
        for (seq, cycle_id, innings, created_at), nxt in zip(rows, rows[1:]):
            if (cycle_id, innings) != (nxt[1], nxt[2]):
                gap = (nxt[3] - created_at).total_seconds()
                assert gap < 1.0, f"simulator paused at transition after seq {seq}: {gap:.2f}s"
    finally:
        await sim.stop()
    get_settings.cache_clear()


async def test_simulator_disabled_by_config(api, monkeypatch):
    monkeypatch.setenv("SIMULATOR_ENABLED", "false")
    get_settings.cache_clear()
    sim = Simulator(runtime.game, runtime.hub, None, interval=0.02)
    assert await sim.start() is False
    await asyncio.sleep(0.1)
    assert (await api.get("/api/matches/demo")).json()["last_seq"] == 0
    get_settings.cache_clear()
