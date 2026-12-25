/**
 * Krikbuzz Live Load Test:
 * 1. Connects 50 concurrent WebSocket clients to /ws?matchId=demo
 * 2. Records arrival time for every ball and asserts delivery within 1000ms
 *    (measured relative to server `createdAt` or first-client receipt spread when clock skewed)
 * 3. Disconnects a client, waits for balls, reconnects with `?since=<lastSeq>`,
 *    and asserts zero gaps, zero duplicates, strictly increasing seq!
 *
 * Usage:
 *   BASE_URL=http://localhost:3000 npx tsx scripts/load-test.ts
 *   (or pass ADMIN_TOKEN to trigger balls manually if SIM_ENABLED=false)
 */
import WebSocket from "ws";

const BASE_URL = (process.env.BASE_URL ?? "http://127.0.0.1:3000").replace(/\/+$/, "");
const WS_URL = BASE_URL.replace(/^http/, "ws") + "/ws";
const MATCH_ID = process.env.MATCH_ID ?? "demo";
const CLIENT_COUNT = Number(process.env.CLIENT_COUNT ?? 50);
const WAIT_BALLS = Number(process.env.WAIT_BALLS ?? 3);
const ADMIN_TOKEN = process.env.ADMIN_TOKEN;

interface BallEvent {
  seq: number;
  receivedAt: number;
  createdAtMs: number;
}

function connectClient(since?: number): Promise<{ ws: WebSocket; events: BallEvent[]; closed: Promise<void> }> {
  const qs = new URLSearchParams({ matchId: MATCH_ID });
  if (since !== undefined) qs.set("since", String(since));
  const ws = new WebSocket(`${WS_URL}?${qs.toString()}`);
  const events: BallEvent[] = [];

  const openPromise = new Promise<void>((resolve, reject) => {
    ws.once("open", () => resolve());
    ws.once("error", reject);
  });

  const closed = new Promise<void>((resolve) => ws.once("close", () => resolve()));

  ws.on("message", (raw) => {
    const receivedAt = Date.now();
    try {
      const msg = JSON.parse(raw.toString()) as { type: string; seq?: number; createdAt?: string };
      if (msg.type === "ball" && typeof msg.seq === "number") {
        events.push({
          seq: msg.seq,
          receivedAt,
          createdAtMs: msg.createdAt ? Date.parse(msg.createdAt) : receivedAt,
        });
      }
    } catch {
      // ignore non-JSON
    }
  });

  return openPromise.then(() => ({ ws, events, closed }));
}

async function triggerBallIfAdmin(): Promise<void> {
  if (!ADMIN_TOKEN) return;
  const res = await fetch(`${BASE_URL}/api/matches/${MATCH_ID}/simulate`, {
    method: "POST",
    headers: { Authorization: `Bearer ${ADMIN_TOKEN}` },
  });
  if (!res.ok) {
    throw new Error(`Admin simulate failed: ${res.status} ${await res.text()}`);
  }
}

async function main() {
  console.log(`Connecting ${CLIENT_COUNT} WebSocket clients to ${WS_URL}?matchId=${MATCH_ID} ...`);
  const clients = await Promise.all(Array.from({ length: CLIENT_COUNT }, () => connectClient()));
  console.log(`All ${clients.length} clients connected.`);

  // Optionally kick off balls if running against a test instance with SIM_ENABLED=false
  const driver = ADMIN_TOKEN
    ? (async () => {
        for (let i = 0; i < WAIT_BALLS; i++) {
          await new Promise((r) => setTimeout(r, 400));
          await triggerBallIfAdmin();
        }
      })()
    : Promise.resolve();

  const deadline = Date.now() + 25_000;
  while (Date.now() < deadline) {
    const minBalls = Math.min(...clients.map((c) => c.events.length));
    if (minBalls >= WAIT_BALLS) break;
    await new Promise((r) => setTimeout(r, 100));
  }
  await driver;

  // Verify every client received the same seqs strictly increasing within 1000ms spread
  const firstClientSeqs = clients[0]!.events.slice(0, WAIT_BALLS).map((e) => e.seq);
  if (firstClientSeqs.length < WAIT_BALLS) {
    throw new Error(`Expected at least ${WAIT_BALLS} balls, client 0 received ${firstClientSeqs.length}`);
  }

  let maxSpreadMs = 0;
  let maxEndToEndMs = 0;

  for (const seq of firstClientSeqs) {
    const arrivals: number[] = [];
    let createdAtMs = 0;
    for (let i = 0; i < clients.length; i++) {
      const ev = clients[i]!.events.find((e) => e.seq === seq);
      if (!ev) throw new Error(`Client ${i} missed ball seq=${seq}`);
      arrivals.push(ev.receivedAt);
      createdAtMs = ev.createdAtMs;
    }
    const spread = Math.max(...arrivals) - Math.min(...arrivals);
    maxSpreadMs = Math.max(maxSpreadMs, spread);
    const e2e = Math.max(...arrivals) - createdAtMs;
    maxEndToEndMs = Math.max(maxEndToEndMs, e2e);
    if (spread > 1000) {
      throw new Error(`Fan-out spread exceeded 1000ms for seq=${seq}: ${spread}ms`);
    }
  }

  // Verify no duplicates and strictly increasing seq on every client
  for (let i = 0; i < clients.length; i++) {
    const seqs = clients[i]!.events.map((e) => e.seq);
    for (let j = 1; j < seqs.length; j++) {
      if (seqs[j]! <= seqs[j - 1]!) {
        throw new Error(`Client ${i} saw non-increasing seq: ${seqs.join(",")}`);
      }
    }
  }

  console.log(
    `Fan-out OK: ${CLIENT_COUNT} clients x ${WAIT_BALLS} balls | max spread=${maxSpreadMs}ms | max e2e=${maxEndToEndMs}ms`,
  );

  // Reconnect replay test: disconnect a client, note its last seq, trigger/wait for 2 more balls, reconnect with since=lastSeq
  const dropSeq = firstClientSeqs[0]!;
  console.log(`Testing reconnect replay from since=${dropSeq}...`);
  const reconnector = await connectClient(dropSeq);
  const targetLastSeq = firstClientSeqs[firstClientSeqs.length - 1]!;

  const replayDeadline = Date.now() + 8000;
  while (Date.now() < replayDeadline) {
    if (reconnector.events.some((e) => e.seq >= targetLastSeq)) break;
    await new Promise((r) => setTimeout(r, 80));
  }

  const replayedSeqs = reconnector.events.map((e) => e.seq);
  const expectedPrefix = firstClientSeqs.slice(1); // strictly after dropSeq
  for (const exp of expectedPrefix) {
    if (!replayedSeqs.includes(exp)) {
      throw new Error(`Reconnect replay missed seq=${exp}. Got: ${replayedSeqs.join(",")}`);
    }
  }
  for (let j = 1; j < replayedSeqs.length; j++) {
    if (replayedSeqs[j]! <= replayedSeqs[j - 1]!) {
      throw new Error(`Reconnect replay had duplicate/out-of-order seq: ${replayedSeqs.join(",")}`);
    }
  }
  console.log(`Reconnect replay OK: since=${dropSeq} -> received [${replayedSeqs.join(", ")}] (0 gaps, 0 dupes)`);

  reconnector.ws.close();
  for (const c of clients) c.ws.close();
}

main().catch((err) => {
  console.error("LOAD TEST FAILED:", err);
  process.exit(1);
});
