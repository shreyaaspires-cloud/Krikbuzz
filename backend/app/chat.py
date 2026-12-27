"""Durable rate limiting for chat and ask attempts."""
from __future__ import annotations

import math

from sqlalchemy import text

from .db import get_session_factory
from .errors import ApiError


async def consume_attempt(table: str, user_id: str, limit: int, window_seconds: int) -> None:
    """Serialize on the user row, count rolling attempts, insert one or raise 429.

    Allowed tables: chat_attempts, ask_attempts.
    """
    if table not in ("chat_attempts", "ask_attempts"):
        raise ValueError("invalid table")
    session_factory = get_session_factory()
    async with session_factory() as db:
        async with db.begin():
            await db.execute(
                text("SELECT id FROM krikbuzz.users WHERE id=CAST(:id AS uuid) FOR UPDATE"),
                {"id": user_id},
            )
            row = (
                await db.execute(
                    text(
                        f"SELECT COUNT(*)::int AS cnt, "
                        f"COALESCE(EXTRACT(EPOCH FROM (clock_timestamp() - MIN(created_at))), 0) AS age "
                        f"FROM krikbuzz.{table} "
                        f"WHERE user_id=CAST(:id AS uuid) AND created_at > clock_timestamp() - make_interval(secs => :w)"
                    ),
                    {"id": user_id, "w": window_seconds},
                )
            ).mappings().first()
            if int(row["cnt"]) >= limit:
                retry = max(1, int(math.ceil(window_seconds - float(row["age"]))))
                raise ApiError(
                    429,
                    "rate_limited",
                    "Too many attempts. Please slow down.",
                    headers={"Retry-After": str(retry)},
                )
            await db.execute(
                text(f"INSERT INTO krikbuzz.{table}(user_id) VALUES (CAST(:id AS uuid))"),
                {"id": user_id},
            )


async def cleanup_old_attempts(db) -> None:
    """Optional retention: prune only old limiter attempts, never balls."""
    await db.execute(
        text("DELETE FROM krikbuzz.chat_attempts WHERE created_at < now() - interval '1 day'")
    )
    await db.execute(
        text("DELETE FROM krikbuzz.ask_attempts WHERE created_at < now() - interval '1 day'")
    )
