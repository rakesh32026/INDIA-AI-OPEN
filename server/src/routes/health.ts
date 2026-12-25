import { Router } from "express";
import { prisma } from "../db";

export const healthRouter = Router();

// Contract endpoint: GET /api/health -> {"status":"ok"}
healthRouter.get("/", (_req, res) => {
  res.json({ status: "ok" });
});

// Database readiness check — intentionally exposes no database or branch names
healthRouter.get("/db", async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ status: "ok" });
  } catch {
    res.status(503).json({ status: "error" });
  }
});
