from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from fastapi import APIRouter, Depends, Query, Request, Response
from pydantic import BaseModel
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from . import runtime
from .ai import ModerationUnavailable
from .ask import answer_question_detailed
from .auth import (
    auth_limiter,
    create_token,
    get_current_user,
    hash_password,
    normalize_email,
    public_user,
    require_admin,
    require_fan,
    validate_email,
    validate_name,
    validate_password,
    verify_password,
)
from .chat import consume_attempt
from .demo_standings import get_demo_profile, get_demo_standings
from .config import get_settings
from .db import get_db, get_session_factory
from .errors import ApiError
from .game import iso
from .scoring import BUCKETS, PLAYER_BY_NAME, PLAYER_NAMES

router = APIRouter()


class SignupBody(BaseModel):
    email: str
    password: str
    name: str


class LoginBody(BaseModel):
    email: str
    password: str


class PredictionBody(BaseModel):
    innings: int
    over: int
    bucket: str


class ChatBody(BaseModel):
    text: str


class AskBody(BaseModel):
    question: str
    last_player: str | None = None


class PushSubscriptionBody(BaseModel):
    endpoint: str
    keys: dict[str, str] = {}


class PushUnsubscribeBody(BaseModel):
    endpoint: str


def _client_ip(request: Request) -> str:
    if request.client and request.client.host:
        return request.client.host
    return "unknown"


# ------------------------------------------------------------------- health
@router.get("/api/health")
async def health(db: AsyncSession = Depends(get_db)) -> dict[str, str]:
    try:
        await db.execute(text("SELECT 1"))
    except Exception:
        raise ApiError(503, "db_unavailable", "Database is not reachable")
    return {"status": "ok"}


# --------------------------------------------------------------------- auth
@router.post("/api/auth/signup", status_code=201)
async def signup(body: SignupBody, request: Request, db: AsyncSession = Depends(get_db)) -> dict[str, Any]:
    retry = await auth_limiter.check(f"signup:{_client_ip(request)}", 10, 60)
    if retry:
        raise ApiError(429, "rate_limited", "Too many signup attempts. Try again shortly.", headers={"Retry-After": str(retry)})
    email = validate_email(body.email)
    password = validate_password(body.password)
    name = validate_name(body.name)
    password_hash = hash_password(password)
    try:
        async with db.begin():
            row = (
                await db.execute(
                    text(
                        "INSERT INTO krikbuzz.users(email, name, password_hash, role) "
                        "VALUES (:e, :n, :h, 'fan') "
                        "ON CONFLICT (email) DO NOTHING "
                        "RETURNING id::text AS id, email, name, role"
                    ),
                    {"e": email, "n": name, "h": password_hash},
                )
            ).mappings().first()
            if row is None:
                raise ApiError(409, "email_taken", "An account with this email already exists")
    except IntegrityError:
        raise ApiError(409, "email_taken", "An account with this email already exists")
    user = dict(row)
    return {"token": create_token(user), "user": public_user(user)}


@router.post("/api/auth/login")
async def login(body: LoginBody, request: Request, db: AsyncSession = Depends(get_db)) -> dict[str, Any]:
    retry = await auth_limiter.check(f"login:{_client_ip(request)}", 30, 60)
    if retry:
        raise ApiError(429, "rate_limited", "Too many login attempts. Try again shortly.", headers={"Retry-After": str(retry)})
    email = normalize_email(body.email or "")
    row = (
        await db.execute(
            text("SELECT id::text AS id, email, name, role, password_hash FROM krikbuzz.users WHERE email=:e"),
            {"e": email},
        )
    ).mappings().first()
    if row is None or not verify_password(row["password_hash"], body.password or ""):
        raise ApiError(401, "invalid_credentials", "Invalid email or password")
    user = {"id": row["id"], "email": row["email"], "name": row["name"], "role": row["role"]}
    return {"token": create_token(user), "user": public_user(user)}


