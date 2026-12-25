import type { Request, Response, NextFunction } from "express";
import { getRedisClient } from "../ws/pubsub";

const WINDOW_MS = 10_000;
const MAX_MESSAGES = 5;

const inMemoryBuckets = new Map<string, number[]>();

export async function checkChatRateLimit(userId: string): Promise<{ allowed: boolean; retryAfterSec?: number }> {
  const now = Date.now();
  const windowStart = now - WINDOW_MS;

  const redis = getRedisClient();
  if (redis) {
    try {
      const key = `krikbuzz:rl:chat:${userId}`;
      const member = `${now}-${Math.random().toString(36).slice(2, 8)}`;
      await redis.zremrangebyscore(key, 0, windowStart);
      const count = await redis.zcard(key);
      if (count >= MAX_MESSAGES) {
        return { allowed: false, retryAfterSec: Math.ceil(WINDOW_MS / 1000) };
      }
      await redis.zadd(key, now, member);
      await redis.pexpire(key, WINDOW_MS + 1000);
      return { allowed: true };
    } catch {
      // Fall through to in-memory limiter if Redis errors
    }
  }

  const timestamps = (inMemoryBuckets.get(userId) ?? []).filter((ts) => ts > windowStart);
  if (timestamps.length >= MAX_MESSAGES) {
    const oldest = timestamps[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + WINDOW_MS - now) / 1000));
    inMemoryBuckets.set(userId, timestamps);
    return { allowed: false, retryAfterSec };
  }
  timestamps.push(now);
  inMemoryBuckets.set(userId, timestamps);
  return { allowed: true };
}

export function resetChatRateLimitForTests(): void {
  inMemoryBuckets.clear();
}

export async function chatRateLimitMiddleware(req: Request, res: Response, next: NextFunction): Promise<void> {
  const userId = req.user?.sub;
  if (!userId) {
    res.status(401).json({ error: "Authentication required" });
    return;
  }
  const result = await checkChatRateLimit(userId);
  if (!result.allowed) {
    if (result.retryAfterSec) res.setHeader("Retry-After", String(result.retryAfterSec));
    res.status(429).json({ error: "Rate limit exceeded: max 5 chat messages per 10 seconds" });
    return;
  }
  next();
}
