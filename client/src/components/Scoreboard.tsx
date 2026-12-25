import type { BallDTO, MatchScoreboard } from "../types";

interface Props {
  title: string;
  scoreboard: MatchScoreboard | null;
  latestBall: BallDTO | null;
  loading: boolean;
}

export function Scoreboard({ title, scoreboard, latestBall, loading }: Props) {
  if (loading && !scoreboard) {
    return (
      <section className="animate-pulse rounded-2xl border border-slate-800 bg-[#0d1929] p-5 sm:p-6">
        <div className="mb-3 h-4 w-48 rounded bg-slate-800" />
        <div className="mb-2 h-12 w-56 rounded bg-slate-800" />
        <div className="h-4 w-36 rounded bg-slate-800" />
      </section>
    );
  }

  if (!scoreboard) {
    return (
      <section className="rounded-2xl border border-slate-800 bg-[#0d1929] p-6 text-center text-slate-400">
        No live scoreboard available yet.
      </section>
    );
  }

  const currentInn = scoreboard.currentInnings === 1 ? scoreboard.innings1 : scoreboard.innings2;
  const recentBatters = currentInn.batters.filter((b) => !b.isOut).slice(-2);
  const lastBowler = latestBall ? currentInn.bowlers.find((b) => b.name === latestBall.bowler) : currentInn.bowlers[0];

  const liveAnnouncement = latestBall
    ? latestBall.isWicket
      ? `Wicket! ${scoreboard.battingTeam} ${scoreboard.runs} for ${scoreboard.wickets} in ${scoreboard.overs} overs.`
      : `${scoreboard.battingTeam} ${scoreboard.runs} for ${scoreboard.wickets} in ${scoreboard.overs} overs. Last ball ${latestBall.totalRuns} runs.`
    : `${scoreboard.battingTeam} ${scoreboard.runs} for ${scoreboard.wickets} in ${scoreboard.overs} overs.`;

  return (
    <section
      className="relative overflow-hidden rounded-2xl border border-slate-700/70 bg-gradient-to-br from-[#102238] via-[#0d1929] to-[#0a1422] p-5 shadow-xl sm:p-6"
      aria-label="Live scoreboard"
    >
      {/* Accessible ARIA live region for screen readers */}
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {liveAnnouncement}
      </div>

      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-emerald-400">{title}</p>
          <p className="text-xs text-slate-400">
            Loop #{scoreboard.loopNumber} · Innings {scoreboard.currentInnings} of 2 · {scoreboard.oversPerInnings} overs
          </p>
        </div>

        <div className="flex items-center gap-2">
          <span className="rounded-full border border-emerald-500/30 bg-emerald-500/15 px-3 py-1 text-xs font-semibold text-emerald-300">
            {scoreboard.battingTeam} batting
          </span>
          <span className="rounded-full border border-slate-700 bg-slate-800/80 px-3 py-1 text-xs font-medium text-slate-300">
            vs {scoreboard.bowlingTeam}
          </span>
        </div>
      </div>

      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex items-baseline gap-3">
          <span className="tabular-nums text-5xl font-extrabold tracking-tight text-white sm:text-6xl">
            {scoreboard.runs}/{scoreboard.wickets}
          </span>
          <div className="flex flex-col">
            <span className="tabular-nums text-lg font-bold text-slate-200">{scoreboard.overs} ov</span>
            <span className="tabular-nums text-xs font-medium text-slate-400">CRR {scoreboard.runRate.toFixed(2)}</span>
          </div>
        </div>

        {scoreboard.currentInnings === 2 && scoreboard.targetRuns !== null ? (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2 text-right">
            <p className="text-xs font-medium uppercase tracking-wide text-amber-300">Target {scoreboard.targetRuns}</p>
            <p className="tabular-nums text-sm font-bold text-amber-100">
              Need {scoreboard.runsNeeded} off {scoreboard.ballsRemaining} balls
            </p>
          </div>
        ) : (
          <div className="rounded-xl border border-slate-700/80 bg-slate-900/70 px-4 py-2 text-right">
            <p className="text-xs font-medium uppercase tracking-wide text-slate-400">Innings 1</p>
            <p className="tabular-nums text-sm font-semibold text-slate-200">
              {scoreboard.ballsRemaining} legal balls left
            </p>
          </div>
        )}
      </div>

      {scoreboard.currentInnings === 2 && (
        <p className="mt-3 text-xs text-slate-400">
          {scoreboard.bowlingTeam} 1st innings:{" "}
          <span className="tabular-nums font-semibold text-slate-200">
            {scoreboard.innings1.runs}/{scoreboard.innings1.wickets} ({scoreboard.innings1.overs})
          </span>
        </p>
      )}

      {(recentBatters.length > 0 || lastBowler) && (
        <div className="mt-5 grid grid-cols-1 gap-3 border-t border-slate-800/90 pt-4 sm:grid-cols-2">
          <div className="rounded-xl bg-slate-900/60 p-3">
            <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">At the crease</p>
            <div className="space-y-1.5">
              {recentBatters.map((b) => {
                const onStrike = latestBall?.striker === b.name;
                return (
                  <div key={b.name} className="flex items-center justify-between text-sm">
                    <span className={onStrike ? "font-semibold text-white" : "text-slate-300"}>
                      {b.name}
                      {onStrike ? <span className="ml-1 text-emerald-400">*</span> : null}
                    </span>
                    <span className="tabular-nums text-slate-200">
                      <span className="font-bold">{b.runs}</span>{" "}
                      <span className="text-xs text-slate-400">({b.balls})</span>
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="rounded-xl bg-slate-900/60 p-3">
            <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">Current bowler</p>
            {lastBowler ? (
              <div className="flex items-center justify-between text-sm">
                <span className="font-semibold text-white">{lastBowler.name}</span>
                <span className="tabular-nums text-slate-200">
                  <span className="font-bold">
                    {lastBowler.wickets}/{lastBowler.runsConceded}
                  </span>{" "}
                  <span className="text-xs text-slate-400">({lastBowler.overs} ov · Econ {lastBowler.economy})</span>
                </span>
              </div>
            ) : (
              <p className="text-sm text-slate-500">Waiting for first ball...</p>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
