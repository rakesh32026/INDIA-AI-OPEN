import type http from "node:http";
import { WebSocketServer, WebSocket } from "ws";
import type { BallDTO, MatchScoreboard, WsServerMessage } from "@krikbuzz/shared";
import { prisma } from "../db";
import { getPubSub } from "./pubsub";

interface ClientState {
  ws: WebSocket;
  matchId: string;
  isAlive: boolean;
  buffering: boolean;
  buffer: WsServerMessage[];
  lastSentSeq: number;
}

const HEARTBEAT_INTERVAL_MS = 25_000;

export class MatchWsHub {
  private wss: WebSocketServer;
  private rooms = new Map<string, Set<ClientState>>();
  private heartbeatTimer: NodeJS.Timeout | null = null;

  constructor(private loadScoreboardForBall?: (matchId: string, ball: BallDTO) => Promise<MatchScoreboard>) {
    this.wss = new WebSocketServer({ noServer: true });
    getPubSub().subscribe((matchId, payload) => {
      this.dispatchToRoom(matchId, payload);
    });
  }

  attach(server: http.Server): void {
    server.on("upgrade", (req, socket, head) => {
      const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
      if (url.pathname !== "/ws") {
        socket.destroy();
        return;
      }
      this.wss.handleUpgrade(req, socket, head, (ws) => {
        void this.handleConnection(ws, url);
      });
    });

    this.heartbeatTimer = setInterval(() => {
      for (const clients of this.rooms.values()) {
        for (const client of clients) {
          if (!client.isAlive) {
            client.ws.terminate();
            clients.delete(client);
            continue;
          }
          client.isAlive = false;
          client.ws.ping();
        }
      }
    }, HEARTBEAT_INTERVAL_MS);
    this.heartbeatTimer.unref?.();
  }

  async broadcast(matchId: string, payload: WsServerMessage): Promise<void> {
    await getPubSub().publish(matchId, payload);
  }

  getClientCount(matchId?: string): number {
    if (matchId) return this.rooms.get(matchId)?.size ?? 0;
    let total = 0;
    for (const set of this.rooms.values()) total += set.size;
    return total;
  }

  private dispatchToRoom(matchId: string, payload: WsServerMessage): void {
    const clients = this.rooms.get(matchId);
    if (!clients || clients.size === 0) return;

    const serialized = JSON.stringify(payload);
    for (const client of clients) {
      if (client.ws.readyState !== WebSocket.OPEN) {
        clients.delete(client);
        continue;
      }
      if (client.buffering) {
        client.buffer.push(payload);
      } else {
        if (payload.type === "ball") {
          if (payload.seq <= client.lastSentSeq) continue;
          client.lastSentSeq = payload.seq;
        }
        client.ws.send(serialized);
      }
    }
  }

  private addToRoom(client: ClientState): void {
    let set = this.rooms.get(client.matchId);
    if (!set) {
      set = new Set();
      this.rooms.set(client.matchId, set);
    }
    set.add(client);
  }

  private removeFromRoom(client: ClientState): void {
    const set = this.rooms.get(client.matchId);
    if (!set) return;
    set.delete(client);
    if (set.size === 0) this.rooms.delete(client.matchId);
  }

  private async handleConnection(ws: WebSocket, url: URL): Promise<void> {
    const matchId = url.searchParams.get("matchId")?.trim() || "demo";
    const sinceParam = url.searchParams.get("since");
    const sinceSeq =
      sinceParam !== null && sinceParam !== "" && /^\d+$/.test(sinceParam)
        ? Number.parseInt(sinceParam, 10)
        : null;

    // Step 1: Subscribe & start buffering live events BEFORE querying DB
    const client: ClientState = {
      ws,
      matchId,
      isAlive: true,
      buffering: true,
      buffer: [],
      lastSentSeq: sinceSeq ?? 0,
    };

    this.addToRoom(client);

    ws.on("pong", () => {
      client.isAlive = true;
    });
    ws.on("close", () => this.removeFromRoom(client));
    ws.on("error", () => this.removeFromRoom(client));

    try {
      const match = await prisma.match.findUnique({ where: { id: matchId } });
      if (!match) {
        ws.close(1008, "Match not found");
        this.removeFromRoom(client);
        return;
      }

      if (ws.readyState === WebSocket.OPEN) {
        const connectedMsg: WsServerMessage = {
          type: "connected",
          matchId,
          lastSeq: match.nextSeq - 1,
        };
        ws.send(JSON.stringify(connectedMsg));
      }

      // Step 2: Query and send missed balls from DB if since=N was supplied
      if (sinceSeq !== null) {
        const missed = await prisma.ball.findMany({
          where: { matchId, seq: { gt: sinceSeq } },
          orderBy: { seq: "asc" },
        });

        for (const row of missed) {
          if (ws.readyState !== WebSocket.OPEN) break;
          if (row.seq <= client.lastSentSeq) continue;

          const dto: BallDTO = {
            id: row.id,
            matchId: row.matchId,
            seq: row.seq,
            loopNumber: row.loopNumber,
            innings: row.innings,
            over: row.over,
            ballInOver: row.ballInOver,
            isLegal: row.isLegal,
            runsOffBat: row.runsOffBat,
            extrasType: row.extrasType,
            extrasRuns: row.extrasRuns,
            totalRuns: row.totalRuns,
            isWicket: row.isWicket,
            dismissalType: row.dismissalType,
            striker: row.striker,
            nonStriker: row.nonStriker,
            bowler: row.bowler,
            commentary: row.commentary,
            commentarySrc: row.commentarySrc,
            createdAt: row.createdAt.toISOString(),
          };

          const scoreboard = this.loadScoreboardForBall
            ? await this.loadScoreboardForBall(matchId, dto)
            : ({} as MatchScoreboard);

          const msg: WsServerMessage = { type: "ball", ...dto, scoreboard };
          ws.send(JSON.stringify(msg));
          client.lastSentSeq = dto.seq;
        }
      } else {
        client.lastSentSeq = Math.max(0, match.nextSeq - 1);
      }

      // Step 3: Flush buffered live messages synchronously, removing duplicates
      while (client.buffer.length > 0 && ws.readyState === WebSocket.OPEN) {
        const batch = client.buffer.splice(0, client.buffer.length);
        for (const buffered of batch) {
          if (buffered.type === "ball") {
            if (buffered.seq <= client.lastSentSeq) continue;
            client.lastSentSeq = buffered.seq;
          }
          ws.send(JSON.stringify(buffered));
        }
      }

      // Step 4: Switch to live mode
      client.buffering = false;
    } catch (err) {
      console.error("WebSocket connection setup error:", err);
      if (ws.readyState === WebSocket.OPEN) {
        ws.close(1011, "Server error");
      }
      this.removeFromRoom(client);
    }
  }

  async close(): Promise<void> {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    for (const clients of this.rooms.values()) {
      for (const c of clients) {
        c.ws.close(1001, "Server shutting down");
      }
      clients.clear();
    }
    await new Promise<void>((resolve) => this.wss.close(() => resolve()));
  }
}

let activeHub: MatchWsHub | null = null;

export function createWsHub(
  loadScoreboardForBall?: (matchId: string, ball: BallDTO) => Promise<MatchScoreboard>,
): MatchWsHub {
  activeHub = new MatchWsHub(loadScoreboardForBall);
  return activeHub;
}

export function getWsHub(): MatchWsHub | null {
  return activeHub;
}
