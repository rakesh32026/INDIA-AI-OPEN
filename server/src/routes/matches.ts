import { Router } from "express";
import { prisma } from "../db";
import { HttpError } from "../middleware/errorHandler";
import { ballRowToDto, getMatchSummaryWithScoreboard } from "../services/matchService";

export const matchesRouter = Router();

matchesRouter.get("/", async (_req, res, next) => {
  try {
    const rows = await prisma.match.findMany({
      orderBy: { createdAt: "asc" },
    });
    const matches = await Promise.all(rows.map((m) => getMatchSummaryWithScoreboard(m)));
    res.json({ matches });
  } catch (err) {
    next(err);
  }
});

matchesRouter.get("/:id/balls", async (req, res, next) => {
  try {
    const matchId = String(req.params.id);
    const match = await prisma.match.findUnique({ where: { id: matchId } });
    if (!match) {
      throw new HttpError(404, "Match not found");
    }

    const sinceRaw = req.query.since;
    let sinceSeq = 0;
    if (typeof sinceRaw === "string" && sinceRaw.trim() !== "") {
      const parsed = Number(sinceRaw);
      if (!Number.isInteger(parsed) || parsed < 0) {
        throw new HttpError(400, "Query param 'since' must be a non-negative integer");
      }
      sinceSeq = parsed;
    }

    const rows = await prisma.ball.findMany({
      where: { matchId, seq: { gt: sinceSeq } },
      orderBy: { seq: "asc" },
    });

    res.json({ balls: rows.map(ballRowToDto) });
  } catch (err) {
    next(err);
  }
});
