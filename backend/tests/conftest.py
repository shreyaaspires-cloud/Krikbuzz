from __future__ import annotations

import asyncio
import os
import random
import socket
import subprocess
import sys
from contextlib import asynccontextmanager
from pathlib import Path

import psycopg
import pytest

BACKEND = Path(__file__).resolve().parents[1]
ROOT = BACKEND.parent
if str(BACKEND) not in sys.path:
    sys.path.insert(0, str(BACKEND))

if sys.platform == "win32":
    asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())

TEST_DB = "krikbuzz_test"
ADMIN_EMAIL = "admin@krikbuzz.test"
ADMIN_PASSWORD = "AdminPass123!"


def _base_db_url() -> str:
    if os.environ.get("TEST_BASE_DATABASE_URL"):
        return os.environ["TEST_BASE_DATABASE_URL"]
    local = ROOT / ".local_pg_url"
    if local.exists():
        return local.read_text(encoding="utf-8").strip()
    env = ROOT / ".env"
    if env.exists():
        for line in env.read_text(encoding="utf-8").splitlines():
            if line.startswith("DATABASE_URL="):
                return line.split("=", 1)[1].strip()
    raise RuntimeError("No local PostgreSQL URL found (.local_pg_url or .env). Run scripts/local_pg.py first.")


def _libpq_url(url: str, dbname: str) -> str:
    url = url.replace("postgresql+psycopg://", "postgresql://")
    if "?" in url:
        url, query = url.split("?", 1)
        query = "?" + query
    else:
        query = ""
    return url.rsplit("/", 1)[0] + "/" + dbname + query


BASE_URL = _libpq_url(_base_db_url(), "postgres")
TEST_URL_LIBPQ = _libpq_url(_base_db_url(), TEST_DB)
TEST_URL_ASYNC = TEST_URL_LIBPQ.replace("postgresql://", "postgresql+psycopg://", 1)


def _setup_test_database() -> None:
    with psycopg.connect(BASE_URL, autocommit=True, connect_timeout=10) as conn:
        exists = conn.execute("SELECT 1 FROM pg_database WHERE datname=%s", (TEST_DB,)).fetchone()
        if exists:
            conn.execute(f'DROP DATABASE "{TEST_DB}" WITH (FORCE)')
        conn.execute(f'CREATE DATABASE "{TEST_DB}"')
    env = os.environ.copy()
    env["DATABASE_URL"] = TEST_URL_ASYNC
    env["JWT_SECRET"] = "test-secret-0123456789abcdef0123456789abcdef"
    result = subprocess.run(
        [sys.executable, "-m", "alembic", "upgrade", "head"],
        cwd=str(BACKEND),
        env=env,
        capture_output=True,
        text=True,
    )
    if result.returncode != 0:
        raise RuntimeError(f"alembic upgrade failed:\n{result.stdout}\n{result.stderr}")


os.environ["DATABASE_URL"] = TEST_URL_ASYNC
os.environ["JWT_SECRET"] = "test-secret-0123456789abcdef0123456789abcdef"
os.environ["ADMIN_EMAIL"] = ADMIN_EMAIL
os.environ["ADMIN_PASSWORD"] = ADMIN_PASSWORD
os.environ["SIMULATOR_ENABLED"] = "false"
os.environ["COMMENTARY_BATCH_SECONDS"] = "1"
os.environ["FRONTEND_DIST"] = str(BACKEND / "tests" / "_no_frontend")
os.environ["LOG_LEVEL"] = "WARNING"
for _key in (
    "GEMINI_API_KEY", "GROQ_API_KEY", "GEMINI_MODEL", "GROQ_MODEL",
    "LLM_BASE_URL", "LLM_MODEL", "LLM_API_KEY",
    "VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY", "VAPID_SUBJECT",
):
    os.environ.pop(_key, None)

_setup_test_database()

