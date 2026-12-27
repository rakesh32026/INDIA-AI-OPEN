package com.krikbuzz.config;

import com.zaxxer.hikari.HikariConfig;
import com.zaxxer.hikari.HikariDataSource;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

import javax.sql.DataSource;
import java.net.URI;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;

/**
 * Parses Neon / standard postgresql:// DATABASE_URL directly into HikariCP.
 * Adds prepareThreshold=0 so PgBouncer transaction pooling works seamlessly.
 */
@Configuration
public class DataSourceConfig {
    @Bean
    public DataSource dataSource(AppProperties props) {
        String raw = props.databaseUrl;
        if (raw == null || raw.isBlank()) {
            throw new IllegalStateException("DATABASE_URL is required");
        }

        HikariConfig config = new HikariConfig();
        config.setDriverClassName("org.postgresql.Driver");
        config.setMaximumPoolSize(10);
        config.setMinimumIdle(1);
        config.setConnectionTimeout(15_000);

        if (raw.startsWith("jdbc:")) {
            config.setJdbcUrl(raw);
            return new HikariDataSource(config);
        }

        String normalized = raw.replaceFirst("^postgres://", "postgresql://");
        URI uri = URI.create(normalized);

        String userInfo = uri.getRawUserInfo();
        if (userInfo != null && userInfo.contains(":")) {
            int sep = userInfo.indexOf(':');
            config.setUsername(URLDecoder.decode(userInfo.substring(0, sep), StandardCharsets.UTF_8));
            config.setPassword(URLDecoder.decode(userInfo.substring(sep + 1), StandardCharsets.UTF_8));
        }

        int port = uri.getPort() > 0 ? uri.getPort() : 5432;
        String query = uri.getRawQuery();
        String jdbcQuery = (query == null || query.isBlank()) ? "sslmode=require&prepareThreshold=0" : query;
        if (!jdbcQuery.contains("prepareThreshold=")) {
            jdbcQuery += "&prepareThreshold=0";
        }

        String jdbcUrl = "jdbc:postgresql://" + uri.getHost() + ":" + port + uri.getRawPath() + "?" + jdbcQuery;
        config.setJdbcUrl(jdbcUrl);
        return new HikariDataSource(config);
    }
}
