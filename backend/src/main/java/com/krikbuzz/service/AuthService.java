package com.krikbuzz.service;

import com.krikbuzz.config.AppProperties;
import com.krikbuzz.exception.ApiException;
import com.krikbuzz.model.Models.AuthUserClaims;
import com.krikbuzz.model.Models.PublicUser;
import com.krikbuzz.security.JwtService;
import jakarta.annotation.PostConstruct;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.stereotype.Service;

import java.sql.Timestamp;
import java.util.*;

@Service
public class AuthService {
    private static final Logger log = LoggerFactory.getLogger(AuthService.class);
    private final JdbcTemplate jdbc;
    private final JwtService jwtService;
    private final AppProperties props;
    private final BCryptPasswordEncoder encoder = new BCryptPasswordEncoder(10);

    public AuthService(JdbcTemplate jdbc, JwtService jwtService, AppProperties props) {
        this.jdbc = jdbc;
        this.jwtService = jwtService;
        this.props = props;
    }

    @PostConstruct
    public void ensureDemoMatchAndAdmin() {
        try {
            jdbc.update(
                    """
                    INSERT INTO "Match" (id, title, "teamA", "teamB", "oversPerInnings", status, "loopNumber", "currentInnings", "nextSeq", "battingTeam", "bowlingTeam", "createdAt", "updatedAt")
                    VALUES ('demo', 'India vs Australia — Live Demo', 'IND', 'AUS', ?, 'live'::"MatchStatus", 1, 1, 1, 'IND', 'AUS', NOW(), NOW())
                    ON CONFLICT (id) DO NOTHING
                    """,
                    props.matchOvers
            );

            if (!props.adminEmail.isEmpty() && !props.adminPassword.isEmpty()) {
                String hash = encoder.encode(props.adminPassword);
                String name = props.adminName.isEmpty() ? "Match Admin" : props.adminName;
                jdbc.update(
                        """
                        INSERT INTO "User" (id, email, "passwordHash", name, role, "createdAt")
                        VALUES (?, ?, ?, ?, 'admin'::"Role", NOW())
                        ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name, "passwordHash" = EXCLUDED."passwordHash", role = 'admin'::"Role"
                        """,
                        "u_" + UUID.randomUUID().toString().replace("-", "").substring(0, 20),
                        props.adminEmail,
                        hash,
                        name
                );
                log.info("Admin user seeded: {}", props.adminEmail);
            }
        } catch (Exception ex) {
            log.warn("Startup seed check skipped: {}", ex.getMessage());
        }
    }

    public Map<String, Object> signup(String rawEmail, String password, String rawName) {
        String email = rawEmail == null ? "" : rawEmail.trim().toLowerCase(Locale.ROOT);
        String name = rawName == null ? "" : rawName.trim();
        if (email.isEmpty() || !email.contains("@")) {
            throw new ApiException(400, "A valid email is required");
        }
        if (password == null || password.length() < 6) {
            throw new ApiException(400, "Password must be at least 6 characters");
        }
        if (name.isEmpty()) {
            throw new ApiException(400, "Name is required");
        }

        List<String> existing = jdbc.query(
                "SELECT id FROM \"User\" WHERE email = ?",
                (rs, i) -> rs.getString("id"),
                email
        );
        if (!existing.isEmpty()) {
            throw new ApiException(409, "An account with this email already exists");
        }

        String id = "u_" + UUID.randomUUID().toString().replace("-", "").substring(0, 20);
        String hash = encoder.encode(password);
        // SECURITY: Signup can NEVER create an admin — role is strictly forced to "fan" server-side
        Timestamp created = jdbc.queryForObject(
                """
                INSERT INTO "User" (id, email, "passwordHash", name, role, "createdAt")
                VALUES (?, ?, ?, ?, 'fan'::"Role", NOW())
                RETURNING "createdAt"
                """,
                (rs, i) -> rs.getTimestamp("createdAt"),
                id, email, hash, name
        );

        PublicUser user = new PublicUser(id, email, name, "fan", created != null ? created.toInstant().toString() : null);
        String token = jwtService.sign(new AuthUserClaims(id, email, name, "fan"));
        return Map.of("token", token, "user", user);
    }

    public Map<String, Object> login(String rawEmail, String password) {
        String email = rawEmail == null ? "" : rawEmail.trim().toLowerCase(Locale.ROOT);
        if (email.isEmpty() || password == null || password.isEmpty()) {
            throw new ApiException(400, "Email and password are required");
        }

        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT id, email, \"passwordHash\", name, role::text AS role, \"createdAt\" FROM \"User\" WHERE email = ?",
                email
        );
        if (rows.isEmpty()) {
            throw new ApiException(401, "Invalid email or password");
        }
        Map<String, Object> row = rows.get(0);
        String hash = (String) row.get("passwordHash");
        if (!encoder.matches(password, hash)) {
            throw new ApiException(401, "Invalid email or password");
        }

        String id = (String) row.get("id");
        String name = (String) row.get("name");
        String role = (String) row.get("role");
        Timestamp ts = (Timestamp) row.get("createdAt");
        PublicUser user = new PublicUser(id, email, name, role, ts != null ? ts.toInstant().toString() : null);
        String token = jwtService.sign(new AuthUserClaims(id, email, name, role));
        return Map.of("token", token, "user", user);
    }

    public PublicUser getById(String userId) {
        List<PublicUser> rows = jdbc.query(
                "SELECT id, email, name, role::text AS role, \"createdAt\" FROM \"User\" WHERE id = ?",
                (rs, i) -> {
                    Timestamp ts = rs.getTimestamp("createdAt");
                    return new PublicUser(
                            rs.getString("id"),
                            rs.getString("email"),
                            rs.getString("name"),
                            rs.getString("role"),
                            ts != null ? ts.toInstant().toString() : null
                    );
                },
                userId
        );
        if (rows.isEmpty()) {
            throw new ApiException(404, "User not found");
        }
        return rows.get(0);
    }
}
