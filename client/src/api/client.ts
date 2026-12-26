import type {
  BallDTO,
  ChatMessageDTO,
  InningsSummaryDTO,
  LeaderboardEntry,
  MatchSummary,
  PredictionBucket,
  PredictionDTO,
  PublicUser,
} from "../types";

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

async function request<T>(path: string, options: RequestInit = {}, token?: string | null): Promise<T> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(options.headers as Record<string, string> | undefined),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch(path, { ...options, headers });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new ApiError(res.status, typeof data.error === "string" ? data.error : `Request failed (${res.status})`);
  }
  return data as T;
}

export const api = {
  signup: (body: { email: string; password: string; name: string }) =>
    request<{ token: string; user: PublicUser }>("/api/auth/signup", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  login: (body: { email: string; password: string }) =>
    request<{ token: string; user: PublicUser }>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  me: (token: string) => request<{ user: PublicUser }>("/api/auth/me", {}, token),
  getMatches: () => request<{ matches: MatchSummary[] }>("/api/matches"),
  getBalls: (matchId: string, since = 0) =>
    request<{ balls: BallDTO[] }>(`/api/matches/${encodeURIComponent(matchId)}/balls?since=${since}`),
  getLeaderboard: (matchId: string) =>
    request<{ leaderboard: LeaderboardEntry[] }>(`/api/matches/${encodeURIComponent(matchId)}/leaderboard`),
  getChat: (matchId: string) =>
    request<{ messages: ChatMessageDTO[] }>(`/api/matches/${encodeURIComponent(matchId)}/chat`),
  sendChat: (matchId: string, text: string, token: string) =>
    request<{ message: ChatMessageDTO }>(
      `/api/matches/${encodeURIComponent(matchId)}/chat`,
      { method: "POST", body: JSON.stringify({ text }) },
      token,
    ),
  getMyPredictions: (matchId: string, token: string) =>
    request<{ predictions: PredictionDTO[] }>(`/api/matches/${encodeURIComponent(matchId)}/predictions/me`, {}, token),
  submitPrediction: (
    matchId: string,
    body: { innings: number; over: number; bucket: PredictionBucket },
    token: string,
  ) =>
    request<{ prediction: PredictionDTO }>(
      `/api/matches/${encodeURIComponent(matchId)}/predictions`,
      { method: "POST", body: JSON.stringify(body) },
      token,
    ),
  askMatch: (matchId: string, question: string, token?: string | null) =>
    request<{ answer: string }>(
      `/api/matches/${encodeURIComponent(matchId)}/ask`,
      { method: "POST", body: JSON.stringify({ question }) },
      token,
    ),
  getSummaries: (matchId: string) =>
    request<{ summaries: InningsSummaryDTO[] }>(`/api/matches/${encodeURIComponent(matchId)}/summaries`),
  simulateBall: (matchId: string, token: string) =>
    request<{ ball: BallDTO }>(`/api/matches/${encodeURIComponent(matchId)}/simulate`, { method: "POST" }, token),
  getVapidPublicKey: () => request<{ publicKey: string }>("/api/push/vapid-public-key"),
  subscribePush: (matchId: string, subscription: PushSubscriptionJSON, token?: string | null) =>
    request<{ ok: boolean }>(
      "/api/push/subscribe",
      { method: "POST", body: JSON.stringify({ matchId, subscription }) },
      token,
    ),
  unsubscribePush: (endpoint: string) =>
    request<{ ok: boolean }>("/api/push/unsubscribe", {
      method: "POST",
      body: JSON.stringify({ endpoint }),
    }),
};
