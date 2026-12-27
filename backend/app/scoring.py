"""Pure, deterministic cricket engine.

No database access and no I/O. A state plus a random source produces a new state
and a ball record. The service layer assigns seq and persists the result.
"""
from __future__ import annotations

import random
from dataclasses import dataclass, field, replace

TEAMS: dict[str, str] = {
    "blue": "Mumbai Blues",
    "gold": "Coastal Gold",
    "pune": "Pune Falcons",
    "delhi": "Delhi Royals",
    "chennai": "Chennai Waves",
    "kolkata": "Kolkata Knights",
    "bengaluru": "Bengaluru Strikers",
    "hyderabad": "Hyderabad Comets",
}
TEAM_CODES: dict[str, str] = {
    "blue": "MB",
    "gold": "CG",
    "pune": "PF",
    "delhi": "DR",
    "chennai": "CW",
    "kolkata": "KK",
    "bengaluru": "BS",
    "hyderabad": "HC",
}
MATCH_TITLE = "Mumbai Blues vs Coastal Gold"

FIXTURES: tuple[tuple[str, str, str, str], ...] = (
    ("demo", "Mumbai Blues vs Coastal Gold", "blue", "gold"),
    ("pune-delhi", "Pune Falcons vs Delhi Royals", "pune", "delhi"),
    ("chennai-kolkata", "Chennai Waves vs Kolkata Knights", "chennai", "kolkata"),
    ("bengaluru-hyderabad", "Bengaluru Strikers vs Hyderabad Comets", "bengaluru", "hyderabad"),
)
FIXTURE_BY_ID: dict[str, tuple[str, str, str]] = {
    mid: (title, ta, tb) for mid, title, ta, tb in FIXTURES
}
FIXTURE_IDS: tuple[str, ...] = tuple(mid for mid, _, _, _ in FIXTURES)


def fixture_info(match_id: str) -> tuple[str, str, str]:
    """Return (title, team_a_id, team_b_id) for a known fixture."""
    return FIXTURE_BY_ID.get(match_id, (MATCH_TITLE, "blue", "gold"))


BLUE_NAMES = [
    "Aarav Rao", "Dev Mehta", "Ishan Kulkarni", "Kabir Sen", "Neil Joshi", "Rishi Patil",
    "Vihaan Das", "Arjun Bose", "Sid Kapoor", "Om Nair", "Yash Rane",
]
GOLD_NAMES = [
    "Rohan Shah", "Kunal Desai", "Aditya Iyer", "Aman Singh", "Varun Sethi", "Krish Dutta",
    "Nikhil Paul", "Harsh Soni", "Samar Roy", "Mihir Jain", "Dhruv Kale",
]
PUNE_NAMES = [
    "Raghav Deshmukh", "Tanmay Sawant", "Soham Patwardhan", "Pranav Gokhale", "Advait Shinde",
    "Chinmay Jadhav", "Atharva Pawar", "Kedar More", "Sanket Bhosale", "Mayank Kulkarni", "Tejas Chavan",
]
DELHI_NAMES = [
    "Vikram Khanna", "Arnav Malhotra", "Rishabh Bansal", "Yuvraj Bhatia", "Karan Tandon",
    "Naman Arora", "Dhruv Luthra", "Sahil Grover", "Aryan Chawla", "Harshil Puri", "Gaurav Saini",
]
CHENNAI_NAMES = [
    "Karthik Raman", "Surya Subramanian", "Pradeep Natarajan", "Arvind Krishnan", "Ashwin Balaji",
    "Viknesh Menon", "Nitin Venkat", "Rakesh Sundaram", "Manoj Raghavan", "Deepak Narayanan", "Siddharth Iyer",
]
KOLKATA_NAMES = [
    "Sourav Chatterjee", "Anirban Banerjee", "Subham Mukherjee", "Ritwik Ghosh", "Debjit Sarkar",
    "Arka Bhattacharya", "Sayan Dasgupta", "Prosenjit Roy", "Tuhin Mitra", "Koushik Bose", "Indranil Sen",
]
BENGALURU_NAMES = [
    "Darshan Gowda", "Nihal Hegde", "Chetan Shetty", "Akhil Rao", "Varun Kamath",
    "Pavan Naik", "Shreyas Bhat", "Rohan Alva", "Suhas Pai", "Vinay Kulkarni", "Kiran Acharya",
]
HYDERABAD_NAMES = [
    "Sai Reddy", "Tarun Varma", "Abhishek Raju", "Naveen Goud", "Sandeep Naidu",
    "Prashanth Rao", "Kishore Sharma", "Harsha Teja", "Charan Prasad", "Pramod Kumar", "Vamsi Krishna",
]
ROSTER: dict[str, list[str]] = {
    "blue": BLUE_NAMES,
    "gold": GOLD_NAMES,
    "pune": PUNE_NAMES,
    "delhi": DELHI_NAMES,
    "chennai": CHENNAI_NAMES,
    "kolkata": KOLKATA_NAMES,
    "bengaluru": BENGALURU_NAMES,
    "hyderabad": HYDERABAD_NAMES,
}

