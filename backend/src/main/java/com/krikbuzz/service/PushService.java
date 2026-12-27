package com.krikbuzz.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.krikbuzz.config.AppProperties;
import com.krikbuzz.model.Models.BallDTO;
import nl.martijndwars.webpush.Notification;
import nl.martijndwars.webpush.Utils;
import org.bouncycastle.jce.ECNamedCurveTable;
import org.bouncycastle.jce.interfaces.ECPublicKey;
import org.bouncycastle.jce.provider.BouncyCastleProvider;
import org.bouncycastle.jce.spec.ECNamedCurveParameterSpec;
import org.jose4j.lang.JoseException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import java.security.*;
import java.util.*;

@Service
public class PushService {
    private static final Logger log = LoggerFactory.getLogger(PushService.class);

    private final AppProperties props;
    private final JdbcTemplate jdbc;
    private final ObjectMapper mapper = new ObjectMapper();

    private String publicKey;
    private String privateKey;
    private nl.martijndwars.webpush.PushService pushClient;

    public PushService(AppProperties props, JdbcTemplate jdbc) {
        this.props = props;
        this.jdbc = jdbc;
        if (Security.getProvider(BouncyCastleProvider.PROVIDER_NAME) == null) {
            Security.addProvider(new BouncyCastleProvider());
        }
    }

    private synchronized void ensureInit() {
        if (pushClient != null) return;
        try {
            if (!props.vapidPublicKey.isBlank() && !props.vapidPrivateKey.isBlank()) {
                this.publicKey = props.vapidPublicKey.trim();
                this.privateKey = props.vapidPrivateKey.trim();
            } else {
                ECNamedCurveParameterSpec spec = ECNamedCurveTable.getParameterSpec("prime256v1");
                KeyPairGenerator kpg = KeyPairGenerator.getInstance("ECDH", BouncyCastleProvider.PROVIDER_NAME);
                kpg.initialize(spec);
                KeyPair kp = kpg.generateKeyPair();
                byte[] pubBytes = Utils.encode((ECPublicKey) kp.getPublic());
                byte[] privBytes = ((org.bouncycastle.jce.interfaces.ECPrivateKey) kp.getPrivate()).getD().toByteArray();
                this.publicKey = Base64.getUrlEncoder().withoutPadding().encodeToString(pubBytes);
                this.privateKey = Base64.getUrlEncoder().withoutPadding().encodeToString(privBytes);
                log.warn("VAPID keys not set; generated ephemeral keys for this process.");
            }
            this.pushClient = new nl.martijndwars.webpush.PushService(this.publicKey, this.privateKey, props.vapidSubject);
        } catch (Exception ex) {
            log.warn("Web Push initialization failed: {}", ex.getMessage());
        }
    }

    public String getVapidPublicKey() {
        ensureInit();
        return publicKey != null ? publicKey : "";
    }

    public void saveSubscription(String matchId, String endpoint, String p256dh, String auth, String userId) {
        String id = "ps_" + UUID.randomUUID().toString().replace("-", "").substring(0, 20);
        jdbc.update(
                """
                INSERT INTO "PushSubscription" (id, "matchId", endpoint, p256dh, auth, "userId", "createdAt")
                VALUES (?, ?, ?, ?, ?, ?, NOW())
                ON CONFLICT (endpoint) DO UPDATE
                SET "matchId" = EXCLUDED."matchId", p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth, "userId" = EXCLUDED."userId"
                """,
                id, matchId, endpoint, p256dh, auth, userId
        );
    }

    public void removeSubscription(String endpoint) {
        jdbc.update("DELETE FROM \"PushSubscription\" WHERE endpoint = ?", endpoint);
    }

    public void sendWicketPush(BallDTO ball) {
        if (!ball.isWicket()) return;
        ensureInit();
        if (pushClient == null) return;

        List<Map<String, Object>> subs = jdbc.queryForList(
                "SELECT id, endpoint, p256dh, auth FROM \"PushSubscription\" WHERE \"matchId\" = ?",
                ball.matchId()
        );
        if (subs.isEmpty()) return;

        String how = ball.dismissalType() != null ? ball.dismissalType().replace("_", " ") : "out";
        String payload;
        try {
            payload = mapper.writeValueAsString(Map.of(
                    "title", "WICKET! " + ball.striker() + " is " + how,
                    "body", "Over " + (ball.over() - 1) + "." + ball.ballInOver() + " · " + ball.bowler() + " strikes in Innings " + ball.innings() + "!",
                    "matchId", ball.matchId(),
                    "seq", ball.seq(),
                    "tag", "wicket-" + ball.matchId() + "-" + ball.seq(),
                    "url", "/"
            ));
        } catch (Exception ex) {
            return;
        }

        for (Map<String, Object> sub : subs) {
            String subId = (String) sub.get("id");
            String endpoint = (String) sub.get("endpoint");
            String p256dh = (String) sub.get("p256dh");
            String auth = (String) sub.get("auth");
            try {
                Notification notification = new Notification(endpoint, p256dh, auth, payload);
                var response = pushClient.send(notification);
                int status = response.getStatusLine().getStatusCode();
                if (status == 404 || status == 410) {
                    jdbc.update("DELETE FROM \"PushSubscription\" WHERE id = ?", subId);
                }
            } catch (Exception ex) {
                log.debug("Push delivery failed for {}: {}", endpoint, ex.getMessage());
            }
        }
    }
}
