package com.krikbuzz.domain;

import com.krikbuzz.model.Models.*;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.*;

/**
 * Pure cricket scoring, over calculation, run rate, and prediction target logic.
 * Zero database or I/O dependencies — fully unit-tested.
 */
public final class ScoringEngine {
    private ScoringEngine() {}

    public static String formatOvers(int legalBalls) {
        int safe = Math.max(0, legalBalls);
        return (safe / 6) + "." + (safe % 6);
    }

    public static double computeRunRate(int runs, int legalBalls) {
        if (legalBalls <= 0) return 0.0;
        return round2((runs * 6.0) / legalBalls);
    }

    public static double round2(double value) {
        return BigDecimal.valueOf(value).setScale(2, RoundingMode.HALF_UP).doubleValue();
    }

    public static boolean isBowlerWicket(String dismissalType) {
        if (dismissalType == null || dismissalType.isBlank()) return true;
        String d = dismissalType.toLowerCase(Locale.ROOT);
        return !d.equals("run_out") && !d.equals("retired_out") && !d.equals("obstructing_field");
    }

    private static final class MutableBatter {
        final String name;
        int runs, balls, fours, sixes;
        boolean isOut;
        String dismissalType;

        MutableBatter(String name) {
            this.name = name;
        }

        BatterStats toImmutable() {
            double sr = balls > 0 ? round2((runs * 100.0) / balls) : 0.0;
            return new BatterStats(name, runs, balls, fours, sixes, sr, isOut, dismissalType);
        }
    }

    private static final class MutableBowler {
        final String name;
        int legalBalls, runsConceded, wickets;

        MutableBowler(String name) {
            this.name = name;
        }

        BowlerStats toImmutable() {
            return new BowlerStats(
                    name,
                    legalBalls,
                    formatOvers(legalBalls),
                    runsConceded,
                    wickets,
                    computeRunRate(runsConceded, legalBalls)
            );
        }
    }

    private static final class MutableOver {
        final int over;
        int runs, legalBalls, wickets;

        MutableOver(int over) {
            this.over = over;
        }

        OverSummary toImmutable() {
            return new OverSummary(over, runs, legalBalls, wickets, legalBalls >= 6);
        }
    }

    public static InningsScore computeInningsScore(List<BallDTO> balls) {
        int runs = 0, wickets = 0, legalBalls = 0;
        int wides = 0, noBalls = 0, byes = 0, legByes = 0;

        Map<String, MutableBatter> batters = new LinkedHashMap<>();
        Map<String, MutableBowler> bowlers = new LinkedHashMap<>();
        Map<Integer, MutableOver> overs = new TreeMap<>();

        for (BallDTO b : balls) {
            int total = b.runsOffBat() + b.extrasRuns();
            runs += total;
            if (b.isLegal()) legalBalls++;

            switch (b.extrasType()) {
                case "wide" -> wides += b.extrasRuns();
                case "no_ball" -> noBalls += b.extrasRuns();
                case "bye" -> byes += b.extrasRuns();
                case "leg_bye" -> legByes += b.extrasRuns();
                default -> {}
            }

            MutableBatter batter = batters.computeIfAbsent(b.striker(), MutableBatter::new);
            batter.runs += b.runsOffBat();
            // Wides do NOT count as balls faced by batter; no-balls & legal balls do
            if (!"wide".equals(b.extrasType())) {
                batter.balls++;
            }
            if (b.runsOffBat() == 4) batter.fours++;
            if (b.runsOffBat() == 6) batter.sixes++;
            if (b.isWicket()) {
                wickets++;
                batter.isOut = true;
                batter.dismissalType = b.dismissalType() != null ? b.dismissalType() : "out";
            }

            MutableBowler bowler = bowlers.computeIfAbsent(b.bowler(), MutableBowler::new);
            if (b.isLegal()) bowler.legalBalls++;
            // Byes & leg-byes are NOT charged against the bowler
            if ("wide".equals(b.extrasType()) || "no_ball".equals(b.extrasType())) {
                bowler.runsConceded += b.runsOffBat() + b.extrasRuns();
            } else {
                bowler.runsConceded += b.runsOffBat();
            }
            if (b.isWicket() && isBowlerWicket(b.dismissalType())) {
                bowler.wickets++;
            }

            MutableOver ov = overs.computeIfAbsent(b.over(), MutableOver::new);
            ov.runs += total;
            if (b.isLegal()) ov.legalBalls++;
            if (b.isWicket()) ov.wickets++;
        }

        ExtrasBreakdown extras = new ExtrasBreakdown(wides, noBalls, byes, legByes, wides + noBalls + byes + legByes);
        List<BatterStats> batterList = batters.values().stream().map(MutableBatter::toImmutable).toList();
        List<BowlerStats> bowlerList = bowlers.values().stream().map(MutableBowler::toImmutable).toList();
        List<OverSummary> overList = overs.values().stream().map(MutableOver::toImmutable).toList();

        return new InningsScore(runs, wickets, legalBalls, formatOvers(legalBalls), computeRunRate(runs, legalBalls), extras, batterList, bowlerList, overList);
    }

