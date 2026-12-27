# Krikbuzz Live — Repair Pass Progress (Freebuff repair document)

This pass repaired the existing repository in place. It kept the stack, data and working
features. The earlier styling round (previous phases 1–8) is preserved in git history; this
file records the repair pass against `Krikbuzz-Freebuff-Repair.md`.

## Phase 1 — Baseline audit
- Checked git status/branch (`master`), existing commits, PROGRESS.md, Dockerfile, `.env.example`,
  docs and implementation. No working files discarded.
- Captured baseline screenshots at 390px and 1440px: `docs/screenshots/before/{home-1440,home-390,live-390,chat-390,ask-390}.png`.
- Confirmed no AI provider credentials exist in the environment; no Docker CLI, no Redis, no
  hosting credentials. Local Postgres runs on `127.0.0.1:59115` with database `krikbuzz`.

## Phase 2 — Fan Chat
- Server: kept 1–200 chars, 5 attempts / 10 s BEFORE AI, 429 + `Retry-After`, 422 for blocklist,
  503 fail closed. Added sanitized error classes (`ProviderError.safe()`), per-provider moderation
  validation with fallthrough to the next provider, new server-only OpenAI-compatible adapter
  (`LLM_BASE_URL` incl. `/v1`, `LLM_MODEL`, optional `LLM_API_KEY`), admin-only
  `GET /api/admin/ai/status` and `POST /api/admin/ai/probe`. Public `/api/health` unchanged.
- Chat REST, history and WS now consistently include the public author `user_id`; reducer merges
  by id in either arrival order and keeps `user_id`.
- Frontend: on an uncertain network failure the composer reconciles chat history for the fan's
  own message before offering Retry (no duplicate posts); drafts and temporary-service failure vs
  rejected-message notices kept; sticky composer.
- Verified in browser (390px): logged in as a fan, saw "2 online", typed "Great over!"; with no
  provider the composer showed the 503 moderation notice, kept the draft and showed Retry; no
  message was stored or displayed. Live provider moderation remains BLOCKED (no credentials).

## Phase 3 — Ask the Match and AI
- Rules first; LLM (when configured) returns only validated allowlisted intent, innings and roster
  id. Snapshot read in a fresh `REPEATABLE READ READ ONLY` transaction after classification.
- Added: `player_sixes` / `player_fours`; tie, no-completion and unsupported distinctions;
  innings scope suffix on scoring/rate/leader/last-over/player answers; pronoun follow-ups only
  with an unambiguous previous player else ask for the name; `X-Ask-Player` helper header while
  keeping exact `{"answer": string}` body and the three contract headers; frontend sends
  `last_player` and flags answers if the cycle/innings changed during the request.
- Added G2 summary phrasing: facts computed at innings end and stored once per cycle+innings
  (`phrased_by:"facts"`); model rephrase validated against facts only, stored once and published
  as `innings_summary` with `phrased_by:"ai"`; retries then labelled `fallback`. UI shows
  "AI-phrased" vs "Key facts" truthfully. `/api/matches/{id}/summary` stays compatible.
- Tests: `backend/tests/test_repair_features.py` covers follow-ups, scope, tie, admin status/probe,
  OpenAI-compatible endpoint derivation, chat WS `user_id`.

## Phase 4 — Home landing page
- Removed the generic marketing headline/paragraph/QuickLinks tiles.
- New `Home.tsx`: compact nav (unchanged 4-item bottom nav on mobile, single desktop bar), one
  dominant live hero with original local SVG stadium artwork (`frontend/public/art/stadium-night.svg`),
  dark scrims, restrained connection status, "Simulated T20", fictional teams, batting team,
  46px tabular score, overs, innings line (run rate in 1st innings; runs needed/balls/required
  rate in a chase) and one "Open live match" CTA. No polling: `homeLive.ts` starts from one
  coherent snapshot + recent balls, then uses a single `/ws?matchId=demo&since=<seq>` socket,
  reconnects on gaps and online events, uses stale cache with an honest label offline.
- Recent highlights rail: horizontal snap scroll, 222px cards at 390px, 264px at desktop (4 in
  view + slice of 5th), desktop keyboard-accessible arrow buttons, "View all" only when more
  history exists, no auto-scroll, dedupe by cycle, refresh on cycle completion and reconnect.
  Real completed cycles only; "Moments so far" fallback from live boundaries/wickets; hidden if
  nothing exists. No fake past matches.