PLAYERS: list[tuple[str, str, str, int]] = []
PLAYER_NAMES: dict[str, str] = {}
PLAYER_BY_NAME: dict[str, str] = {}
for _team, _names in ROSTER.items():
    for _i, _name in enumerate(_names, start=1):
        _pid = f"{_team}-{_i:02d}"
        PLAYERS.append((_pid, _team, _name, _i))
        PLAYER_NAMES[_pid] = _name
        PLAYER_BY_NAME[_name.lower()] = _pid

OUTCOME_TABLE: tuple[tuple[str, int], ...] = (
    ("dot", 25), ("single", 32), ("double", 10), ("triple", 2), ("boundary", 13),
    ("six", 7), ("wide", 5), ("no_ball", 2), ("wicket", 4),
)
BAT_RUNS: dict[str, int] = {"dot": 0, "single": 1, "double": 2, "triple": 3, "boundary": 4, "six": 6, "wicket": 0}
NO_BALL_BAT_TABLE: tuple[tuple[int, int], ...] = ((0, 50), (1, 30), (2, 8), (4, 8), (6, 4))
WICKET_TYPES = ("bowled", "caught", "lbw")
BUCKETS = ("0-5", "6-10", "11+")
OVERS_PER_INNINGS = 20
BALLS_PER_INNINGS = 120
MAX_OVERS_PER_BOWLER = 4
MAX_WICKETS = 10


def overs_display(legal_balls: int) -> str:
    return f"{legal_balls // 6}.{legal_balls % 6}"


def run_rate(runs: int, legal_balls: int) -> float:
    return round(6 * runs / legal_balls, 2) if legal_balls > 0 else 0.0


def bucket_for_runs(runs: int) -> str:
    if runs <= 5:
        return "0-5"
    if runs <= 10:
        return "6-10"
    return "11+"


def points_for(predicted_bucket: str, actual_runs: int) -> int:
    actual = bucket_for_runs(actual_runs)
    if predicted_bucket == actual:
        return 10
    diff = abs(BUCKETS.index(predicted_bucket) - BUCKETS.index(actual))
    return 3 if diff == 1 else 0


def player_id(team: str, order: int) -> str:
    return f"{team}-{order:02d}"


def order_of(pid: str) -> int:
    return int(pid.rsplit("-", 1)[1])


@dataclass(frozen=True)
class InningsState:
    batting_team: str = "blue"
    bowling_team: str = "gold"
    runs: int = 0
    wickets: int = 0
    legal_balls: int = 0
    deliveries: int = 0
    extras: int = 0
    striker: int = 1
    non_striker: int = 2
    next_batter: int = 3
    free_hit: bool = False
    target: int | None = None
    over_no: int = 1
    over_legal: int = 0
    over_runs: int = 0
    over_deliveries: int = 0
    over_bowler: int = 0
    overs_bowled: tuple[int, ...] = (0,) * 11
    last_over_bowler: int = 0


@dataclass(frozen=True)
class MatchState:
    cycle: int = 1
    innings: int = 1
    team_first: str = "blue"
    team_second: str = "gold"
    inn: InningsState = field(default_factory=InningsState)


@dataclass(frozen=True)
class BallRecord:
    kind: str
    bat_runs: int
    extras: int
    legal: bool
    wicket: bool
    wicket_type: str | None
    extra_type: str | None
    batter_id: str
    bowler_id: str
    dismissed_batter_id: str | None
    over_no: int
    ball_in_over: int
    delivery_in_over: int
    over_runs: int
    label: str
    score: dict
    is_free_hit_delivery: bool

    @property
    def runs(self) -> int:
        return self.bat_runs + self.extras


@dataclass(frozen=True)
class Transitions:
    over_completed: bool
    completed_over_no: int | None
    innings_completed: bool
    completed_innings: int | None
    completed_cycle: int | None
    new_cycle: bool
    result: str | None
    innings_summary_needed: bool
    ended_inn: InningsState | None = None


