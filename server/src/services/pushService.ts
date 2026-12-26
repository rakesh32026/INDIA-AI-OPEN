import * as webpushNamespace from "web-push";
import type { BallDTO } from "@krikbuzz/shared";
import { config } from "../config";
import { prisma } from "../db";

// Handle both CJS compiled (`tsc`) and ESM-interop (`tsx`) module shapes cleanly
const webpush =
  (webpushNamespace as unknown as { default?: typeof webpushNamespace }).default ?? webpushNamespace;

export interface PushSender {
  sendNotification(
    subscription: { endpoint: string; keys: { p256dh: string; auth: string } },
    payload: string,
  ): Promise<unknown>;
}

let vapidKeys: { publicKey: string; privateKey: string } | null = null;
let configured = false;
let customSender: PushSender | null = null;

function ensureVapidKeys(): { publicKey: string; privateKey: string } {
  if (vapidKeys) return vapidKeys;

  if (config.VAPID_PUBLIC_KEY?.trim() && config.VAPID_PRIVATE_KEY?.trim()) {
    vapidKeys = {
      publicKey: config.VAPID_PUBLIC_KEY.trim(),
      privateKey: config.VAPID_PRIVATE_KEY.trim(),
    };
  } else {
    vapidKeys = webpush.generateVAPIDKeys();
    console.warn(
      "VAPID keys not set in env; generated ephemeral keys for this process. Set VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY in production to keep subscriptions valid across restarts.",
    );
  }

  if (!configured) {
    webpush.setVapidDetails(config.VAPID_SUBJECT, vapidKeys.publicKey, vapidKeys.privateKey);
    configured = true;
  }

  return vapidKeys;
}

export function getVapidPublicKey(): string {
  return ensureVapidKeys().publicKey;
}

export function setPushSenderForTests(sender: PushSender | null): void {
  customSender = sender;
}

export async function savePushSubscription(params: {
  matchId: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  userId?: string | null;
}): Promise<void> {
  await prisma.pushSubscription.upsert({
    where: { endpoint: params.endpoint },
    update: {
      matchId: params.matchId,
      p256dh: params.p256dh,
      auth: params.auth,
      userId: params.userId ?? null,
    },
    create: {
      matchId: params.matchId,
      endpoint: params.endpoint,
      p256dh: params.p256dh,
      auth: params.auth,
      userId: params.userId ?? null,
    },
  });
}

export async function removePushSubscription(endpoint: string): Promise<number> {
  const res = await prisma.pushSubscription.deleteMany({ where: { endpoint } });
  return res.count;
}

export async function sendWicketPushNotifications(ball: BallDTO): Promise<{ sent: number; removed: number }> {
  if (!ball.isWicket) return { sent: 0, removed: 0 };

  const subs = await prisma.pushSubscription.findMany({
    where: { matchId: ball.matchId },
  });
  if (subs.length === 0) return { sent: 0, removed: 0 };

  if (!customSender) {
    ensureVapidKeys();
  }
  const sender: PushSender = customSender ?? webpush;

  const how = ball.dismissalType ? ball.dismissalType.replace("_", " ") : "out";
  const payload = JSON.stringify({
    title: `WICKET! ${ball.striker} is ${how}`,
    body: `Over ${ball.over - 1}.${ball.ballInOver} · ${ball.bowler} strikes in Innings ${ball.innings}!`,
    matchId: ball.matchId,
    seq: ball.seq,
    tag: `wicket-${ball.matchId}-${ball.seq}`,
    url: "/",
  });

  let sent = 0;
  let removed = 0;

  await Promise.allSettled(
    subs.map(async (sub) => {
      try {
        await sender.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: { p256dh: sub.p256dh, auth: sub.auth },
          },
          payload,
        );
        sent += 1;
      } catch (err) {
        const statusCode = (err as { statusCode?: number }).statusCode;
        if (statusCode === 404 || statusCode === 410) {
          await prisma.pushSubscription.deleteMany({ where: { id: sub.id } });
          removed += 1;
        } else {
          console.warn("Push notification delivery failed:", (err as Error).message);
        }
      }
    }),
  );

  return { sent, removed };
}
