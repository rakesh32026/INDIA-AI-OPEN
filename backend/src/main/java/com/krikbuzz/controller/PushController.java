package com.krikbuzz.controller;

import com.krikbuzz.exception.ApiException;
import com.krikbuzz.model.Models.AuthUserClaims;
import com.krikbuzz.security.AuthHelper;
import com.krikbuzz.service.MatchService;
import com.krikbuzz.service.PushService;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.Map;

@RestController
@RequestMapping("/api/push")
public class PushController {
    private final PushService pushService;
    private final MatchService matchService;
    private final AuthHelper authHelper;

    public PushController(PushService pushService, MatchService matchService, AuthHelper authHelper) {
        this.pushService = pushService;
        this.matchService = matchService;
        this.authHelper = authHelper;
    }

    public record Keys(String p256dh, String auth) {}
    public record SubscriptionBody(String endpoint, Keys keys) {}
    public record SubscribeRequest(String matchId, SubscriptionBody subscription) {}
    public record UnsubscribeRequest(String endpoint) {}

    @GetMapping("/vapid-public-key")
    public Map<String, String> vapidPublicKey() {
        return Map.of("publicKey", pushService.getVapidPublicKey());
    }

    @PostMapping("/subscribe")
    public ResponseEntity<Map<String, Boolean>> subscribe(
            @RequestHeader(value = "Authorization", required = false) String auth,
            @RequestBody SubscribeRequest body
    ) {
        if (body.subscription() == null || body.subscription().endpoint() == null
                || !body.subscription().endpoint().startsWith("http")
                || body.subscription().keys() == null
                || body.subscription().keys().p256dh() == null
                || body.subscription().keys().auth() == null) {
            throw new ApiException(400, "Invalid push subscription payload");
        }
        String matchId = (body.matchId() == null || body.matchId().isBlank()) ? "demo" : body.matchId().trim();
        matchService.getMatchRow(matchId);
        AuthUserClaims user = authHelper.optionalAuth(auth);
        pushService.saveSubscription(
                matchId,
                body.subscription().endpoint(),
                body.subscription().keys().p256dh(),
                body.subscription().keys().auth(),
                user != null ? user.sub() : null
        );
        return ResponseEntity.status(HttpStatus.CREATED).body(Map.of("ok", true));
    }

    @PostMapping("/unsubscribe")
    public Map<String, Boolean> unsubscribe(@RequestBody UnsubscribeRequest body) {
        if (body.endpoint() == null || !body.endpoint().startsWith("http")) {
            throw new ApiException(400, "Valid endpoint URL required");
        }
        pushService.removeSubscription(body.endpoint());
        return Map.of("ok", true);
    }
}
