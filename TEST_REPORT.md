# Krikbuzz Live — Test Report (repair pass, 2026-12-27)

All results below were produced on this machine unless marked otherwise. Real outputs are quoted,
not summarised from memory. "Mocked" means a local in-process fake model provider was injected by
the test (`MockProvider`); "local" means the real FastAPI server + local PostgreSQL on
`127.0.0.1:59115` with no AI provider configured; "public" means an authorised hosted URL (none
was available).

Status keys: **PASS**, **FAIL**, **BLOCKED** (cannot run without missing external credential or
service), **UNTESTED** (implemented but not exercised).

## Commands executed and actual results

| Command | Result |
| --- | --- |
| `cd backend && python -m pytest -q` | `84 passed in 113.99s` |
| `cd backend && python -m pytest tests/test_repair_features.py -q` | `6 passed` (also run during development) |
| `cd frontend && npm test` | `Test Files 2 passed (2) · Tests 19 passed (19)` |
| `cd frontend && npm run build` | `tsc --noEmit` OK, `vite build` OK, `[sw-precache] 15 entries, version d87d4df67023` |
| `python scripts/load_test.py --base http://127.0.0.1:8011 --clients 50 --target-balls 25 --json-out reports/load_report.json --reconnect-out reports/reconnect_report.json` (server started with `PORT=8011 BALL_INTERVAL=0.25`) | `RESULT: PASS` (exit 0); see below |
| `python -m compileall -q app && python -c "import app.push, app.routes"` | `COMPILE_OK` |
| `python scripts/gen_vapid_keys.py` | Not run with real keys committed (script present; tested via `pywebpush` install) |

### Load test — live fan-out (`reports/load_report.json`)

- 50 clients connected through the shared window; window `start_seq=7353`, `end_seq=7377`
  (25 balls ≥ 20 required), expected deliveries 1250, observed 1250, every client's ordered set
  equals the 25 persisted PostgreSQL sequences, 0 duplicates, 0 gaps, 0 order errors, no worker
  loss, every client got first and last event.
- Latency (client receive time at `ws.recv()` return minus server `published_at` stamped in
  `game.py` immediately before in-process publish, UTC ms precision): samples 1250, **p50 11.8 ms,
  p95 20.9 ms, max 254.3 ms, 0 samples over 1 s**. Client span 5.742 s.
- Clock skew: same host (localhost). HTTP `Date`-header estimate `+329 ms` (Date has 1 s
  resolution); recorded in the report as `clock_skew_estimate_ms`.
- Earlier failure found and fixed during this pass: a non-writer instance (an old server holding
  the PostgreSQL advisory lock) served `/ws` with an empty hub and no replay; the load test
  correctly failed `no_latency_samples` until the stale writer was stopped. The test also caught
  that `asyncio.wait_for(ws.recv(), 0.2)` timeouts below the ball interval lost messages; timeouts
  were raised to 1.0 s.

### Load test — reconnect replay (`reports/reconnect_report.json`)

- 10 clients, dropped long enough to miss 4 balls (`missed_balls_observed=4`), each reconnected
  with `since=<last applied seq>`.
- 40 replay messages arrived before `replay_complete`, in order with no gaps; 40 live messages
  followed; per client `replay_first = dropped_at + 1` and `live_first = replay_last + 1`;
  combined sequences are contiguous and all present in persisted PostgreSQL.
- Replay was **not** counted as live latency: post-replay live latency samples 40, p50 1.9 ms,
  p95 11.5 ms, max 11.5 ms, 0 over 1 s. `pass=true`, `failures=[]`.

### Browser checks (preview Chromium, `http://127.0.0.1:8000`, real local backend, no AI provider)

- Home 390×844: header 56.7 px, hero 325.3 px, score 46 px, highlights heading top 414 px, first
  recap card top 468 px (visible before scrolling), card width 222 px, 8 cards + "View all",
  document scroll width 384 px (no horizontal overflow), bottom nav visible, console errors 0.
- Home 1440×900: main 1200 px, hero 400 px, card 264 px, 4 cards fully in view + 5th peeking,
  2 keyboard-accessible arrow buttons, no overflow.
