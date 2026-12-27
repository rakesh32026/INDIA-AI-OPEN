package com.krikbuzz.controller;

import com.krikbuzz.exception.ApiException;
import com.krikbuzz.security.AuthHelper;
import com.krikbuzz.service.MatchService;
import org.springframework.web.bind.annotation.*;

import java.util.Map;

@RestController
@RequestMapping("/api/matches")
public class MatchController {
    private final MatchService matchService;
    private final AuthHelper authHelper;

    public MatchController(MatchService matchService, AuthHelper authHelper) {
        this.matchService = matchService;
        this.authHelper = authHelper;
    }

    @GetMapping
    public Map<String, Object> listMatches() {
        return Map.of("matches", matchService.listMatches());
    }

    @GetMapping("/{id}/balls")
    public Map<String, Object> balls(
            @PathVariable String id,
            @RequestParam(value = "since", required = false) String sinceRaw
    ) {
        int since = 0;
        if (sinceRaw != null && !sinceRaw.isBlank()) {
            try {
                since = Integer.parseInt(sinceRaw.trim());
                if (since < 0) throw new NumberFormatException();
            } catch (NumberFormatException ex) {
                throw new ApiException(400, "Query param 'since' must be a non-negative integer");
            }
        }
        return Map.of("balls", matchService.getBallsSince(id, since));
    }

    @PostMapping("/{id}/simulate")
    public MatchService.AdvanceResult simulate(
            @PathVariable String id,
            @RequestHeader(value = "Authorization", required = false) String auth
    ) {
        authHelper.requireAdmin(auth);
        matchService.getMatchRow(id);
        return matchService.advanceOneBall(id);
    }
}