    public static PredictionTarget getNextPredictionTarget(
            int loopNumber,
            int currentInnings,
            int oversPerInnings,
            List<BallDTO> currentInningsBalls,
            boolean inningsEnded,
            boolean matchEnded
    ) {
        if (matchEnded) {
            return new PredictionTarget(loopNumber + 1, 1, 1);
        }
        if (inningsEnded) {
            return currentInnings == 1
                    ? new PredictionTarget(loopNumber, 2, 1)
                    : new PredictionTarget(loopNumber + 1, 1, 1);
        }
        if (currentInningsBalls.isEmpty()) {
            return new PredictionTarget(loopNumber, currentInnings, 1);
        }
        int maxOverStarted = currentInningsBalls.stream().mapToInt(BallDTO::over).max().orElse(0);
        if (maxOverStarted >= oversPerInnings) {
            return currentInnings == 1
                    ? new PredictionTarget(loopNumber, 2, 1)
                    : new PredictionTarget(loopNumber + 1, 1, 1);
        }
        return new PredictionTarget(loopNumber, currentInnings, maxOverStarted + 1);
    }

    public static boolean isInningsComplete(InningsScore score, int oversPerInnings, int innings, Integer targetRuns) {
        if (score.wickets() >= 10) return true;
        if (score.legalBalls() >= oversPerInnings * 6) return true;
        return innings == 2 && targetRuns != null && score.runs() >= targetRuns;
    }

    public static MatchScoreboard computeMatchScoreboard(
            List<BallDTO> allBallsInLoop,
            int loopNumber,
            int currentInnings,
            int oversPerInnings,
            String battingTeam,
            String bowlingTeam,
            Integer targetRuns,
            int lastSeq
    ) {
        List<BallDTO> inn1Balls = allBallsInLoop.stream().filter(b -> b.loopNumber() == loopNumber && b.innings() == 1).toList();
        List<BallDTO> inn2Balls = allBallsInLoop.stream().filter(b -> b.loopNumber() == loopNumber && b.innings() == 2).toList();

        InningsScore innings1 = computeInningsScore(inn1Balls);
        InningsScore innings2 = computeInningsScore(inn2Balls);

        InningsScore current = currentInnings == 1 ? innings1 : innings2;
        List<BallDTO> currentBalls = currentInnings == 1 ? inn1Balls : inn2Balls;

        int maxBalls = oversPerInnings * 6;
        int ballsRemaining = Math.max(0, maxBalls - current.legalBalls());
        Integer runsNeeded = (currentInnings == 2 && targetRuns != null)
                ? Math.max(0, targetRuns - current.runs())
                : null;

        int currentOver = currentBalls.isEmpty()
                ? 1
                : currentBalls.stream().mapToInt(BallDTO::over).max().orElse(1);

        PredictionTarget nextTarget = getNextPredictionTarget(loopNumber, currentInnings, oversPerInnings, currentBalls, false, false);

        return new MatchScoreboard(
                loopNumber,
                currentInnings,
                oversPerInnings,
                battingTeam,
                bowlingTeam,
                targetRuns,
                runsNeeded,
                ballsRemaining,
                current.runs(),
                current.wickets(),
                current.legalBalls(),
                current.overs(),
                current.runRate(),
                innings1,
                innings2,
                currentOver,
                nextTarget,
                lastSeq
        );
    }
}
