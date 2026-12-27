from __future__ import annotations

import asyncio
import json
import random

import pytest

from app import runtime
from app.ai import AIService, AIUnavailable, ProviderError, ProviderRateLimited, validate_commentary_template
from app.commentary import process_commentary_batch
from app.scoring import PLAYER_NAMES
from tests.conftest import auth_headers, db_conn, signup


class MockProvider:
    def __init__(self, handler, name: str = "mock"):
        self.name = name
        self.handler = handler
        self.calls: list[tuple[str, str]] = []

    async def generate(self, system: str, user: str, timeout: float) -> str:
        self.calls.append((system, user))
        result = self.handler(system, user) if callable(self.handler) else self.handler
        if isinstance(result, BaseException):
            raise result
        return result


def set_roll(roll: float) -> None:
    rng = random.Random(1234)
    rng.random = lambda: roll  # type: ignore[method-assign]
    runtime.game.rng = rng


async def step(n: int = 1) -> None:
    for _ in range(n):
        await runtime.game.step("demo")


async def test_commentary_batch_valid_ai_lines_and_publish(api):
    set_roll(0.10)  # dot
    await step(1)
    set_roll(0.75)  # boundary
    await step(1)
    # Ball is published immediately with deterministic line and status pending.
    balls = (await api.get("/api/matches/demo/balls?since=0")).json()["balls"]
    assert [b["commentary_status"] for b in balls] == ["pending", "pending"]
    assert balls[0]["commentary"] == f"{PLAYER_NAMES['blue-01']} defends {PLAYER_NAMES[balls[0]['bowler_id']]}. No run."
    assert balls[1]["commentary"] == f"Four runs for {PLAYER_NAMES['blue-01']}."

    # Register a fake WS client to capture commentary events.
    from app.hub import ClientConn

    client = ClientConn()
    await runtime.hub.register("demo", client)
    provider = MockProvider(
        json.dumps(
            [
                {"seq": 1, "text": "{batter} leaves the ball from {bowler} alone with {score} on the board."},
                {"seq": 2, "text": "{batter} finds the gap off {bowler}. {score} after the boundary."},
            ]
        )
    )
    runtime.ai.set_providers([provider])
    updated = await process_commentary_batch(runtime.ai)
    assert updated == 2
    assert len(provider.calls) == 1
    # The prompt contains ball data only (no emails, no tokens).
    system, user = provider.calls[0]
    payload = json.loads(user)
    assert [p["seq"] for p in payload] == [1, 2]
    assert set(payload[0]) == {"seq", "batter", "bowler", "kind", "runs", "wicket", "score"}

    balls = (await api.get("/api/matches/demo/balls?since=0")).json()["balls"]
    assert balls[0]["commentary_status"] == "ai"
    assert balls[0]["commentary"].startswith("Aarav Rao leaves the ball from ")
    assert "0/0" in balls[0]["commentary"] and "{" not in balls[0]["commentary"]
    assert balls[1]["commentary_status"] == "ai" and "4/0" in balls[1]["commentary"]

    events = []
    while not client.queue.empty():
        events.append(client.queue.get_nowait())
    commentary_events = [e for e in events if e and e.get("type") == "commentary"]
    assert len(commentary_events) == 2
    assert all(e["status"] == "ai" and e["ball_seq"] in (1, 2) for e in commentary_events)

    # Pending rows are done: a second batch does nothing.
    assert await process_commentary_batch(runtime.ai) == 0


@pytest.mark.parametrize(
    "template",
    [
        "{batter} hits 4 runs.",
        "Six runs!",
        "{player} scores a run.",
        "Aarav Rao scores a run.",
        "Virat Kohli scores a run.",
        "{batter} drives to long-on.",
        "{batter} plays through the covers.",
        "{bowler} bowls a yorker to {batter}.",
        "{batter} sweeps {bowler} fine.",
        "",
        "{batter} " + "x" * 150,
        "{" + "batter",
    ],
)
def test_commentary_validator_rejects_bad_lines(template):
    assert validate_commentary_template(template, "Aarav Rao", "Rohan Shah", "5/1") is None


@pytest.mark.parametrize(
    "template,expected",
    [
        ("{batter} defends {bowler}.", "Aarav Rao defends Rohan Shah."),
        ("{score}: {batter} takes a run.", "5/1: Aarav Rao takes a run."),
        ("{bowler} bowls a tight over.", "Rohan Shah bowls a tight over."),
    ],
)
def test_commentary_validator_accepts_grounded_templates(template, expected):
    assert validate_commentary_template(template, "Aarav Rao", "Rohan Shah", "5/1") == expected


async def test_commentary_invalid_lines_fall_back_per_line(api):
    set_roll(0.10)
    await step(3)
    provider = MockProvider(
        json.dumps(
            [
                {"seq": 1, "text": "{batter} makes 4 runs."},  # digit -> fallback
                {"seq": 2, "text": "{batter} pulls {bowler} away."},  # wait: "pulls" allowed; valid
                {"seq": 3, "text": "{batter} drives to long-on."},  # direction -> fallback
            ]
        )
    )
    runtime.ai.set_providers([provider])
    assert await process_commentary_batch(runtime.ai) == 3
    balls = (await api.get("/api/matches/demo/balls?since=0")).json()["balls"]
    assert [b["commentary_status"] for b in balls] == ["fallback", "ai", "fallback"]
    assert balls[0]["commentary"] in (
        f"{PLAYER_NAMES['blue-01']} defends {PLAYER_NAMES[balls[0]['bowler_id']]}. No run.",
        f"Free hit: {PLAYER_NAMES['blue-01']} can only keep out {PLAYER_NAMES[balls[0]['bowler_id']]}. No run.",
    )
    assert balls[1]["commentary"].startswith("Aarav Rao pulls ")
    assert balls[2]["commentary"] == f"{PLAYER_NAMES['blue-01']} defends {PLAYER_NAMES[balls[2]['bowler_id']]}. No run."


