import { useCallback, useEffect, useState, type KeyboardEvent } from "react";
import { api, ApiError } from "./api/client";
import { useAuth } from "./hooks/useAuth";
import { useMatchSocket } from "./hooks/useMatchSocket";
import { useWicketAlerts } from "./hooks/useWicketAlerts";
import { AuthModal } from "./components/AuthModal";
import { Scoreboard } from "./components/Scoreboard";
import { BallFeed } from "./components/BallFeed";
import { PredictionPanel } from "./components/PredictionPanel";
import { Leaderboard } from "./components/Leaderboard";
import { ChatPanel } from "./components/ChatPanel";
import { AskBox } from "./components/AskBox";
import { InningsSummaryCard } from "./components/InningsSummaryCard";
import type {
  BallDTO,
  ChatMessageDTO,
  InningsSummaryDTO,
  LeaderboardEntry,
  MatchScoreboard,
  MatchSummary,
  PredictionDTO,
} from "./types";

const MATCH_ID = "demo";
const OFFLINE_CACHE_KEY = `krikbuzz_offline_${MATCH_ID}`;
const TABS = ["feed", "predict", "chat", "ask"] as const;
type MobileTab = (typeof TABS)[number];

interface CachedScorecard {
  match: MatchSummary | null;
  scoreboard: MatchScoreboard | null;
  balls: BallDTO[];
  leaderboard: LeaderboardEntry[];
  latestSummary: InningsSummaryDTO | null;
  savedAt: string;
}

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

