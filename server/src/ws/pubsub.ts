import { EventEmitter } from "node:events";
import Redis from "ioredis";
import type { WsServerMessage } from "@krikbuzz/shared";
import { config } from "../config";

type MessageHandler = (matchId: string, payload: WsServerMessage) => void;

const CHANNEL_PREFIX = "krikbuzz:match:";

export interface PubSubAdapter {
  publish(matchId: string, payload: WsServerMessage): Promise<void>;
  subscribe(handler: MessageHandler): void;
  close(): Promise<void>;
  readonly redisEnabled: boolean;
  acquireLeaderLock(key: string, ownerId: string, ttlMs: number): Promise<boolean>;
}

class LocalPubSub implements PubSubAdapter {
  private emitter = new EventEmitter();
  readonly redisEnabled = false;

  async publish(matchId: string, payload: WsServerMessage): Promise<void> {
    this.emitter.emit("message", matchId, payload);
  }

  subscribe(handler: MessageHandler): void {
    this.emitter.on("message", handler);
  }

  async close(): Promise<void> {
    this.emitter.removeAllListeners();
  }

  async acquireLeaderLock(_key: string, _ownerId: string, _ttlMs: number): Promise<boolean> {
    return true;
  }
}

class RedisPubSub implements PubSubAdapter {
  private pub: Redis;
  private sub: Redis;
  private handlers: MessageHandler[] = [];
  readonly redisEnabled = true;

  constructor(redisUrl: string) {
    this.pub = new Redis(redisUrl, { maxRetriesPerRequest: 2, lazyConnect: true });
    this.sub = new Redis(redisUrl, { maxRetriesPerRequest: 2, lazyConnect: true });

    this.sub.on("pmessage", (_pattern, channel, message) => {
      const matchId = channel.startsWith(CHANNEL_PREFIX) ? channel.slice(CHANNEL_PREFIX.length) : channel;
      try {
        const parsed = JSON.parse(message) as WsServerMessage;
        for (const h of this.handlers) h(matchId, parsed);
      } catch (err) {
        console.error("Failed to parse Redis pub/sub message:", err);
      }
    });

    this.pub.on("error", (err) => console.error("Redis pub error:", err.message));
    this.sub.on("error", (err) => console.error("Redis sub error:", err.message));
  }

  async connect(): Promise<void> {
    await this.pub.connect();
    await this.sub.connect();
    await this.sub.psubscribe(`${CHANNEL_PREFIX}*`);
    console.log("Redis pub/sub connected");
  }

  async publish(matchId: string, payload: WsServerMessage): Promise<void> {
    await this.pub.publish(`${CHANNEL_PREFIX}${matchId}`, JSON.stringify(payload));
  }

  subscribe(handler: MessageHandler): void {
    this.handlers.push(handler);
  }

  async acquireLeaderLock(key: string, ownerId: string, ttlMs: number): Promise<boolean> {
    const lockKey = `krikbuzz:lock:${key}`;
    // Renew if already owned by us, otherwise try to acquire atomically with NX PX
    const current = await this.pub.get(lockKey);
    if (current === ownerId) {
      await this.pub.pexpire(lockKey, ttlMs);
      return true;
    }
    const ok = await this.pub.set(lockKey, ownerId, "PX", ttlMs, "NX");
    return ok === "OK";
  }

  getClient(): Redis {
    return this.pub;
  }

  async close(): Promise<void> {
    await Promise.allSettled([this.pub.quit(), this.sub.quit()]);
  }
}

let adapter: PubSubAdapter | null = null;
let redisClient: Redis | null = null;

export async function initPubSub(): Promise<PubSubAdapter> {
  if (adapter) return adapter;
  if (config.REDIS_URL) {
    try {
      const rps = new RedisPubSub(config.REDIS_URL);
      await rps.connect();
      redisClient = rps.getClient();
      adapter = rps;
      return adapter;
    } catch (err) {
      console.warn("Redis unavailable, falling back to local pub/sub:", (err as Error).message);
    }
  }
  adapter = new LocalPubSub();
  return adapter;
}

export function getPubSub(): PubSubAdapter {
  if (!adapter) {
    adapter = new LocalPubSub();
  }
  return adapter;
}

export function getRedisClient(): Redis | null {
  return redisClient;
}
