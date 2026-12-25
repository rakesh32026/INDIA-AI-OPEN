import { useEffect, useRef, useState } from "react";
import type { BallDTO, ChatMessageDTO, InningsSummaryDTO, LeaderboardEntry, MatchScoreboard, WsServerMessage } from "../types";

export type WsStatus = "connecting" | "connected" | "reconnecting" | "closed";

interface Handlers {
  onBall: (ball: BallDTO, scoreboard: MatchScoreboard, meta: { inningsEnded?: boolean; matchEnded?: boolean }) => void;
  onCommentary: (seq: number, text: string, source: "ai" | "template") => void;
  onChat: (message: ChatMessageDTO) => void;
  onLeaderboard: (leaderboard: LeaderboardEntry[]) => void;
  onInningsSummary: (summary: InningsSummaryDTO) => void;
}

export function useMatchSocket(matchId: string, initialLastSeq: number, handlers: Handlers) {
  const [status, setStatus] = useState<WsStatus>("connecting");
  const lastSeqRef = useRef<number>(initialLastSeq);
  const handlersRef = useRef<Handlers>(handlers);
  handlersRef.current = handlers;

  useEffect(() => {
    if (initialLastSeq > lastSeqRef.current) {
      lastSeqRef.current = initialLastSeq;
    }
  }, [initialLastSeq]);

  useEffect(() => {
    let disposed = false;
    let attempt = 0;
    let ws: WebSocket | null = null;
    let retryTimer: number | null = null;

    const connect = () => {
      if (disposed) return;
      setStatus(attempt === 0 ? "connecting" : "reconnecting");

      const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
      const since = Math.max(0, lastSeqRef.current);
      const url = `${proto}//${window.location.host}/ws?matchId=${encodeURIComponent(matchId)}&since=${since}`;
      ws = new WebSocket(url);

      ws.onopen = () => {
        attempt = 0;
        setStatus("connected");
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(String(event.data)) as WsServerMessage;
          if (msg.type === "connected") {
            if (msg.lastSeq > lastSeqRef.current && since === 0) {
              lastSeqRef.current = Math.max(lastSeqRef.current, msg.lastSeq);
            }
          } else if (msg.type === "ball") {
            if (msg.seq <= lastSeqRef.current) return; // Dedupe on client
            lastSeqRef.current = msg.seq;
            const { type: _t, scoreboard, inningsEnded, matchEnded, ...ball } = msg;
            handlersRef.current.onBall(ball, scoreboard, { inningsEnded, matchEnded });
          } else if (msg.type === "commentary") {
            handlersRef.current.onCommentary(msg.seq, msg.text, msg.source);
          } else if (msg.type === "chat") {
            handlersRef.current.onChat(msg.message);
          } else if (msg.type === "leaderboard") {
            handlersRef.current.onLeaderboard(msg.leaderboard);
          } else if (msg.type === "innings_summary") {
            handlersRef.current.onInningsSummary(msg.summary);
          }
        } catch {
          // ignore malformed frames
        }
      };

      ws.onclose = () => {
        if (disposed) {
          setStatus("closed");
          return;
        }
        attempt += 1;
        setStatus("reconnecting");
        const baseDelay = Math.min(10000, 500 * Math.pow(2, Math.min(attempt, 5)));
        const jitter = Math.floor(Math.random() * 400);
        retryTimer = window.setTimeout(connect, baseDelay + jitter);
      };

      ws.onerror = () => {
        ws?.close();
      };
    };

    connect();

    return () => {
      disposed = true;
      if (retryTimer !== null) window.clearTimeout(retryTimer);
      ws?.close();
    };
  }, [matchId]);

  return { status, lastSeqRef };
}
