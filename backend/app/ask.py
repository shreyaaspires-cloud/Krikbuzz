"""Ask the match: rule-first intent routing, LLM only picks an intent, SQL answers."""
from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Any

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from .ai import AIService
from .errors import ApiError
from .scoring import PLAYER_BY_NAME, PLAYER_NAMES, ROSTER, TEAMS, order_of, overs_display, player_id, run_rate

UNSUPPORTED_ANSWER = (
    "I can't answer that from the live match data. I don't have enough match data to answer that question. "
    "Ask about the score, run rate, required rate, top scorer, top wicket taker, sixes, fours, the last over, or a player's stats."
)


@dataclass(frozen=True)
class AskResult:
    answer: str
    supported: bool
    intent: str
    source: str  # "verified_sql" | "intent_llm" | "unsupported"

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


def rule_intent(question: str) -> tuple[str, str | None] | None:
    raw = question.lower().strip()
    q = re.sub(r"[-']", " ", raw)
    q = re.sub(r"\s+", " ", q)
    tokens = set(re.findall(r"[a-z0-9]+", q))
    pid = find_player(q)
    if pid:
        return "player_stats", pid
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
    if (
        re.search(r"\b6s\b", q)
        or "sixes" in tokens
        or "maximums" in tokens
        or ("six" in q and any(k in q for k in ("how many", "total", "count", "so far", "hit", "number", "scored")))
    ):
        return "sixes", None
    if (
        re.search(r"\b4s\b", q)
        or "fours" in tokens
        or ("four" in q and any(k in q for k in ("how many", "total", "count", "so far", "hit", "number", "scored")))
        or ("boundaries" in tokens and any(k in q for k in ("how many", "total", "count", "so far", "hit", "number")))
    ):
        return "fours", None
    if any(k in q for k in ("last over", "previous over", "latest over", "recent over", "over just bowled")):
        return "last_over", None
    if "crr" in tokens or any(k in q for k in ("run rate", "scoring rate", "current rate")):
        return "run_rate", None
    if any(k in q for k in ("score", "how many runs", "total", "chasing", "match status")):
        return "score", None
    return None


async def _innings_context(db: AsyncSession, match_id: str) -> tuple[dict[str, Any], dict[str, Any]]:
    match = (
        await db.execute(
            text("SELECT id, current_cycle, current_innings FROM krikbuzz.matches WHERE id=:m"),
            {"m": match_id},
        )
    ).mappings().first()
    if match is None:
        raise ApiError(404, "match_not_found", "Match not found")
    inn = (
        await db.execute(
            text(
                "SELECT * FROM krikbuzz.innings WHERE match_id=:m AND cycle_id=:c AND innings=:i"
            ),
            {"m": match_id, "c": match["current_cycle"], "i": match["current_innings"]},
        )
    ).mappings().first()
    if inn is None:
        raise ApiError(404, "innings_not_found", "No live innings")
    return dict(match), dict(inn)


