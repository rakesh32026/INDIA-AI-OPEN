package com.krikbuzz.ws;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.krikbuzz.model.Models.BallDTO;
import com.krikbuzz.model.Models.MatchScoreboard;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.*;
import org.springframework.web.socket.handler.TextWebSocketHandler;

import java.net.URI;
import java.sql.Timestamp;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArraySet;

/**
 * Native WebSocket handler on /ws?matchId=<id>&since=<seq>.
 * Implements the gap-free 4-step reconnect protocol:
 *  1. Subscribe & buffer live messages first
 *  2. Query & send missed balls from PostgreSQL (seq > since ORDER BY seq ASC)
 *  3. Flush buffered messages synchronously, removing duplicate/old ball seqs
 *  4. Switch to live mode
 */
@Component
public class MatchWebSocketHandler extends TextWebSocketHandler {
    private static final Logger log = LoggerFactory.getLogger(MatchWebSocketHandler.class);

    private static final class ClientState {
        final WebSocketSession session;
        final String matchId;
        final Object sendLock = new Object();
        final List<Map<String, Object>> buffer = new ArrayList<>();
        volatile boolean buffering = true;
        volatile boolean alive = true;
        int lastSentSeq;

        ClientState(WebSocketSession session, String matchId, int initialSeq) {
            this.session = session;
            this.matchId = matchId;
            this.lastSentSeq = initialSeq;
        }
    }

    private final Map<String, Set<ClientState>> rooms = new ConcurrentHashMap<>();
    private final Map<String, ClientState> bySessionId = new ConcurrentHashMap<>();
    private final JdbcTemplate jdbc;
    private final PubSubService pubSub;
    private final ObjectMapper mapper = new ObjectMapper();
    private volatile ScoreboardLoader scoreboardLoader;

    @FunctionalInterface
    public interface ScoreboardLoader {
        MatchScoreboard load(String matchId, BallDTO ball);
    }

    public MatchWebSocketHandler(JdbcTemplate jdbc, PubSubService pubSub) {
        this.jdbc = jdbc;
        this.pubSub = pubSub;
        this.pubSub.subscribe(this::dispatchToRoom);
    }

    public void setScoreboardLoader(ScoreboardLoader loader) {
        this.scoreboardLoader = loader;
    }

    public void broadcast(String matchId, Map<String, Object> payload) {
        pubSub.publish(matchId, payload);
    }

    private void dispatchToRoom(String matchId, Map<String, Object> payload) {
        Set<ClientState> clients = rooms.get(matchId);
        if (clients == null || clients.isEmpty()) return;

        String json;
        try {
            json = mapper.writeValueAsString(payload);
        } catch (Exception ex) {
            log.error("Failed to serialize WS payload", ex);
            return;
        }

        String type = String.valueOf(payload.get("type"));
        int seq = payload.get("seq") instanceof Number n ? n.intValue() : -1;

        for (ClientState client : clients) {
            if (!client.session.isOpen()) {
                removeClient(client);
                continue;
            }
            synchronized (client.sendLock) {
                if (client.buffering) {
                    client.buffer.add(payload);
                } else {
                    if ("ball".equals(type)) {
                        if (seq <= client.lastSentSeq) continue;
                        client.lastSentSeq = seq;
                    }
                    sendRaw(client.session, json);
                }
            }
        }
    }

    private void sendRaw(WebSocketSession session, String json) {
        try {
            if (session.isOpen()) {
                session.sendMessage(new TextMessage(json));
            }
        } catch (Exception ex) {
            log.debug("WS send failed: {}", ex.getMessage());
        }
    }

