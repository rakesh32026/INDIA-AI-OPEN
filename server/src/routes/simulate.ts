import { Router } from "express";
import { prisma } from "../db";
import { requireAdmin } from "../middleware/auth";
import { HttpError } from "../middleware/errorHandler";
import { advanceOneBall } from "../services/matchService";

export const simulateRouter = Router();

// Admin-only: advances one delivery for the specified match
simulateRouter.post("/:id/simulate", requireAdmin, async (req, res, next) => {
  try {
    const matchId = String(req.params.id);
    const match = await prisma.match.findUnique({ where: { id: matchId } });
    if (!match) {
      throw new HttpError(404, "Match not found");
    }
    const result = await advanceOneBall(matchId);
    res.json(result);
  } catch (err) {
    next(err);
  }
});
