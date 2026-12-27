package com.krikbuzz.service;

import com.krikbuzz.domain.ScoringEngine;
import com.krikbuzz.exception.ApiException;
import com.krikbuzz.model.Models.*;
import com.krikbuzz.ws.MatchWebSocketHandler;
import jakarta.annotation.PostConstruct;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

import java.sql.Timestamp;
import java.util.*;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.locks.ReentrantLock;

@Service
public class MatchService {
    private static final Logger log = LoggerFactory.getLogger(MatchService.class);

    private static final Map<String, List<String>> BATTERS = Map.of(
            "IND", List.of("R. Sharma", "Y. Jaiswal", "V. Kohli", "S. Yadav", "H. Pandya", "R. Pant", "R. Jadeja", "A. Patel", "J. Bumrah", "M. Siraj", "A. Singh"),
            "AUS", List.of("T. Head", "M. Marsh", "S. Smith", "G. Maxwell", "M. Stoinis", "J. Inglis", "T. David", "P. Cummins", "M. Starc", "A. Zampa", "J. Hazlewood")
    );
    private static final Map<String, List<String>> BOWLERS = Map.of(
            "IND", List.of("J. Bumrah", "A. Singh", "M. Siraj", "H. Pandya", "R. Jadeja"),
            "AUS", List.of("M. Starc", "P. Cummins", "J. Hazlewood", "A. Zampa", "G. Maxwell")
    );

    private final JdbcTemplate jdbc;
    private final TransactionTemplate txTemplate;
    private final MatchWebSocketHandler wsHub;
    private final PredictionService predictionService;
    private final CommentaryService commentaryService;
    private final InningsSummaryService inningsSummaryService;
    private final PushService pushService;

    private final Map<String, ReentrantLock> matchLocks = new ConcurrentHashMap<>();
    private final Random random = new Random();

    public record AdvanceResult(BallDTO ball, MatchScoreboard scoreboard, boolean inningsEnded, boolean matchEnded) {}

    private record Outcome(int runsOffBat, String extrasType, int extrasRuns, boolean isLegal, boolean isWicket, String dismissalType) {}

    private record TxOutput(
            BallDTO ball,
            MatchScoreboard scoreboard,
            boolean inningsEnded,
            boolean matchEnded,
            boolean overCompleted,
            int overTotalRuns,
            int loopNumber,
            int innings,
            int over,
            String battingTeam,
            String bowlingTeam
    ) {}

    public MatchService(
            JdbcTemplate jdbc,
            TransactionTemplate txTemplate,
            MatchWebSocketHandler wsHub,
            PredictionService predictionService,
            CommentaryService commentaryService,
            InningsSummaryService inningsSummaryService,
            PushService pushService
    ) {
        this.jdbc = jdbc;
        this.txTemplate = txTemplate;
        this.wsHub = wsHub;
        this.predictionService = predictionService;
        this.commentaryService = commentaryService;
        this.inningsSummaryService = inningsSummaryService;
        this.pushService = pushService;
    }

    @PostConstruct
    public void init() {
        this.wsHub.setScoreboardLoader(this::loadScoreboardForBall);
    }

    public List<MatchSummary> listMatches() {
        List<MatchRow> rows = jdbc.query(
                """
                SELECT id, title, "teamA", "teamB", "oversPerInnings", status::text AS status,
                       "loopNumber", "currentInnings", "nextSeq", "targetRuns", "battingTeam", "bowlingTeam"
                FROM "Match"
                ORDER BY "createdAt" ASC
                """,
                (rs, i) -> new MatchRow(
                        rs.getString("id"),
                        rs.getString("title"),
                        rs.getString("teamA"),
                        rs.getString("teamB"),
                        rs.getInt("oversPerInnings"),
                        rs.getString("status"),
                        rs.getInt("loopNumber"),
                        rs.getInt("currentInnings"),
                        rs.getInt("nextSeq"),
                        (Integer) rs.getObject("targetRuns"),
                        rs.getString("battingTeam"),
                        rs.getString("bowlingTeam")
                )
        );
        return rows.stream().map(this::buildSummary).toList();
    }