RESET_SQL = """
TRUNCATE krikbuzz.balls, krikbuzz.predictions, krikbuzz.chat_messages, krikbuzz.chat_attempts,
         krikbuzz.ask_attempts, krikbuzz.innings_summaries,
         krikbuzz.push_deliveries, krikbuzz.push_subscriptions CASCADE;
DELETE FROM krikbuzz.overs;
DELETE FROM krikbuzz.innings;
DELETE FROM krikbuzz.cycles;
DELETE FROM krikbuzz.users WHERE role <> 'admin';
UPDATE krikbuzz.matches SET status='live', current_cycle=1, current_innings=1, last_seq=0,
  snapshot='{"score":{"runs":0,"wickets":0,"balls":0,"overs":"0.0","run_rate":0,"target":null},"extras":{"wides":0,"no_balls":0}}'::jsonb,
  updated_at=now()
  WHERE id IN ('demo', 'pune-delhi', 'chennai-kolkata', 'bengaluru-hyderabad');
INSERT INTO krikbuzz.cycles(match_id, cycle_id, team_first, team_second) VALUES
  ('demo', 1, 'blue', 'gold'),
  ('pune-delhi', 1, 'pune', 'delhi'),
  ('chennai-kolkata', 1, 'chennai', 'kolkata'),
  ('bengaluru-hyderabad', 1, 'bengaluru', 'hyderabad');
INSERT INTO krikbuzz.innings(match_id, cycle_id, innings, batting_team, bowling_team, striker_id, non_striker_id) VALUES
  ('demo', 1, 1, 'blue', 'gold', 'blue-01', 'blue-02'),
  ('pune-delhi', 1, 1, 'pune', 'delhi', 'pune-01', 'pune-02'),
  ('chennai-kolkata', 1, 1, 'chennai', 'kolkata', 'chennai-01', 'chennai-02'),
  ('bengaluru-hyderabad', 1, 1, 'bengaluru', 'hyderabad', 'bengaluru-01', 'bengaluru-02');
INSERT INTO krikbuzz.overs(match_id, cycle_id, innings, over_no) VALUES
  ('demo', 1, 1, 1),
  ('pune-delhi', 1, 1, 1),
  ('chennai-kolkata', 1, 1, 1),
  ('bengaluru-hyderabad', 1, 1, 1);
"""


def reset_db() -> None:
    with psycopg.connect(TEST_URL_LIBPQ, autocommit=True, connect_timeout=10) as conn:
        conn.execute(RESET_SQL)


def db_conn():
    return psycopg.connect(TEST_URL_LIBPQ, autocommit=True, connect_timeout=10)


@pytest.fixture(autouse=True)
def clean_state():
    reset_db()
    from app import runtime

    runtime.reset_runtime_state()
    runtime.game.rng = random.Random(12345)
    yield
    runtime.reset_runtime_state()


@pytest.fixture
def libpq_url():
    return TEST_URL_LIBPQ


@asynccontextmanager
async def run_server():
    import uvicorn

    from app.main import create_app

    sock = socket.socket()
    sock.bind(("127.0.0.1", 0))
    port = sock.getsockname()[1]
    sock.close()
    config = uvicorn.Config(
        create_app(),
        host="127.0.0.1",
        port=port,
        loop="none",
        lifespan="on",
        log_level="warning",
        access_log=False,
    )
    server = uvicorn.Server(config)
    task = asyncio.create_task(server.serve())
    for _ in range(300):
        if server.started:
            break
        if task.done():
            raise RuntimeError(f"server failed to start: {task.exception()}")
        await asyncio.sleep(0.02)
    else:
        raise RuntimeError("server did not start in time")
    try:
        yield f"http://127.0.0.1:{port}", port
    finally:
        server.should_exit = True
        try:
            await asyncio.wait_for(task, timeout=10)
        except asyncio.TimeoutError:
            task.cancel()


@pytest.fixture
async def server():
    async with run_server() as ctx:
        yield ctx


@pytest.fixture
async def api(server):
    import httpx

    base, _ = server
    async with httpx.AsyncClient(base_url=base, timeout=10) as client:
        yield client


async def signup(client, email: str, name: str = "Test Fan", password: str = "Password123") -> dict:
    resp = await client.post("/api/auth/signup", json={"email": email, "password": password, "name": name})
    assert resp.status_code == 201, resp.text
    return resp.json()


def auth_headers(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


async def admin_token(client) -> str:
    resp = await client.post("/api/auth/login", json={"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD})
    assert resp.status_code == 200, resp.text
    return resp.json()["token"]
