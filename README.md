# Krikbuzz Live (Java 21 + Spring Boot + Plain JavaScript)

Real-time cricket match centre with AI commentary, over predictions, moderated live chat, and hallucination-guarded match Q&A — deployed as **one single Docker service** (Spring Boot serves `/api`, `/ws`, and the built React JavaScript frontend on the same origin).

> **Zero TypeScript**: 100% **Java 21 (Spring Boot 3.4)** backend + **plain JavaScript (React 19 + Vite + Tailwind)** frontend.

## Stack

- **Backend**: Java 21 + Spring Boot 3.4 (Web, native WebSocket, Spring JDBC, HikariCP, JJWT, BCrypt, BouncyCastle Web Push)
- **Frontend**: React 19 + Vite + Tailwind CSS in **plain JavaScript** (`.jsx`/`.js`)
- **Database**: PostgreSQL (Neon, `prepareThreshold=0` for PgBouncer pooled connections)
- **Scaling (optional)**: Redis pub/sub + distributed simulator leader lock + Redis chat rate limit (enabled only when `REDIS_URL` is set)
- **AI**: Groq (`qwen/qwen3.8-27b`) behind one swappable `LlmProvider` interface (`backend/src/main/java/com/krikbuzz/ai/LlmProvider.java`), with deterministic/template fallbacks when `GROQ_API_KEY` is unset or rate-limited

## Architecture Diagram

```mermaid
flowchart LR
    Browser["React + Vite Client<br/>(Plain JS, PWA + Voice)"] -->|"/api/* & /ws"| Spring["Spring Boot 3.4 + Native WS<br/>(Single Docker Service - Ohio)"]
    Spring --> Sim["SimulatorService<br/>(2.5s tick, never resets seq)"]
    Spring --> Pred["PredictionService<br/>(Boundary lock + idempotent scoring)"]
    Spring --> AI["Groq AI Services<br/>(LlmProvider + Fallbacks)"]
    AI --> Guard["NumberGuard + Injection Filter"]
    Spring --> PubSub["PubSubService<br/>(Local or Redis if REDIS_URL set)"]
    PubSub --> Spring
    Spring -->|"HikariCP + JDBC"| Neon["Neon PostgreSQL<br/>(production / test branches)"]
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
| `POST` | `/api/push/subscribe` | Public/Bearer | Saves Web Push subscription |
| `POST` | `/api/push/unsubscribe` | Public | Removes a Web Push subscription |

## Local Setup

Requirements: **Java 21**, **Maven 3.9+**, **Node.js 20+**, and a PostgreSQL `DATABASE_URL` in `.env` (or `.env.local`).

```bash
# 1. Build plain JavaScript frontend
npm install
npm run build:client

# 2. Run JUnit 5 tests & build Spring Boot JAR
mvn -f backend/pom.xml test package

# 3. Run the server (serves frontend + /api + /ws on http://localhost:3000)
java -jar backend/target/krikbuzz-live-1.0.0.jar
```

Run the 50-client WebSocket load test (plain JavaScript):
```bash
BASE_URL=https://krikbuzz-live-t8n1.onrender.com node scripts/load-test.mjs
```

## Key Java Files (Walkthrough Cheat Sheet)

- `backend/src/main/java/com/krikbuzz/domain/ScoringEngine.java` — pure scoring, overs, run rate, cross-boundary `getNextPredictionTarget`
- `backend/src/main/java/com/krikbuzz/domain/PredictionRules.java` — bucket classification (`0-5`, `6-10`, `11+`) & exact (10) / adjacent (3) scoring
- `backend/src/main/java/com/krikbuzz/ws/MatchWebSocketHandler.java` — native WebSocket **subscribe → buffer → DB replay → flush & dedupe** + heartbeat
- `backend/src/main/java/com/krikbuzz/ai/NumberGuard.java` — stops AI hallucinations by rejecting any number missing from DB facts + prompt injection filter
- `backend/src/main/java/com/krikbuzz/service/MatchService.java` — transactional ball creation, never-resetting `seq`, seamless loop transition
- `backend/src/main/java/com/krikbuzz/service/PredictionService.java` — lock checks (`409`), unique per loop, idempotent scoring, leaderboard
- `backend/src/main/java/com/krikbuzz/service/ModerationService.java` — Groq AI moderation + normalized word filter fallback (`422`)
- `backend/src/main/java/com/krikbuzz/service/StatsService.java` — deterministic DB facts builder & Ask the Match

*(Previous TypeScript version is preserved safely on git branch `ts-backup`.)*
