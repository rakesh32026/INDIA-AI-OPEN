/**
 * Krikbuzz Live Load Test (plain JavaScript, no TypeScript):
 *   BASE_URL=https://krikbuzz-live-t8n1.onrender.com node scripts/load-test.mjs
 */
import WebSocket from "ws";

const BASE_URL = (process.env.BASE_URL ?? "http://127.0.0.1:3000").replace(/\/+$/, "");
const WS_URL = BASE_URL.replace(/^http/, "ws") + "/ws";
const MATCH_ID = process.env.MATCH_ID ?? "demo";
const CLIENT_COUNT = Number(process.env.CLIENT_COUNT ?? 50);
const WAIT_BALLS = Number(process.env.WAIT_BALLS ?? 3);

function connectClient(since) {
  const qs = new URLSearchParams({ matchId: MATCH_ID });
  if (since !== undefined) qs.set("since", String(since));
  const ws = new WebSocket(`${WS_URL}?${qs.toString()}`);
  const events = [];

  const openPromise = new Promise((resolve, reject) => {
    ws.once("open", resolve);
    ws.once("error", reject);
  });

  ws.on("message", (raw) => {
    const receivedAt = Date.now();
    try {
      const msg = JSON.parse(raw.toString());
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

  return openPromise.then(() => ({ ws, events }));
}

async function main() {
  console.log(`Connecting ${CLIENT_COUNT} WebSocket clients to ${WS_URL}?matchId=${MATCH_ID} ...`);
  const clients = await Promise.all(Array.from({ length: CLIENT_COUNT }, () => connectClient()));
  console.log(`All ${clients.length} clients connected.`);

  const deadline = Date.now() + 25_000;
  while (Date.now() < deadline) {
    if (Math.min(...clients.map((c) => c.events.length)) >= WAIT_BALLS) break;
    await new Promise((r) => setTimeout(r, 100));
  }

  const firstSeqs = clients[0].events.slice(0, WAIT_BALLS).map((e) => e.seq);
  if (firstSeqs.length < WAIT_BALLS) {
    throw new Error(`Expected ${WAIT_BALLS} balls, client 0 received ${firstSeqs.length}`);
  }

  let maxSpreadMs = 0;
  let maxE2eMs = 0;
  for (const seq of firstSeqs) {
    const arrivals = [];
    let createdAtMs = 0;
    for (let i = 0; i < clients.length; i++) {
      const ev = clients[i].events.find((e) => e.seq === seq);
      if (!ev) throw new Error(`Client ${i} missed ball seq=${seq}`);
      arrivals.push(ev.receivedAt);
      createdAtMs = ev.createdAtMs;
    }
    const spread = Math.max(...arrivals) - Math.min(...arrivals);
    maxSpreadMs = Math.max(maxSpreadMs, spread);
    maxE2eMs = Math.max(maxE2eMs, Math.max(...arrivals) - createdAtMs);
    if (spread > 1000) throw new Error(`Spread exceeded 1000ms for seq=${seq}: ${spread}ms`);
  }

  for (let i = 0; i < clients.length; i++) {
    const seqs = clients[i].events.map((e) => e.seq);
    for (let j = 1; j < seqs.length; j++) {
      if (seqs[j] <= seqs[j - 1]) throw new Error(`Client ${i} saw non-increasing seq: ${seqs.join(",")}`);
    }
  }

  console.log(`Fan-out OK: ${CLIENT_COUNT} clients x ${WAIT_BALLS} balls | max spread=${maxSpreadMs}ms | max e2e=${maxE2eMs}ms`);

  const dropSeq = firstSeqs[0];
  console.log(`Testing reconnect replay from since=${dropSeq}...`);
  const reconnector = await connectClient(dropSeq);
  const targetLastSeq = firstSeqs[firstSeqs.length - 1];
  const replayDeadline = Date.now() + 8000;
  while (Date.now() < replayDeadline) {
    if (reconnector.events.some((e) => e.seq >= targetLastSeq)) break;
    await new Promise((r) => setTimeout(r, 80));
  }

  const replayed = reconnector.events.map((e) => e.seq);
  for (const exp of firstSeqs.slice(1)) {
    if (!replayed.includes(exp)) throw new Error(`Replay missed seq=${exp}. Got: ${replayed.join(",")}`);
  }
  for (let j = 1; j < replayed.length; j++) {
    if (replayed[j] <= replayed[j - 1]) throw new Error(`Replay duplicate/out-of-order: ${replayed.join(",")}`);
  }
  console.log(`Reconnect replay OK: since=${dropSeq} -> received [${replayed.join(", ")}] (0 gaps, 0 dupes)`);

  reconnector.ws.close();
  for (const c of clients) c.ws.close();
}

main().catch((err) => {
  console.error("LOAD TEST FAILED:", err);
  process.exit(1);
});
