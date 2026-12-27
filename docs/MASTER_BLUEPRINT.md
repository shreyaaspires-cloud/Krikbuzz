# Krikbuzz Live: FINAL master implementation blueprint

Deadline: 27 Dec 2026 (confirm exact time on the portal). The organiser's problem statement wins over this file.

## 1. Stack and deployment
- Frontend: React + TypeScript + Vite + Tailwind.
- Backend: Python 3.12 FastAPI, SQLAlchemy async + psycopg 3, Alembic (0001 = docs/schema.sql), native WebSockets (no Socket.IO).
- DB: Supabase Postgres. Auth: Argon2id + JWT HS256.
- ONE public URL: a multi-stage Dockerfile builds the frontend and FastAPI serves it. /api/*, /ws and the SPA share one origin. SPA fallback must never swallow /api or /ws.
- Host: one Railway web service, 1 worker, 1 instance, same region as the DB (Singapore). Disable sleeping where supported; verify continuous operation on the public URL.
- Single-instance baseline; optional Redis only after mandatory tests. Private schema, RLS and restricted backend DB role. Durable pending commentary rows act as work queue.

## 2. Required contract (exact paths)
| Route | Auth | Notes |
|---|---|---|
| GET /api/health | none | exactly {"status":"ok"} |
| POST /api/auth/signup {email,password,name} | none | {token,user}; role always fan |
| POST /api/auth/login {email,password} | none | {token,user}; 401 on bad credentials |
| GET /api/matches | none | {matches:[...]}, includes id "demo" |
| GET /api/matches/:id/balls?since=<seq> | none | {balls:[...]}, every ball after seq, ascending |
| WS /ws?matchId=&since= | none | flat ball messages, type "ball", integer seq |
| POST /api/matches/:id/predictions {innings,over,bucket} | fan | bucket 0-5, 6-10, 11+ |
| GET /api/matches/:id/leaderboard | none | {leaderboard:[...]} |
| POST /api/matches/:id/chat {text} | fan | 422 abusive, 429 rate limit |
| POST /api/matches/:id/ask {question} | fan | {answer} |
| POST /api/matches/:id/simulate | admin | 401 no token, 403 fan |

Additive: GET /api/matches/:id (snapshot), /scorecard, /recent?limit=, /chat?limit=, /predictions/me.
Errors: {"detail":{"code","message"}}. Admin is seeded at startup from ADMIN_EMAIL and ADMIN_PASSWORD.

## 3. Cricket engine
- Fictional T20: Mumbai Blues v Coastal Gold, 11 players each, 20 overs, 10 wickets, chase, then a new cycle. No real players or flags.
- Outcomes (weights): dot 25, 1 32, 2 10, 3 2, 4 13, 6 7, wide 5, no-ball 2, wicket 4. Baseline supports wides, no-balls, bowled/caught/lbw and free hits (suppress wickets on free hits; carry free hit through illegal deliveries). Byes, leg byes and run-outs are deferred extensions, not mandatory. Rotate strike on odd bat runs and over end; bowlers max four overs, no consecutive overs.
- One ball every 2.5 s, forever, including across innings and cycles.
- seq increases for every delivery and never resets. Restart resumes from the DB.
- Wides and no-balls add 1 run, do not count as legal balls. Overs display = legal//6 . legal%6. Run rate = 6*runs/legal.
- Pure engine function (state + random source -> new state + event), separate from persistence.
- One transaction per ball: ball, innings state, over state, prediction settlement. Publish only after commit.

## 4. Realtime
- One asyncio lock per match shared by simulator, admin simulate, predictions and WS registration.
- Join: under lock read last seq H and register a bounded queue; release; send balls since < seq <= H; send {type:"replay_complete",lastSeq:H}; drain queue; stream live.
- since omitted = live only; initial UI obtains snapshot and connects with its last_seq. since=0 = full history.
- Serve replay from an in-memory ring buffer (last 500 balls); older from DB in chunks of 500.
- One writer task per socket. Slow client: close 1013; it reconnects with its last seq. Heartbeat every 15 s.
- Client: ignore seq <= last; on a gap reconnect from last; backoff 0.5 s to 10 s with jitter; show Reconnecting, Catching up, Live.
- Other message types (commentary, chat, leaderboard, match_state, innings_summary, presence) never advance the cursor.
- gzip REST responses. Do not delete balls or reset sequences during evaluation. Monitor storage and document retention only as a future policy.

## 5. Predictions
- Fans predict the next over (the one after the over in progress). Server sends predictionTarget {innings,over}.
- Locks on the first delivery of that over, even a wide. Unique per user, cycle, innings, over. Duplicate or locked: 409.
- 10 exact, 3 adjacent bucket, else 0. Over runs include extras. Incomplete over = void.
- Free points only, no money or prizes.

## 6. AI
Providers behind one interface, models set by env vars: Gemini primary, optional configured Groq fallback. Never hardcode a model name. Timeouts 4 s. On 429, cool that provider down and use the other.

Commentary (free quotas cannot cover one call per ball):
- Each ball is published at once with a deterministic line, commentaryStatus "pending".
- A background task batches un-commented balls every COMMENTARY_BATCH_SECONDS=12 into ONE call returning one line per seq.
- Input is ball data only: batter, bowler, kind, runs, wicket, score. The model writes text with placeholders {batter} {bowler} {score}; the server fills them.
- Reject a line containing any digit before placeholder substitution, any unknown name, or a shot direction/length ("long-on", "covers", "yorker"). Valid line: status "ai"; else "fallback".
- Process pending commentary even without viewers; bounded batches, quota-aware backoff and durable retry. Never claim fallback is AI.
- Priority: moderation > ask > commentary.

Ask the match:
- Match common questions by rules first; else the LLM returns only an intent from an allowlist. It never returns numbers.
- Intents: top scorer, top wicket taker, score, run rate, required rate, sixes, fours, last over, player stats, unsupported.
- Numbers come from SQL; the server renders the sentence. Unsupported: say so, supported:false.
- Rate limit 10 per minute.

Chat:
- 1 to 200 characters, plain text. 5 attempts per rolling 10 s per user, checked BEFORE moderation; 6th is 429 with Retry-After.
- Local blocklist (English + Hinglish) then LLM moderation. Abusive: 422, never stored or broadcast. Both providers down: 503.

G2: at innings end compute 3 highlights from SQL (top scorer, best bowler, biggest over); LLM phrases them under the same validator.

## 7. UI (follow docs/ui-reference.png for style, with these corrections)
Tokens: bg #07120F, card #101C19, accent green #3DDC84, AI purple #8B5CF6, wicket red #E5484D, muted text at least #A7B5B0.

- Visitors see the live match without logging in. No onboarding carousel. Login only when predicting, chatting or asking.
- Home: one live match card. Bottom nav: Home, Leaderboard, Profile.
- Match screen: compact score strip stays visible on every tab. Tabs: Live, Scorecard, Commentary, Predict, Chat. Ask is a button/sheet on Live.
- Ball chips, same everywhere: dot grey, 1-3 grey, 4 green, 6 purple, W red with letter W, wide "wd", no-ball "nb".
- "This over" shows only the current over. Ball labels run .1 to .6, never .0.
- Predict: target is always the NEXT over (at 14.2, over 15 is running, so offer over 16). Show locked, submitted, result (+10/+3/0) and void states.
- Scorecard: every batter who has batted, how out, bowler table, extras (wides, no-balls only). Totals must add up.
- Commentary: AI sparkle only on real AI lines.
- Chat: no image button; counter 0/200; rejection shown only to the sender; online count must be real.
- Leaderboard: single list with "You" highlighted. No "Overall" tab.
- Profile: initials avatar, points, predictions, accuracy from real data, history, logout. No dead items (no My Chats, Settings, bell, photo).
- States: skeleton, empty, error with retry, offline banner with stale score, reconnecting, 429 countdown.
- Extra screens: login, signup, 2nd innings target + required rate, innings summary card, result banner, admin "Simulate ball" button (admin only).
- Desktop >= 1024px: score + feed left, predict/leaderboard/chat right.
- Accessibility: 44px targets, visible focus, keyboard tabs, aria-live polite for score, never colour alone, reduced motion. No fake phone status bar.

## 8. Bonus
- PWA: installable, cached app shell and last scorecard, clearly marked stale offline. Never cache tokens or chat.
- Voice Ask: browser SpeechRecognition, mic hidden if unsupported.
- Later only: Redis fan-out, Web Push.

## 9. Tests and docs
- pytest: scoring (wide, no-ball, strike, all out, chase), auth/roles, prediction lock and duplicate, replay without gaps, rate limit, moderation, grounding. LLM mocked in tests only.
- scripts/load_test.py: 50 WS clients, order, gaps, p95 and max latency, reconnect.
- README: setup, env vars, architecture diagram, assumptions, limits. TEST_REPORT.md with real output only.

## 10. Walkthrough answers
- Missed balls: client sends last seq; server registers it and reads watermark H under one lock, replays up to H, then live.
- No invented stats: the model picks an intent or wording; numbers come from SQL.
- At 100k fans: one process fails first (sockets, memory, bandwidth). Fix: several WS nodes on Redis pub/sub, one simulator writer, DB or cache for replay, CDN for static files.

## 11. Canonical wire format and compatibility
The organizer's literal contract overrides all assumptions. Use snake_case for score and ball fields; the following is the canonical public event, also returned in REST balls. Serialize DB names explicitly, never leak ORM objects.
```json
{"type":"ball","seq":41,"cycle":1,"innings":1,"over":7,"ball":3,"label":"6.3","is_legal":true,"batter":"Aarav Rao","bowler":"Rohan Shah","runs_bat":4,"extras":0,"runs":4,"extra_type":null,"wicket":false,"wicket_type":null,"commentary":"Four runs for Aarav Rao.","commentary_status":"pending","score":{"runs":61,"wickets":2,"balls":39,"overs":"6.3","run_rate":9.38,"target":null},"created_at":"2026-12-25T12:00:00Z"}
```
- GET matches: {matches:[{id,title,team_a,team_b,status,score,last_seq,cycle,innings,predictionTarget}]}; GET match returns same snapshot plus scorecard or separate scorecard endpoint. predictionTarget is null when unavailable, otherwise {innings,over}. GET leaderboard returns {leaderboard:[{rank,user_id,name,points}],entries:[same rows]} for compatibility with both drafts; if official schema prohibits extra fields use its wrapper only. Signup/login return {token,user:{id,email,name,role}}. Never expose hash. Prediction/chat success 201 with persisted row; simulate accepts empty body and returns {ok:true}; ask returns exactly {answer:string}. GET balls returns all after cursor, ascending, no silent cap. Unknown match 404; invalid cursor 422; future cursor 409 or documented reset signal. Errors use {detail:{code,message}}. Duplicate email/prediction 409; missing/invalid JWT 401; wrong role 403.
- Additional routes: GET /api/me (profile, stats), GET /api/matches/:id/scorecard, /chat?limit=50, /predictions/me, /recent?limit=50, /summary. All use real stored data. Auth for private stats. No overall leaderboard unless implemented. Public WS read-only; mutations through authenticated REST. Other WS messages: commentary {type,ball_seq,text,status}; chat {type,id,name,text,at}; leaderboard {type,entries}; match_state {type,cycle,innings,predictionTarget}; innings_summary {type,cycle,innings,highlights}; replay_complete {type,lastSeq}; ping {type}. No other message advances ball cursor.

## 12. State, concurrency and scoring refinements
- Use SQLAlchemy async + psycopg 3 and Alembic; one migration path only. Schema SQL is a proposed initial migration, not executed. Use explicit schema qualification and a dedicated session connection for PostgreSQL advisory lock; session pooler, not transaction pooler, for this lock. The migration role owns tables; backend role receives only needed grants and explicit policies or trusted owner connection; never expose DB credentials to browser. Test RLS with anon/authenticated roles. Seed admin only from environment; never allow signup role escalation. JWT HS256 expiry, strong secret, verify issuer/audience if configured; check role in DB. Rate-limit login and signup; normalize email; validate password length and input sizes.
- Simulator uses monotonic deadlines every 2.5 seconds; no extra sleep at innings/cycle transitions. On startup acquire advisory lock, recover last committed state, resume. All mutations acquire match row FOR UPDATE; lock order match then over then predictions. Persist immutable ball snapshot, update innings/overs/match snapshot, settle predictions in same transaction; publish only after commit under local hub lock. No network/LLM calls under lock. Admin simulate triggers a serialized extra delivery without pausing/resetting always-live demo. Use no public pause control. Crash after commit before broadcast: hub detects sequence gap and backfills; clients reconnect from last applied seq. At 10th wicket don't allocate nonexistent batter. At chase success or 120 legal balls finish innings; tie is valid; next cycle starts with new innings and monotonically increasing seq. Preserve final score in event snapshot even when current match changes. Track free_hit in innings and bowler_id in overs; validate wicket_type in application. No-ball adds penalty and sets free hit; illegal deliveries retain free hit; next legal delivery consumes it. Wides not faced; no-ball faced in this simplified model. Bat runs credited to batter; extras to bowler. Scorecard derived from persisted events, including dismissed players and extras. Document simplified rules.
- Prediction target: at 14.2 offer over 16; at boundary before first delivery offer upcoming over 16 (if 15 overs completed); at start offer over 1. Create next open over row before accepting prediction; only one open and one started per innings. Reject stale cycle using server target and optional cycle guard (do not require extra request key). At first delivery, even illegal, close target. Settle exactly once when six legal balls reached; if innings ends mid-over void all pending predictions for unfinished/unplayed overs. 10 exact, 3 adjacent, 0 otherwise; void excluded from accuracy. Leaderboard cumulative across demo cycles, rank ties deterministically by points then user ID; label scope. Points are free, no prizes or money.
- WS join: register queue and capture committed watermark under same local lock as publish. Replay bounded by H, then drain queued events in seq order, dedupe. Queue overflow closes 1013; never block simulator. Heartbeat and reconnect jitter; refetch snapshot/chat/leaderboard/scorecard after replay without overwriting newer seq. Initial snapshot and recent balls must share a consistent cursor. 50 clients measure commit-to-receive max and p95; target every ball within 1s, not merely p95. Optional Redis: single DB-elected writer, publish committed seq to all nodes, each node catches up DB on gap or reconnect; periodic reconciliation handles last missed pubsub event. Distributed chat limiter uses DB user row lock and chat_attempts transaction, count rolling 10 seconds before inserting attempt; release before AI. Prune old attempts only, not balls.

## 13. AI reliability and security
- Gemini structured outputs: commentary batch [{seq,text}], validate exact unique seq set, length <=140, placeholder allowlist, reject unsupported names/numbers/directions; fill placeholders server-side. Prefer restricted template vocabulary to guarantee grounding. Pending rows recovered on restart, bounded retry/backoff, update status and publish commentary event. Every ball has immediate factual fallback; actual AI coverage measured and disclosed. Configure paid quota or optional fallback if free quota insufficient; no fake AI. Ask intent classifier returns enum plus validated player ID; parameterized queries scoped to current cycle/innings, deterministic answer, ties and missing data handled. Include partnership, extras, target, bowler figures in allowlist only if backed by queries. Ignore prompt injection; no arbitrary SQL or external facts. Moderation: authenticate, validate, rate limit attempts, local blocklist, LLM allow/block; fail closed with 503 if unavailable, never broadcast unapproved text. Treat all user text as untrusted; escape HTML, no dangerouslySetInnerHTML. Do not send emails or tokens to AI. Use timeout, bounded concurrency and separate priorities; moderation and Ask ahead of commentary. G2 summary three computed highlights, persisted, validated AI phrasing with fallback.

## 14. Delivery and acceptance gates
- Tonight Dec 25: scaffold, schema, auth, scoring, simulator, WS, deploy early. Dec 26: predictions, chat, AI, premium responsive UI, integration tests. Dec 27: public 50-client load test, bug fixes, documentation, submission before portal deadline (confirm time). No bonus work until M1–M7 pass. G2 first, then G1 if two-instance proof possible, then offline/voice, wicket push last. Do not claim any bonus without evidence.
- Monorepo frontend/, backend/, docs/, scripts/, Dockerfile, .env.example, README.md, TEST_REPORT.md. Backend modules config/db/models/auth/routes/scoring/simulator/hub/predictions/chat/ai. Frontend shared MatchProvider, typed API, reducer, reusable score strip, tabs and accessible states. Mobile 320/360/390/430; desktop two-column >=1024; Inter, tabular numbers, green accent, no excessive gradients, no fake phone chrome. Guest lands directly on live home. Login/signup, match live, scorecard, commentary, predict, chat, Ask, leaderboard, profile, admin. No fake metrics, dead buttons or stock avatars. Use reference image only for visual direction; fictional teams and actual API values override it. No money, wagering or prizes.
- Deployment: Railway Docker builds Vite and serves SPA via FastAPI same origin, one uvicorn worker, PORT binding 0.0.0.0, /api and /ws excluded from SPA fallback. Supabase session pooler URL, TLS, migrations once, health exactly required. Optional Vercel mirror uses VITE_API_URL and VITE_WS_URL, restricted CORS and SPA rewrite; submit Railway URL. Verify hosting plan does not sleep; no guarantee free tier supports sustained traffic. Env: DATABASE_URL, JWT_SECRET, ADMIN_EMAIL, ADMIN_PASSWORD, GEMINI_API_KEY, GEMINI_MODEL, optional GROQ_API_KEY/GROQ_MODEL, REDIS_URL, CORS_ORIGINS, BALL_INTERVAL=2.5, COMMENTARY_BATCH_SECONDS=12. Never commit .env.
- Tests: unit scoring extras, free hit, strike, all out, chase, tie, bowler limit, over boundary, bucket edges 5/6/10/11, void; integration fresh migration, auth/roles, persistence restart, simultaneous predictions and ball, chat parallel sixth request, moderation fail closed, AI malformed output and unsupported questions, no AI delay; WS 50 clients, reconnect 10 clients, slow queue, replay/live race, cycle rollover, restart, sequence gaps. UI tests at mobile and desktop, keyboard, offline and errors. Run against public URL and save real logs with timestamps, max/p95 latency, gaps/duplicates. README includes setup PowerShell commands, architecture, limitations, three walkthrough answers. Report PASS/FAIL/UNTESTED per M1–M7 and bonuses; never fabricate evidence.

## 15. Source reconciliation
Claude 1 (Krikbuzz-Live-Blueprint (2).zip / ANTIGRAVITY-PROMPT.md): detailed cricket, advisory lock, optional Redis, Railway, accessibility and test evidence. Claude 2 (krikbuzz-pack.zip / BLUEPRINT.md / MASTER_PROMPT.md): normalized SQL, replay watermark, AI intent routing, UI corrections, fail-closed moderation. This document resolves their incompatible choices; SQL remains a draft to test, not a deployed migration. Organizer statement takes precedence. No application was built in preparing this package.
