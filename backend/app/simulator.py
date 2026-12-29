"""Always-live multi-fixture simulator with a PostgreSQL advisory lock and staggered monotonic schedules."""
from __future__ import annotations

import asyncio
import logging
import time

from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine
from sqlalchemy.pool import NullPool

from .commentary import run_commentary_worker
from .config import get_settings
from .game import DEFAULT_MATCH_ID, Game
from .hub import MatchHub
from .push import send_wicket_pushes
from .scoring import FIXTURE_IDS

logger = logging.getLogger("krikbuzz.simulator")
ADVISORY_LOCK_KEY = 0x4B52494B  # "KRIK"


class Simulator:
    def __init__(self, game: Game, hub: MatchHub, ai=None, interval: float | None = None):
        self.game = game
        self.hub = hub
        self.ai = ai
        self.interval = interval
        self._stop = asyncio.Event()
        self._tasks: list[asyncio.Task] = []
        self._lock_conn = None
        self._lock_engine = None
        self.is_writer = False

    async def start(self) -> bool:
        settings = get_settings()
        if not settings.simulator_enabled:
            logger.info("simulator disabled by config")
            return False
        acquired = await self._try_acquire_and_launch()
        if not acquired:
            logger.warning(
                "another instance holds the simulator advisory lock; serving reads and retrying every 10s"
            )
            self._tasks.append(asyncio.create_task(self._lock_retry_loop(), name="sim-lock-retry"))
        return acquired

    async def _try_acquire_and_launch(self) -> bool:
        settings = get_settings()
        lock_engine = create_async_engine(settings.normalized_database_url(), poolclass=NullPool)
        conn = await lock_engine.connect()
        await conn.execution_options(isolation_level="AUTOCOMMIT")
        locked = (
            await conn.execute(text("SELECT pg_try_advisory_lock(:k)"), {"k": ADVISORY_LOCK_KEY})
        ).scalar()
        if not locked:
            await conn.close()
            await lock_engine.dispose()
            return False
        self._lock_conn = conn
        self._lock_engine = lock_engine
        self.is_writer = True

        interval = self.interval or settings.ball_interval
        active_matches: list[str] = []
        for mid in FIXTURE_IDS:
            if await self.game.ensure_match(mid):
                active_matches.append(mid)
        if not active_matches:
            active_matches = [DEFAULT_MATCH_ID]

        # Independent staggered schedule per fixture so a slow match never blocks others.
        stagger = interval / max(1, len(active_matches))
        for idx, mid in enumerate(active_matches):
            self._tasks.append(
                asyncio.create_task(self._loop(mid, idx * stagger), name=f"sim-{mid}")
            )
        if self.ai is not None:
            self._tasks.append(
                asyncio.create_task(run_commentary_worker(self.ai, self._stop), name="commentary-worker")
            )
        logger.info(
            "simulator started for %d fixture(s) (%s, interval=%ss)",
            len(active_matches),
            ", ".join(active_matches),
            interval,
        )
        return True

    async def _lock_retry_loop(self) -> None:
        while not self._stop.is_set() and not self.is_writer:
            try:
                await asyncio.wait_for(self._stop.wait(), timeout=10.0)
                return
            except asyncio.TimeoutError:
                pass
            try:
                if await self._try_acquire_and_launch():
                    logger.info("acquired simulator advisory lock on retry")
                    return
            except asyncio.CancelledError:
                raise
            except Exception:
                logger.exception("simulator advisory lock retry failed")

    async def stop(self) -> None:
        self._stop.set()
        for task in self._tasks:
            task.cancel()
        if self._tasks:
            await asyncio.gather(*self._tasks, return_exceptions=True)
        self._tasks.clear()
        if self._lock_conn is not None:
            try:
                await self._lock_conn.execute(
                    text("SELECT pg_advisory_unlock(:k)"), {"k": ADVISORY_LOCK_KEY}
                )
            except Exception:
                pass
            await self._lock_conn.close()
            self._lock_conn = None
        if self._lock_engine is not None:
            await self._lock_engine.dispose()
            self._lock_engine = None
        self.is_writer = False

    async def _loop(self, match_id: str, initial_delay: float = 0.0) -> None:
        settings = get_settings()
        interval = self.interval or settings.ball_interval
        next_deadline = time.monotonic() + initial_delay
        while not self._stop.is_set():
            wait = next_deadline - time.monotonic()
            if wait > 0:
                try:
                    await asyncio.wait_for(self._stop.wait(), timeout=wait)
                    break
                except asyncio.TimeoutError:
                    pass
            next_deadline += interval
            if time.monotonic() - next_deadline > interval:
                next_deadline = time.monotonic() + interval
            try:
                result = await self.game.step(match_id)
                event = result.get("event") if isinstance(result, dict) else None
                if event and event.get("wicket") and match_id == DEFAULT_MATCH_ID:
                    self._tasks = [t for t in self._tasks if not t.done()]
                    self._tasks.append(
                        asyncio.create_task(send_wicket_pushes(match_id, event), name=f"wicket-push-{match_id}")
                    )
            except asyncio.CancelledError:
                raise
            except Exception:
                logger.exception("simulator step failed for %s", match_id)
                await asyncio.sleep(0.5)
