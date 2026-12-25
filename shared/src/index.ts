export type Role = "fan" | "admin";

export type MatchStatus = "live" | "innings_break" | "completed";

export type ExtraType = "none" | "wide" | "no_ball" | "bye" | "leg_bye";

export type PredictionBucket = "0-5" | "6-10" | "11+";

export interface PublicUser {
  id: string;
  email: string;
  name: string;
  role: Role;
  createdAt: string;
}

export interface AuthResponse {
  token: string;
  user: PublicUser;
}

export interface MatchSummary {
  id: string;
  title: string;
  teamA: string;
  teamB: string;
  oversPerInnings: number;
  status: MatchStatus;
  loopNumber: number;
  currentInnings: number;
  battingTeam: string;
  bowlingTeam: string;
  targetRuns: number | null;
  lastSeq: number;
}
