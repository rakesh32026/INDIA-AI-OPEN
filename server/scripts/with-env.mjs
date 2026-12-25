import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..", "..");

// Support explicit ENV_FILE (e.g. .env.test for tests) so tests never touch production
const envFile = process.env.ENV_FILE;
if (envFile) {
  dotenv.config({ path: path.resolve(rootDir, envFile), override: true });
} else {
  dotenv.config({ path: path.join(rootDir, ".env.local") });
  dotenv.config({ path: path.join(rootDir, ".env") });
}

const [, , cmd, ...args] = process.argv;
if (!cmd) {
  console.error("Usage: node scripts/with-env.mjs <command> [...args]");
  process.exit(1);
}

const child = spawn(cmd, args, {
  stdio: "inherit",
  shell: process.platform === "win32",
  env: process.env,
});

child.on("exit", (code) => process.exit(code ?? 1));
