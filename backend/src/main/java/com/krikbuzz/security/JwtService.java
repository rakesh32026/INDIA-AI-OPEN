package com.krikbuzz.security;

import com.krikbuzz.config.AppProperties;
import com.krikbuzz.model.Models.AuthUserClaims;
import io.jsonwebtoken.Claims;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.security.Keys;
import org.springframework.stereotype.Service;

import javax.crypto.SecretKey;
import java.nio.charset.StandardCharsets;
import java.util.Date;

@Service
public class JwtService {
    private final SecretKey key;
    private final long expirationMs;

    public JwtService(AppProperties props) {
        String secret = props.jwtSecret;
        if (secret == null || secret.length() < 32) {
            // Pad short secrets >= 16 chars deterministically via SHA-256 so HS256 always accepts existing JWT_SECRET
            if (secret == null || secret.length() < 16) {
                throw new IllegalStateException("JWT_SECRET must be at least 16 characters");
            }
            try {
                byte[] hash = java.security.MessageDigest.getInstance("SHA-256")
                        .digest(secret.getBytes(StandardCharsets.UTF_8));
                this.key = Keys.hmacShaKeyFor(hash);
            } catch (Exception e) {
                throw new IllegalStateException("Failed to initialize JWT key", e);
            }
        } else {
            this.key = Keys.hmacShaKeyFor(secret.getBytes(StandardCharsets.UTF_8));
        }
        this.expirationMs = props.jwtExpirationMs;
    }

    public String sign(AuthUserClaims claims) {
        Date now = new Date();
        Date exp = new Date(now.getTime() + expirationMs);
        return Jwts.builder()
                .subject(claims.sub())
                .claim("email", claims.email())
                .claim("name", claims.name())
                .claim("role", claims.role())
                .issuedAt(now)
                .expiration(exp)
                .signWith(key)
                .compact();
    }

    public AuthUserClaims verify(String token) {
        Claims body = Jwts.parser()
                .verifyWith(key)
                .build()
                .parseSignedClaims(token)
                .getPayload();
        return new AuthUserClaims(
                body.getSubject(),
                body.get("email", String.class),
                body.get("name", String.class),
                body.get("role", String.class)
        );
    }
}
