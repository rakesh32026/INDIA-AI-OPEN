import { TrophyIcon } from "./Icons.jsx";

export function Leaderboard({ entries, loading, currentUserId }) {
  return (
    <div className="glass-card rounded-2xl p-4">
      <div className="mb-3.5 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <TrophyIcon className="h-4 w-4 text-amber-400" />
          <h2 className="font-display text-sm font-bold uppercase tracking-wider text-white">Leaderboard</h2>
        </div>
        <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">Live</span>
      </div>

      {loading && entries.length === 0 ? (
        <div className="space-y-2">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-11 animate-pulse rounded-xl bg-slate-800/60" />
          ))}
        </div>
      ) : entries.length === 0 ? (
        <div className="rounded-xl bg-slate-950/45 p-6 text-center">
          <p className="text-xs font-medium text-slate-300">No scored predictions yet.</p>
          <p className="mt-1 text-[11px] text-slate-500">Predict the next over to claim #1!</p>
        </div>
      ) : (
        <ol className="space-y-2" aria-label="Prediction leaderboard">
          {entries.map((entry) => {
            const isMe = entry.userId === currentUserId;
            return (
              <li
                key={entry.userId}
                className={`flex items-center justify-between rounded-xl border px-3 py-2.5 text-sm transition ${
                  isMe
                    ? "border-emerald-400/50 bg-emerald-500/12"
                    : entry.rank === 1
                      ? "border-amber-400/35 bg-amber-500/10"
                      : "border-slate-800/90 bg-slate-950/45"
                }`}
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <span
                    className={`tabular-nums flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-extrabold ${
                      entry.rank === 1
                        ? "bg-gradient-to-br from-amber-300 to-amber-500 text-slate-950"
                        : entry.rank === 2
                          ? "bg-gradient-to-br from-slate-200 to-slate-400 text-slate-950"
                          : entry.rank === 3
                            ? "bg-gradient-to-br from-orange-300 to-orange-500 text-slate-950"
                            : "bg-slate-800 text-slate-300"
                    }`}
                  >
                    {entry.rank}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-white">
                      {entry.userName} {isMe ? <span className="text-[11px] font-medium text-emerald-400">(you)</span> : null}
                    </p>
                    <p className="text-[10px] text-slate-400">
                      {entry.exactHits} exact · {entry.predictionsCount} picks
                    </p>
                  </div>
                </div>
                <span className="tabular-nums rounded-full bg-slate-900/90 px-2.5 py-1 text-xs font-extrabold text-emerald-300">
                  {entry.totalPoints} pts
                </span>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
