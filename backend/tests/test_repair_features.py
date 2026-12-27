from __future__ import annotations

import asyncio
import json
import random
import sys
import types

import pytest

from app import runtime
from app.ai import OpenAICompatProvider
from app.push import send_wicket_pushes
from tests.conftest import admin_token, auth_headers, db_conn, signup


class MockProvider:
    def __init__(self, handler, name: str = "mock"):
        self.name = name
        self.handler = handler
        self.calls: list[tuple[str, str]] = []

    async def generate(self, system: str, user: str, timeout: float) -> str:
        self.calls.append((system, user))
        if callable(self.handler):
            result = self.handler(system, user)
            if isinstance(result, BaseException):
                raise result
            return result
        return self.handler


def set_roll(roll: float) -> None:
    rng = random.Random(1234)
    rng.random = lambda: roll  # type: ignore[method-assign]
    runtime.game.rng = rng


async def step(n: int = 1) -> None:
    for _ in range(n):
        await runtime.game.step("demo")


async def play_cycle_with_runs() -> None:
    """60 singles, then 10 wickets (innings 1: 60 all out), then 61 singles chase."""
    set_roll(0.40)  # single
    await step(60)
    set_roll(0.99)  # wicket
    await step(10)
    set_roll(0.40)
    await step(61)


# --------------------------------------------------------------- highlights


async def test_highlights_archive_recap_pagination_and_frozen(api):
    runtime.ai.set_providers([])
    await play_cycle_with_runs()  # completes cycle 1, starts cycle 2
    await play_cycle_with_runs()  # completes cycle 2, starts cycle 3
    set_roll(0.40)
    await step(5)  # active cycle 3 with live balls

    # Only completed cycles, newest first, paginated with cursor.
    r = await api.get("/api/matches/demo/highlights?limit=1")
    assert r.status_code == 200, r.text
    page1 = r.json()
    assert [i["cycle"] for i in page1["items"]] == [2]
    assert isinstance(page1["next_cursor"], int)
    item = page1["items"][0]
    for key in ("cycle", "completed_at", "teams", "team_codes", "innings", "result", "headline", "summary_available"):
        assert key in item
    assert item["completed_at"].endswith("Z")
    assert len(item["innings"]) == 2 and [i["innings"] for i in item["innings"]] == [1, 2]
    assert item["innings"][0]["runs"] == 60 and item["innings"][1]["runs"] == 61
    assert "won" in item["result"]
    assert item["headline"] and set(item["teams"]) == {"Mumbai Blues", "Coastal Gold"}
    assert len(item["team_codes"]) == 2
    assert item["summary_available"] is True  # game stores a factual innings summary at innings end

    r = await api.get(f"/api/matches/demo/highlights?limit=1&before={page1['next_cursor']}")
    page2 = r.json()
    assert [i["cycle"] for i in page2["items"]] == [1]
    assert page2["next_cursor"] is None
    assert page2["items"][0]["completed_at"] != item["completed_at"]

    # limit bounds are enforced / clamped; invalid cursor rejected or empty.
    r = await api.get("/api/matches/demo/highlights?limit=999")
    assert r.status_code in (200, 422)
    if r.status_code == 200:
        assert len(r.json()["items"]) <= 50
    r = await api.get("/api/matches/demo/highlights?limit=0")
    assert r.status_code == 422
    r = await api.get("/api/matches/demo/highlights?before=abc")
    assert r.status_code == 422
    r = await api.get("/api/matches/nope/highlights")
    assert r.status_code == 404

    # Frozen recap for a completed cycle.
    r = await api.get("/api/matches/demo/highlights/2")
    assert r.status_code == 200, r.text
    recap = r.json()
    assert recap["available"] is True and recap["cycle"] == 2
    assert "won" in recap["result"]
    assert [i["runs"] for i in recap["innings"]] == [60, 61]
    assert recap["top_batter"] is not None and recap["top_batter"]["runs"] >= 1
    assert recap["best_bowling"] is not None and recap["best_bowling"]["wickets"] >= 1
    assert 1 <= len(recap["moments"]) <= 3
    for moment in recap["moments"]:
        assert set(moment) >= {"kind", "text", "innings", "team_name", "over", "seq", "detail"}
        assert isinstance(moment["detail"], list) and len(moment["detail"]) >= 1
        assert moment["text"]
    assert len(recap["over_chart"]) > 0 and len(recap["over_chart_text"]) > 0
    assert any(p["runs"] > 0 for p in recap["over_chart"])
    assert isinstance(recap["summaries"], list) and len(recap["summaries"]) >= 1
    assert all(s["phrased_by"] in ("facts", "ai", "fallback") for s in recap["summaries"])

    # Active (unfinished) and missing cycles return a clear 404; never mix live data.
    r = await api.get("/api/matches/demo/highlights/3")
    assert r.status_code == 404
    detail = r.json().get("detail")
    assert isinstance(detail, dict) and detail.get("code") in ("highlight_not_completed", "highlight_not_found")
    r = await api.get("/api/matches/demo/highlights/999")
    assert r.status_code == 404
    assert r.json()["detail"]["code"] == "highlight_not_found"
    r = await api.get("/api/matches/demo/highlights/0")
    assert r.status_code == 404

    # Recap totals are frozen while the live match keeps moving.
    frozen_before = json.dumps(recap, sort_keys=True)
    set_roll(0.85)
    await step(3)
    again = (await api.get("/api/matches/demo/highlights/2")).json()
    assert json.dumps(again, sort_keys=True) == frozen_before

    # /summary stays backwards compatible for stored summaries.
    summary = (await api.get("/api/matches/demo/summary")).json()
    assert "summaries" in summary and len(summary["summaries"]) >= 1


