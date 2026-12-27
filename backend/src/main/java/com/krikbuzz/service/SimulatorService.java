package com.krikbuzz.service;

import com.krikbuzz.config.AppProperties;
import com.krikbuzz.ws.PubSubService;
import jakarta.annotation.PostConstruct;
import jakarta.annotation.PreDestroy;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.util.UUID;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;

@Service
public class SimulatorService {
    private static final Logger log = LoggerFactory.getLogger(SimulatorService.class);
    private static final String INSTANCE_ID = UUID.randomUUID().toString();

    private final AppProperties props;
    private final MatchService matchService;
    private final PubSubService pubSub;
    private final ScheduledExecutorService scheduler = Executors.newSingleThreadScheduledExecutor();

    public SimulatorService(AppProperties props, MatchService matchService, PubSubService pubSub) {
        this.props = props;
        this.matchService = matchService;
        this.pubSub = pubSub;
    }

    @PostConstruct
    public void start() {
        if (!props.simEnabled) {
            log.info("Simulator disabled (SIM_ENABLED=false)");
            return;
        }
        log.info("Simulator started for \"demo\" (every {}ms)", props.simIntervalMs);
        scheduler.scheduleAtFixedRate(this::tick, props.simIntervalMs, props.simIntervalMs, TimeUnit.MILLISECONDS);
    }

    private void tick() {
        try {
            long lockTtl = Math.max(5000L, props.simIntervalMs * 2L);
            if (!pubSub.acquireLeaderLock("sim:demo", INSTANCE_ID, lockTtl)) {
                return;
            }
            matchService.advanceOneBall("demo");
        } catch (Exception ex) {
            log.error("Simulator tick error: {}", ex.getMessage());
        }
    }

    @PreDestroy
    public void stop() {
        scheduler.shutdownNow();
    }
}
