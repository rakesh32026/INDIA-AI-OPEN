import type { BallDTO, ExtraType, MatchScoreboard, MatchSummary, WsServerMessage } from "@krikbuzz/shared";
import { computeInningsScore, computeMatchScoreboard, getNextPredictionTarget, isInningsComplete } from "@krikbuzz/shared";
import type { Ball, Match } from "@prisma/client";
import { prisma } from "../db";
import { getWsHub } from "../ws/hub";

const TEAM_LINEUPS: Record<string, { batters: string[]; bowlers: string[] }> = {
  IND: {
    batters: ["R. Sharma", "Y. Jaiswal", "V. Kohli", "S. Yadav", "H. Pandya", "R. Pant", "R. Jadeja", "A. Patel", "J. Bumrah", "M. Siraj", "A. Singh"],
    bowlers: ["J. Bumrah", "A. Singh", "M. Siraj", "H. Pandya", "R. Jadeja"],
  },
  AUS: {
    batters: ["T. Head", "M. Marsh", "S. Smith", "G. Maxwell", "M. Stoinis", "J. Inglis", "T. David", "P. Cummins", "M. Starc", "A. Zampa", "J. Hazlewood"],
    bowlers: ["M. Starc", "P. Cummins", "J. Hazlewood", "A. Zampa", "G. Maxwell"],
  },
};

const DEFAULT_LINEUP = {
  batters: ["Batter 1", "Batter 2", "Batter 3", "Batter 4", "Batter 5", "Batter 6", "Batter 7", "Batter 8", "Batter 9", "Batter 10", "Batter 11"],
  bowlers: ["Bowler 1", "Bowler 2", "Bowler 3", "Bowler 4", "Bowler 5"],
};

export function getLineup(team: string) {
  return TEAM_LINEUPS[team] ?? DEFAULT_LINEUP;
}

export function ballRowToDto(row: Ball): BallDTO {
  return {
    id: row.id,
    matchId: row.matchId,
    seq: row.seq,
    loopNumber: row.loopNumber,
    innings: row.innings,
    over: row.over,
    ballInOver: row.ballInOver,
    isLegal: row.isLegal,
    runsOffBat: row.runsOffBat,
    extrasType: row.extrasType as ExtraType,
    extrasRuns: row.extrasRuns,
    totalRuns: row.totalRuns,
    isWicket: row.isWicket,
    dismissalType: row.dismissalType,
    striker: row.striker,
    nonStriker: row.nonStriker,
    bowler: row.bowler,
    commentary: row.commentary,
    commentarySrc: row.commentarySrc,
    createdAt: row.createdAt.toISOString(),
  };
}

export interface AdvanceHooks {
  onOverCompleted?: (params: { matchId: string; loopNumber: number; innings: number; over: number; totalRuns: number }) => Promise<void>;
  onInningsCompleted?: (params: { matchId: string; loopNumber: number; innings: number; battingTeam: string; bowlingTeam: string }) => void;
  onBallBroadcasted?: (ball: BallDTO) => void;
}

let advanceHooks: AdvanceHooks = {};

export function registerAdvanceHooks(hooks: AdvanceHooks): void {
  advanceHooks = { ...advanceHooks, ...hooks };
}

interface GeneratedOutcome {
  runsOffBat: number;
  extrasType: ExtraType;
  extrasRuns: number;
  isLegal: boolean;
  isWicket: boolean;
  dismissalType: string | null;
}

