# Krikbuzz Live: single-container image (FastAPI + built React frontend).
# One worker, one container. Realtime state lives in-process.

# ---------- stage 1: build the frontend ----------
FROM node:20-alpine AS frontend
WORKDIR /build/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

# ---------- stage 2: runtime ----------
FROM python:3.12-slim AS runtime
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1
WORKDIR /app

COPY backend/requirements.txt ./backend/requirements.txt
RUN pip install --no-cache-dir -r backend/requirements.txt

COPY backend/ ./backend/
COPY --from=frontend /build/frontend/dist ./frontend/dist

# Container listens on all interfaces and uses the platform-supplied PORT.
ENV HOST=0.0.0.0 \
    PORT=8000 \
    FRONTEND_DIST=/app/frontend/dist \
    PYTHONPATH=/app/backend
EXPOSE 8000

# Run migrations, then start the single uvicorn worker on 0.0.0.0:$PORT.
# /api and /ws are handled by FastAPI before the SPA fallback.
CMD ["sh", "-c", "cd /app/backend && alembic upgrade head && exec python run.py"]
