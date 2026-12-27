export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

async function request(path, options = {}, token) {
  const headers = {
    "Content-Type": "application/json",
    ...(options.headers || {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch(path, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(res.status, typeof data.error === "string" ? data.error : `Request failed (${res.status})`);
  }
  return data;
}

export const api = {
  signup: (body) =>
    request("/api/auth/signup", { method: "POST", body: JSON.stringify(body) }),
  login: (body) =>
    request("/api/auth/login", { method: "POST", body: JSON.stringify(body) }),
  me: (token) => request("/api/auth/me", {}, token),
  getMatches: () => request("/api/matches"),
  getBalls: (matchId, since = 0) =>
    request(`/api/matches/${encodeURIComponent(matchId)}/balls?since=${since}`),
  getLeaderboard: (matchId) =>
    request(`/api/matches/${encodeURIComponent(matchId)}/leaderboard`),
  getChat: (matchId) =>
    request(`/api/matches/${encodeURIComponent(matchId)}/chat`),
  sendChat: (matchId, text, token) =>
    request(`/api/matches/${encodeURIComponent(matchId)}/chat`, { method: "POST", body: JSON.stringify({ text }) }, token),
  getMyPredictions: (matchId, token) =>
    request(`/api/matches/${encodeURIComponent(matchId)}/predictions/me`, {}, token),
  submitPrediction: (matchId, body, token) =>
    request(`/api/matches/${encodeURIComponent(matchId)}/predictions`, { method: "POST", body: JSON.stringify(body) }, token),
  askMatch: (matchId, question, token) =>
    request(`/api/matches/${encodeURIComponent(matchId)}/ask`, { method: "POST", body: JSON.stringify({ question }) }, token),
  getSummaries: (matchId) =>
    request(`/api/matches/${encodeURIComponent(matchId)}/summaries`),
  simulateBall: (matchId, token) =>
    request(`/api/matches/${encodeURIComponent(matchId)}/simulate`, { method: "POST" }, token),
  getVapidPublicKey: () => request("/api/push/vapid-public-key"),
  subscribePush: (matchId, subscription, token) =>
    request("/api/push/subscribe", { method: "POST", body: JSON.stringify({ matchId, subscription }) }, token),
  unsubscribePush: (endpoint) =>
    request("/api/push/unsubscribe", { method: "POST", body: JSON.stringify({ endpoint }) }),
};
