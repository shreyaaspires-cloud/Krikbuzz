"""Ask the match: rule-first intent routing, LLM only picks a validated intent.

Numbers always come from parameterised SQL inside one read-only REPEATABLE READ
transaction, taken after intent classification. The model never sees or writes SQL
and never supplies statistics.
"""
from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Any

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from .ai import AIService
from .errors import ApiError
from .scoring import PLAYER_BY_NAME, PLAYER_NAMES, ROSTER, TEAMS, fixture_info, overs_display, run_rate

UNSUPPORTED_ANSWER = (
    "I can't answer that from the live match data. I don't have enough match data to answer that question. "
    "Ask about the score, run rate, required rate, top scorer, top wicket taker, sixes, fours, the last over, or a player's stats."
)

NEED_PLAYER_ANSWER = (
    "Which player do you mean? Please include the player's name, for example: "
    "'How many sixes did Aarav Rao hit?'"
)


@dataclass(frozen=True)
class AskResult:
    answer: str
    supported: bool
    intent: str
    source: str  # "verified_sql" | "intent_llm" | "unsupported"
    player: str | None = None


# Last-name lookup (unique last names only).
_LAST_NAME: dict[str, str] = {}
for _pid, _name in PLAYER_NAMES.items():
    _last = _name.split()[-1].lower()
    if _last in _LAST_NAME:
        _LAST_NAME[_last] = ""
    else:
        _LAST_NAME[_last] = _pid

ROSTER_NAMES = [name for team_names in ROSTER.values() for name in team_names]


def find_player(question: str) -> str | None:
    lowered = re.sub(r"[-']", " ", question.lower())
    # Full name first (longest match, word boundaries).
    for name, pid in sorted(PLAYER_BY_NAME.items(), key=lambda kv: -len(kv[0])):
        if re.search(r"\b" + re.escape(name) + r"\b", lowered):
            return pid
    tokens = re.findall(r"[a-z]+", lowered)
    for token in tokens:
        pid = _LAST_NAME.get(token)
        if pid:
            return pid
    return None


def _is_sixes_question(q: str, tokens: set[str]) -> bool:
    return bool(
        re.search(r"\b6s\b", q)
        or "sixes" in tokens
        or "maximums" in tokens
        or ("six" in q and any(k in q for k in ("how many", "total", "count", "so far", "hit", "number", "scored")))
    )


def _is_fours_question(q: str, tokens: set[str]) -> bool:
    return bool(
        re.search(r"\b4s\b", q)
        or "fours" in tokens
        or ("four" in q and any(k in q for k in ("how many", "total", "count", "so far", "hit", "number", "scored")))
        or ("boundaries" in tokens and any(k in q for k in ("how many", "total", "count", "so far", "hit", "number")))
    )


def _is_wickets_fallen_question(q: str, tokens: set[str]) -> bool:
    if any(
        k in q
        for k in (
            "wickets fallen",
            "wickets have fallen",
            "wicket has fallen",
            "wickets are down",
            "wickets down",
            "wicket down",
            "wickets lost",
            "wicket count",
            "current wicket",
            "batters are out",
            "batsmen are out",
            "batters out",
            "batsmen out",
            "players are out",
            "players out",
            "have been dismissed",
            "been dismissed",
            "wickets so far",
            "how many out",
            "how many dismissed",
            "how many wickets",
        )
    ):
        return True
    if re.search(r"\bwickets?\s+(has|have|did)\b.*\blos[et]\b", q):
        return True
    if "dismissals" in tokens and any(k in q for k in ("how many", "total", "count", "so far")):
        return True
    return False