- Recap `/match/demo/highlights/29` (direct URL): heading, result "Mumbai Blues won by 8 runs",
  innings 194/5 and 186/4, top batter Rohan Shah 68 (56), best bowling Kabir Sen 1/5, three
  expandable `<details>` moments, over chart `role="img"`, text-equivalent `<details>`, "Back to
  live" present; 390 px scroll width 384 px, 1440 px 1434 px; console errors 0.
- Live 390px: all five tabs fit exactly in a 355 px tablist (71 px each, `scrollWidth ==
  clientWidth`), sticky score strip present, summary cards labelled "Key facts" (no fake AI
  badge), "Ask the Match" entry present.
- Chat 390px: logged-in fan "Demo Fan" saw "2 online", empty state, sticky composer; posted
  "Great over!" with no provider → 503 fail-closed notice "Chat moderation is currently offline
  because no moderation provider is configured", draft kept, 0 messages added.
- Ask 390px: sheet opened with suggested questions; "Who is the top scorer?" returned
  "Dev Mehta is the top scorer with 65 runs from 41 balls. (7 fours, 1 six, SR 158.5.)
  (current innings)", badge "Verified match data", "Answered for cycle 30 · innings 2", follow-up
  chips and sticky composer visible; voice mic visible (Chromium supports SpeechRecognition).
- PWA: `navigator.serviceWorker.ready` active at `/sw.js`; cache `krikbuzz-shell-d87d4df67023`
  contained `/index.html`, `/manifest.webmanifest`, `/favicon.svg`, `/art/stadium-night.svg`,
  `/icons/icon.svg`, hashed `index-3vJ9DVJZ.js`, `index-DTI9FNvo.css` and the Inter `.woff2`
  files. No private/chat endpoints present in the cache.

## Requirement matrix

