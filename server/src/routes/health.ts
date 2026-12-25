import { Router } from "express";
import { prisma } from "../db";
import { config } from "../config";

export const healthRouter = Router();

// Contract endpoint: GET /api/health -> {"status":"ok"}
healthRouter.get("/", (_req, res) => {
  res.json({ status: "ok" });
});

// Explicit database readiness check against Neon Lakebase Postgres
healthRouter.get("/db", async (_req, res, next) => {
  try {
    const rows = await prisma.$queryRaw<Array<{ ok: number; current_database: string }>>`
      SELECT 1 AS ok, current_database() AS current_database
    `;
    res.json({
      status: "ok",
      database: rows[0]?.current_database ?? "unknown",
      branch: config.NEON_BRANCH ?? null,
    });
  } catch (err) {
    next(err);
  }
});
