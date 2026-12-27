import { useCallback, useEffect, useState } from "react";
import { api, ApiError } from "./api/client";
import { useAuth } from "./hooks/useAuth";
import { useMatchSocket } from "./hooks/useMatchSocket";
import { useWicketAlerts } from "./hooks/useWicketAlerts";
import { AuthModal } from "./components/AuthModal.jsx";
import { Scoreboard } from "./components/Scoreboard.jsx";
import { BallFeed } from "./components/BallFeed.jsx";
import { PredictionPanel } from "./components/PredictionPanel.jsx";
import { Leaderboard } from "./components/Leaderboard.jsx";
import { ChatPanel } from "./components/ChatPanel.jsx";
import { AskBox } from "./components/AskBox.jsx";
import { InningsSummaryCard } from "./components/InningsSummaryCard.jsx";
import {
  ActivityIcon,
  BellIcon,
  DownloadIcon,
  MessageIcon,
  SparklesIcon,
  WifiOffIcon,
  XIcon,
  ZapIcon,
} from "./components/Icons.jsx";

const MATCH_ID = "demo";
const OFFLINE_CACHE_KEY = `krikbuzz_offline_${MATCH_ID}`;
const TABS = ["feed", "predict", "chat", "ask"];

function readOfflineCache() {
  try {
    const raw = localStorage.getItem(OFFLINE_CACHE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function App() {
  const { token, user, setSession, logout } = useAuth();
  const [showAuth, setShowAuth] = useState(false);

  const initialCache = readOfflineCache();
  const [match, setMatch] = useState(initialCache?.match || null);
  const [scoreboard, setScoreboard] = useState(initialCache?.scoreboard || null);
  const [balls, setBalls] = useState(initialCache?.balls || []);
  const [leaderboard, setLeaderboard] = useState(initialCache?.leaderboard || []);
  const [chatMessages, setChatMessages] = useState([]);
  const [myPredictions, setMyPredictions] = useState([]);
  const [latestSummary, setLatestSummary] = useState(initialCache?.latestSummary || null);
  const [loading, setLoading] = useState(!initialCache?.scoreboard);
  const [error, setError] = useState(null);
  const [simLoading, setSimLoading] = useState(false);
  const [activeTab, setActiveTab] = useState("feed");
  const [isOffline, setIsOffline] = useState(() => (typeof navigator !== "undefined" ? !navigator.onLine : false));
  const [wicketToast, setWicketToast] = useState(null);
  const [installPrompt, setInstallPrompt] = useState(null);

  const alerts = useWicketAlerts(MATCH_ID, token);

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

  useEffect(() => {
    const handler = (e) => {
      e.preventDefault();
      setInstallPrompt(e);
    };
    window.addEventListener("beforeinstallprompt", handler);
    return () => window.removeEventListener("beforeinstallprompt", handler);
  }, []);

  useEffect(() => {
    if (!scoreboard) return;
    try {
      localStorage.setItem(
        OFFLINE_CACHE_KEY,
        JSON.stringify({
          match,
          scoreboard,
          balls: balls.slice(0, 30),
          leaderboard: leaderboard.slice(0, 20),
          latestSummary,
          savedAt: new Date().toISOString(),
        }),
      );
    } catch {
      // ignore storage quota errors
    }
  }, [balls, latestSummary, leaderboard, match, scoreboard]);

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
        const demo = mRes.matches.find((m) => m.id === MATCH_ID) || mRes.matches[0] || null;
        setMatch(demo);
        setScoreboard(demo?.scoreboard || null);
        setBalls([...bRes.balls].reverse().slice(0, 50));
        setLeaderboard(lRes.leaderboard);
        setChatMessages(cRes.messages);
        setLatestSummary(sRes.summaries[0] || null);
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
    (ball, nextScoreboard, meta) => {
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
        api.getLeaderboard(MATCH_ID).then((res) => setLeaderboard(res.leaderboard)).catch(() => undefined);
      }
      if (token && ((ball.isLegal && ball.ballInOver === 6) || meta.inningsEnded)) {
        api.getMyPredictions(MATCH_ID, token).then((res) => setMyPredictions(res.predictions)).catch(() => undefined);
      }
    },
    [alerts, token],
  );

  const handleCommentary = useCallback((seq, text, source) => {
    setBalls((prev) => prev.map((b) => (b.seq === seq ? { ...b, commentary: text, commentarySrc: source } : b)));
  }, []);

  const handleChat = useCallback((message) => {
    setChatMessages((prev) => {
      if (prev.some((m) => m.id === message.id)) return prev;
      return [...prev, message].slice(-80);
    });
  }, []);

  const handleLeaderboard = useCallback(
    (next) => {
      setLeaderboard(next);
      if (token) {
        api.getMyPredictions(MATCH_ID, token).then((res) => setMyPredictions(res.predictions)).catch(() => undefined);
      }
    },
    [token],
  );

  const handleSummary = useCallback((summary) => {
    setLatestSummary(summary);
  }, []);

  const { status: wsStatus } = useMatchSocket(MATCH_ID, match?.lastSeq || 0, {
    onBall: handleBall,
    onCommentary: handleCommentary,
    onChat: handleChat,
    onLeaderboard: handleLeaderboard,
    onInningsSummary: handleSummary,
  });

  const handleTabKeyDown = (e) => {
    const idx = TABS.indexOf(activeTab);
    if (e.key === "ArrowRight") {
      e.preventDefault();
      setActiveTab(TABS[(idx + 1) % TABS.length]);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      setActiveTab(TABS[(idx - 1 + TABS.length) % TABS.length]);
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
    ? { text: "OFFLINE", cls: "bg-amber-500/20 text-amber-200 border-amber-400/40", dot: "bg-amber-400" }
    : wsStatus === "connected"
      ? { text: "LIVE", cls: "bg-rose-500/20 text-rose-200 border-rose-400/45", dot: "bg-rose-500 animate-pulse" }
      : wsStatus === "reconnecting" || wsStatus === "connecting"
        ? { text: "SYNCING", cls: "bg-amber-500/20 text-amber-200 border-amber-400/40", dot: "bg-amber-400 animate-pulse" }
        : { text: "OFFLINE", cls: "bg-slate-800 text-slate-300 border-slate-700", dot: "bg-slate-400" };

  return (
    <div className="min-h-screen text-slate-100">
      <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-[#050c17]/85 backdrop-blur-xl">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-400 to-teal-500 font-display text-sm font-black text-slate-950 shadow-lg shadow-emerald-950/60">
              KB
            </div>
            <div className="leading-tight">
              <h1 className="font-display text-base font-bold tracking-tight text-white sm:text-lg">
                Krikbuzz <span className="text-emerald-400">Live</span>
              </h1>
              <p className="hidden text-[10px] font-medium uppercase tracking-widest text-slate-400 sm:block">
                Match Centre · Java &amp; JS
              </p>
            </div>
            <span className={`flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10px] font-extrabold tracking-wider ${wsBadge.cls}`}>
              <span className={`h-2 w-2 rounded-full ${wsBadge.dot}`} aria-hidden="true" />
              {wsBadge.text}
            </span>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2">
            {installPrompt && (
              <button
                type="button"
                onClick={() => void handleInstall()}
                className="hidden items-center gap-1.5 rounded-xl border border-sky-400/35 bg-sky-500/15 px-3 py-1.5 text-xs font-bold text-sky-200 transition hover:bg-sky-500/25 sm:inline-flex"
              >
                <DownloadIcon className="h-3.5 w-3.5" />
                Install
              </button>
            )}
            {alerts.supported && (
              <button
                type="button"
                disabled={alerts.busy}
                onClick={() => void alerts.toggle()}
                aria-pressed={alerts.enabled}
                aria-label="Toggle wicket push alerts"
                className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-bold transition disabled:opacity-50 ${
                  alerts.enabled
                    ? "border-rose-400/50 bg-rose-500/20 text-rose-200"
                    : "border-slate-700/80 bg-slate-900/90 text-slate-300 hover:border-slate-500 hover:text-white"
                }`}
              >
                <BellIcon className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{alerts.enabled ? "Alerts On" : "Alerts"}</span>
              </button>
            )}
            {user?.role === "admin" && (
              <button
                type="button"
                disabled={simLoading}
                onClick={() => void handleAdminAdvance()}
                className="rounded-xl border border-amber-400/45 bg-amber-500/15 px-3 py-1.5 text-xs font-bold text-amber-200 transition hover:bg-amber-500/25 disabled:opacity-50"
              >
                {simLoading ? "…" : "+1 Ball"}
              </button>
            )}
            {user ? (
              <div className="flex items-center gap-2">
                <div className="hidden items-center gap-2 rounded-xl border border-slate-800 bg-slate-900/80 px-2.5 py-1 sm:flex">
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-emerald-500/20 text-[10px] font-bold text-emerald-300">
                    {(user.name || "U").slice(0, 1).toUpperCase()}
                  </span>
                  <span className="text-xs font-semibold text-slate-200">{user.name}</span>
                  {user.role === "admin" && (
                    <span className="rounded bg-amber-400/20 px-1.5 py-0.5 text-[9px] font-bold uppercase text-amber-300">
                      Admin
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={logout}
                  className="rounded-xl border border-slate-700/80 bg-slate-900/90 px-3 py-1.5 text-xs font-semibold text-slate-200 transition hover:bg-slate-800"
                >
                  Log out
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setShowAuth(true)}
                className="rounded-xl bg-gradient-to-r from-emerald-400 to-emerald-500 px-3.5 py-1.5 text-xs font-extrabold text-slate-950 shadow-md shadow-emerald-950/60 transition hover:brightness-110"
              >
                Sign in
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-5 px-4 py-5 pb-14 sm:px-6 sm:py-6">
        {isOffline && (
          <div role="status" className="flex items-center gap-2.5 rounded-2xl border border-amber-400/40 bg-amber-950/45 px-4 py-2.5 text-xs font-medium text-amber-200">
            <WifiOffIcon className="h-4 w-4 shrink-0 text-amber-300" />
            <span>Offline mode — showing your cached scorecard. Live updates will resume automatically when you reconnect.</span>
          </div>
        )}

        {alerts.notice && (
          <div role="status" className="flex items-center justify-between rounded-2xl border border-sky-400/30 bg-sky-950/40 px-4 py-2.5 text-xs text-sky-200">
            <span>{alerts.notice}</span>
            <button type="button" onClick={alerts.clearNotice} className="ml-3 text-sky-300 hover:text-white" aria-label="Dismiss notification message">
              <XIcon className="h-4 w-4" />
            </button>
          </div>
        )}

        {wicketToast && (
          <div role="alert" className="animate-wicket flex items-center justify-between rounded-2xl border border-rose-400/70 bg-gradient-to-r from-rose-950 via-rose-900/90 to-rose-950 px-4 py-3.5 shadow-xl">
            <div className="flex items-center gap-3">
              <span className="rounded-lg bg-rose-500 px-2.5 py-1 text-xs font-black tracking-wider text-white">
                WICKET!
              </span>
              <span className="text-sm font-semibold text-rose-100">{wicketToast.text}</span>
            </div>
            <button type="button" onClick={() => setWicketToast(null)} className="text-rose-300 hover:text-white" aria-label="Dismiss wicket alert">
              <XIcon className="h-4 w-4" />
            </button>
          </div>
        )}

        {error && (
          <div role="alert" className="rounded-2xl border border-rose-500/40 bg-rose-950/50 px-4 py-3 text-sm text-rose-200">
            {error}
          </div>
        )}

        <Scoreboard
          title={match?.title || "India vs Australia — Live Demo"}
          scoreboard={scoreboard}
          balls={balls}
          latestBall={balls[0] || null}
          loading={loading}
        />

        <InningsSummaryCard summary={latestSummary} />

        {/* Mobile keyboard-navigable tab bar */}
        <div
          className="glass-card grid grid-cols-4 gap-1 rounded-2xl p-1 lg:hidden"
          role="tablist"
          aria-label="Match centre sections"
          onKeyDown={handleTabKeyDown}
        >
          {[
            ["feed", "Feed", ActivityIcon],
            ["predict", "Predict", ZapIcon],
            ["chat", "Chat", MessageIcon],
            ["ask", "Ask AI", SparklesIcon],
          ].map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={activeTab === id}
              tabIndex={activeTab === id ? 0 : -1}
              onClick={() => setActiveTab(id)}
              className={`flex flex-col items-center justify-center gap-0.5 rounded-xl py-2 text-[11px] font-bold transition ${
                activeTab === id ? "bg-emerald-500 text-slate-950 shadow" : "text-slate-300 hover:text-white"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{label}</span>
            </button>
          ))}
        </div>

        {/* Desktop 3-column broadcast layout */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <div className={`space-y-5 lg:col-span-5 lg:block ${activeTab === "feed" ? "block" : "hidden"}`}>
            <BallFeed balls={balls} loading={loading} />
          </div>

          <div className={`space-y-5 lg:col-span-4 lg:block ${activeTab === "predict" ? "block" : "hidden"}`}>
            <PredictionPanel
              matchId={MATCH_ID}
              target={scoreboard?.nextPredictionTarget || null}
              token={token}
              predictions={myPredictions}
              onPredicted={(p) => setMyPredictions((prev) => [p, ...prev])}
              onRequireAuth={() => setShowAuth(true)}
            />
            <Leaderboard entries={leaderboard} loading={loading} currentUserId={user?.id} />
          </div>

          <div className="space-y-5 lg:col-span-3">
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

      <footer className="border-t border-slate-800/70 py-6 text-center text-[11px] text-slate-500">
        Krikbuzz Live · Real-time cricket powered by Java 21, Spring Boot, WebSockets, PostgreSQL &amp; Groq AI
      </footer>

      {showAuth && <AuthModal onClose={() => setShowAuth(false)} onSuccess={setSession} />}
    </div>
  );
}