function generateDeliveryOutcome(rng: () => number = Math.random): GeneratedOutcome {
  const r = rng();
  if (r < 0.22) return { runsOffBat: 0, extrasType: "none", extrasRuns: 0, isLegal: true, isWicket: false, dismissalType: null };
  if (r < 0.48) return { runsOffBat: 1, extrasType: "none", extrasRuns: 0, isLegal: true, isWicket: false, dismissalType: null };
  if (r < 0.62) return { runsOffBat: 2, extrasType: "none", extrasRuns: 0, isLegal: true, isWicket: false, dismissalType: null };
  if (r < 0.74) return { runsOffBat: 4, extrasType: "none", extrasRuns: 0, isLegal: true, isWicket: false, dismissalType: null };
  if (r < 0.81) return { runsOffBat: 6, extrasType: "none", extrasRuns: 0, isLegal: true, isWicket: false, dismissalType: null };
  if (r < 0.87) {
    const types = ["bowled", "caught", "lbw", "run_out", "stumped"];
    const dismissalType = types[Math.floor(rng() * types.length)] ?? "bowled";
    return { runsOffBat: 0, extrasType: "none", extrasRuns: 0, isLegal: true, isWicket: true, dismissalType };
  }
  if (r < 0.92) {
    return { runsOffBat: 0, extrasType: "wide", extrasRuns: rng() < 0.2 ? 2 : 1, isLegal: false, isWicket: false, dismissalType: null };
  }
  if (r < 0.95) {
    const batRuns = rng() < 0.35 ? 4 : rng() < 0.65 ? 1 : 0;
    return { runsOffBat: batRuns, extrasType: "no_ball", extrasRuns: 1, isLegal: false, isWicket: false, dismissalType: null };
  }
  if (r < 0.98) {
    return { runsOffBat: 0, extrasType: "bye", extrasRuns: rng() < 0.3 ? 4 : 1, isLegal: true, isWicket: false, dismissalType: null };
  }
  return { runsOffBat: 0, extrasType: "leg_bye", extrasRuns: rng() < 0.3 ? 2 : 1, isLegal: true, isWicket: false, dismissalType: null };
}

function resolveCrease(innBalls: BallDTO[], battingTeam: string, bowlingTeam: string, currentOver: number) {
  const lineup = getLineup(battingTeam);
  const bowlers = getLineup(bowlingTeam).bowlers;

  let strikerIdx = 0;
  let nonStrikerIdx = 1;
  let nextBatterIdx = 2;

  for (let i = 0; i < innBalls.length; i++) {
    const b = innBalls[i]!;
    if (b.isWicket) {
      strikerIdx = Math.min(nextBatterIdx, lineup.batters.length - 1);
      nextBatterIdx += 1;
    } else if (b.runsOffBat % 2 === 1) {
      [strikerIdx, nonStrikerIdx] = [nonStrikerIdx, strikerIdx];
    } else if ((b.extrasType === "bye" || b.extrasType === "leg_bye") && b.extrasRuns % 2 === 1) {
      [strikerIdx, nonStrikerIdx] = [nonStrikerIdx, strikerIdx];
    }
    // Rotate strike at end of each completed over
    if (b.isLegal && b.ballInOver === 6) {
      [strikerIdx, nonStrikerIdx] = [nonStrikerIdx, strikerIdx];
    }
  }

  return {
    striker: lineup.batters[strikerIdx] ?? "Batter",
    nonStriker: lineup.batters[nonStrikerIdx] ?? "Batter",
    bowler: bowlers[(currentOver - 1) % bowlers.length] ?? "Bowler",
  };
}

export async function loadScoreboardForBall(matchId: string, ball: BallDTO): Promise<MatchScoreboard> {
  const match = await prisma.match.findUniqueOrThrow({ where: { id: matchId } });
  const loopBalls = await prisma.ball.findMany({
    where: { matchId, loopNumber: ball.loopNumber, seq: { lte: ball.seq } },
    orderBy: { seq: "asc" },
  });
  const dtos = loopBalls.map(ballRowToDto);
  const inn1 = computeInningsScore(dtos.filter((b) => b.innings === 1));
  const battingTeam = ball.innings === 1 ? match.teamA : match.teamB;
  const bowlingTeam = ball.innings === 1 ? match.teamB : match.teamA;
  const targetRuns = ball.innings === 2 ? inn1.runs + 1 : null;

  return computeMatchScoreboard(dtos, {
    loopNumber: ball.loopNumber,
    currentInnings: ball.innings,
    oversPerInnings: match.oversPerInnings,
    battingTeam,
    bowlingTeam,
    targetRuns,
    lastSeq: ball.seq,
  });
}

export async function getMatchSummaryWithScoreboard(match: Match): Promise<MatchSummary> {
  const loopBalls = await prisma.ball.findMany({
    where: { matchId: match.id, loopNumber: match.loopNumber },
    orderBy: { seq: "asc" },
  });
  const dtos = loopBalls.map(ballRowToDto);
  const scoreboard = computeMatchScoreboard(dtos, {
    loopNumber: match.loopNumber,
    currentInnings: match.currentInnings,
    oversPerInnings: match.oversPerInnings,
    battingTeam: match.battingTeam,
    bowlingTeam: match.bowlingTeam,
    targetRuns: match.targetRuns,
    lastSeq: match.nextSeq - 1,
  });

  return {
    id: match.id,
    title: match.title,
    teamA: match.teamA,
    teamB: match.teamB,
    oversPerInnings: match.oversPerInnings,
    status: match.status,
    loopNumber: match.loopNumber,
    currentInnings: match.currentInnings,
    battingTeam: match.battingTeam,
    bowlingTeam: match.bowlingTeam,
    targetRuns: match.targetRuns,
    lastSeq: match.nextSeq - 1,
    currentOver: scoreboard.currentOver,
    nextInnings: scoreboard.nextPredictionTarget.innings,
    nextOver: scoreboard.nextPredictionTarget.over,
    nextLoopNumber: scoreboard.nextPredictionTarget.loopNumber,
    scoreboard,
  };
}

