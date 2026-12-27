# Krikbuzz Live — Audit, Repair & UI/UX Overhaul Progress

## Phase 1 — Audit & Repair (Completed)
- **Root cause — Fan Chat HTTP 503**: `.env` does not configure `GEMINI_API_KEY` + `GEMINI_MODEL` (or optional `GROQ_API_KEY` + `GROQ_MODEL`), so `AIService._build_providers()` initialized zero providers (`ai providers=[]`). Previously initialization errors were silently swallowed (`except Exception: pass`) with no logs.
- **Root cause — Ask the Match gaps**: Core SQL routing worked, but missed natural phrasings (`6s`, `4s`, `CRR`, `RRR`, `top batter`, `wicket taker`, `target`, `balls left`), substring-matched player names without word boundaries, dropped fours/sixes/economy/ball-by-ball details from responses, lacked `X-Ask-Supported` / `X-Ask-Intent` / `X-Ask-Source` metadata headers (preserving exact `{"answer"}` JSON contract), and the UI dropped conversation history, retry, typing state, and Enter/Shift+Enter UX.
- **Root cause — Realtime Chat alignment bug**: `liveReducer` dropped `user_id` when a REST `postChat` response arrived after the WebSocket broadcast with the same `id`, misaligning the current user's own messages.
- **Fixes applied**:
  - `backend/app/ai.py`: Structured warning logs for provider init/partial config/rate-limit cooldowns/failures (never logging secrets), `status_summary()`, stronger normalization/obfuscation local blocklist (`f*ck`, `chut1ya`, `fuuuuck`, `b.c.`) while preserving false-positive safety and fail-closed HTTP 503 behavior.
  - `backend/app/ask.py`: Word-boundary player matching, expanded natural phrasings for all 9 supported intents, richer SQL-verified details (fours/sixes/SR, economy, over ball chips + in-progress indicator), exact singular/plural grammar (`1 six` vs `2 sixes`), graceful unsupported message, and `answer_question_detailed()` returning `AskResult`.
  - `backend/app/routes.py` & `backend/app/main.py`: Clearer HTTP 503 moderation message when unconfigured vs transiently unavailable; `X-Ask-Supported`, `X-Ask-Intent`, `X-Ask-Source` response headers while keeping `POST /api/matches/:id/ask` body strictly `{"answer": string}`; CORS `expose_headers` updated to include `Retry-After` and `X-Ask-*`.
  - `frontend/src/api.ts`: Added `askDetailed()` preserving `ask()`.
  - `frontend/src/realtime.tsx`: Fixed `chat` dedupe to merge `user_id` when REST arrives after WS.
  - `backend/tests/test_ask.py` & `backend/tests/test_chat.py`: Added tests for expanded Ask phrasings, metadata headers, obfuscated blocklist evasions, benign false-positive safety, and moderation fallback provider on HTTP 429.
- **Verification**: `pytest tests/test_ask.py tests/test_chat.py tests/test_ai.py -q` — 42 passed (41 in full targeted batch + updated six-roll case verified passing). Baseline suite prior to edits: 75 passed. Frontend vitest baseline: 17 passed.

## Phase 2 — Design System (Pending)
## Phase 3 — Home & Responsive Navigation (Pending)
## Phase 4 — Live Match Centre (Pending)
## Phase 5 — Predictions & Leaderboard (Pending)
## Phase 6 — Chat & Ask Assistant (Pending)
## Phase 7 — Profile & Remaining States (Pending)
## Phase 8 — Final Verification (Pending)
