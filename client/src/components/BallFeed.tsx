import type { BallDTO } from "../types";

interface Props {
  balls: BallDTO[];
  loading: boolean;
}

function ballBadge(ball: BallDTO): { label: string; cls: string } {
  if (ball.isWicket) return { label: "W", cls: "bg-rose-500/20 text-rose-300 border-rose-500/50" };
  if (ball.extrasType === "wide") return { label: `${ball.extrasRuns}Wd`, cls: "bg-violet-500/20 text-violet-300 border-violet-500/40" };
  if (ball.extrasType === "no_ball") return { label: `${ball.totalRuns}Nb`, cls: "bg-violet-500/20 text-violet-300 border-violet-500/40" };
  if (ball.extrasType === "bye") return { label: `${ball.extrasRuns}B`, cls: "bg-sky-500/20 text-sky-300 border-sky-500/40" };
  if (ball.extrasType === "leg_bye") return { label: `${ball.extrasRuns}Lb`, cls: "bg-sky-500/20 text-sky-300 border-sky-500/40" };
  if (ball.runsOffBat === 6) return { label: "6", cls: "bg-amber-500/25 text-amber-200 border-amber-400/60" };
  if (ball.runsOffBat === 4) return { label: "4", cls: "bg-emerald-500/20 text-emerald-300 border-emerald-500/50" };
  if (ball.runsOffBat === 0) return { label: "•", cls: "bg-slate-800 text-slate-400 border-slate-700" };
  return { label: String(ball.runsOffBat), cls: "bg-slate-800/90 text-slate-100 border-slate-600" };
}

export function BallFeed({ balls, loading }: Props) {
  if (loading && balls.length === 0) {
    return (
      <div className="space-y-3 rounded-2xl border border-slate-800 bg-[#0d1929] p-4">
        {[1, 2, 3].map((i) => (
          <div key={i} className="h-14 animate-pulse rounded-xl bg-slate-800/70" />
        ))}
      </div>
    );
  }

  if (balls.length === 0) {
    return (
      <div className="rounded-2xl border border-slate-800 bg-[#0d1929] p-8 text-center">
        <p className="text-sm font-medium text-slate-300">Waiting for the next delivery…</p>
        <p className="mt-1 text-xs text-slate-500">Live balls appear here every 2.5 seconds.</p>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-slate-800 bg-[#0d1929] p-4">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-sm font-bold uppercase tracking-wider text-slate-200">Ball-by-Ball Commentary</h2>
        <span className="tabular-nums text-xs text-slate-400">Latest {balls.length}</span>
      </div>

      <ul className="max-h-[460px] space-y-2.5 overflow-y-auto pr-1" aria-label="Ball by ball feed">
        {balls.map((ball) => {
          const badge = ballBadge(ball);
          return (
            <li
              key={ball.seq}
              className="flex items-start gap-3 rounded-xl border border-slate-800/90 bg-slate-900/60 p-3 transition hover:border-slate-700"
            >
              <div className="flex shrink-0 flex-col items-center gap-1">
                <span
                  className={`tabular-nums flex h-9 min-w-9 items-center justify-center rounded-full border px-1.5 text-xs font-extrabold ${badge.cls}`}
                >
                  {badge.label}
                </span>
                <span className="tabular-nums text-[10px] font-medium text-slate-500">
                  {ball.over - 1}.{ball.ballInOver}
                </span>
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
                  <span className="font-semibold text-slate-200">
                    {ball.bowler} to {ball.striker}
                  </span>
                  <span className="tabular-nums text-[10px] text-slate-500">
                    seq #{ball.seq} · Inn {ball.innings}
                  </span>
                </div>
                <p className="mt-1 text-sm leading-snug text-slate-300">
                  {ball.commentary ??
                    (ball.isWicket
                      ? `WICKET! ${ball.striker} dismissed (${ball.dismissalType ?? "out"}).`
                      : `${ball.totalRuns} total run${ball.totalRuns === 1 ? "" : "s"}${
                          ball.extrasType !== "none" ? ` (${ball.extrasType.replace("_", " ")})` : ""
                        }.`)}
                </p>
                {ball.commentarySrc && (
                  <span className="mt-1 inline-block text-[10px] font-medium uppercase tracking-wider text-emerald-400/80">
                    {ball.commentarySrc === "ai" ? "AI commentary" : "Live feed"}
                  </span>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
