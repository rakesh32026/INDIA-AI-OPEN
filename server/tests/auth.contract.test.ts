import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import express from "express";
import bcrypt from "bcryptjs";
import type { PrismaClient } from "@prisma/client";

// Ensure a deterministic test JWT secret when .env does not yet define one
process.env.JWT_SECRET ||= "test-jwt-secret-at-least-16-chars-long";
process.env.NODE_ENV = "test";

let server: http.Server;
let baseUrl: string;
let adminServer: http.Server;
let adminUrl: string;
let prisma: PrismaClient;
let signToken: (payload: { sub: string; email: string; name: string; role: "fan" | "admin" }) => string;

const createdEmails: string[] = [];
const runId = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;

function uniqueEmail(prefix: string): string {
  const email = `${prefix}-${runId}@krikbuzz.test`;
  createdEmails.push(email);
  return email;
}

describe("Phase 1: DB + Auth contract tests", () => {
  before(async () => {
    const appMod = await import("../src/app");
    const dbMod = await import("../src/db");
    const authMod = await import("../src/middleware/auth");
    prisma = dbMod.prisma;
    signToken = authMod.signToken;

    server = appMod.createApp().listen(0);
    await new Promise<void>((resolve) => server.once("listening", resolve));
    const addr = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;

    // Test harness route to verify requireAdmin middleware directly
    const adminApp = express();
    adminApp.get("/admin-only", authMod.requireAdmin, (_req, res) => {
      res.json({ ok: true });
    });
    adminServer = adminApp.listen(0);
    await new Promise<void>((resolve) => adminServer.once("listening", resolve));
    const adminAddr = adminServer.address() as AddressInfo;
    adminUrl = `http://127.0.0.1:${adminAddr.port}`;
  });

  after(async () => {
    if (createdEmails.length > 0) {
      await prisma.user.deleteMany({ where: { email: { in: createdEmails } } });
    }
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await new Promise<void>((resolve) => adminServer.close(() => resolve()));
    await prisma.$disconnect();
  });

  it("GET /api/health returns exact { status: 'ok' }", async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.deepEqual(body, { status: "ok" });
  });

  it("GET /api/health/db verifies live Postgres connectivity without leaking DB or branch names", async () => {
    const res = await fetch(`${baseUrl}/api/health/db`);
    assert.equal(res.status, 200);
    const body = (await res.json()) as Record<string, unknown>;
    assert.deepEqual(body, { status: "ok" });
    assert.equal("database" in body, false);
    assert.equal("branch" in body, false);
  });

  it("GET /api/matches returns the seeded 'demo' match", async () => {
    const res = await fetch(`${baseUrl}/api/matches`);
    assert.equal(res.status, 200);
    const body = (await res.json()) as { matches: Array<{ id: string }> };
    assert.ok(Array.isArray(body.matches));
    assert.ok(body.matches.some((m) => m.id === "demo"), "Expected seeded 'demo' match");
  });

  it("POST /api/auth/signup creates a fan user, hashes password with bcrypt, and ignores role='admin'", async () => {
    const email = uniqueEmail("fan");
    const password = "strongPassword123";
    const res = await fetch(`${baseUrl}/api/auth/signup`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password, name: "Test Fan", role: "admin" }),
    });
    assert.equal(res.status, 201);
    const body = (await res.json()) as {
      token: string;
      user: { id: string; email: string; name: string; role: string; passwordHash?: string };
    };
    assert.ok(body.token);
    assert.equal(body.user.email, email);
    assert.equal(body.user.name, "Test Fan");
    assert.equal(body.user.role, "fan");
    assert.equal(body.user.passwordHash, undefined);

    const dbUser = await prisma.user.findUnique({ where: { email } });
    assert.ok(dbUser);
    assert.equal(dbUser.role, "fan");
    assert.notEqual(dbUser.passwordHash, password);
    assert.ok(await bcrypt.compare(password, dbUser.passwordHash));
  });

  it("POST /api/auth/signup returns 409 on duplicate email", async () => {
    const email = uniqueEmail("dup");
    const payload = JSON.stringify({ email, password: "password123", name: "Dup User" });
    const first = await fetch(`${baseUrl}/api/auth/signup`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: payload,
    });
    assert.equal(first.status, 201);

    const second = await fetch(`${baseUrl}/api/auth/signup`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: payload,
    });
    assert.equal(second.status, 409);
  });

  it("POST /api/auth/login returns token for valid credentials and 401 for wrong password", async () => {
    const email = uniqueEmail("login");
    const password = "correctPassword9";
    await fetch(`${baseUrl}/api/auth/signup`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password, name: "Login Fan" }),
    });

    const bad = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password: "wrongPassword" }),
    });
    assert.equal(bad.status, 401);

    const ok = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    assert.equal(ok.status, 200);
    const body = (await ok.json()) as { token: string; user: { email: string; role: string } };
    assert.ok(body.token);
    assert.equal(body.user.email, email);
    assert.equal(body.user.role, "fan");
  });

  it("GET /api/auth/me enforces Bearer auth and returns user profile", async () => {
    const missing = await fetch(`${baseUrl}/api/auth/me`);
    assert.equal(missing.status, 401);

    const invalid = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: "Bearer not-a-real-token" },
    });
    assert.equal(invalid.status, 401);

    const email = uniqueEmail("me");
    const signup = await fetch(`${baseUrl}/api/auth/signup`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password: "password123", name: "Me Fan" }),
    });
    const { token } = (await signup.json()) as { token: string };

    const me = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(me.status, 200);
    const body = (await me.json()) as { user: { email: string; role: string } };
    assert.equal(body.user.email, email);
    assert.equal(body.user.role, "fan");
  });

  it("requireAdmin returns 401 without token, 403 for fan, and 200 for admin", async () => {
    const noAuth = await fetch(`${adminUrl}/admin-only`);
    assert.equal(noAuth.status, 401);

    const fanToken = signToken({ sub: "f1", email: "f@test", name: "Fan", role: "fan" });
    const fanRes = await fetch(`${adminUrl}/admin-only`, {
      headers: { Authorization: `Bearer ${fanToken}` },
    });
    assert.equal(fanRes.status, 403);

    const adminToken = signToken({ sub: "a1", email: "a@test", name: "Admin", role: "admin" });
    const adminRes = await fetch(`${adminUrl}/admin-only`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(adminRes.status, 200);
  });
});