    public MatchRow getMatchRow(String matchId) {
        List<MatchRow> rows = jdbc.query(
                """
                SELECT id, title, "teamA", "teamB", "oversPerInnings", status::text AS status,
                       "loopNumber", "currentInnings", "nextSeq", "targetRuns", "battingTeam", "bowlingTeam"
                FROM "Match" WHERE id = ?
                """,
                (rs, i) -> new MatchRow(
                        rs.getString("id"),
                        rs.getString("title"),
                        rs.getString("teamA"),
                        rs.getString("teamB"),
                        rs.getInt("oversPerInnings"),
                        rs.getString("status"),
                        rs.getInt("loopNumber"),
                        rs.getInt("currentInnings"),
                        rs.getInt("nextSeq"),
                        (Integer) rs.getObject("targetRuns"),
                        rs.getString("battingTeam"),
                        rs.getString("bowlingTeam")
                ),
                matchId
        );
        if (rows.isEmpty()) throw new ApiException(404, "Match not found");
        return rows.get(0);
    }

    public List<BallDTO> getBallsSince(String matchId, int sinceSeq) {
        getMatchRow(matchId); // ensure match exists (404 otherwise)
        return jdbc.query(
                """
                SELECT id, "matchId", seq, "loopNumber", innings, "over", "ballInOver",
                       "isLegal", "runsOffBat", "extrasType"::text AS "extrasType", "extrasRuns",
                       "totalRuns", "isWicket", "dismissalType", striker, "nonStriker", bowler,
                       commentary, "commentarySrc", "createdAt"
                FROM "Ball"
                WHERE "matchId" = ? AND seq > ?
                ORDER BY seq ASC
                """,
                (rs, i) -> mapBall(rs),
                matchId,
                sinceSeq
        );
    }

    private BallDTO mapBall(java.sql.ResultSet rs) throws java.sql.SQLException {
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
    }

    private MatchSummary buildSummary(MatchRow m) {
        List<BallDTO> loopBalls = jdbc.query(
                """
                SELECT id, "matchId", seq, "loopNumber", innings, "over", "ballInOver",
                       "isLegal", "runsOffBat", "extrasType"::text AS "extrasType", "extrasRuns",
                       "totalRuns", "isWicket", "dismissalType", striker, "nonStriker", bowler,
                       commentary, "commentarySrc", "createdAt"
                FROM "Ball"
                WHERE "matchId" = ? AND "loopNumber" = ?
                ORDER BY seq ASC
                """,
                (rs, i) -> mapBall(rs),
                m.id(),
                m.loopNumber()
        );
        MatchScoreboard sb = ScoringEngine.computeMatchScoreboard(
                loopBalls, m.loopNumber(), m.currentInnings(), m.oversPerInnings(),
                m.battingTeam(), m.bowlingTeam(), m.targetRuns(), m.nextSeq() - 1
        );
        return new MatchSummary(
                m.id(), m.title(), m.teamA(), m.teamB(), m.oversPerInnings(), m.status(),
                m.loopNumber(), m.currentInnings(), m.battingTeam(), m.bowlingTeam(), m.targetRuns(),
                m.nextSeq() - 1, sb.currentOver(),
                sb.nextPredictionTarget().innings(), sb.nextPredictionTarget().over(), sb.nextPredictionTarget().loopNumber(),
                sb
        );
    }

    public MatchScoreboard loadScoreboardForBall(String matchId, BallDTO ball) {
        MatchRow m = getMatchRow(matchId);
        List<BallDTO> loopBalls = jdbc.query(
                """
                SELECT id, "matchId", seq, "loopNumber", innings, "over", "ballInOver",
                       "isLegal", "runsOffBat", "extrasType"::text AS "extrasType", "extrasRuns",
                       "totalRuns", "isWicket", "dismissalType", striker, "nonStriker", bowler,
                       commentary, "commentarySrc", "createdAt"
                FROM "Ball"
                WHERE "matchId" = ? AND "loopNumber" = ? AND seq <= ?
                ORDER BY seq ASC
                """,
                (rs, i) -> mapBall(rs),
                matchId, ball.loopNumber(), ball.seq()
        );
        InningsScore inn1 = ScoringEngine.computeInningsScore(loopBalls.stream().filter(b -> b.innings() == 1).toList());
        String batting = ball.innings() == 1 ? m.teamA() : m.teamB();
        String bowling = ball.innings() == 1 ? m.teamB() : m.teamA();
        Integer target = ball.innings() == 2 ? inn1.runs() + 1 : null;
        return ScoringEngine.computeMatchScoreboard(
                loopBalls, ball.loopNumber(), ball.innings(), m.oversPerInnings(), batting, bowling, target, ball.seq()
        );
    }

