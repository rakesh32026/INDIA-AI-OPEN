package com.krikbuzz.ai;

public interface LlmProvider {
    String name();
    boolean isMock();
    String generate(String systemPrompt, String userPrompt, int maxTokens, double temperature, long timeoutMs) throws Exception;
}