| Item | Requirement (repair doc) | Result | Evidence / notes |
| --- | --- | --- | --- |
| **M1** | Health + auth contracts (`/api/health` exactly `{"status":"ok"}`, JWT auth, admin seeding) | **PASS (local)** | `test_api.py` + `test_repair_features.py::test_admin_ai_status_probe_and_openai_compat`; browser login as fan succeeded and header showed "Demo Fan". |
| **M2** | Live match, balls, native WS reconnect/live, snapshot, contracts | **PASS (local)** | 84 backend tests incl. `test_ws.py`; load test 50 clients 1250/1250 ordered deliveries; reconnect test 40 replay + 40 live. |
| **M3** | Predictions (points only) + leaderboard, accuracy excludes void | **PASS (local)** | Existing backend tests + vitest `predictionStateInfo`; UI unchanged in this pass except layout. Not replayed end-to-end in browser this pass. |
| **M4** | Fan Chat: validation, 5/10 s pre-AI limit, 429+Retry-After, 422 blocklist, 503 fail-closed, stable ids + public `user_id` in history/REST/WS, merge by id, drafts/retry, reconcile before resend | **PASS (local + mocked)** for contracts/UI; **BLOCKED** for live provider moderation | `test_chat.py`, `test_repair_features.py::test_chat_ws_broadcast_includes_public_user_id`; browser 503 state verified with draft kept. No AI credentials in environment → live "Great over!" posting cannot pass moderation here. |
| **M5** | Ask the Match: exact `{"answer"}`, 3 headers, rule-first + validated LLM intent/innings/roster, snapshot after classification (REPEATABLE READ READ ONLY), no generated SQL, tie/no-wicket/no-over/unsupported/provider-failure distinct, innings scope, pronoun follow-ups, late-cycle guard, admin AI status/probe, OpenAI-compat adapter | **PASS (local + mocked)**; **BLOCKED** for live LLM intent | `test_ask.py` (13+) and `test_repair_features.py` (follow-ups, scope, tie, wide vs tie, admin probe, OpenAI-compat URL derivation); browser Ask answer verified. Live LLM intent and probe against a real provider need credentials. |
| **M6** | Commentary grounded + labelled; G2 innings summaries phrased/validated/stored once/exposed history+WS | **PASS (local facts + mocked AI)**; **BLOCKED** for live AI phrasing | `test_ai.py`, `test_repair_features.py` (summaries present, `phrased_by` in facts/ai/fallback); UI shows "Key facts" vs "AI-phrased". |
| **M7** | Load test with barrier, shared window, per-client sets vs persisted, fail conditions, p50/p95/max, reconnect replay test | **PASS (local)**; **UNTESTED (public URL)** | `reports/load_report.json`, `reports/reconnect_report.json`, `reports/load_run.log`; both scenarios `pass=true`. No hosted URL available. |
| **G1** | Redis two-instance mode with elected simulator, shared limits/pub-sub | **BLOCKED** | No Redis service available. Single-instance baseline kept stable; `REDIS_URL` is reserved and unused. |
| **G2** | Innings summary phrasing grounded and labelled | **PASS (local + mocked)** | Facts stored once per cycle+innings; model phrasing validated (`validate_highlight_claim`/`phrase_highlights`) and published with `phrased_by:"ai"` only when valid; otherwise `fallback`. Recap displays stored summaries truthfully. |
| Bonus | Offline scorecard PWA (manifest, icons, SW install, versioned precache of hashed JS/CSS, offline last public scorecard with timestamp/stale label, private paths never cached) | **PASS** for SW/precache/local cache code; **UNTESTED** for full offline hard reload | Browser confirmed active SW and 15-entry hashed precache; Scorecard panel Cache Storage read/write code built; full airplane-mode reload not executed. |
| Bonus | Voice Ask (mic only if supported, explicit tap, permission refusal, stop on close, review text before send, keyboard stays usable) | **PASS** for visibility/implementation (mic shown in Chromium, transcript goes to input, close stops recognition, error handling present); **UNTESTED** for real speech recognition | No microphone/speech service exercised in headless preview. |
| Bonus | Wicket Web Push (opt-in/out under Profile, SW push handling, subscription storage/removal, server-only keys, dedupe per subscription+match/seq, expire 404/410, deep link, no prompt on launch) | **PASS (local + mocked delivery)**; **UNTESTED** for actual background push receipt | `test_repair_features.py::test_push_subscribe_dedupe_expire_and_unsubscribe` (201 upsert dedupe, 0 second claim, 410 removal cascade, unsubscribe, validation) with `pywebpush.webpush` mocked; real VAPID keys/endpoint not configured. |
| Phase 8 | Container reproducible (`HOST=0.0.0.0`, supplied `PORT`, 1 worker, `run.py`), persistent managed PostgreSQL, public host | **UNTESTED** Docker build; **BLOCKED** public deployment | Dockerfile updated; no Docker CLI, hosting or managed DB credentials on this machine. Local Postgres + `run.py` verified. |
| UI | Home redesign, snap rail, recaps, 5 tabs fit at 390, sticky composer/sheet, palette, truthful labels, before/after screenshots | **PASS (local browser at 390/1440)** | Metrics and screenshots above; `docs/screenshots/before/*` and `docs/screenshots/after/*`. Viewports 320/360/430/768/1024 were not individually screenshotted. |

## Known limitations / remaining blockers

1. **AI credentials** — set `GEMINI_API_KEY` + `GEMINI_MODEL` (or `GROQ_API_KEY` + `GROQ_MODEL`,
   or `LLM_BASE_URL` + `LLM_MODEL` with optional `LLM_API_KEY`), restart the backend, then check
   `GET /api/admin/ai/status` (admin token) and `POST /api/admin/ai/probe`, then send a real chat
   message and repeat the two-session chat test. Until then chat moderation returns 503 and
   commentary/summaries stay factual fallbacks.
2. **Docker / hosting** — build with `docker build -t krikbuzz-live .`, deploy single instance
   with persistent managed PostgreSQL and secrets; then run the load test against the public
   `wss://` URL.
3. **G1 Redis** — needs a real Redis instance plus dual-instance harness; not enabled.
4. **Web Push** — generate VAPID keys (`python scripts/gen_vapid_keys.py`), set them in `.env`,
   subscribe from Profile in a real browser and confirm a background notification and deep link.
5. **Full offline reload / real speech recognition** — manual device verification still needed.
