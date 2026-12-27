package com.krikbuzz.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.krikbuzz.ai.LlmProvider;
import com.krikbuzz.ai.LlmProviderRegistry;
import com.krikbuzz.ai.NumberGuard;
import com.krikbuzz.domain.ScoringEngine;
import com.krikbuzz.model.Models.*;
import com.krikbuzz.ws.MatchWebSocketHandler;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import java.sql.Array;
import java.sql.Connection;
import java.sql.Timestamp;
import java.util.*;

@Service
public class InningsSummaryService {
    private static final Logger log = LoggerFactory.getLogger(InningsSummaryService.class);
    private final JdbcTemplate jdbc;
    private final LlmProviderRegistry llmRegistry;
    private final MatchWebSocketHandler wsHub;
    private final ObjectMapper mapper = new ObjectMapper();

    public InningsSummaryService(JdbcTemplate jdbc, LlmProviderRegistry llmRegistry, MatchWebSocketHandler wsHub) {
        this.jdbc = jdbc;
        this.llmRegistry = llmRegistry;
        this.wsHub = wsHub;
    }

    public InningsSummaryDTO generateAndBroadcast(String matchId, int loopNumber, int innings, String battingTeam, String bowlingTeam) {
        List<BallDTO> balls = jdbc.query(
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
                matchId, loopNumber, innings
        );

        InningsScore score = ScoringEngine.computeInningsScore(balls);
        BatterStats topBatter = score.batters().stream()
                .max(Comparator.comparingInt(BatterStats::runs).thenComparingInt(b -> -b.balls()))
                .orElse(null);
        BowlerStats topBowler = score.bowlers().stream()
                .max(Comparator.comparingInt(BowlerStats::wickets).thenComparingInt(b -> -b.runsConceded()))
                .orElse(null);
        int fours = score.batters().stream().mapToInt(BatterStats::fours).sum();
        int sixes = score.batters().stream().mapToInt(BatterStats::sixes).sum();

        Map<String, Object> facts = new LinkedHashMap<>();
        facts.put("innings", innings);
        facts.put("battingTeam", battingTeam);
        facts.put("bowlingTeam", bowlingTeam);
        facts.put("runs", score.runs());
        facts.put("wickets", score.wickets());
        facts.put("overs", score.overs());
        facts.put("runRate", score.runRate());
        facts.put("extrasTotal", score.extras().total());
        facts.put("fours", fours);
        facts.put("sixes", sixes);
        facts.put("topBatter", topBatter != null ? Map.of("name", topBatter.name(), "runs", topBatter.runs(), "balls", topBatter.balls()) : null);
        facts.put("topBowler", topBowler != null ? Map.of("name", topBowler.name(), "wickets", topBowler.wickets(), "runsConceded", topBowler.runsConceded()) : null);

        String summary = battingTeam + " posted " + score.runs() + "/" + score.wickets() + " in " + score.overs() + " overs (RR " + score.runRate() + ") in innings " + innings + ".";
        List<String> highlights = List.of(
                topBatter != null
                        ? "Top scorer: " + topBatter.name() + " with " + topBatter.runs() + " off " + topBatter.balls() + " balls."
                        : "No batter scored runs in innings " + innings + ".",
                topBowler != null
                        ? "Best bowling: " + topBowler.name() + " took " + topBowler.wickets() + " wicket" + (topBowler.wickets() == 1 ? "" : "s") + " for " + topBowler.runsConceded() + " runs."
                        : bowlingTeam + " kept things tight across " + score.overs() + " overs.",
                "Boundary count: " + fours + " fours, " + sixes + " sixes, and " + score.extras().total() + " extras."
        );
        String source = "template";

        LlmProvider provider = llmRegistry.get();
        if (!provider.isMock()) {
            try {
                String raw = provider.generate(
                        "Summarize the completed cricket innings using ONLY the provided JSON facts. "
                                + "Return valid JSON: {\"summary\":\"1 sentence\",\"highlights\":[\"point 1\",\"point 2\",\"point 3\"]} "
                                + "with EXACTLY 3 highlights. Do NOT invent any number not in the JSON.",
                        mapper.writeValueAsString(facts),
                        240,
                        0.3,
                        3500
                );
                int start = raw.indexOf('{');
                int end = raw.lastIndexOf('}');
                if (start >= 0 && end > start) {
                    JsonNode node = mapper.readTree(raw.substring(start, end + 1));
                    String candSummary = node.path("summary").asText("").trim();
                    JsonNode arr = node.path("highlights");
                    if (!candSummary.isEmpty() && arr.isArray() && arr.size() == 3) {
                        List<String> candHighlights = new ArrayList<>();
                        StringBuilder combined = new StringBuilder(candSummary);
                        for (JsonNode item : arr) {
                            String h = item.asText("").trim();
                            candHighlights.add(h);
                            combined.append(' ').append(h);
                        }
                        if (candHighlights.stream().noneMatch(String::isEmpty)
                                && NumberGuard.validateGroundedNumbers(combined.toString(), facts).ok()) {
                            summary = candSummary;
                            highlights = candHighlights;
                            source = "ai";
                        }
                    }
                }
            } catch (Exception ignored) {
                // Keep deterministic template summary
            }
        }

        String id = "s_" + UUID.randomUUID().toString().replace("-", "").substring(0, 20);
        String[] hArr = highlights.toArray(new String[0]);
        final String finalSummary = summary;
        final String finalSource = source;

        Timestamp createdAt = jdbc.execute((Connection con) -> {
            Array sqlArr = con.createArrayOf("text", hArr);
            try (var ps = con.prepareStatement(
                    """
                    INSERT INTO "InningsSummary" (id, "matchId", "loopNumber", innings, summary, highlights, source, "createdAt")
                    VALUES (?, ?, ?, ?, ?, ?, ?, NOW())
                    ON CONFLICT ("matchId", "loopNumber", innings)
                    DO UPDATE SET summary = EXCLUDED.summary, highlights = EXCLUDED.highlights, source = EXCLUDED.source
                    RETURNING "createdAt"
                    """
            )) {
                ps.setString(1, id);
                ps.setString(2, matchId);
                ps.setInt(3, loopNumber);
                ps.setInt(4, innings);
                ps.setString(5, finalSummary);
                ps.setArray(6, sqlArr);
                ps.setString(7, finalSource);
                try (var rs = ps.executeQuery()) {
                    return rs.next() ? rs.getTimestamp("createdAt") : new Timestamp(System.currentTimeMillis());
                }
            }
        });

        InningsSummaryDTO dto = new InningsSummaryDTO(
                id, matchId, loopNumber, innings, summary, highlights, source,
                createdAt != null ? createdAt.toInstant().toString() : null
        );
        wsHub.broadcast(matchId, Map.of("type", "innings_summary", "matchId", matchId, "summary", dto));
        log.debug("Saved innings summary loop={} innings={} source={}", loopNumber, innings, source);
        return dto;
    }

    public List<InningsSummaryDTO> getSummaries(String matchId) {
        return jdbc.query(
                """
                SELECT id, "matchId", "loopNumber", innings, summary, highlights, source, "createdAt"
                FROM "InningsSummary"
                WHERE "matchId" = ?
                ORDER BY "createdAt" DESC
                LIMIT 6
                """,
                (rs, i) -> {
                    Array arr = rs.getArray("highlights");
                    String[] h = arr != null ? (String[]) arr.getArray() : new String[0];
                    Timestamp ts = rs.getTimestamp("createdAt");
                    return new InningsSummaryDTO(
                            rs.getString("id"), rs.getString("matchId"),
                            rs.getInt("loopNumber"), rs.getInt("innings"),
                            rs.getString("summary"), Arrays.asList(h),
                            rs.getString("source"),
                            ts != null ? ts.toInstant().toString() : null
                    );
                },
                matchId
        );
    }
}
