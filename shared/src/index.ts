export type Role = "fan" | "admin";

export type MatchStatus = "live" | "innings_break" | "completed";

export type ExtraType = "none" | "wide" | "no_ball" | "bye" | "leg_bye";

export type PredictionBucket = "0-5" | "6-10" | "11+";

export type PrismaBucketEnum = "B_0_5" | "B_6_10" | "B_11_P";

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

export interface BallDTO {
  id: string;
  matchId: string;
  seq: number;
  loopNumber: number;
  innings: number;
  over: number;
  ballInOver: number;
  isLegal: boolean;
  runsOffBat: number;
  extrasType: ExtraType;
  extrasRuns: number;
  totalRuns: number;
  isWicket: boolean;
  dismissalType: string | null;
  striker: string;
  nonStriker: string;
  bowler: string;
  commentary: string | null;
  commentarySrc: string | null;
  createdAt: string;
}

export interface BatterStats {
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  strikeRate: number;
  isOut: boolean;
  dismissalType: string | null;
}

export interface BowlerStats {
  name: string;
  legalBalls: number;
  overs: string;
  runsConceded: number;
  wickets: number;
  economy: number;
}

export interface OverSummary {
  over: number;
  runs: number;
  legalBalls: number;
  wickets: number;
  complete: boolean;
}

export interface ExtrasBreakdown {
  wides: number;
  noBalls: number;
  byes: number;
  legByes: number;
  total: number;
}

export interface InningsScore {
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
  extras: ExtrasBreakdown;
  batters: BatterStats[];
  bowlers: BowlerStats[];
  overSummaries: OverSummary[];
}

export interface PredictionTarget {
  loopNumber: number;
  innings: number;
  over: number;
}

export interface MatchScoreboard {
  loopNumber: number;
  currentInnings: number;
  oversPerInnings: number;
  battingTeam: string;
  bowlingTeam: string;
  targetRuns: number | null;
  runsNeeded: number | null;
  ballsRemaining: number;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
  innings1: InningsScore;
  innings2: InningsScore;
  currentOver: number;
  nextPredictionTarget: PredictionTarget;
  lastSeq: number;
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
  currentOver: number;
  nextInnings: number;
  nextOver: number;
  nextLoopNumber: number;
  scoreboard?: MatchScoreboard;
}

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  userName: string;
  totalPoints: number;
  predictionsCount: number;
  exactHits: number;
  adjacentHits: number;
}

export interface ChatMessageDTO {
  id: string;
  matchId: string;
  userId: string;
  userName: string;
  text: string;
  createdAt: string;
}

export interface InningsSummaryDTO {
  id: string;
  matchId: string;
  loopNumber: number;
  innings: number;
  summary: string;
  highlights: string[];
  source: "ai" | "template";
  createdAt: string;
}

export type WsServerMessage =
  | { type: "connected"; matchId: string; lastSeq: number }
  | ({ type: "ball"; scoreboard: MatchScoreboard; inningsEnded?: boolean; matchEnded?: boolean } & BallDTO)
  | { type: "commentary"; matchId: string; seq: number; text: string; source: "ai" | "template" }
  | { type: "chat"; matchId: string; message: ChatMessageDTO }
  | { type: "leaderboard"; matchId: string; leaderboard: LeaderboardEntry[] }
  | { type: "innings_summary"; matchId: string; summary: InningsSummaryDTO };

export * from "./scoring";
export * from "./predictions";
