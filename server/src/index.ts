import http from "node:http";
import { config } from "./config";
import { prisma } from "./db";
import { createApp } from "./app";

async function main() {
  const app = createApp();
  const server = http.createServer(app);

  server.listen(config.PORT, () => {
    console.log(`Krikbuzz Live server listening on http://localhost:${config.PORT}`);
  });

  const shutdown = async (signal: string) => {
    console.log(`Received ${signal}, shutting down...`);
    server.close(async () => {
      await prisma.$disconnect();
      process.exit(0);
    });
  };

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

main().catch(async (err) => {
  console.error("Failed to start server:", err);
  await prisma.$disconnect();
  process.exit(1);
});