@router.get("/api/me")
async def me(user: dict[str, Any] = Depends(get_current_user), db: AsyncSession = Depends(get_db)) -> dict[str, Any]:
    params = {"u": user["id"]}
    stats = (
        await db.execute(
            text(
                "SELECT COUNT(*)::int AS total, "
                "COUNT(*) FILTER (WHERE status='scored')::int AS scored, "
                "COUNT(*) FILTER (WHERE status='void')::int AS voided, "
                "COUNT(*) FILTER (WHERE status='pending')::int AS pending, "
                "COALESCE(SUM(points) FILTER (WHERE status='scored'), 0)::int AS points, "
                "COUNT(*) FILTER (WHERE points=10)::int AS exact, "
                "COUNT(*) FILTER (WHERE points > 0)::int AS correct "
                "FROM krikbuzz.predictions WHERE user_id=CAST(:u AS uuid)"
            ),
            params,
        )
    ).mappings().first()
    scored = int(stats["scored"] or 0)
    accuracy = round(100.0 * int(stats["correct"] or 0) / scored, 1) if scored else 0.0
    hist_rows = (
        await db.execute(
            text(
                "SELECT p.id::text AS id, p.match_id, p.cycle_id, p.innings, p.over_no, p.bucket, p.status, "
                "p.points, p.created_at, p.settled_at, o.runs AS over_runs, o.state AS over_state "
                "FROM krikbuzz.predictions p "
                "LEFT JOIN krikbuzz.overs o ON o.match_id=p.match_id AND o.cycle_id=p.cycle_id "
                " AND o.innings=p.innings AND o.over_no=p.over_no "
                "WHERE p.user_id=CAST(:u AS uuid) ORDER BY p.created_at DESC, p.id DESC LIMIT 20"
            ),
            params,
        )
    ).mappings().all()
    return {
        "user": public_user(user),
        "stats": {
            "points": int(stats["points"] or 0),
            "predictions_total": int(stats["total"] or 0),
            "predictions_scored": scored,
            "predictions_void": int(stats["voided"] or 0),
            "predictions_pending": int(stats["pending"] or 0),
            "exact": int(stats["exact"] or 0),
            "correct": int(stats["correct"] or 0),
            "accuracy": accuracy,
        },
        "history": [_serialize_prediction(r) for r in hist_rows],
    }


# ------------------------------------------------------------------ matches
@router.get("/api/matches")
async def list_matches(db: AsyncSession = Depends(get_db)) -> dict[str, Any]:
    return {"matches": await runtime.game.list_matches(db)}


@router.get("/api/matches/{match_id}")
async def get_match(match_id: str, db: AsyncSession = Depends(get_db)) -> dict[str, Any]:
    return await runtime.game.get_snapshot(db, match_id)


@router.get("/api/matches/{match_id}/balls")
async def get_balls(
    match_id: str, since: int = Query(0, ge=0), db: AsyncSession = Depends(get_db)
) -> dict[str, Any]:
    return {"balls": await runtime.game.get_balls_since(db, match_id, since)}


@router.get("/api/matches/{match_id}/recent")
async def get_recent(
    match_id: str, limit: int = Query(50, ge=1, le=200), db: AsyncSession = Depends(get_db)
) -> dict[str, Any]:
    return await runtime.game.get_recent(db, match_id, limit)


@router.get("/api/matches/{match_id}/scorecard")
async def get_scorecard(match_id: str, db: AsyncSession = Depends(get_db)) -> dict[str, Any]:
    return await runtime.game.get_scorecard(db, match_id)


@router.get("/api/matches/{match_id}/summary")
async def get_summary(match_id: str, db: AsyncSession = Depends(get_db)) -> dict[str, Any]:
    return {"summaries": await runtime.game.get_summaries(db, match_id)}


