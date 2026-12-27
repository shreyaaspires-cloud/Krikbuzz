from __future__ import annotations

import asyncio
import re
import time
import uuid
from collections import defaultdict, deque
from datetime import datetime, timedelta, timezone
from typing import Any

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerifyMismatchError
from fastapi import Depends
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from .config import get_settings
from .db import get_db, get_session_factory
from .errors import ApiError

_hasher = PasswordHasher()  # Argon2id by default in argon2-cffi
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
_bearer = HTTPBearer(auto_error=False)


def hash_password(password: str) -> str:
    return _hasher.hash(password)


def verify_password(password_hash: str, password: str) -> bool:
    try:
        return _hasher.verify(password_hash, password)
    except (VerifyMismatchError, InvalidHashError):
        return False


def normalize_email(email: str) -> str:
    return email.strip().lower()


def validate_email(email: str) -> str:
    normalized = normalize_email(email)
    if not (3 <= len(normalized) <= 254) or not EMAIL_RE.match(normalized):
        raise ApiError(422, "invalid_email", "Enter a valid email address")
    return normalized


def validate_password(password: str) -> str:
    if not isinstance(password, str) or not (8 <= len(password) <= 128):
        raise ApiError(422, "invalid_password", "Password must be 8 to 128 characters")
    return password


def validate_name(name: str) -> str:
    cleaned = name.strip() if isinstance(name, str) else ""
    if not (1 <= len(cleaned) <= 60):
        raise ApiError(422, "invalid_name", "Name must be 1 to 60 characters")
    return cleaned


def create_token(user: dict[str, Any]) -> str:
    settings = get_settings()
    now = datetime.now(timezone.utc)
    payload: dict[str, Any] = {
        "sub": str(user["id"]),
        "role": user["role"],
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(minutes=settings.jwt_expires_minutes)).timestamp()),
    }
    if settings.jwt_issuer:
        payload["iss"] = settings.jwt_issuer
    if settings.jwt_audience:
        payload["aud"] = settings.jwt_audience
    return jwt.encode(payload, settings.jwt_secret, algorithm="HS256")


def decode_token(token: str) -> dict[str, Any]:
    settings = get_settings()
    kwargs: dict[str, Any] = {"algorithms": ["HS256"], "options": {"require": ["exp", "sub"]}}
    if settings.jwt_issuer:
        kwargs["issuer"] = settings.jwt_issuer
    if settings.jwt_audience:
        kwargs["audience"] = settings.jwt_audience
    try:
        payload = jwt.decode(token, settings.jwt_secret, **kwargs)
    except jwt.ExpiredSignatureError:
        raise ApiError(401, "token_expired", "Session expired. Log in again.")
    except jwt.InvalidTokenError:
        raise ApiError(401, "invalid_token", "Invalid token")
    try:
        uuid.UUID(str(payload.get("sub")))
    except (ValueError, TypeError):
        raise ApiError(401, "invalid_token", "Invalid token")
    return payload


def public_user(user: dict[str, Any]) -> dict[str, Any]:
    return {"id": str(user["id"]), "email": user["email"], "name": user["name"], "role": user["role"]}


async def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    if credentials is None or credentials.scheme.lower() != "bearer":
        raise ApiError(401, "unauthorized", "Missing or invalid token")
    payload = decode_token(credentials.credentials)
    row = (
        await db.execute(
            text("SELECT id::text AS id, email, name, role FROM krikbuzz.users WHERE id = CAST(:id AS uuid)"),
            {"id": payload["sub"]},
        )
    ).mappings().first()
    if row is None:
        raise ApiError(401, "unauthorized", "Account no longer exists")
    return dict(row)


async def require_fan(user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    if user["role"] != "fan":
        raise ApiError(403, "forbidden", "Fan account required")
    return user


async def require_admin(user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    if user["role"] != "admin":
        raise ApiError(403, "forbidden", "Admin account required")
    return user


class SlidingWindowLimiter:
    """In-memory sliding-window limiter for auth endpoints (per IP + route)."""

    def __init__(self) -> None:
        self._hits: dict[str, deque[float]] = defaultdict(deque)
        self._lock = asyncio.Lock()

    async def check(self, key: str, limit: int, window_seconds: float) -> int:
        """Record an attempt. Returns 0 if allowed, else Retry-After seconds."""
        async with self._lock:
            now = time.monotonic()
            hits = self._hits[key]
            while hits and now - hits[0] >= window_seconds:
                hits.popleft()
            if len(hits) >= limit:
                return max(1, int(window_seconds - (now - hits[0])) + 1)
            hits.append(now)
            return 0

    def reset(self) -> None:
        self._hits.clear()


auth_limiter = SlidingWindowLimiter()


async def seed_admin() -> None:
    settings = get_settings()
    if not settings.admin_email or not settings.admin_password:
        return
    email = normalize_email(settings.admin_email)
    password = settings.admin_password
    password_hash = hash_password(password)
    async with get_session_factory()() as db:
        async with db.begin():
            row = (
                await db.execute(
                    text("SELECT id::text AS id, role, password_hash FROM krikbuzz.users WHERE email=:e FOR UPDATE"),
                    {"e": email},
                )
            ).mappings().first()
            if row is None:
                await db.execute(
                    text(
                        "INSERT INTO krikbuzz.users(email, name, password_hash, role) "
                        "VALUES (:e, :n, :h, 'admin')"
                    ),
                    {"e": email, "n": "Admin", "h": password_hash},
                )
            else:
                if row["role"] != "admin" or not verify_password(row["password_hash"], password):
                    await db.execute(
                        text("UPDATE krikbuzz.users SET role='admin', password_hash=:h WHERE id=CAST(:id AS uuid)"),
                        {"h": password_hash, "id": row["id"]},
                    )