function readOfflineCache(): CachedScorecard | null {
  try {
    const raw = localStorage.getItem(OFFLINE_CACHE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as CachedScorecard;
  } catch {
    return null;
  }
}

export function App() {
  const { token, user, setSession, logout } = useAuth();
  const [showAuth, setShowAuth] = useState(false);

  const initialCache = readOfflineCache();
  const [match, setMatch] = useState<MatchSummary | null>(initialCache?.match ?? null);
  const [scoreboard, setScoreboard] = useState<MatchScoreboard | null>(initialCache?.scoreboard ?? null);
  const [balls, setBalls] = useState<BallDTO[]>(initialCache?.balls ?? []);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>(initialCache?.leaderboard ?? []);
  const [chatMessages, setChatMessages] = useState<ChatMessageDTO[]>([]);
  const [myPredictions, setMyPredictions] = useState<PredictionDTO[]>([]);
  const [latestSummary, setLatestSummary] = useState<InningsSummaryDTO | null>(initialCache?.latestSummary ?? null);
  const [loading, setLoading] = useState(!initialCache?.scoreboard);
  const [error, setError] = useState<string | null>(null);
  const [simLoading, setSimLoading] = useState(false);
  const [activeTab, setActiveTab] = useState<MobileTab>("feed");
  const [isOffline, setIsOffline] = useState(() => (typeof navigator !== "undefined" ? !navigator.onLine : false));
  const [wicketToast, setWicketToast] = useState<{ seq: number; text: string } | null>(null);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);

  const alerts = useWicketAlerts(MATCH_ID, token);

  // Track online/offline state for PWA offline scorecard banner
  useEffect(() => {
    const onOnline = () => setIsOffline(false);
    const onOffline = () => setIsOffline(true);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  // Capture PWA install prompt
  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", handler);
    return () => window.removeEventListener("beforeinstallprompt", handler);
  }, []);

  // Persist latest scorecard snapshot for instant offline startup
  useEffect(() => {
    if (!scoreboard) return;
    try {
      const snapshot: CachedScorecard = {
        match,
        scoreboard,
        balls: balls.slice(0, 30),
        leaderboard: leaderboard.slice(0, 20),
        latestSummary,
        savedAt: new Date().toISOString(),
      };
      localStorage.setItem(OFFLINE_CACHE_KEY, JSON.stringify(snapshot));
    } catch {
      // ignore storage quota errors
    }
  }, [balls, latestSummary, leaderboard, match, scoreboard]);

  // Initial data hydration
  useEffect(() => {
    let cancelled = false;
    if (!initialCache?.scoreboard) setLoading(true);
    setError(null);

    Promise.all([
      api.getMatches(),
      api.getBalls(MATCH_ID, 0),
      api.getLeaderboard(MATCH_ID),
      api.getChat(MATCH_ID),
      api.getSummaries(MATCH_ID),
    ])
      .then(([mRes, bRes, lRes, cRes, sRes]) => {
        if (cancelled) return;
        const demo = mRes.matches.find((m) => m.id === MATCH_ID) ?? mRes.matches[0] ?? null;
        setMatch(demo);
        setScoreboard(demo?.scoreboard ?? null);
        setBalls([...bRes.balls].reverse().slice(0, 50));
        setLeaderboard(lRes.leaderboard);
        setChatMessages(cRes.messages);
        setLatestSummary(sRes.summaries[0] ?? null);
      })
      .catch((err) => {
        if (!cancelled) {
          if (!navigator.onLine || readOfflineCache()?.scoreboard) {
            setIsOffline(true);
          } else {
            setError(err instanceof ApiError ? err.message : "Failed to load match data.");
          }
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  // Load user's own predictions when authenticated
  useEffect(() => {
    if (!token) {
      setMyPredictions([]);
      return;
    }
    let cancelled = false;
    api
      .getMyPredictions(MATCH_ID, token)
      .then((res) => {
        if (!cancelled) setMyPredictions(res.predictions);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [token]);

  const handleBall = useCallback(
    (ball: BallDTO, nextScoreboard: MatchScoreboard, meta: { inningsEnded?: boolean; matchEnded?: boolean }) => {
      setScoreboard(nextScoreboard);
      setBalls((prev) => {
        if (prev.some((b) => b.seq === ball.seq)) return prev;
        return [ball, ...prev].slice(0, 50);
      });

      if (ball.isWicket) {
        const how = ball.dismissalType ? ball.dismissalType.replace("_", " ") : "out";
        const toastText = `${ball.striker} is ${how} off ${ball.bowler} (${nextScoreboard.runs}/${nextScoreboard.wickets})`;
        setWicketToast({ seq: ball.seq, text: toastText });
        alerts.notifyLocalWicket(`WICKET! ${ball.striker} is ${how}`, toastText, ball.seq);
        window.setTimeout(() => {
          setWicketToast((cur) => (cur?.seq === ball.seq ? null : cur));
        }, 5000);
      }

      if (meta.inningsEnded || meta.matchEnded) {
        api
          .getLeaderboard(MATCH_ID)
          .then((res) => setLeaderboard(res.leaderboard))
          .catch(() => undefined);
      }
      if (token && ((ball.isLegal && ball.ballInOver === 6) || meta.inningsEnded)) {
        api
          .getMyPredictions(MATCH_ID, token)
          .then((res) => setMyPredictions(res.predictions))
          .catch(() => undefined);
      }
    },
    [alerts, token],
  );

  const handleCommentary = useCallback((seq: number, text: string, source: "ai" | "template") => {
    setBalls((prev) => prev.map((b) => (b.seq === seq ? { ...b, commentary: text, commentarySrc: source } : b)));
  }, []);

  const handleChat = useCallback((message: ChatMessageDTO) => {
    setChatMessages((prev) => {
      if (prev.some((m) => m.id === message.id)) return prev;
      return [...prev, message].slice(-80);
    });
  }, []);

  const handleLeaderboard = useCallback(
    (next: LeaderboardEntry[]) => {
      setLeaderboard(next);
      if (token) {
        api
          .getMyPredictions(MATCH_ID, token)
          .then((res) => setMyPredictions(res.predictions))
          .catch(() => undefined);
      }
    },
    [token],
  );

  const handleSummary = useCallback((summary: InningsSummaryDTO) => {
    setLatestSummary(summary);
  }, []);

  const { status: wsStatus } = useMatchSocket(MATCH_ID, match?.lastSeq ?? 0, {
    onBall: handleBall,
    onCommentary: handleCommentary,
    onChat: handleChat,
    onLeaderboard: handleLeaderboard,
    onInningsSummary: handleSummary,
  });

  const handleTabKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const idx = TABS.indexOf(activeTab);
    if (e.key === "ArrowRight") {
      e.preventDefault();
      setActiveTab(TABS[(idx + 1) % TABS.length]!);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      setActiveTab(TABS[(idx - 1 + TABS.length) % TABS.length]!);
    }
  };

  const handleAdminAdvance = async () => {
    if (!token) return;
    setSimLoading(true);
    try {
      await api.simulateBall(MATCH_ID, token);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to advance ball.");
    } finally {
      setSimLoading(false);
    }
  };

  const handleInstall = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    await installPrompt.userChoice;
    setInstallPrompt(null);
  };

  const wsBadge = isOffline
    ? { text: "OFFLINE", cls: "bg-amber-500/20 text-amber-200 border-amber-500/40", dot: "bg-amber-400" }
    : wsStatus === "connected"
      ? { text: "LIVE", cls: "bg-emerald-500/20 text-emerald-300 border-emerald-500/40", dot: "bg-emerald-400 animate-pulse" }
      : wsStatus === "reconnecting" || wsStatus === "connecting"
        ? { text: "SYNCING", cls: "bg-amber-500/20 text-amber-200 border-amber-500/40", dot: "bg-amber-400 animate-pulse" }
        : { text: "OFFLINE", cls: "bg-rose-500/20 text-rose-200 border-rose-500/40", dot: "bg-rose-400" };

  return (
    <div className="min-h-screen bg-[#07101c] text-slate-100">
      <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-[#07101c]/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-4 py-3">
          <div className="flex items-center gap-2.5 sm:gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500 text-sm font-black text-slate-950">
              KB
            </div>
            <div>
              <h1 className="text-base font-extrabold tracking-tight text-white sm:text-lg">Krikbuzz Live</h1>
              <p className="hidden text-[11px] text-slate-400 sm:block">Real-time cricket match centre with AI</p>
            </div>
            <span className={`flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${wsBadge.cls}`}>
              <span className={`h-2 w-2 rounded-full ${wsBadge.dot}`} aria-hidden="true" />
              {wsBadge.text}
            </span>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2">
            {installPrompt && (
              <button
                type="button"
                onClick={() => void handleInstall()}
                className="hidden rounded-xl border border-sky-500/40 bg-sky-500/15 px-3 py-1.5 text-xs font-bold text-sky-200 transition hover:bg-sky-500/25 sm:inline-flex"
              >
                Install
              </button>
            )}
            {alerts.supported && (
              <button
                type="button"
                disabled={alerts.busy}
                onClick={() => void alerts.toggle()}
                aria-pressed={alerts.enabled}
                className={`rounded-xl border px-2.5 py-1.5 text-xs font-bold transition disabled:opacity-50 ${
                  alerts.enabled
                    ? "border-rose-500/50 bg-rose-500/20 text-rose-200"
                    : "border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-500 hover:text-white"
                }`}
              >
                {alerts.enabled ? "Alerts On" : "Alerts"}
              </button>
            )}
            {user?.role === "admin" && (
              <button
                type="button"
                disabled={simLoading}
                onClick={() => void handleAdminAdvance()}
                className="rounded-xl border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-xs font-bold text-amber-200 transition hover:bg-amber-500/25 disabled:opacity-50"
              >
                {simLoading ? "…" : "+1 Ball"}
              </button>
            )}
            {user ? (
              <div className="flex items-center gap-2">
                <span className="hidden text-xs font-medium text-slate-300 sm:inline">
                  {user.name}
                  {user.role === "admin" ? " (admin)" : ""}
                </span>
                <button
                  type="button"
                  onClick={logout}
                  className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-200 transition hover:bg-slate-800"
                >
                  Log out
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setShowAuth(true)}
                className="rounded-xl bg-emerald-500 px-3.5 py-1.5 text-xs font-bold text-slate-950 transition hover:bg-emerald-400"
              >
                Sign in
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-4 px-4 py-4 pb-12 sm:py-6">
        {isOffline && (
          <div role="status" className="rounded-xl border border-amber-500/40 bg-amber-950/50 px-4 py-2.5 text-xs font-medium text-amber-200">
            Offline mode — showing your cached scorecard. Live updates will resume automatically when you reconnect.
          </div>
        )}

        {alerts.notice && (
          <div role="status" className="flex items-center justify-between rounded-xl border border-sky-500/30 bg-sky-950/40 px-4 py-2 text-xs text-sky-200">
            <span>{alerts.notice}</span>
            <button type="button" onClick={alerts.clearNotice} className="ml-3 text-sky-300 hover:text-white" aria-label="Dismiss notification message">
              ✕
            </button>
          </div>
        )}

        {wicketToast && (
          <div
            role="alert"
            className="flex items-center justify-between rounded-2xl border border-rose-500/60 bg-gradient-to-r from-rose-950 via-rose-900/80 to-rose-950 px-4 py-3 shadow-lg"
          >
            <div className="flex items-center gap-3">
              <span className="rounded-lg bg-rose-500 px-2.5 py-1 text-xs font-black tracking-wider text-white">
                WICKET!
              </span>
              <span className="text-sm font-semibold text-rose-100">{wicketToast.text}</span>
            </div>
            <button type="button" onClick={() => setWicketToast(null)} className="text-rose-300 hover:text-white" aria-label="Dismiss wicket alert">
              ✕
            </button>
          </div>
        )}

        {error && (
          <div role="alert" className="rounded-xl border border-rose-500/40 bg-rose-950/50 px-4 py-3 text-sm text-rose-200">
            {error}
          </div>
        )}

        <Scoreboard
          title={match?.title ?? "India vs Australia — Live Demo"}
          scoreboard={scoreboard}
          latestBall={balls[0] ?? null}
          loading={loading}
        />

        <InningsSummaryCard summary={latestSummary} />

        {/* Mobile keyboard-navigable tabs */}
        <div
          className="grid grid-cols-4 gap-1 rounded-2xl border border-slate-800 bg-[#0d1929] p-1 lg:hidden"
          role="tablist"
          aria-label="Match centre sections"
          onKeyDown={handleTabKeyDown}
        >
          {(
            [
              ["feed", "Feed"],
              ["predict", "Predict"],
              ["chat", "Chat"],
              ["ask", "Ask AI"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={activeTab === id}
              tabIndex={activeTab === id ? 0 : -1}
              onClick={() => setActiveTab(id)}
              className={`rounded-xl py-2 text-xs font-bold transition ${
                activeTab === id ? "bg-emerald-500 text-slate-950" : "text-slate-300 hover:text-white"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Responsive layout: single tab on mobile, 3-column bento on desktop */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className={`space-y-4 lg:col-span-5 lg:block ${activeTab === "feed" ? "block" : "hidden"}`}>
            <BallFeed balls={balls} loading={loading} />
          </div>

          <div className={`space-y-4 lg:col-span-4 lg:block ${activeTab === "predict" ? "block" : "hidden"}`}>
            <PredictionPanel
              matchId={MATCH_ID}
              target={scoreboard?.nextPredictionTarget ?? null}
              token={token}
              predictions={myPredictions}
              onPredicted={(p) => setMyPredictions((prev) => [p, ...prev])}
              onRequireAuth={() => setShowAuth(true)}
            />
            <Leaderboard entries={leaderboard} loading={loading} currentUserId={user?.id} />
          </div>

          <div className="space-y-4 lg:col-span-3">
            <div className={`lg:block ${activeTab === "ask" ? "block" : "hidden"}`}>
              <AskBox matchId={MATCH_ID} token={token} />
            </div>
            <div className={`lg:block ${activeTab === "chat" ? "block" : "hidden"}`}>
              <ChatPanel
                matchId={MATCH_ID}
                messages={chatMessages}
                token={token}
                loading={loading}
                onRequireAuth={() => setShowAuth(true)}
              />
            </div>
          </div>
        </div>
      </main>

      {showAuth && <AuthModal onClose={() => setShowAuth(false)} onSuccess={setSession} />}
    </div>
  );
}
