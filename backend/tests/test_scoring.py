from __future__ import annotations

import random

from app.scoring import (
    BUCKETS,
    InningsState,
    MatchState,
    bucket_for_runs,
    choose_bowler,
    fallback_commentary,
    overs_display,
    play_ball,
    play_delivery,
    points_for,
    run_rate,
)


def force_rng(roll: float) -> random.Random:
    rng = random.Random(7)
    rng.random = lambda: roll  # type: ignore[method-assign]
    return rng


def base_state(**inn_kwargs) -> MatchState:
    return MatchState(cycle=1, innings=1, team_first="blue", team_second="gold", inn=InningsState(**inn_kwargs))


def test_helpers_and_bucket_edges():
    assert overs_display(0) == "0.0"
    assert overs_display(39) == "6.3"
    assert overs_display(120) == "20.0"
    assert run_rate(0, 0) == 0.0
    assert run_rate(61, 39) == 9.38
    assert bucket_for_runs(5) == "0-5"
    assert bucket_for_runs(6) == "6-10"
    assert bucket_for_runs(10) == "6-10"
    assert bucket_for_runs(11) == "11+"
    assert BUCKETS == ("0-5", "6-10", "11+")
    assert points_for("0-5", 5) == 10
    assert points_for("6-10", 6) == 10
    assert points_for("6-10", 10) == 10
    assert points_for("11+", 11) == 10
    assert points_for("0-5", 6) == 3
    assert points_for("6-10", 5) == 3
    assert points_for("6-10", 11) == 3
    assert points_for("11+", 10) == 3
    assert points_for("0-5", 11) == 0
    assert points_for("11+", 5) == 0


def test_wide_adds_run_not_legal_ball_and_keeps_strike():
    state = base_state()
    rng = random.Random(1)
    new, rec, trans = play_delivery(state, "wide", rng)
    assert rec.kind == "wide" and rec.extra_type == "wide"
    assert rec.legal is False and rec.bat_runs == 0 and rec.extras == 1
    assert new.inn.runs == 1 and new.inn.extras == 1
    assert new.inn.legal_balls == 0 and new.inn.deliveries == 1
    assert new.inn.over_deliveries == 1 and new.inn.over_legal == 0 and new.inn.over_runs == 1
    assert new.inn.striker == 1 and new.inn.non_striker == 2
    assert new.inn.over_no == 1 and rec.ball_in_over == 0 and rec.label == "0.0"
    assert rec.score == {"runs": 1, "wickets": 0, "balls": 0, "overs": "0.0", "run_rate": 0.0, "target": None}
    assert trans.over_completed is False and trans.innings_completed is False
    assert rec.bowler_id.startswith("gold-")


def test_no_ball_adds_penalty_and_bat_runs_and_sets_free_hit():
    state = base_state()
    rng = force_rng(0.91)  # NO_BALL_BAT_TABLE -> 4 bat runs
    new, rec, _ = play_delivery(state, "no_ball", rng)
    assert rec.kind == "no_ball" and rec.extra_type == "no_ball"
    assert rec.legal is False and rec.extras == 1 and rec.bat_runs == 4
    assert new.inn.runs == 5 and new.inn.extras == 1 and new.inn.legal_balls == 0
    assert new.inn.free_hit is True
    assert new.inn.striker == 1 and new.inn.non_striker == 2  # 4 runs is even: no strike rotation


def test_no_ball_odd_runs_rotate_strike_but_wide_retains_free_hit():
    rng = force_rng(0.55)  # NO_BALL_BAT_TABLE -> 2 runs (50,80) -> wait roll 55 -> 1 run (50..80)
    state = base_state()
    new, rec, _ = play_delivery(state, "no_ball", rng)
    assert rec.bat_runs == 1
    assert new.inn.free_hit is True
    assert new.inn.striker == 2 and new.inn.non_striker == 1  # odd run rotates strike
    # A wide on a free hit keeps the free hit active.
    new2, _, _ = play_delivery(new, "wide", random.Random(2))
    assert new2.inn.free_hit is True
    # A wicket outcome on a free hit is suppressed (treated as a dot ball).
    new3, rec3, _ = play_delivery(new2, "wicket", random.Random(3))
    assert rec3.wicket is False and rec3.kind == "dot"
    assert new3.inn.wickets == 0 and new3.inn.free_hit is False
    assert new3.inn.striker == 2 and new3.inn.non_striker == 1  # same batter stays on strike
    # A legal ball after a no-ball consumes the free hit, so the next wicket counts.
    new4, rec4, _ = play_delivery(new3, "wicket", random.Random(4))
    assert rec4.wicket is True and rec4.wicket_type in ("bowled", "caught", "lbw")
    assert new4.inn.wickets == 1
    assert new4.inn.striker == 3 and new4.inn.non_striker == 1  # next batter in at striker's end


def test_strike_rotation_and_over_boundary():
    state = base_state()
    rng = random.Random(5)
    s, r, _ = play_delivery(state, "single", rng)
    assert s.inn.striker == 2 and s.inn.non_striker == 1
    s, r, _ = play_delivery(s, "double", rng)
    assert s.inn.striker == 2 and s.inn.non_striker == 1  # even runs, no swap
    # Complete the over with dots: at 6 legal balls the over ends and strike rotates.
    for _ in range(4):
        s, r, _ = play_delivery(s, "dot", rng)
    assert r.over_no == 1 and r.ball_in_over == 6 and r.label == "0.6"
    assert s.inn.over_no == 2 and s.inn.over_legal == 0 and s.inn.over_bowler == 0
    assert s.inn.striker == 1 and s.inn.non_striker == 2  # rotated at over end
    assert s.inn.overs_bowled[order_index(r.bowler_id)] == 1
    assert s.inn.last_over_bowler == order_of(r.bowler_id)
    # Next over uses a different bowler.
    s2, r2, _ = play_delivery(s, "dot", rng)
    assert r2.bowler_id != r.bowler_id
    assert r2.label == "1.1"


