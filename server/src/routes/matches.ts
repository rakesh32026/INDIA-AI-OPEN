import { Router } from "express";
import type { MatchSummary } from "@krikbuzz/shared";
import { prisma } from "../db";

export const matchesRouter = Router();

matchesRouter.get("/", async (_req, res, next) => {
  try {
    const rows = await prisma.match.findMany({
      orderBy: { createdAt: "asc" },
    });
    const matches: MatchSummary[] = rows.map((m) => ({
      id: m.id,
      title: m.title,
      teamA: m.teamA,
      teamB: m.teamB,
      oversPerInnings: m.oversPerInnings,
      status: m.status,
      loopNumber: m.loopNumber,
      currentInnings: m.currentInnings,
      battingTeam: m.battingTeam,
      bowlingTeam: m.bowlingTeam,
      targetRuns: m.targetRuns,
      lastSeq: m.nextSeq - 1,
    }));
    res.json({ matches });
  } catch (err) {
    next(err);
  }
});