@router.get("/api/matches/{match_id}/highlights")
async def get_highlights(
    match_id: str,
    limit: int = Query(8, ge=1, le=20),
    before: int | None = Query(None, ge=1),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    return await runtime.game.list_highlights(db, match_id, limit, before)


@router.get("/api/matches/{match_id}/highlights/{cycle}")
async def get_highlight_recap(match_id: str, cycle: int, db: AsyncSession = Depends(get_db)) -> dict[str, Any]:
    return await runtime.game.get_highlight_recap(db, match_id, cycle)


@router.get("/api/matches/{match_id}/leaderboard")
async def get_leaderboard(match_id: str, db: AsyncSession = Depends(get_db)) -> dict[str, Any]:
    entries = await runtime.game.leaderboard(db, match_id)
    return {"leaderboard": entries, "entries": entries}


@router.get("/api/matches/{match_id}/leaderboard/demo")
async def get_demo_leaderboard(match_id: str, db: AsyncSession = Depends(get_db)) -> dict[str, Any]:
    """Explicit, visibly labelled fictional Demo standings preview (isolated from real rankings)."""
    exists = (await db.execute(text("SELECT 1 FROM krikbuzz.matches WHERE id=:m"), {"m": match_id})).first()
    if exists is None:
        raise ApiError(404, "match_not_found", "Match not found")
    entries = get_demo_standings(match_id)
    return {"demo": True, "label": "Demo standings", "leaderboard": entries, "entries": entries}


@router.get("/api/matches/{match_id}/leaderboard/profile/{user_id}")
async def get_public_leaderboard_profile(
    match_id: str, user_id: str, db: AsyncSession = Depends(get_db)
) -> dict[str, Any]:
    """Compact public-only profile for a real or demo leaderboard entry (no email/secrets)."""
    exists = (await db.execute(text("SELECT 1 FROM krikbuzz.matches WHERE id=:m"), {"m": match_id})).first()
    if exists is None:
        raise ApiError(404, "match_not_found", "Match not found")
    demo_entry = get_demo_profile(user_id, match_id)
    if demo_entry is not None:
        return demo_entry
    row = (
        await db.execute(
            text(
                "SELECT u.id::text AS user_id, u.name, "
                "COUNT(p.id)::int AS predictions_total, "
                "COUNT(p.id) FILTER (WHERE p.status='scored')::int AS predictions_scored, "
                "COUNT(p.id) FILTER (WHERE p.status='void')::int AS predictions_void, "
                "COALESCE(SUM(p.points) FILTER (WHERE p.status='scored'), 0)::int AS points, "
                "COUNT(p.id) FILTER (WHERE p.points=10)::int AS exact, "
                "COUNT(p.id) FILTER (WHERE p.points > 0)::int AS correct "
                "FROM krikbuzz.users u LEFT JOIN krikbuzz.predictions p "
                "ON p.user_id=u.id AND p.match_id=:m "
                "WHERE u.id::text=:u AND u.role='fan' "
                "GROUP BY u.id, u.name"
            ),
            {"m": match_id, "u": user_id},
        )
    ).mappings().first()
    if row is None:
        raise ApiError(404, "user_not_found", "Profile not found")
    scored = int(row["predictions_scored"] or 0)
    accuracy = round(100.0 * int(row["correct"] or 0) / scored, 1) if scored else 0.0
    parts = [p for p in str(row["name"]).strip().split() if p]
    init = (parts[0][0] + parts[-1][0]).upper() if len(parts) >= 2 else (parts[0][:2].upper() if parts else "?")
    return {
        "user_id": row["user_id"],
        "name": row["name"],
        "initials": init,
        "points": int(row["points"] or 0),
        "predictions_total": int(row["predictions_total"] or 0),
        "predictions_scored": scored,
        "predictions_void": int(row["predictions_void"] or 0),
        "exact": int(row["exact"] or 0),
        "correct": int(row["correct"] or 0),
        "accuracy": accuracy,
        "is_demo": False,
        "match_id": match_id,
    }


# -------------------------------------------------------------- predictions
def _serialize_prediction(row: Any) -> dict[str, Any]:
    keys = row.keys()
    over_runs = row["over_runs"] if "over_runs" in keys else None
    over_state = row["over_state"] if "over_state" in keys else None
    return {
        "id": row["id"],
        "match_id": row["match_id"],
        "user_id": row["user_id"] if "user_id" in keys else None,
        "cycle": int(row["cycle_id"]),
        "innings": int(row["innings"]),
        "over": int(row["over_no"]),
        "bucket": row["bucket"],
        "status": row["status"],
        "points": row["points"],
        "over_runs": over_runs,
        "over_state": over_state,
        "created_at": iso(row["created_at"]),
        "settled_at": iso(row["settled_at"]) if row["settled_at"] else None,
    }


@router.post("/api/matches/{match_id}/predictions", status_code=201)
async def create_prediction(
    match_id: str,
    body: PredictionBody,
    user: dict[str, Any] = Depends(require_fan),
) -> dict[str, Any]:
    if body.bucket not in BUCKETS:
        raise ApiError(422, "invalid_bucket", "Bucket must be one of 0-5, 6-10 or 11+")
    if not (1 <= body.innings <= 2) or not (1 <= body.over <= 20):
        raise ApiError(422, "invalid_target", "innings must be 1-2 and over must be 1-20")
    session_factory = get_session_factory()
    async with runtime.game.hub.lock(match_id):
        async with session_factory() as db:
            async with db.begin():
                match = (
                    await db.execute(
                        text("SELECT current_cycle, current_innings FROM krikbuzz.matches WHERE id=:m FOR UPDATE"),
                        {"m": match_id},
                    )
                ).mappings().first()
                if match is None:
                    raise ApiError(404, "match_not_found", "Match not found")
                cycle_id = int(match["current_cycle"])
                current_innings = int(match["current_innings"])
                target = await runtime.game._prediction_target(db, match_id, cycle_id, current_innings)
                if (
                    body.innings != current_innings
                    or target is None
                    or target["over"] != body.over
                ):
                    raise ApiError(409, "prediction_locked", "Predictions for that over are locked or stale")
                over_row = (
                    await db.execute(
                        text(
                            "SELECT state FROM krikbuzz.overs WHERE match_id=:m AND cycle_id=:c AND innings=:i "
                            "AND over_no=:o FOR UPDATE"
                        ),
                        {"m": match_id, "c": cycle_id, "i": current_innings, "o": body.over},
                    )
                ).mappings().first()
                if over_row is None or over_row["state"] != "open":
                    raise ApiError(409, "prediction_locked", "Predictions for that over are locked or stale")
                row = (
                    await db.execute(
                        text(
                            "INSERT INTO krikbuzz.predictions "
                            "(user_id, match_id, cycle_id, innings, over_no, bucket) "
                            "VALUES (CAST(:u AS uuid), :m, :c, :i, :o, :b) "
                            "ON CONFLICT (user_id, match_id, cycle_id, innings, over_no) DO NOTHING "
                            "RETURNING id::text AS id, user_id::text AS user_id, match_id, cycle_id, innings, "
                            " over_no, bucket, status, points, created_at, settled_at"
                        ),
                        {
                            "u": user["id"],
                            "m": match_id,
                            "c": cycle_id,
                            "i": current_innings,
                            "o": body.over,
                            "b": body.bucket,
                        },
                    )
                ).mappings().first()
                if row is None:
                    raise ApiError(409, "duplicate_prediction", "You already predicted this over")
    return _serialize_prediction(row)


@router.get("/api/matches/{match_id}/predictions/me")
async def my_predictions(
    match_id: str,
    user: dict[str, Any] = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    exists = (await db.execute(text("SELECT 1 FROM krikbuzz.matches WHERE id=:m"), {"m": match_id})).first()
    if exists is None:
        raise ApiError(404, "match_not_found", "Match not found")
    rows = (
        await db.execute(
            text(
                "SELECT p.id::text AS id, p.user_id::text AS user_id, p.match_id, p.cycle_id, p.innings, p.over_no, "
                "p.bucket, p.status, p.points, p.created_at, p.settled_at, o.runs AS over_runs, o.state AS over_state "
                "FROM krikbuzz.predictions p "
                "LEFT JOIN krikbuzz.overs o ON o.match_id=p.match_id AND o.cycle_id=p.cycle_id "
                " AND o.innings=p.innings AND o.over_no=p.over_no "
                "WHERE p.user_id=CAST(:u AS uuid) AND p.match_id=:m "
                "ORDER BY p.created_at DESC, p.id DESC LIMIT 50"
            ),
            {"u": user["id"], "m": match_id},
        )
    ).mappings().all()
    return {"predictions": [_serialize_prediction(r) for r in rows]}


# --------------------------------------------------------------------- chat
@router.post("/api/matches/{match_id}/chat", status_code=201)
async def post_chat(
    match_id: str,
    body: ChatBody,
    user: dict[str, Any] = Depends(require_fan),
) -> dict[str, Any]:
    session_factory = get_session_factory()
    async with session_factory() as db:
        exists = (await db.execute(text("SELECT 1 FROM krikbuzz.matches WHERE id=:m"), {"m": match_id})).first()
        if exists is None:
            raise ApiError(404, "match_not_found", "Match not found")
    raw = body.text if isinstance(body.text, str) else ""
    text_value = raw.strip()
    if len(raw) > 200 or not (1 <= len(text_value) <= 200) or any(
        ord(c) < 32 and c not in "\t\n" for c in text_value
    ):
        raise ApiError(422, "invalid_message", "Message must be 1 to 200 characters of plain text")

    # Rate limit BEFORE moderation (5 attempts per rolling 10 seconds per user).
    await consume_attempt("chat_attempts", user["id"], 5, 10)

    try:
        verdict = await runtime.ai.moderate(text_value)
    except ModerationUnavailable:
        msg = (
            "Chat moderation is currently offline because no moderation provider is configured. Please try again later."
            if not runtime.ai.configured
            else "Chat moderation is temporarily unavailable. Please try again in a moment."
        )
        raise ApiError(503, "moderation_unavailable", msg)
    if verdict == "banned":
        raise ApiError(422, "abusive_message", "That message can't be sent. Keep chat friendly.")

    async with session_factory() as db:
        async with db.begin():
            row = (
                await db.execute(
                    text(
                        "INSERT INTO krikbuzz.chat_messages(match_id, user_id, text) "
                        "VALUES (:m, CAST(:u AS uuid), :t) RETURNING id::text AS id, created_at"
                    ),
                    {"m": match_id, "u": user["id"], "t": text_value},
                )
            ).mappings().first()
    at = iso(row["created_at"])
    message = {
        "type": "chat",
        "id": row["id"],
        "user_id": user["id"],
        "name": user["name"],
        "text": text_value,
        "at": at,
    }
    await runtime.hub.publish_event(match_id, message)
    return {
        "id": row["id"],
        "match_id": match_id,
        "user_id": user["id"],
        "name": user["name"],
        "text": text_value,
        "at": at,
        "created_at": at,
    }


@router.get("/api/matches/{match_id}/chat")
async def get_chat(
    match_id: str,
    limit: int = Query(50, ge=1, le=100),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    exists = (await db.execute(text("SELECT 1 FROM krikbuzz.matches WHERE id=:m"), {"m": match_id})).first()
    if exists is None:
        raise ApiError(404, "match_not_found", "Match not found")
    rows = (
        await db.execute(
            text(
                "SELECT * FROM ("
                " SELECT c.id::text AS id, c.user_id::text AS user_id, u.name, c.text, c.created_at "
                " FROM krikbuzz.chat_messages c JOIN krikbuzz.users u ON u.id=c.user_id "
                " WHERE c.match_id=:m ORDER BY c.created_at DESC, c.id DESC LIMIT :limit"
                ") s ORDER BY s.created_at ASC"
            ),
            {"m": match_id, "limit": limit},
        )
    ).mappings().all()
    return {
        "messages": [
            {
                "id": r["id"],
                "user_id": r["user_id"],
                "name": r["name"],
                "text": r["text"],
                "at": iso(r["created_at"]),
                "created_at": iso(r["created_at"]),
            }
            for r in rows
        ]
    }


# ---------------------------------------------------------------------- ask
@router.post("/api/matches/{match_id}/ask")
async def ask(
    match_id: str,
    body: AskBody,
    response: Response,
    user: dict[str, Any] = Depends(require_fan),
    db: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    question = body.question.strip() if isinstance(body.question, str) else ""
    if len(body.question) > 300 or not (1 <= len(question) <= 300):
        raise ApiError(422, "invalid_question", "Question must be 1 to 300 characters")
    exists = (await db.execute(text("SELECT 1 FROM krikbuzz.matches WHERE id=:m"), {"m": match_id})).first()
    if exists is None:
        raise ApiError(404, "match_not_found", "Match not found")
    await consume_attempt("ask_attempts", user["id"], 10, 60)
    last_player: str | None = None
    if isinstance(body.last_player, str) and len(body.last_player) <= 32:
        raw_last = body.last_player.strip()
        if raw_last in PLAYER_NAMES:
            last_player = raw_last
        elif raw_last.lower() in PLAYER_BY_NAME:
            last_player = PLAYER_BY_NAME[raw_last.lower()]
    result = await answer_question_detailed(get_session_factory(), match_id, question, runtime.ai, last_player)
    response.headers["X-Ask-Supported"] = "true" if result.supported else "false"
    response.headers["X-Ask-Intent"] = result.intent
    response.headers["X-Ask-Source"] = result.source
    response.headers["X-Ask-Player"] = result.player or ""
    return {"answer": result.answer}


# ------------------------------------------------------------------- push
@router.get("/api/push/config")
async def push_config() -> dict[str, Any]:
    """Public VAPID key + availability. The private key never leaves the server."""
    settings = get_settings()
    enabled = bool(settings.vapid_public_key and settings.vapid_private_key)
    return {"enabled": enabled, "public_key": settings.vapid_public_key if enabled else None}


@router.post("/api/push/subscribe", status_code=201)
async def push_subscribe(
    body: PushSubscriptionBody,
    user: dict[str, Any] = Depends(require_fan),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    endpoint = body.endpoint.strip() if isinstance(body.endpoint, str) else ""
    p256dh = str(body.keys.get("p256dh", "")).strip()
    auth = str(body.keys.get("auth", "")).strip()
    if (
        not endpoint.startswith("https://")
        or len(endpoint) > 2048
        or not (10 <= len(p256dh) <= 256)
        or not (4 <= len(auth) <= 256)
    ):
        raise ApiError(422, "invalid_subscription", "A valid push subscription is required")
    await db.execute(
        text(
            "INSERT INTO krikbuzz.push_subscriptions (user_id, endpoint, p256dh, auth) "
            "VALUES (:u, :e, :p, :a) "
            "ON CONFLICT (user_id, endpoint) DO UPDATE SET "
            "p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth, updated_at = now()"
        ),
        {"u": user["id"], "e": endpoint, "p": p256dh, "a": auth},
    )
    await db.commit()
    return {"ok": True}


@router.post("/api/push/unsubscribe")
async def push_unsubscribe(
    body: PushUnsubscribeBody,
    user: dict[str, Any] = Depends(require_fan),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    endpoint = body.endpoint.strip() if isinstance(body.endpoint, str) else ""
    if not endpoint:
        raise ApiError(422, "invalid_subscription", "Subscription endpoint is required")
    await db.execute(
        text("DELETE FROM krikbuzz.push_subscriptions WHERE user_id = :u AND endpoint = :e"),
        {"u": user["id"], "e": endpoint},
    )
    await db.commit()
    return {"ok": True}


# ------------------------------------------------------------------ admin
@router.get("/api/admin/ai/status")
async def admin_ai_status(_: dict[str, Any] = Depends(require_admin)) -> dict[str, Any]:
    """Admin-only, secret-free provider diagnostics. Public /api/health stays unchanged."""
    settings = get_settings()
    status = runtime.ai.admin_status()
    status["config_present"] = {
        "gemini_key": bool(settings.gemini_api_key),
        "gemini_model": bool(settings.gemini_model),
        "groq_key": bool(settings.groq_api_key),
        "groq_model": bool(settings.groq_model),
        "llm_base_url": bool(settings.llm_base_url),
        "llm_model": bool(settings.llm_model),
        "llm_api_key": bool(settings.llm_api_key),
    }
    return status


@router.post("/api/admin/ai/probe")
async def admin_ai_probe(_: dict[str, Any] = Depends(require_admin)) -> dict[str, Any]:
    """Send one safe structured verdict to each eligible provider (admin only)."""
    return await runtime.ai.probe()


@router.post("/api/matches/{match_id}/simulate")
async def simulate(match_id: str, _: dict[str, Any] = Depends(require_admin)) -> dict[str, bool]:
    exists = await runtime.game.ensure_match(match_id)
    if not exists:
        raise ApiError(404, "match_not_found", "Match not found")
    await runtime.game.step(match_id)
    return {"ok": True}
