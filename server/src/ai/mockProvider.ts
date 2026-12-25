import type { LLMProvider, LLMRequest } from "./llmProvider";

/**
 * Deterministic fallback provider used when GROQ_API_KEY is not configured.
 * Services detect `isMock` and apply their safe template/filter/code logic.
 */
export class MockLLMProvider implements LLMProvider {
  readonly name = "mock";
  readonly isMock = true;

  async generate(_req: LLMRequest): Promise<string> {
    throw new Error("MOCK_LLM_UNCONFIGURED");
  }
}