// Per-match in-process serialization so simulator tick and admin /simulate never race
const matchLocks = new Map<string, Promise<unknown>>();

export async function advanceOneBall(
  matchId: string,
  forcedOutcome?: Partial<GeneratedOutcome>,
): Promise<{ ball: BallDTO; scoreboard: MatchScoreboard; inningsEnded: boolean; matchEnded: boolean }> {
  const prev = matchLocks.get(matchId) ?? Promise.resolve();
  let resultPromise: Promise<{ ball: BallDTO; scoreboard: MatchScoreboard; inningsEnded: boolean; matchEnded: boolean }>;

  const task = prev
    .catch(() => undefined)
    .then(async () => {
      const txResult = await prisma.$transaction(async (tx) => {
        const match = await tx.match.findUnique({ where: { id: matchId } });
        if (!match) throw new Error(`Match not found: ${matchId}`);

        const existingLoopRows = await tx.ball.findMany({
          where: { matchId, loopNumber: match.loopNumber },
          orderBy: { seq: "asc" },
        });
        const existingLoopDtos = existingLoopRows.map(ballRowToDto);
        const currentInnBalls = existingLoopDtos.filter((b) => b.innings === match.currentInnings);

        const legalCountBefore = currentInnBalls.filter((b) => b.isLegal).length;
        const over = Math.floor(legalCountBefore / 6) + 1;

        const baseOutcome = generateDeliveryOutcome();
        const outcome: GeneratedOutcome = {
          runsOffBat: forcedOutcome?.runsOffBat ?? baseOutcome.runsOffBat,
          extrasType: forcedOutcome?.extrasType ?? baseOutcome.extrasType,
          extrasRuns: forcedOutcome?.extrasRuns ?? baseOutcome.extrasRuns,
          isLegal: forcedOutcome?.isLegal ?? baseOutcome.isLegal,
          isWicket: forcedOutcome?.isWicket ?? baseOutcome.isWicket,
          dismissalType: forcedOutcome?.dismissalType ?? baseOutcome.dismissalType,
        };

        const legalCountAfter = legalCountBefore + (outcome.isLegal ? 1 : 0);
        const ballInOver = outcome.isLegal
          ? ((legalCountAfter - 1) % 6) + 1
          : (legalCountBefore % 6) + 1;

        const crease = resolveCrease(currentInnBalls, match.battingTeam, match.bowlingTeam, over);
        const seq = match.nextSeq;
        const totalRuns = outcome.runsOffBat + outcome.extrasRuns;

        const createdBall = await tx.ball.create({
          data: {
            matchId,
            seq,
            loopNumber: match.loopNumber,
            innings: match.currentInnings,
            over,
            ballInOver,
            isLegal: outcome.isLegal,
            runsOffBat: outcome.runsOffBat,
            extrasType: outcome.extrasType,
            extrasRuns: outcome.extrasRuns,
            totalRuns,
            isWicket: outcome.isWicket,
            dismissalType: outcome.isWicket ? outcome.dismissalType ?? "bowled" : null,
            striker: crease.striker,
            nonStriker: crease.nonStriker,
            bowler: crease.bowler,
          },
        });

        const ballDto = ballRowToDto(createdBall);
        const updatedLoopDtos = [...existingLoopDtos, ballDto];
        const inn1Balls = updatedLoopDtos.filter((b) => b.innings === 1);
        const inn2Balls = updatedLoopDtos.filter((b) => b.innings === 2);
        const currentInnDtos = match.currentInnings === 1 ? inn1Balls : inn2Balls;
        const currentScore = computeInningsScore(currentInnDtos);

        const inningsEnded = isInningsComplete({
          score: currentScore,
          oversPerInnings: match.oversPerInnings,
          innings: match.currentInnings,
          targetRuns: match.targetRuns,
        });
        const matchEnded = inningsEnded && match.currentInnings === 2;

        // Over ended normally (6 legal balls) OR innings ended early (all out / chase reached)
        const overCompleted = (outcome.isLegal && ballInOver === 6) || inningsEnded;
        const overTotalRuns = currentInnDtos
          .filter((b) => b.over === over)
          .reduce((sum, b) => sum + b.totalRuns, 0);

        // Build scoreboard snapshot AS OF this ball (before rolling to next innings/loop)
        const scoreboard = computeMatchScoreboard(updatedLoopDtos, {
          loopNumber: match.loopNumber,
          currentInnings: match.currentInnings,
          oversPerInnings: match.oversPerInnings,
          battingTeam: match.battingTeam,
          bowlingTeam: match.bowlingTeam,
          targetRuns: match.targetRuns,
          lastSeq: seq,
        });

        // Update next prediction target across innings/loop boundaries
        scoreboard.nextPredictionTarget = getNextPredictionTarget({
          loopNumber: match.loopNumber,
          currentInnings: match.currentInnings,
          oversPerInnings: match.oversPerInnings,
          currentInningsBalls: currentInnDtos,
          inningsEnded,
          matchEnded,
        });

        // Seamlessly transition state so the NEXT tick (<= 2.5s) immediately bowls the next ball!
        // Never pauses longer than 3s, even at innings breaks or match loops.
        if (matchEnded) {
          await tx.match.update({
            where: { id: matchId },
            data: {
              nextSeq: seq + 1,
              loopNumber: match.loopNumber + 1,
              currentInnings: 1,
              battingTeam: match.teamA,
              bowlingTeam: match.teamB,
              targetRuns: null,
              status: "live",
            },
          });
        } else if (inningsEnded) {
          await tx.match.update({
            where: { id: matchId },
            data: {
              nextSeq: seq + 1,
              currentInnings: 2,
              battingTeam: match.teamB,
              bowlingTeam: match.teamA,
              targetRuns: currentScore.runs + 1,
              status: "live",
            },
          });
        } else {
          await tx.match.update({
            where: { id: matchId },
            data: {
              nextSeq: seq + 1,
              status: "live",
            },
          });
        }

        return {
          ballDto,
          scoreboard,
          inningsEnded,
          matchEnded,
          overCompleted,
          overTotalRuns,
          loopNumber: match.loopNumber,
          innings: match.currentInnings,
          over,
          battingTeam: match.battingTeam,
          bowlingTeam: match.bowlingTeam,
        };
      });

      // Step 2: Broadcast saved ball IMMEDIATELY (never blocked by AI commentary or summaries!)
      const hub = getWsHub();
      if (hub) {
        const wsMsg: WsServerMessage = {
          type: "ball",
          ...txResult.ballDto,
          scoreboard: txResult.scoreboard,
          inningsEnded: txResult.inningsEnded,
          matchEnded: txResult.matchEnded,
        };
        await hub.broadcast(matchId, wsMsg);
      }

      // Step 3: Trigger prediction scoring synchronously on completed over (fast DB transaction)
      if (txResult.overCompleted && advanceHooks.onOverCompleted) {
        try {
          await advanceHooks.onOverCompleted({
            matchId,
            loopNumber: txResult.loopNumber,
            innings: txResult.innings,
            over: txResult.over,
            totalRuns: txResult.overTotalRuns,
          });
        } catch (err) {
          console.error("Prediction scoring hook failed:", err);
        }
      }

      // Step 4: Fire async non-blocking AI commentary & innings summary
      if (advanceHooks.onBallBroadcasted) {
        advanceHooks.onBallBroadcasted(txResult.ballDto);
      }
      if (txResult.inningsEnded && advanceHooks.onInningsCompleted) {
        advanceHooks.onInningsCompleted({
          matchId,
          loopNumber: txResult.loopNumber,
          innings: txResult.innings,
          battingTeam: txResult.battingTeam,
          bowlingTeam: txResult.bowlingTeam,
        });
      }

      return {
        ball: txResult.ballDto,
        scoreboard: txResult.scoreboard,
        inningsEnded: txResult.inningsEnded,
        matchEnded: txResult.matchEnded,
      };
    });

  resultPromise = task;
  matchLocks.set(matchId, task);
  try {
    return await resultPromise;
  } finally {
    if (matchLocks.get(matchId) === task) {
      matchLocks.delete(matchId);
    }
  }
}
