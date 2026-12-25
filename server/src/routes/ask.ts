import { Router } from "express";
import { z } from "zod";
import type { InningsSummaryDTO } from "@krikbuzz/shared";
import { prisma } from "../db";
import { HttpError } from "../middleware/errorHandler";
import { askTheMatch } from "../services/statsService";

export const askRouter = Router();

const askBodySchema = z.object({
  question: z.string().trim().min(2, "Question is too short").max(400, "Question is too long"),
});

// Contract endpoint: POST /api/matches/:id/ask { question } -> { answer }
askRouter.post("/:id/ask", async (req, res, next) => {
  try {
    const matchId = String(req.params.id);
    const { question } = askBodySchema.parse(req.body);
    const result = await askTheMatch(matchId, question);
    res.json({ answer: result.answer });
  } catch (err) {
    next(err);
  }
});

askRouter.get("/:id/summaries", async (req, res, next) => {
  try {
    const matchId = String(req.params.id);
    const match = await prisma.match.findUnique({ where: { id: matchId }, select: { id: true } });
    if (!match) throw new HttpError(404, "Match not found");

    const rows = await prisma.inningsSummary.findMany({
      where: { matchId },
      orderBy: { createdAt: "desc" },
      take: 6,
    });
    const summaries: InningsSummaryDTO[] = rows.map((s) => ({
      id: s.id,
      matchId: s.matchId,
      loopNumber: s.loopNumber,
      innings: s.innings,
      summary: s.summary,
      highlights: s.highlights,
      source: s.source === "ai" ? "ai" : "template",
      createdAt: s.createdAt.toISOString(),
    }));
    res.json({ summaries });
  } catch (err) {
    next(err);
  }
});