async def _answer_intent(db: AsyncSession, match_id: str, intent: str, pid: str | None) -> str:
    match, inn = await _innings_context(db, match_id)
    params = {"m": match_id, "c": match["current_cycle"], "i": match["current_innings"]}
    team = TEAMS[inn["batting_team"]]
    runs = int(inn["runs"])
    wickets = int(inn["wickets"])
    legal = int(inn["legal_balls"])
    overs = overs_display(legal)
    target = inn["target"]

    if intent == "score":
        text_out = f"{team} are {runs}/{wickets} after {overs} overs."
        if target is not None:
            need = int(target) - runs
            if need > 0:
                text_out += f" They are chasing {target} and need {need} more runs."
            else:
                text_out += f" They have chased {target}."
        return text_out

    if intent == "run_rate":
        if legal == 0:
            return f"{team} have not faced a legal ball yet, so the run rate is not set."
        return f"{team}'s current run rate is {run_rate(runs, legal):.2f} runs per over."

    if intent == "required_rate":
        if inn["innings"] != 2 or target is None:
            return "There is no target yet because this is the first innings."
        need = int(target) - runs
        if need <= 0:
            return f"{team} have already reached the target of {target}."
        left = 120 - legal
        if left <= 0:
            return f"{team} need {need} runs but no balls remain."
        rr = 6 * need / left
        return f"{team} need {need} runs from {left} balls. The required rate is {rr:.2f} runs per over."

    if intent == "top_scorer":
        row = (
            await db.execute(
                text(
                    "SELECT batter_id, SUM(bat_runs)::int AS runs, "
                    "COUNT(*) FILTER (WHERE kind <> 'wide')::int AS balls, "
                    "COUNT(*) FILTER (WHERE bat_runs = 4)::int AS fours, "
                    "COUNT(*) FILTER (WHERE bat_runs = 6)::int AS sixes "
                    "FROM krikbuzz.balls WHERE match_id=:m AND cycle_id=:c AND innings=:i "
                    "GROUP BY batter_id HAVING COUNT(*) FILTER (WHERE kind <> 'wide') > 0 "
                    "ORDER BY runs DESC, balls ASC, batter_id ASC LIMIT 1"
                ),
                params,
            )
        ).mappings().first()
        if row is None:
            return "No balls have been faced yet, so there is no top scorer."
        name = PLAYER_NAMES.get(row["batter_id"], row["batter_id"])
        sr = 100 * int(row["runs"]) / int(row["balls"]) if int(row["balls"]) else 0.0
        fours_n = int(row["fours"])
        sixes_n = int(row["sixes"])
        f_label = "four" if fours_n == 1 else "fours"
        s_label = "six" if sixes_n == 1 else "sixes"
        return (
            f"{name} is the top scorer with {row['runs']} runs from {row['balls']} balls. "
            f"({fours_n} {f_label}, {sixes_n} {s_label}, SR {sr:.1f}.)"
        )

    if intent == "top_wicket_taker":
        row = (
            await db.execute(
                text(
                    "SELECT bowler_id, COUNT(*) FILTER (WHERE wicket)::int AS wickets, "
                    "COALESCE(SUM(bat_runs + extras), 0)::int AS runs, "
                    "COUNT(*) FILTER (WHERE legal)::int AS legal "
                    "FROM krikbuzz.balls WHERE match_id=:m AND cycle_id=:c AND innings=:i "
                    "GROUP BY bowler_id HAVING COUNT(*) FILTER (WHERE wicket) > 0 "
                    "ORDER BY wickets DESC, runs ASC, bowler_id ASC LIMIT 1"
                ),
                params,
            )
        ).mappings().first()
        if row is None:
            return "No wickets have fallen yet."
        name = PLAYER_NAMES.get(row["bowler_id"], row["bowler_id"])
        legal_b = int(row["legal"] or 0)
        econ = 6 * int(row["runs"]) / legal_b if legal_b else 0.0
        return (
            f"{name} is the top wicket taker with {row['wickets']} wicket(s) for {row['runs']} runs. "
            f"({overs_display(legal_b)} overs, economy {econ:.2f}.)"
        )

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
            return f"{team} have not hit a {single} yet."
        label = single if n == 1 else plural
        return f"{team} have hit {n} {label} so far."

    if intent == "last_over":
        row = (
            await db.execute(
                text(
                    "SELECT o.over_no, o.runs, o.state, "
                    "(SELECT COUNT(*)::int FROM krikbuzz.balls b WHERE b.match_id=o.match_id AND b.cycle_id=o.cycle_id "
                    " AND b.innings=o.innings AND b.over_no=o.over_no AND b.wicket) AS wickets "
                    "FROM krikbuzz.overs o WHERE o.match_id=:m AND o.cycle_id=:c AND o.innings=:i "
                    "AND o.deliveries > 0 ORDER BY (o.state='completed') DESC, o.over_no DESC LIMIT 1"
                ),
                params,
            )
        ).mappings().first()
        if row is None:
            return "No balls have been bowled yet."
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
        suffix = " (in progress)" if row["state"] != "completed" else ""
        seq_str = f" Balls: {', '.join(chips)}." if chips else ""
        return (
            f"In over {row['over_no']}, {team} scored {row['runs']} run(s) and lost {row['wickets']} wicket(s).{suffix}{seq_str}"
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

    return UNSUPPORTED_ANSWER


_SUPPORTED_INTENTS = {
    "top_scorer", "top_wicket_taker", "score", "run_rate", "required_rate",
    "sixes", "fours", "last_over", "player_stats",
}


async def answer_question_detailed(db: AsyncSession, match_id: str, question: str, ai: AIService) -> AskResult:
    await _innings_context(db, match_id)  # 404 checks
    route = rule_intent(question)
    source = "verified_sql"
    if route is None:
        route = await ai.classify_intent(question, ROSTER_NAMES)
        source = "intent_llm"
    intent, pid = route
    if intent not in _SUPPORTED_INTENTS:
        return AskResult(
            answer=UNSUPPORTED_ANSWER,
            supported=False,
            intent="unsupported",
            source="unsupported",
        )
    answer = await _answer_intent(db, match_id, intent, pid)
    return AskResult(answer=answer, supported=True, intent=intent, source=source)


async def answer_question(db: AsyncSession, match_id: str, question: str, ai: AIService) -> str:
    return (await answer_question_detailed(db, match_id, question, ai)).answer