# ---------------------------------------------------------------------- ask


async def test_ask_follow_up_pronoun_scope_and_late_cycle(api):
    fan = await signup(api, "askfollow@example.com", "Ask Follow")
    token = fan["token"]
    set_roll(0.75)  # four
    await step(3)
    runtime.ai.set_providers([])

    r = await api.post("/api/matches/demo/ask", headers=auth_headers(token), json={"question": "How many fours has Aarav Rao hit?"})
    assert r.status_code == 200, r.text
    assert "Aarav Rao" in r.json()["answer"] and "3 fours" in r.json()["answer"]
    assert r.headers["X-Ask-Player"] == "blue-01"
    assert r.headers["X-Ask-Intent"] == "player_fours"
    assert r.headers["X-Ask-Supported"] == "true"

    # Pronoun without a previous player asks for the name instead of guessing.
    r = await api.post("/api/matches/demo/ask", headers=auth_headers(token), json={"question": "How many sixes has he hit?"})
    assert r.status_code == 200
    assert r.json()["answer"].startswith("Which player do you mean?")
    assert r.headers["X-Ask-Supported"] == "false"
    assert r.headers["X-Ask-Player"] == ""

    # Pronoun with an unambiguous previous player (accepted by roster id or name).
    for prev in ("blue-01", "Aarav Rao"):
        r = await api.post(
            "/api/matches/demo/ask",
            headers=auth_headers(token),
            json={"question": "How many sixes has he hit?", "last_player": prev},
        )
        assert r.status_code == 200
        assert r.json()["answer"] == "Aarav Rao has not hit a six in this innings yet."
        assert r.headers["X-Ask-Intent"] == "player_sixes"
        assert r.headers["X-Ask-Supported"] == "true"
        assert r.headers["X-Ask-Player"] == "blue-01"

    # Second innings answers state the innings scope explicitly.
    set_roll(0.99)
    await step(10)
    r = await api.post("/api/matches/demo/ask", headers=auth_headers(token), json={"question": "what is the score now?"})
    assert r.status_code == 200
    ans = r.json()["answer"]
    assert "Coastal Gold are 0/0 after 0.0 overs." in ans and "They are chasing 13" in ans
    assert ans.endswith("(current innings)")
    r = await api.post("/api/matches/demo/ask", headers=auth_headers(token), json={"question": "what is the required run rate?"})
    assert "required rate is 0.65" in r.json()["answer"] and "current innings" in r.json()["answer"]

    # Finish the second innings with wickets; the cycle completes and a new one starts.
    set_roll(0.99)
    await step(10)
    snap = (await api.get("/api/matches/demo")).json()
    assert snap["cycle"] == 2 and snap["innings"] == 1
    assert snap["last_result"] is not None and "Mumbai Blues won" in snap["last_result"]

    # A late answer must not be attributed to the new cycle: answers carry the cycle they
    # were computed for via the request snapshot (verified with the last over in a fresh innings).
    r = await api.post("/api/matches/demo/ask", headers=auth_headers(token), json={"question": "What happened in the last over?"})
    assert r.status_code == 200
    answer = r.json()["answer"]
    assert "no completed over" in answer.lower() or "no balls have been bowled yet" in answer.lower()


async def test_ask_tie_is_distinct_from_win(api):
    fan = await signup(api, "asktie@example.com", "Ask Tie")
    token = fan["token"]
    runtime.ai.set_providers([])
    set_roll(0.99)
    await step(10)  # Mumbai Blues 0 all out
    await step(10)  # Coastal Gold 0 all out -> scores level
    snap = (await api.get("/api/matches/demo")).json()
    assert snap["cycle"] == 2
    assert "tie" in snap["last_result"].lower() and "won" not in snap["last_result"].lower()
    # In the new innings, no completed over yet: distinct answer, not a fabricated over.
    r = await api.post("/api/matches/demo/ask", headers=auth_headers(token), json={"question": "what happened in the last over?"})
    assert r.status_code == 200
    assert "no completed over" in r.json()["answer"].lower() or "no balls have been bowled yet" in r.json()["answer"].lower()


