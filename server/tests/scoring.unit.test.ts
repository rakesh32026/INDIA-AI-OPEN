import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  computeInningsScore,
  computeRunRate,
  formatOvers,
  getNextPredictionTarget,
  isInningsComplete,
  type ScoringBallInput,
} from "@krikbuzz/shared";

function ball(overrides: Partial<ScoringBallInput> & { seq: number }): ScoringBallInput {
  const isLegal = overrides.isLegal ?? (overrides.extrasType !== "wide" && overrides.extrasType !== "no_ball");
  const runsOffBat = overrides.runsOffBat ?? 0;
  const extrasRuns = overrides.extrasRuns ?? 0;
  return {
    loopNumber: 1,
    innings: 1,
    over: 1,
    ballInOver: 1,
    isLegal,
    runsOffBat,
    extrasType: "none",
    extrasRuns,
    totalRuns: runsOffBat + extrasRuns,
    isWicket: false,
    dismissalType: null,
    striker: "V. Kohli",
    nonStriker: "R. Sharma",
    bowler: "M. Starc",
    ...overrides,
  };
}

describe("Phase 2: Pure scoring & over logic unit tests", () => {
  it("formatOvers and computeRunRate handle edge cases and legal balls only", () => {
    assert.equal(formatOvers(0), "0.0");
    assert.equal(formatOvers(1), "0.1");
    assert.equal(formatOvers(6), "1.0");
    assert.equal(formatOvers(14), "2.2");
    assert.equal(computeRunRate(0, 0), 0);
    assert.equal(computeRunRate(12, 6), 12);
    assert.equal(computeRunRate(10, 4), 15);
  });

  it("handles wides, no-balls, byes, leg-byes, and wickets accurately", () => {
    const balls: ScoringBallInput[] = [
      // Legal 4
      ball({ seq: 1, ballInOver: 1, runsOffBat: 4 }),
      // Wide (1 penalty + 1 extra = 2), NOT legal, NOT batter ball faced
      ball({ seq: 2, ballInOver: 2, extrasType: "wide", extrasRuns: 2, isLegal: false }),
      // No-ball (1 penalty) + 4 off bat = 5 total, NOT legal, IS batter ball faced
      ball({ seq: 3, ballInOver: 2, runsOffBat: 4, extrasType: "no_ball", extrasRuns: 1, isLegal: false }),
      // Bye (4), IS legal, NOT charged to bowler, NOT batter runs
      ball({ seq: 4, ballInOver: 2, extrasType: "bye", extrasRuns: 4, isLegal: true }),
      // Leg-bye (1), IS legal, NOT charged to bowler
      ball({ seq: 5, ballInOver: 3, extrasType: "leg_bye", extrasRuns: 1, isLegal: true }),
      // Bowled wicket (legal, counts for bowler)
      ball({ seq: 6, ballInOver: 4, isWicket: true, dismissalType: "bowled" }),
      // Run out (legal, team wicket YES, bowler wicket NO)
      ball({ seq: 7, ballInOver: 5, isWicket: true, dismissalType: "run_out", striker: "S. Yadav" }),
    ];

    const score = computeInningsScore(balls);
    // Total runs: 4 + 2 + 5 + 4 + 1 + 0 + 0 = 16
    assert.equal(score.runs, 16);
    assert.equal(score.wickets, 2);
    // Legal balls: seq 1, 4, 5, 6, 7 = 5 legal balls (0.5)
    assert.equal(score.legalBalls, 5);
    assert.equal(score.overs, "0.5");
    assert.equal(score.runRate, 19.2);

    assert.deepEqual(score.extras, { wides: 2, noBalls: 1, byes: 4, legByes: 1, total: 8 });

    const kohli = score.batters.find((b) => b.name === "V. Kohli")!;
    assert.equal(kohli.runs, 8); // 4 + 4
    assert.equal(kohli.balls, 5); // seq 1, 3, 4, 5, 6 (wide excluded!)
    assert.equal(kohli.fours, 2);
    assert.equal(kohli.isOut, true);

    const starc = score.bowlers.find((bw) => bw.name === "M. Starc")!;
    assert.equal(starc.legalBalls, 5);
    assert.equal(starc.runsConceded, 11); // 4 + 2(wide) + 5(nb+4); byes/leg-byes excluded
    assert.equal(starc.wickets, 1); // bowled counts, run_out does NOT
  });

  it("tracks over totals INCLUDING all extras and marks over complete at 6 legal balls", () => {
    const balls: ScoringBallInput[] = [
      ball({ seq: 1, over: 1, ballInOver: 1, runsOffBat: 2 }),
      ball({ seq: 2, over: 1, ballInOver: 2, extrasType: "wide", extrasRuns: 1, isLegal: false }),
      ball({ seq: 3, over: 1, ballInOver: 2, runsOffBat: 1 }),
      ball({ seq: 4, over: 1, ballInOver: 3, extrasType: "bye", extrasRuns: 2 }),
      ball({ seq: 5, over: 1, ballInOver: 4, runsOffBat: 0 }),
      ball({ seq: 6, over: 1, ballInOver: 5, runsOffBat: 0 }),
      ball({ seq: 7, over: 1, ballInOver: 6, runsOffBat: 1 }),
    ];
    const score = computeInningsScore(balls);
    assert.equal(score.overSummaries.length, 1);
    assert.equal(score.overSummaries[0]!.runs, 7); // 2 + 1(w) + 1 + 2(b) + 1
    assert.equal(score.overSummaries[0]!.legalBalls, 6);
    assert.equal(score.overSummaries[0]!.complete, true);
  });

  it("getNextPredictionTarget handles normal overs AND innings/loop boundaries", () => {
    // Before first ball of loop 1 innings 1
    assert.deepEqual(
      getNextPredictionTarget({ loopNumber: 1, currentInnings: 1, oversPerInnings: 5, currentInningsBalls: [] }),
      { loopNumber: 1, innings: 1, over: 1 },
    );

    // Wide on very first delivery of over 1 locks over 1 immediately -> next is over 2
    assert.deepEqual(
      getNextPredictionTarget({
        loopNumber: 1,
        currentInnings: 1,
        oversPerInnings: 5,
        currentInningsBalls: [ball({ seq: 1, over: 1, extrasType: "wide", extrasRuns: 1, isLegal: false })],
      }),
      { loopNumber: 1, innings: 1, over: 2 },
    );

    // During last over (over 5) of innings 1 -> target is innings 2 over 1 (same loop)
    assert.deepEqual(
      getNextPredictionTarget({
        loopNumber: 1,
        currentInnings: 1,
        oversPerInnings: 5,
        currentInningsBalls: [ball({ seq: 25, over: 5, ballInOver: 1 })],
      }),
      { loopNumber: 1, innings: 2, over: 1 },
    );

    // Innings 1 ended early (all out in over 3) -> innings 2 over 1
    assert.deepEqual(
      getNextPredictionTarget({
        loopNumber: 1,
        currentInnings: 1,
        oversPerInnings: 5,
        currentInningsBalls: [ball({ seq: 15, over: 3, isWicket: true })],
        inningsEnded: true,
      }),
      { loopNumber: 1, innings: 2, over: 1 },
    );

    // During last over (over 5) of innings 2 -> next loop innings 1 over 1
    assert.deepEqual(
      getNextPredictionTarget({
        loopNumber: 3,
        currentInnings: 2,
        oversPerInnings: 5,
        currentInningsBalls: [ball({ seq: 99, loopNumber: 3, innings: 2, over: 5, ballInOver: 1 })],
      }),
      { loopNumber: 4, innings: 1, over: 1 },
    );

    // Early chase completion in innings 2 over 2 -> next loop innings 1 over 1
    assert.deepEqual(
      getNextPredictionTarget({
        loopNumber: 2,
        currentInnings: 2,
        oversPerInnings: 5,
        currentInningsBalls: [ball({ seq: 70, loopNumber: 2, innings: 2, over: 2, runsOffBat: 6 })],
        inningsEnded: true,
        matchEnded: true,
      }),
      { loopNumber: 3, innings: 1, over: 1 },
    );
  });

  it("isInningsComplete detects overs end, all-out, and chase completion", () => {
    assert.equal(isInningsComplete({ score: { runs: 40, wickets: 2, legalBalls: 29 }, oversPerInnings: 5, innings: 1, targetRuns: null }), false);
    assert.equal(isInningsComplete({ score: { runs: 40, wickets: 2, legalBalls: 30 }, oversPerInnings: 5, innings: 1, targetRuns: null }), true);
    assert.equal(isInningsComplete({ score: { runs: 12, wickets: 10, legalBalls: 11 }, oversPerInnings: 5, innings: 1, targetRuns: null }), true);
    assert.equal(isInningsComplete({ score: { runs: 45, wickets: 1, legalBalls: 15 }, oversPerInnings: 5, innings: 2, targetRuns: 45 }), true);
    assert.equal(isInningsComplete({ score: { runs: 44, wickets: 1, legalBalls: 15 }, oversPerInnings: 5, innings: 2, targetRuns: 45 }), false);
  });
});
