package com.krikbuzz.security;

import com.krikbuzz.exception.ApiException;
import com.krikbuzz.model.Models.AuthUserClaims;
import org.springframework.stereotype.Component;

@Component
public class AuthHelper {
    private final JwtService jwtService;

    public AuthHelper(JwtService jwtService) {
        this.jwtService = jwtService;
    }

    public AuthUserClaims requireAuth(String authorizationHeader) {
        if (authorizationHeader == null || !authorizationHeader.startsWith("Bearer ")) {
            throw new ApiException(401, "Missing or invalid Authorization header");
        }
        String token = authorizationHeader.substring("Bearer ".length()).trim();
        try {
            return jwtService.verify(token);
        } catch (Exception ex) {
            throw new ApiException(401, "Invalid or expired token");
        }
    }

    public AuthUserClaims requireAdmin(String authorizationHeader) {
        AuthUserClaims user = requireAuth(authorizationHeader);
        if (!"admin".equals(user.role())) {
            throw new ApiException(403, "Admin access required");
        }
        return user;
    }

    public AuthUserClaims optionalAuth(String authorizationHeader) {
        if (authorizationHeader == null || !authorizationHeader.startsWith("Bearer ")) {
            return null;
        }
        try {
            return jwtService.verify(authorizationHeader.substring("Bearer ".length()).trim());
        } catch (Exception ignored) {
            return null;
        }
    }
}
