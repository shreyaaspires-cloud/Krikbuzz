# Krikbuzz Live

Krikbuzz Live is a simulated T20 cricket experience with a live score, ball-by-ball commentary,
free points-only over predictions, a moderated Fan Chat, a grounded "Ask the Match" assistant and
read-only recaps of completed matches. Teams and players are fictional. There is no wagering, no
entry fee and no cash prize.

Stack: React + TypeScript + Vite + Tailwind (frontend), FastAPI + SQLAlchemy (async) + psycopg +
Alembic + PostgreSQL + native WebSockets (backend), one Uvicorn worker. No Docker is required for
local development.

## Quickstart (Windows PowerShell)

Prerequisites: Python 3.11+, Node.js 20+, npm.

```powershell
# 1. Backend dependencies
py -3.11 -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r backend\requirements.txt

# 2. Local PostgreSQL (terminal 1, keep it running)
python scripts\local_pg.py

# 3. Configuration (terminal 2)
Copy-Item .env.example .env
# Edit .env: set JWT_SECRET (32+ chars), ADMIN_PASSWORD, and the DATABASE_URL written by local_pg.py.
# Optional AI providers and Web Push keys: see "Environment variables".

# 4. Migrate + run the backend (terminal 2)
cd backend
alembic upgrade head
$env:PORT=8000
python run.py

# 5. Frontend build (served by the backend) or dev server
cd ..\frontend
npm ci
npm run build          # writes frontend/dist; backend serves it at http://127.0.0.1:8000
# or, for hot reload on http://127.0.0.1:5173 (proxies /api and /ws to port 8000):
npm run dev
```

Open `http://127.0.0.1:8000`. `GET /api/health` returns exactly `{"status":"ok"}`.

Run the tests:

```powershell
cd backend; python -m pytest -q
cd ..\frontend; npm test; npm run build
python scripts\load_test.py --base http://127.0.0.1:8000 --clients 50 --target-balls 25 `
  --json-out reports\load_report.json --reconnect-out reports\reconnect_report.json
```

The backend tests create and drop a disposable database named `krikbuzz_test` derived from
`.local_pg_url` / `DATABASE_URL` (never point them at a hosted database). The load test needs a
running writer server; use `BALL_INTERVAL=0.25` for a faster local run.

`backend/run.py` binds `127.0.0.1` by default. Set `HOST=0.0.0.0` in containers (the Dockerfile
already does) and pass `PORT`.

## Environment variables

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL URL (`postgresql+psycopg://...`). Use a persistent direct or session-pooled connection: the simulator uses a session advisory lock. |
| `JWT_SECRET` | Required, 32+ characters. Never commit it. |
| `JWT_EXPIRES_MINUTES`, `JWT_ISSUER`, `JWT_AUDIENCE` | Optional token settings. |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Admin account seeded at startup. Use a strong private password in production. |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | Primary AI provider (Google Gemini). Both required to enable. |
| `GROQ_API_KEY`, `GROQ_MODEL` | Second AI provider (Groq). Both required to enable. |
| `LLM_BASE_URL`, `LLM_MODEL`, `LLM_API_KEY` | Optional server-only OpenAI-compatible endpoint (for example a private llama.cpp server). `LLM_BASE_URL` is the trusted origin **including `/v1`**; the server appends `/chat/completions` once. `LLM_API_KEY` is optional. Never take an endpoint from user input. |
| `AI_TIMEOUT_SECONDS`, `AI_PROVIDER_COOLDOWN_SECONDS` | Per-request timeout and 429 cooldown. |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Server-only Web Push signing keys. Generate with `python scripts/gen_vapid_keys.py` and keep them private. Without them `GET /api/push/config` reports `enabled:false`. |
| `BALL_INTERVAL`, `COMMENTARY_BATCH_SECONDS`, `COMMENTARY_MAX_ATTEMPTS`, `SIMULATOR_ENABLED` | Engine and background worker settings. |
| `REDIS_URL` | Reserved for G1 multi-instance work. Leave empty for the single-instance baseline; it is not used yet. |
| `CORS_ORIGINS` | Comma-separated extra frontend origins. |
| `FRONTEND_DIST` | Optional explicit path to the built frontend (default `../frontend/dist`). |
| `HOST`, `PORT`, `LOG_LEVEL` | Listen address/port and log level (`run.py`). Local default is `127.0.0.1:8000`. |

`.env` is read from the repo root or `backend/`. Process environment variables override `.env`.
Restart the backend after changing configuration.

## AI providers and limitations

Priority order: Gemini, Groq, then the server-configured OpenAI-compatible endpoint.

- **Chat moderation** runs the local blocklist first, then asks each eligible provider for a
  structured verdict (`{"decision":"allow"|"block"}`). An invalid response, timeout or rate limit
  moves to the next provider. A valid block is always respected. If no provider gives a valid
  verdict, posting fails closed with HTTP 503 and nothing is stored or broadcast. A local word
  filter alone is never treated as AI approval. Only an approved message is stored and published
  over the WebSocket.
