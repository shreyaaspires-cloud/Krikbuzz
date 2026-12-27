"""Persistence, snapshot queries and the single serialized ball step.

Lock order: per-match local hub lock -> DB match row FOR UPDATE -> over row
FOR UPDATE -> prediction rows. Publish happens only after commit while the
same local lock is held.
"""
from __future__ import annotations

import json
import random
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from .db import get_session_factory
from .errors import ApiError
from .hub import MatchHub
from .scoring import (
    BALLS_PER_INNINGS,
    BUCKETS,
    MATCH_TITLE,
    OVERS_PER_INNINGS,
    PLAYER_NAMES,
    TEAMS,
    BallRecord,
    InningsState,
    MatchState,
    Transitions,
    bucket_for_runs,
    fallback_commentary,
    order_of,
    overs_display,
    play_ball,
    player_id,
    points_for,
    run_rate,
)

DEFAULT_MATCH_ID = "demo"


def iso(dt: datetime | str | None) -> str | None:
    if dt is None:
        return None
    if isinstance(dt, str):
        return dt
    return dt.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def serialize_ball_row(row: Any) -> dict[str, Any]:
    snap = dict(row["event_snapshot"] or {})
    snap["seq"] = int(row["seq"])
    snap["commentary"] = row["commentary"] or ""
    snap["commentary_status"] = row["commentary_status"] or "fallback"
    snap["created_at"] = iso(row["created_at"])
    snap.setdefault("type", "ball")
    return snap


BALL_SELECT = (
    "SELECT b.seq, b.event_snapshot, b.commentary, b.commentary_status, b.created_at "
    "FROM krikbuzz.balls b "
)


