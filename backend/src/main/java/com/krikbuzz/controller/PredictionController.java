package com.krikbuzz.controller;

import com.krikbuzz.exception.ApiException;
import com.krikbuzz.model.Models.AuthUserClaims;
import com.krikbuzz.model.Models.PredictionDTO;
import com.krikbuzz.security.AuthHelper;
import com.krikbuzz.service.MatchService;
import com.krikbuzz.service.PredictionService;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.Map;

@RestController
@RequestMapping("/api/matches")
public class PredictionController {
    private final PredictionService predictionService;
    private final MatchService matchService;
    private final AuthHelper authHelper;

    public PredictionController(PredictionService predictionService, MatchService matchService, AuthHelper authHelper) {
        this.predictionService = predictionService;
        this.matchService = matchService;
        this.authHelper = authHelper;
    }

    public record PredictRequest(Integer innings, Integer over, String bucket) {}

    @PostMapping("/{id}/predictions")
    public ResponseEntity<Map<String, Object>> predict(
            @PathVariable String id,
            @RequestHeader(value = "Authorization", required = false) String auth,
            @RequestBody PredictRequest body
    ) {
        AuthUserClaims user = authHelper.requireAuth(auth);
        if (body.innings() == null || body.over() == null || body.bucket() == null) {
            throw new ApiException(400, "innings, over, and bucket are required");
        }
        PredictionDTO created = predictionService.createPrediction(user.sub(), id, body.innings(), body.over(), body.bucket());
        return ResponseEntity.status(HttpStatus.CREATED).body(Map.of("prediction", created));
    }

    @GetMapping("/{id}/predictions/me")
    public Map<String, Object> myPredictions(
            @PathVariable String id,
            @RequestHeader(value = "Authorization", required = false) String auth
    ) {
        AuthUserClaims user = authHelper.requireAuth(auth);
        return Map.of("predictions", predictionService.getUserPredictions(id, user.sub()));
    }

    @GetMapping("/{id}/leaderboard")
    public Map<String, Object> leaderboard(@PathVariable String id) {
        matchService.getMatchRow(id);
        return Map.of("matchId", id, "leaderboard", predictionService.getLeaderboard(id));
    }
}
