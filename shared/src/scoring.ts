import type {
  BallDTO,
  BatterStats,
  BowlerStats,
  ExtrasBreakdown,
  InningsScore,
  MatchScoreboard,
  OverSummary,
  PredictionTarget,
} from "./index";

export type ScoringBallInput = Pick<
  BallDTO,
  | "seq"
  | "loopNumber"
  | "innings"
  | "over"
  | "ballInOver"
  | "isLegal"
  | "runsOffBat"
  | "extrasType"
  | "extrasRuns"
  | "totalRuns"
  | "isWicket"
  | "dismissalType"
  | "striker"
  | "nonStriker"
  | "bowler"
>;

export function formatOvers(legalBalls: number): string {
  const safe = Math.max(0, Math.floor(legalBalls));
  return `${Math.floor(safe / 6)}.${safe % 6}`;
}

export function computeRunRate(runs: number, legalBalls: number): number {
  if (legalBalls <= 0) return 0;
  return Number(((runs * 6) / legalBalls).toFixed(2));
}

export function isBowlerWicket(dismissalType: string | null): boolean {
  if (!dismissalType) return true;
  const normalized = dismissalType.toLowerCase();
  return normalized !== "run_out" && normalized !== "retired_out" && normalized !== "obstructing_field";
}

export function computeInningsScore(balls: ScoringBallInput[]): InningsScore {
  let runs = 0;
  let wickets = 0;
  let legalBalls = 0;

  const extras: ExtrasBreakdown = { wides: 0, noBalls: 0, byes: 0, legByes: 0, total: 0 };
  const batterMap = new Map<string, BatterStats>();
  const bowlerMap = new Map<string, BowlerStats>();
  const overMap = new Map<number, OverSummary>();

  const ensureBatter = (name: string): BatterStats => {
    let b = batterMap.get(name);
    if (!b) {
      b = { name, runs: 0, balls: 0, fours: 0, sixes: 0, strikeRate: 0, isOut: false, dismissalType: null };
      batterMap.set(name, b);
    }
    return b;
  };

  const ensureBowler = (name: string): BowlerStats => {
    let bw = bowlerMap.get(name);
    if (!bw) {
      bw = { name, legalBalls: 0, overs: "0.0", runsConceded: 0, wickets: 0, economy: 0 };
      bowlerMap.set(name, bw);
    }
    return bw;
  };

  for (const ball of balls) {
    const total = ball.runsOffBat + ball.extrasRuns;
    runs += total;

    if (ball.isLegal) {
      legalBalls += 1;
    }

    if (ball.extrasType === "wide") {
      extras.wides += ball.extrasRuns;
      extras.total += ball.extrasRuns;
    } else if (ball.extrasType === "no_ball") {
      extras.noBalls += ball.extrasRuns;
      extras.total += ball.extrasRuns;
    } else if (ball.extrasType === "bye") {
      extras.byes += ball.extrasRuns;
      extras.total += ball.extrasRuns;
    } else if (ball.extrasType === "leg_bye") {
      extras.legByes += ball.extrasRuns;
      extras.total += ball.extrasRuns;
    }

    const batter = ensureBatter(ball.striker);
    batter.runs += ball.runsOffBat;
    // Wides do not count as a ball faced by the batter; no-balls and legal deliveries do
    if (ball.extrasType !== "wide") {
      batter.balls += 1;
    }
    if (ball.runsOffBat === 4) batter.fours += 1;
    if (ball.runsOffBat === 6) batter.sixes += 1;
    batter.strikeRate = batter.balls > 0 ? Number(((batter.runs * 100) / batter.balls).toFixed(2)) : 0;

    if (ball.isWicket) {
      wickets += 1;
      batter.isOut = true;
      batter.dismissalType = ball.dismissalType ?? "out";
    }

    const bowler = ensureBowler(ball.bowler);
    if (ball.isLegal) {
      bowler.legalBalls += 1;
      bowler.overs = formatOvers(bowler.legalBalls);
    }
    // Byes & leg-byes are NOT charged to the bowler
    if (ball.extrasType === "wide" || ball.extrasType === "no_ball") {
      bowler.runsConceded += ball.runsOffBat + ball.extrasRuns;
    } else {
      bowler.runsConceded += ball.runsOffBat;
    }
    if (ball.isWicket && isBowlerWicket(ball.dismissalType)) {
      bowler.wickets += 1;
    }
    bowler.economy = computeRunRate(bowler.runsConceded, bowler.legalBalls);

    let ov = overMap.get(ball.over);
    if (!ov) {
      ov = { over: ball.over, runs: 0, legalBalls: 0, wickets: 0, complete: false };
      overMap.set(ball.over, ov);
    }
    ov.runs += total;
    if (ball.isLegal) ov.legalBalls += 1;
    if (ball.isWicket) ov.wickets += 1;
    if (ov.legalBalls >= 6) ov.complete = true;
  }

  return {
    runs,
    wickets,
    legalBalls,
    overs: formatOvers(legalBalls),
    runRate: computeRunRate(runs, legalBalls),
    extras,
    batters: Array.from(batterMap.values()),
    bowlers: Array.from(bowlerMap.values()),
    overSummaries: Array.from(overMap.values()).sort((a, b) => a.over - b.over),
  };
}