- **Commentary** starts as a deterministic factual line with `commentary_status:"pending"`. A
  background worker asks the model for one grounded line per delivery (ball data only), validates
  it (no invented numbers, names or directions), and patches the row by seq. If AI is unavailable
  or output is invalid after retries, the line stays labelled `fallback`.
- **Innings summaries (G2)** are computed from database facts at innings end and stored once per
  cycle and innings with `phrased_by:"facts"`. The worker may ask the model to rephrase the three
  facts with identical numbers/names; a validated result replaces them with `phrased_by:"ai"`.
  The UI shows "AI-phrased" only for `ai`, otherwise "Key facts".
- **Ask the Match** routes common questions with rules first. Ambiguous phrasing may use the model
  only to pick an allowlisted intent, an innings (1, 2 or null) and a roster player id; all
  numbers come from parameterised queries in a fresh `REPEATABLE READ READ ONLY` snapshot taken
  after classification. The model output never contains SQL. Unsupported questions, ties, no
  wickets, no completed over and provider failures each give distinct answers; answers state the
  innings scope. Follow-up pronouns ("he/his/him") use the previous player only when unambiguous;
  otherwise the assistant asks for the player's name. If the match moves to a new cycle/innings
  while a question is in flight, the UI marks the answer with the cycle it was computed for.
- **Admin diagnostics**: `GET /api/admin/ai/status` and `POST /api/admin/ai/probe` (admin only)
  show provider configuration, cooldown, last-probe verdicts and allowlisted error classes
  (provider, kind, HTTP status, request id). Raw provider bodies, keys, tokens and user messages
  are never logged or returned.

Without provider credentials, Ask works from rules and SQL, commentary/summaries use labelled
factual fallback, and Fan Chat returns 503 `moderation_unavailable` after the local blocklist.

## Match archive and highlights

The demo match repeats under match id `demo`. A forward-only migration
(`backend/alembic/versions/0002_highlights_push.py`) adds archive indexes and Web Push tables.
The archive identity is `(match_id, cycle_id)`.

- `GET /api/matches/{id}/highlights?limit=8&before=<cycle cursor>` returns completed cycles only,
  newest `ended_at`/`cycle_id` first, with `items` and `next_cursor`. Each item has cycle,
  completion time, teams, both innings totals, verified result, a headline and
  `summary_available`. It uses a bounded indexed query, not full ball history.
- `GET /api/matches/{id}/highlights/{cycle}` returns a frozen recap for a completed cycle:
  result, innings totals, top batter, best bowling, up to three verified moments (each expands
  to the relevant over/deliveries), an over-by-over chart with scoring values and a text
  equivalent, and stored summaries. An unfinished or missing cycle returns 404
  (`highlight_not_completed` / `highlight_not_found`). Historical numbers stay fixed while the
  live match continues.
- `GET /api/matches/{id}/summary` stays backwards compatible (`{"summaries":[...]}`).
- Home shows a horizontal snap-scrolling rail of completed-match recaps (keyboard-accessible
  arrow buttons on desktop, "View all" only when `next_cursor` exists). It refreshes once when a
  completion arrives and on reconnect, deduplicates by cycle and never auto-scrolls. If no
  completed match exists yet, it shows the latest real boundaries/wickets of the live match
  under "Moments so far", or hides the rail.
- No fake past matches are seeded. A fresh database starts with an empty archive.

## PWA, offline scorecard, voice and Web Push

- `frontend/public/sw.js` is versioned; the Vite build injects the hashed JS/CSS/font URLs into
  `dist/sw.js` as a precache list and stamps a content-hash cache version. It caches the app shell
  and the last public scorecard (`/api/matches/{id}/scorecard`) for offline reading and never
  caches `/api/auth`, `/api/me`, chat, predictions, admin, push writes or tokens.
- The Scorecard panel caches the last public scorecard in Cache Storage and shows
  "Offline · showing the scorecard saved at HH:MM" when the network fails.
- Voice Ask appears only when `SpeechRecognition`/`webkitSpeechRecognition` exists. It starts on
  tap, stops on close, handles permission refusal and only puts the transcript into the input for
  review; nothing is sent until the fan presses Ask.
- Wicket Web Push: opt-in/out under Profile (`GET /api/push/config`,
  `POST /api/push/subscribe`, `POST /api/push/unsubscribe`). Permission is requested only on an
  explicit button press. On each committed wicket the simulator task claims a delivery per
  `(subscription, match, seq)` row in `push_deliveries` (dedupe), sends a real Web Push payload
  with a deep link to `/match/{id}`, and removes subscriptions that return 404/410. The service
  worker shows notifications and handles `notificationclick` focus/open.

## Deployment (single container, persistent PostgreSQL)

