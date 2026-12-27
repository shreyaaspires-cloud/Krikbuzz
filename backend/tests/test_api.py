from __future__ import annotations

import asyncio
import random

import pytest

from app import runtime
from app.scoring import BUCKETS
from tests.conftest import ADMIN_EMAIL, ADMIN_PASSWORD, admin_token, auth_headers, db_conn, signup

# Roll values for weighted outcome selection (cumulative weights over 100):
# dot 25, single 32, double 10, triple 2, boundary 13, six 7, wide 5, no-ball 2, wicket 4
ROLL_DOT = 0.10
ROLL_SINGLE = 0.40
ROLL_DOUBLE = 0.60
ROLL_BOUNDARY = 0.75
ROLL_SIX = 0.85
ROLL_WIDE = 0.91
ROLL_NO_BALL = 0.95
ROLL_WICKET = 0.99


def set_roll(roll: float) -> None:
    rng = random.Random(1234)
    rng.random = lambda: roll  # type: ignore[method-assign]
    runtime.game.rng = rng


async def step(n: int = 1) -> None:
    for _ in range(n):
        await runtime.game.step("demo")


async def test_health_and_contract_shapes(api):
    r = await api.get("/api/health")
    assert r.status_code == 200 and r.json() == {"status": "ok"}

    r = await api.get("/api/matches")
    assert r.status_code == 200
    matches = r.json()["matches"]
    assert len(matches) >= 1
    demo = next(m for m in matches if m["id"] == "demo")
    for key in ("id", "title", "team_a", "team_b", "status", "score", "last_seq", "cycle", "innings", "predictionTarget"):
        assert key in demo
    assert demo["predictionTarget"] == {"innings": 1, "over": 1}
    assert demo["score"] == {"runs": 0, "wickets": 0, "balls": 0, "overs": "0.0", "run_rate": 0.0, "target": None}

    r = await api.get("/api/matches/demo")
    assert r.status_code == 200
    snap = r.json()
    assert snap["team_a"] == "Mumbai Blues" and snap["team_b"] == "Coastal Gold"
    assert snap["last_seq"] == 0 and snap["predictionTarget"] == {"innings": 1, "over": 1}

    r = await api.get("/api/matches/nope")
    assert r.status_code == 404
    assert r.json()["detail"]["code"] == "match_not_found"
    assert "message" in r.json()["detail"]

    r = await api.get("/api/matches/nope/balls")
    assert r.status_code == 404

    r = await api.get("/api/matches/demo/balls?since=abc")
    assert r.status_code == 422
    r = await api.get("/api/matches/demo/balls?since=-1")
    assert r.status_code == 422
    r = await api.get("/api/matches/demo/balls?since=5")
    assert r.status_code == 409 and r.json()["detail"]["code"] == "future_cursor"
    r = await api.get("/api/matches/demo/balls?since=0")
    assert r.status_code == 200 and r.json() == {"balls": []}

    r = await api.get("/api/matches/demo/leaderboard")
    assert r.status_code == 200
    body = r.json()
    assert body == {"leaderboard": [], "entries": []}

    r = await api.get("/api/matches/demo/summary")
    assert r.status_code == 200 and r.json() == {"summaries": []}

    r = await api.get("/api/matches/demo/chat")
    assert r.status_code == 200 and r.json() == {"messages": []}

    r = await api.get("/api/matches/demo/recent?limit=50")
    assert r.status_code == 200 and r.json() == {"balls": [], "last_seq": 0}

    r = await api.get("/api/does-not-exist")
    assert r.status_code == 404
    assert r.json()["detail"]["code"] == "not_found"