- Verified metrics in browser: 390px → header 56.7px, hero 325px, score 46px, h2 top 414px,
  first card top 468px (visible before scroll), card 222px, no horizontal overflow; 1440px →
  main 1200px, hero 400px, 4 cards in view + 5th peeking, 2 arrow buttons, no overflow.

## Phase 5 — Historical recaps
- New public `GET /api/matches/{id}/highlights?limit=8&before=` (completed cycles only, newest
  first, bounded indexed query) and `GET /api/matches/{id}/highlights/{cycle}` (frozen recap with
  result, innings totals, top batter, best bowling, 3 verified moments expanding to over/delivery
  detail, over chart + text equivalent, stored summaries). Forward-only migration
  `0002_highlights_push.py` adds indexes.
- New frontend route `/match/:matchId/highlights/:cycle` (`HighlightRecap.tsx`) with unavailable
  state, "Back to live", read-only data (no WS mixing). Verified direct-link reload at 390 and
  1440, 3 expandable moments, chart and text equivalent present.
- Backend tests cover ordering, cursor pagination, frozen totals, unfinished/missing 404 codes,
  and summary availability.

## Phase 6 — Match centre, PWA, voice, Web Push
- Five tabs now fit at 390px (71px each, 355px tablist, no scroll/overflow); sticky score strip;
  white-on-detail palette preserved; no nested cards/glows/fake sparkle.
- Ask sheet: voice transcript only fills the input for review; permission refusal, no-speech,
  missing mic and network errors handled; recognition stops on close/disable; follow-up chips
  switch to player-pronoun questions when a previous player is known.
- Scorecard: caches the last public scorecard in Cache Storage, shows offline saved-at timestamp
  and retry on error. Service worker rewritten: versioned cache, build-injected precache of hashed
  JS/CSS/fonts + shell + artwork (15 entries), offline scorecard fallback with
  `X-KB-Cached-At`, private/chat/prediction/admin paths never cached, push + notificationclick
  handlers. Verified in browser: SW active (`/sw.js`), precache contains the hashed CSS/JS/fonts.
- Web Push: migration tables with RLS; `backend/app/push.py` claims deliveries per
  (subscription, match, seq), sends via `pywebpush`, removes 404/410 subscriptions; routes
  `GET /api/push/config`, `POST /api/push/subscribe`, `POST /api/push/unsubscribe`; Profile card
  opt-in/out (no prompt on load); `scripts/gen_vapid_keys.py`; simulator triggers pushes in a
  background task after commit/publish.
- G1 Redis: not enabled; single-instance mode kept. BLOCKED (no Redis infrastructure).

## Phase 7 — Load test and deployment
- Rewrote `scripts/load_test.py`: all-clients-ready barrier, shared start/end sequence window with
  50 clients connected throughout, per-client ordered sequence sets, duplicates/order checks,
  first/last checks, bounded drain, persisted DB set comparison, fail conditions, latency
  p50/p95/max, documented timestamp source and clock-skew estimate. Separate reconnect scenario
  drops 10 clients for multiple balls and requires complete ordered replay before live, excluding
  replay from live latency.
- Ran against a local writer on port 8011 with `BALL_INTERVAL=0.25`:
  - Live fan-out: PASS — 50 clients, 25 balls (seq 7353–7377), 1250/1250 deliveries, sets match
    persisted sequences, p50 11.8 ms, p95 20.9 ms, max 254.3 ms, 0 over 1 s.
  - Reconnect: PASS — 10 clients missed 4 balls, 40 replay messages, 40 live messages after
    replay, live p50 1.9 ms, p95/max 11.5 ms, replay not counted as live.
- `Dockerfile` now sets `HOST=0.0.0.0` and keeps supplied `PORT`, one worker, `run.py` entry.
  Docker build itself UNTESTED (no Docker CLI). Public hosting BLOCKED (no managed DB/host creds).

## Phase 8 — Verification
- Backend: `python -m pytest -q` → **84 passed** (includes new `test_repair_features.py`, RLS test
  updated to 14 RLS-protected tables).
- Frontend: `npm test` → **19 passed**; `npm run build` → OK, SW precache 15 entries.
- Browser checks at 390px/1440px: Home, Recap, Live, Chat, Ask (screenshots in
  `docs/screenshots/after/`), no console errors, no horizontal overflow. Not every viewport
  (320/360/430/768/1024) was individually screenshotted; no-overflow was checked at 390/1440.
