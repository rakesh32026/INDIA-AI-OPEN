package com.krikbuzz.service;

import com.krikbuzz.domain.PredictionRules;
import com.krikbuzz.domain.ScoringEngine;
import com.krikbuzz.exception.ApiException;
import com.krikbuzz.model.Models.*;
import com.krikbuzz.ws.MatchWebSocketHandler;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

import java.sql.Timestamp;
import java.util.*;

@Service
public class PredictionService {
    private final JdbcTemplate jdbc;
    private final TransactionTemplate txTemplate;
    private final MatchWebSocketHandler wsHub;

    public PredictionService(JdbcTemplate jdbc, TransactionTemplate txTemplate, MatchWebSocketHandler wsHub) {
        this.jdbc = jdbc;
        this.txTemplate = txTemplate;
        this.wsHub = wsHub;
    }

    public PredictionDTO createPrediction(String userId, String matchId, int innings, int over, String bucket) {
        if (!PredictionRules.isValidBucket(bucket)) {
            throw new ApiException(400, "bucket must be one of \"0-5\", \"6-10\", or \"11+\"");
        }
        try {
            return txTemplate.execute(status -> {
                List<Map<String, Object>> mRows = jdbc.queryForList(
                        "SELECT \"loopNumber\", \"currentInnings\", \"oversPerInnings\" FROM \"Match\" WHERE id = ?",
                        matchId
                );
                if (mRows.isEmpty()) throw new ApiException(404, "Match not found");
                int loopNumber = ((Number) mRows.get(0).get("loopNumber")).intValue();
                int currentInnings = ((Number) mRows.get(0).get("currentInnings")).intValue();
                int oversPerInnings = ((Number) mRows.get(0).get("oversPerInnings")).intValue();

                List<BallDTO> currentBalls = jdbc.query(
                        """
                        SELECT id, "matchId", seq, "loopNumber", innings, "over", "ballInOver",
                               "isLegal", "runsOffBat", "extrasType"::text AS "extrasType", "extrasRuns",
                               "totalRuns", "isWicket", "dismissalType", striker, "nonStriker", bowler,
                               commentary, "commentarySrc", "createdAt"
                        FROM "Ball"
                        WHERE "matchId" = ? AND "loopNumber" = ? AND innings = ?
                        ORDER BY seq ASC
                        """,
                        (rs, i) -> new BallDTO(
                                rs.getString("id"), rs.getString("matchId"), rs.getInt("seq"),
                                rs.getInt("loopNumber"), rs.getInt("innings"), rs.getInt("over"),
                                rs.getInt("ballInOver"), rs.getBoolean("isLegal"), rs.getInt("runsOffBat"),
                                rs.getString("extrasType"), rs.getInt("extrasRuns"), rs.getInt("totalRuns"),
                                rs.getBoolean("isWicket"), rs.getString("dismissalType"),
                                rs.getString("striker"), rs.getString("nonStriker"), rs.getString("bowler"),
                                rs.getString("commentary"), rs.getString("commentarySrc"), null
                        ),
                        matchId, loopNumber, currentInnings
                );

                PredictionTarget target = ScoringEngine.getNextPredictionTarget(loopNumber, currentInnings, oversPerInnings, currentBalls, false, false);
                if (innings != target.innings() || over != target.over()) {
                    throw new ApiException(409,
                            "Predictions are currently open only for innings " + target.innings()
                                    + " over " + target.over() + " (loop " + target.loopNumber() + ")");
                }

                Integer started = jdbc.queryForObject(
                        "SELECT COUNT(*) FROM \"Ball\" WHERE \"matchId\" = ? AND \"loopNumber\" = ? AND innings = ? AND \"over\" = ?",
                        Integer.class, matchId, target.loopNumber(), innings, over
                );
                if (started != null && started > 0) {
                    throw new ApiException(409, "Over " + over + " of innings " + innings + " has already started and is locked");
                }

                String id = "p_" + UUID.randomUUID().toString().replace("-", "").substring(0, 20);
                Timestamp createdAt = jdbc.queryForObject(
                        """
                        INSERT INTO "Prediction" (id, "userId", "matchId", "loopNumber", innings, "over", bucket, "createdAt")
                        VALUES (?, ?, ?, ?, ?, ?, ?::"PredictionBucket", NOW())
                        RETURNING "createdAt"
                        """,
                        (rs, i) -> rs.getTimestamp("createdAt"),
                        id, userId, matchId, target.loopNumber(), innings, over, bucket
                );

                return new PredictionDTO(
                        id, userId, matchId, target.loopNumber(), innings, over, bucket,
                        null, null, null, createdAt != null ? createdAt.toInstant().toString() : null
                );
            });
        } catch (DuplicateKeyException ex) {
            throw new ApiException(409, "You have already predicted this over for this match loop");
        }
    }

