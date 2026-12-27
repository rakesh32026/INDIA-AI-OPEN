package com.krikbuzz.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.krikbuzz.ai.LlmProvider;
import com.krikbuzz.ai.LlmProviderRegistry;
import com.krikbuzz.ai.NumberGuard;
import com.krikbuzz.model.Models.BallDTO;
import com.krikbuzz.ws.MatchWebSocketHandler;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import java.util.LinkedHashMap;
import java.util.Map;

@Service
public class CommentaryService {
    private static final Logger log = LoggerFactory.getLogger(CommentaryService.class);

    private final LlmProviderRegistry llmRegistry;
    private final JdbcTemplate jdbc;
    private final MatchWebSocketHandler wsHub;
    private final ObjectMapper mapper = new ObjectMapper();

    public CommentaryService(LlmProviderRegistry llmRegistry, JdbcTemplate jdbc, MatchWebSocketHandler wsHub) {
        this.llmRegistry = llmRegistry;
        this.jdbc = jdbc;
        this.wsHub = wsHub;
    }

    public static String templateCommentary(BallDTO b) {
        String overLabel = (b.over() - 1) + "." + b.ballInOver();
        if (b.isWicket()) {
            String how = b.dismissalType() != null ? b.dismissalType().replace("_", " ") : "out";
            return overLabel + " WICKET! " + b.striker() + " is " + how + " off " + b.bowler() + ".";
        }
        return switch (b.extrasType()) {
            case "wide" -> overLabel + " Wide ball from " + b.bowler() + ", " + b.extrasRuns() + " extra run" + (b.extrasRuns() == 1 ? "." : "s.");
            case "no_ball" -> b.runsOffBat() > 0
                    ? overLabel + " No-ball from " + b.bowler() + "! " + b.striker() + " scores " + b.runsOffBat() + " off the bat (" + b.totalRuns() + " total)."
                    : overLabel + " No-ball from " + b.bowler() + ", " + b.extrasRuns() + " extra run.";
            case "bye" -> overLabel + " " + b.extrasRuns() + " bye" + (b.extrasRuns() == 1 ? "" : "s") + " stolen off " + b.bowler() + ".";
            case "leg_bye" -> overLabel + " " + b.extrasRuns() + " leg bye" + (b.extrasRuns() == 1 ? "" : "s") + " off " + b.bowler() + ".";
            default -> {
                if (b.runsOffBat() == 6) yield overLabel + " SIX! " + b.striker() + " launches " + b.bowler() + " over the ropes.";
                if (b.runsOffBat() == 4) yield overLabel + " FOUR! " + b.striker() + " cracks " + b.bowler() + " to the boundary.";
                if (b.runsOffBat() == 0) yield overLabel + " Dot ball, tidy delivery from " + b.bowler() + " to " + b.striker() + ".";
                yield overLabel + " " + b.striker() + " takes " + b.runsOffBat() + " run" + (b.runsOffBat() == 1 ? "" : "s") + " off " + b.bowler() + ".";
            }
        };
    }

    public void generateAndBroadcast(BallDTO ball) {
        String text = templateCommentary(ball);
        String source = "template";

        Map<String, Object> facts = new LinkedHashMap<>();
        facts.put("overLabel", (ball.over() - 1) + "." + ball.ballInOver());
        facts.put("over", ball.over());
        facts.put("ballInOver", ball.ballInOver());
        facts.put("striker", ball.striker());
        facts.put("nonStriker", ball.nonStriker());
        facts.put("bowler", ball.bowler());
        facts.put("runsOffBat", ball.runsOffBat());
        facts.put("extrasType", ball.extrasType());
        facts.put("extrasRuns", ball.extrasRuns());
        facts.put("totalRuns", ball.totalRuns());
        facts.put("isWicket", ball.isWicket());
        facts.put("dismissalType", ball.dismissalType());

        LlmProvider provider = llmRegistry.get();
        if (!provider.isMock()) {
            try {
                String candidate = provider.generate(
                        "You are a lively cricket commentator. Write EXACTLY ONE crisp sentence (max 20 words) "
                                + "describing ONLY the single ball provided in JSON. Do NOT mention match totals, scores, "
                                + "wickets in hand, or any number not in the JSON.",
                        mapper.writeValueAsString(facts),
                        100,
                        0.4,
                        2500
                );
                String singleLine = candidate.replaceAll("\\s+", " ").trim();
                if (singleLine.length() > 180) singleLine = singleLine.substring(0, 180);
                if (!singleLine.isEmpty() && NumberGuard.validateGroundedNumbers(singleLine, facts).ok()) {
                    text = singleLine;
                    source = "ai";
                }
            } catch (Exception ignored) {
                // Use template fallback silently
            }
        }

        try {
            jdbc.update("UPDATE \"Ball\" SET commentary = ?, \"commentarySrc\" = ? WHERE id = ?", text, source, ball.id());
        } catch (Exception ex) {
            log.warn("Failed to save commentary for ball seq {}", ball.seq(), ex);
        }

        wsHub.broadcast(ball.matchId(), Map.of(
                "type", "commentary",
                "matchId", ball.matchId(),
                "seq", ball.seq(),
                "text", text,
                "source", source
        ));
    }
}
