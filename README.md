# Krikbuzz Live

Real-time cricket match centre with AI commentary, over predictions, moderated live chat, and hallucination-guarded match Q&A — deployed as **one single service** (Express serves `/api`, `/ws`, and the built React frontend on the same origin).

## Stack

- **Language**: TypeScript everywhere (`shared`, `server`, `client`)
- **Frontend**: React 19 + Vite + Tailwind CSS (mobile-first, accessible)
- **Backend**: Node.js + Express + native `ws` WebSockets (no Socket.IO)
- **Database**: PostgreSQL (Neon) + Prisma ORM (pooled runtime URL + direct migration URL)
- **Scaling (optional)**: Redis pub/sub + distributed simulator leader lock + distributed chat rate limit (enabled only when `REDIS_URL` is set)
- **AI**: Groq behind one swappable `LLMProvider` interface (`server/src/ai/llmProvider.ts`), with deterministic mock/template fallbacks when `GROQ_API_KEY` is unset or rate-limited

## Architecture Diagram

```mermaid
flowchart LR
    Browser["React + Vite Client<br/>(HTTP + WS)"] -->|"/api/* & /ws"| Express["Express + Native ws Server<br/>(Single Render Service - Ohio)"]
    Express --> Sim["Continuous Simulator<br/>(2.5s tick, never resets seq)"]
    Express --> Pred["Predictions Engine<br/>(Boundary lock + idempotent scoring)"]
    Express --> AI["AI Services<br/>(Groq / Mock Fallback)"]
    AI --> Guard["Number Guard + Prompt Injection Filter"]
    Express --> PubSub["Pub/Sub Adapter<br/>(Local or Redis if REDIS_URL set)"]
    PubSub --> Express
    Express -->|"Pooled DATABASE_URL"| Neon["Neon PostgreSQL<br/>(production / test branches)"]
    Migrate["Prisma Migrations / Push"] -.->|"Direct DATABASE_URL_UNPOOLED"| Neon
```

## API Contract

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Public | Returns `{"status":"ok"}` |
| `GET` | `/api/health/db` | Public | DB readiness check (`{"status":"ok"}` — hides DB/branch names) |
| `POST` | `/api/auth/signup` | Public | `{email, password, name}` → `{token, user}` (always forces `role: "fan"`) |
| `POST` | `/api/auth/login` | Public | `{email, password}` → `{token, user}` |
| `GET` | `/api/auth/me` | Bearer | Current user profile |
| `GET` | `/api/matches` | Public | Active matches with live scoreboard & next prediction target |
| `GET` | `/api/matches/:id/balls?since=<seq>` | Public | `{"balls":[...]}` all balls after `seq` in ascending order |
| `WS` | `/ws?matchId=<id>&since=<seq>` | Public | Live events (`ball`, `commentary`, `chat`, `leaderboard`, `innings_summary`) |
| `POST` | `/api/matches/:id/predictions` | Bearer | `{innings, over, bucket}` (`"0-5"`, `"6-10"`, `"11+"`; `409` if locked/wrong/dup) |
| `GET` | `/api/matches/:id/leaderboard` | Public | Live ranked leaderboard |
| `POST` | `/api/matches/:id/chat` | Bearer | `{text}` (5 msg / 10 s → `429`; moderation block → `422`) |
| `POST` | `/api/matches/:id/ask` | Public/Bearer | `{question}` → `{"answer":"..."}` |
| `POST` | `/api/matches/:id/simulate` | Admin | Advances one ball |
| `GET` | `/api/push/vapid-public-key` | Public | Returns `{publicKey}` for Web Push wicket alerts |
| `POST` | `/api/push/subscribe` | Public/Bearer | Saves Web Push subscription for wicket alerts |
| `POST` | `/api/push/unsubscribe` | Public | Removes a Web Push subscription |

## Bonus Features Included

- **Offline PWA Scorecard**: `manifest.webmanifest`, SVG app icons, and `sw.js` cache the app shell and scorecard APIs (`network-first` with offline fallback), backed by a `localStorage` snapshot and an offline status banner.
- **Wicket Push Notifications**: Full Web Push (`web-push` + VAPID keys + `PushSubscription` table) triggered asynchronously on every wicket (with automatic `404`/`410` endpoint cleanup), plus in-tab `Notification` fallback and an animated `WICKET!` toast.
- **Voice "Ask the Match"**: Microphone button powered by the Web Speech API (`en-IN`) transcribes spoken questions and submits them directly to `/api/matches/:id/ask`, with optional *Read aloud* (`speechSynthesis`).

## Local Setup

1. Install dependencies:
   ```bash
   npm install
   ```