def _weighted_choice(table: tuple[tuple, ...], rng: random.Random):
    total = sum(weight for _, weight in table)
    roll = rng.random() * total
    acc = 0.0
    for value, weight in table:
        acc += weight
        if roll < acc:
            return value
    return table[-1][0]


def choose_outcome(rng: random.Random) -> str:
    return _weighted_choice(OUTCOME_TABLE, rng)


def choose_no_ball_bat_runs(rng: random.Random) -> int:
    return _weighted_choice(NO_BALL_BAT_TABLE, rng)


def choose_bowler(inn: InningsState, rng: random.Random) -> int:
    """Lowest workload first, never the previous over's bowler, max four overs."""
    eligible = [i for i in range(1, 12) if inn.overs_bowled[i - 1] < MAX_OVERS_PER_BOWLER and i != inn.last_over_bowler]
    if not eligible:
        eligible = [i for i in range(1, 12) if inn.overs_bowled[i - 1] < MAX_OVERS_PER_BOWLER]
    if not eligible:
        raise RuntimeError("No eligible bowler")
    fewest = min(inn.overs_bowled[i - 1] for i in eligible)
    pool = [i for i in eligible if inn.overs_bowled[i - 1] == fewest]
    return rng.choice(pool)


def play_delivery(state: MatchState, outcome: str, rng: random.Random) -> tuple[MatchState, BallRecord, Transitions]:
    """Apply one delivery with a forced outcome (dot/single/double/triple/boundary/six/wide/no_ball/wicket)."""
    if outcome not in BAT_RUNS and outcome not in ("wide", "no_ball"):
        raise ValueError(f"unknown outcome: {outcome}")
    inn = state.inn
    if inn.over_deliveries == 0 and inn.over_bowler == 0:
        inn = replace(inn, over_bowler=choose_bowler(inn, rng))

    if outcome == "wicket" and inn.free_hit:
        outcome = "dot"

    kind = outcome
    extra_type = None
    wicket_type = None
    wicket = False
    if outcome == "wide":
        bat_runs, extras, legal = 0, 1, False
        extra_type = "wide"
    elif outcome == "no_ball":
        bat_runs, extras, legal = choose_no_ball_bat_runs(rng), 1, False
        extra_type = "no_ball"
    elif outcome == "wicket":
        bat_runs, extras, legal, wicket = 0, 0, True, True
        wicket_type = rng.choice(WICKET_TYPES)
    else:
        bat_runs, extras, legal = BAT_RUNS[outcome], 0, True

    total = bat_runs + extras
    runs = inn.runs + total
    deliveries = inn.deliveries + 1
    extras_total = inn.extras + extras
    legal_balls = inn.legal_balls + (1 if legal else 0)
    over_runs = inn.over_runs + total
    over_legal = inn.over_legal + (1 if legal else 0)
    over_deliveries = inn.over_deliveries + 1
    ball_in_over = over_legal
    over_no = inn.over_no

    wickets = inn.wickets
    striker, non_striker, next_batter = inn.striker, inn.non_striker, inn.next_batter
    dismissed: int | None = None
    if wicket:
        dismissed = striker
        wickets += 1
        if wickets < MAX_WICKETS:
            striker = next_batter
            next_batter += 1
        # On the 10th wicket no new batter is allocated.
    elif bat_runs % 2 == 1:
        striker, non_striker = non_striker, striker

    if outcome == "no_ball":
        free_hit = True
    elif outcome == "wide":
        free_hit = inn.free_hit
    else:
        free_hit = False

    score = {
        "runs": runs,
        "wickets": wickets,
        "balls": legal_balls,
        "overs": overs_display(legal_balls),
        "run_rate": run_rate(runs, legal_balls),
        "target": inn.target,
    }
    # Labels run .1 to .6 for legal balls (never .0); illegal balls before the
    # first legal ball of an over keep .0 and render as wd/nb chips in the UI.
    label = f"{over_no - 1}.{ball_in_over}" if ball_in_over > 0 else f"{over_no - 1}.0"

    over_completed = bool(legal and over_legal == 6)
    bowled = inn.over_bowler
    overs_bowled = list(inn.overs_bowled)
    last_over_bowler = inn.last_over_bowler
    new_over_no = over_no
    new_over_legal, new_over_runs, new_over_deliveries, new_over_bowler = over_legal, over_runs, over_deliveries, bowled
    if over_completed:
        overs_bowled[bowled - 1] += 1
        last_over_bowler = bowled
        striker, non_striker = non_striker, striker
        new_over_no = over_no + 1
        new_over_legal, new_over_runs, new_over_deliveries, new_over_bowler = 0, 0, 0, 0

    new_inn = replace(
        inn,
        runs=runs,
        wickets=wickets,
        legal_balls=legal_balls,
        deliveries=deliveries,
        extras=extras_total,
        striker=striker,
        non_striker=non_striker,
        next_batter=next_batter,
        free_hit=free_hit,
        over_no=new_over_no,
        over_legal=new_over_legal,
        over_runs=new_over_runs,
        over_deliveries=new_over_deliveries,
        over_bowler=new_over_bowler,
        overs_bowled=tuple(overs_bowled),
        last_over_bowler=last_over_bowler,
    )

    chase_done = state.innings == 2 and inn.target is not None and runs >= inn.target
    innings_completed = bool(chase_done or wickets == MAX_WICKETS or legal_balls == BALLS_PER_INNINGS)

    record = BallRecord(
        kind=kind,
        bat_runs=bat_runs,
        extras=extras,
        legal=legal,
        wicket=wicket,
        wicket_type=wicket_type,
        extra_type=extra_type,
        batter_id=player_id(inn.batting_team, inn.striker),
        bowler_id=player_id(inn.bowling_team, inn.over_bowler),
        dismissed_batter_id=player_id(inn.batting_team, dismissed) if dismissed is not None else None,
        over_no=over_no,
        ball_in_over=ball_in_over,
        delivery_in_over=over_deliveries,
        over_runs=over_runs,
        label=label,
        score=score,
        is_free_hit_delivery=inn.free_hit,
    )

    if not innings_completed:
        new_state = replace(state, inn=new_inn)
        trans = Transitions(over_completed, over_no if over_completed else None, False, None, None, False, None, False)
        return new_state, record, trans

    if state.innings == 1:
        inn2 = InningsState(
            batting_team=state.team_second,
            bowling_team=state.team_first,
            target=runs + 1,
        )
        new_state = MatchState(state.cycle, 2, state.team_first, state.team_second, inn2)
        trans = Transitions(
            over_completed, over_no if over_completed else None, True, 1, None, False, None, True, new_inn
        )
        return new_state, record, trans

    # Second innings ended: compute result, then start a fresh cycle.
    if runs >= inn.target:
        winner = inn.batting_team
        margin = MAX_WICKETS - wickets
        result = f"{TEAMS[winner]} won by {margin} wicket{'s' if margin != 1 else ''}"
    elif runs == inn.target - 1:
        result = "Match tied"
    else:
        winner = inn.bowling_team
        margin = (inn.target - 1) - runs
        result = f"{TEAMS[winner]} won by {margin} run{'s' if margin != 1 else ''}"

    next_cycle = state.cycle + 1
    first, second = state.team_second, state.team_first
    inn1 = InningsState(batting_team=first, bowling_team=second)
    new_state = MatchState(next_cycle, 1, first, second, inn1)
    trans = Transitions(
        over_completed, over_no if over_completed else None, True, 2, state.cycle, True, result, True, new_inn
    )
    return new_state, record, trans


