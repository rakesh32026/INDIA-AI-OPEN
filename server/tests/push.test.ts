import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import type { PrismaClient } from "@prisma/client";
import type { BallDTO } from "@krikbuzz/shared";

process.env.JWT_SECRET ||= "test-jwt-secret-at-least-16-chars-long";
process.env.NODE_ENV = "test";
process.env.SIM_ENABLED = "false";

const MATCH_ID = `push-test-${Date.now()}`;
const ENDPOINT_OK = `https://push.example.test/ok-${Date.now()}`;
const ENDPOINT_GONE = `https://push.example.test/gone-${Date.now()}`;

describe("Bonus: Web Push notifications for wickets", () => {
  let server: http.Server;
  let baseUrl: string;
  let prisma: PrismaClient;
  let sendWicketPushNotifications: (ball: BallDTO) => Promise<{ sent: number; removed: number }>;
  let setPushSenderForTests: (sender: {
    sendNotification(sub: { endpoint: string; keys: { p256dh: string; auth: string } }, payload: string): Promise<unknown>;
  } | null) => void;

  before(async () => {
    const appMod = await import("../src/app");
    const dbMod = await import("../src/db");
    const pushMod = await import("../src/services/pushService");

    prisma = dbMod.prisma;
    sendWicketPushNotifications = pushMod.sendWicketPushNotifications;
    setPushSenderForTests = pushMod.setPushSenderForTests;

    server = http.createServer(appMod.createApp());
    await new Promise<void>((resolve) => server.listen(0, resolve));
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    await prisma.match.create({
      data: {
        id: MATCH_ID,
        title: "Push Test Match",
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
  });

  after(async () => {
    setPushSenderForTests(null);
    await prisma.match.deleteMany({ where: { id: MATCH_ID } });
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await prisma.$disconnect();
  });

  it("GET /api/push/vapid-public-key returns a non-empty base64url public key", async () => {
    const res = await fetch(`${baseUrl}/api/push/vapid-public-key`);
    assert.equal(res.status, 200);
    const body = (await res.json()) as { publicKey: string };
    assert.ok(typeof body.publicKey === "string" && body.publicKey.length > 40);
  });

  it("POST /api/push/subscribe validates payload, stores and upserts subscription", async () => {
    const bad = await fetch(`${baseUrl}/api/push/subscribe`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ matchId: MATCH_ID, subscription: { endpoint: "not-a-url", keys: {} } }),
    });
    assert.equal(bad.status, 400);

    for (const endpoint of [ENDPOINT_OK, ENDPOINT_GONE]) {
      const ok = await fetch(`${baseUrl}/api/push/subscribe`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          matchId: MATCH_ID,
          subscription: { endpoint, keys: { p256dh: "key-p256dh", auth: "key-auth" } },
        }),
      });
      assert.equal(ok.status, 201);
    }

    const count = await prisma.pushSubscription.count({ where: { matchId: MATCH_ID } });
    assert.equal(count, 2);
  });

  it("skips non-wicket balls, dispatches wicket pushes, and removes 410 Gone endpoints", async () => {
    const sentTo: string[] = [];
    setPushSenderForTests({
      async sendNotification(sub, payload) {
        if (sub.endpoint === ENDPOINT_GONE) {
          const err = new Error("Gone") as Error & { statusCode: number };
          err.statusCode = 410;
          throw err;
        }
        const parsed = JSON.parse(payload) as { title: string };
        assert.ok(parsed.title.includes("WICKET!"));
        sentTo.push(sub.endpoint);
      },
    });

    const baseBall: BallDTO = {
      id: "b1",
      matchId: MATCH_ID,
      seq: 1,
      loopNumber: 1,
      innings: 1,
      over: 1,
      ballInOver: 1,
      isLegal: true,
      runsOffBat: 4,
      extrasType: "none",
      extrasRuns: 0,
      totalRuns: 4,
      isWicket: false,
      dismissalType: null,
      striker: "V. Kohli",
      nonStriker: "R. Sharma",
      bowler: "M. Starc",
      commentary: null,
      commentarySrc: null,
      createdAt: new Date().toISOString(),
    };

    const nonWicket = await sendWicketPushNotifications(baseBall);
    assert.deepEqual(nonWicket, { sent: 0, removed: 0 });
    assert.equal(sentTo.length, 0);

    const wicketRes = await sendWicketPushNotifications({ ...baseBall, seq: 2, runsOffBat: 0, totalRuns: 0, isWicket: true, dismissalType: "bowled" });
    assert.deepEqual(wicketRes, { sent: 1, removed: 1 });
    assert.deepEqual(sentTo, [ENDPOINT_OK]);

    const remaining = await prisma.pushSubscription.findMany({ where: { matchId: MATCH_ID } });
    assert.equal(remaining.length, 1);
    assert.equal(remaining[0]!.endpoint, ENDPOINT_OK);
  });

  it("POST /api/push/unsubscribe deletes subscription", async () => {
    const res = await fetch(`${baseUrl}/api/push/unsubscribe`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ endpoint: ENDPOINT_OK }),
    });
    assert.equal(res.status, 200);
    const count = await prisma.pushSubscription.count({ where: { matchId: MATCH_ID } });
    assert.equal(count, 0);
  });
});
