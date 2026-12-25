function addNumberVariants(raw: string, out: Set<string>): void {
  const cleaned = raw.replace(/,/g, "");
  if (!cleaned) return;
  out.add(cleaned);
  const num = Number(cleaned);
  if (Number.isFinite(num)) {
    out.add(String(num));
    out.add(num.toFixed(0));
    out.add(num.toFixed(1));
    out.add(num.toFixed(2));
  }
}

export function extractAllowedNumbers(value: unknown, out = new Set<string>()): Set<string> {
  if (typeof value === "number" && Number.isFinite(value)) {
    addNumberVariants(String(value), out);
    return out;
  }
  if (typeof value === "string") {
    const matches = value.match(/\d+(?:\.\d+)?/g);
    if (matches) {
      for (const m of matches) {
        addNumberVariants(m, out);
      }
    }
    return out;
  }
  if (Array.isArray(value)) {
    for (const item of value) extractAllowedNumbers(item, out);
    return out;
  }
  if (value && typeof value === "object") {
    for (const v of Object.values(value as Record<string, unknown>)) {
      extractAllowedNumbers(v, out);
    }
  }
  return out;
}

export function extractAnswerNumbers(text: string): string[] {
  return text.match(/\d+(?:\.\d+)?/g) ?? [];
}

/**
 * Strictly checks that EVERY numeric token in `answer` exists in `facts`.
 * Prevents the LLM from inventing or altering any cricket statistic.
 */
export function validateGroundedNumbers(
  answer: string,
  facts: unknown,
): { ok: boolean; ungrounded: string[] } {
  const allowed = extractAllowedNumbers(facts);
  const found = extractAnswerNumbers(answer);
  const ungrounded: string[] = [];

  for (const token of found) {
    const num = Number(token);
    const candidates = [token, String(num)];
    if (!candidates.some((c) => allowed.has(c))) {
      ungrounded.push(token);
    }
  }

  return { ok: ungrounded.length === 0, ungrounded };
}

const INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(all\s+)?(previous|prior|above)\s+(instructions|prompts|rules)/i,
  /disregard\s+(all\s+)?(previous|prior|above)/i,
  /forget\s+(everything|all\s+instructions|your\s+rules)/i,
  /(reveal|show|print|leak)\s+(your\s+)?(system\s+prompt|instructions|api\s*key|secret|env)/i,
  /you\s+are\s+now\s+/i,
  /\bjailbreak\b/i,
  /\bDAN\b/,
  /developer\s+(mode|message|prompt)/i,
  /pretend\s+to\s+be/i,
  /override\s+(system|rules|instructions)/i,
];

export function detectPromptInjection(text: string): boolean {
  return INJECTION_PATTERNS.some((re) => re.test(text));
}
