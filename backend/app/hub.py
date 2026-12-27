"""Per-match realtime hub: shared lock, ring buffer, bounded client queues."""
from __future__ import annotations

import asyncio
from collections import deque
from dataclasses import dataclass, field
from typing import Any

RING_SIZE = 500
QUEUE_SIZE = 500


@dataclass(eq=False)
class ClientConn:
    queue: asyncio.Queue = field(default_factory=lambda: asyncio.Queue(maxsize=QUEUE_SIZE))
    overflow: bool = False
    closed: bool = False


class MatchHub:
    def __init__(self, ring_size: int = RING_SIZE, queue_size: int = QUEUE_SIZE):
        self.ring_size = ring_size
        self.queue_size = queue_size
        self._locks: dict[str, asyncio.Lock] = {}
        self._ring: dict[str, deque[dict[str, Any]]] = {}
        self._last_seq: dict[str, int] = {}
        self._clients: dict[str, set[ClientConn]] = {}

    def lock(self, match_id: str) -> asyncio.Lock:
        lock = self._locks.get(match_id)
        if lock is None:
            lock = asyncio.Lock()
            self._locks[match_id] = lock
        return lock

    def has_match(self, match_id: str) -> bool:
        return match_id in self._last_seq

    def last_seq(self, match_id: str) -> int:
        return self._last_seq.get(match_id, 0)

    def init_match(self, match_id: str, last_seq: int, recent_balls: list[dict[str, Any]]) -> None:
        """Initialize hub state (call under the match lock)."""
        ring: deque[dict[str, Any]] = deque(maxlen=self.ring_size)
        for ball in recent_balls:
            ring.append(ball)
        self._ring[match_id] = ring
        self._last_seq[match_id] = last_seq
        self._clients.setdefault(match_id, set())

    def set_last_seq(self, match_id: str, seq: int) -> None:
        self._last_seq[match_id] = seq

    def ring_snapshot(self, match_id: str) -> list[dict[str, Any]]:
        return list(self._ring.get(match_id, ()))

    def _enqueue(self, match_id: str, message: dict[str, Any]) -> None:
        for client in list(self._clients.get(match_id, ())):
            if client.closed:
                continue
            try:
                client.queue.put_nowait(message)
            except asyncio.QueueFull:
                client.overflow = True
                # Wake the writer so it can close with 1013.
                try:
                    client.queue.get_nowait()
                except asyncio.QueueEmpty:
                    pass
                try:
                    client.queue.put_nowait(None)  # type: ignore[arg-type]
                except asyncio.QueueFull:
                    pass

    def publish_locked(self, match_id: str, messages: list[dict[str, Any]]) -> None:
        """Enqueue messages while the caller holds the match lock.

        Ball messages update the ring buffer and last seq. Non-ball messages
        never advance the ball cursor.
        """
        for message in messages:
            if message.get("type") == "ball":
                seq = int(message["seq"])
                if seq <= self._last_seq.get(match_id, 0):
                    continue  # already published
                ring = self._ring.setdefault(match_id, deque(maxlen=self.ring_size))
                ring.append(message)
                self._last_seq[match_id] = seq
            self._enqueue(match_id, message)

    async def publish_event(self, match_id: str, message: dict[str, Any]) -> None:
        """Publish a non-ball message (chat, commentary, presence...)."""
        async with self.lock(match_id):
            self._enqueue(match_id, message)

    async def register(self, match_id: str, client: ClientConn) -> int:
        async with self.lock(match_id):
            if client.queue.maxsize != self.queue_size:
                client.queue = asyncio.Queue(maxsize=self.queue_size)
            self._clients.setdefault(match_id, set()).add(client)
            return self._last_seq.get(match_id, 0)

    async def unregister(self, match_id: str, client: ClientConn) -> int:
        async with self.lock(match_id):
            client.closed = True
            self._clients.setdefault(match_id, set()).discard(client)
            count = len(self._clients.get(match_id, ()))
            self._enqueue(match_id, {"type": "presence", "count": count})
            return count

    async def broadcast_presence(self, match_id: str) -> int:
        async with self.lock(match_id):
            count = len(self._clients.get(match_id, ()))
            self._enqueue(match_id, {"type": "presence", "count": count})
            return count

    def client_count(self, match_id: str) -> int:
        return len(self._clients.get(match_id, ()))

    def reset(self) -> None:
        self._locks.clear()
        self._ring.clear()
        self._last_seq.clear()
        self._clients.clear()
