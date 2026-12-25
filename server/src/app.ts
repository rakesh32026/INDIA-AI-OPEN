import express from "express";
import cors from "cors";
import { healthRouter } from "./routes/health";
import { authRouter } from "./routes/auth";
import { matchesRouter } from "./routes/matches";
import { simulateRouter } from "./routes/simulate";
import { predictionsRouter } from "./routes/predictions";
import { chatRouter } from "./routes/chat";
import { askRouter } from "./routes/ask";
import { errorHandler } from "./middleware/errorHandler";

export function createApp() {
  const app = express();
  app.use(cors());
  app.use(express.json());

  app.use("/api/health", healthRouter);
  app.use("/api/auth", authRouter);
  app.use("/api/matches", matchesRouter);
  app.use("/api/matches", simulateRouter);
  app.use("/api/matches", predictionsRouter);
  app.use("/api/matches", chatRouter);
  app.use("/api/matches", askRouter);

  app.use("/api/*", (_req, res) => {
    res.status(404).json({ error: "API route not found" });
  });

  app.use(errorHandler);
  return app;
}
