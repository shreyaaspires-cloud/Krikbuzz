"""Wicket Web Push: opt-in subscriptions, dedupe per subscription+match+seq, expiry cleanup.

Secrets (VAPID private key) never leave the server and are never logged. Delivery errors
are logged as an allowlisted class + HTTP status only.
"""
from __future__ import annotations

import asyncio
import json
import logging

from sqlalchemy import text
from sqlalchemy.ext.asyncio import async_sessionmaker

from .config import get_settings

logger = logging.getLogger("krikbuzz.push")


def push_configured() -> bool:
    s = get_settings()
    return bool(s.vapid_public_key and s.vapid_private_key)


def wicket_payload(match_id: str, ball: dict) -> dict:
    wicket_type = ball.get("wicket_type")
    batter = str(ball.get("batter") or "Batter")
    title = f"Wicket! {batter}" + (f" ({wicket_type})" if wicket_type else "")
    score = ball.get("score") or {}
    body = (
        f"Over {ball.get('label', '')} · {ball.get('bowler', '')} · "
        f"{score.get('runs', 0)}/{score.get('wickets', 0)} · Cycle {ball.get('cycle', '')}"
    )
    return {
        "title": title,
        "body": body,
        "url": f"/match/{match_id}",
        "tag": f"kb-wicket-{match_id}-{ball.get('seq')}",
    }


async def send_wicket_pushes(match_id: str, ball: dict) -> dict:
    """Push one committed wicket to every opted-in subscription, at most once per seq."""
    settings = get_settings()
    if not (settings.vapid_public_key and settings.vapid_private_key):
        return {"sent": 0, "expired": 0, "failed": 0, "claimed": 0, "skipped": "not_configured"}

    from pywebpush import WebPushException, webpush  # imported lazily: optional dependency boundary

    from .db import get_engine

    seq = int(ball["seq"])
    payload = json.dumps(wicket_payload(match_id, ball))
    factory = async_sessionmaker(get_engine(), expire_on_commit=False)

    claimed: list[dict] = []
    async with factory() as db:
        async with db.begin():
            rows = (
                await db.execute(
                    text("SELECT id, endpoint, p256dh, auth FROM krikbuzz.push_subscriptions")
                )
            ).mappings().all()
            for r in rows:
                inserted = (
                    await db.execute(
                        text(
                            "INSERT INTO krikbuzz.push_deliveries (subscription_id, match_id, seq) "
                            "VALUES (:s, :m, :q) ON CONFLICT DO NOTHING RETURNING 1"
                        ),
                        {"s": r["id"], "m": match_id, "q": seq},
                    )
                ).first()
                if inserted is not None:
                    claimed.append(dict(r))

    sent = expired = failed = 0
    subject = settings.vapid_subject or "mailto:admin@krikbuzz.local"

    def _send(sub: dict) -> None:
        webpush(
            subscription_info={
                "endpoint": sub["endpoint"],
                "keys": {"p256dh": sub["p256dh"], "auth": sub["auth"]},
            },
            data=payload,
            vapid_private_key=settings.vapid_private_key,
            vapid_claims={"sub": subject},
            timeout=10,
        )

    for sub in claimed:
        try:
            await asyncio.to_thread(_send, sub)
            sent += 1
        except WebPushException as exc:
            status = getattr(getattr(exc, "response", None), "status_code", None)
            if status in (404, 410):
                expired += 1
                async with factory() as db:
                    async with db.begin():
                        await db.execute(
                            text("DELETE FROM krikbuzz.push_subscriptions WHERE id = :id"),
                            {"id": sub["id"]},
                        )
            else:
                failed += 1
                logger.warning("web push failed (class=%s status=%s)", type(exc).__name__, status)
        except Exception as exc:  # noqa: BLE001 - keep simulator alive, log allowlisted class only
            failed += 1
            logger.warning("web push failed (class=%s)", type(exc).__name__)

    return {"sent": sent, "expired": expired, "failed": failed, "claimed": len(claimed)}
