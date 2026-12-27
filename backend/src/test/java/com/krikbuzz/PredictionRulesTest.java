package com.krikbuzz;

import com.krikbuzz.domain.PredictionRules;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.*;

class PredictionRulesTest {
    @Test
    void classifiesBucketsCorrectly() {
        assertEquals("0-5", PredictionRules.classifyRunsBucket(0));
        assertEquals("0-5", PredictionRules.classifyRunsBucket(5));
        assertEquals("6-10", PredictionRules.classifyRunsBucket(6));
        assertEquals("6-10", PredictionRules.classifyRunsBucket(10));
        assertEquals("11+", PredictionRules.classifyRunsBucket(11));
    }

    @Test
    void scoresExactAdjacentAndOpposite() {
        assertEquals(10, PredictionRules.scorePrediction("6-10", 8));
        assertEquals(3, PredictionRules.scorePrediction("0-5", 7));
        assertEquals(3, PredictionRules.scorePrediction("11+", 9));
        assertEquals(0, PredictionRules.scorePrediction("0-5", 14));
        assertEquals(0, PredictionRules.scorePrediction("11+", 3));
    }
}