def rule_intent(question: str, last_player: str | None = None) -> tuple[str, str | None] | None:
    raw = question.lower().strip()
    q = re.sub(r"[-']", " ", raw)
    q = re.sub(r"\s+", " ", q)
    tokens = set(re.findall(r"[a-z0-9]+", q))
    pid = find_player(q)
    pronoun = bool(re.search(r"\b(he|him|his|she|her|they|them|their)\b", q))
    sixes_q = _is_sixes_question(q, tokens)
    fours_q = _is_fours_question(q, tokens)

    if pid:
        if sixes_q:
            return "player_sixes", pid
        if fours_q:
            return "player_fours", pid
        return "player_stats", pid

    if pronoun:
        player_stat_words = sixes_q or fours_q or any(
            k in q
            for k in (
                "stats",
                "strike rate",
                "how many runs",
                "runs did",
                "score did",
                "batting",
                "how much did",
                "economy",
                "how many wickets did",
                "bowling figures",
            )
        )
        if player_stat_words:
            if last_player and last_player in PLAYER_NAMES:
                if sixes_q:
                    return "player_sixes", last_player
                if fours_q:
                    return "player_fours", last_player
                return "player_stats", last_player
            return "need_player", None

    if (
        "rrr" in tokens
        or any(
            k in q
            for k in (
                "required rate",
                "required run rate",
                "run rate required",
                "runs needed",
                "runs required",
                "need to win",
                "need to get",
                "how many do they need",
                "target",
                "balls left",
                "balls remaining",
            )
        )
        or ("required" in q and "rate" in q)
    ):
        return "required_rate", None
    if any(
        k in q
        for k in (
            "top scorer",
            "highest scorer",
            "leading scorer",
            "highest run",
            "most runs",
            "top run",
            "best batter",
            "best batsman",
            "top batter",
            "leading batter",
            "top batsman",
            "leading batsman",
        )
    ):
        return "top_scorer", None
    if any(
        k in q
        for k in (
            "top wicket",
            "most wickets",
            "leading wicket",
            "highest wicket",
            "best bowler",
            "top bowler",
            "leading bowler",
            "wicket taker",
            "wicket leader",
        )
    ):
        return "top_wicket_taker", None
    if _is_wickets_fallen_question(q, tokens):
        return "wickets_fallen", None
    if sixes_q:
        return "sixes", None
    if fours_q:
        return "fours", None
    if any(k in q for k in ("last over", "previous over", "latest over", "recent over", "over just bowled")):
        return "last_over", None
    if any(
        k in q
        for k in (
            "who will win",
            "who do you think will win",
            "who is winning",
            "advantage",
            "stronger position",
            "match situation",
            "momentum",
            "who is ahead",
        )
    ):
        return "match_situation", None
    if any(k in q for k in ("recent boundaries", "recent wickets", "last few balls", "recent deliveries")):
        return "recent_boundaries", None
    if "crr" in tokens or any(k in q for k in ("run rate", "scoring rate", "current rate")):
        return "run_rate", None
    if any(k in q for k in ("score", "how many runs", "total", "chasing", "match status")):
        return "score", None
    return None


async def _innings_context(
    db: AsyncSession, match_id: str, requested_innings: int | None = None
) -> tuple[dict[str, Any], dict[str, Any]]:
    match = (
        await db.execute(
            text("SELECT id, current_cycle, current_innings FROM krikbuzz.matches WHERE id=:m"),
            {"m": match_id},
        )
    ).mappings().first()
    if match is None:
        raise ApiError(404, "match_not_found", "Match not found")
    innings_no = int(match["current_innings"])
    if requested_innings in (1, 2):
        candidate = (
            await db.execute(
                text("SELECT 1 FROM krikbuzz.innings WHERE match_id=:m AND cycle_id=:c AND innings=:i"),
                {"m": match_id, "c": match["current_cycle"], "i": requested_innings},
            )
        ).first()
        if candidate is not None:
            innings_no = requested_innings
    inn = (
        await db.execute(
            text("SELECT * FROM krikbuzz.innings WHERE match_id=:m AND cycle_id=:c AND innings=:i"),
            {"m": match_id, "c": match["current_cycle"], "i": innings_no},
        )
    ).mappings().first()
    if inn is None:
        raise ApiError(404, "innings_not_found", "No live innings")
    return dict(match), dict(inn)


