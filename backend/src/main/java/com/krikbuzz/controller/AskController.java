package com.krikbuzz.controller;

import com.krikbuzz.service.InningsSummaryService;
import com.krikbuzz.service.MatchService;
import com.krikbuzz.service.StatsService;
import org.springframework.web.bind.annotation.*;

import java.util.Map;

@RestController
@RequestMapping("/api/matches")
public class AskController {
    private final StatsService statsService;
    private final InningsSummaryService summaryService;
    private final MatchService matchService;

    public AskController(StatsService statsService, InningsSummaryService summaryService, MatchService matchService) {
        this.statsService = statsService;
        this.summaryService = summaryService;
        this.matchService = matchService;
    }

    public record AskRequest(String question) {}

    @PostMapping("/{id}/ask")
    public Map<String, String> ask(@PathVariable String id, @RequestBody AskRequest body) {
        return Map.of("answer", statsService.ask(id, body.question()));
    }

    @GetMapping("/{id}/summaries")
    public Map<String, Object> summaries(@PathVariable String id) {
        matchService.getMatchRow(id);
        return Map.of("summaries", summaryService.getSummaries(id));
    }
}
