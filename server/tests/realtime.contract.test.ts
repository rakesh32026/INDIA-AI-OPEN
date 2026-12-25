import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import WebSocket from "ws";
import type { PrismaClient } from "@prisma/client";
import type { MatchWsHub } from "../src/ws/hub";
import type { BallDTO, WsServerMessage } from "@krikbuzz/shared";

process.env.JWT_SECRET ||= "test-jwt-secret-at-least-16-chars-long";
process.env.NODE_ENV = "test";
process.env.SIM_ENABLED = "false";

const TEST_MATCH_ID = `rt-test-${Date.now()}`;

describe("Phase 2: Simulator, REST replay & WebSocket live replay contract tests", () => {
  let server: http.Server;
  let baseUrl: string;
  let wsBaseUrl: string;
  let prisma: PrismaClient;
  let hub: MatchWsHub;
  let adminToken: string;
  let fanToken: string;
  let advanceOneBall: (matchId: string, forced?: Record<string, unknown>) => Promise<{ ball: BallDTO; inningsEnded: boolean; matchEnded: boolean }>;

  before(async () => {
    const appMod = await import("../src/app");
    const dbMod = await import("../src/db");
    const authMod = await import("../src/middleware/auth");
    const hubMod = await import("../src/ws/hub");
    const pubsubMod = await import("../src/ws/pubsub");
    const matchMod = await import("../src/services/matchService");

    prisma = dbMod.prisma;
    advanceOneBall = matchMod.advanceOneBall;
    await pubsubMod.initPubSub();

    server = http.createServer(appMod.createApp());
    hub = hubMod.createWsHub(matchMod.loadScoreboardForBall);
    hub.attach(server);

    await new Promise<void>((resolve) => server.listen(0, resolve));
    const addr = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
    wsBaseUrl = `ws://127.0.0.1:${addr.port}/ws`;

    adminToken = authMod.signToken({ sub: "admin-1", email: "a@test", name: "Admin", role: "admin" });
    fanToken = authMod.signToken({ sub: "fan-1", email: "f@test", name: "Fan", role: "fan" });

    // Create a tiny 1-over-per-innings test match to verify innings end & loop continuity quickly
    await prisma.match.create({
      data: {
        id: TEST_MATCH_ID,
        title: "Realtime Test Match",
        teamA: "IND",
        teamB: "AUS",
        oversPerInnings: 1,
        status: "live",
        loopNumber: 1,
        currentInnings: 1,
        nextSeq: 1,
        battingTeam: "IND",
        bowlingTeam: "AUS",
      },
    });
  });

  after(async () => {
    await prisma.match.deleteMany({ where: { id: TEST_MATCH_ID } });
    await hub.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await prisma.$disconnect();
  });

  it("POST /api/matches/:id/simulate enforces admin role (401/403/200)", async () => {
    const noAuth = await fetch(`${baseUrl}/api/matches/${TEST_MATCH_ID}/simulate`, { method: "POST" });
    assert.equal(noAuth.status, 401);

    const asFan = await fetch(`${baseUrl}/api/matches/${TEST_MATCH_ID}/simulate`, {
      method: "POST",
      headers: { Authorization: `Bearer ${fanToken}` },
    });
    assert.equal(asFan.status, 403);

    const asAdmin = await fetch(`${baseUrl}/api/matches/${TEST_MATCH_ID}/simulate`, {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(asAdmin.status, 200);
    const body = (await asAdmin.json()) as { ball: BallDTO };
    assert.equal(body.ball.seq, 1);
  });

  it("GET /api/matches/:id/balls?since=<seq> returns missed balls in ascending seq order", async () => {
    await advanceOneBall(TEST_MATCH_ID, { runsOffBat: 4, extrasType: "none", extrasRuns: 0, isLegal: true, isWicket: false });
    await advanceOneBall(TEST_MATCH_ID, { runsOffBat: 1, extrasType: "none", extrasRuns: 0, isLegal: true, isWicket: false });

    const res = await fetch(`${baseUrl}/api/matches/${TEST_MATCH_ID}/balls?since=1`);
    assert.equal(res.status, 200);
    const body = (await res.json()) as { balls: BallDTO[] };
    assert.deepEqual(
      body.balls.map((b) => b.seq),
      [2, 3],
    );
  });

  it("WS replay while balls are actively arriving delivers zero gaps, zero duplicates, strictly increasing seq", async () => {
    // Seed 3 more balls so DB has seq 1..6 (completes innings 1)
    for (let i = 0; i < 3; i++) {
      await advanceOneBall(TEST_MATCH_ID, { runsOffBat: 1, extrasType: "none", extrasRuns: 0, isLegal: true, isWicket: false });
    }

    // Open WS replaying from since=2 while firing 4 MORE live balls concurrently!
    const receivedSeqs: number[] = [];
    const ws = new WebSocket(`${wsBaseUrl}?matchId=${TEST_MATCH_ID}&since=2`);

    const openPromise = new Promise<void>((resolve, reject) => {
      ws.once("open", () => resolve());
      ws.once("error", reject);
    });

    ws.on("message", (raw) => {
      const msg = JSON.parse(raw.toString()) as WsServerMessage;
      if (msg.type === "ball") {
        receivedSeqs.push(msg.seq);
      }
    });

    await openPromise;
    // Fire live balls immediately while server is replaying missed balls from DB!
    const liveAdvancing = Promise.all([
      advanceOneBall(TEST_MATCH_ID, { runsOffBat: 2, extrasType: "none", extrasRuns: 0, isLegal: true, isWicket: false }),
      advanceOneBall(TEST_MATCH_ID, { runsOffBat: 4, extrasType: "none", extrasRuns: 0, isLegal: true, isWicket: false }),
      advanceOneBall(TEST_MATCH_ID, { runsOffBat: 1, extrasType: "none", extrasRuns: 0, isLegal: true, isWicket: false }),
      advanceOneBall(TEST_MATCH_ID, { runsOffBat: 0, extrasType: "none", extrasRuns: 0, isLegal: true, isWicket: false }),
    ]);

    await liveAdvancing;

    // Wait up to 3s for all seq 3..10 to arrive
    const expected = [3, 4, 5, 6, 7, 8, 9, 10];
    const deadline = Date.now() + 3000;
    while (receivedSeqs.length < expected.length && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 50));
    }
    ws.close();

    // Assert NO gaps, NO duplicates, strictly increasing integer seq
    assert.deepEqual(receivedSeqs, expected);
  });

  it("seq never resets when the match finishes innings 2 and loops back to loop 2", async () => {
    // Advance enough balls to complete innings 2 and start loop 2
    await advanceOneBall(TEST_MATCH_ID, { runsOffBat: 6, extrasType: "none", extrasRuns: 0, isLegal: true, isWicket: false });
    await advanceOneBall(TEST_MATCH_ID, { runsOffBat: 6, extrasType: "none", extrasRuns: 0, isLegal: true, isWicket: false });
    const afterLoop = await advanceOneBall(TEST_MATCH_ID, { runsOffBat: 1, extrasType: "none", extrasRuns: 0, isLegal: true, isWicket: false });

    assert.equal(afterLoop.ball.loopNumber, 2);
    assert.equal(afterLoop.ball.innings, 1);
    assert.equal(afterLoop.ball.over, 1);
    assert.ok(afterLoop.ball.seq > 10, `Expected seq > 10 after looping, got ${afterLoop.ball.seq}`);
  });
});
