import { ActivityIcon, SparklesIcon } from "./Icons.jsx";

function ballBadge(ball) {
  if (ball.isWicket) return { label: "W", cls: "bg-gradient-to-br from-rose-500 to-red-700 text-white border-rose-300/60 shadow-sm shadow-rose-900/50" };
  if (ball.extrasType === "wide") return { label: `${ball.extrasRuns}Wd`, cls: "bg-violet-500/20 text-violet-200 border-violet-400/40" };
  if (ball.extrasType === "no_ball") return { label: `${ball.totalRuns}Nb`, cls: "bg-violet-500/20 text-violet-200 border-violet-400/40" };
  if (ball.extrasType === "bye") return { label: `${ball.extrasRuns}B`, cls: "bg-sky-500/20 text-sky-200 border-sky-400/40" };
  if (ball.extrasType === "leg_bye") return { label: `${ball.extrasRuns}Lb`, cls: "bg-sky-500/20 text-sky-200 border-sky-400/40" };
  if (ball.runsOffBat === 6) return { label: "6", cls: "bg-gradient-to-br from-amber-300 to-amber-500 text-slate-950 border-amber-200 shadow-sm shadow-amber-900/40" };
  if (ball.runsOffBat === 4) return { label: "4", cls: "bg-gradient-to-br from-emerald-400 to-emerald-600 text-slate-950 border-emerald-200 shadow-sm shadow-emerald-900/40" };
  if (ball.runsOffBat === 0) return { label: "•", cls: "bg-slate-800/90 text-slate-400 border-slate-700" };
  return { label: String(ball.runsOffBat), cls: "bg-slate-700/80 text-white border-slate-600" };
}

export function BallFeed({ balls, loading }) {
  if (loading && balls.length === 0) {
    return (
      <div className="glass-card space-y-3 rounded-2xl p-4">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="h-16 animate-pulse rounded-xl bg-slate-800/60" />
        ))}
      </div>
    );
  }

  if (balls.length === 0) {
    return (
      <div className="glass-card rounded-2xl p-10 text-center">
        <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-400">
          <ActivityIcon className="h-5 w-5" />
        </div>
        <p className="text-sm font-semibold text-slate-200">Waiting for the next delivery…</p>
        <p className="mt-1 text-xs text-slate-500">Live balls stream here every 2.5 seconds.</p>
      </div>
    );
  }

  return (
    <div className="glass-card rounded-2xl p-4">
      <div className="mb-3.5 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <ActivityIcon className="h-4 w-4 text-emerald-400" />
          <h2 className="font-display text-sm font-bold uppercase tracking-wider text-white">Ball-by-Ball</h2>
        </div>
        <span className="tabular-nums rounded-full bg-slate-800/80 px-2.5 py-0.5 text-[10px] font-semibold text-slate-300">
          Latest {balls.length}
        </span>
      </div>

      <ul className="thin-scroll max-h-[540px] space-y-2.5 overflow-y-auto pr-1" aria-label="Ball by ball feed">
        {balls.map((ball, idx) => {
          const badge = ballBadge(ball);
          const isNewOverEnd = ball.isLegal && ball.ballInOver === 6;
          return (
            <li
              key={ball.seq}
              className={`rounded-2xl border p-3.5 transition ${
                idx === 0 ? "animate-ball-in " : ""
              }${
                ball.isWicket
                  ? "border-rose-500/45 bg-rose-950/25"
                  : ball.runsOffBat === 6
                    ? "border-amber-400/35 bg-amber-950/20"
                    : ball.runsOffBat === 4
                      ? "border-emerald-500/30 bg-emerald-950/15"
                      : "border-slate-800/90 bg-slate-900/55 hover:border-slate-700"
              }`}
            >
              <div className="flex items-start gap-3">
                <div className="flex shrink-0 flex-col items-center gap-1">
                  <span className={`tabular-nums flex h-9 min-w-9 items-center justify-center rounded-full border px-1.5 text-xs font-extrabold ${badge.cls}`}>
                    {badge.label}
                  </span>
                  <span className="tabular-nums text-[10px] font-semibold text-slate-500">
                    {ball.over - 1}.{ball.ballInOver}
                  </span>
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
                    <span className="font-semibold text-white">
                      {ball.bowler} <span className="font-normal text-slate-500">to</span> {ball.striker}
                    </span>
                    <span className="tabular-nums text-[10px] font-medium text-slate-500">
                      Inn {ball.innings} · #{ball.seq}
                    </span>
                  </div>
                  <p className="mt-1 text-[13px] leading-relaxed text-slate-300">
                    {ball.commentary ??
                      (ball.isWicket
                        ? `WICKET! ${ball.striker} dismissed (${ball.dismissalType ?? "out"}).`
                        : `${ball.totalRuns} total run${ball.totalRuns === 1 ? "" : "s"}${
                            ball.extrasType !== "none" ? ` (${ball.extrasType.replace("_", " ")})` : ""
                          }.`)}
                  </p>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    {ball.commentarySrc === "ai" ? (
                      <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                        <SparklesIcon className="h-2.5 w-2.5" />
                        AI commentary
                      </span>
                    ) : (
                      <span className="text-[10px] font-medium uppercase tracking-wider text-slate-500">Live feed</span>
                    )}
                    {isNewOverEnd && (
                      <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[10px] font-semibold text-slate-300">
                        End of Over {ball.over}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