    public AdvanceResult advanceOneBall(String matchId) {
        ReentrantLock lock = matchLocks.computeIfAbsent(matchId, k -> new ReentrantLock());
        lock.lock();
        try {
            TxOutput out = txTemplate.execute(status -> advanceInsideTx(matchId));
            if (out == null) throw new IllegalStateException("Failed to advance ball");

            // 1. Broadcast saved ball IMMEDIATELY (never delayed by AI!)
            Map<String, Object> msg = new LinkedHashMap<>();
            msg.put("type", "ball");
            msg.put("id", out.ball.id());
            msg.put("matchId", out.ball.matchId());
            msg.put("seq", out.ball.seq());
            msg.put("loopNumber", out.ball.loopNumber());
            msg.put("innings", out.ball.innings());
            msg.put("over", out.ball.over());
            msg.put("ballInOver", out.ball.ballInOver());
            msg.put("isLegal", out.ball.isLegal());
            msg.put("runsOffBat", out.ball.runsOffBat());
            msg.put("extrasType", out.ball.extrasType());
            msg.put("extrasRuns", out.ball.extrasRuns());
            msg.put("totalRuns", out.ball.totalRuns());
            msg.put("isWicket", out.ball.isWicket());
            msg.put("dismissalType", out.ball.dismissalType());
            msg.put("striker", out.ball.striker());
            msg.put("nonStriker", out.ball.nonStriker());
            msg.put("bowler", out.ball.bowler());
            msg.put("commentary", out.ball.commentary());
            msg.put("commentarySrc", out.ball.commentarySrc());
            msg.put("createdAt", out.ball.createdAt());
            msg.put("scoreboard", out.scoreboard);
            msg.put("inningsEnded", out.inningsEnded);
            msg.put("matchEnded", out.matchEnded);
            wsHub.broadcast(matchId, msg);

            // 2. Score completed over idempotently
            if (out.overCompleted) {
                try {
                    predictionService.scoreCompletedOver(matchId, out.loopNumber, out.innings, out.over, out.overTotalRuns);
                } catch (Exception ex) {
                    log.error("Prediction scoring failed for match {}", matchId, ex);
                }
            }

            // 3. Fire async non-blocking AI commentary, wicket push & innings summary
            BallDTO ballForAsync = out.ball;
            CompletableFuture.runAsync(() -> commentaryService.generateAndBroadcast(ballForAsync));
            if (ballForAsync.isWicket()) {
                CompletableFuture.runAsync(() -> pushService.sendWicketPush(ballForAsync));
            }
            if (out.inningsEnded) {
                CompletableFuture.runAsync(() ->
                        inningsSummaryService.generateAndBroadcast(out.ball.matchId(), out.loopNumber, out.innings, out.battingTeam, out.bowlingTeam)
                );
            }

            return new AdvanceResult(out.ball, out.scoreboard, out.inningsEnded, out.matchEnded);
        } finally {
            lock.unlock();
        }
    }

