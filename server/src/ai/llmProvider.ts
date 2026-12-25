import { config } from "../config";
import { GroqProvider } from "./groqProvider";
import { MockLLMProvider } from "./mockProvider";

export interface LLMRequest {
  system: string;
  user: string;
  maxTokens?: number;
  temperature?: number;
  timeoutMs?: number;
}

export interface LLMProvider {
  readonly name: string;
  readonly isMock: boolean;
  generate(req: LLMRequest): Promise<string>;
}

let customProvider: LLMProvider | null = null;
let defaultProvider: LLMProvider | null = null;

export function getLLMProvider(): LLMProvider {
  if (customProvider) return customProvider;
  if (!defaultProvider) {
    if (config.GROQ_API_KEY && config.GROQ_API_KEY.trim().length > 0) {
      defaultProvider = new GroqProvider(config.GROQ_API_KEY.trim(), config.GROQ_MODEL, config.AI_TIMEOUT_MS);
    } else {
      defaultProvider = new MockLLMProvider();
    }
  }
  return defaultProvider;
}

export function setLLMProvider(provider: LLMProvider | null): void {
  customProvider = provider;
}
