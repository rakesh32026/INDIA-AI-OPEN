import http from "node:http";
import { config } from "./config";
import { prisma } from "./db";
import { createApp } from "./app";
import { initPubSub } from "./ws/pubsub";
import { createWsHub } from "./ws/hub";
import { loadScoreboardForBall, registerAdvanceHooks } from "./services/matchService";
import { scoreCompletedOver } from "./services/predictionService";
import { MatchSimulator } from "./services/simulator";

async function main() {
  const pubsub = await initPubSub();
  const app = createApp();
  const server = http.createServer(app);

  const hub = createWsHub(loadScoreboardForBall);
  hub.attach(server);

  registerAdvanceHooks({
    onOverCompleted: async (params) => {
      await scoreCompletedOver(params);
    },
  });

  const simulator = new MatchSimulator("demo", config.SIM_INTERVAL_MS);
  simulator.start();

  server.listen(config.PORT, () => {
    console.log(
      `Krikbuzz Live server listening on http://localhost:${config.PORT} (redis=${pubsub.redisEnabled}, sim=${config.SIM_ENABLED})`,
    );
  });

  const shutdown = async (signal: string) => {
    console.log(`Received ${signal}, shutting down...`);
    simulator.stop();
    await hub.close();
    await pubsub.close();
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
