import crypto from "node:crypto";
import { config } from "../config";
import { getPubSub } from "../ws/pubsub";
import { advanceOneBall } from "./matchService";

const INSTANCE_ID = crypto.randomUUID();

export class MatchSimulator {
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private inTick = false;

  constructor(
    private matchId = "demo",
    private intervalMs = config.SIM_INTERVAL_MS,
  ) {}

  start(): void {
    if (!config.SIM_ENABLED) {
      console.log(`Simulator disabled (SIM_ENABLED=false) for match "${this.matchId}"`);
      return;
    }
    if (this.running) return;
    this.running = true;

    console.log(`Simulator started for "${this.matchId}" (every ${this.intervalMs}ms)`);
    this.timer = setInterval(() => {
      void this.tick();
    }, this.intervalMs);
    this.timer.unref?.();
  }

  private async tick(): Promise<void> {
    if (this.inTick || !this.running) return;
    this.inTick = true;
    try {
      // Only one instance runs the simulator when Redis is enabled
      const isLeader = await getPubSub().acquireLeaderLock(
        `sim:${this.matchId}`,
        INSTANCE_ID,
        Math.max(5000, this.intervalMs * 2),
      );
      if (!isLeader) return;
      await advanceOneBall(this.matchId);
    } catch (err) {
      console.error(`Simulator tick error for "${this.matchId}":`, err);
    } finally {
      this.inTick = false;
    }
  }

  stop(): void {
    this.running = false;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}
