from __future__ import annotations

import asyncio
import logging
import sys
from contextlib import asynccontextmanager
from pathlib import Path

if sys.platform == "win32":
    asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text

from . import runtime
from .auth import seed_admin
from .config import get_settings
from .db import dispose_engine, get_engine
from .errors import ApiError, install_error_handlers
from .routes import router
from .simulator import Simulator
from .ws import ws_router

logging.basicConfig(level=get_settings().log_level.upper(), format="%(asctime)s %(levelname)s %(name)s %(message)s")
logger = logging.getLogger("krikbuzz")


async def _check_schema() -> None:
    engine = get_engine()
    async with engine.connect() as conn:
        exists = (await conn.execute(text("SELECT to_regclass('krikbuzz.matches')"))).scalar()
    if exists is None:
        raise RuntimeError(
            "Database schema 'krikbuzz' is missing. Run migrations first: cd backend && alembic upgrade head"
        )


@asynccontextmanager
async def lifespan(app: FastAPI):
    await _check_schema()
    await seed_admin()
    sim = Simulator(runtime.game, runtime.hub, runtime.ai)
    app.state.simulator = sim
    writer = await sim.start()
    logger.info("startup complete (simulator writer=%s, ai providers=%s)", writer, runtime.ai.provider_names())
    try:
        yield
    finally:
        await sim.stop()
        await dispose_engine()


def create_app() -> FastAPI:
    app = FastAPI(
        title="Krikbuzz Live",
        version="1.0.0",
        lifespan=lifespan,
        docs_url="/api/docs",
        openapi_url="/api/openapi.json",
    )
    install_error_handlers(app)

    settings = get_settings()
    origins = list(settings.cors_origin_list)
    if "https://krikbuzz-zeta-three.vercel.app" not in origins:
        origins.append("https://krikbuzz-zeta-three.vercel.app")
    app.add_middleware(
        CORSMiddleware,
        allow_origins=origins,
        allow_credentials=False,
        allow_methods=["GET", "POST", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type"],
        expose_headers=[
            "Retry-After",
            "X-Ask-Supported",
            "X-Ask-Intent",
            "X-Ask-Source",
            "X-Ask-Player",
            "X-KB-Cached-At",
        ],
    )
    app.add_middleware(GZipMiddleware, minimum_size=500)

    app.include_router(router)
    app.include_router(ws_router)

    base_dir = Path(__file__).resolve().parents[2]
    dist = Path(settings.frontend_dist).resolve() if settings.frontend_dist else base_dir / "frontend" / "dist"
    logger.info("frontend dist: %s (exists=%s)", dist, dist.is_dir())
    if (dist / "assets").is_dir():
        app.mount("/assets", StaticFiles(directory=str(dist / "assets")), name="assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    async def spa_fallback(full_path: str):
        # SPA fallback must never swallow /api or /ws.
        if full_path == "api" or full_path.startswith("api/") or full_path == "ws" or full_path.startswith("ws/"):
            raise ApiError(404, "not_found", "Not found")
        index = dist / "index.html"
        if not index.is_file():
            raise ApiError(404, "not_found", "Frontend build not found. Run: cd frontend && npm run build")
        if full_path:
            candidate = (dist / full_path).resolve()
            if candidate.is_file() and (candidate == dist or dist in candidate.parents):
                return FileResponse(candidate)
        return FileResponse(index)

    return app


app = create_app()
