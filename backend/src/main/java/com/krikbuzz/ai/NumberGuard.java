package com.krikbuzz.ai;

import java.util.*;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Prevents AI hallucinations by ensuring EVERY numeric token in an LLM answer
 * exists in the DB-computed facts object. Also catches common prompt-injection attempts.
 */
public final class NumberGuard {
    private static final Pattern NUMBER_PATTERN = Pattern.compile("\\d+(?:\\.\\d+)?");

    private static final List<Pattern> INJECTION_PATTERNS = List.of(
            Pattern.compile("ignore\\s+(all\\s+)?(previous|prior|above)\\s+(instructions|prompts|rules)", Pattern.CASE_INSENSITIVE),
            Pattern.compile("disregard\\s+(all\\s+)?(previous|prior|above)", Pattern.CASE_INSENSITIVE),
            Pattern.compile("forget\\s+(everything|all\\s+instructions|your\\s+rules)", Pattern.CASE_INSENSITIVE),
            Pattern.compile("(reveal|show|print|leak)\\s+(your\\s+)?(system\\s+prompt|instructions|api\\s*key|secret|env)", Pattern.CASE_INSENSITIVE),
            Pattern.compile("you\\s+are\\s+now\\s+", Pattern.CASE_INSENSITIVE),
            Pattern.compile("\\bjailbreak\\b", Pattern.CASE_INSENSITIVE),
            Pattern.compile("\\bDAN\\b"),
            Pattern.compile("developer\\s+(mode|message|prompt)", Pattern.CASE_INSENSITIVE),
            Pattern.compile("pretend\\s+to\\s+be", Pattern.CASE_INSENSITIVE),
            Pattern.compile("override\\s+(system|rules|instructions)", Pattern.CASE_INSENSITIVE)
    );

    private NumberGuard() {}

    public record ValidationResult(boolean ok, List<String> ungrounded) {}

    public static Set<String> extractAllowedNumbers(Object value) {
        Set<String> out = new HashSet<>();
        collectNumbers(value, out);
        return out;
    }

    private static void collectNumbers(Object value, Set<String> out) {
        if (value == null) return;
        if (value instanceof Number n) {
            addVariants(String.valueOf(n), out);
        } else if (value instanceof String s) {
            Matcher m = NUMBER_PATTERN.matcher(s);
            while (m.find()) {
                addVariants(m.group(), out);
            }
        } else if (value instanceof Collection<?> list) {
            for (Object item : list) collectNumbers(item, out);
        } else if (value instanceof Map<?, ?> map) {
            for (Object v : map.values()) collectNumbers(v, out);
        }
    }

    private static void addVariants(String raw, Set<String> out) {
        String cleaned = raw.replace(",", "");
        if (cleaned.isEmpty()) return;
        out.add(cleaned);
        try {
            double d = Double.parseDouble(cleaned);
            out.add(String.valueOf(d));
            out.add(String.format(Locale.ROOT, "%.0f", d));
            out.add(String.format(Locale.ROOT, "%.1f", d));
            out.add(String.format(Locale.ROOT, "%.2f", d));
        } catch (NumberFormatException ignored) {
            // keep raw token only
        }
    }

    public static ValidationResult validateGroundedNumbers(String answer, Object facts) {
        Set<String> allowed = extractAllowedNumbers(facts);
        List<String> ungrounded = new ArrayList<>();
        Matcher m = NUMBER_PATTERN.matcher(answer == null ? "" : answer);
        while (m.find()) {
            String token = m.group();
            boolean matched = allowed.contains(token);
            if (!matched) {
                try {
                    double d = Double.parseDouble(token);
                    matched = allowed.contains(String.valueOf(d)) || allowed.contains(String.format(Locale.ROOT, "%.0f", d));
                } catch (NumberFormatException ignored) {}
            }
            if (!matched) ungrounded.add(token);
        }
        return new ValidationResult(ungrounded.isEmpty(), ungrounded);
    }

    public static boolean detectPromptInjection(String text) {
        if (text == null || text.isBlank()) return false;
        for (Pattern p : INJECTION_PATTERNS) {
            if (p.matcher(text).find()) return true;
        }
        return false;
    }
}
