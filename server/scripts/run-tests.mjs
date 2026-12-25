import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..", "..");
const testEnvPath = path.join(rootDir, ".env.test");

if (!fs.existsSync(testEnvPath)) {
  console.error("ERROR: .env.test not found. Tests MUST run against the Neon 'test' branch, never production.");
  process.exit(1);
}

dotenv.config({ path: testEnvPath, override: true });

if (process.env.NEON_BRANCH === "production") {
  console.error("ERROR: Refusing to run tests against the 'production' Neon branch!");
  process.exit(1);
}

process.env.NODE_ENV = "test";
process.env.SIM_ENABLED = "false";
process.env.JWT_SECRET ||= "test-jwt-secret-at-least-16-chars-long";

const extraArgs = process.argv.slice(2);
const testFiles =
  extraArgs.length > 0
    ? extraArgs
    : fs
        .readdirSync(path.join(rootDir, "server", "tests"))
        .filter((f) => f.endsWith(".test.ts"))
        .sort()
        .map((f) => path.join("tests", f));

const child = spawn("npx", ["tsx", "--test", ...testFiles], {
  stdio: "inherit",
  shell: process.platform === "win32",
  cwd: path.join(rootDir, "server"),
  env: process.env,
});

child.on("exit", (code) => process.exit(code ?? 1));
