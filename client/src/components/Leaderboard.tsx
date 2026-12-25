import type { LeaderboardEntry } from "../types";

interface Props {
  entries: LeaderboardEntry[];
  loading: boolean;
  currentUserId?: string;
}

export function Leaderboard({ entries, loading, currentUserId }: Props) {
  return (
    <div className="rounded-2xl border border-slate-800 bg-[#0d1929] p-4">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-sm font-bold uppercase tracking-wider text-slate-200">Leaderboard</h2>
        <span className="text-xs text-slate-400">Live rankings</span>
      </div>

      {loading && entries.length === 0 ? (
        <div className="space-y-2">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-9 animate-pulse rounded-lg bg-slate-800/70" />
          ))}
        </div>
      ) : entries.length === 0 ? (
        <p className="rounded-xl bg-slate-900/60 p-4 text-center text-xs text-slate-400">
          No scored predictions yet. Be the first on the board!
        </p>
      ) : (
        <ol className="space-y-1.5" aria-label="Prediction leaderboard">
          {entries.map((entry) => {
            const isMe = entry.userId === currentUserId;
            return (
              <li
                key={entry.userId}
                className={`flex items-center justify-between rounded-xl border px-3 py-2 text-sm ${
                  isMe
                    ? "border-emerald-500/50 bg-emerald-500/10"
                    : "border-slate-800 bg-slate-900/60"
                }`}
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <span
                    className={`tabular-nums flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-extrabold ${
                      entry.rank === 1
                        ? "bg-amber-400 text-slate-950"
                        : entry.rank === 2
                          ? "bg-slate-300 text-slate-950"
                          : entry.rank === 3
                            ? "bg-orange-400 text-slate-950"
                            : "bg-slate-800 text-slate-300"
                    }`}
                  >
                    {entry.rank}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-white">
                      {entry.userName} {isMe ? <span className="text-xs text-emerald-400">(you)</span> : null}
                    </p>
                    <p className="text-[10px] text-slate-400">
                      {entry.exactHits} exact · {entry.predictionsCount} picks
                    </p>
                  </div>
                </div>
                <span className="tabular-nums text-base font-extrabold text-emerald-300">{entry.totalPoints} pts</span>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