def _scope(innings_no: int, current_innings: int, requested: int | None) -> str:
    if requested is not None and requested == innings_no:
        return f" (Innings {innings_no}.)"
    if innings_no == current_innings:
        return " (current innings)"
    return f" (Innings {innings_no}.)"


async def _answer_intent(
    db: AsyncSession,
    match_id: str,
    intent: str,
    pid: str | None,
    requested_innings: int | None = None,
) -> str:
    match, inn = await _innings_context(db, match_id, requested_innings)
    params = {"m": match_id, "c": match["current_cycle"], "i": inn["innings"]}
    team = TEAMS[inn["batting_team"]]
    runs = int(inn["runs"])
    wickets = int(inn["wickets"])
    legal = int(inn["legal_balls"])
    overs = overs_display(legal)
    target = inn["target"]
    scope = _scope(int(inn["innings"]), int(match["current_innings"]), requested_innings)

    if intent == "score":
        text_out = f"{team} are {runs}/{wickets} after {overs} overs."
        if target is not None:
            need = int(target) - runs
            if need > 0:
                text_out += f" They are chasing {target} and need {need} more runs."
            else:
                text_out += f" They have chased {target}."
        return text_out + scope

    if intent == "run_rate":
        if legal == 0:
            return f"{team} have not faced a legal ball yet, so the run rate is not set.{scope}"
        return f"{team}'s current run rate is {run_rate(runs, legal):.2f} runs per over.{scope}"

    if intent == "required_rate":
        if inn["innings"] != 2 or target is None:
            return "There is no target yet because this is the first innings."
        need = int(target) - runs
        if need <= 0:
            return f"{team} have already reached the target of {target}.{scope}"
        left = 120 - legal
        if left <= 0:
            return f"{team} need {need} runs but no balls remain.{scope}"
        rr = 6 * need / left
        return f"{team} need {need} runs from {left} balls. The required rate is {rr:.2f} runs per over.{scope}"

    if intent == "top_scorer":
        rows = (
            await db.execute(
                text(
                    "SELECT batter_id, SUM(bat_runs)::int AS runs, "
                    "COUNT(*) FILTER (WHERE kind <> 'wide')::int AS balls, "
                    "COUNT(*) FILTER (WHERE bat_runs = 4)::int AS fours, "
                    "COUNT(*) FILTER (WHERE bat_runs = 6)::int AS sixes "
                    "FROM krikbuzz.balls WHERE match_id=:m AND cycle_id=:c AND innings=:i "
                    "GROUP BY batter_id HAVING COUNT(*) FILTER (WHERE kind <> 'wide') > 0 "
                    "ORDER BY runs DESC, balls ASC, batter_id ASC"
                ),
                params,
            )
        ).mappings().all()
        if not rows:
            return "No balls have been faced yet, so there is no top scorer."
        top_runs = int(rows[0]["runs"])
        leaders = [r for r in rows if int(r["runs"]) == top_runs][:4]
        if len(leaders) > 1:
            names = [PLAYER_NAMES.get(r["batter_id"], r["batter_id"]) for r in leaders]
            joined = ", ".join(names[:-1]) + " and " + names[-1]
            return f"{joined} are tied as top scorers with {top_runs} runs each.{scope}"
        row = rows[0]
        name = PLAYER_NAMES.get(row["batter_id"], row["batter_id"])
        sr = 100 * int(row["runs"]) / int(row["balls"]) if int(row["balls"]) else 0.0
        fours_n = int(row["fours"])
        sixes_n = int(row["sixes"])
        f_label = "four" if fours_n == 1 else "fours"
        s_label = "six" if sixes_n == 1 else "sixes"
        return (
            f"{name} is the top scorer with {row['runs']} runs from {row['balls']} balls. "
            f"({fours_n} {f_label}, {sixes_n} {s_label}, SR {sr:.1f}.){scope}"
        )

    if intent == "top_wicket_taker":
        rows = (
            await db.execute(
                text(
                    "SELECT bowler_id, COUNT(*) FILTER (WHERE wicket)::int AS wickets, "
                    "COALESCE(SUM(bat_runs + extras), 0)::int AS runs, "
                    "COUNT(*) FILTER (WHERE legal)::int AS legal "
                    "FROM krikbuzz.balls WHERE match_id=:m AND cycle_id=:c AND innings=:i "
                    "GROUP BY bowler_id HAVING COUNT(*) FILTER (WHERE wicket) > 0 "
                    "ORDER BY wickets DESC, runs ASC, bowler_id ASC"
                ),
                params,
            )
        ).mappings().all()
        if not rows:
            return "No wickets have fallen yet."
        top_w = int(rows[0]["wickets"])
        leaders = [r for r in rows if int(r["wickets"]) == top_w][:4]
        if len(leaders) > 1:
            names = [PLAYER_NAMES.get(r["bowler_id"], r["bowler_id"]) for r in leaders]
            joined = ", ".join(names[:-1]) + " and " + names[-1]
            return f"{joined} are tied as top wicket takers with {top_w} wickets each.{scope}"
        row = rows[0]
        name = PLAYER_NAMES.get(row["bowler_id"], row["bowler_id"])
        legal_b = int(row["legal"] or 0)
        econ = 6 * int(row["runs"]) / legal_b if legal_b else 0.0
        return (
            f"{name} is the top wicket taker with {row['wickets']} wicket(s) for {row['runs']} runs. "
            f"({overs_display(legal_b)} overs, economy {econ:.2f}.){scope}"
        )

    if intent == "wickets_fallen":
        if inn.get("wickets") is not None:
            w = int(inn["wickets"])
        else:
            row = (
                await db.execute(
                    text(
                        "SELECT COUNT(*)::int AS n FROM krikbuzz.balls "
                        "WHERE match_id=:m AND cycle_id=:c AND innings=:i AND wicket"
                    ),
                    params,
                )
            ).mappings().first()
            w = int(row["n"] or 0)
        if w == 0:
            return f"No wickets have fallen yet. {team} are {runs}/0 after {overs} overs.{scope}"
        if w == 1:
            return f"Only 1 wicket has fallen so far. {team} are {runs}/1 after {overs} overs.{scope}"
        return f"{w} wickets have fallen. {team} are {runs}/{w} after {overs} overs.{scope}"

    if intent in ("sixes", "fours"):
        value = 6 if intent == "sixes" else 4
        row = (
            await db.execute(
                text(
                    "SELECT COUNT(*)::int AS n FROM krikbuzz.balls "
                    "WHERE match_id=:m AND cycle_id=:c AND innings=:i AND bat_runs=:v"
                ),
                {**params, "v": value},
            )
        ).mappings().first()
        n = int(row["n"] or 0)
        single = "six" if intent == "sixes" else "four"
        plural = "sixes" if intent == "sixes" else "fours"
        if n == 0:
            return f"{team} have not hit a {single} yet.{scope}"
        label = single if n == 1 else plural
        return f"{team} have hit {n} {label} so far.{scope}"

    if intent in ("player_sixes", "player_fours") and pid:
        name = PLAYER_NAMES[pid]
        is_sixes = intent == "player_sixes"
        value = 6 if is_sixes else 4
        single = "six" if is_sixes else "four"
        plural = "sixes" if is_sixes else "fours"
        row = (
            await db.execute(
                text(
                    "SELECT COUNT(*)::int AS n FROM krikbuzz.balls "
                    "WHERE match_id=:m AND cycle_id=:c AND innings=:i AND batter_id=:p AND bat_runs=:v"
                ),
                {**params, "p": pid, "v": value},
            )
        ).mappings().first()
        n = int(row["n"] or 0)
        if n == 0:
            return f"{name} has not hit a {single} in this innings yet."
        label = single if n == 1 else plural
        return f"{name} has hit {n} {label} in this innings."

    if intent == "last_over":
        completed = (
            await db.execute(
                text(
                    "SELECT o.over_no, o.runs, o.state, "
                    "(SELECT COUNT(*)::int FROM krikbuzz.balls b WHERE b.match_id=o.match_id AND b.cycle_id=o.cycle_id "
                    " AND b.innings=o.innings AND b.over_no=o.over_no AND b.wicket) AS wickets "
                    "FROM krikbuzz.overs o WHERE o.match_id=:m AND o.cycle_id=:c AND o.innings=:i "
                    "AND o.deliveries > 0 AND o.state='completed' ORDER BY o.over_no DESC LIMIT 1"
                ),
                params,
            )
        ).mappings().first()
        if completed is None:
            ongoing = (
                await db.execute(
                    text(
                        "SELECT o.over_no, o.runs, o.state, "
                        "(SELECT COUNT(*)::int FROM krikbuzz.balls b WHERE b.match_id=o.match_id AND b.cycle_id=o.cycle_id "
                        " AND b.innings=o.innings AND b.over_no=o.over_no AND b.wicket) AS wickets "
                        "FROM krikbuzz.overs o WHERE o.match_id=:m AND o.cycle_id=:c AND o.innings=:i "
                        "AND o.deliveries > 0 ORDER BY o.over_no DESC LIMIT 1"
                    ),
                    params,
                )
            ).mappings().first()
            if ongoing is None:
                return "No balls have been bowled yet."
            return (
                "No over has been completed yet. "
                f"In the ongoing over {ongoing['over_no']}, {team} have scored {ongoing['runs']} run(s) "
                f"and lost {ongoing['wickets']} wicket(s)."
            )
        row = completed
        ball_rows = (
            await db.execute(
                text(
                    "SELECT kind, bat_runs, wicket FROM krikbuzz.balls "
                    "WHERE match_id=:m AND cycle_id=:c AND innings=:i AND over_no=:o ORDER BY seq ASC"
                ),
                {**params, "o": int(row["over_no"])},
            )
        ).mappings().all()
        chips = []
        for b in ball_rows:
            if b["wicket"]:
                chips.append("W")
            elif b["kind"] == "wide":
                chips.append("wd")
            elif b["kind"] == "no_ball":
                chips.append("nb")
            else:
                chips.append(str(b["bat_runs"]))
        seq_str = f" Balls: {', '.join(chips)}." if chips else ""
        return (
            f"In over {row['over_no']}, {team} scored {row['runs']} run(s) and lost {row['wickets']} wicket(s)."
            f"{seq_str}{scope}"
        )

    if intent == "player_stats" and pid:
        name = PLAYER_NAMES[pid]
        bat = (
            await db.execute(
                text(
                    "SELECT COALESCE(SUM(bat_runs), 0)::int AS runs, "
                    "COUNT(*) FILTER (WHERE kind <> 'wide')::int AS balls, "
                    "COUNT(*) FILTER (WHERE bat_runs = 6)::int AS sixes, "
                    "COUNT(*) FILTER (WHERE bat_runs = 4)::int AS fours "
                    "FROM krikbuzz.balls WHERE match_id=:m AND cycle_id=:c AND innings=:i AND batter_id=:p"
                ),
                {**params, "p": pid},
            )
        ).mappings().first()
        bowl = (
            await db.execute(
                text(
                    "SELECT COUNT(*) FILTER (WHERE legal)::int AS legal, "
                    "COALESCE(SUM(bat_runs + extras), 0)::int AS runs, "
                    "COUNT(*) FILTER (WHERE wicket)::int AS wickets "
                    "FROM krikbuzz.balls WHERE match_id=:m AND cycle_id=:c AND innings=:i AND bowler_id=:p"
                ),
                {**params, "p": pid},
            )
        ).mappings().first()
        parts: list[str] = []
        if bat and int(bat["balls"]) > 0:
            br = int(bat["runs"])
            bl = int(bat["balls"])
            sr = 100 * br / bl if bl else 0.0
            fours_n = int(bat["fours"])
            sixes_n = int(bat["sixes"])
            f_label = "four" if fours_n == 1 else "fours"
            s_label = "six" if sixes_n == 1 else "sixes"
            parts.append(
                f"{name} has scored {br} runs from {bl} balls (strike rate {sr:.2f}). "
                f"({fours_n} {f_label}, {sixes_n} {s_label}.)"
            )
        if bowl and int(bowl["legal"]) > 0:
            legal_b = int(bowl["legal"])
            econ = 6 * int(bowl["runs"]) / legal_b if legal_b else 0.0
            parts.append(
                f"With the ball, {name} has bowled {overs_display(legal_b)} overs, "
                f"taking {bowl['wickets']} wicket(s) for {bowl['runs']} runs. "
                f"(Economy {econ:.2f}.)"
            )
        if not parts:
            return f"{name} has not batted or bowled in this innings yet."
        return " ".join(parts)

    if intent == "match_situation":
        if legal == 0:
            return f"Insufficient match data so far: {team} have not faced a legal ball yet in innings {inn['innings']}."
        bowl_team = TEAMS[inn["bowling_team"]]
        recent_rows = (
            await db.execute(
                text(
                    "SELECT bat_runs, extras, wicket, legal FROM krikbuzz.balls "
                    "WHERE match_id=:m AND cycle_id=:c AND innings=:i ORDER BY seq DESC LIMIT 12"
                ),
                params,
            )
        ).mappings().all()
        rec_runs = sum(int(r["bat_runs"]) + int(r["extras"]) for r in recent_rows)
        rec_wkts = sum(1 for r in recent_rows if r["wicket"])
        crr = run_rate(runs, legal)
        if inn["innings"] == 2 and target is not None:
            need = max(int(target) - runs, 0)
            left = max(120 - legal, 0)
            rrr = (6 * need / left) if left > 0 and need > 0 else 0.0
            if need <= 0:
                edge = f"{team} have completed the chase of {target}."
            elif rrr <= crr and wickets <= 6:
                edge = f"{team} appear to hold the advantage while chasing {target}."
            elif rrr > crr + 2.0 or wickets >= 7:
                edge = f"{bowl_team} appear to hold the advantage defending {target}."
            else:
                edge = "The match is evenly poised based on current score, wickets and required rate."
            return (
                f"{edge} {team} are {runs}/{wickets} ({overs} ov, CRR {crr:.2f}), needing {need} from {left} balls "
                f"(RRR {rrr:.2f}). Recent {len(recent_rows)} deliveries: {rec_runs} runs, {rec_wkts} wicket(s). "
                "This is a factual situation summary, not a win probability or guaranteed outcome."
            )
        if wickets <= 2 and crr >= 8.5:
            edge = f"{team} are in a strong batting position."
        elif wickets >= 5 and crr < 7.0:
            edge = f"{bowl_team} appear to have the upper hand with regular wickets."
        else:
            edge = "The first innings is fairly balanced at this stage."
        return (
            f"{edge} {team} are {runs}/{wickets} after {overs} overs (CRR {crr:.2f}). "
            f"Recent {len(recent_rows)} deliveries: {rec_runs} runs, {rec_wkts} wicket(s). "
            "No target is set yet in the first innings, and this is not a win probability."
        )

    if intent == "recent_boundaries":
        recent_rows = (
            await db.execute(
                text(
                    "SELECT COUNT(*) FILTER (WHERE bat_runs=4)::int AS fours, "
                    "COUNT(*) FILTER (WHERE bat_runs=6)::int AS sixes, "
                    "COUNT(*) FILTER (WHERE wicket)::int AS wickets, "
                    "COUNT(*)::int AS balls "
                    "FROM (SELECT bat_runs, wicket FROM krikbuzz.balls "
                    "WHERE match_id=:m AND cycle_id=:c AND innings=:i ORDER BY seq DESC LIMIT 12) r"
                ),
                params,
            )
        ).mappings().first()
        n_balls = int(recent_rows["balls"] or 0)
        if n_balls == 0:
            return "No balls have been bowled yet in this innings."
        return (
            f"In the last {n_balls} deliveries, {team} hit {recent_rows['fours']} four(s), "
            f"{recent_rows['sixes']} six(es), and lost {recent_rows['wickets']} wicket(s)."
        )

    return UNSUPPORTED_ANSWER