    private TxOutput advanceInsideTx(String matchId) {
        MatchRow match = getMatchRow(matchId);
        List<BallDTO> loopBalls = jdbc.query(
                """
                SELECT id, "matchId", seq, "loopNumber", innings, "over", "ballInOver",
                       "isLegal", "runsOffBat", "extrasType"::text AS "extrasType", "extrasRuns",
                       "totalRuns", "isWicket", "dismissalType", striker, "nonStriker", bowler,
                       commentary, "commentarySrc", "createdAt"
                FROM "Ball"
                WHERE "matchId" = ? AND "loopNumber" = ?
                ORDER BY seq ASC
                """,
                (rs, i) -> mapBall(rs),
                matchId, match.loopNumber()
        );

        List<BallDTO> currentInnBalls = loopBalls.stream().filter(b -> b.innings() == match.currentInnings()).toList();
        int legalBefore = (int) currentInnBalls.stream().filter(BallDTO::isLegal).count();
        int over = (legalBefore / 6) + 1;

        Outcome o = generateOutcome();
        int legalAfter = legalBefore + (o.isLegal ? 1 : 0);
        int ballInOver = o.isLegal ? ((legalAfter - 1) % 6) + 1 : (legalBefore % 6) + 1;

        String[] crease = resolveCrease(currentInnBalls, match.battingTeam(), match.bowlingTeam(), over);
        String id = "b_" + UUID.randomUUID().toString().replace("-", "").substring(0, 20);
        int seq = match.nextSeq();
        int totalRuns = o.runsOffBat + o.extrasRuns;

        Timestamp createdAt = jdbc.queryForObject(
                """
                INSERT INTO "Ball" (id, "matchId", seq, "loopNumber", innings, "over", "ballInOver", "isLegal",
                                    "runsOffBat", "extrasType", "extrasRuns", "totalRuns", "isWicket", "dismissalType",
                                    striker, "nonStriker", bowler, "createdAt")
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?::"ExtraType", ?, ?, ?, ?, ?, ?, ?, NOW())
                RETURNING "createdAt"
                """,
                (rs, i) -> rs.getTimestamp("createdAt"),
                id, matchId, seq, match.loopNumber(), match.currentInnings(), over, ballInOver, o.isLegal,
                o.runsOffBat, o.extrasType, o.extrasRuns, totalRuns, o.isWicket, o.dismissalType,
                crease[0], crease[1], crease[2]
        );

        BallDTO ballDto = new BallDTO(
                id, matchId, seq, match.loopNumber(), match.currentInnings(), over, ballInOver, o.isLegal,
                o.runsOffBat, o.extrasType, o.extrasRuns, totalRuns, o.isWicket, o.dismissalType,
                crease[0], crease[1], crease[2], null, null,
                createdAt != null ? createdAt.toInstant().toString() : null
        );

        List<BallDTO> updatedLoop = new ArrayList<>(loopBalls);
        updatedLoop.add(ballDto);
        List<BallDTO> updatedInn = updatedLoop.stream().filter(b -> b.innings() == match.currentInnings()).toList();
        InningsScore currentScore = ScoringEngine.computeInningsScore(updatedInn);

        boolean inningsEnded = ScoringEngine.isInningsComplete(currentScore, match.oversPerInnings(), match.currentInnings(), match.targetRuns());
        boolean matchEnded = inningsEnded && match.currentInnings() == 2;
        boolean overCompleted = (o.isLegal && ballInOver == 6) || inningsEnded;
        int overTotalRuns = updatedInn.stream().filter(b -> b.over() == over).mapToInt(BallDTO::totalRuns).sum();

        MatchScoreboard sbBase = ScoringEngine.computeMatchScoreboard(
                updatedLoop, match.loopNumber(), match.currentInnings(), match.oversPerInnings(),
                match.battingTeam(), match.bowlingTeam(), match.targetRuns(), seq
        );
        PredictionTarget nextTarget = ScoringEngine.getNextPredictionTarget(
                match.loopNumber(), match.currentInnings(), match.oversPerInnings(), updatedInn, inningsEnded, matchEnded
        );
        MatchScoreboard scoreboard = new MatchScoreboard(
                sbBase.loopNumber(), sbBase.currentInnings(), sbBase.oversPerInnings(),
                sbBase.battingTeam(), sbBase.bowlingTeam(), sbBase.targetRuns(),
                sbBase.runsNeeded(), sbBase.ballsRemaining(), sbBase.runs(), sbBase.wickets(),
                sbBase.legalBalls(), sbBase.overs(), sbBase.runRate(),
                sbBase.innings1(), sbBase.innings2(), sbBase.currentOver(), nextTarget, seq
        );

        // Seamless transition: never pause > 3s even at innings breaks or match loops!
        if (matchEnded) {
            jdbc.update(
                    """
                    UPDATE "Match"
                    SET "nextSeq" = ?, "loopNumber" = ?, "currentInnings" = 1,
                        "battingTeam" = ?, "bowlingTeam" = ?, "targetRuns" = NULL,
                        status = 'live'::"MatchStatus", "updatedAt" = NOW()
                    WHERE id = ?
                    """,
                    seq + 1, match.loopNumber() + 1, match.teamA(), match.teamB(), matchId
            );
        } else if (inningsEnded) {
            jdbc.update(
                    """
                    UPDATE "Match"
                    SET "nextSeq" = ?, "currentInnings" = 2,
                        "battingTeam" = ?, "bowlingTeam" = ?, "targetRuns" = ?,
                        status = 'live'::"MatchStatus", "updatedAt" = NOW()
                    WHERE id = ?
                    """,
                    seq + 1, match.teamB(), match.teamA(), currentScore.runs() + 1, matchId
            );
        } else {
            jdbc.update(
                    """
                    UPDATE "Match" SET "nextSeq" = ?, status = 'live'::"MatchStatus", "updatedAt" = NOW() WHERE id = ?
                    """,
                    seq + 1, matchId
            );
        }

        return new TxOutput(
                ballDto, scoreboard, inningsEnded, matchEnded, overCompleted, overTotalRuns,
                match.loopNumber(), match.currentInnings(), over, match.battingTeam(), match.bowlingTeam()
        );
    }

