import { useState } from "react";
import { ChevronDownIcon } from "./Icons.jsx";

function teamColor(code) {
  if (code === "IND") return "from-sky-500 to-blue-700 text-white shadow-blue-900/50";
  if (code === "AUS") return "from-amber-400 to-yellow-600 text-slate-950 shadow-amber-900/40";
  return "from-emerald-500 to-teal-700 text-white shadow-emerald-900/50";
}

function pipStyle(ball) {
  if (ball.isWicket) return { label: "W", cls: "bg-rose-500 text-white border-rose-300/60" };
  if (ball.extrasType === "wide") return { label: `${ball.extrasRuns}w`, cls: "bg-violet-500/30 text-violet-200 border-violet-400/50" };
  if (ball.extrasType === "no_ball") return { label: `${ball.totalRuns}nb`, cls: "bg-violet-500/30 text-violet-200 border-violet-400/50" };
  if (ball.extrasType === "bye") return { label: `${ball.extrasRuns}b`, cls: "bg-sky-500/25 text-sky-200 border-sky-400/40" };
  if (ball.extrasType === "leg_bye") return { label: `${ball.extrasRuns}lb`, cls: "bg-sky-500/25 text-sky-200 border-sky-400/40" };
  if (ball.runsOffBat === 6) return { label: "6", cls: "bg-amber-400 text-slate-950 border-amber-200" };
  if (ball.runsOffBat === 4) return { label: "4", cls: "bg-emerald-500 text-slate-950 border-emerald-300" };
  if (ball.runsOffBat === 0) return { label: "•", cls: "bg-slate-800 text-slate-400 border-slate-600" };
  return { label: String(ball.runsOffBat), cls: "bg-slate-700/80 text-white border-slate-500" };
}

