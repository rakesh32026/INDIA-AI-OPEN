import { useState } from "react";
import { api, ApiError } from "../api/client";
import { CheckIcon, ZapIcon } from "./Icons.jsx";

const BUCKETS = [
  { value: "0-5", label: "0–5", sub: "Tight over", tone: "hover:border-sky-400/70" },
  { value: "6-10", label: "6–10", sub: "Steady over", tone: "hover:border-emerald-400/70" },
  { value: "11+", label: "11+", sub: "Big over", tone: "hover:border-amber-400/70" },
];

export function PredictionPanel({ matchId, target, token, predictions, onPredicted, onRequireAuth }) {
  const [submitting, setSubmitting] = useState(null);
  const [feedback, setFeedback] = useState(null);

  const alreadyPredicted = target
    ? predictions.find((p) => p.loopNumber === target.loopNumber && p.innings === target.innings && p.over === target.over)
    : undefined;

  const handlePredict = async (bucket) => {
    if (!token) {
      onRequireAuth();
      return;
    }
    if (!target) return;
    setFeedback(null);
    setSubmitting(bucket);
    try {
      const res = await api.submitPrediction(matchId, { innings: target.innings, over: target.over, bucket }, token);
      onPredicted(res.prediction);
      setFeedback({
        kind: "ok",
        text: `Locked "${bucket}" for Loop ${res.prediction.loopNumber}, Inn ${res.prediction.innings}, Over ${res.prediction.over}.`,
      });
    } catch (err) {
      setFeedback({
        kind: "err",
        text: err instanceof ApiError ? err.message : "Could not submit prediction.",
      });
    } finally {
      setSubmitting(null);
    }
  };

  return (
    <div className="glass-card rounded-2xl p-4">
      <div className="mb-3.5 flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <ZapIcon className="h-4 w-4 text-amber-400" />
            <h2 className="font-display text-sm font-bold uppercase tracking-wider text-white">Predict Next Over</h2>
          </div>
          <p className="mt-0.5 text-[11px] text-slate-400">
            <strong className="text-emerald-300">+10</strong> exact · <strong className="text-amber-300">+3</strong> adjacent (extras included)
          </p>
        </div>
        {target && (
          <span className="tabular-nums rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-bold text-emerald-300">
            Inn {target.innings} · Ov {target.over}
          </span>
        )}
      </div>

      {!target ? (
        <p className="py-3 text-center text-xs text-slate-400">Loading prediction window…</p>
      ) : (
        <div className="grid grid-cols-3 gap-2">
          {BUCKETS.map((b) => {
            const selected = alreadyPredicted?.bucket === b.value;
            return (
              <button
                key={b.value}
                type="button"
                disabled={Boolean(submitting) || Boolean(alreadyPredicted)}
                onClick={() => void handlePredict(b.value)}
                className={`relative flex flex-col items-center rounded-2xl border px-2 py-3.5 text-center transition ${
                  selected
                    ? "border-emerald-400 bg-gradient-to-b from-emerald-500/25 to-emerald-900/20 text-emerald-100 shadow-md shadow-emerald-950/60"
                    : `border-slate-700/80 bg-slate-900/70 text-slate-100 ${b.tone} hover:bg-slate-800/80 disabled:opacity-45`
                }`}
              >
                {selected && (
                  <span className="absolute right-1.5 top-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-emerald-400 text-slate-950">
                    <CheckIcon className="h-2.5 w-2.5" />
                  </span>
                )}
                <span className="font-display text-lg font-bold">{b.label}</span>
                <span className="text-[10px] font-medium text-slate-400">{selected ? "Locked" : `${b.sub}`}</span>
              </button>
            );
          })}
        </div>
      )}

      {!token && (
        <p className="mt-3 rounded-xl bg-slate-900/70 px-3 py-2 text-center text-xs text-slate-400">
          <button type="button" onClick={onRequireAuth} className="font-semibold text-emerald-400 underline hover:text-emerald-300">
            Sign in
          </button>{" "}
          to lock your prediction before ball 1 of the over.
        </p>
      )}

      {feedback && (
        <p
          role="status"
          className={`mt-3 rounded-xl border px-3 py-2 text-xs font-medium ${
            feedback.kind === "ok"
              ? "border-emerald-500/40 bg-emerald-950/50 text-emerald-200"
              : "border-rose-500/40 bg-rose-950/50 text-rose-200"
          }`}
        >
          {feedback.text}
        </p>
      )}

      {predictions.length > 0 && (
        <div className="mt-4 border-t border-slate-800/80 pt-3">
          <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">Your Recent Picks</p>
          <ul className="space-y-1.5 text-xs">
            {predictions.slice(0, 5).map((p) => (
              <li key={p.id} className="flex items-center justify-between rounded-xl bg-slate-950/45 px-3 py-2">
                <span className="text-slate-300">
                  L{p.loopNumber} · Inn {p.innings} Ov {p.over}{" "}
                  <span className="ml-1 rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-bold text-white">{p.bucket}</span>
                </span>
                {p.scoredAt ? (
                  <span
                    className={`tabular-nums rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                      p.pointsAwarded === 10
                        ? "bg-emerald-500/20 text-emerald-300"
                        : p.pointsAwarded === 3
                          ? "bg-amber-500/20 text-amber-300"
                          : "bg-slate-800 text-slate-400"
                    }`}
                  >
                    +{p.pointsAwarded} ({p.actualRuns}r)
                  </span>
                ) : (
                  <span className="text-[10px] font-medium text-slate-500">Pending</span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
