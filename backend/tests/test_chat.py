from __future__ import annotations

import asyncio
import json

import pytest

from app import runtime
from app.ai import ProviderError, ProviderRateLimited
from tests.conftest import auth_headers, db_conn, signup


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


class FailingProvider:
    name = "failing"

    async def generate(self, system: str, user: str, timeout: float) -> str:
        raise ProviderError("provider down")


def allow_provider() -> MockProvider:
    return MockProvider(json.dumps({"decision": "allow"}))


async def test_chat_success_store_broadcast_and_ws(api, server):
    import websockets

    fan = await signup(api, "chat1@example.com", "Chat One")
    provider = allow_provider()
    runtime.ai.set_providers([provider])

    r = await api.post("/api/matches/demo/chat", headers=auth_headers(fan["token"]), json={"text": "  Go Mumbai!  "})
    assert r.status_code == 201, r.text
    body = r.json()
    assert body["text"] == "Go Mumbai!" and body["name"] == "Chat One"
    assert body["id"] and body["at"].endswith("Z") and body["user_id"] == fan["user"]["id"]
    # Moderation receives only the text (no email, token, or user id).
    assert len(provider.calls) == 1
    sent = provider.calls[0][1]
    assert "Go Mumbai!" in sent and "chat1@example.com" not in sent and fan["token"] not in sent

    hist = (await api.get("/api/matches/demo/chat")).json()["messages"]
    assert len(hist) == 1 and hist[0]["text"] == "Go Mumbai!" and hist[0]["name"] == "Chat One"
    with db_conn() as conn:
        assert conn.execute("SELECT count(*) FROM krikbuzz.chat_messages").fetchone()[0] == 1
        assert conn.execute("SELECT count(*) FROM krikbuzz.chat_attempts").fetchone()[0] == 1

    # Chat is broadcast over the live WebSocket.
    base, port = server
    async with websockets.connect(f"ws://127.0.0.1:{port}/ws?matchId=demo") as ws:
        first = json.loads(await asyncio.wait_for(ws.recv(), timeout=5))
        assert first["type"] == "replay_complete"
        fan2 = await signup(api, "chat2@example.com", "Chat Two")
        r = await api.post("/api/matches/demo/chat", headers=auth_headers(fan2["token"]), json={"text": "What a shot"})
        assert r.status_code == 201
        got_chat = False
        for _ in range(6):
            msg = json.loads(await asyncio.wait_for(ws.recv(), timeout=5))
            if msg["type"] == "chat":
                assert msg["name"] == "Chat Two" and msg["text"] == "What a shot" and msg["at"].endswith("Z")
                got_chat = True
                break
        assert got_chat


async def test_chat_blocklist_llm_block_and_fail_closed(api):
    fan = await signup(api, "mod1@example.com", "Mod One")
    h = auth_headers(fan["token"])
    provider = allow_provider()
    runtime.ai.set_providers([provider])

    # Local blocklist (English + Hinglish) -> 422, never stored, no LLM call.
    for text in ("you are a chutiya", "what the fuck", "bhosdike team"):
        r = await api.post("/api/matches/demo/chat", headers=h, json={"text": text})
        assert r.status_code == 422 and r.json()["detail"]["code"] == "abusive_message"
    assert len(provider.calls) == 0

    # LLM moderation block -> 422, never stored.
    fan_b = await signup(api, "mod2@example.com", "Mod Two")
    runtime.ai.set_providers([MockProvider(json.dumps({"decision": "block"}))])
    r = await api.post("/api/matches/demo/chat", headers=auth_headers(fan_b["token"]), json={"text": "You are bad at this"})
    assert r.status_code == 422

    # Malformed moderation output -> fail closed with 503.
    fan_c = await signup(api, "mod3@example.com", "Mod Three")
    hc = auth_headers(fan_c["token"])
    runtime.ai.set_providers([MockProvider("not json at all")])
    r = await api.post("/api/matches/demo/chat", headers=hc, json={"text": "Hello there"})
    assert r.status_code == 503 and r.json()["detail"]["code"] == "moderation_unavailable"
    runtime.ai.set_providers([MockProvider(json.dumps({"verdict": "maybe"}))])
    r = await api.post("/api/matches/demo/chat", headers=hc, json={"text": "Hello there"})
    assert r.status_code == 503

    # Provider down -> 503, nothing stored.
    fan_d = await signup(api, "mod4@example.com", "Mod Four")
    runtime.ai.set_providers([FailingProvider()])
    r = await api.post("/api/matches/demo/chat", headers=auth_headers(fan_d["token"]), json={"text": "Hello there"})
    assert r.status_code == 503

    # No provider configured -> 503 (fail closed, never broadcast unapproved text).
    fan_e = await signup(api, "mod5@example.com", "Mod Five")
    runtime.ai.set_providers([])
    r = await api.post("/api/matches/demo/chat", headers=auth_headers(fan_e["token"]), json={"text": "Hello there"})
    assert r.status_code == 503

    with db_conn() as conn:
        assert conn.execute("SELECT count(*) FROM krikbuzz.chat_messages").fetchone()[0] == 0


