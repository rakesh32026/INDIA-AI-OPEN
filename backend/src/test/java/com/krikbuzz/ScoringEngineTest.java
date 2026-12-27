package com.krikbuzz;

import com.krikbuzz.domain.ScoringEngine;
import com.krikbuzz.model.Models.*;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

class ScoringEngineTest {
    private static BallDTO ball(int seq, int over, int ballInOver, int runsOffBat, String extrasType, int extrasRuns, boolean isLegal, boolean isWicket, String dismissal, String striker) {
        return new BallDTO("id" + seq, "demo", seq, 1, 1, over, ballInOver, isLegal, runsOffBat, extrasType, extrasRuns, runsOffBat + extrasRuns, isWicket, dismissal, striker, "R. Sharma", "M. Starc", null, null, null);
    }

    @Test
    void formatOversAndRunRate() {
        assertEquals("0.0", ScoringEngine.formatOvers(0));
        assertEquals("0.1", ScoringEngine.formatOvers(1));
        assertEquals("1.0", ScoringEngine.formatOvers(6));
        assertEquals("2.2", ScoringEngine.formatOvers(14));
        assertEquals(0.0, ScoringEngine.computeRunRate(0, 0));
        assertEquals(12.0, ScoringEngine.computeRunRate(12, 6));
        assertEquals(15.0, ScoringEngine.computeRunRate(10, 4));
    }

    @Test
    void handlesWidesNoBallsByesLegByesAndWickets() {
        List<BallDTO> balls = List.of(
                ball(1, 1, 1, 4, "none", 0, true, false, null, "V. Kohli"),
                ball(2, 1, 2, 0, "wide", 2, false, false, null, "V. Kohli"),
                ball(3, 1, 2, 4, "no_ball", 1, false, false, null, "V. Kohli"),
                ball(4, 1, 2, 0, "bye", 4, true, false, null, "V. Kohli"),
                ball(5, 1, 3, 0, "leg_bye", 1, true, false, null, "V. Kohli"),
                ball(6, 1, 4, 0, "none", 0, true, true, "bowled", "V. Kohli"),
                ball(7, 1, 5, 0, "none", 0, true, true, "run_out", "S. Yadav")
        );

        InningsScore score = ScoringEngine.computeInningsScore(balls);
        assertEquals(16, score.runs());
        assertEquals(2, score.wickets());
        assertEquals(5, score.legalBalls());
        assertEquals("0.5", score.overs());
        assertEquals(19.2, score.runRate());
        assertEquals(new ExtrasBreakdown(2, 1, 4, 1, 8), score.extras());

        BatterStats kohli = score.batters().stream().filter(b -> b.name().equals("V. Kohli")).findFirst().orElseThrow();
        assertEquals(8, kohli.runs());
        assertEquals(5, kohli.balls()); // wide excluded
        assertTrue(kohli.isOut());

        BowlerStats starc = score.bowlers().stream().filter(b -> b.name().equals("M. Starc")).findFirst().orElseThrow();
        assertEquals(11, starc.runsConceded()); // byes & leg-byes excluded
        assertEquals(1, starc.wickets()); // run_out excluded
    }

    @Test
    void nextPredictionTargetCrossesBoundaries() {
        assertEquals(new PredictionTarget(1, 1, 1), ScoringEngine.getNextPredictionTarget(1, 1, 5, List.of(), false, false));
        // First delivery wide locks over 1 immediately -> next is over 2
        assertEquals(new PredictionTarget(1, 1, 2), ScoringEngine.getNextPredictionTarget(1, 1, 5, List.of(ball(1, 1, 1, 0, "wide", 1, false, false, null, "A")), false, false));
        // Last over of innings 1 -> innings 2 over 1
        assertEquals(new PredictionTarget(1, 2, 1), ScoringEngine.getNextPredictionTarget(1, 1, 5, List.of(ball(25, 5, 1, 1, "none", 0, true, false, null, "A")), false, false));
        // Last over of innings 2 -> next loop innings 1 over 1
        assertEquals(new PredictionTarget(4, 1, 1), ScoringEngine.getNextPredictionTarget(3, 2, 5, List.of(ball(99, 5, 1, 1, "none", 0, true, false, null, "A")), false, false));
        // Early chase completion -> next loop innings 1 over 1
        assertEquals(new PredictionTarget(3, 1, 1), ScoringEngine.getNextPredictionTarget(2, 2, 5, List.of(ball(70, 2, 3, 6, "none", 0, true, false, null, "A")), true, true));
    }

    @Test
    void detectsInningsCompletion() {
        ExtrasBreakdown e = new ExtrasBreakdown(0, 0, 0, 0, 0);
        assertFalse(ScoringEngine.isInningsComplete(new InningsScore(40, 2, 29, "4.5", 8.28, e, List.of(), List.of(), List.of()), 5, 1, null));
        assertTrue(ScoringEngine.isInningsComplete(new InningsScore(40, 2, 30, "5.0", 8.0, e, List.of(), List.of(), List.of()), 5, 1, null));
        assertTrue(ScoringEngine.isInningsComplete(new InningsScore(12, 10, 11, "1.5", 6.55, e, List.of(), List.of(), List.of()), 5, 1, null));
        assertTrue(ScoringEngine.isInningsComplete(new InningsScore(45, 1, 15, "2.3", 18.0, e, List.of(), List.of(), List.of()), 5, 2, 45));
    }
}
