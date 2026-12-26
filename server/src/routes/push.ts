import { Router } from "express";
import { z } from "zod";
import jwt from "jsonwebtoken";
import { config } from "../config";
import { prisma } from "../db";
import { HttpError } from "../middleware/errorHandler";
import type { AuthPayload } from "../middleware/auth";
import { getVapidPublicKey, removePushSubscription, savePushSubscription } from "../services/pushService";

export const pushRouter = Router();

const subscribeSchema = z.object({
  matchId: z.string().trim().min(1).default("demo"),
  subscription: z.object({
    endpoint: z.string().url(),
    keys: z.object({
      p256dh: z.string().min(1),
      auth: z.string().min(1),
    }),
  }),
});

const unsubscribeSchema = z.object({
  endpoint: z.string().url(),
});

function tryExtractUserId(authHeader?: string): string | null {
  if (!authHeader || !authHeader.startsWith("Bearer ")) return null;
  try {
    const decoded = jwt.verify(authHeader.slice("Bearer ".length).trim(), config.JWT_SECRET) as AuthPayload;
    return decoded.sub ?? null;
  } catch {
    return null;
  }
}

pushRouter.get("/vapid-public-key", (_req, res) => {
  res.json({ publicKey: getVapidPublicKey() });
});

pushRouter.post("/subscribe", async (req, res, next) => {
  try {
    const { matchId, subscription } = subscribeSchema.parse(req.body);
    const match = await prisma.match.findUnique({ where: { id: matchId }, select: { id: true } });
    if (!match) throw new HttpError(404, "Match not found");

    const userId = tryExtractUserId(req.headers.authorization);
    await savePushSubscription({
      matchId,
      endpoint: subscription.endpoint,
      p256dh: subscription.keys.p256dh,
      auth: subscription.keys.auth,
      userId,
    });
    res.status(201).json({ ok: true });
  } catch (err) {
    next(err);
  }
});

pushRouter.post("/unsubscribe", async (req, res, next) => {
  try {
    const { endpoint } = unsubscribeSchema.parse(req.body);
    await removePushSubscription(endpoint);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});
