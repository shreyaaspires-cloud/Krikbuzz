"""Native WebSocket endpoint: /ws?matchId=&since="""
from __future__ import annotations

import asyncio
import logging
from typing import Any

from fastapi import APIRouter, Query, WebSocket, WebSocketDisconnect

from . import runtime
from .db import get_session_factory
from .hub import ClientConn

logger = logging.getLogger("krikbuzz.ws")
ws_router = APIRouter()

SEND_TIMEOUT = 5.0
HEARTBEAT_SECONDS = 15.0
REPLAY_CHUNK = 500
_VERIFIED_MATCHES: set[str] = set()


async def _send(ws: WebSocket, message: dict[str, Any]) -> None:
    await asyncio.wait_for(ws.send_json(message), timeout=SEND_TIMEOUT)


async def _replay(ws: WebSocket, match_id: str, since: int, head: int) -> None:
    """Send balls with since < seq <= head in ascending order."""
    ring = runtime.hub.ring_snapshot(match_id)
    if ring and ring[0]["seq"] <= since + 1 and ring[-1]["seq"] >= head:
        for ball in ring:
            if since < int(ball["seq"]) <= head:
                await _send(ws, ball)
        return
    cursor = since
    session_factory = get_session_factory()
    async with session_factory() as db:
        while cursor < head:
            rows = await runtime.game.fetch_balls_range(db, match_id, cursor, head, limit=REPLAY_CHUNK)
            if not rows:
                break
            for ball in rows:
                await _send(ws, ball)
                cursor = int(ball["seq"])
            if len(rows) < REPLAY_CHUNK:
                break


@ws_router.websocket("/ws")
async def websocket_endpoint(
    websocket: WebSocket,
    matchId: str = Query(""),
    since: str | None = Query(None),
) -> None:
    await websocket.accept()
    if not matchId:
        await websocket.close(code=4400)
        return
    parsed_since: int | None
    if since is None or since == "":
        parsed_since = None
    else:
        try:
            parsed_since = int(since)
        except (TypeError, ValueError):
            await websocket.close(code=4400)
            return
        if parsed_since < 0:
            await websocket.close(code=4400)
            return

    if matchId in _VERIFIED_MATCHES:
        exists = True
    else:
        exists = await runtime.game.ensure_match(matchId)
        if exists:
            _VERIFIED_MATCHES.add(matchId)
    if not exists:
        await websocket.close(code=4404)
        return

    client = ClientConn()
    head = await runtime.hub.register(matchId, client)
    last_seq = runtime.hub.last_seq(matchId)
    if last_seq > head:
        head = last_seq
    if parsed_since is None:
        effective_since = head  # live only
    elif parsed_since > head:
        effective_since = head  # future cursor: documented reset to current head
    else:
        effective_since = parsed_since
    await runtime.hub.broadcast_presence(matchId)

    closed = False

    async def writer() -> None:
        nonlocal closed
        last_sent = head if effective_since > head else effective_since
        try:
            if effective_since < head:
                await _replay(websocket, matchId, effective_since, head)
                last_sent = head
            await _send(websocket, {"type": "replay_complete", "lastSeq": head})
            while True:
                try:
                    item = await asyncio.wait_for(client.queue.get(), timeout=HEARTBEAT_SECONDS)
                except asyncio.TimeoutError:
                    await _send(websocket, {"type": "ping"})
                    continue
                if item is None or client.overflow:
                    await websocket.close(code=1013)
                    return
                message: dict[str, Any] = item
                if message.get("type") == "ball":
                    seq = int(message["seq"])
                    if seq <= last_sent:
                        continue
                    if seq > last_sent + 1:
                        # Recovery: backfill missed committed balls from the DB first.
                        cursor = last_sent
                        session_factory = get_session_factory()
                        async with session_factory() as db:
                            while cursor < seq - 1:
                                rows = await runtime.game.fetch_balls_range(
                                    db, matchId, cursor, seq - 1, limit=REPLAY_CHUNK
                                )
                                if not rows:
                                    break
                                for ball in rows:
                                    await _send(websocket, ball)
                                    cursor = int(ball["seq"])
                                if len(rows) < REPLAY_CHUNK:
                                    break
                        last_sent = max(cursor, seq - 1)
                        if seq <= last_sent:
                            continue
                    await _send(websocket, message)
                    last_sent = seq
                else:
                    await _send(websocket, message)
        except (WebSocketDisconnect, asyncio.TimeoutError, RuntimeError, ConnectionError):
            pass
        except Exception:
            logger.debug("ws writer ended with error", exc_info=True)
        finally:
            closed = True

    async def reader() -> None:
        nonlocal closed
        try:
            while True:
                await websocket.receive_text()  # clients are read-only; ignore content
        except WebSocketDisconnect:
            pass
        except Exception:
            pass
        finally:
            closed = True

    writer_task = asyncio.create_task(writer())
    reader_task = asyncio.create_task(reader())
    try:
        done, pending = await asyncio.wait({writer_task, reader_task}, return_when=asyncio.FIRST_COMPLETED)
        for task in pending:
            task.cancel()
        await asyncio.gather(*pending, return_exceptions=True)
    finally:
        await runtime.hub.unregister(matchId, client)
        if not closed:
            try:
                await websocket.close()
            except Exception:
                pass