function InningsTable({ label, inn }) {
  if (!inn || (inn.batters?.length === 0 && inn.bowlers?.length === 0)) {
    return <p className="py-4 text-center text-xs text-slate-500">No deliveries in {label} yet.</p>;
  }
  const maxOverRuns = Math.max(1, ...(inn.overSummaries || []).map((o) => o.runs));

  return (
    <div className="space-y-4">
      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-b border-slate-800 text-[10px] uppercase tracking-wider text-slate-400">
              <th className="py-2 pr-2 font-semibold">Batter</th>
              <th className="px-2 py-2 text-right font-semibold">R</th>
              <th className="px-2 py-2 text-right font-semibold">B</th>
              <th className="px-2 py-2 text-right font-semibold">4s</th>
              <th className="px-2 py-2 text-right font-semibold">6s</th>
              <th className="py-2 pl-2 text-right font-semibold">SR</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/60">
            {(inn.batters || []).map((b) => (
              <tr key={b.name} className="hover:bg-slate-800/30">
                <td className="py-2 pr-2">
                  <span className="font-semibold text-slate-100">{b.name}</span>
                  <span className="ml-2 text-[10px] text-slate-500">
                    {b.isOut ? (b.dismissalType || "out").replace("_", " ") : "not out"}
                  </span>
                </td>
                <td className="tabular-nums px-2 py-2 text-right font-bold text-white">{b.runs}</td>
                <td className="tabular-nums px-2 py-2 text-right text-slate-400">{b.balls}</td>
                <td className="tabular-nums px-2 py-2 text-right text-emerald-300">{b.fours}</td>
                <td className="tabular-nums px-2 py-2 text-right text-amber-300">{b.sixes}</td>
                <td className="tabular-nums py-2 pl-2 text-right text-slate-300">{Number(b.strikeRate || 0).toFixed(1)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {inn.extras && (
        <p className="text-[11px] text-slate-400">
          Extras: <strong className="text-slate-200">{inn.extras.total}</strong>{" "}
          (w {inn.extras.wides}, nb {inn.extras.noBalls}, b {inn.extras.byes}, lb {inn.extras.legByes})
        </p>
      )}

      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-b border-slate-800 text-[10px] uppercase tracking-wider text-slate-400">
              <th className="py-2 pr-2 font-semibold">Bowler</th>
              <th className="px-2 py-2 text-right font-semibold">O</th>
              <th className="px-2 py-2 text-right font-semibold">R</th>
              <th className="px-2 py-2 text-right font-semibold">W</th>
              <th className="py-2 pl-2 text-right font-semibold">Econ</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/60">
            {(inn.bowlers || []).map((bw) => (
              <tr key={bw.name} className="hover:bg-slate-800/30">
                <td className="py-2 pr-2 font-semibold text-slate-100">{bw.name}</td>
                <td className="tabular-nums px-2 py-2 text-right text-slate-300">{bw.overs}</td>
                <td className="tabular-nums px-2 py-2 text-right text-slate-300">{bw.runsConceded}</td>
                <td className="tabular-nums px-2 py-2 text-right font-bold text-rose-300">{bw.wickets}</td>
                <td className="tabular-nums py-2 pl-2 text-right text-slate-300">{Number(bw.economy || 0).toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {inn.overSummaries && inn.overSummaries.length > 0 && (
        <div>
          <p className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-slate-400">Runs per over</p>
          <div className="flex items-end gap-2 rounded-xl bg-slate-950/50 p-3">
            {inn.overSummaries.map((ov) => {
              const pct = Math.max(12, Math.round((ov.runs / maxOverRuns) * 100));
              return (
                <div key={ov.over} className="flex flex-1 flex-col items-center gap-1">
                  <span className="tabular-nums text-[10px] font-bold text-slate-200">{ov.runs}</span>
                  <div className="flex h-12 w-full items-end justify-center">
                    <div
                      className={`w-full max-w-[36px] rounded-t-md transition-all ${
                        ov.wickets > 0
                          ? "bg-gradient-to-t from-rose-600 to-rose-400"
                          : ov.runs >= 11
                            ? "bg-gradient-to-t from-amber-500 to-amber-300"
                            : "bg-gradient-to-t from-emerald-600 to-emerald-400"
                      }`}
                      style={{ height: `${pct}%` }}
                    />
                  </div>
                  <span className="tabular-nums text-[10px] text-slate-500">Ov {ov.over}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

export function Scoreboard({ title, scoreboard, balls = [], latestBall, loading }) {
  const [expanded, setExpanded] = useState(false);
  const [cardInn, setCardInn] = useState(1);

  if (loading && !scoreboard) {
    return (
      <section className="hero-card animate-pulse rounded-3xl p-6">
        <div className="mb-4 h-4 w-52 rounded bg-slate-700/60" />
        <div className="mb-3 h-14 w-64 rounded bg-slate-700/60" />
        <div className="h-4 w-44 rounded bg-slate-700/60" />
      </section>
    );
  }

  if (!scoreboard) {
    return (
      <section className="hero-card rounded-3xl p-8 text-center text-slate-400">
        No live scoreboard available yet.
      </section>
    );
  }

  const currentInn = scoreboard.currentInnings === 1 ? scoreboard.innings1 : scoreboard.innings2;
  const recentBatters = (currentInn.batters || []).filter((b) => !b.isOut).slice(-2);
  const lastBowler = latestBall
    ? (currentInn.bowlers || []).find((b) => b.name === latestBall.bowler)
    : (currentInn.bowlers || [])[0];

  const requiredRate =
    scoreboard.currentInnings === 2 && scoreboard.targetRuns !== null && scoreboard.ballsRemaining > 0
      ? ((scoreboard.runsNeeded * 6) / scoreboard.ballsRemaining).toFixed(2)
      : null;

  const chasePct =
    scoreboard.currentInnings === 2 && scoreboard.targetRuns
      ? Math.min(100, Math.round((scoreboard.runs / scoreboard.targetRuns) * 100))
      : null;

  // Build "This Over" pips in chronological order from recent balls matching current loop/innings/over
  const thisOverBalls = [...balls]
    .filter(
      (b) =>
        b.loopNumber === scoreboard.loopNumber &&
        b.innings === scoreboard.currentInnings &&
        b.over === scoreboard.currentOver,
    )
    .sort((a, b) => a.seq - b.seq);

  const liveAnnouncement = latestBall
    ? latestBall.isWicket
      ? `Wicket! ${scoreboard.battingTeam} ${scoreboard.runs} for ${scoreboard.wickets} in ${scoreboard.overs} overs.`
      : `${scoreboard.battingTeam} ${scoreboard.runs} for ${scoreboard.wickets} in ${scoreboard.overs} overs. Last ball ${latestBall.totalRuns} runs.`
    : `${scoreboard.battingTeam} ${scoreboard.runs} for ${scoreboard.wickets} in ${scoreboard.overs} overs.`;

  return (
    <section className="hero-card relative overflow-hidden rounded-3xl p-5 sm:p-7" aria-label="Live scoreboard">
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {liveAnnouncement}
      </div>

      {/* Top matchup strip */}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className={`flex h-9 w-9 items-center justify-center rounded-full bg-gradient-to-br text-[11px] font-black shadow-lg ${teamColor(scoreboard.battingTeam)}`}>
            {scoreboard.battingTeam}
          </div>
          <span className="text-xs font-semibold text-slate-400">vs</span>
          <div className={`flex h-8 w-8 items-center justify-center rounded-full bg-gradient-to-br text-[10px] font-black opacity-85 shadow-lg ${teamColor(scoreboard.bowlingTeam)}`}>
            {scoreboard.bowlingTeam}
          </div>
          <div className="ml-1">
            <p className="text-xs font-bold uppercase tracking-wider text-emerald-300">{title}</p>
            <p className="text-[11px] text-slate-400">
              Innings {scoreboard.currentInnings}/2 · {scoreboard.oversPerInnings} overs · Loop #{scoreboard.loopNumber}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span className="rounded-full border border-emerald-400/30 bg-emerald-500/15 px-3 py-1 text-[11px] font-bold text-emerald-300">
            {scoreboard.battingTeam} Batting
          </span>
        </div>
      </div>

      {/* Main score + equation */}
      <div className="flex flex-wrap items-end justify-between gap-5">
        <div>
          <div className="flex items-baseline gap-3.5">
            <span className="font-display tabular-nums text-5xl font-bold leading-none tracking-tight text-white sm:text-7xl">
              {scoreboard.runs}
              <span className="text-slate-400">/</span>
              {scoreboard.wickets}
            </span>
            <div className="flex flex-col gap-0.5">
              <span className="font-display tabular-nums text-xl font-bold text-slate-200 sm:text-2xl">
                {scoreboard.overs} <span className="text-xs font-medium uppercase tracking-wider text-slate-400">ov</span>
              </span>
              <div className="flex items-center gap-2 text-xs font-medium text-slate-400">
                <span className="tabular-nums">CRR <strong className="text-slate-200">{Number(scoreboard.runRate || 0).toFixed(2)}</strong></span>
                {requiredRate && (
                  <span className="tabular-nums text-amber-300">· RRR <strong>{requiredRate}</strong></span>
                )}
              </div>
            </div>
          </div>
        </div>

        {scoreboard.currentInnings === 2 && scoreboard.targetRuns !== null ? (
          <div className="w-full max-w-xs rounded-2xl border border-amber-400/30 bg-amber-500/10 p-3.5">
            <div className="mb-1.5 flex items-center justify-between text-xs">
              <span className="font-semibold uppercase tracking-wide text-amber-300">Target {scoreboard.targetRuns}</span>
              <span className="tabular-nums font-bold text-amber-100">
                Need {scoreboard.runsNeeded} off {scoreboard.ballsRemaining}b
              </span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-slate-900/80">
              <div
                className="h-full rounded-full bg-gradient-to-r from-amber-500 to-emerald-400 transition-all duration-500"
                style={{ width: `${chasePct}%` }}
              />
            </div>
            <p className="mt-1.5 text-[11px] text-slate-300">
              {scoreboard.bowlingTeam} 1st inn:{" "}
              <strong className="tabular-nums text-white">
                {scoreboard.innings1.runs}/{scoreboard.innings1.wickets} ({scoreboard.innings1.overs})
              </strong>
            </p>
          </div>
        ) : (
          <div className="rounded-2xl border border-slate-700/70 bg-slate-900/60 px-4 py-3 text-right">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">1st Innings</p>
            <p className="tabular-nums text-sm font-bold text-slate-100">{scoreboard.ballsRemaining} balls remaining</p>
          </div>
        )}
      </div>

      {/* This Over visual strip */}
      <div className="mt-5 flex flex-wrap items-center gap-2 rounded-2xl border border-slate-800/80 bg-slate-950/45 px-3.5 py-2.5">
        <span className="mr-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">
          Over {scoreboard.currentOver}
        </span>
        {thisOverBalls.length === 0 ? (
          <span className="text-xs text-slate-500">Waiting for first delivery…</span>
        ) : (
          <div className="flex flex-wrap items-center gap-1.5">
            {thisOverBalls.map((b) => {
              const p = pipStyle(b);
              return (
                <span
                  key={b.seq}
                  title={`${b.bowler} to ${b.striker}: ${b.totalRuns} run(s)`}
                  className={`tabular-nums flex h-7 min-w-7 items-center justify-center rounded-full border px-1.5 text-[11px] font-extrabold ${p.cls}`}
                >
                  {p.label}
                </span>
              );
            })}
          </div>
        )}
      </div>

      {/* Crease cards */}
      {(recentBatters.length > 0 || lastBowler) && (
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="rounded-2xl border border-slate-800/80 bg-slate-950/40 p-3.5">
            <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">At the crease</p>
            <div className="space-y-2">
              {recentBatters.map((b) => {
                const onStrike = latestBall?.striker === b.name;
                return (
                  <div key={b.name} className="flex items-center justify-between text-sm">
                    <div className="flex items-center gap-2">
                      <span className={`h-2 w-2 rounded-full ${onStrike ? "bg-emerald-400" : "bg-slate-700"}`} aria-hidden="true" />
                      <span className={onStrike ? "font-semibold text-white" : "text-slate-300"}>{b.name}</span>
                    </div>
                    <div className="tabular-nums flex items-baseline gap-2">
                      <span className="font-bold text-white">{b.runs}</span>
                      <span className="text-xs text-slate-400">({b.balls})</span>
                      <span className="hidden text-[10px] text-slate-500 sm:inline">SR {Number(b.strikeRate || 0).toFixed(0)}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-800/80 bg-slate-950/40 p-3.5">
            <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">Current bowler</p>
            {lastBowler ? (
              <div className="flex items-center justify-between text-sm">
                <span className="font-semibold text-white">{lastBowler.name}</span>
                <div className="tabular-nums flex items-baseline gap-2">
                  <span className="font-bold text-rose-300">
                    {lastBowler.wickets}-{lastBowler.runsConceded}
                  </span>
                  <span className="text-xs text-slate-400">({lastBowler.overs})</span>
                  <span className="text-[10px] text-slate-500">Econ {Number(lastBowler.economy || 0).toFixed(1)}</span>
                </div>
              </div>
            ) : (
              <p className="text-sm text-slate-500">Waiting for first ball…</p>
            )}
          </div>
        </div>
      )}

      {/* Expandable Full Scorecard */}
      <div className="mt-4 border-t border-slate-800/70 pt-3">
        <button
          type="button"
          onClick={() => {
            setCardInn(scoreboard.currentInnings);
            setExpanded((v) => !v);
          }}
          aria-expanded={expanded}
          className="flex w-full items-center justify-center gap-1.5 rounded-xl py-1.5 text-xs font-semibold text-slate-300 transition hover:bg-slate-800/50 hover:text-white"
        >
          <span>{expanded ? "Hide Full Scorecard" : "View Full Scorecard & Over Graph"}</span>
          <ChevronDownIcon className={`h-4 w-4 transition-transform ${expanded ? "rotate-180" : ""}`} />
        </button>

        {expanded && (
          <div className="mt-3 rounded-2xl border border-slate-800 bg-slate-950/55 p-4">
            <div className="mb-3 flex gap-2" role="tablist" aria-label="Scorecard innings">
              <button
                type="button"
                role="tab"
                aria-selected={cardInn === 1}
                onClick={() => setCardInn(1)}
                className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                  cardInn === 1 ? "bg-emerald-500 text-slate-950" : "bg-slate-800/80 text-slate-300 hover:text-white"
                }`}
              >
                1st Innings ({scoreboard.innings1.runs}/{scoreboard.innings1.wickets})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={cardInn === 2}
                onClick={() => setCardInn(2)}
                className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                  cardInn === 2 ? "bg-emerald-500 text-slate-950" : "bg-slate-800/80 text-slate-300 hover:text-white"
                }`}
              >
                2nd Innings ({scoreboard.innings2.runs}/{scoreboard.innings2.wickets})
              </button>
            </div>
            <InningsTable label={`Innings ${cardInn}`} inn={cardInn === 1 ? scoreboard.innings1 : scoreboard.innings2} />
          </div>
        )}
      </div>
    </section>
  );
}
