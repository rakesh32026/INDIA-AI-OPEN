package com.krikbuzz.controller;

import com.krikbuzz.model.Models.AuthUserClaims;
import com.krikbuzz.security.AuthHelper;
import com.krikbuzz.service.AuthService;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.Map;

@RestController
@RequestMapping("/api/auth")
public class AuthController {
    private final AuthService authService;
    private final AuthHelper authHelper;

    public AuthController(AuthService authService, AuthHelper authHelper) {
        this.authService = authService;
        this.authHelper = authHelper;
    }

    public record SignupRequest(String email, String password, String name) {}
    public record LoginRequest(String email, String password) {}

    @PostMapping("/signup")
    public ResponseEntity<Map<String, Object>> signup(@RequestBody SignupRequest body) {
        return ResponseEntity.status(HttpStatus.CREATED).body(authService.signup(body.email(), body.password(), body.name()));
    }

    @PostMapping("/login")
    public Map<String, Object> login(@RequestBody LoginRequest body) {
        return authService.login(body.email(), body.password());
    }

    @GetMapping("/me")
    public Map<String, Object> me(@RequestHeader(value = "Authorization", required = false) String auth) {
        AuthUserClaims claims = authHelper.requireAuth(auth);
        return Map.of("user", authService.getById(claims.sub()));
    }
}
