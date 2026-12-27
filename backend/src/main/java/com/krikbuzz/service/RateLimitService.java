package com.krikbuzz.service;

import com.krikbuzz.ws.PubSubService;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Service;

import java.time.Duration;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;

@Service
public class RateLimitService {
    private static final long WINDOW_MS = 10_000L;
    private static final int MAX_MESSAGES = 5;

    private final PubSubService pubSub;
    private final Map<String, List<Long>> localBuckets = new ConcurrentHashMap<>();

    public RateLimitService(PubSubService pubSub) {
        this.pubSub = pubSub;
    }

    public boolean allowChatMessage(String userId) {
        long now = System.currentTimeMillis();
        long windowStart = now - WINDOW_MS;

        StringRedisTemplate redis = pubSub.getRedisTemplate();
        if (pubSub.isRedisEnabled() && redis != null) {
            try {
                String key = "krikbuzz:rl:chat:" + userId;
                redis.opsForZSet().removeRangeByScore(key, 0, windowStart);
                Long count = redis.opsForZSet().zCard(key);
                if (count != null && count >= MAX_MESSAGES) {
                    return false;
                }
                redis.opsForZSet().add(key, now + "-" + UUID.randomUUID().toString().substring(0, 6), now);
                redis.expire(key, Duration.ofMillis(WINDOW_MS + 1000));
                return true;
            } catch (Exception ignored) {
                // fall through to local limiter
            }
        }

        List<Long> bucket = localBuckets.computeIfAbsent(userId, k -> Collections.synchronizedList(new ArrayList<>()));
        synchronized (bucket) {
            bucket.removeIf(ts -> ts <= windowStart);
            if (bucket.size() >= MAX_MESSAGES) {
                return false;
            }
            bucket.add(now);
            return true;
        }
    }
}
