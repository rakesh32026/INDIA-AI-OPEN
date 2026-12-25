import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import type { PrismaClient } from "@prisma/client";
import { classifyRunsBucket, fromPrismaBucket, scorePrediction, toPrismaBucket } from "@krikbuzz/shared";

process.env.JWT_SECRET ||= "test-jwt-secret-at-least-16-chars-long";
process.env.NODE_ENV = "test";
process.env.SIM_ENABLED = "false";

const MATCH_ID = `pred-test-${Date.now()}`;
const runId = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;

describe("Phase 3: Predictions bucket mapping, boundaries, scoring & leaderboard", () => {
  let server: http.Server;
  let baseUrl: string;
  let prisma: PrismaClient;
  let scoreCompletedOver: (params: {
    matchId: string;
    loopNumber: number;
    innings: number;
    over: number;
    totalRuns: number;
  }) => Promise<{ scoredCount: number }>;
  let advanceOneBall: (matchId: string, forced?: Record<string, unknown>) => Promise<unknown>;

  const users: Array<{ id: string; email: string; token: string; name: string }> = [];

  before(async () => {
    const appMod = await import("../src/app");
    const dbMod = await import("../src/db");
    const matchMod = await import("../src/services/matchService");
    const predMod = await import("../src/services/predictionService");

    prisma = dbMod.prisma;
    advanceOneBall = matchMod.advanceOneBall;
    scoreCompletedOver = predMod.scoreCompletedOver;
    matchMod.registerAdvanceHooks({ onOverCompleted: async (p) => { await predMod.scoreCompletedOver(p); } });

    server = http.createServer(appMod.createApp());
    await new Promise<void>((resolve) => server.listen(0, resolve));
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    await prisma.match.create({
      data: {
        id: MATCH_ID,
        title: "Prediction Test Match",
        teamA: "IND",
        teamB: "AUS",
        oversPerInnings: 2,
        status: "live",
        loopNumber: 1,
        currentInnings: 1,
        nextSeq: 1,
        battingTeam: "IND",
        bowlingTeam: "AUS",
      },
    });

    for (const label of ["Alice", "Bob"]) {
      const email = `${label.toLowerCase()}-${runId}@pred.test`;
      const res = await fetch(`${baseUrl}/api/auth/signup`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password: "password123", name: label }),
      });
      const body = (await res.json()) as { token: string; user: { id: string; name: string } };
      users.push({ id: body.user.id, email, token: body.token, name: body.user.name });
    }
  });

  after(async () => {
    await prisma.match.deleteMany({ where: { id: MATCH_ID } });
    await prisma.user.deleteMany({ where: { email: { in: users.map((u) => u.email) } } });
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await prisma.$disconnect();
  });

  it("unit: bucket mapping & exact/adjacent scoring", () => {
    assert.equal(toPrismaBucket("0-5"), "B_0_5");
    assert.equal(toPrismaBucket("6-10"), "B_6_10");
    assert.equal(toPrismaBucket("11+"), "B_11_P");
    assert.equal(fromPrismaBucket("B_0_5"), "0-5");
    assert.equal(fromPrismaBucket("B_6_10"), "6-10");
    assert.equal(fromPrismaBucket("B_11_P"), "11+");

    assert.equal(classifyRunsBucket(0), "0-5");
    assert.equal(classifyRunsBucket(5), "0-5");
    assert.equal(classifyRunsBucket(6), "6-10");
    assert.equal(classifyRunsBucket(10), "6-10");
    assert.equal(classifyRunsBucket(11), "11+");

    assert.deepEqual(scorePrediction("6-10", 8), { actualBucket: "6-10", points: 10 });
    assert.deepEqual(scorePrediction("0-5", 7), { actualBucket: "6-10", points: 3 });
    assert.deepEqual(scorePrediction("11+", 9), { actualBucket: "6-10", points: 3 });
    assert.deepEqual(scorePrediction("0-5", 14), { actualBucket: "11+", points: 0 });
  });

  it("API converts Prisma enum explicitly to '0-5'/'6-10'/'11+' and enforces 409 on wrong/duplicate overs", async () => {
    const [alice, bob] = users as [typeof users[0], typeof users[0]];

    // Wrong over before any ball bowled (open target is innings 1 over 1)
    const wrong = await fetch(`${baseUrl}/api/matches/${MATCH_ID}/predictions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${alice.token}` },
      body: JSON.stringify({ innings: 1, over: 2, bucket: "6-10" }),
    });
    assert.equal(wrong.status, 409);

    // Valid prediction for innings 1 over 1
    const okAlice = await fetch(`${baseUrl}/api/matches/${MATCH_ID}/predictions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${alice.token}` },
      body: JSON.stringify({ innings: 1, over: 1, bucket: "6-10" }),
    });
    assert.equal(okAlice.status, 201);
    const aliceText = await okAlice.text();
    assert.equal(aliceText.includes("B_"), false, `API leaked Prisma enum: ${aliceText}`);
    const aliceBody = JSON.parse(aliceText) as { prediction: { bucket: string; over: number; loopNumber: number } };
    assert.equal(aliceBody.prediction.bucket, "6-10");
    assert.equal(aliceBody.prediction.loopNumber, 1);

    // Duplicate prediction by Alice for same over/loop -> 409
    const dup = await fetch(`${baseUrl}/api/matches/${MATCH_ID}/predictions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${alice.token}` },
      body: JSON.stringify({ innings: 1, over: 1, bucket: "0-5" }),
    });
    assert.equal(dup.status, 409);

    // Bob predicts "11+" for innings 1 over 1
    const okBob = await fetch(`${baseUrl}/api/matches/${MATCH_ID}/predictions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${bob.token}` },
      body: JSON.stringify({ innings: 1, over: 1, bucket: "11+" }),
    });
    assert.equal(okBob.status, 201);
    const bobBody = (await okBob.json()) as { prediction: { bucket: string } };
    assert.equal(bobBody.prediction.bucket, "11+");
  });

  it("locks over immediately on first delivery (even a wide) and scores extras idempotently", async () => {
    const [alice, bob] = users as [typeof users[0], typeof users[0]];

    // First delivery is a wide (2 extras) -> locks innings 1 over 1 immediately!
    await advanceOneBall(MATCH_ID, { runsOffBat: 0, extrasType: "wide", extrasRuns: 2, isLegal: false, isWicket: false });

    const late = await fetch(`${baseUrl}/api/matches/${MATCH_ID}/predictions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${bob.token}` },
      body: JSON.stringify({ innings: 1, over: 1, bucket: "0-5" }),
    });
    assert.equal(late.status, 409);

    // Complete over 1 with 6 legal balls: 1+1+1+1+1+0 = 5 bat runs + 2 wide extras = 7 total ("6-10")
    for (const runs of [1, 1, 1, 1, 1, 0]) {
      await advanceOneBall(MATCH_ID, { runsOffBat: runs, extrasType: "none", extrasRuns: 0, isLegal: true, isWicket: false });
    }

    // Re-run scoring explicitly to verify idempotency (should score 0 additional rows!)
    const rerun = await scoreCompletedOver({ matchId: MATCH_ID, loopNumber: 1, innings: 1, over: 1, totalRuns: 7 });
    assert.equal(rerun.scoredCount, 0);

    const lbRes = await fetch(`${baseUrl}/api/matches/${MATCH_ID}/leaderboard`);
    assert.equal(lbRes.status, 200);
    const lb = (await lbRes.json()) as { leaderboard: Array<{ userId: string; totalPoints: number; exactHits: number; adjacentHits: number }> };
    assert.equal(lb.leaderboard[0]!.userId, alice.id);
    assert.equal(lb.leaderboard[0]!.totalPoints, 10); // Exact "6-10"
    assert.equal(lb.leaderboard[0]!.exactHits, 1);
    assert.equal(lb.leaderboard[1]!.userId, bob.id);
    assert.equal(lb.leaderboard[1]!.totalPoints, 3); // Adjacent "11+"
    assert.equal(lb.leaderboard[1]!.adjacentHits, 1);
  });

  it("supports cross-boundary predictions: last over of inn 1 -> inn 2 over 1; early chase end -> next loop over 1", async () => {
    const [alice] = users as [typeof users[0]];

    // Start over 2 (the LAST over of innings 1 in this 2-over match)
    await advanceOneBall(MATCH_ID, { runsOffBat: 1, extrasType: "none", extrasRuns: 0, isLegal: true, isWicket: false });

    // During last over of innings 1, prediction target MUST be innings 2 over 1!
    const crossInn = await fetch(`${baseUrl}/api/matches/${MATCH_ID}/predictions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${alice.token}` },
      body: JSON.stringify({ innings: 2, over: 1, bucket: "11+" }),
    });
    assert.equal(crossInn.status, 201);
    const crossInnBody = (await crossInn.json()) as { prediction: { loopNumber: number; innings: number; over: number; bucket: string } };
    assert.equal(crossInnBody.prediction.loopNumber, 1);
    assert.equal(crossInnBody.prediction.innings, 2);
    assert.equal(crossInnBody.prediction.over, 1);
    assert.equal(crossInnBody.prediction.bucket, "11+");

    // Finish innings 1 (5 more balls, target becomes 7 + 1 + 0 + 1 = 9 -> actually 1+0+0+0+0+0=1 so total 8, target 9)
    for (let i = 0; i < 5; i++) {
      await advanceOneBall(MATCH_ID, { runsOffBat: 0, extrasType: "none", extrasRuns: 0, isLegal: true, isWicket: false });
    }

    // Innings 2 ends EARLY in over 1 by chasing target (6 + 6 = 12 runs -> matches "11+"!)
    await advanceOneBall(MATCH_ID, { runsOffBat: 6, extrasType: "none", extrasRuns: 0, isLegal: true, isWicket: false });
    await advanceOneBall(MATCH_ID, { runsOffBat: 6, extrasType: "none", extrasRuns: 0, isLegal: true, isWicket: false });

    // Now match has transitioned to loop 2, innings 1, over 1 -> Alice can predict loop 2 inn 1 over 1!
    const nextLoopPred = await fetch(`${baseUrl}/api/matches/${MATCH_ID}/predictions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${alice.token}` },
      body: JSON.stringify({ innings: 1, over: 1, bucket: "0-5" }),
    });
    assert.equal(nextLoopPred.status, 201);
    const nextLoopBody = (await nextLoopPred.json()) as { prediction: { loopNumber: number; innings: number; over: number; bucket: string } };
    assert.equal(nextLoopBody.prediction.loopNumber, 2);
    assert.equal(nextLoopBody.prediction.innings, 1);
    assert.equal(nextLoopBody.prediction.over, 1);
    assert.equal(nextLoopBody.prediction.bucket, "0-5");

    // Verify Alice got +10 points for the early-chase over (12 runs -> "11+") -> total 20 points!
    const lbRes = await fetch(`${baseUrl}/api/matches/${MATCH_ID}/leaderboard`);
    const lb = (await lbRes.json()) as { leaderboard: Array<{ userId: string; totalPoints: number }> };
    const aliceEntry = lb.leaderboard.find((e) => e.userId === alice.id)!;
    assert.equal(aliceEntry.totalPoints, 20);

    // Check /predictions/me never leaks Prisma enum names
    const meRes = await fetch(`${baseUrl}/api/matches/${MATCH_ID}/predictions/me`, {
      headers: { Authorization: `Bearer ${alice.token}` },
    });
    const meText = await meRes.text();
    assert.equal(meText.includes("B_"), false, `API leaked Prisma enum: ${meText}`);
  });
});
