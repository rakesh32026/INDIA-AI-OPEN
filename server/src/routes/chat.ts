import { Router } from "express";
import { z } from "zod";
import type { ChatMessageDTO } from "@krikbuzz/shared";
import { prisma } from "../db";
import { requireAuth } from "../middleware/auth";
import { chatRateLimitMiddleware } from "../middleware/rateLimit";
import { HttpError } from "../middleware/errorHandler";
import { moderateChatMessage } from "../services/moderationService";
import { getWsHub } from "../ws/hub";

export const chatRouter = Router();

const chatBodySchema = z.object({
  text: z.string().trim().min(1, "Message cannot be empty").max(400, "Message too long"),
});

chatRouter.get("/:id/chat", async (req, res, next) => {
  try {
    const matchId = String(req.params.id);
    const match = await prisma.match.findUnique({ where: { id: matchId }, select: { id: true } });
    if (!match) throw new HttpError(404, "Match not found");

    const rows = await prisma.chatMessage.findMany({
      where: { matchId },
      orderBy: { createdAt: "desc" },
      take: 50,
    });
    const messages: ChatMessageDTO[] = rows.reverse().map((r) => ({
      id: r.id,
      matchId: r.matchId,
      userId: r.userId,
      userName: r.userName,
      text: r.text,
      createdAt: r.createdAt.toISOString(),
    }));
    res.json({ messages });
  } catch (err) {
    next(err);
  }
});

chatRouter.post("/:id/chat", requireAuth, chatRateLimitMiddleware, async (req, res, next) => {
  try {
    const matchId = String(req.params.id);
    const { text } = chatBodySchema.parse(req.body);

    const match = await prisma.match.findUnique({ where: { id: matchId }, select: { id: true } });
    if (!match) throw new HttpError(404, "Match not found");

    const moderation = await moderateChatMessage(text);
    if (!moderation.allowed) {
      throw new HttpError(422, moderation.reason ?? "Message blocked by moderation");
    }

    const saved = await prisma.chatMessage.create({
      data: {
        matchId,
        userId: req.user!.sub,
        userName: req.user!.name,
        text,
      },
    });

    const message: ChatMessageDTO = {
      id: saved.id,
      matchId: saved.matchId,
      userId: saved.userId,
      userName: saved.userName,
      text: saved.text,
      createdAt: saved.createdAt.toISOString(),
    };

    const hub = getWsHub();
    if (hub) {
      await hub.broadcast(matchId, { type: "chat", matchId, message });
    }

    res.status(201).json({ message });
  } catch (err) {
    next(err);
  }
});