    private Outcome generateOutcome() {
        double r = random.nextDouble();
        if (r < 0.22) return new Outcome(0, "none", 0, true, false, null);
        if (r < 0.48) return new Outcome(1, "none", 0, true, false, null);
        if (r < 0.62) return new Outcome(2, "none", 0, true, false, null);
        if (r < 0.74) return new Outcome(4, "none", 0, true, false, null);
        if (r < 0.81) return new Outcome(6, "none", 0, true, false, null);
        if (r < 0.87) {
            String[] types = {"bowled", "caught", "lbw", "run_out", "stumped"};
            return new Outcome(0, "none", 0, true, true, types[random.nextInt(types.length)]);
        }
        if (r < 0.92) return new Outcome(0, "wide", random.nextDouble() < 0.2 ? 2 : 1, false, false, null);
        if (r < 0.95) {
            double nb = random.nextDouble();
            int bat = nb < 0.35 ? 4 : (nb < 0.65 ? 1 : 0);
            return new Outcome(bat, "no_ball", 1, false, false, null);
        }
        if (r < 0.98) return new Outcome(0, "bye", random.nextDouble() < 0.3 ? 4 : 1, true, false, null);
        return new Outcome(0, "leg_bye", random.nextDouble() < 0.3 ? 2 : 1, true, false, null);
    }

    private String[] resolveCrease(List<BallDTO> innBalls, String battingTeam, String bowlingTeam, int currentOver) {
        List<String> batters = BATTERS.getOrDefault(battingTeam, BATTERS.get("IND"));
        List<String> bowlers = BOWLERS.getOrDefault(bowlingTeam, BOWLERS.get("AUS"));
        int s = 0, ns = 1, next = 2;
        for (BallDTO b : innBalls) {
            if (b.isWicket()) {
                s = Math.min(next, batters.size() - 1);
                next++;
            } else if (b.runsOffBat() % 2 == 1) {
                int tmp = s; s = ns; ns = tmp;
            } else if (("bye".equals(b.extrasType()) || "leg_bye".equals(b.extrasType())) && b.extrasRuns() % 2 == 1) {
                int tmp = s; s = ns; ns = tmp;
            }
            if (b.isLegal() && b.ballInOver() == 6) {
                int tmp = s; s = ns; ns = tmp;
            }
        }
        return new String[]{batters.get(s), batters.get(ns), bowlers.get((currentOver - 1) % bowlers.size())};
    }
}