async def test_commentary_malformed_responses_fall_back(api):
    set_roll(0.10)
    await step(2)
    for bad_response in (
        "not json",
        json.dumps({"seq": 1, "text": "oops"}),
        json.dumps([{"seq": 1, "text": "{batter} defends {bowler}."}]),  # missing seq 2
        json.dumps([{"seq": 1, "text": "{batter} defends {bowler}."}, {"seq": 2, "text": "{batter} defends {bowler}."}, {"seq": 3, "text": "x"}]),
        json.dumps([{"seq": 1, "text": "{batter} defends {bowler}."}, {"seq": 1, "text": "{batter} defends {bowler}."}]),
    ):
        # Reset rows to pending for each iteration.
        with db_conn() as conn:
            conn.execute("UPDATE krikbuzz.balls SET commentary_status='pending', commentary_attempts=0")
        runtime.ai.set_providers([MockProvider(bad_response)])
        assert await process_commentary_batch(runtime.ai) == 2
        balls = (await api.get("/api/matches/demo/balls?since=0")).json()["balls"]
        assert [b["commentary_status"] for b in balls] == ["fallback", "fallback"], bad_response


async def test_commentary_provider_down_durable_retry_then_fallback(api):
    set_roll(0.10)
    await step(2)

    class Failing:
        name = "failing"

        async def generate(self, system, user, timeout):
            raise ProviderError("down")

    runtime.ai.set_providers([Failing()])
    for attempt in (1, 2):
        with pytest.raises(AIUnavailable):
            await process_commentary_batch(runtime.ai)
        with db_conn() as conn:
            statuses = conn.execute("SELECT commentary_status, commentary_attempts FROM krikbuzz.balls ORDER BY seq").fetchall()
        assert statuses == [("pending", attempt), ("pending", attempt)]
    with pytest.raises(AIUnavailable):
        await process_commentary_batch(runtime.ai)
    balls = (await api.get("/api/matches/demo/balls?since=0")).json()["balls"]
    assert [b["commentary_status"] for b in balls] == ["fallback", "fallback"]
    assert all(b["commentary"] for b in balls)  # deterministic fallback text preserved


async def test_commentary_without_provider_is_marked_fallback_not_ai(api):
    set_roll(0.10)
    await step(2)
    runtime.ai.set_providers([])
    assert await process_commentary_batch(runtime.ai) == 2
    balls = (await api.get("/api/matches/demo/balls?since=0")).json()["balls"]
    assert [b["commentary_status"] for b in balls] == ["fallback", "fallback"]
    assert balls[0]["commentary"] == "Aarav Rao defends Rohan Shah. No run." or balls[0]["commentary"].endswith("No run.")


async def test_ai_router_429_cooldown_and_fallback_provider():
    class RateLimited:
        name = "primary"

        def __init__(self):
            self.calls = 0

        async def generate(self, system, user, timeout):
            self.calls += 1
            raise ProviderRateLimited("429")

    class Ok:
        name = "fallback"

        def __init__(self):
            self.calls = 0

        async def generate(self, system, user, timeout):
            self.calls += 1
            return '{"decision":"allow"}'

    primary, fallback = RateLimited(), Ok()
    service = AIService([primary, fallback])
    result = await service.generate("sys", "user", priority=True)
    assert result == '{"decision":"allow"}'
    assert primary.calls == 1 and fallback.calls == 1
    # Primary is cooling down: the next call skips it entirely.
    result = await service.generate("sys", "user", priority=True)
    assert primary.calls == 1 and fallback.calls == 2

    # All providers failing -> AIUnavailable.
    class Down:
        name = "down"

        async def generate(self, system, user, timeout):
            raise ProviderError("timeout")

    service = AIService([Down()])
    with pytest.raises(AIUnavailable):
        await service.generate("sys", "user", priority=True)


async def test_ai_priority_commentary_waits_for_high_priority():
    order: list[str] = []

    class Slow:
        name = "slow"

        async def generate(self, system, user, timeout):
            order.append(user)
            await asyncio.sleep(0.05)
            return "{}"

    service = AIService([Slow()])

    async def high():
        await asyncio.sleep(0.01)
        await service.generate("sys", "moderation", priority=True)

    async def low():
        await service.generate("sys", "commentary", priority=False)

    await asyncio.gather(low(), high())
    # A high-priority call that is already in flight finishes before commentary starts.
    assert order == ["commentary", "moderation"]
    order.clear()
    service2 = AIService([Slow()])
    high_task = asyncio.create_task(service2.generate("sys", "moderation", priority=True))
    await asyncio.sleep(0.01)
    low_task = asyncio.create_task(service2.generate("sys", "commentary", priority=False))
    await asyncio.gather(high_task, low_task)
    assert order == ["moderation", "commentary"]
