package com.krikbuzz.controller;

import com.krikbuzz.exception.ApiException;
import com.krikbuzz.model.Models.AuthUserClaims;
import com.krikbuzz.model.Models.ChatMessageDTO;
import com.krikbuzz.security.AuthHelper;
import com.krikbuzz.service.MatchService;
import com.krikbuzz.service.ModerationService;
import com.krikbuzz.service.RateLimitService;
import com.krikbuzz.ws.MatchWebSocketHandler;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.*;

import java.sql.Timestamp;
import java.util.*;

@RestController
@RequestMapping("/api/matches")
public class ChatController {
    private final JdbcTemplate jdbc;
    private final MatchService matchService;
    private final AuthHelper authHelper;
    private final RateLimitService rateLimit;
    private final ModerationService moderation;
    private final MatchWebSocketHandler wsHub;

    public ChatController(
            JdbcTemplate jdbc,
            MatchService matchService,
            AuthHelper authHelper,
            RateLimitService rateLimit,
            ModerationService moderation,
            MatchWebSocketHandler wsHub
    ) {
        this.jdbc = jdbc;
        this.matchService = matchService;
        this.authHelper = authHelper;
        this.rateLimit = rateLimit;
        this.moderation = moderation;
        this.wsHub = wsHub;
    }

    public record ChatRequest(String text) {}

    @GetMapping("/{id}/chat")
    public Map<String, Object> listChat(@PathVariable String id) {
        matchService.getMatchRow(id);
        List<ChatMessageDTO> rows = jdbc.query(
                """
                SELECT id, "matchId", "userId", "userName", text, "createdAt"
                FROM "ChatMessage"
                WHERE "matchId" = ?
                ORDER BY "createdAt" DESC
                LIMIT 50
                """,
                (rs, i) -> {
                    Timestamp ts = rs.getTimestamp("createdAt");
                    return new ChatMessageDTO(
                            rs.getString("id"), rs.getString("matchId"),
                            rs.getString("userId"), rs.getString("userName"),
                            rs.getString("text"), ts != null ? ts.toInstant().toString() : null
                    );
                },
                id
        );
        List<ChatMessageDTO> chronological = new ArrayList<>(rows);
        Collections.reverse(chronological);
        return Map.of("messages", chronological);
    }

    @PostMapping("/{id}/chat")
    public ResponseEntity<Map<String, Object>> sendChat(
            @PathVariable String id,
            @RequestHeader(value = "Authorization", required = false) String auth,
            @RequestBody ChatRequest body
    ) {
        AuthUserClaims user = authHelper.requireAuth(auth);
        if (!rateLimit.allowChatMessage(user.sub())) {
            throw new ApiException(429, "Rate limit exceeded: max 5 chat messages per 10 seconds");
        }
        String text = body.text() == null ? "" : body.text().trim();
        if (text.isEmpty() || text.length() > 400) {
            throw new ApiException(400, "Message must be between 1 and 400 characters");
        }

        matchService.getMatchRow(id);

        ModerationService.ModerationResult mod = moderation.moderate(text);
        if (!mod.allowed()) {
            throw new ApiException(422, mod.reason() != null ? mod.reason() : "Message blocked by moderation");
        }

        String msgId = "cm_" + UUID.randomUUID().toString().replace("-", "").substring(0, 20);
        Timestamp created = jdbc.queryForObject(
                """
                INSERT INTO "ChatMessage" (id, "matchId", "userId", "userName", text, "createdAt")
                VALUES (?, ?, ?, ?, ?, NOW())
                RETURNING "createdAt"
                """,
                (rs, i) -> rs.getTimestamp("createdAt"),
                msgId, id, user.sub(), user.name(), text
        );
        ChatMessageDTO dto = new ChatMessageDTO(msgId, id, user.sub(), user.name(), text, created != null ? created.toInstant().toString() : null);
        wsHub.broadcast(id, Map.of("type", "chat", "matchId", id, "message", dto));
        return ResponseEntity.status(HttpStatus.CREATED).body(Map.of("message", dto));
    }
}
