import { useState } from "react";
import { api, ApiError } from "../api/client";
import type { PredictionBucket, PredictionDTO, PredictionTarget } from "../types";

interface Props {
  matchId: string;
  target: PredictionTarget | null;
  token: string | null;
  predictions: PredictionDTO[];
  onPredicted: (pred: PredictionDTO) => void;
  onRequireAuth: () => void;
}

const BUCKETS: Array<{ value: PredictionBucket; label: string; hint: string }> = [
  { value: "0-5", label: "0–5 runs", hint: "Tight over" },
  { value: "6-10", label: "6–10 runs", hint: "Steady over" },
  { value: "11+", label: "11+ runs", hint: "Big over" },
];

export function PredictionPanel({ matchId, target, token, predictions, onPredicted, onRequireAuth }: Props) {
  const [submitting, setSubmitting] = useState<PredictionBucket | null>(null);
  const [feedback, setFeedback] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const alreadyPredicted = target
    ? predictions.find(
        (p) => p.loopNumber === target.loopNumber && p.innings === target.innings && p.over === target.over,
      )
    : undefined;

  const handlePredict = async (bucket: PredictionBucket) => {
    if (!token) {
      onRequireAuth();
      return;
    }
    if (!target) return;
    setFeedback(null);
    setSubmitting(bucket);
    try {
      const res = await api.submitPrediction(
        matchId,
        { innings: target.innings, over: target.over, bucket },
        token,
      );
      onPredicted(res.prediction);
      setFeedback({
        kind: "ok",
        text: `Locked in "${bucket}" for Loop ${res.prediction.loopNumber}, Inn ${res.prediction.innings}, Over ${res.prediction.over}!`,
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
    <div className="rounded-2xl border border-slate-800 bg-[#0d1929] p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-bold uppercase tracking-wider text-slate-200">Predict Next Over</h2>
          <p className="text-xs text-slate-400">10 pts exact · 3 pts adjacent (includes extras)</p>
        </div>
        {target && (
          <span className="rounded-full border border-emerald-500/40 bg-emerald-500/15 px-3 py-1 text-xs font-bold text-emerald-300">
            Inn {target.innings} · Over {target.over} (L{target.loopNumber})
          </span>
        )}
      </div>

      {!target ? (
        <p className="text-sm text-slate-400">Loading prediction window…</p>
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
                className={`rounded-xl border px-2 py-3 text-center transition ${
                  selected
                    ? "border-emerald-400 bg-emerald-500/20 text-emerald-200"
                    : "border-slate-700 bg-slate-900/70 text-slate-100 hover:border-emerald-500/60 hover:bg-slate-800 disabled:opacity-50"
                }`}
              >
                <div className="text-sm font-extrabold">{b.label}</div>
                <div className="mt-0.5 text-[10px] text-slate-400">{selected ? "Picked" : b.hint}</div>
              </button>
            );
          })}
        </div>
      )}

      {!token && (
        <p className="mt-3 text-xs text-slate-400">
          <button type="button" onClick={onRequireAuth} className="font-semibold text-emerald-400 underline">
            Sign in
          </button>{" "}
          to lock your prediction before the first ball of the over.
        </p>
      )}

      {feedback && (
        <p
          role="status"
          className={`mt-3 rounded-xl border px-3 py-2 text-xs ${
            feedback.kind === "ok"
              ? "border-emerald-500/40 bg-emerald-950/50 text-emerald-200"
              : "border-rose-500/40 bg-rose-950/50 text-rose-200"
          }`}
        >
          {feedback.text}
        </p>
      )}

      {predictions.length > 0 && (
        <div className="mt-4 border-t border-slate-800 pt-3">
          <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">Your Recent Picks</p>
          <ul className="space-y-1.5 text-xs">
            {predictions.slice(0, 5).map((p) => (
              <li key={p.id} className="flex items-center justify-between rounded-lg bg-slate-900/60 px-2.5 py-1.5">
                <span className="text-slate-300">
                  L{p.loopNumber} · Inn {p.innings} Ov {p.over} —{" "}
                  <strong className="text-white">{p.bucket}</strong>
                </span>
                {p.scoredAt ? (
                  <span
                    className={`tabular-nums font-bold ${
                      p.pointsAwarded === 10
                        ? "text-emerald-400"
                        : p.pointsAwarded === 3
                          ? "text-amber-300"
                          : "text-slate-500"
                    }`}
                  >
                    +{p.pointsAwarded} ({p.actualRuns}r)
                  </span>
                ) : (
                  <span className="text-slate-500">Pending</span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
