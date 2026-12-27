package com.krikbuzz.ai;

import com.krikbuzz.config.AppProperties;
import org.springframework.stereotype.Component;

@Component
public class LlmProviderRegistry {
    private final LlmProvider defaultProvider;
    private volatile LlmProvider overrideProvider;

    public LlmProviderRegistry(AppProperties props) {
        if (props.groqApiKey != null && !props.groqApiKey.isBlank()) {
            this.defaultProvider = new GroqLlmProvider(props.groqApiKey.trim(), props.groqModel, props.aiTimeoutMs);
        } else {
            this.defaultProvider = new MockLlmProvider();
        }
    }

    public LlmProvider get() {
        LlmProvider ov = overrideProvider;
        return ov != null ? ov : defaultProvider;
    }

    public void setOverride(LlmProvider provider) {
        this.overrideProvider = provider;
    }
}