def play_ball(state: MatchState, rng: random.Random) -> tuple[MatchState, BallRecord, Transitions]:
    """Pick a weighted outcome, then apply it."""
    return play_delivery(state, choose_outcome(rng), rng)


def fallback_commentary(record: BallRecord) -> str:
    batter = PLAYER_NAMES[record.batter_id]
    bowler = PLAYER_NAMES[record.bowler_id]
    if record.kind == "wide":
        return f"Wide from {bowler}. One extra run."
    if record.kind == "no_ball":
        if record.bat_runs:
            return f"No ball from {bowler}. {batter} adds {record.bat_runs} run{'s' if record.bat_runs != 1 else ''}."
        return f"No ball from {bowler}."
    if record.kind == "wicket":
        return f"{batter} is out {record.wicket_type} to {bowler}."
    if record.kind == "dot":
        if record.is_free_hit_delivery:
            return f"Free hit: {batter} can only keep out {bowler}. No run."
        return f"{batter} defends {bowler}. No run."
    if record.kind == "single":
        return f"One run for {batter}."
    if record.kind == "double":
        return f"Two runs for {batter}."
    if record.kind == "triple":
        return f"Three runs for {batter}."
    if record.kind == "boundary":
        return f"Four runs for {batter}."
    if record.kind == "six":
        return f"Six runs for {batter}!"
    return f"{record.bat_runs} run{'s' if record.bat_runs != 1 else ''} for {batter}."
