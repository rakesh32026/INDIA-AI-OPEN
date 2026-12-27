package com.krikbuzz.domain;

import java.util.List;

public final class PredictionRules {
    public static final List<String> BUCKETS = List.of("0-5", "6-10", "11+");

    private PredictionRules() {}

    public static boolean isValidBucket(String bucket) {
        return bucket != null && BUCKETS.contains(bucket);
    }

    public static String classifyRunsBucket(int totalRunsInOver) {
        if (totalRunsInOver <= 5) return "0-5";
        if (totalRunsInOver <= 10) return "6-10";
        return "11+";
    }

    public static int scorePrediction(String predictedBucket, int actualRunsInOver) {
        String actualBucket = classifyRunsBucket(actualRunsInOver);
        int predIdx = BUCKETS.indexOf(predictedBucket);
        int actualIdx = BUCKETS.indexOf(actualBucket);
        if (predIdx < 0 || actualIdx < 0) {
            throw new IllegalArgumentException("Invalid prediction bucket: " + predictedBucket);
        }
        int diff = Math.abs(predIdx - actualIdx);
        if (diff == 0) return 10;
        if (diff == 1) return 3;
        return 0;
    }
}