def order_of(pid: str) -> int:
    return int(pid.rsplit("-", 1)[1])


def order_index(pid: str) -> int:
    return order_of(pid) - 1


def test_ten_wickets_ends_innings_without_allocating_batter():
    state = base_state()
    rng = random.Random(9)
    last = None
    for i in range(10):
        state, rec, trans = play_delivery(state, "wicket", rng)
        if i < 9:
            assert trans.innings_completed is False
            assert state.inn.wickets == i + 1
            assert state.inn.next_batter == i + 4
        last = (rec, trans)
    rec, trans = last
    assert trans.innings_completed is True
    assert trans.completed_innings == 1
    assert trans.ended_inn is not None and trans.ended_inn.wickets == 10
    assert trans.ended_inn.next_batter == 12  # no 12th batter allocated
    assert trans.new_cycle is False
    assert state.innings == 2 and state.inn.target == rec.score["runs"] + 1
    assert state.inn.batting_team == "gold" and state.inn.bowling_team == "blue"
    assert state.inn.striker == 1 and state.inn.non_striker == 2


def test_chase_success_ends_innings_and_starts_new_cycle():
    state = MatchState(
        cycle=1, innings=2, team_first="blue", team_second="gold",
        inn=InningsState(batting_team="gold", bowling_team="blue", runs=8, legal_balls=10, over_no=2, over_legal=4, target=10),
    )
    new, rec, trans = play_delivery(state, "double", random.Random(1))
    assert rec.score["runs"] == 10
    assert trans.innings_completed is True and trans.completed_cycle == 1
    assert trans.new_cycle is True and trans.result == "Coastal Gold won by 10 wickets"
    assert new.cycle == 2 and new.innings == 1
    assert new.team_first == "gold" and new.team_second == "blue"
    assert new.inn.batting_team == "gold" and new.inn.target is None and new.inn.runs == 0
    assert rec.over_no == 2


def test_tie_is_valid_at_120_balls():
    state = MatchState(
        cycle=3, innings=2, team_first="blue", team_second="gold",
        inn=InningsState(batting_team="gold", bowling_team="blue", runs=9, legal_balls=114, over_no=20, over_legal=0, target=10),
    )
    rng = random.Random(1)
    trans = None
    for i in range(6):
        state, rec, trans = play_delivery(state, "dot", rng)
    assert rec.score["balls"] == 120
    assert trans.innings_completed and trans.new_cycle
    assert trans.result == "Match tied"
    assert state.cycle == 4


def test_all_out_before_target_gives_runs_win():
    state = MatchState(
        cycle=1, innings=2, team_first="blue", team_second="gold",
        inn=InningsState(batting_team="gold", bowling_team="blue", runs=5, wickets=9, next_batter=12, target=20),
    )
    new, rec, trans = play_delivery(state, "wicket", random.Random(1))
    assert trans.innings_completed and trans.new_cycle
    assert trans.result == "Mumbai Blues won by 14 runs"  # target-1 - runs = 19 - 5


def test_bowler_limits_no_consecutive_and_max_four():
    rng = random.Random(42)
    state = base_state()
    bowlers_in_order = []
    for _ in range(20):
        # Start of an over: play a dot which selects a bowler, then finish the over.
        state, rec, _ = play_delivery(state, "dot", rng)
        bowlers_in_order.append(order_of(rec.bowler_id))
        for _ in range(5):
            state, _, _ = play_delivery(state, "dot", rng)
        if len(bowlers_in_order) < 20:
            assert state.inn.over_no == len(bowlers_in_order) + 1
    assert len(bowlers_in_order) == 20
    assert state.innings == 2 and state.inn.target is not None
    for a, b in zip(bowlers_in_order, bowlers_in_order[1:]):
        assert a != b, "bowler must not bowl consecutive overs"
    counts = {b: bowlers_in_order.count(b) for b in set(bowlers_in_order)}
    assert max(counts.values()) <= 4
    assert sum(counts.values()) == 20


def test_weighted_simulation_completes_cycles_with_monotonic_rng_independence():
    rng = random.Random(2026)
    state = MatchState()
    balls = 0
    cycles = set()
    innings_set = set()
    while balls < 600:
        state, rec, trans = play_ball(state, rng)
        balls += 1
        cycles.add(state.cycle)
        innings_set.add(state.innings)
        assert 0 <= rec.bat_runs <= 6
        assert rec.extras in (0, 1)
        assert rec.runs == rec.bat_runs + rec.extras
        if rec.kind in ("wide", "no_ball"):
            assert rec.legal is False
        else:
            assert rec.legal is True
        if rec.kind == "wide":
            assert rec.bat_runs == 0 and rec.extra_type == "wide"
    assert max(cycles) >= 2
    assert {1, 2}.issubset(innings_set)


def test_fallback_commentary_has_no_unknown_placeholders():
    state = base_state()
    for outcome in ("dot", "single", "six", "boundary", "wide", "no_ball", "wicket"):
        _, rec, _ = play_delivery(state, outcome, random.Random(3))
        line = fallback_commentary(rec)
        assert "{" not in line and len(line) <= 140
