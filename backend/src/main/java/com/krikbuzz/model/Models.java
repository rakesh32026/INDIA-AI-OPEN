package com.krikbuzz.model;

import java.util.List;

public final class Models {
    private Models() {}

    public record PublicUser(String id, String email, String name, String role, String createdAt) {}

    public record AuthUserClaims(String sub, String email, String name, String role) {}

    public record BallDTO(
            String id,
            String matchId,
            int seq,
            int loopNumber,
            int innings,
            int over,
            int ballInOver,
            boolean isLegal,
            int runsOffBat,
            String extrasType,
            int extrasRuns,
            int totalRuns,
            boolean isWicket,
            String dismissalType,
            String striker,
            String nonStriker,
            String bowler,
            String commentary,
            String commentarySrc,
            String createdAt
    ) {}

    public record BatterStats(
            String name,
            int runs,
            int balls,
            int fours,
            int sixes,
            double strikeRate,
            boolean isOut,
            String dismissalType
    ) {}

    public record BowlerStats(
            String name,
            int legalBalls,
            String overs,
            int runsConceded,
            int wickets,
            double economy
    ) {}

    public record OverSummary(
            int over,
            int runs,
            int legalBalls,
            int wickets,
            boolean complete
    ) {}

    public record ExtrasBreakdown(int wides, int noBalls, int byes, int legByes, int total) {}

    public record InningsScore(
            int runs,
            int wickets,
            int legalBalls,
            String overs,
            double runRate,
            ExtrasBreakdown extras,
            List<BatterStats> batters,
            List<BowlerStats> bowlers,
            List<OverSummary> overSummaries
    ) {}

    public record PredictionTarget(int loopNumber, int innings, int over) {}

    public record MatchScoreboard(
            int loopNumber,
            int currentInnings,
            int oversPerInnings,
            String battingTeam,
            String bowlingTeam,
            Integer targetRuns,
            Integer runsNeeded,
            int ballsRemaining,
            int runs,
            int wickets,
            int legalBalls,
            String overs,
            double runRate,
            InningsScore innings1,
            InningsScore innings2,
            int currentOver,
            PredictionTarget nextPredictionTarget,
            int lastSeq
    ) {}

    public record MatchRow(
            String id,
            String title,
            String teamA,
            String teamB,
            int oversPerInnings,
            String status,
            int loopNumber,
            int currentInnings,
            int nextSeq,
            Integer targetRuns,
            String battingTeam,
            String bowlingTeam
    ) {}

    public record MatchSummary(
            String id,
            String title,
            String teamA,
            String teamB,
            int oversPerInnings,
            String status,
            int loopNumber,
            int currentInnings,
            String battingTeam,
            String bowlingTeam,
            Integer targetRuns,
            int lastSeq,
            int currentOver,
            int nextInnings,
            int nextOver,
            int nextLoopNumber,
            MatchScoreboard scoreboard
    ) {}

    public record PredictionDTO(
            String id,
            String userId,
            String matchId,
            int loopNumber,
            int innings,
            int over,
            String bucket,
            Integer actualRuns,
            Integer pointsAwarded,
            String scoredAt,
            String createdAt
    ) {}

    public record LeaderboardEntry(
            int rank,
            String userId,
            String userName,
            int totalPoints,
            int predictionsCount,
            int exactHits,
            int adjacentHits
    ) {}

    public record ChatMessageDTO(
            String id,
            String matchId,
            String userId,
            String userName,
            String text,
            String createdAt
    ) {}

    public record InningsSummaryDTO(
            String id,
            String matchId,
            int loopNumber,
            int innings,
            String summary,
            List<String> highlights,
            String source,
            String createdAt
    ) {}
}
