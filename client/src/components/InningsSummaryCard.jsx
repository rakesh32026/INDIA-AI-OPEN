import { SparklesIcon, TrophyIcon } from "./Icons.jsx";

export function InningsSummaryCard({ summary }) {
  if (!summary) return null;

  return (
    <section
      className="rounded-2xl border border-amber-400/35 bg-gradient-to-r from-amber-950/35 via-slate-900/80 to-amber-950/25 p-4 shadow-lg"
      aria-label="Latest innings summary"
    >
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <TrophyIcon className="h-4 w-4 text-amber-300" />
          <h2 className="font-display text-xs font-bold uppercase tracking-wider text-amber-300">
            Innings {summary.innings} Recap · Loop #{summary.loopNumber}
          </h2>
        </div>
        <span className="inline-flex items-center gap-1 rounded-full border border-amber-400/30 bg-amber-500/10 px-2.5 py-0.5 text-[10px] font-semibold text-amber-200">
          {summary.source === "ai" && <SparklesIcon className="h-2.5 w-2.5" />}
          {summary.source === "ai" ? "AI Summary" : "Match Summary"}
        </span>
      </div>

      <p className="text-sm font-semibold text-white">{summary.summary}</p>

      <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
        {(summary.highlights || []).map((h, i) => (
          <div key={i} className="flex items-start gap-2 rounded-xl border border-amber-500/20 bg-slate-950/45 p-2.5 text-xs text-slate-200">
            <span className="tabular-nums flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-amber-400/20 text-[10px] font-extrabold text-amber-300">
              {i + 1}
            </span>
            <span className="leading-snug">{h}</span>
          </div>
        ))}
      </div>
    </section>
  );
}