# --------------------------------------------------------------- AI admin


async def test_admin_ai_status_probe_and_openai_compat(api, monkeypatch):
    health = await api.get("/api/health")
    assert health.status_code == 200 and health.json() == {"status": "ok"}

    admin = await admin_token(api)
    fan = await signup(api, "aifan@example.com", "AI Fan")
    runtime.ai.set_providers([])

    assert (await api.get("/api/admin/ai/status")).status_code == 401
    assert (await api.get("/api/admin/ai/status", headers=auth_headers(fan["token"]))).status_code == 403
    r = await api.get("/api/admin/ai/status", headers=auth_headers(admin))
    assert r.status_code == 200
    body = r.json()
    assert body["configured"] is False and body["providers"] == []
    assert isinstance(body["config_present"]["gemini_key"], bool)
    assert "secret" not in json.dumps(body).lower()
    assert "sk-" not in json.dumps(body)

    assert (await api.post("/api/admin/ai/probe", headers=auth_headers(fan["token"]))).status_code == 403
    r = await api.post("/api/admin/ai/probe", headers=auth_headers(admin))
    assert r.status_code == 200
    probe = r.json()
    assert probe["ok"] is False and probe["providers"] == []

    # Malformed verdict from the first provider falls through to the next valid provider.
    bad = MockProvider("not json", name="bad")
    good = MockProvider(json.dumps({"decision": "allow"}), name="good")
    runtime.ai.set_providers([bad, good])
    r = await api.post("/api/admin/ai/probe", headers=auth_headers(admin))
    probe = r.json()
    assert probe["ok"] is True
    assert [p["provider"] for p in probe["providers"]] == ["bad", "good"]
    assert probe["providers"][0]["ok"] is False and probe["providers"][0]["kind"] == "malformed"
    assert probe["providers"][1]["ok"] is True and probe["providers"][1]["verdict"] == "allow"

    status = (await api.get("/api/admin/ai/status", headers=auth_headers(admin))).json()
    assert status["configured"] is True
    assert [p["name"] for p in status["providers"]] == ["bad", "good"]
    assert status["providers"][0]["last_error"]["kind"] == "malformed"
    assert status["last_probe"]["ok"] is True
    # Sanitized diagnostics never include raw provider output.
    assert "not json" not in json.dumps(status)

    # OpenAI-compatible endpoint config: /v1 kept, /chat/completions appended exactly once.
    p = OpenAICompatProvider("https://llm.internal.example/v1/", "qwen-local", "key")
    assert p.endpoint == "https://llm.internal.example/v1/chat/completions"
    assert p.endpoint_host == "llm.internal.example"
    p2 = OpenAICompatProvider("https://llm.internal.example/v1/chat/completions", "qwen-local")
    assert p2.endpoint == "https://llm.internal.example/v1/chat/completions"
    with pytest.raises(ValueError):
        OpenAICompatProvider("ftp://bad", "m")
    with pytest.raises(ValueError):
        OpenAICompatProvider("https://llm.internal.example/v1", "")


# --------------------------------------------------------------------- chat


async def test_chat_ws_broadcast_includes_public_user_id(api, server):
    import websockets

    fan = await signup(api, "wsuser@example.com", "WS User")
    runtime.ai.set_providers([MockProvider(json.dumps({"decision": "allow"}))])
    base, port = server
    async with websockets.connect(f"ws://127.0.0.1:{port}/ws?matchId=demo") as ws:
        first = json.loads(await asyncio.wait_for(ws.recv(), timeout=5))
        assert first["type"] == "replay_complete"
        r = await api.post("/api/matches/demo/chat", headers=auth_headers(fan["token"]), json={"text": "Great over!"})
        assert r.status_code == 201
        rest = r.json()
        got = None
        for _ in range(8):
            msg = json.loads(await asyncio.wait_for(ws.recv(), timeout=5))
            if msg["type"] == "chat":
                got = msg
                break
        assert got is not None
        assert got["id"] == rest["id"] and got["user_id"] == fan["user"]["id"]
        assert got["text"] == "Great over!" and got["name"] == "WS User"
    hist = (await api.get("/api/matches/demo/chat")).json()["messages"]
    assert hist[0]["id"] == rest["id"] and hist[0]["user_id"] == fan["user"]["id"]


# --------------------------------------------------------------- Web Push


class _FakeResponse:
    def __init__(self, status_code: int):
        self.status_code = status_code


