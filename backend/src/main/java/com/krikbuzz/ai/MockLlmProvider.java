package com.krikbuzz.ai;

public class MockLlmProvider implements LlmProvider {
    @Override
    public String name() {
        return "mock";
    }

    @Override
    public boolean isMock() {
        return true;
    }

    @Override
    public String generate(String systemPrompt, String userPrompt, int maxTokens, double temperature, long timeoutMs) {
        throw new IllegalStateException("MOCK_LLM_UNCONFIGURED");
    }
}