/**
 * Determines the EXACT next over that fans are allowed to predict.
 * Rule: an over locks the moment its FIRST delivery happens (even if wide/no-ball).
 * Cross-boundary rules:
 *  - During (or after) the last over of innings 1 -> innings 2 over 1 (same loop)
 *  - During (or after) the last over of innings 2 (or early chase/all-out) -> next loop innings 1 over 1
 */
export function getNextPredictionTarget(params: {
  loopNumber: number;
  currentInnings: number;
  oversPerInnings: number;
  currentInningsBalls: ScoringBallInput[];
  inningsEnded?: boolean;
  matchEnded?: boolean;
}): PredictionTarget {
  const { loopNumber, currentInnings, oversPerInnings, currentInningsBalls, inningsEnded, matchEnded } = params;

  if (matchEnded) {
    return { loopNumber: loopNumber + 1, innings: 1, over: 1 };
  }
  if (inningsEnded) {
    if (currentInnings === 1) {
      return { loopNumber, innings: 2, over: 1 };
    }
    return { loopNumber: loopNumber + 1, innings: 1, over: 1 };
  }

  // No delivery bowled yet in this innings -> over 1 is still open!
  if (currentInningsBalls.length === 0) {
    return { loopNumber, innings: currentInnings, over: 1 };
  }

  const maxOverStarted = currentInningsBalls.reduce((max, b) => (b.over > max ? b.over : max), 0);

  if (maxOverStarted >= oversPerInnings) {
    // Last over of the current innings has already started -> roll to next boundary
    if (currentInnings === 1) {
      return { loopNumber, innings: 2, over: 1 };
    }
    return { loopNumber: loopNumber + 1, innings: 1, over: 1 };
  }

  return { loopNumber, innings: currentInnings, over: maxOverStarted + 1 };
}

export function isInningsComplete(params: {
  score: Pick<InningsScore, "runs" | "wickets" | "legalBalls">;
  oversPerInnings: number;
  innings: number;
  targetRuns: number | null;
}): boolean {
  const { score, oversPerInnings, innings, targetRuns } = params;
  if (score.wickets >= 10) return true;
  if (score.legalBalls >= oversPerInnings * 6) return true;
  if (innings === 2 && targetRuns !== null && score.runs >= targetRuns) return true;
  return false;
}

export function computeMatchScoreboard(
  allBallsInLoop: ScoringBallInput[],
  meta: {
    loopNumber: number;
    currentInnings: number;
    oversPerInnings: number;
    battingTeam: string;
    bowlingTeam: string;
    targetRuns: number | null;
    lastSeq: number;
  },
): MatchScoreboard {
  const loopBalls = allBallsInLoop.filter((b) => b.loopNumber === meta.loopNumber);
  const inn1Balls = loopBalls.filter((b) => b.innings === 1);
  const inn2Balls = loopBalls.filter((b) => b.innings === 2);

  const innings1 = computeInningsScore(inn1Balls);
  const innings2 = computeInningsScore(inn2Balls);

  const currentScore = meta.currentInnings === 1 ? innings1 : innings2;
  const currentBalls = meta.currentInnings === 1 ? inn1Balls : inn2Balls;

  const maxBalls = meta.oversPerInnings * 6;
  const ballsRemaining = Math.max(0, maxBalls - currentScore.legalBalls);
  const runsNeeded =
    meta.currentInnings === 2 && meta.targetRuns !== null
      ? Math.max(0, meta.targetRuns - currentScore.runs)
      : null;

  const maxOverStarted = currentBalls.reduce((max, b) => (b.over > max ? b.over : max), 0);
  const currentOver = currentBalls.length === 0 ? 1 : maxOverStarted;

  const nextPredictionTarget = getNextPredictionTarget({
    loopNumber: meta.loopNumber,
    currentInnings: meta.currentInnings,
    oversPerInnings: meta.oversPerInnings,
    currentInningsBalls: currentBalls,
  });

  return {
    loopNumber: meta.loopNumber,
    currentInnings: meta.currentInnings,
    oversPerInnings: meta.oversPerInnings,
    battingTeam: meta.battingTeam,
    bowlingTeam: meta.bowlingTeam,
    targetRuns: meta.targetRuns,
    runsNeeded,
    ballsRemaining,
    runs: currentScore.runs,
    wickets: currentScore.wickets,
    legalBalls: currentScore.legalBalls,
    overs: currentScore.overs,
    runRate: currentScore.runRate,
    innings1,
    innings2,
    currentOver,
    nextPredictionTarget,
    lastSeq: meta.lastSeq,
  };
}
