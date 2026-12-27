package com.krikbuzz.ai;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.List;
import java.util.Map;

public class GroqLlmProvider implements LlmProvider {
    private static final String GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
    private final String apiKey;
    private final String model;
    private final long defaultTimeoutMs;
    private final HttpClient httpClient;
    private final ObjectMapper mapper = new ObjectMapper();

    public GroqLlmProvider(String apiKey, String model, long defaultTimeoutMs) {
        this.apiKey = apiKey;
        this.model = model;
        this.defaultTimeoutMs = defaultTimeoutMs;
        this.httpClient = HttpClient.newBuilder()
                .connectTimeout(Duration.ofMillis(defaultTimeoutMs))
                .build();
    }

    @Override
    public String name() {
        return "groq";
    }

    @Override
    public boolean isMock() {
        return false;
    }

    @Override
    public String generate(String systemPrompt, String userPrompt, int maxTokens, double temperature, long timeoutMs) throws Exception {
        Map<String, Object> body = Map.of(
                "model", model,
                "messages", List.of(
                        Map.of("role", "system", "content", systemPrompt),
                        Map.of("role", "user", "content", userPrompt)
                ),
                "max_tokens", maxTokens,
                "temperature", temperature
        );

        HttpRequest request = HttpRequest.newBuilder()
                .uri(URI.create(GROQ_URL))
                .timeout(Duration.ofMillis(timeoutMs > 0 ? timeoutMs : defaultTimeoutMs))
                .header("Content-Type", "application/json")
                .header("Authorization", "Bearer " + apiKey)
                .POST(HttpRequest.BodyPublishers.ofString(mapper.writeValueAsString(body)))
                .build();

        HttpResponse<String> response = httpClient.send(request, HttpResponse.BodyHandlers.ofString());
        if (response.statusCode() < 200 || response.statusCode() >= 300) {
            throw new RuntimeException("Groq API error " + response.statusCode());
        }

        JsonNode root = mapper.readTree(response.body());
        String content = root.path("choices").path(0).path("message").path("content").asText("").trim();
        if (content.isEmpty()) {
            throw new RuntimeException("Groq returned empty completion");
        }
        return content;
    }
}