    public int scoreCompletedOver(String matchId, int loopNumber, int innings, int over, int totalRuns) {
        Integer count = txTemplate.execute(status -> {
            List<Map<String, Object>> pending = jdbc.queryForList(
                    """
                    SELECT id, bucket::text AS bucket FROM "Prediction"
                    WHERE "matchId" = ? AND "loopNumber" = ? AND innings = ? AND "over" = ? AND "scoredAt" IS NULL
                    """,
                    matchId, loopNumber, innings, over
            );
            int updated = 0;
            for (Map<String, Object> row : pending) {
                String id = (String) row.get("id");
                String bucket = (String) row.get("bucket");
                int pts = PredictionRules.scorePrediction(bucket, totalRuns);
                // Conditional UPDATE guarantees idempotent scoring
                updated += jdbc.update(
                        """
                        UPDATE "Prediction"
                        SET "actualRuns" = ?, "pointsAwarded" = ?, "scoredAt" = NOW()
                        WHERE id = ? AND "scoredAt" IS NULL
                        """,
                        totalRuns, pts, id
                );
            }
            return updated;
        });

        int scored = count != null ? count : 0;
        if (scored > 0) {
            List<LeaderboardEntry> lb = getLeaderboard(matchId);
            wsHub.broadcast(matchId, Map.of("type", "leaderboard", "matchId", matchId, "leaderboard", lb));
        }
        return scored;
    }

    public List<LeaderboardEntry> getLeaderboard(String matchId) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                """
                SELECT p."userId", u.name AS "userName",
                       COALESCE(SUM(p."pointsAwarded"), 0) AS "totalPoints",
                       COUNT(*) AS "predictionsCount",
                       COUNT(*) FILTER (WHERE p."pointsAwarded" = 10) AS "exactHits",
                       COUNT(*) FILTER (WHERE p."pointsAwarded" = 3) AS "adjacentHits"
                FROM "Prediction" p
                JOIN "User" u ON u.id = p."userId"
                WHERE p."matchId" = ? AND p."scoredAt" IS NOT NULL
                GROUP BY p."userId", u.name
                ORDER BY "totalPoints" DESC, "exactHits" DESC, u.name ASC
                """,
                matchId
        );
        List<LeaderboardEntry> out = new ArrayList<>();
        for (int i = 0; i < rows.size(); i++) {
            Map<String, Object> r = rows.get(i);
            out.add(new LeaderboardEntry(
                    i + 1,
                    (String) r.get("userId"),
                    (String) r.get("userName"),
                    ((Number) r.get("totalPoints")).intValue(),
                    ((Number) r.get("predictionsCount")).intValue(),
                    ((Number) r.get("exactHits")).intValue(),
                    ((Number) r.get("adjacentHits")).intValue()
            ));
        }
        return out;
    }

    public List<PredictionDTO> getUserPredictions(String matchId, String userId) {
        return jdbc.query(
                """
                SELECT id, "userId", "matchId", "loopNumber", innings, "over", bucket::text AS bucket,
                       "actualRuns", "pointsAwarded", "scoredAt", "createdAt"
                FROM "Prediction"
                WHERE "matchId" = ? AND "userId" = ?
                ORDER BY "createdAt" DESC
                LIMIT 20
                """,
                (rs, i) -> {
                    Timestamp scored = rs.getTimestamp("scoredAt");
                    Timestamp created = rs.getTimestamp("createdAt");
                    return new PredictionDTO(
                            rs.getString("id"), rs.getString("userId"), rs.getString("matchId"),
                            rs.getInt("loopNumber"), rs.getInt("innings"), rs.getInt("over"),
                            rs.getString("bucket"),
                            (Integer) rs.getObject("actualRuns"),
                            (Integer) rs.getObject("pointsAwarded"),
                            scored != null ? scored.toInstant().toString() : null,
                            created != null ? created.toInstant().toString() : null
                    );
                },
                matchId, userId
        );
    }
}