    @Override
    public void afterConnectionEstablished(WebSocketSession session) throws Exception {
        URI uri = session.getUri();
        Map<String, String> params = parseQuery(uri != null ? uri.getRawQuery() : null);
        String matchId = params.getOrDefault("matchId", "demo").trim();
        if (matchId.isEmpty()) matchId = "demo";

        Integer sinceSeq = null;
        String sinceRaw = params.get("since");
        if (sinceRaw != null && sinceRaw.matches("\\d+")) {
            sinceSeq = Integer.parseInt(sinceRaw);
        }

        // Step 1: Subscribe & enable buffering BEFORE querying DB
        ClientState client = new ClientState(session, matchId, sinceSeq != null ? sinceSeq : 0);
        bySessionId.put(session.getId(), client);
        rooms.computeIfAbsent(matchId, k -> new CopyOnWriteArraySet<>()).add(client);

        try {
            List<Integer> nextSeqRows = jdbc.query(
                    "SELECT \"nextSeq\" FROM \"Match\" WHERE id = ?",
                    (rs, rowNum) -> rs.getInt("nextSeq"),
                    matchId
            );
            if (nextSeqRows.isEmpty()) {
                session.close(new CloseStatus(1008, "Match not found"));
                removeClient(client);
                return;
            }
            int currentLastSeq = Math.max(0, nextSeqRows.get(0) - 1);

            synchronized (client.sendLock) {
                sendRaw(session, mapper.writeValueAsString(Map.of(
                        "type", "connected",
                        "matchId", matchId,
                        "lastSeq", currentLastSeq
                )));
            }

            // Step 2: Replay missed balls from DB if since=N was supplied
            if (sinceSeq != null) {
                List<BallDTO> missed = jdbc.query(
                        """
                        SELECT id, "matchId", seq, "loopNumber", innings, "over", "ballInOver",
                               "isLegal", "runsOffBat", "extrasType"::text AS "extrasType", "extrasRuns",
                               "totalRuns", "isWicket", "dismissalType", striker, "nonStriker", bowler,
                               commentary, "commentarySrc", "createdAt"
                        FROM "Ball"
                        WHERE "matchId" = ? AND seq > ?
                        ORDER BY seq ASC
                        """,
                        (rs, i) -> {
                            Timestamp ts = rs.getTimestamp("createdAt");
                            return new BallDTO(
                                    rs.getString("id"),
                                    rs.getString("matchId"),
                                    rs.getInt("seq"),
                                    rs.getInt("loopNumber"),
                                    rs.getInt("innings"),
                                    rs.getInt("over"),
                                    rs.getInt("ballInOver"),
                                    rs.getBoolean("isLegal"),
                                    rs.getInt("runsOffBat"),
                                    rs.getString("extrasType"),
                                    rs.getInt("extrasRuns"),
                                    rs.getInt("totalRuns"),
                                    rs.getBoolean("isWicket"),
                                    rs.getString("dismissalType"),
                                    rs.getString("striker"),
                                    rs.getString("nonStriker"),
                                    rs.getString("bowler"),
                                    rs.getString("commentary"),
                                    rs.getString("commentarySrc"),
                                    ts != null ? ts.toInstant().toString() : null
                            );
                        },
                        matchId,
                        sinceSeq
                );

                for (BallDTO ball : missed) {
                    if (!session.isOpen()) break;
                    MatchScoreboard sb = scoreboardLoader != null ? scoreboardLoader.load(matchId, ball) : null;
                    Map<String, Object> msg = new LinkedHashMap<>();
                    msg.put("type", "ball");
                    msg.put("id", ball.id());
                    msg.put("matchId", ball.matchId());
                    msg.put("seq", ball.seq());
                    msg.put("loopNumber", ball.loopNumber());
                    msg.put("innings", ball.innings());
                    msg.put("over", ball.over());
                    msg.put("ballInOver", ball.ballInOver());
                    msg.put("isLegal", ball.isLegal());
                    msg.put("runsOffBat", ball.runsOffBat());
                    msg.put("extrasType", ball.extrasType());
                    msg.put("extrasRuns", ball.extrasRuns());
                    msg.put("totalRuns", ball.totalRuns());
                    msg.put("isWicket", ball.isWicket());
                    msg.put("dismissalType", ball.dismissalType());
                    msg.put("striker", ball.striker());
                    msg.put("nonStriker", ball.nonStriker());
                    msg.put("bowler", ball.bowler());
                    msg.put("commentary", ball.commentary());
                    msg.put("commentarySrc", ball.commentarySrc());
                    msg.put("createdAt", ball.createdAt());
                    if (sb != null) msg.put("scoreboard", sb);

                    synchronized (client.sendLock) {
                        if (ball.seq() > client.lastSentSeq) {
                            sendRaw(session, mapper.writeValueAsString(msg));
                            client.lastSentSeq = ball.seq();
                        }
                    }
                }
            } else {
                synchronized (client.sendLock) {
                    client.lastSentSeq = currentLastSeq;
                }
            }

            // Step 3 & 4: Flush buffered live messages with deduplication, then switch to live mode
            synchronized (client.sendLock) {
                while (!client.buffer.isEmpty() && session.isOpen()) {
                    List<Map<String, Object>> batch = new ArrayList<>(client.buffer);
                    client.buffer.clear();
                    for (Map<String, Object> buffered : batch) {
                        String type = String.valueOf(buffered.get("type"));
                        if ("ball".equals(type)) {
                            int seq = buffered.get("seq") instanceof Number n ? n.intValue() : -1;
                            if (seq <= client.lastSentSeq) continue;
                            client.lastSentSeq = seq;
                        }
                        sendRaw(session, mapper.writeValueAsString(buffered));
                    }
                }
                client.buffering = false;
            }
        } catch (Exception ex) {
            log.error("WS connection setup error", ex);
            removeClient(client);
            if (session.isOpen()) session.close(CloseStatus.SERVER_ERROR);
        }
    }

    @Override
    protected void handlePongMessage(WebSocketSession session, PongMessage message) {
        ClientState client = bySessionId.get(session.getId());
        if (client != null) client.alive = true;
    }

    @Override
    public void afterConnectionClosed(WebSocketSession session, CloseStatus status) {
        ClientState client = bySessionId.remove(session.getId());
        if (client != null) removeClient(client);
    }

    private void removeClient(ClientState client) {
        bySessionId.remove(client.session.getId());
        Set<ClientState> set = rooms.get(client.matchId);
        if (set != null) {
            set.remove(client);
            if (set.isEmpty()) rooms.remove(client.matchId);
        }
    }

    // Ping/pong heartbeat every 25 seconds
    @Scheduled(fixedRate = 25_000)
    public void sendHeartbeats() {
        for (Set<ClientState> clients : rooms.values()) {
            for (ClientState client : clients) {
                if (!client.alive) {
                    try {
                        client.session.close(CloseStatus.SESSION_NOT_RELIABLE);
                    } catch (Exception ignored) {}
                    removeClient(client);
                    continue;
                }
                client.alive = false;
                try {
                    if (client.session.isOpen()) {
                        client.session.sendMessage(new PingMessage());
                    }
                } catch (Exception ex) {
                    removeClient(client);
                }
            }
        }
    }

    private static Map<String, String> parseQuery(String rawQuery) {
        Map<String, String> out = new HashMap<>();
        if (rawQuery == null || rawQuery.isBlank()) return out;
        for (String pair : rawQuery.split("&")) {
            int eq = pair.indexOf('=');
            if (eq > 0) {
                out.put(pair.substring(0, eq), pair.substring(eq + 1));
            }
        }
        return out;
    }
}
