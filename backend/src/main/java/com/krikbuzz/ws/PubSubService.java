package com.krikbuzz.ws;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.krikbuzz.config.AppProperties;
import jakarta.annotation.PreDestroy;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.redis.connection.MessageListener;
import org.springframework.data.redis.connection.RedisStandaloneConfiguration;
import org.springframework.data.redis.connection.lettuce.LettuceClientConfiguration;
import org.springframework.data.redis.connection.lettuce.LettuceConnectionFactory;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.listener.PatternTopic;
import org.springframework.data.redis.listener.RedisMessageListenerContainer;
import org.springframework.stereotype.Service;

import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.function.BiConsumer;

/**
 * Local in-memory pub/sub by default; automatically upgrades to Redis pub/sub
 * (and distributed simulator leader lock) when REDIS_URL is configured.
 */
@Service
public class PubSubService {
    private static final Logger log = LoggerFactory.getLogger(PubSubService.class);
    private static final String PREFIX = "krikbuzz:match:";

    private final ObjectMapper mapper = new ObjectMapper();
    private final List<BiConsumer<String, Map<String, Object>>> listeners = new CopyOnWriteArrayList<>();

    private LettuceConnectionFactory connectionFactory;
    private StringRedisTemplate redisTemplate;
    private RedisMessageListenerContainer container;
    private boolean redisEnabled = false;

    public PubSubService(AppProperties props) {
        if (props.redisUrl != null && !props.redisUrl.isBlank()) {
            try {
                URI uri = URI.create(props.redisUrl.trim());
                RedisStandaloneConfiguration conf = new RedisStandaloneConfiguration(uri.getHost(), uri.getPort() > 0 ? uri.getPort() : 6379);
                if (uri.getUserInfo() != null && uri.getUserInfo().contains(":")) {
                    conf.setPassword(uri.getUserInfo().substring(uri.getUserInfo().indexOf(':') + 1));
                }
                LettuceClientConfiguration.LettuceClientConfigurationBuilder builder = LettuceClientConfiguration.builder();
                if ("rediss".equalsIgnoreCase(uri.getScheme())) {
                    builder.useSsl();
                }
                this.connectionFactory = new LettuceConnectionFactory(conf, builder.build());
                this.connectionFactory.afterPropertiesSet();
                this.redisTemplate = new StringRedisTemplate(connectionFactory);
                this.redisTemplate.afterPropertiesSet();

                this.container = new RedisMessageListenerContainer();
                this.container.setConnectionFactory(connectionFactory);
                MessageListener ml = (message, pattern) -> {
                    try {
                        String channel = new String(message.getChannel(), StandardCharsets.UTF_8);
                        String matchId = channel.startsWith(PREFIX) ? channel.substring(PREFIX.length()) : channel;
                        String json = new String(message.getBody(), StandardCharsets.UTF_8);
                        @SuppressWarnings("unchecked")
                        Map<String, Object> payload = mapper.readValue(json, Map.class);
                        for (var l : listeners) l.accept(matchId, payload);
                    } catch (Exception ex) {
                        log.warn("Failed to parse Redis pub/sub message", ex);
                    }
                };
                this.container.addMessageListener(ml, new PatternTopic(PREFIX + "*"));
                this.container.afterPropertiesSet();
                this.container.start();
                this.redisEnabled = true;
                log.info("Redis pub/sub enabled");
            } catch (Exception ex) {
                log.warn("Redis unavailable, using local pub/sub: {}", ex.getMessage());
            }
        }
    }

    public boolean isRedisEnabled() {
        return redisEnabled;
    }

    public StringRedisTemplate getRedisTemplate() {
        return redisTemplate;
    }

    public void subscribe(BiConsumer<String, Map<String, Object>> listener) {
        listeners.add(listener);
    }

    public void publish(String matchId, Map<String, Object> payload) {
        if (redisEnabled && redisTemplate != null) {
            try {
                redisTemplate.convertAndSend(PREFIX + matchId, mapper.writeValueAsString(payload));
                return;
            } catch (Exception ex) {
                log.warn("Redis publish failed, dispatching locally: {}", ex.getMessage());
            }
        }
        for (var l : listeners) l.accept(matchId, payload);
    }

    public boolean acquireLeaderLock(String key, String ownerId, long ttlMs) {
        if (!redisEnabled || redisTemplate == null) return true;
        try {
            String lockKey = "krikbuzz:lock:" + key;
            String current = redisTemplate.opsForValue().get(lockKey);
            if (ownerId.equals(current)) {
                redisTemplate.expire(lockKey, Duration.ofMillis(ttlMs));
                return true;
            }
            Boolean acquired = redisTemplate.opsForValue().setIfAbsent(lockKey, ownerId, Duration.ofMillis(ttlMs));
            return Boolean.TRUE.equals(acquired);
        } catch (Exception ex) {
            return true;
        }
    }

    @PreDestroy
    public void close() {
        if (container != null) container.stop();
        if (connectionFactory != null) connectionFactory.destroy();
    }
}