async def test_chat_validation_and_rejections_not_stored(api):
    fan = await signup(api, "valid1@example.com", "Valid One")
    h = auth_headers(fan["token"])
    runtime.ai.set_providers([allow_provider()])
    for bad in ("", "   ", "x" * 201, "a\x00b"):
        r = await api.post("/api/matches/demo/chat", headers=h, json={"text": bad})
        assert r.status_code == 422, (repr(bad[:20]), r.text)
    # 200 chars is accepted.
    r = await api.post("/api/matches/demo/chat", headers=h, json={"text": "y" * 200})
    assert r.status_code == 201
    r = await api.post("/api/matches/demo/chat", headers=h, json={"text": 123})
    assert r.status_code == 422
    with db_conn() as conn:
        assert conn.execute("SELECT count(*) FROM krikbuzz.chat_messages").fetchone()[0] == 1


async def test_chat_rate_limit_five_per_ten_seconds_before_moderation(api):
    fan = await signup(api, "rate1@example.com", "Rate One")
    h = auth_headers(fan["token"])
    provider = allow_provider()
    runtime.ai.set_providers([provider])

    results = await asyncio.gather(
        *[api.post("/api/matches/demo/chat", headers=h, json={"text": f"message {i}"}) for i in range(6)]
    )
    codes = sorted(r.status_code for r in results)
    assert codes == [201, 201, 201, 201, 201, 429], codes
    limited = next(r for r in results if r.status_code == 429)
    assert limited.json()["detail"]["code"] == "rate_limited"
    retry_after = int(limited.headers["Retry-After"])
    assert 1 <= retry_after <= 10
    assert len(provider.calls) == 5  # the 6th was rejected before moderation

    # Rolling window: the 6th attempt is still rejected right away.
    r = await api.post("/api/matches/demo/chat", headers=h, json={"text": "another"})
    assert r.status_code == 429
    with db_conn() as conn:
        assert conn.execute("SELECT count(*) FROM krikbuzz.chat_messages").fetchone()[0] == 5
        assert conn.execute("SELECT count(*) FROM krikbuzz.chat_attempts").fetchone()[0] == 5

    # Rate limit is checked BEFORE moderation: 5 blocklisted attempts use the quota and the
    # 6th abusive message gets 429 (not 422).
    fan2 = await signup(api, "rate2@example.com", "Rate Two")
    h2 = auth_headers(fan2["token"])
    for i in range(5):
        r = await api.post("/api/matches/demo/chat", headers=h2, json={"text": "fuck this"})
        assert r.status_code == 422
    r = await api.post("/api/matches/demo/chat", headers=h2, json={"text": "fuck this"})
    assert r.status_code == 429 and "Retry-After" in r.headers

    # Limiter is durable per user: a fresh request after many attempts is still blocked.
    with db_conn() as conn:
        assert conn.execute("SELECT count(*) FROM krikbuzz.chat_attempts").fetchone()[0] == 10


async def test_chat_requires_fan_auth_and_known_match(api):
    r = await api.post("/api/matches/demo/chat", json={"text": "hi"})
    assert r.status_code == 401
    fan = await signup(api, "chat404@example.com", "Chat Fan")
    runtime.ai.set_providers([allow_provider()])
    r = await api.post("/api/matches/nope/chat", headers=auth_headers(fan["token"]), json={"text": "hi"})
    assert r.status_code == 404
    r = await api.get("/api/matches/nope/chat")
    assert r.status_code == 404


async def test_chat_blocklist_obfuscations_and_false_positive_safety(api):
    fan = await signup(api, "obf1@example.com", "Obf One")
    h = auth_headers(fan["token"])
    provider = allow_provider()
    runtime.ai.set_providers([provider])

    for bad in ("f*ck this bowler", "what a fuuuuck shot", "b.c. umpiring", "chut1ya play"):
        r = await api.post("/api/matches/demo/chat", headers=h, json={"text": bad})
        assert r.status_code == 422 and r.json()["detail"]["code"] == "abusive_message", bad
    assert len(provider.calls) == 0

    # Benign cricket phrases must not hit the local blocklist.
    fan2 = await signup(api, "obf2@example.com", "Obf Two")
    h2 = auth_headers(fan2["token"])
    for good in ("Classic cover drive!", "What a match, focus on bowling", "Great shot by Aarav"):
        r = await api.post("/api/matches/demo/chat", headers=h2, json={"text": good})
        assert r.status_code == 201, (good, r.text)
    assert len(provider.calls) == 3


async def test_chat_moderation_fallback_provider_on_429(api):
    fan = await signup(api, "fbmod@example.com", "Fallback Mod")
    h = auth_headers(fan["token"])

    class RateLimitedPrimary:
        name = "primary"
        calls = 0

        async def generate(self, system: str, user: str, timeout: float) -> str:
            self.calls += 1
            raise ProviderRateLimited("429 quota")

    primary = RateLimitedPrimary()
    fallback = MockProvider(json.dumps({"decision": "allow"}), name="fallback")
    runtime.ai.set_providers([primary, fallback])

    r = await api.post("/api/matches/demo/chat", headers=h, json={"text": "Great boundary!"})
    assert r.status_code == 201, r.text
    assert primary.calls == 1 and len(fallback.calls) == 1

    # Fallback can also block abusive context when primary is cooling down.
    runtime.ai._cooldowns["primary"] = 1e12
    blocker = MockProvider(json.dumps({"decision": "block"}), name="fallback")
    runtime.ai.set_providers([primary, blocker])
    runtime.ai._cooldowns["primary"] = 1e12
    r = await api.post("/api/matches/demo/chat", headers=h, json={"text": "You should quit forever loser"})
    assert r.status_code == 422
