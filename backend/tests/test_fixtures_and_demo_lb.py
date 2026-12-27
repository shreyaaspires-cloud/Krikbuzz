from __future__ import annotations

import pytest

from app import runtime
from app.scoring import FIXTURE_IDS
from tests.conftest import auth_headers, signup


async def test_four_independent_fixtures_exist_with_demo_first(api):
    r = await api.get("/api/matches")
    assert r.status_code == 200, r.text
    matches = r.json()["matches"]
    ids = [m["id"] for m in matches]
    assert ids[0] == "demo"
    for fid in FIXTURE_IDS:
        assert fid in ids, (fid, ids)

    # Step demo and pune-delhi independently; sequences and scores stay isolated.
    await runtime.game.step("demo")
    await runtime.game.step("demo")
    await runtime.game.step("pune-delhi")

    d_balls = (await api.get("/api/matches/demo/balls?since=0")).json()["balls"]
    p_balls = (await api.get("/api/matches/pune-delhi/balls?since=0")).json()["balls"]
    c_balls = (await api.get("/api/matches/chennai-kolkata/balls?since=0")).json()["balls"]

    assert [b["seq"] for b in d_balls] == [1, 2]
    assert [b["seq"] for b in p_balls] == [1]
    assert c_balls == []
    assert d_balls[0]["batter"] != p_balls[0]["batter"]
    assert all(b["batting_team"] == "blue" for b in d_balls)
    assert all(b["batting_team"] == "pune" for b in p_balls)


async def test_ask_scopes_players_to_requested_fixture(api):
    fan = await signup(api, "scope@example.com", "Scope Fan")
    h = auth_headers(fan["token"])
    await runtime.game.step("pune-delhi")
    runtime.ai.set_providers([])

    # Aarav Rao belongs to Mumbai Blues (demo), NOT Pune Falcons vs Delhi Royals.
    r_cross = await api.post(
        "/api/matches/pune-delhi/ask",
        headers=h,
        json={"question": "What are Aarav Rao's stats?"},
    )
    assert r_cross.status_code == 200
    assert r_cross.headers["X-Ask-Supported"] == "false"

    # Match situation intent works on live data and never fabricates a win probability.
    r_sit = await api.post(
        "/api/matches/pune-delhi/ask",
        headers=h,
        json={"question": "Who do you think will win the match?"},
    )
    assert r_sit.status_code == 200
    assert r_sit.headers["X-Ask-Intent"] == "match_situation"
    assert "not a win probability" in r_sit.json()["answer"].lower()


async def test_demo_standings_isolated_from_official_leaderboard(api):
    r_off = await api.get("/api/matches/demo/leaderboard")
    assert r_off.status_code == 200
    assert r_off.json()["leaderboard"] == []

    r_demo = await api.get("/api/matches/demo/leaderboard/demo")
    assert r_demo.status_code == 200
    body = r_demo.json()
    assert body["demo"] is True
    assert len(body["leaderboard"]) == 12
    assert all(row["is_demo"] is True for row in body["leaderboard"])
    assert all("email" not in row and "password" not in row for row in body["leaderboard"])

    # Repeated requests remain deterministic and duplicate-free.
    r_demo2 = await api.get("/api/matches/demo/leaderboard/demo")
    assert [r["user_id"] for r in r_demo2.json()["leaderboard"]] == [
        r["user_id"] for r in body["leaderboard"]
    ]

    # Official leaderboard remains untouched by demo standings.
    r_off2 = await api.get("/api/matches/demo/leaderboard")
    assert r_off2.json()["leaderboard"] == []

    # Public profile endpoint returns stats without secrets.
    first_id = body["leaderboard"][0]["user_id"]
    rp = await api.get(f"/api/matches/demo/leaderboard/profile/{first_id}")
    assert rp.status_code == 200
    prof = rp.json()
    assert prof["user_id"] == first_id and prof["is_demo"] is True
    assert "email" not in prof and "password_hash" not in prof