1. Create a persistent managed PostgreSQL database (for example Supabase). Use a direct or
   session-pooled connection string (`postgresql+psycopg://...?...sslmode=require`) so the
   simulator advisory lock works. Never run the destructive test fixtures against it.
2. Build the container: `docker build -t krikbuzz-live .`. The Dockerfile builds the frontend,
   installs `backend/requirements.txt`, sets `HOST=0.0.0.0`, `PORT=8000`,
   `FRONTEND_DIST=/app/frontend/dist`, runs `alembic upgrade head` then one `python run.py`
   worker.
3. Deploy on a platform that supplies `PORT` and supports WebSockets (Railway, Render, Fly.io or
   a VM). Set all secrets as platform environment variables: `DATABASE_URL`, `JWT_SECRET`,
   `ADMIN_EMAIL`, `ADMIN_PASSWORD`, optional AI variables, optional VAPID keys, optional
   `CORS_ORIGINS`.
4. Verify on the public HTTPS origin: `/`, deep link `/match/demo/highlights/29`, `/api/health`
   returns exactly `{"status":"ok"}`, `/api/matches`, and `/ws?matchId=demo&since=<seq>`.
5. Keep one instance and one worker until G1 (Redis) is implemented and proven. Verify the
   simulator restarts with the database intact (accounts, balls, sequences, chat, archive).

The Docker build, public hosting and G1 multi-instance mode were not executed in the repair
environment (no Docker CLI, no hosting/Redis credentials); see `TEST_REPORT.md`.

## Architecture

```
Browser (React SPA, service worker, Cache Storage, Web Push)
   |  HTTPS REST /api/*            |  WebSocket /ws?matchId=&since=
   v                              v
FastAPI (single Uvicorn worker)
   routes.py  -> auth, matches, scorecard, highlights, ask, chat, predictions, leaderboard, push, admin AI
   ws.py      -> per-client replay from hub ring / DB, replay_complete, heartbeat, gap backfill
   hub.py     -> per-match ring buffer, bounded client queues, publish under the match lock
   simulator  -> DB advisory lock (one writer), monotonic ball loop, commentary worker, wicket push task
   game.py    -> deterministic scoring engine persistence, snapshots, archive queries
   ask.py     -> rules + LLM intent routing, REPEATABLE READ snapshot answers
   ai.py      -> provider chain (Gemini, Groq, OpenAI-compatible), validation, moderation, probe/status
   commentary -> grounded line per seq, validated; G2 summary phrasing
   PostgreSQL -> users, matches, cycles, innings, balls, predictions, chat, summaries, push tables (RLS)
```

## Walkthrough answers

**How does replay work?** The hub keeps a 500-ball ring and `last_seq` per match. A client connects
to `/ws?matchId=demo&since=<last contiguous seq>`; the server sends balls after `since` in order,
then `replay_complete`, then live balls. If a live ball arrives with a gap, the writer backfills
missed committed balls from PostgreSQL before sending it. If a client's queue overflows it is
closed with 1013 and the client reconnects from its last applied sequence. Home starts from one
coherent snapshot + recent balls, opens one shared WebSocket, and reconnects from the last
contiguous seq on gaps; it keeps the last saved score with an honest stale label while offline.

**How is AI grounded?** The models never supply statistics. Moderation checks the local blocklist
first and then asks providers for a structured verdict. Commentary prompts contain only that
ball's data and output is validated to placeholders/facts. Ask uses rules or an allowlisted intent
(class + roster id + innings) and fetches every number from parameterised SQL in a read-only
repeatable-read snapshot captured after classification. Summaries come from computed facts; an AI
rephrase is accepted only if every number and name already exists in the facts. Every AI use is
labelled with its connection/provider status, and outages fall back to labelled facts or fail
closed (chat 503).

**What happens with 100k fans?** This baseline uses one process and one in-memory hub per match;
it is sized for a single-instance demo, not 100k concurrent sockets on one worker. The tested
local target is 50 concurrent clients with sub-second live delivery (see `TEST_REPORT.md`). To
scale beyond one instance: run multiple stateless frontend/API instances behind a WebSocket-aware
load balancer, move hub fan-out to Redis pub/sub with shared rate limits, elect one simulator
writer through the existing PostgreSQL advisory lock (G1), backfill missed sequences from
PostgreSQL on reconnect, and use a managed PostgreSQL connection pooler for HTTP reads. The G1
Redis mode is not enabled in this build.

## Documentation

- `TEST_REPORT.md` — commands, real results and PASS/FAIL/BLOCKED/UNTESTED matrix.
- `PROGRESS.md` — phase-by-phase repair log for this pass.
- `docs/ASSETS.md` — asset provenance and licences.
- `docs/screenshots/before/` and `docs/screenshots/after/` — 390px and 1440px captures.
- `reports/load_report.json`, `reports/reconnect_report.json` — load and reconnect load-test evidence.
