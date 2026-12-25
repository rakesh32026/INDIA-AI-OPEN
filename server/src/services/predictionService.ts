import type { LeaderboardEntry, PredictionBucket, PrismaBucketEnum } from "@krikbuzz/shared";
import {
  fromPrismaBucket,
  getNextPredictionTarget,
  scorePrediction,
  toPrismaBucket,
} from "@krikbuzz/shared";
import { Prisma } from "@prisma/client";
import { prisma } from "../db";
import { HttpError } from "../middleware/errorHandler";
import { getWsHub } from "../ws/hub";
import { ballRowToDto } from "./matchService";

export interface PredictionDTO {
  id: string;
  userId: string;
  matchId: string;
  loopNumber: number;
  innings: number;
  over: number;
  bucket: PredictionBucket;
  actualRuns: number | null;
  pointsAwarded: number | null;
  scoredAt: string | null;
  createdAt: string;
}

function toPredictionDto(row: {
  id: string;
  userId: string;
  matchId: string;
  loopNumber: number;
  innings: number;
  over: number;
  bucket: PrismaBucketEnum;
  actualRuns: number | null;
  pointsAwarded: number | null;
  scoredAt: Date | null;
  createdAt: Date;
}): PredictionDTO {
  return {
    id: row.id,
    userId: row.userId,
    matchId: row.matchId,
    loopNumber: row.loopNumber,
    innings: row.innings,
    over: row.over,
    bucket: fromPrismaBucket(row.bucket),
    actualRuns: row.actualRuns,
    pointsAwarded: row.pointsAwarded,
    scoredAt: row.scoredAt ? row.scoredAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function createPrediction(params: {
  userId: string;
  matchId: string;
  innings: number;
  over: number;
  bucket: PredictionBucket;
}): Promise<PredictionDTO> {
  const { userId, matchId, innings, over, bucket } = params;

  const prismaBucket = toPrismaBucket(bucket);

  try {
    const created = await prisma.$transaction(async (tx) => {
      const match = await tx.match.findUnique({ where: { id: matchId } });
      if (!match) throw new HttpError(404, "Match not found");

      const currentInningsRows = await tx.ball.findMany({
        where: { matchId, loopNumber: match.loopNumber, innings: match.currentInnings },
        orderBy: { seq: "asc" },
      });

      const target = getNextPredictionTarget({
        loopNumber: match.loopNumber,
        currentInnings: match.currentInnings,
        oversPerInnings: match.oversPerInnings,
        currentInningsBalls: currentInningsRows.map(ballRowToDto),
      });

      if (innings !== target.innings || over !== target.over) {
        throw new HttpError(
          409,
          `Predictions are currently open only for innings ${target.innings} over ${target.over} (loop ${target.loopNumber})`,
        );
      }

      // Guard explicitly in case a delivery already exists for the target (e.g. race)
      const existingBall = await tx.ball.findFirst({
        where: { matchId, loopNumber: target.loopNumber, innings, over },
        select: { id: true },
      });
      if (existingBall) {
        throw new HttpError(409, `Over ${over} of innings ${innings} has already started and is locked`);
      }

      return tx.prediction.create({
        data: {
          userId,
          matchId,
          loopNumber: target.loopNumber,
          innings,
          over,
          bucket: prismaBucket,
        },
      });
    });

    return toPredictionDto(created);
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      throw new HttpError(409, "You have already predicted this over for this match loop");
    }
    throw err;
  }
}

export async function scoreCompletedOver(params: {
  matchId: string;
  loopNumber: number;
  innings: number;
  over: number;
  totalRuns: number;
}): Promise<{ scoredCount: number }> {
  const { matchId, loopNumber, innings, over, totalRuns } = params;

  const scoredCount = await prisma.$transaction(async (tx) => {
    const pending = await tx.prediction.findMany({
      where: {
        matchId,
        loopNumber,
        innings,
        over,
        scoredAt: null,
      },
    });
    if (pending.length === 0) return 0;

    let count = 0;
    const now = new Date();
    for (const pred of pending) {
      const apiBucket = fromPrismaBucket(pred.bucket);
      const { points } = scorePrediction(apiBucket, totalRuns);
      // Conditional update ensures idempotency even under concurrent scoring calls
      const res = await tx.prediction.updateMany({
        where: { id: pred.id, scoredAt: null },
        data: {
          actualRuns: totalRuns,
          pointsAwarded: points,
          scoredAt: now,
        },
      });
      count += res.count;
    }
    return count;
  });

  if (scoredCount > 0) {
    const leaderboard = await getLeaderboard(matchId);
    const hub = getWsHub();
    if (hub) {
      await hub.broadcast(matchId, { type: "leaderboard", matchId, leaderboard });
    }
  }

  return { scoredCount };
}

export async function getLeaderboard(matchId: string): Promise<LeaderboardEntry[]> {
  const scoredRows = await prisma.prediction.findMany({
    where: { matchId, scoredAt: { not: null } },
    select: {
      userId: true,
      pointsAwarded: true,
      user: { select: { name: true } },
    },
  });

  const byUser = new Map<
    string,
    { userId: string; userName: string; totalPoints: number; predictionsCount: number; exactHits: number; adjacentHits: number }
  >();

  for (const row of scoredRows) {
    let agg = byUser.get(row.userId);
    if (!agg) {
      agg = {
        userId: row.userId,
        userName: row.user.name,
        totalPoints: 0,
        predictionsCount: 0,
        exactHits: 0,
        adjacentHits: 0,
      };
      byUser.set(row.userId, agg);
    }
    const pts = row.pointsAwarded ?? 0;
    agg.totalPoints += pts;
    agg.predictionsCount += 1;
    if (pts === 10) agg.exactHits += 1;
    else if (pts === 3) agg.adjacentHits += 1;
  }

  const sorted = Array.from(byUser.values()).sort(
    (a, b) =>
      b.totalPoints - a.totalPoints ||
      b.exactHits - a.exactHits ||
      a.userName.localeCompare(b.userName),
  );

  return sorted.map((entry, idx) => ({ rank: idx + 1, ...entry }));
}

export async function getUserPredictions(matchId: string, userId: string): Promise<PredictionDTO[]> {
  const rows = await prisma.prediction.findMany({
    where: { matchId, userId },
    orderBy: { createdAt: "desc" },
    take: 20,
  });
  return rows.map(toPredictionDto);
}
