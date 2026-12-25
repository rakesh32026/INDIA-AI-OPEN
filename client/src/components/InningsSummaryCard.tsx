import type { InningsSummaryDTO } from "../types";

interface Props {
  summary: InningsSummaryDTO | null;
}

export function InningsSummaryCard({ summary }: Props) {
  if (!summary) return null;

  return (
    <section
      className="rounded-2xl border border-amber-500/30 bg-amber-950/20 p-4"
      aria-label="Latest innings summary"
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="text-xs font-bold uppercase tracking-wider text-amber-300">
          Innings {summary.innings} Summary · Loop #{summary.loopNumber}
        </h2>
        <span className="text-[10px] font-medium uppercase tracking-wider text-amber-400/80">
          {summary.source === "ai" ? "AI recap" : "Match recap"}
        </span>
      </div>
      <p className="text-sm font-medium text-slate-100">{summary.summary}</p>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-slate-300">
        {summary.highlights.map((h, i) => (
          <li key={i}>{h}</li>
        ))}
      </ul>
    </section>
  );
}