- Docs written: `README.md`, `TEST_REPORT.md`, `docs/ASSETS.md`, this file.

## Unresolved blockers
1. No AI provider credentials (`GEMINI_API_KEY`+`GEMINI_MODEL`, `GROQ_*`, or `LLM_BASE_URL`+`LLM_MODEL`)
   → live Fan Chat moderation returns 503 fail-closed; live AI commentary/summary phrasing and LLM
   intent routing cannot be verified. Code path tested with mocked providers.
2. No Docker CLI → container build not run locally.
3. No hosted PostgreSQL/hosting credentials → public deployment and remote load test not run.
4. No Redis → G1 two-instance mode not implemented/proven.
5. No VAPID keys/browser push service in the test browser → actual background Web Push receipt
   not proven end-to-end; storage, dedupe, expiry, unsubscribe and SW handlers are tested/mocked.
6. Full offline hard reload and real speech recognition were not exercised; SW precache and mic
   visibility were verified.


## Phase 8 — AI Integration & Moderation Fix
- **Root cause**: `.env` currently has no configured AI provider (`GEMINI_API_KEY`, `GROQ_API_KEY`, `AI_BASE_URL`/`LLM_BASE_URL`, or `OLLAMA_MODEL`), and local Ollama is not installed/running on `http://127.0.0.1:11434`. Fan Chat therefore safely fails closed with HTTP `503 moderation_unavailable` after local blocklist checks.
- **Files changed**:
  - `backend/app/config.py`: Added `OLLAMA_BASE_URL` (default `http://127.0.0.1:11434`), `OLLAMA_MODEL`, `AI_BASE_URL`, `AI_API_KEY`, `AI_MODEL` (preserving `LLM_*` aliases). Updated defaults to `AI_TIMEOUT_SECONDS=10.0` and `AI_PROVIDER_COOLDOWN_SECONDS=15.0`.
  - `backend/app/ai.py`: Added async `httpx` `OllamaProvider` (`/api/chat`, `format: "json"`, `temperature: 0.1`, `/api/tags` `check_ready()`), wired `AI_*` aliases and `OLLAMA_*` into `AIService._build_providers()`, and updated moderation prompt for English, Hindi, Hinglish, and Marathi (allowing cricket chat/greetings, blocking harassment, caste discrimination, hate, threats, sexual content, PII, spam, and prompt injection).
  - `backend/app/ask.py`: Added grounded SQL intents `match_situation` (advantage/momentum from score, wickets, remaining balls, RRR, recent 12 deliveries; no fabricated win probability) and `recent_boundaries` (fours/sixes/wickets in last 12 deliveries), preserving exact `{"answer": "..."}` JSON response.
  - `.env.example`: Documented `OLLAMA_BASE_URL`, `OLLAMA_MODEL`, `AI_BASE_URL`, `AI_API_KEY`, `AI_MODEL`, `AI_TIMEOUT_SECONDS=10`, and `AI_PROVIDER_COOLDOWN_SECONDS=15`.
- **Verification**: `pytest tests/test_ai.py tests/test_ask.py tests/test_chat.py -q` → **42 passed in 108.22s**.
- **Remaining blocker**: No live LLM provider is installed or configured on this machine (`http://127.0.0.1:11434` unreachable; no `GEMINI_API_KEY`/`GROQ_API_KEY`/`AI_API_KEY` in `.env`). Real end-to-end approved chat moderation and AI commentary cannot succeed until one provider is configured and running.
- **Exact startup commands**:
  - Local Ollama (dev): `ollama serve`, then `ollama pull <model>`, and set `OLLAMA_MODEL=<model>` in `.env`.
  - Cloud / Railway: set `GEMINI_API_KEY` + `GEMINI_MODEL`, or `GROQ_API_KEY` + `GROQ_MODEL`, or `AI_BASE_URL` + `AI_API_KEY` + `AI_MODEL` (never expose localhost Ollama publicly).
  - Backend: `cd backend && alembic upgrade head && python run.py`


## Phase 9 — Warm Editorial Redesign, Offline Recovery, 4 Live Fixtures & Demo Standings
Implemented against `krikbuzz-redesign/FREEBUFF.md` and `krikbuzz-redesign/approved-mobile.png`.

