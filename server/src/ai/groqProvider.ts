import type { LLMProvider, LLMRequest } from "./llmProvider";

export class GroqProvider implements LLMProvider {
  readonly name = "groq";
  readonly isMock = false;

  constructor(
    private apiKey: string,
    private model: string,
    private defaultTimeoutMs: number,
  ) {}

  async generate(req: LLMRequest): Promise<string> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), req.timeoutMs ?? this.defaultTimeoutMs);

    try {
      const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify({
          model: this.model,
          messages: [
            { role: "system", content: req.system },
            { role: "user", content: req.user },
          ],
          temperature: req.temperature ?? 0.2,
          max_tokens: req.maxTokens ?? 220,
        }),
        signal: controller.signal,
      });

      if (!res.ok) {
        const body = await res.text().catch(() => "");
        throw new Error(`Groq API error ${res.status}: ${body.slice(0, 200)}`);
      }

      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const content = data.choices?.[0]?.message?.content?.trim();
      if (!content) {
        throw new Error("Groq returned empty completion");
      }
      return content;
    } finally {
      clearTimeout(timeout);
    }
  }
}