_SUPPORTED_INTENTS = {
    "top_scorer", "top_wicket_taker", "score", "run_rate", "required_rate",
    "wickets_fallen", "sixes", "fours", "last_over", "player_stats", "player_sixes", "player_fours",
    "match_situation", "recent_boundaries",
}


async def answer_question_detailed(
    session_factory,
    match_id: str,
    question: str,
    ai: AIService,
    last_player: str | None = None,
) -> AskResult:
    """Route the question first, then read one consistent DB snapshot for the answer."""
    async with session_factory() as db:
        exists = (await db.execute(text("SELECT 1 FROM krikbuzz.matches WHERE id=:m"), {"m": match_id})).first()
    if exists is None:
        raise ApiError(404, "match_not_found", "Match not found")

    _, ta, tb = fixture_info(match_id)
    allowed_names = list(ROSTER[ta]) + list(ROSTER[tb])
    allowed_ids = {PLAYER_BY_NAME[n.lower()] for n in allowed_names if n.lower() in PLAYER_BY_NAME}
    previous: str | None = None
    if isinstance(last_player, str):
        raw_prev = last_player.strip()
        if raw_prev in PLAYER_NAMES and raw_prev in allowed_ids:
            previous = raw_prev
        elif raw_prev.lower() in PLAYER_BY_NAME and PLAYER_BY_NAME[raw_prev.lower()] in allowed_ids:
            previous = PLAYER_BY_NAME[raw_prev.lower()]
    route = rule_intent(question, previous)
    if route is not None and route[1] is not None and route[1] not in allowed_ids:
        route = None
    source = "verified_sql"
    requested_innings: int | None = None
    if route is None:
        intent, pid, innings_hint = await ai.classify_intent(question, allowed_names, previous)
        if pid is not None and pid not in allowed_ids:
            return AskResult(UNSUPPORTED_ANSWER, False, "unsupported", "unsupported")
        source = "intent_llm"
        if intent not in _SUPPORTED_INTENTS:
            return AskResult(UNSUPPORTED_ANSWER, False, "unsupported", "unsupported")
        requested_innings = innings_hint
        route = (intent, pid)
    intent, pid = route
    if intent == "need_player":
        return AskResult(NEED_PLAYER_ANSWER, False, "unsupported", "unsupported")
    if intent not in _SUPPORTED_INTENTS:
        return AskResult(UNSUPPORTED_ANSWER, False, "unsupported", "unsupported")

    # Fresh read-only snapshot after intent classification: no inference runs inside this transaction.
    async with session_factory() as db:
        async with db.begin():
            await db.execute(text("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY"))
            answer = await _answer_intent(db, match_id, intent, pid, requested_innings)
    player = pid if intent in {"player_stats", "player_sixes", "player_fours"} else None
    return AskResult(answer=answer, supported=True, intent=intent, source=source, player=player)


async def answer_question(
    session_factory, match_id: str, question: str, ai: AIService, last_player: str | None = None
) -> str:
    return (await answer_question_detailed(session_factory, match_id, question, ai, last_player)).answer
