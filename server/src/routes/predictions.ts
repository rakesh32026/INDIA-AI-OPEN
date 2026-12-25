import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db";
import { requireAuth } from "../middleware/auth";
import { HttpError } from "../middleware/errorHandler";
import { createPrediction, getLeaderboard, getUserPredictions } from "../services/predictionService";

export const predictionsRouter = Router();

const createPredictionSchema = z.object({
  innings: z.coerce.number().int().min(1).max(2),
  over: z.coerce.number().int().min(1),
  bucket: z.enum(["0-5", "6-10", "11+"]),
});

predictionsRouter.post("/:id/predictions", requireAuth, async (req, res, next) => {
  try {
    const matchId = String(req.params.id);
    const { innings, over, bucket } = createPredictionSchema.parse(req.body);
    const prediction = await createPrediction({
      userId: req.user!.sub,
      matchId,
      innings,
      over,
      bucket,
    });
    res.status(201).json({ prediction });
  } catch (err) {
    next(err);
  }
});

predictionsRouter.get("/:id/predictions/me", requireAuth, async (req, res, next) => {
  try {
    const matchId = String(req.params.id);
    const predictions = await getUserPredictions(matchId, req.user!.sub);
    res.json({ predictions });
  } catch (err) {
    next(err);
  }
});

predictionsRouter.get("/:id/leaderboard", async (req, res, next) => {
  try {
    const matchId = String(req.params.id);
    const match = await prisma.match.findUnique({ where: { id: matchId }, select: { id: true } });
    if (!match) throw new HttpError(404, "Match not found");

    const leaderboard = await getLeaderboard(matchId);
    res.json({ matchId, leaderboard });
  } catch (err) {
    next(err);
  }
});