async def test_push_subscribe_dedupe_expire_and_unsubscribe(api, monkeypatch):
    from app.config import get_settings

    fan = await signup(api, "pushfan@example.com", "Push Fan")
    token = fan["token"]

    # Not configured by default: public config is honest, endpoints still validate.
    cfg = (await api.get("/api/push/config")).json()
    assert cfg["enabled"] is False and cfg["public_key"] is None

    monkeypatch.setenv("VAPID_PUBLIC_KEY", "test-public-key")
    monkeypatch.setenv("VAPID_PRIVATE_KEY", "test-private-key")
    monkeypatch.setenv("VAPID_SUBJECT", "mailto:test@example.com")
    get_settings.cache_clear()
    try:
        cfg = (await api.get("/api/push/config")).json()
        assert cfg["enabled"] is True and cfg["public_key"] == "test-public-key"
        assert "private" not in json.dumps(cfg).lower()

        sub = {"endpoint": "https://push.example.test/sub/1", "keys": {"p256dh": "B" * 40, "auth": "A" * 16}}
        assert (await api.post("/api/push/subscribe", json=sub)).status_code == 401
        assert (
            await api.post(
                "/api/push/subscribe",
                headers=auth_headers(token),
                json={"endpoint": "http://insecure.example/x", "keys": sub["keys"]},
            )
        ).status_code == 422
        assert (await api.post("/api/push/subscribe", headers=auth_headers(token), json=sub)).status_code == 201
        # Re-subscribing the same endpoint updates rather than duplicates.
        assert (await api.post("/api/push/subscribe", headers=auth_headers(token), json=sub)).status_code == 201
        with db_conn() as conn:
            assert conn.execute("SELECT count(*) FROM krikbuzz.push_subscriptions").fetchone()[0] == 1

        ball = {
            "seq": 501,
            "batter": "Aarav Rao",
            "bowler": "Rohan Shah",
            "wicket_type": "bowled",
            "label": "2.3",
            "cycle": 1,
            "score": {"runs": 10, "wickets": 2},
        }

        calls: list[dict] = []

        def fake_push(**kwargs):
            calls.append(kwargs)
            data = json.loads(kwargs["data"])
            assert data["url"] == "/match/demo"
            assert "Wicket!" in data["title"]
            assert kwargs["vapid_private_key"] == "test-private-key"

        fake_mod = types.ModuleType("pywebpush")

        class GoneError(Exception):
            def __init__(self, message: str = "gone"):
                super().__init__(message)
                self.response = _FakeResponse(410)

        fake_mod.WebPushException = GoneError

        def raising_push(**kwargs):
            raise GoneError()

        fake_mod.webpush = fake_push
        monkeypatch.setitem(sys.modules, "pywebpush", fake_mod)

        result = await send_wicket_pushes("demo", ball)
        assert result == {"sent": 1, "expired": 0, "failed": 0, "claimed": 1}
        assert len(calls) == 1
        # Same subscription + match + seq is never delivered twice.
        result = await send_wicket_pushes("demo", ball)
        assert result["claimed"] == 0 and result["sent"] == 0 and len(calls) == 1

        # Expired subscription (410) is removed; its delivery row cascades.
        fake_mod.webpush = raising_push
        with db_conn() as conn:
            sid = conn.execute("SELECT id FROM krikbuzz.push_subscriptions").fetchone()[0]
        # Use a fresh seq so the delivery is claimed again.
        result = await send_wicket_pushes("demo", {**ball, "seq": 502})
        assert result["expired"] == 1 and result["sent"] == 0
        with db_conn() as conn:
            assert conn.execute("SELECT count(*) FROM krikbuzz.push_subscriptions WHERE id=%s", (sid,)).fetchone()[0] == 0
            assert conn.execute("SELECT count(*) FROM krikbuzz.push_deliveries WHERE subscription_id=%s", (sid,)).fetchone()[0] == 0

        # Opt-out removes the stored subscription for that user's endpoint.
        fake_mod.webpush = fake_push
        assert (await api.post("/api/push/subscribe", headers=auth_headers(token), json=sub)).status_code == 201
        r = await api.post("/api/push/unsubscribe", headers=auth_headers(token), json={"endpoint": sub["endpoint"]})
        assert r.status_code == 200 and r.json() == {"ok": True}
        with db_conn() as conn:
            assert conn.execute("SELECT count(*) FROM krikbuzz.push_subscriptions").fetchone()[0] == 0
        r = await api.post("/api/push/unsubscribe", headers=auth_headers(token), json={"endpoint": ""})
        assert r.status_code == 422
    finally:
        monkeypatch.delenv("VAPID_PUBLIC_KEY", raising=False)
        monkeypatch.delenv("VAPID_PRIVATE_KEY", raising=False)
        monkeypatch.delenv("VAPID_SUBJECT", raising=False)
        get_settings.cache_clear()