2. Configure environment variables:
   - Copy `.env.example` to `.env` and fill in `JWT_SECRET`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME` (and optionally `GROQ_API_KEY`, `REDIS_URL`).
   - Put Neon `DATABASE_URL` (pooled) and `DATABASE_URL_UNPOOLED` (direct) in `.env.local` (or `.env`).
   - Put a **separate** Neon `test` branch in `.env.test` so automated tests never touch production.
3. Push schema & seed:
   ```bash
   npm run db:push
   npm run db:seed
   ```
4. Build & start:
   ```bash
   npm run build
   npm start
   ```
   Open `http://localhost:3000`.
   - Set `SIM_ENABLED=false` during development if you want to pause auto-simulated deliveries.

## Testing & Load Test

- **Unit + contract tests** (strictly uses `.env.test` and refuses to run against `production`):
  ```bash
  npm test
  ```
- **50-client WebSocket load & reconnect replay test**:
  ```bash
  BASE_URL=http://localhost:3000 npm run load-test
  ```
  (Pass `ADMIN_TOKEN=<jwt>` if testing against an instance where `SIM_ENABLED=false`.)

## How Reconnect Replay Works

When a client connects to `/ws?matchId=demo&since=N`, the server follows a gap-free 4-step sequence:
1. **Subscribe & buffer first**: add the socket to the match room with `buffering = true`. Any live ball arriving while the DB is queried goes into the socket's buffer.
2. **Replay missed balls**: query PostgreSQL for `seq > N ORDER BY seq ASC` and send them in order, tracking `lastSentSeq`.
3. **Flush & deduplicate**: drain buffered live events; skip any `ball` with `seq <= lastSentSeq`.
4. **Go live**: switch `buffering = false` and keep streaming with ping/pong heartbeats.

On the client, `useMatchSocket` reconnects with exponential backoff + jitter using `?since=<lastSeenSeq>` and deduplicates by `seq`. Because `seq` never resets even when the match loops, reconnect replay stays continuous forever.

## How AI Hallucination Is Prevented

1. **All stats are computed in code** from PostgreSQL (`server/src/services/statsService.ts`), never guessed by the LLM.
2. **Strict prompt & injection guard**: user questions are checked for override patterns and wrapped inside `<question>` delimiters. The LLM must reply `CANNOT_ANSWER` when facts don't cover the question.
3. **Numeric verification (`numberGuard.ts`)**: every number in the LLM's answer is extracted and checked against the exact set of numbers present in the DB `facts` JSON. Any answer containing even one ungrounded number is rejected immediately.
4. **Safe fallbacks**: if `GROQ_API_KEY` is unset, slow, or rate-limited, commentary uses templates, moderation uses a normalized word filter, and Ask uses deterministic code phrasing.

## What Breaks First at 100,000 Fans (and How to Fix It)

1. **Single Node process memory & WebSocket fan-out**: 100k concurrent TLS WebSocket sockets saturate file descriptors, RAM, and single-threaded JSON serialization loops.
   - *Fix*: Run multiple horizontally scaled WS gateway pods behind a load balancer using Redis Pub/Sub (or Kafka/NATS) to distribute each ball once per pod, and serialize each broadcast JSON payload once before sending to all sockets in the room.
2. **Database reads during mass reconnect storms** (e.g., server restart or Wi-Fi drop): 100k clients hitting `SELECT * FROM Ball WHERE seq > N` simultaneously will overwhelm Postgres.
   - *Fix*: Cache the latest ~500 balls per match in a Redis sorted set/ring buffer so reconnect replays hit RAM in O(log N) instead of Postgres; add jittered exponential backoff on clients.
3. **Leaderboard & chat DB writes/reads**: synchronous `SUM(points)` scans across huge `Prediction` tables and unbatched chat broadcasts stall the event loop.
   - *Fix*: Maintain an incremental Redis sorted set (`ZINCRBY`) for live leaderboard reads and batch-write chat/analytics asynchronously.
4. **LLM rate limits & cost**: 100k fans typing in Ask/Chat would burn Groq quotas instantaneously.
   - *Fix*: Generate commentary & innings summaries once per match event (never per user), cache common Ask answers briefly, and apply per-user + global rate limits with deterministic fallbacks.

## Deploying on Render (Ohio Region)

1. Push this repo to GitHub (`.env`, `.env.local`, `.env.test`, and `.neon` are gitignored).
2. In Render Dashboard → **New → Web Service** (or **Blueprint** using `render.yaml`).
3. Choose region **Ohio (US East)** so the service sits right next to the Neon `aws-us-east-2` database.
4. Build Command: `npm ci && npm run build`
5. Start Command: `node server/dist/index.js`
6. Set Environment Variables in Render:
   - `NODE_ENV=production`
   - `DATABASE_URL` (Neon **pooled** URL)
   - `DATABASE_URL_UNPOOLED` (Neon **direct** URL)
   - `JWT_SECRET` (generate a strong random string)
   - `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME`
   - `SIM_ENABLED=true`, `SIM_INTERVAL_MS=2500`, `MATCH_OVERS=5`
   - `GROQ_API_KEY` (optional — works with safe fallbacks without it)
7. Run `npm run db:seed` once (or from Render Shell) so the admin user and `"demo"` match exist.
8. Verify `/api/health` returns `{"status":"ok"}`.