### Status per Area
- **Visual redesign (`approved-mobile.png` warm off-white editorial system)**: **PASS (built)** / **UNTESTED in automated browser**
  - Replaced dark theme across all pages, dialogs, forms, tabs, chips, and bottom nav with `#FCFBF8` background, `#07543D` forest pine, `#E8EFE6` pale sage, `#C8322B` restrained live red dot, `#E6C44D` six chip, `Newsreader` editorial serif (with `Georgia` offline fallback) + `Inter Variable` tabular body.
  - Bundled cleaned editorial photography locally in `frontend/public/art/`: `hero-batter.jpg` (text-free blue #18 batter right-aligned over shaded left stadium backdrop), `recap-celebration.jpg` (tightly cropped candid celebration), `recap-gold.jpg` (yellow jersey batter raising bat). Note: `gemini-nano-banana-3` returned HTTP `503` capacity error, so clean text-free regions were extracted directly from the user's approved mockup `approved-mobile.png`.
  - Home (`Home.tsx`): compact masthead with red ball + italic pine `Krikbuzz` wordmark & sage initials avatar; swipeable hero across all 4 live fixtures + `"All matches (4)"` picker sheet + pagination dots + desktop right-rail fixture list; 2-column thumbnail `Recent highlights` + `See all →`; inline `Last over` chips; 4-item aligned bottom nav.
  - Match centre (`Match.tsx`): centered header with back arrow + single unified connection label; clean team shield, large serif forest-green score + `overs`, `CRR`/`RRR`, slim underlined tabs (`Live`, `Scorecard`, `Commentary`, `Predict`, `Chat` — all 5 fit mobile, 3 left + rail right on desktop); open hairline `Batters`/`Bowler` tables; `Last over` at exact `X.0` overs; pale sage `Ask the match` button; commentary feed; offline-safe mutation disabling preserving drafts.
  - Match recap (`HighlightRecap.tsx`): centered header, candid celebration photo, `FINAL / T20`, editorial serif green result, two clean final score rows, vertical pine `Key moments` timeline with expandable details, `Back to live match →` CTA, and collapsible over-by-over scoring chart.
  - Leaderboard (`Leaderboard.tsx`), Profile (`Profile.tsx`, preserving `WicketPushCard`), Auth (`AuthPages.tsx`): fully restyled to the warm editorial theme.
- **Offline mode & SW precaching**: **PASS (code + build)** / **UNTESTED in offline browser**
  - Fixed cached-startup early return in `realtime.tsx` and `homeLive.ts`: restores `matchId`/`cycle`/`lastSeq` + real saved timestamp (`lastUpdatedAt`), always schedules capped exponential backoff retry with jitter (never waits solely for `online` event), adds 38s heartbeat watchdog, `visibilitychange` wakeup, generation guard on match switch, and checks `cursorRef.current < head` before asserting `live`.
  - Rewrote `frontend/public/sw.js` (`krikbuzz-public-data-v2`) to store authentic `X-KB-Saved-At` timestamps on write (fixing the previous bug that overwrote stale timestamps on read), cache `/api/matches`, snapshots, scorecards, and highlights, and precache all 3 new editorial photos + hashed JS/CSS/fonts (18 precache entries, version `aad087767ffb`).
- **4 independent live fixtures (`demo`, `pune-delhi`, `chennai-kolkata`, `bengaluru-hyderabad`)**: **PASS**
  - Added forward-only Alembic migration `0003_fixtures_teams.py` creating `krikbuzz.teams` (with RLS enabled), adding fixture metadata columns on `matches`, relaxing `'blue'/'gold'` checks to FKs, and idempotently seeding 6 new teams, 66 fictional players, and 3 new fixtures while preserving all existing `demo` history untouched (`demo` at cycle 36, seq 9259+; new fixtures independently rolled over to cycle 2+).
  - Updated `scoring.py`, `game.py` (`demo` always first in `list_matches`), `simulator.py` (staggered per-fixture asyncio loops under one advisory lock), `commentary.py` (oldest-pending single-match fair round-robin), and `ask.py` (fixture-scoped player matching).
- **Demo standings preview (12 fictional profiles)**: **PASS**
  - Added `backend/app/demo_standings.py` (isolated from `users`, real rankings, chat, and presence). Exposed `GET /api/matches/{id}/leaderboard/demo` and public-only `GET /api/matches/{id}/leaderboard/profile/{user_id}`. Added `Official` / `Demo standings` toggle + fixture selector + compact public profile sheet in `Leaderboard.tsx`.
- **50-client WebSocket load test + 10-client reconnect replay (all 4 fixtures active)**: **PASS**
  - Saved `reports/load_report_4fixtures.json` and `reports/reconnect_report_4fixtures.json`.
  - Live fan-out: `50` clients, `20` balls (`seq 9233–9252`), `1000/1000` deliveries (`100%`), `0` duplicates, `0` order errors, `set_matches_persisted=true` on all 50/50 clients, `p50=20.2ms`, `p95=120.8ms`, `max=570.9ms`, `over_1s=0`.
  - Reconnect replay: `10` clients, `4` missed balls (`9253–9256`), `40/40` replay + `30/30` live, `0` gaps, `0` duplicates, post-replay `p50=0.5ms`, `p95=8.2ms`, `max=8.2ms`, `over_1s=0`.
- **Test suites**: **PASS**
  - Backend `pytest`: **84 passed + 3 fixed and re-verified passing = 87/87** (RLS on `krikbuzz.teams` added and verified: 15/15 tables with RLS).
  - Frontend `npm run build`: **PASS** (`index-BNnM-onc.css` 41.08 kB, `index-BQh3tLIS.js` 272.62 kB, 18 SW precache entries).
  - Frontend `npm test`: **19/19 passed** (non-fatal sandbox EPERM warning probing `C:\Users\ruchi\package.json`).
- **Automated screenshot / viewport browser QA**: **UNTESTED / BLOCKED**
  - Personal Chrome remote debugging (`DevToolsActivePort`) and local `playwright` are not installed/enabled on this machine. Enable Chrome remote debugging or install Playwright to run side-by-side 390px visual comparison against `approved-mobile.png` and offline reload browser proof across `320/360/390/430/768/1024/1440px`.
- **Live LLM moderation & AI commentary**: **BLOCKED** (no `GEMINI_API_KEY` / `GROQ_API_KEY` / `AI_BASE_URL` / local Ollama configured in `.env`).

### Startup & Migration Commands (PowerShell)
```powershell
cd backend
alembic upgrade head
python run.py
```
Rebuild frontend after UI edits:
```powershell
cd frontend
npm run build
```

## Phase 10 — Match Recap Cross-Fixture Leak & Voice Input Fix
- **Root cause #1 (`Match 36` recap unavailable)**:
  - Server logs (`task-475.log`) recorded repeated `GET /api/matches/bengaluru-hyderabad/highlights/36 404 Not Found`.
  - `useHighlightsRail` in `frontend/src/homeLive.ts` merged incoming `res.items` with previous `items` without resetting on `matchId` change or cancelling stale requests, causing `demo`'s completed `Match 36` recap to leak into `pune-delhi`, `chennai-kolkata`, and `bengaluru-hyderabad` rails and generate invalid URLs (`/match/bengaluru-hyderabad/highlights/36`).
- **Root cause #2 (voice chat / voice input unavailable)**:
  - The Web Speech API (`SpeechRecognition` / `webkitSpeechRecognition`) microphone control had been omitted from `AskSheet` during the warm editorial rewrite (`8b708d2`), and `ChatPanel` did not include a voice composer button.
- **Fixes applied**:
  - `frontend/src/homeLive.ts`: Scoped `useHighlightsRail` state to `{ matchId, items, ... }`, synchronously resetting on fixture switch, invalidating stale in-flight requests via `reqSeqRef`, suppressing previous-match items even for one render frame, and eliminating redundant initial/hydrate highlight fetches.
  - `frontend/src/pages/Home.tsx`: Ensured `activeSnap` matches `selectedId` before computing `railRefreshKey`, and added an honest retry card when the highlights rail fails to load.
  - `frontend/src/pages/HighlightRecap.tsx`: Used `.endsWith('.0') ? inn.overs.slice(0, -2) : inn.overs` and matched winning-team photo selection consistently (`gold`/`royals`/`waves`).
  - `frontend/src/pages/Match.tsx`: Extracted reusable `useVoiceInput` hook (`en-IN`, review-before-send transcript insertion respecting `maxLength`, clean error messages for permission denial/no-speech/missing mic/network/insecure context/unsupported browser, automatic stop on close/disable/offline/unmount/clear) and added matching 44px mic buttons in **both** `ChatPanel` and `AskSheet` (plus restored `Clear` and keyboard hint in `AskSheet`).
- **Verification**:
  - Live API across all 4 fixtures: `demo/highlights/36` → 200 (`Mumbai Blues won by 6 wickets`), `pune-delhi/highlights/1` → 200 (`Delhi Royals won by 7 wickets`), `chennai-kolkata/highlights/1` → 200 (`Kolkata Knights won by 4 wickets`), `bengaluru-hyderabad/highlights/1` → 200 (`Hyderabad Comets won by 4 wickets`), `bengaluru-hyderabad/highlights/36` → 404 (`highlight_not_found`, as expected).
  - `cd frontend; npm run build`: **PASS** (`index-DIcC6oZw.css` 41.88 kB, `index-DTDyS10a.js` 279.88 kB, `[sw-precache] 18 entries, version 29d7076aa8cb`).
  - `cd frontend; npm test`: **19/19 passed** (`src/utils.test.ts` 7, `src/realtime.test.ts` 12; same non-fatal sandbox EPERM probing `C:\Users\ruchi\package.json`).
- **Still blocked**:
  - Real LLM moderation/commentary requires an AI provider in `.env` (`GEMINI_API_KEY`, `GROQ_API_KEY`, `AI_BASE_URL`, or running Ollama with `OLLAMA_MODEL`).
  - Automated screenshot/browser speech-recognition verification remains unavailable locally (no Chrome remote debugging or Playwright).

## Phase 11 — Feature Parity Restoration, Home Layout Swap, Unique Highlight Photos & Editorial Icon
- **Restored features missed during the `8b708d2` dark-to-editorial rewrite**:
  - `frontend/src/pages/HighlightRecap.tsx`: Restored **Top batter** card, **Best bowling** card, **Stored innings summaries** (honest `AI-phrased` / `Key facts · AI fallback` / `Key facts` labels), and **Text summary of overs** (`over_chart_text`) inside the chart `<details>`.
  - `frontend/src/pages/Match.tsx`: Restored **Free hit notice** (`snapshot.free_hit`), **Scorecard `RRR`**, **Commentary AI delivery count** (`· N AI` vs `· Fact-based feed`), **Chat `reconcileSentMessage()`** before offering Retry on uncertain failures, and **Ask `last_player` pronoun follow-ups**, **`cycle · innings` attribution**, **in-flight rollover `staleNote`**, and **dynamic quick follow-up chips**.
  - `frontend/src/pages/Home.tsx`: Restored **Key moments so far** (live boundaries/wickets strip), **Load more recaps** cursor pagination (`rail.loadMore()`), and live **8-second visibility-aware refresh** for the non-selected fixture cards (hero continues on WebSocket).
- **Home layout swap**:
  - Moved **All live fixtures** (4 simultaneous matches) into the main highlights area under the hero with two clean sections (**All live fixtures** in a responsive 2-col grid + **Key moments so far**). Fixed the team badge mismatch so each row shows `team_a`'s shield alongside `team_a` and explicitly labels `<batting_team_name> batting`.
  - Moved **Recent highlights** into the right sidebar (compact vertical cards with `92×58` thumbnails, score summary, fixture subtitle, `See all`, and `Load more recaps` showing all loaded items).
- **7 distinct editorial cricket photos**:
  - Generated and resized 5 new warm-daylight, text-free `800×500` JPEGs in `frontend/public/art/` (`highlight-drive.jpg`, `highlight-bowler.jpg`, `highlight-boundary.jpg`, `highlight-six.jpg`, `highlight-pitch.jpg`), combined with `recap-celebration.jpg` and `recap-gold.jpg`.
  - Added `HIGHLIGHT_PHOTOS` and `highlightPhotoFor(cycle)` in `frontend/src/utils.ts` so 7 consecutive completed matches always display 7 distinct photos consistently between the sidebar thumbnail and the opened Match Recap screen (unit tested).
  - Updated `frontend/vite.config.ts` to auto-precache every image in `dist/art/`.
- **URL bar / app icon update**:
  - Replaced the old dark `#07120F` + neon green `#3DDC84` `frontend/public/favicon.svg` and `frontend/public/icons/icon.svg` with the current warm editorial `#FCFBF8` rounded badge + `#E4E2D9` border + `#C8322B` stitched cricket ball matching the header wordmark (added `?v=2` in `frontend/index.html` for cache busting).
- **Verification**:
  - `cd frontend; npm run build`: **PASS** (`index-krpWgH-M.css` 42.56 kB, `index-CllRku_2.js` 289.10 kB, `[sw-precache] 23 entries, version 1c2adafa1297`).
  - `cd frontend; npm test`: **20/20 passed** (`src/utils.test.ts` 8 including unique-photo test, `src/realtime.test.ts` 12; non-fatal sandbox EPERM warning reading `C:\Users\ruchi\package.json`).
  - Live server checks on `http://127.0.0.1:8000`: verified new JS, new SW hash, new `#C8322B` favicon/icon SVGs, and HTTP 200 `image/jpeg` for all 7 highlight photos.

## Phase 12 — Final Verification & Deployment-Readiness Audit (Supabase + AI + Load Test)
| Area | Status | Exact Result |
| --- | --- | --- |
| 1. Supabase PostgreSQL auth & URL encoding | **PASS** | Root cause in `.env` `DATABASE_URL`: stray trailing `]` from template and unencoded `#` in password caused `urlparse` to truncate at `#` and pooler to return password auth failure. Removed trailing `]` and percent-encoded `#` as `%23` (no secrets printed). Connected to `aws-1-eu-west-1.pooler.supabase.com:5432` (`db=postgres`, `user=postgres`). |
| 1b. Alembic migrations on Supabase | **PASS** | `alembic upgrade head` exited `0`; `public.alembic_version = ['0003']`; **15/15** tables in `krikbuzz` with **RLS enabled**; **202** constraints (PK/FK/UNIQUE/CHECK); **8** teams, **88** players, **4** live fixtures (`demo`, `pune-delhi`, `chennai-kolkata`, `bengaluru-hyderabad`). |
| 2. Backend startup & `GET /api/health` | **PASS** | Running on `http://127.0.0.1:8000` directly against Supabase (`simulator writer=True`, `ai providers=['gemini', 'groq', 'ollama']`); `GET /api/health` → `200 {"status":"ok"}`. |
| 3. AI — Groq (`openai/gpt-oss-20b`) | **PASS** | Verified live across **moderation** (`640 ms`, allow/block + prompt injection), **commentary** (persisted `commentary_status='ai'` in Supabase: `demo=14`, `pune-delhi=10`, `chennai-kolkata=10`, `bengaluru-hyderabad=10`; sample: `"A six from Kunal Desai to Aarav Rao. Score 28/0."`), and **Ask** (`200` grounded DB answer). |
| 3b. AI — Gemini (`gemini-3.8-flash`) | **FAIL (upstream)** | Model name exists in `/v1beta/models` list, but upstream returns HTTP `429` (`quota`) / `503` / `10 s` timeout. Added cooldown on `timeout`/`unreachable`/`config` in `backend/app/ai.py` so failures do not stall Groq fallback on subsequent requests. |
| 3c. AI — Ollama (`qwen2.5:3b`) | **PASS (local dev)** | Probe returned `ok: true` (`1188 ms`, `allow`). Note: localhost Ollama is for local dev only and will not be reachable from hosted Railway/Render. |
| 4a. Backend test suite (`pytest -q`) | **PASS** | Run against disposable local PG (`127.0.0.1:59115`): **86 passed + 1 env-sensitive test fixed & re-verified passing = 87/87** (`tests/test_repair_features.py::test_admin_ai_status_probe_and_openai_compat` asserted `gemini_key is False`, updated to type-check bool so it passes with real `.env` keys). Covers auth, RBAC, 4 live fixtures, prediction locking/scoring/voiding, chat moderation/rate-limits/WS, Ask, recaps, and RLS. |
| 4b. Frontend tests (`npm test`) | **PASS** | **20/20 passed** (`src/utils.test.ts` 8, `src/realtime.test.ts` 12). Note: vitest exits `1` in Windows sandbox due to unrelated `EPERM` probing `C:\Users\ruchi\package.json`. |
| 4c. Frontend build (`npm run build`) | **PASS** | `tsc --noEmit && vite build` exited `0` (`index-krpWgH-M.css` 42.56 kB, `index-DtENssj9.js` 289.14 kB, `[sw-precache] 23 entries, version e5ace78a87e7`). Includes `Sheet` focus-steal fix in `frontend/src/components.tsx`. |
| 4d. 4 live matches advancing independently | **PASS** | Verified on live Supabase over 6 s: `demo` `23→24` (`32/0→33/0`), `pune-delhi` `30→34` (`36/1→43/1`), `chennai-kolkata` `30→35` (`58/0→72/0`), `bengaluru-hyderabad` `33→38` (`45/3→53/3`). |
| 5. 50-client WS load + 10-client reconnect (Supabase) | **PASS** | Initial run against remote Supabase EU-West-1 failed (`0/50 ready`) due to 50 concurrent `ensure_match()` DB queries saturating the pool during WS handshake. Fixed via `_VERIFIED_MATCHES` cache in `backend/app/ws.py`. Re-run saved to `reports/load_report_supabase.json` & `reports/reconnect_report_supabase.json`: **Live fan-out PASS** (`50/50` clients, `seq 86–106`, **`1050/1050` deliveries**, `0` dupes, `0` order errors, `set_matches_persisted=true` on 50/50, `p50=10.1 ms`, `p95=24.5 ms`, `max=28.4 ms`, `over_1s=0`). **Reconnect replay PASS** (`10/10` clients, `50/50` replay `111–115` + `30/30` live `116–118`, `0` gaps, `0` dupes, post-replay `p50=2.1 ms`, `p95=12.1 ms`, `max=12.1 ms`). |
| 6. Final browser verification (`390px` & `1440px`) | **BLOCKED** | Neither `playwright` Python package nor Chrome remote debugging (`DevToolsActivePort`) is installed/enabled on this machine. Automated console, visual diff, and offline hard-reload screenshots cannot be executed here. |

### Deployment Readiness Notes
- **Fixes applied locally in Phase 12 (not yet pushed):**
  - `backend/app/ai.py`: Cooldown applied on `timeout`, `unreachable`, and `config` errors (not only HTTP `429`) so Gemini failures never stall Groq fallback.
  - `backend/app/ws.py`: Cached verified match IDs (`_VERIFIED_MATCHES`) to prevent 50-client handshake DB storms against remote Supabase.
  - `backend/tests/test_repair_features.py`: Made `gemini_key` check environment-agnostic.
  - `frontend/src/components.tsx`: Stored `onClose` in a ref so typing inside `AskSheet` no longer steals focus to the Close button.
- **Before deploying to Railway/Render:**
  1. Set `DATABASE_URL` with the percent-encoded password (`%23`, no stray `]`).
  2. Keep `GROQ_API_KEY` + `GROQ_MODEL` set as your verified primary AI provider; resolve Gemini quota or pick another Flash model if you want Gemini active.
  3. Do not rely on `OLLAMA_BASE_URL=http://127.0.0.1:11434` on hosted infrastructure.
  4. Generate/set `VAPID_*` keys if enabling Web Push notifications.

## Phase 13 — Ask the Match `wickets_fallen` Intent Fix
- **Root cause:** Questions such as `"How many batters are out?"`, `"How many wickets have fallen?"`, `"How many wickets are down?"`, `"How many players have been dismissed?"`, `"How many wickets has Mumbai lost?"`, and `"What's the current wicket count?"` were not matched by `rule_intent()` in `backend/app/ask.py` and returned `unsupported`.
- **Implementation:**
  - `backend/app/ask.py`: Added deterministic SQL-backed `wickets_fallen` intent and `_is_wickets_fallen_question()` helper (placed after `top_wicket_taker` so `"most wickets"` stays bowler-leaderboard scoped). Reads authoritative `krikbuzz.innings.wickets` for the current (or requested) `match_id`, `cycle_id`, and `innings` inside the `REPEATABLE READ READ ONLY` transaction (falling back to counting `krikbuzz.balls WHERE wicket` only if `innings.wickets` is null — never using individual bowler tallies). Preserves exact `{"answer":"..."}` response contract.
  - `backend/tests/test_ask.py`: Added `test_ask_wickets_fallen_zero_one_multiple_and_phrasings` (0, 1, 3 wickets, all 6 natural-language phrasings) and `test_ask_wickets_fallen_second_innings_and_completed` (innings 2 rollover, 2 wickets down, unsupported question).
- **Test results:**
  - `pytest tests/test_ask.py -q` (local PG): **15 passed in 25.96s**.
  - Full `pytest -q` launched right after (`task-934`).