class Game:
    def __init__(self, hub: MatchHub, rng: random.Random | None = None):
        self.hub = hub
        self.rng = rng or random.Random()

    # ------------------------------------------------------------------ hub
    async def ensure_match(self, match_id: str) -> bool:
        """Initialize hub state for a match if needed. Returns False if unknown."""
        async with self.hub.lock(match_id):
            session_factory = get_session_factory()
            async with session_factory() as db:
                match = (
                    await db.execute(
                        text("SELECT id, last_seq FROM krikbuzz.matches WHERE id=:m"), {"m": match_id}
                    )
                ).mappings().first()
                if match is None:
                    return False
                if not self.hub.has_match(match_id):
                    await self._init_hub(db, match_id, int(match["last_seq"]))
                return True

    async def _init_hub(self, db: AsyncSession, match_id: str, last_seq: int) -> None:
        rows = (
            await db.execute(
                text(BALL_SELECT + "WHERE b.match_id=:m AND b.seq <= :h ORDER BY b.seq DESC LIMIT 500"),
                {"m": match_id, "h": last_seq},
            )
        ).mappings().all()
        balls = [serialize_ball_row(r) for r in reversed(rows)]
        self.hub.init_match(match_id, last_seq, balls)

    # ------------------------------------------------------------- ball step
    async def step(self, match_id: str) -> dict[str, Any]:
        async with self.hub.lock(match_id):
            session_factory = get_session_factory()
            now = datetime.now(timezone.utc)
            summary_event: dict[str, Any] | None = None
            settled_any = False
            voided_any = False
            async with session_factory() as db:
                async with db.begin():
                    m = (
                        await db.execute(
                            text(
                                "SELECT id, current_cycle, current_innings, last_seq "
                                "FROM krikbuzz.matches WHERE id=:id FOR UPDATE"
                            ),
                            {"id": match_id},
                        )
                    ).mappings().first()
                    if m is None:
                        raise ApiError(404, "match_not_found", "Match not found")
                    cycle_id = int(m["current_cycle"])
                    innings_no = int(m["current_innings"])
                    if not self.hub.has_match(match_id):
                        await self._init_hub(db, match_id, int(m["last_seq"]))

                    cycle = (
                        await db.execute(
                            text(
                                "SELECT team_first, team_second FROM krikbuzz.cycles "
                                "WHERE match_id=:m AND cycle_id=:c"
                            ),
                            {"m": match_id, "c": cycle_id},
                        )
                    ).mappings().first()
                    state = await self._load_state(db, match_id, cycle_id, innings_no, cycle)
                    old_inn = state.inn
                    old_over_no = old_inn.over_no
                    over_row = (
                        await db.execute(
                            text(
                                "SELECT over_no, state, deliveries, legal_balls, runs, bowler_id, started_seq "
                                "FROM krikbuzz.overs WHERE match_id=:m AND cycle_id=:c AND innings=:i "
                                "AND over_no=:o FOR UPDATE"
                            ),
                            {"m": match_id, "c": cycle_id, "i": innings_no, "o": old_over_no},
                        )
                    ).mappings().first()
                    if over_row is None:
                        raise RuntimeError(f"missing over row {old_over_no}")

                    new_state, rec, trans = play_ball(state, self.rng)
                    seq = int(m["last_seq"]) + 1
                    event = self._build_event(rec, seq, old_inn, cycle_id, innings_no, now)
                    snapshot_json = json.dumps(event)
                    commentary = fallback_commentary(rec)

                    await db.execute(
                        text(
                            "INSERT INTO krikbuzz.balls "
                            "(match_id, seq, cycle_id, innings, over_no, ball_in_over, delivery_in_over, kind, "
                            " legal, bat_runs, extras, wicket, wicket_type, batter_id, bowler_id, dismissed_batter_id, "
                            " event_snapshot, commentary, commentary_status, created_at) "
                            "VALUES (:m, :seq, :c, :i, :over_no, :ball_in_over, :delivery, :kind, :legal, :bat_runs, "
                            " :extras, :wicket, :wicket_type, :batter, :bowler, :dismissed, CAST(:snap AS jsonb), "
                            " :commentary, 'pending', :created_at)"
                        ),
                        {
                            "m": match_id,
                            "seq": seq,
                            "c": cycle_id,
                            "i": innings_no,
                            "over_no": rec.over_no,
                            "ball_in_over": rec.ball_in_over,
                            "delivery": rec.delivery_in_over,
                            "kind": rec.kind,
                            "legal": rec.legal,
                            "bat_runs": rec.bat_runs,
                            "extras": rec.extras,
                            "wicket": rec.wicket,
                            "wicket_type": rec.wicket_type,
                            "batter": rec.batter_id,
                            "bowler": rec.bowler_id,
                            "dismissed": rec.dismissed_batter_id,
                            "snap": snapshot_json,
                            "commentary": commentary,
                            "created_at": now,
                        },
                    )

                    # Overs: mark started, create the next open over, update totals.
                    first_delivery = old_inn.over_deliveries == 0
                    if first_delivery:
                        await db.execute(
                            text(
                                "UPDATE krikbuzz.overs SET state='started', bowler_id=:b, started_seq=:seq "
                                "WHERE match_id=:m AND cycle_id=:c AND innings=:i AND over_no=:o"
                            ),
                            {"b": rec.bowler_id, "seq": seq, "m": match_id, "c": cycle_id, "i": innings_no, "o": old_over_no},
                        )
                        if old_over_no < OVERS_PER_INNINGS:
                            await db.execute(
                                text(
                                    "INSERT INTO krikbuzz.overs(match_id, cycle_id, innings, over_no, state) "
                                    "VALUES (:m, :c, :i, :o, 'open')"
                                ),
                                {"m": match_id, "c": cycle_id, "i": innings_no, "o": old_over_no + 1},
                            )
                    if trans.over_completed:
                        await db.execute(
                            text(
                                "UPDATE krikbuzz.overs SET runs=:runs, legal_balls=:lb, deliveries=:d, "
                                "state='completed', ended_seq=:seq "
                                "WHERE match_id=:m AND cycle_id=:c AND innings=:i AND over_no=:o"
                            ),
                            {
                                "runs": rec.over_runs,
                                "lb": old_inn.over_legal + 1,
                                "d": old_inn.over_deliveries + 1,
                                "seq": seq,
                                "m": match_id,
                                "c": cycle_id,
                                "i": innings_no,
                                "o": old_over_no,
                            },
                        )
                    else:
                        await db.execute(
                            text(
                                "UPDATE krikbuzz.overs SET runs=:runs, legal_balls=:lb, deliveries=:d, state='started' "
                                "WHERE match_id=:m AND cycle_id=:c AND innings=:i AND over_no=:o"
                            ),
                            {
                                "runs": rec.over_runs,
                                "lb": rec.ball_in_over,
                                "d": old_inn.over_deliveries + 1,
                                "m": match_id,
                                "c": cycle_id,
                                "i": innings_no,
                                "o": old_over_no,
                            },
                        )

                    # Predictions: settle completed over, void unfinished overs on innings end.
                    if trans.innings_completed:
                        if trans.over_completed:
                            settled_any = (
                                await self._settle_predictions(
                                    db, match_id, cycle_id, innings_no, old_over_no, rec.over_runs, now
                                )
                                or settled_any
                            )
                        await db.execute(
                            text(
                                "UPDATE krikbuzz.overs SET state='void' "
                                "WHERE match_id=:m AND cycle_id=:c AND innings=:i AND state IN ('open','started')"
                            ),
                            {"m": match_id, "c": cycle_id, "i": innings_no},
                        )
                        res = await db.execute(
                            text(
                                "UPDATE krikbuzz.predictions SET status='void', settled_at=:now "
                                "WHERE match_id=:m AND cycle_id=:c AND innings=:i AND status='pending' "
                                "AND over_no IN (SELECT over_no FROM krikbuzz.overs "
                                "WHERE match_id=:m AND cycle_id=:c AND innings=:i AND state='void')"
                            ),
                            {"now": now, "m": match_id, "c": cycle_id, "i": innings_no},
                        )
                        voided_any = (res.rowcount or 0) > 0
                    elif trans.over_completed:
                        settled_any = await self._settle_predictions(
                            db, match_id, cycle_id, innings_no, old_over_no, rec.over_runs, now
                        )

                    # Innings row: final for the ended innings, or live state.
                    if trans.innings_completed and trans.ended_inn is not None:
                        e = trans.ended_inn
                        await db.execute(
                            text(
                                "UPDATE krikbuzz.innings SET runs=:runs, wickets=:w, legal_balls=:lb, deliveries=:d, "
                                "extras=:e, striker_id=:sid, non_striker_id=:nsid, next_batter_order=:nb, "
                                "free_hit=:fh, status='completed' "
                                "WHERE match_id=:m AND cycle_id=:c AND innings=:i"
                            ),
                            {
                                "runs": e.runs,
                                "w": e.wickets,
                                "lb": e.legal_balls,
                                "d": e.deliveries,
                                "e": e.extras,
                                "sid": player_id(old_inn.batting_team, e.striker),
                                "nsid": player_id(old_inn.batting_team, e.non_striker),
                                "nb": e.next_batter,
                                "fh": e.free_hit,
                                "m": match_id,
                                "c": cycle_id,
                                "i": innings_no,
                            },
                        )
                        highlights = await self._compute_highlights(db, match_id, cycle_id, innings_no)
                        summary = {
                            "cycle": cycle_id,
                            "innings": innings_no,
                            "batting_team": old_inn.batting_team,
                            "runs": e.runs,
                            "wickets": e.wickets,
                            "overs": overs_display(e.legal_balls),
                            "highlights": highlights,
                        }
                        await db.execute(
                            text(
                                "INSERT INTO krikbuzz.innings_summaries(match_id, cycle_id, innings, summary) "
                                "VALUES (:m, :c, :i, CAST(:s AS jsonb)) "
                                "ON CONFLICT (match_id, cycle_id, innings) DO NOTHING"
                            ),
                            {"m": match_id, "c": cycle_id, "i": innings_no, "s": json.dumps(summary)},
                        )
                        summary_event = {
                            "type": "innings_summary",
                            "cycle": cycle_id,
                            "innings": innings_no,
                            "highlights": highlights,
                        }
                        if trans.new_cycle:
                            await db.execute(
                                text(
                                    "UPDATE krikbuzz.cycles SET status='completed', result=:res, ended_at=:now "
                                    "WHERE match_id=:m AND cycle_id=:c"
                                ),
                                {"res": trans.result, "now": now, "m": match_id, "c": cycle_id},
                            )
                            new_cycle = cycle_id + 1
                            await db.execute(
                                text(
                                    "INSERT INTO krikbuzz.cycles(match_id, cycle_id, team_first, team_second) "
                                    "VALUES (:m, :c, :f, :s)"
                                ),
                                {
                                    "m": match_id,
                                    "c": new_cycle,
                                    "f": new_state.team_first,
                                    "s": new_state.team_second,
                                },
                            )
                            await self._insert_innings_start(db, match_id, new_cycle, 1, new_state.inn)
                        else:
                            await self._insert_innings_start(db, match_id, cycle_id, 2, new_state.inn)
                    else:
                        n = new_state.inn
                        await db.execute(
                            text(
                                "UPDATE krikbuzz.innings SET runs=:runs, wickets=:w, legal_balls=:lb, deliveries=:d, "
                                "extras=:e, striker_id=:sid, non_striker_id=:nsid, next_batter_order=:nb, "
                                "free_hit=:fh, status='live' "
                                "WHERE match_id=:m AND cycle_id=:c AND innings=:i"
                            ),
                            {
                                "runs": n.runs,
                                "w": n.wickets,
                                "lb": n.legal_balls,
                                "d": n.deliveries,
                                "e": n.extras,
                                "sid": player_id(n.batting_team, n.striker),
                                "nsid": player_id(n.batting_team, n.non_striker),
                                "nb": n.next_batter,
                                "fh": n.free_hit,
                                "m": match_id,
                                "c": cycle_id,
                                "i": innings_no,
                            },
                        )

                    # Match row + canonical stored snapshot.
                    final_inn = new_state.inn
                    stored_snapshot = {
                        "cycle": new_state.cycle,
                        "innings": new_state.innings,
                        "batting_team": final_inn.batting_team,
                        "bowling_team": final_inn.bowling_team,
                        "score": event["score"],
                        "extras": {"wides": None, "no_balls": None},
                        "target": final_inn.target,
                        "last_seq": seq,
                    }
                    if trans.new_cycle and trans.result:
                        stored_snapshot["last_result"] = trans.result
                    await db.execute(
                        text(
                            "UPDATE krikbuzz.matches SET current_cycle=:c, current_innings=:i, last_seq=:seq, "
                            "snapshot=CAST(:snap AS jsonb), updated_at=:now WHERE id=:m"
                        ),
                        {
                            "c": new_state.cycle,
                            "i": new_state.innings,
                            "seq": seq,
                            "snap": json.dumps(stored_snapshot),
                            "now": now,
                            "m": match_id,
                        },
                    )

            # ---- after commit, still under the match lock: publish only ----
            messages: list[dict[str, Any]] = []
            # Crash-gap backfill: if the hub missed committed balls, enqueue them first.
            if self.hub.has_match(match_id) and self.hub.last_seq(match_id) < seq - 1:
                async with session_factory() as rdb:
                    gap_rows = (
                        await rdb.execute(
                            text(
                                BALL_SELECT
                                + "WHERE b.match_id=:m AND b.seq > :lo AND b.seq < :hi ORDER BY b.seq ASC"
                            ),
                            {"m": match_id, "lo": self.hub.last_seq(match_id), "hi": seq},
                        )
                    ).mappings().all()
                    for r in gap_rows:
                        messages.append(serialize_ball_row(r))
            messages.append(event)
            if summary_event is not None:
                messages.append(summary_event)
            target_changed = first_delivery or trans.innings_completed
            if target_changed:
                async with session_factory() as rdb:
                    new_target = await self._prediction_target(rdb, match_id, new_state.cycle, new_state.innings)
                messages.append(
                    {
                        "type": "match_state",
                        "cycle": new_state.cycle,
                        "innings": new_state.innings,
                        "predictionTarget": new_target,
                    }
                )
            if settled_any or voided_any:
                async with session_factory() as rdb:
                    entries = await self.leaderboard(rdb, match_id)
                messages.append({"type": "leaderboard", "entries": entries})
            # Millisecond precision publish timestamp: stamped right before enqueueing, after
            # commit and after any auxiliary queries, so latency measures delivery only.
            event["published_at"] = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"
            self.hub.publish_locked(match_id, messages)
            return {
                "event": event,
                "transitions": trans,
                "messages": messages,
                "seq": seq,
            }

    async def _insert_innings_start(
        self, db: AsyncSession, match_id: str, cycle_id: int, innings_no: int, inn: InningsState
    ) -> None:
        await db.execute(
            text(
                "INSERT INTO krikbuzz.innings "
                "(match_id, cycle_id, innings, batting_team, bowling_team, striker_id, non_striker_id, target) "
                "VALUES (:m, :c, :i, :bt, :bw, :sid, :nsid, :target)"
            ),
            {
                "m": match_id,
                "c": cycle_id,
                "i": innings_no,
                "bt": inn.batting_team,
                "bw": inn.bowling_team,
                "sid": player_id(inn.batting_team, 1),
                "nsid": player_id(inn.batting_team, 2),
                "target": inn.target,
            },
        )
        await db.execute(
            text(
                "INSERT INTO krikbuzz.overs(match_id, cycle_id, innings, over_no, state) "
                "VALUES (:m, :c, :i, 1, 'open')"
            ),
            {"m": match_id, "c": cycle_id, "i": innings_no},
        )

    async def _load_state(
        self, db: AsyncSession, match_id: str, cycle_id: int, innings_no: int, cycle: Any
    ) -> MatchState:
        inn_row = (
            await db.execute(
                text(
                    "SELECT * FROM krikbuzz.innings WHERE match_id=:m AND cycle_id=:c AND innings=:i"
                ),
                {"m": match_id, "c": cycle_id, "i": innings_no},
            )
        ).mappings().first()
        if inn_row is None:
            raise RuntimeError("missing current innings")
        over_no = int(inn_row["legal_balls"]) // 6 + 1
        over_row = (
            await db.execute(
                text(
                    "SELECT * FROM krikbuzz.overs WHERE match_id=:m AND cycle_id=:c AND innings=:i AND over_no=:o"
                ),
                {"m": match_id, "c": cycle_id, "i": innings_no, "o": over_no},
            )
        ).mappings().first()
        bowler_rows = (
            await db.execute(
                text(
                    "SELECT bowler_id, COUNT(*) AS legal FROM krikbuzz.balls "
                    "WHERE match_id=:m AND cycle_id=:c AND innings=:i AND legal "
                    "GROUP BY bowler_id"
                ),
                {"m": match_id, "c": cycle_id, "i": innings_no},
            )
        ).mappings().all()
        overs_bowled = [0] * 11
        for row in bowler_rows:
            order = order_of(row["bowler_id"])
            if 1 <= order <= 11:
                overs_bowled[order - 1] = int(row["legal"]) // 6
        last_bowler = 0
        if over_no > 1:
            last_row = (
                await db.execute(
                    text(
                        "SELECT bowler_id FROM krikbuzz.overs WHERE match_id=:m AND cycle_id=:c AND innings=:i "
                        "AND over_no=:o AND state='completed'"
                    ),
                    {"m": match_id, "c": cycle_id, "i": innings_no, "o": over_no - 1},
                )
            ).mappings().first()
            if last_row and last_row["bowler_id"]:
                last_bowler = order_of(last_row["bowler_id"])
        over_bowler = order_of(over_row["bowler_id"]) if over_row and over_row["bowler_id"] else 0
        inn = InningsState(
            batting_team=inn_row["batting_team"],
            bowling_team=inn_row["bowling_team"],
            runs=int(inn_row["runs"]),
            wickets=int(inn_row["wickets"]),
            legal_balls=int(inn_row["legal_balls"]),
            deliveries=int(inn_row["deliveries"]),
            extras=int(inn_row["extras"]),
            striker=order_of(inn_row["striker_id"]),
            non_striker=order_of(inn_row["non_striker_id"]),
            next_batter=int(inn_row["next_batter_order"]),
            free_hit=bool(inn_row["free_hit"]),
            target=inn_row["target"],
            over_no=over_no,
            over_legal=int(over_row["legal_balls"]) if over_row else 0,
            over_runs=int(over_row["runs"]) if over_row else 0,
            over_deliveries=int(over_row["deliveries"]) if over_row else 0,
            over_bowler=over_bowler,
            overs_bowled=tuple(overs_bowled),
            last_over_bowler=last_bowler,
        )
        return MatchState(
            cycle=cycle_id,
            innings=innings_no,
            team_first=cycle["team_first"],
            team_second=cycle["team_second"],
            inn=inn,
        )

    def _build_event(
        self, rec: BallRecord, seq: int, old_inn: InningsState, cycle_id: int, innings_no: int, now: datetime
    ) -> dict[str, Any]:
        return {
            "type": "ball",
            "seq": seq,
            "cycle": cycle_id,
            "innings": innings_no,
            "over": rec.over_no,
            "ball": rec.ball_in_over,
            "label": rec.label,
            "is_legal": rec.legal,
            "batter": PLAYER_NAMES[rec.batter_id],
            "bowler": PLAYER_NAMES[rec.bowler_id],
            "runs_bat": rec.bat_runs,
            "extras": rec.extras,
            "runs": rec.bat_runs + rec.extras,
            "extra_type": rec.extra_type,
            "wicket": rec.wicket,
            "wicket_type": rec.wicket_type,
            "commentary": "",
            "commentary_status": "pending",
            "score": rec.score,
            "created_at": iso(now),
            "batter_id": rec.batter_id,
            "bowler_id": rec.bowler_id,
            "dismissed_batter_id": rec.dismissed_batter_id,
            "batting_team": old_inn.batting_team,
            "bowling_team": old_inn.bowling_team,
            "free_hit": rec.is_free_hit_delivery,
        }

    async def _settle_predictions(
        self,
        db: AsyncSession,
        match_id: str,
        cycle_id: int,
        innings_no: int,
        over_no: int,
        over_runs: int,
        now: datetime,
    ) -> bool:
        rows = (
            await db.execute(
                text(
                    "SELECT id::text AS id, bucket FROM krikbuzz.predictions "
                    "WHERE match_id=:m AND cycle_id=:c AND innings=:i AND over_no=:o AND status='pending' "
                    "FOR UPDATE"
                ),
                {"m": match_id, "c": cycle_id, "i": innings_no, "o": over_no},
            )
        ).mappings().all()
        if not rows:
            return False
        actual_bucket = bucket_for_runs(over_runs)
        for row in rows:
            pts = points_for(row["bucket"], over_runs)
            await db.execute(
                text(
                    "UPDATE krikbuzz.predictions SET status='scored', points=:p, settled_at=:now "
                    "WHERE id=CAST(:id AS uuid) AND status='pending'"
                ),
                {"p": pts, "now": now, "id": row["id"]},
            )
        return True

    async def _compute_highlights(
        self, db: AsyncSession, match_id: str, cycle_id: int, innings_no: int
    ) -> list[dict[str, str]]:
        params = {"m": match_id, "c": cycle_id, "i": innings_no}
        highlights: list[dict[str, str]] = []
        top_bat = (
            await db.execute(
                text(
                    "SELECT batter_id, SUM(bat_runs)::int AS runs, COUNT(*) FILTER (WHERE kind <> 'wide')::int AS balls "
                    "FROM krikbuzz.balls WHERE match_id=:m AND cycle_id=:c AND innings=:i "
                    "GROUP BY batter_id ORDER BY runs DESC, balls ASC, batter_id ASC LIMIT 1"
                ),
                params,
            )
        ).mappings().first()
        if top_bat:
            name = PLAYER_NAMES.get(top_bat["batter_id"], top_bat["batter_id"])
            highlights.append(
                {
                    "kind": "top_scorer",
                    "text": f"{name} top-scored with {top_bat['runs']} runs from {top_bat['balls']} balls.",
                }
            )
        top_bowl = (
            await db.execute(
                text(
                    "SELECT bowler_id, COUNT(*) FILTER (WHERE wicket)::int AS wickets, "
                    "COALESCE(SUM(bat_runs + extras), 0)::int AS runs, "
                    "COUNT(*) FILTER (WHERE legal)::int AS balls "
                    "FROM krikbuzz.balls WHERE match_id=:m AND cycle_id=:c AND innings=:i "
                    "GROUP BY bowler_id ORDER BY wickets DESC, runs ASC, bowler_id ASC LIMIT 1"
                ),
                params,
            )
        ).mappings().first()
        if top_bowl:
            name = PLAYER_NAMES.get(top_bowl["bowler_id"], top_bowl["bowler_id"])
            highlights.append(
                {
                    "kind": "best_bowler",
                    "text": f"{name} led the attack with {top_bowl['wickets']} wicket(s) for {top_bowl['runs']} runs.",
                }
            )
        big_over = (
            await db.execute(
                text(
                    "SELECT over_no, runs FROM krikbuzz.overs WHERE match_id=:m AND cycle_id=:c AND innings=:i "
                    "AND state='completed' ORDER BY runs DESC, over_no ASC LIMIT 1"
                ),
                params,
            )
        ).mappings().first()
        if big_over:
            highlights.append(
                {
                    "kind": "biggest_over",
                    "text": f"Over {big_over['over_no']} was the biggest, with {big_over['runs']} runs.",
                }
            )
        if not highlights:
            highlights.append({"kind": "note", "text": "No balls were bowled in this innings."})
        return highlights

    # -------------------------------------------------------------- queries
    async def _prediction_target(
        self, db: AsyncSession, match_id: str, cycle_id: int, innings_no: int
    ) -> dict[str, int] | None:
        row = (
            await db.execute(
                text(
                    "SELECT over_no FROM krikbuzz.overs WHERE match_id=:m AND cycle_id=:c AND innings=:i "
                    "AND state='open' ORDER BY over_no ASC LIMIT 1"
                ),
                {"m": match_id, "c": cycle_id, "i": innings_no},
            )
        ).mappings().first()
        if row is None:
            return None
        return {"innings": innings_no, "over": int(row["over_no"])}

    async def _open_over_no(self, db: AsyncSession, match_id: str, cycle_id: int, innings_no: int) -> int | None:
        target = await self._prediction_target(db, match_id, cycle_id, innings_no)
        return target["over"] if target else None

    async def get_recent(self, db: AsyncSession, match_id: str, limit: int) -> dict[str, Any]:
        match = (
            await db.execute(text("SELECT last_seq FROM krikbuzz.matches WHERE id=:m"), {"m": match_id})
        ).mappings().first()
        if match is None:
            raise ApiError(404, "match_not_found", "Match not found")
        head = int(match["last_seq"])
        rows = (
            await db.execute(
                text(BALL_SELECT + "WHERE b.match_id=:m AND b.seq <= :h ORDER BY b.seq DESC LIMIT :limit"),
                {"m": match_id, "h": head, "limit": limit},
            )
        ).mappings().all()
        return {"balls": [serialize_ball_row(r) for r in reversed(rows)], "last_seq": head}

    async def get_balls_since(self, db: AsyncSession, match_id: str, since: int) -> list[dict[str, Any]]:
        match = (
            await db.execute(text("SELECT last_seq FROM krikbuzz.matches WHERE id=:m"), {"m": match_id})
        ).mappings().first()
        if match is None:
            raise ApiError(404, "match_not_found", "Match not found")
        if since > int(match["last_seq"]):
            raise ApiError(409, "future_cursor", "Cursor is ahead of the server. Reload the match.")
        rows = (
            await db.execute(
                text(BALL_SELECT + "WHERE b.match_id=:m AND b.seq > :since ORDER BY b.seq ASC"),
                {"m": match_id, "since": since},
            )
        ).mappings().all()
        return [serialize_ball_row(r) for r in rows]

    async def fetch_balls_range(
        self, db: AsyncSession, match_id: str, after_seq: int, upto_seq: int, limit: int = 500
    ) -> list[dict[str, Any]]:
        rows = (
            await db.execute(
                text(
                    BALL_SELECT
                    + "WHERE b.match_id=:m AND b.seq > :lo AND b.seq <= :hi ORDER BY b.seq ASC LIMIT :limit"
                ),
                {"m": match_id, "lo": after_seq, "hi": upto_seq, "limit": limit},
            )
        ).mappings().all()
        return [serialize_ball_row(r) for r in rows]

    async def get_snapshot(self, db: AsyncSession, match_id: str) -> dict[str, Any]:
        match = (
            await db.execute(text("SELECT * FROM krikbuzz.matches WHERE id=:m"), {"m": match_id})
        ).mappings().first()
        if match is None:
            raise ApiError(404, "match_not_found", "Match not found")
        cycle_id = int(match["current_cycle"])
        innings_no = int(match["current_innings"])
        cycle = (
            await db.execute(
                text("SELECT * FROM krikbuzz.cycles WHERE match_id=:m AND cycle_id=:c"),
                {"m": match_id, "c": cycle_id},
            )
        ).mappings().first()
        inn = (
            await db.execute(
                text("SELECT * FROM krikbuzz.innings WHERE match_id=:m AND cycle_id=:c AND innings=:i"),
                {"m": match_id, "c": cycle_id, "i": innings_no},
            )
        ).mappings().first()
        if inn is None:
            raise RuntimeError("missing innings")
        params = {"m": match_id, "c": cycle_id, "i": innings_no}
        runs = int(inn["runs"])
        wickets = int(inn["wickets"])
        legal_balls = int(inn["legal_balls"])
        target = inn["target"]
        score = {
            "runs": runs,
            "wickets": wickets,
            "balls": legal_balls,
            "overs": overs_display(legal_balls),
            "run_rate": run_rate(runs, legal_balls),
            "target": target,
        }
        extras_rows = (
            await db.execute(
                text(
                    "SELECT COUNT(*) FILTER (WHERE kind='wide')::int AS wides, "
                    "COUNT(*) FILTER (WHERE kind='no_ball')::int AS no_balls "
                    "FROM krikbuzz.balls WHERE match_id=:m AND cycle_id=:c AND innings=:i"
                ),
                params,
            )
        ).mappings().first()
        wides = int(extras_rows["wides"] or 0)
        no_balls = int(extras_rows["no_balls"] or 0)
        current_over_no = min(legal_balls // 6 + 1, OVERS_PER_INNINGS)
        over_row = (
            await db.execute(
                text(
                    "SELECT * FROM krikbuzz.overs WHERE match_id=:m AND cycle_id=:c AND innings=:i AND over_no=:o"
                ),
                {**params, "o": current_over_no},
            )
        ).mappings().first()
        target_obj = await self._prediction_target(db, match_id, cycle_id, innings_no)

        def bat_stats(batter_id: str | None) -> dict[str, Any] | None:
            if not batter_id:
                return None
            return {"id": batter_id, "name": PLAYER_NAMES.get(batter_id, batter_id)}

        batter_stats_rows = (
            await db.execute(
                text(
                    "SELECT batter_id, COALESCE(SUM(bat_runs),0)::int AS runs, "
                    "COUNT(*) FILTER (WHERE kind <> 'wide')::int AS balls, "
                    "COUNT(*) FILTER (WHERE bat_runs=4)::int AS fours, "
                    "COUNT(*) FILTER (WHERE bat_runs=6)::int AS sixes "
                    "FROM krikbuzz.balls WHERE match_id=:m AND cycle_id=:c AND innings=:i AND batter_id IN (:s, :ns) "
                    "GROUP BY batter_id"
                ),
                {**params, "s": inn["striker_id"], "ns": inn["non_striker_id"]},
            )
        ).mappings().all()
        bat_map = {r["batter_id"]: dict(r) for r in batter_stats_rows}

        def batter_info(batter_id: str) -> dict[str, Any]:
            st = bat_map.get(batter_id, {})
            br = int(st.get("runs", 0))
            bl = int(st.get("balls", 0))
            return {
                "id": batter_id,
                "name": PLAYER_NAMES.get(batter_id, batter_id),
                "runs": br,
                "balls": bl,
                "fours": int(st.get("fours", 0)),
                "sixes": int(st.get("sixes", 0)),
                "strike_rate": round(100 * br / bl, 2) if bl else 0.0,
            }

        bowler_info = None
        if over_row is not None and over_row["bowler_id"]:
            bid = over_row["bowler_id"]
            bst = (
                await db.execute(
                    text(
                        "SELECT COALESCE(SUM(bat_runs + extras),0)::int AS runs, "
                        "COUNT(*) FILTER (WHERE legal)::int AS legal_balls, "
                        "COUNT(*) FILTER (WHERE wicket)::int AS wickets "
                        "FROM krikbuzz.balls WHERE match_id=:m AND cycle_id=:c AND innings=:i AND bowler_id=:b"
                    ),
                    {**params, "b": bid},
                )
            ).mappings().first()
            bl = int(bst["legal_balls"] or 0)
            br = int(bst["runs"] or 0)
            bowler_info = {
                "id": bid,
                "name": PLAYER_NAMES.get(bid, bid),
                "overs": overs_display(bl),
                "legal_balls": bl,
                "runs": br,
                "wickets": int(bst["wickets"] or 0),
                "economy": round(6 * br / bl, 2) if bl else 0.0,
            }

        this_over_rows = (
            await db.execute(
                text(
                    BALL_SELECT
                    + "WHERE b.match_id=:m AND b.cycle_id=:c AND b.innings=:i AND b.over_no=:o ORDER BY b.seq ASC"
                ),
                {**params, "o": current_over_no},
            )
        ).mappings().all()

        last_cycle = (
            await db.execute(
                text(
                    "SELECT cycle_id, result FROM krikbuzz.cycles WHERE match_id=:m AND status='completed' "
                    "ORDER BY cycle_id DESC LIMIT 1"
                ),
                {"m": match_id},
            )
        ).mappings().first()

        required_rate = None
        runs_needed = None
        balls_remaining = None
        if innings_no == 2 and target is not None:
            runs_needed = max(int(target) - runs, 0)
            balls_remaining = max(BALLS_PER_INNINGS - legal_balls, 0)
            if runs_needed > 0 and balls_remaining > 0:
                required_rate = round(6 * runs_needed / balls_remaining, 2)

        return {
            "id": match["id"],
            "title": MATCH_TITLE,
            "team_a": TEAMS["blue"],
            "team_b": TEAMS["gold"],
            "status": match["status"],
            "score": score,
            "last_seq": int(match["last_seq"]),
            "cycle": cycle_id,
            "innings": innings_no,
            "predictionTarget": target_obj,
            "batting_team": inn["batting_team"],
            "bowling_team": inn["bowling_team"],
            "batting_team_name": TEAMS[inn["batting_team"]],
            "bowling_team_name": TEAMS[inn["bowling_team"]],
            "target": target,
            "runs_needed": runs_needed,
            "balls_remaining": balls_remaining,
            "required_rate": required_rate,
            "extras": {"wides": wides, "no_balls": no_balls, "total": wides + no_balls},
            "striker": batter_info(inn["striker_id"]),
            "non_striker": batter_info(inn["non_striker_id"]),
            "bowler": bowler_info,
            "current_over": current_over_no,
            "this_over": [serialize_ball_row(r) for r in this_over_rows],
            "free_hit": bool(inn["free_hit"]),
            "last_result": last_cycle["result"] if last_cycle else None,
            "last_result_cycle": int(last_cycle["cycle_id"]) if last_cycle else None,
        }

    async def list_matches(self, db: AsyncSession) -> list[dict[str, Any]]:
        rows = (await db.execute(text("SELECT id FROM krikbuzz.matches ORDER BY id"))).mappings().all()
        out = []
        for row in rows:
            snap = await self.get_snapshot(db, row["id"])
            out.append(
                {
                    "id": snap["id"],
                    "title": snap["title"],
                    "team_a": snap["team_a"],
                    "team_b": snap["team_b"],
                    "status": snap["status"],
                    "score": snap["score"],
                    "last_seq": snap["last_seq"],
                    "cycle": snap["cycle"],
                    "innings": snap["innings"],
                    "predictionTarget": snap["predictionTarget"],
                }
            )
        return out

    async def get_scorecard(self, db: AsyncSession, match_id: str) -> dict[str, Any]:
        match = (
            await db.execute(text("SELECT * FROM krikbuzz.matches WHERE id=:m"), {"m": match_id})
        ).mappings().first()
        if match is None:
            raise ApiError(404, "match_not_found", "Match not found")
        cycle_id = int(match["current_cycle"])
        innings_no = int(match["current_innings"])
        inn = (
            await db.execute(
                text("SELECT * FROM krikbuzz.innings WHERE match_id=:m AND cycle_id=:c AND innings=:i"),
                {"m": match_id, "c": cycle_id, "i": innings_no},
            )
        ).mappings().first()
        params = {"m": match_id, "c": cycle_id, "i": innings_no}
        rows = (
            await db.execute(
                text(
                    "SELECT seq, kind, legal, bat_runs, extras, wicket, wicket_type, batter_id, bowler_id, "
                    "dismissed_batter_id, over_no, ball_in_over FROM krikbuzz.balls "
                    "WHERE match_id=:m AND cycle_id=:c AND innings=:i ORDER BY seq ASC"
                ),
                params,
            )
        ).mappings().all()
        batting_team = inn["batting_team"]
        # Batting and bowling stats derived from persisted balls.
        bat_stats: dict[str, dict[str, int]] = {}
        bowl_stats: dict[str, dict[str, int]] = {}
        dismissed: dict[str, dict[str, Any]] = {}
        batted_orders: set[int] = {order_of(inn["striker_id"]), order_of(inn["non_striker_id"])}
        wides = no_balls = 0
        for r in rows:
            bid = r["batter_id"]
            batted_orders.add(order_of(bid))
            st = bat_stats.setdefault(bid, {"runs": 0, "balls": 0, "fours": 0, "sixes": 0})
            if r["kind"] == "wide":
                wides += 1
            else:
                st["balls"] += 1
                st["runs"] += int(r["bat_runs"])
            if r["bat_runs"] == 4:
                st["fours"] += 1
            if r["bat_runs"] == 6:
                st["sixes"] += 1
            if r["kind"] == "no_ball":
                no_balls += 1
            bw = bowl_stats.setdefault(r["bowler_id"], {"balls": 0, "runs": 0, "wickets": 0})
            bw["runs"] += int(r["bat_runs"]) + int(r["extras"])
            if r["legal"]:
                bw["balls"] += 1
            if r["wicket"]:
                bw["wickets"] += 1
                dismissed[bid] = {
                    "wicket_type": r["wicket_type"],
                    "bowler_id": r["bowler_id"],
                    "over": f"{r['over_no'] - 1}.{r['ball_in_over']}",
                }
        # Batters who batted, in batting order.
        batting: list[dict[str, Any]] = []
        for order in range(1, 12):
            pid = player_id(batting_team, order)
            if order not in batted_orders:
                continue
            st = bat_stats.get(pid, {"runs": 0, "balls": 0, "fours": 0, "sixes": 0})
            out = dismissed.get(pid)
            if out is None:
                how_out = "not out"
            else:
                bowler = PLAYER_NAMES.get(out["bowler_id"], out["bowler_id"])
                how_out = f"{out['wicket_type']} (b {bowler})"
            batting.append(
                {
                    "id": pid,
                    "name": PLAYER_NAMES[pid],
                    "runs": st["runs"],
                    "balls": st["balls"],
                    "fours": st["fours"],
                    "sixes": st["sixes"],
                    "strike_rate": round(100 * st["runs"] / st["balls"], 2) if st["balls"] else 0.0,
                    "how_out": how_out,
                    "out": out is not None,
                }
            )
        yet_to_bat = [
            {"id": player_id(batting_team, order), "name": PLAYER_NAMES[player_id(batting_team, order)]}
            for order in range(1, 12)
            if order not in batted_orders
        ]
        # Include a bowler who is bowling the current over but has not bowled a ball yet.
        overs_rows = (
            await db.execute(
                text(
                    "SELECT bowler_id FROM krikbuzz.overs WHERE match_id=:m AND cycle_id=:c AND innings=:i "
                    "AND bowler_id IS NOT NULL"
                ),
                params,
            )
        ).mappings().all()
        for r in overs_rows:
            if r["bowler_id"]:
                bowl_stats.setdefault(r["bowler_id"], {"balls": 0, "runs": 0, "wickets": 0})
        bowling = []
        for pid, st in sorted(bowl_stats.items(), key=lambda kv: (-kv[1]["wickets"], kv[1]["runs"], kv[0])):
            bowling.append(
                {
                    "id": pid,
                    "name": PLAYER_NAMES.get(pid, pid),
                    "overs": overs_display(st["balls"]),
                    "balls": st["balls"],
                    "runs": st["runs"],
                    "wickets": st["wickets"],
                    "economy": round(6 * st["runs"] / st["balls"], 2) if st["balls"] else 0.0,
                }
            )
        extras_total = wides + no_balls
        batter_total = sum(b["runs"] for b in batting)
        runs = int(inn["runs"])
        legal_balls = int(inn["legal_balls"])
        target = inn["target"]
        required_rate = None
        if innings_no == 2 and target is not None:
            need = int(target) - runs
            left = BALLS_PER_INNINGS - legal_balls
            if need > 0 and left > 0:
                required_rate = round(6 * need / left, 2)
        return {
            "match_id": match_id,
            "cycle": cycle_id,
            "innings": innings_no,
            "batting_team": batting_team,
            "batting_team_name": TEAMS[batting_team],
            "bowling_team": inn["bowling_team"],
            "batting": batting,
            "yet_to_bat": yet_to_bat,
            "bowling": bowling,
            "extras": {"wides": wides, "no_balls": no_balls, "total": extras_total},
            "total": {
                "runs": runs,
                "wickets": int(inn["wickets"]),
                "balls": legal_balls,
                "overs": overs_display(legal_balls),
                "run_rate": run_rate(runs, legal_balls),
                "target": target,
                "required_rate": required_rate,
                "batter_runs": batter_total,
                "extras_total": extras_total,
                "adds_up": batter_total + extras_total == runs,
            },
            "status": inn["status"],
        }

    async def leaderboard(self, db: AsyncSession, match_id: str) -> list[dict[str, Any]]:
        exists = (
            await db.execute(text("SELECT 1 FROM krikbuzz.matches WHERE id=:m"), {"m": match_id})
        ).first()
        if exists is None:
            raise ApiError(404, "match_not_found", "Match not found")
        rows = (
            await db.execute(
                text(
                    "SELECT u.id::text AS user_id, u.name, COALESCE(SUM(p.points),0)::int AS points "
                    "FROM krikbuzz.users u JOIN krikbuzz.predictions p "
                    "ON p.user_id=u.id AND p.match_id=:m "
                    "WHERE u.role='fan' AND p.status='scored' "
                    "GROUP BY u.id, u.name ORDER BY points DESC, u.id ASC"
                ),
                {"m": match_id},
            )
        ).mappings().all()
        return [
            {"rank": i + 1, "user_id": row["user_id"], "name": row["name"], "points": int(row["points"])}
            for i, row in enumerate(rows)
        ]

    async def get_summaries(self, db: AsyncSession, match_id: str) -> list[dict[str, Any]]:
        match = (
            await db.execute(text("SELECT current_cycle FROM krikbuzz.matches WHERE id=:m"), {"m": match_id})
        ).mappings().first()
        if match is None:
            raise ApiError(404, "match_not_found", "Match not found")
        rows = (
            await db.execute(
                text(
                    "SELECT cycle_id, innings, summary, created_at FROM krikbuzz.innings_summaries "
                    "WHERE match_id=:m ORDER BY cycle_id DESC, innings DESC LIMIT 4"
                ),
                {"m": match_id},
            )
        ).mappings().all()
        out = []
        for r in rows:
            s = dict(r["summary"] or {})
            out.append(
                {
                    "cycle": int(r["cycle_id"]),
                    "innings": int(r["innings"]),
                    "highlights": s.get("highlights", []),
                    "runs": s.get("runs"),
                    "wickets": s.get("wickets"),
                    "overs": s.get("overs"),
                    "batting_team_name": TEAMS.get(s.get("batting_team", ""), ""),
                }
            )
        return out
