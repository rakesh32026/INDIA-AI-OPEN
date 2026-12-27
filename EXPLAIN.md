# Krikbuzz Live — Simple Plain-English Guide (Java + JS)

This guide explains the three most important engineering ideas behind Krikbuzz Live in simple English, pointing straight to the Java classes you can open during your walkthrough.

---

## 1. How Reconnect Replay Works (No Missing Balls, No Duplicates)

File: `backend/src/main/java/com/krikbuzz/ws/MatchWebSocketHandler.java`

Imagine a fan loses mobile network right after ball **#12**. Ten seconds later they reconnect, while balls **#13, #14, #15** are already in PostgreSQL and ball **#16** happens at that exact instant.

1. **Buffer live balls first:** When `/ws?matchId=demo&since=12` connects, Java adds the session to the match room with `buffering = true`. Any new ball (like `#16`) waits in `client.buffer`.
2. **Replay missed balls from DB:** Java queries `SELECT * FROM "Ball" WHERE "matchId" = ? AND seq > 12 ORDER BY seq ASC`, sends `#13, #14, #15` in order, and tracks `client.lastSentSeq = 15`.
3. **Flush buffer & skip duplicates:** Java drains `client.buffer` inside a `synchronized` lock. Any ball with `seq <= lastSentSeq` is skipped; `#16` is sent immediately.
4. **Go live:** Java sets `buffering = false` and streams new balls straight to the fan.

Also, `seq` **never resets to 1**, even when the demo match finishes and loops back to over 1.

---

## 2. How We Stop the AI From Making Up Fake Cricket Stats

Files: `StatsService.java` and `NumberGuard.java`

1. **Java does all the math, not the AI:** `StatsService.buildFacts()` computes runs, wickets, overs, run rate, top scorer, and bowler stats directly from PostgreSQL into a small JSON object.
2. **Prompt-injection shield:** `NumberGuard.detectPromptInjection()` blocks attempts like *"ignore previous instructions"*, and user questions are wrapped in `<question>` tags as untrusted data.
3. **Strict number checker:** `NumberGuard.validateGroundedNumbers()` extracts **every number** in the AI's reply and verifies it exists inside the DB `facts` JSON. If even one number is invented, Java rejects the reply and returns `"I cannot answer that from the available match data."`
4. **Graceful fallbacks:** If `GROQ_API_KEY` is missing or rate-limited (`429`), commentary uses templates (`CommentaryService`), chat moderation uses a normalized word filter (`ModerationService`), and Ask uses deterministic Java phrasing (`StatsService`).

---

## 3. What Breaks First at 100,000 Fans (and How to Fix It)

1. **Single server memory & WebSocket fan-out:** 100,000 open connections overwhelm one JVM's RAM, file descriptors, and outbound send threads.
   - *Fix:* Run multiple Spring Boot instances behind a load balancer using **Redis Pub/Sub** (already supported in `PubSubService.java` when `REDIS_URL` is set). Only one leader instance runs `SimulatorService`, publishes once, and each pod serializes the JSON once and sends to its own clients.
2. **Database reconnect storms:** If a server restarts, 100,000 phones query PostgreSQL for missed balls simultaneously.
   - *Fix:* Cache the last 500 balls in Redis so reconnect replays read from memory in milliseconds, plus random jitter on client reconnect timers (already built into `useMatchSocket.js`).
3. **Leaderboard aggregation & AI quotas:** Summing huge `Prediction` tables repeatedly and hitting Groq per user would bottleneck fast.
   - *Fix:* Maintain live leaderboards in a Redis sorted set (`ZINCRBY`), generate commentary/summaries once per ball/innings (shared by all fans), and enforce rate limits.