async def test_auth_flow_and_validation(api):
    r = await api.post(
        "/api/auth/signup",
        json={"email": "  Fan.Mixed@Example.COM ", "password": "Password123", "name": "  Mixed Fan ", "role": "admin"},
    )
    assert r.status_code == 201, r.text
    body = r.json()
    assert body["user"]["email"] == "fan.mixed@example.com"
    assert body["user"]["name"] == "Mixed Fan"
    assert body["user"]["role"] == "fan"  # role escalation via signup is ignored
    assert "password_hash" not in body["user"] and "password" not in body["user"]
    token = body["token"]

    r = await api.post(
        "/api/auth/signup",
        json={"email": "FAN.MIXED@example.com", "password": "Password123", "name": "Dup"},
    )
    assert r.status_code == 409 and r.json()["detail"]["code"] == "email_taken"

    for bad in (
        {"email": "not-an-email", "password": "Password123", "name": "X"},
        {"email": "a@b.co", "password": "short", "name": "X"},
        {"email": "a@b.co", "password": "Password123", "name": "   "},
        {"email": "a@b.co", "password": "x" * 129, "name": "X"},
    ):
        r = await api.post("/api/auth/signup", json=bad)
        assert r.status_code == 422, (bad, r.text)
        assert set(r.json()["detail"]) == {"code", "message"}

    r = await api.post("/api/auth/login", json={"email": "fan.mixed@example.com", "password": "WrongPass1"})
    assert r.status_code == 401 and r.json()["detail"]["code"] == "invalid_credentials"
    r = await api.post("/api/auth/login", json={"email": "missing@example.com", "password": "Password123"})
    assert r.status_code == 401

    r = await api.post("/api/auth/login", json={"email": " FAN.MIXED@example.com ", "password": "Password123"})
    assert r.status_code == 200
    login = r.json()
    assert login["user"]["role"] == "fan" and login["token"]

    r = await api.get("/api/me")
    assert r.status_code == 401 and r.json()["detail"]["code"] == "unauthorized"
    r = await api.get("/api/me", headers=auth_headers("garbage.token.value"))
    assert r.status_code == 401
    r = await api.get("/api/me", headers=auth_headers(token))
    assert r.status_code == 200
    me = r.json()
    assert me["user"]["email"] == "fan.mixed@example.com"
    assert me["stats"]["points"] == 0 and me["stats"]["accuracy"] == 0.0
    assert me["history"] == []

    r = await api.post("/api/auth/login", json={"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD})
    assert r.status_code == 200 and r.json()["user"]["role"] == "admin"


async def test_role_checks_against_db(api):
    fan = await signup(api, "rolefan@example.com", "Role Fan")
    admin = await admin_token(api)

    r = await api.post("/api/matches/demo/simulate")
    assert r.status_code == 401
    r = await api.post("/api/matches/demo/simulate", headers=auth_headers(fan["token"]))
    assert r.status_code == 403 and r.json()["detail"]["code"] == "forbidden"
    r = await api.post("/api/matches/demo/simulate", headers=auth_headers("bad"))
    assert r.status_code == 401
    r = await api.post("/api/matches/demo/simulate", headers=auth_headers(admin))
    assert r.status_code == 200 and r.json() == {"ok": True}

    # Admin is not a fan: fan-only endpoints reject admin.
    r = await api.post("/api/matches/demo/predictions", headers=auth_headers(admin), json={"innings": 1, "over": 1, "bucket": "0-5"})
    assert r.status_code == 403
    r = await api.post("/api/matches/demo/chat", headers=auth_headers(admin), json={"text": "hi"})
    assert r.status_code == 403
    r = await api.post("/api/matches/demo/ask", headers=auth_headers(admin), json={"question": "score?"})
    assert r.status_code == 403
    r = await api.get("/api/me", headers=auth_headers(admin))
    assert r.status_code == 200 and r.json()["user"]["role"] == "admin"

    # Role is checked in the DB, not trusted from the token.
    with db_conn() as conn:
        conn.execute("UPDATE krikbuzz.users SET role='admin' WHERE email='rolefan@example.com'")
    r = await api.post("/api/matches/demo/simulate", headers=auth_headers(fan["token"]))
    assert r.status_code == 200
    with db_conn() as conn:
        conn.execute("UPDATE krikbuzz.users SET role='fan' WHERE email=%s", (ADMIN_EMAIL,))
        conn.execute("UPDATE krikbuzz.users SET password_hash=password_hash WHERE email=%s", (ADMIN_EMAIL,))
    r = await api.post("/api/matches/demo/simulate", headers=auth_headers(admin))
    assert r.status_code == 403
    with db_conn() as conn:
        conn.execute("UPDATE krikbuzz.users SET role='admin' WHERE email=%s", (ADMIN_EMAIL,))


async def test_ball_persistence_restart_and_replay(api):
    admin = await admin_token(api)
    set_roll(ROLL_DOT)
    r = await api.post("/api/matches/demo/simulate", headers=auth_headers(admin))
    assert r.status_code == 200 and r.json() == {"ok": True}

    r = await api.get("/api/matches/demo/balls?since=0")
    balls = r.json()["balls"]
    assert len(balls) == 1
    b = balls[0]
    assert b["type"] == "ball" and b["seq"] == 1 and b["cycle"] == 1 and b["innings"] == 1
    assert b["over"] == 1 and b["ball"] == 1 and b["label"] == "0.1"
    assert b["is_legal"] is True and b["batter"] == "Aarav Rao"
    assert b["bowler"] in ("Rohan Shah", "Kunal Desai", "Aditya Iyer", "Aman Singh", "Varun Sethi", "Krish Dutta", "Nikhil Paul", "Harsh Soni", "Samar Roy", "Mihir Jain", "Dhruv Kale")
    assert b["runs_bat"] == 0 and b["extras"] == 0 and b["runs"] == 0 and b["extra_type"] is None
    assert b["wicket"] is False and b["wicket_type"] is None
    assert b["commentary"] and b["commentary_status"] == "pending"
    assert b["score"] == {"runs": 0, "wickets": 0, "balls": 1, "overs": "0.1", "run_rate": 0.0, "target": None}
    assert b["created_at"].endswith("Z")

    with db_conn() as conn:
        assert conn.execute("SELECT count(*) FROM krikbuzz.balls").fetchone()[0] == 1

    # Snapshot and scorecard agree.
    snap = (await api.get("/api/matches/demo")).json()
    assert snap["last_seq"] == 1 and snap["score"]["overs"] == "0.1"
    assert len(snap["this_over"]) == 1 and snap["this_over"][0]["seq"] == 1
    sc = (await api.get("/api/matches/demo/scorecard")).json()
    assert sc["total"]["adds_up"] is True and sc["total"]["runs"] == 0
    assert sc["batting"][0]["name"] == "Aarav Rao" and sc["batting"][0]["balls"] == 1
    assert sc["batting"][0]["how_out"] == "not out"

    # Simulate a process restart: clear all in-memory hub state, then continue from DB.
    await step(2)
    runtime.hub.reset()
    r = await api.post("/api/matches/demo/simulate", headers=auth_headers(admin))
    assert r.status_code == 200
    snap = (await api.get("/api/matches/demo")).json()
    assert snap["last_seq"] == 4 and snap["score"]["balls"] == 4 and snap["score"]["overs"] == "0.4"
    balls = (await api.get("/api/matches/demo/balls?since=0")).json()["balls"]
    assert [b["seq"] for b in balls] == [1, 2, 3, 4]
    after2 = (await api.get("/api/matches/demo/balls?since=2")).json()["balls"]
    assert [b["seq"] for b in after2] == [3, 4]
    with db_conn() as conn:
        assert conn.execute("SELECT count(*) FROM krikbuzz.balls").fetchone()[0] == 4

    recent = (await api.get("/api/matches/demo/recent?limit=2")).json()
    assert [b["seq"] for b in recent["balls"]] == [3, 4] and recent["last_seq"] == 4


async def test_varied_deliveries_snapshot_and_scorecard_totals(api):
    runtime.game.rng = random.Random(99)
    seen = {"wide": 0, "no_ball": 0, "wicket": 0}
    for i in range(60):
        await step(1)
        if i % 10 == 0 or i == 59:
            balls = (await api.get("/api/matches/demo/balls?since=0")).json()["balls"]
            for b in balls:
                if b["extra_type"]:
                    seen[b["extra_type"]] = seen.get(b["extra_type"], 0) + 1
                if b["wicket"]:
                    seen["wicket"] += 1
            # Cumulative score in every ball snapshot matches the final ball snapshot.
            snap = (await api.get("/api/matches/demo")).json()
            current_innings_balls = [b for b in balls if b["cycle"] == snap["cycle"] and b["innings"] == snap["innings"]]
            last = current_innings_balls[-1]
            assert last["score"]["runs"] == snap["score"]["runs"]
            assert last["score"]["wickets"] == snap["score"]["wickets"]
            assert last["score"]["balls"] == snap["score"]["balls"]
            # Alternating overs / labels never use .0 for legal balls.
            for b in balls:
                if b["is_legal"]:
                    assert not b["label"].endswith(".0")
                    assert b["runs"] == b["runs_bat"] + b["extras"]
                    assert b["extras"] == 0
                else:
                    assert b["extras"] == 1 and b["runs"] == b["runs_bat"] + 1
                    assert b["extra_type"] in ("wide", "no_ball")
                if b["extra_type"] == "wide":
                    assert b["runs_bat"] == 0 and b["is_legal"] is False
                if b["wicket"]:
                    assert b["is_legal"] is True and b["runs_bat"] == 0
            sc = (await api.get("/api/matches/demo/scorecard")).json()
            assert sc["total"]["adds_up"] is True
            assert sc["total"]["batter_runs"] + sc["total"]["extras_total"] == sc["total"]["runs"]
            assert sum(b["runs"] for b in sc["batting"]) == sc["total"]["batter_runs"]
            assert sc["extras"]["total"] == sc["extras"]["wides"] + sc["extras"]["no_balls"]
            assert sc["total"]["runs"] == snap["score"]["runs"]
            assert sc["total"]["wickets"] == snap["score"]["wickets"]
            assert sc["total"]["overs"] == snap["score"]["overs"]
            # Extras in DB only count wides/no-balls.
            with db_conn() as conn:
                row = conn.execute(
                    "SELECT COALESCE(SUM(extras),0) FROM krikbuzz.balls WHERE match_id='demo' AND cycle_id=%s AND innings=%s",
                    (snap["cycle"], snap["innings"]),
                ).fetchone()
                assert row[0] == sc["extras"]["total"]
    assert seen["wide"] + seen["no_ball"] > 0 and seen["wicket"] > 0


async def test_predictions_flow_buckets_leaderboard_and_me(api):
    fan = await signup(api, "pred1@example.com", "Pred One")
    h = auth_headers(fan["token"])

    r = await api.post("/api/matches/demo/predictions", headers=h, json={"innings": 1, "over": 1, "bucket": "12"})
    assert r.status_code == 422 and r.json()["detail"]["code"] == "invalid_bucket"
    r = await api.post("/api/matches/demo/predictions", headers=h, json={"innings": 2, "over": 1, "bucket": "0-5"})
    assert r.status_code == 409
    r = await api.post("/api/matches/demo/predictions", headers=h, json={"innings": 1, "over": 2, "bucket": "0-5"})
    assert r.status_code == 409

    r = await api.post("/api/matches/demo/predictions", headers=h, json={"innings": 1, "over": 1, "bucket": "0-5"})
    assert r.status_code == 201, r.text
    row = r.json()
    assert row["status"] == "pending" and row["points"] is None
    assert row["cycle"] == 1 and row["innings"] == 1 and row["over"] == 1 and row["bucket"] == "0-5"
    assert row["user_id"] == fan["user"]["id"] and row["id"]

    r = await api.post("/api/matches/demo/predictions", headers=h, json={"innings": 1, "over": 1, "bucket": "6-10"})
    assert r.status_code == 409 and r.json()["detail"]["code"] == "duplicate_prediction"

    set_roll(ROLL_DOT)
    await step(5)
    snap = (await api.get("/api/matches/demo")).json()
    assert snap["score"]["overs"] == "0.5" and snap["predictionTarget"] == {"innings": 1, "over": 2}
    # Locked once the over has started.
    r = await api.post("/api/matches/demo/predictions", headers=h, json={"innings": 1, "over": 1, "bucket": "0-5"})
    assert r.status_code == 409 and r.json()["detail"]["code"] == "prediction_locked"
    r = await api.post("/api/matches/demo/predictions", headers=h, json={"innings": 1, "over": 2, "bucket": "6-10"})
    assert r.status_code == 201

    # 6th legal ball completes over 1 with 0 runs -> 0-5 exact -> +10.
    await step(1)
    lb = (await api.get("/api/matches/demo/leaderboard")).json()
    assert lb["leaderboard"] == lb["entries"]
    assert lb["leaderboard"] == [{"rank": 1, "user_id": fan["user"]["id"], "name": "Pred One", "points": 10}]
    mine = (await api.get("/api/matches/demo/predictions/me", headers=h)).json()["predictions"]
    by_over = {p["over"]: p for p in mine}
    assert by_over[1]["status"] == "scored" and by_over[1]["points"] == 10 and by_over[1]["over_runs"] == 0
    assert by_over[2]["status"] == "pending" and by_over[2]["points"] is None
    assert by_over[2]["over_bucket"] if "over_bucket" in by_over[2] else True

    # Over 2: 0 runs, predicted 6-10 -> adjacent -> +3 (total 13).
    await step(6)
    mine = (await api.get("/api/matches/demo/predictions/me", headers=h)).json()["predictions"]
    by_over = {p["over"]: p for p in mine}
    assert by_over[2]["status"] == "scored" and by_over[2]["points"] == 3
    lb = (await api.get("/api/matches/demo/leaderboard")).json()["leaderboard"]
    assert lb[0]["points"] == 13

    # Fan 2: 11+ on over 3 with six boundaries (24 runs) -> exact +10.
    fan2 = await signup(api, "pred2@example.com", "Pred Two")
    h2 = auth_headers(fan2["token"])
    r = await api.post("/api/matches/demo/predictions", headers=h2, json={"innings": 1, "over": 3, "bucket": "11+"})
    assert r.status_code == 201
    set_roll(ROLL_SIX)
    await step(6)
    lb = (await api.get("/api/matches/demo/leaderboard")).json()["leaderboard"]
    assert [e["name"] for e in lb] == ["Pred One", "Pred Two"]
    assert [e["points"] for e in lb] == [13, 10] and [e["rank"] for e in lb] == [1, 2]

    # Fan 3: 0-5 on over 4 with six sixes (36 runs) -> non-adjacent -> 0.
    fan3 = await signup(api, "pred3@example.com", "Pred Three")
    h3 = auth_headers(fan3["token"])
    r = await api.post("/api/matches/demo/predictions", headers=h3, json={"innings": 1, "over": 4, "bucket": "0-5"})
    assert r.status_code == 201
    await step(6)
    mine3 = (await api.get("/api/matches/demo/predictions/me", headers=h3)).json()["predictions"]
    assert mine3[0]["status"] == "scored" and mine3[0]["points"] == 0 and mine3[0]["over_runs"] == 36
    lb = (await api.get("/api/matches/demo/leaderboard")).json()["leaderboard"]
    assert [e["name"] for e in lb] == ["Pred One", "Pred Two", "Pred Three"]
    assert lb[2]["points"] == 0

    me = (await api.get("/api/me", headers=h)).json()
    assert me["stats"]["points"] == 13
    assert me["stats"]["predictions_total"] == 2 and me["stats"]["predictions_scored"] == 2
    assert me["stats"]["exact"] == 1 and me["stats"]["correct"] == 2
    assert me["stats"]["accuracy"] == 100.0
    assert len(me["history"]) == 2


async def test_prediction_locks_on_first_delivery_even_wide_and_free_hit_rules(api):
    fan = await signup(api, "widefan@example.com", "Wide Fan")
    h = auth_headers(fan["token"])
    r = await api.post("/api/matches/demo/predictions", headers=h, json={"innings": 1, "over": 1, "bucket": "0-5"})
    assert r.status_code == 201
    set_roll(ROLL_WIDE)
    await step(1)
    snap = (await api.get("/api/matches/demo")).json()
    assert snap["score"] == {"runs": 1, "wickets": 0, "balls": 0, "overs": "0.0", "run_rate": 0.0, "target": None}
    assert snap["predictionTarget"] == {"innings": 1, "over": 2}
    r = await api.post("/api/matches/demo/predictions", headers=h, json={"innings": 1, "over": 1, "bucket": "0-5"})
    assert r.status_code == 409 and r.json()["detail"]["code"] == "prediction_locked"
    r = await api.post("/api/matches/demo/predictions", headers=h, json={"innings": 1, "over": 2, "bucket": "0-5"})
    assert r.status_code == 201

    ball = (await api.get("/api/matches/demo/balls?since=0")).json()["balls"][0]
    assert ball["extra_type"] == "wide" and ball["is_legal"] is False and ball["runs"] == 1 and ball["ball"] == 0
    # Six legal dots complete over 1: total over runs = 1 (extras included) -> 0-5 exact +10.
    set_roll(ROLL_DOT)
    await step(6)
    mine = {p["over"]: p for p in (await api.get("/api/matches/demo/predictions/me", headers=h)).json()["predictions"]}
    assert mine[1]["status"] == "scored" and mine[1]["points"] == 10 and mine[1]["over_runs"] == 1
    balls = (await api.get("/api/matches/demo/balls?since=0")).json()["balls"]
    assert balls[6]["label"] == "0.6" and balls[6]["score"]["overs"] == "1.0"

    # No-ball + free hit: no-ball adds 1 extra and bat runs (4 with our forced roll), sets free hit.
    set_roll(ROLL_NO_BALL)
    await step(1)
    snap = (await api.get("/api/matches/demo")).json()
    assert snap["free_hit"] is True
    nb = (await api.get("/api/matches/demo/balls?since=7")).json()["balls"][0]
    assert nb["extra_type"] == "no_ball" and nb["is_legal"] is False
    assert nb["extras"] == 1 and nb["runs_bat"] == 4 and nb["runs"] == 5
    assert nb["score"]["balls"] == 6  # legal balls unchanged (still 1.0)
    # Wicket outcome on a free hit is suppressed.
    set_roll(ROLL_WICKET)
    await step(1)
    b8 = (await api.get("/api/matches/demo/balls?since=8")).json()["balls"][0]
    assert b8["wicket"] is False and b8["kind"] if "kind" in b8 else True
    assert b8["is_legal"] is True and b8["runs"] == 0
    snap = (await api.get("/api/matches/demo")).json()
    assert snap["score"]["wickets"] == 0 and snap["free_hit"] is False
    # Next legal delivery: free hit consumed, wicket counts.
    await step(1)
    b9 = (await api.get("/api/matches/demo/balls?since=9")).json()["balls"][0]
    assert b9["wicket"] is True and b9["wicket_type"] in ("bowled", "caught", "lbw")
    snap = (await api.get("/api/matches/demo")).json()
    assert snap["score"]["wickets"] == 1


async def test_void_on_all_out_and_chase_new_cycle(api):
    fan = await signup(api, "voidfan@example.com", "Void Fan")
    h = auth_headers(fan["token"])
    # Predict over 1 (0-5) and over 2 (0-5).
    assert (await api.post("/api/matches/demo/predictions", headers=h, json={"innings": 1, "over": 1, "bucket": "0-5"})).status_code == 201
    set_roll(ROLL_WICKET)
    await step(1)
    snap = (await api.get("/api/matches/demo")).json()
    assert snap["predictionTarget"] == {"innings": 1, "over": 2}
    assert (await api.post("/api/matches/demo/predictions", headers=h, json={"innings": 1, "over": 2, "bucket": "0-5"})).status_code == 201
    # Nine more wickets: over 1 completes with 6 wickets (0 runs), then 10th wicket falls in over 2 (4th ball).
    await step(9)
    balls = (await api.get("/api/matches/demo/balls?since=0")).json()["balls"]
    assert len(balls) == 10
    assert all(b["wicket"] for b in balls)
    # Over 1 completed at ball 6 and settled the over-1 prediction (+10); over 2 ended mid-over -> void.
    mine = {p["over"]: p for p in (await api.get("/api/matches/demo/predictions/me", headers=h)).json()["predictions"]}
    assert mine[1]["status"] == "scored" and mine[1]["points"] == 10
    assert mine[2]["status"] == "void" and mine[2]["points"] is None

    snap = (await api.get("/api/matches/demo")).json()
    assert snap["cycle"] == 1 and snap["innings"] == 2
    assert snap["batting_team"] == "gold" and snap["bowling_team"] == "blue"
    assert snap["score"]["target"] == 1 and snap["last_seq"] == 10
    assert snap["predictionTarget"] == {"innings": 2, "over": 1}
    assert snap["runs_needed"] == 1 and snap["balls_remaining"] == 120 and snap["required_rate"] == 0.05

    with db_conn() as conn:
        over_states = dict(conn.execute(
            "SELECT over_no, state FROM krikbuzz.overs WHERE match_id='demo' AND cycle_id=1 AND innings=1 ORDER BY over_no"
        ).fetchall())
        assert over_states == {1: "completed", 2: "void", 3: "void"}
        assert conn.execute("SELECT status FROM krikbuzz.innings WHERE match_id='demo' AND cycle_id=1 AND innings=1").fetchone()[0] == "completed"
        assert conn.execute("SELECT status, target FROM krikbuzz.innings WHERE cycle_id=1 AND innings=2").fetchone() == ("live", 1)
        assert conn.execute("SELECT count(*) FROM krikbuzz.innings_summaries WHERE cycle_id=1 AND innings=1").fetchone()[0] == 1

    summary = (await api.get("/api/matches/demo/summary")).json()["summaries"]
    assert len(summary) == 1 and summary[0]["innings"] == 1 and summary[0]["cycle"] == 1
    assert len(summary[0]["highlights"]) == 3
    kinds = {h_["kind"] for h_ in summary[0]["highlights"]}
    assert kinds == {"top_scorer", "best_bowler", "biggest_over"}

    # Second innings: gold chases 1 run with a six on the first ball -> new cycle starts.
    set_roll(ROLL_SIX)
    await step(1)
    snap = (await api.get("/api/matches/demo")).json()
    assert snap["cycle"] == 2 and snap["innings"] == 1 and snap["last_seq"] == 11
    assert snap["team_a"] == "Mumbai Blues" and snap["team_b"] == "Coastal Gold"
    assert snap["score"]["runs"] == 0 and snap["score"]["overs"] == "0.0" and snap["score"]["target"] is None
    assert snap["predictionTarget"] == {"innings": 1, "over": 1}
    assert snap["last_result"] == "Coastal Gold won by 10 wickets"
    assert snap["last_result_cycle"] == 1
    # Previous ball snapshot keeps the final score of the ended innings.
    last = (await api.get("/api/matches/demo/balls?since=10")).json()["balls"][0]
    assert last["innings"] == 2 and last["cycle"] == 1 and last["score"]["runs"] == 6 and last["score"]["target"] == 1
    with db_conn() as conn:
        row = conn.execute("SELECT status, result FROM krikbuzz.cycles WHERE match_id='demo' AND cycle_id=1").fetchone()
        assert row[0] == "completed" and row[1] == "Coastal Gold won by 10 wickets"
        assert conn.execute("SELECT count(*) FROM krikbuzz.cycles WHERE match_id='demo'").fetchone()[0] == 2
    # Leaderboard points are cumulative across cycles.
    lb = (await api.get("/api/matches/demo/leaderboard")).json()["leaderboard"]
    assert lb[0]["points"] == 10
    # Predictions now target the new cycle/innings over 1.
    r = await api.post("/api/matches/demo/predictions", headers=h, json={"innings": 1, "over": 1, "bucket": "11+"})
    assert r.status_code == 201
    assert r.json()["cycle"] == 2


async def test_concurrent_predictions_and_step(api):
    fan = await signup(api, "conc1@example.com", "Conc One")
    fan2 = await signup(api, "conc2@example.com", "Conc Two")
    h1, h2 = auth_headers(fan["token"]), auth_headers(fan2["token"])
    body = {"innings": 1, "over": 1, "bucket": "6-10"}

    r1, r2 = await asyncio.gather(
        api.post("/api/matches/demo/predictions", headers=h1, json=body),
        api.post("/api/matches/demo/predictions", headers=h1, json=body),
    )
    assert sorted([r1.status_code, r2.status_code]) == [201, 409]

    # Different fans can predict the same open over concurrently.
    fan3 = await signup(api, "conc3@example.com", "Conc Three")
    h3 = auth_headers(fan3["token"])
    r3, r4 = await asyncio.gather(
        api.post("/api/matches/demo/predictions", headers=h2, json=body),
        api.post("/api/matches/demo/predictions", headers=h3, json=body),
    )
    assert sorted([r3.status_code, r4.status_code]) == [201, 201]

    # Prediction racing with the first delivery of the target over: either accepted before the
    # lock or rejected with 409; the server never 500s and seq stays dense.
    fan4 = await signup(api, "conc4@example.com", "Conc Four")
    admin = await admin_token(api)
    r5, r6 = await asyncio.gather(
        api.post("/api/matches/demo/predictions", headers=auth_headers(fan4["token"]), json=body),
        api.post("/api/matches/demo/simulate", headers=auth_headers(admin)),
    )
    assert r6.status_code == 200
    assert r5.status_code in (201, 409)
    balls = (await api.get("/api/matches/demo/balls?since=0")).json()["balls"]
    assert [b["seq"] for b in balls] == [1]
    expected = 4 if r5.status_code == 201 else 3
    with db_conn() as conn:
        assert conn.execute("SELECT count(*) FROM krikbuzz.predictions").fetchone()[0] == expected


async def test_predictions_offer_next_over_at_14_2(api):
    set_roll(ROLL_DOT)
    # 86 legal balls -> 14.2; over 15 is in progress, the open target must be over 16.
    for _ in range(86):
        await runtime.game.step("demo")
    snap = (await api.get("/api/matches/demo")).json()
    assert snap["score"]["overs"] == "14.2" and snap["score"]["balls"] == 86
    assert snap["predictionTarget"] == {"innings": 1, "over": 16}
    # At the boundary (15 overs = 90 balls), before the first ball of over 16, target is still 16.
    await step(4)
    snap = (await api.get("/api/matches/demo")).json()
    assert snap["score"]["overs"] == "15.0"
    assert snap["predictionTarget"] == {"innings": 1, "over": 16}


async def test_full_cycle_rollover_seeded(api):
    runtime.game.rng = random.Random(2026)
    prev_seq = 0
    for _ in range(400):
        result = await runtime.game.step("demo")
        assert result["seq"] == prev_seq + 1
        prev_seq = result["seq"]
        state = (await api.get("/api/matches/demo")).json()
        if state["cycle"] >= 2:
            break
    else:
        pytest.fail("cycle did not roll over within 400 balls")
    snap = (await api.get("/api/matches/demo")).json()
    assert snap["cycle"] == 2 and snap["innings"] == 1
    assert snap["last_seq"] == prev_seq and snap["last_result"]
    assert snap["predictionTarget"] == {"innings": 1, "over": 1}
    balls = (await api.get("/api/matches/demo/balls?since=0")).json()["balls"]
    assert [b["seq"] for b in balls] == list(range(1, prev_seq + 1))
    # Every cycle-1 innings is complete and summaries exist for both innings.
    with db_conn() as conn:
        assert conn.execute("SELECT count(*) FROM krikbuzz.innings_summaries WHERE cycle_id=1").fetchone()[0] == 2
        assert conn.execute("SELECT count(*) FROM krikbuzz.cycles WHERE status='completed'").fetchone()[0] == 1
        assert conn.execute("SELECT count(*) FROM krikbuzz.overs WHERE match_id='demo' AND cycle_id=1 AND innings IN (1,2) AND state IN ('open','started')").fetchone()[0] == 0
        # No pending predictions left from cycle 1.
        assert conn.execute("SELECT count(*) FROM krikbuzz.predictions WHERE cycle_id=1 AND status='pending'").fetchone()[0] == 0
    # Ball snapshots in cycle 1 are immutable: final ball of first innings holds a completed score.
    first_inn_end = next(b for b in balls if b["cycle"] == 1 and b["innings"] == 1 and b["score"]["balls"] == 120 or b["wicket"] and b["score"]["wickets"] == 10)
    assert first_inn_end["score"]["overs"] in ("20.0",) or first_inn_end["score"]["wickets"] == 10
    sc = (await api.get("/api/matches/demo/scorecard")).json()
    assert sc["cycle"] == 2 and sc["innings"] == 1 and sc["total"]["adds_up"] is True
