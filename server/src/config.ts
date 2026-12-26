import path from "node:path";
import dotenv from "dotenv";
import { z } from "zod";

const rootDir = path.resolve(__dirname, "..", "..");
if (process.env.TEST_ENV_FILE) {
  dotenv.config({ path: path.resolve(rootDir, process.env.TEST_ENV_FILE) });
} else if (process.env.NODE_ENV === "test") {
  dotenv.config({ path: path.join(rootDir, ".env.test") });
} else {
  dotenv.config({ path: path.join(rootDir, ".env.local") });
  dotenv.config({ path: path.join(rootDir, ".env") });
}

const boolFromEnv = (defaultVal: boolean) =>
  z
    .string()
    .optional()
    .transform((v) => {
      if (v === undefined || v === "") return defaultVal;
      return v.toLowerCase() === "true" || v === "1";
    });

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(3000),
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  DATABASE_URL_UNPOOLED: z.string().min(1).optional(),
  JWT_SECRET: z.string().min(16, "JWT_SECRET must be at least 16 characters"),
  JWT_EXPIRES_IN: z.string().default("7d"),
  SIM_ENABLED: boolFromEnv(true),
  SIM_INTERVAL_MS: z.coerce.number().int().min(50).max(3000).default(2500),
  MATCH_OVERS: z.coerce.number().int().min(1).max(50).default(5),
  REDIS_URL: z.string().optional(),
  GROQ_API_KEY: z.string().optional(),
  GROQ_MODEL: z.string().default("llama-3.1-8b-instant"),
  AI_TIMEOUT_MS: z.coerce.number().int().min(500).max(10000).default(3000),
  VAPID_PUBLIC_KEY: z.string().optional(),
  VAPID_PRIVATE_KEY: z.string().optional(),
  VAPID_SUBJECT: z.string().default("mailto:admin@krikbuzz.local"),
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  console.error("Invalid environment configuration:", parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const config = parsed.data;
