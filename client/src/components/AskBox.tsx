import { useState, type FormEvent } from "react";
import { api, ApiError } from "../api/client";

interface Props {
  matchId: string;
  token: string | null;
}

const QUICK_QUESTIONS = [
  "Who is the top scorer?",
  "What is the run rate?",
  "How many extras?",
  "Best bowler so far?",
];

export function AskBox({ matchId, token }: Props) {
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState<string | null>(null);
  const [lastAsked, setLastAsked] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const ask = async (q: string) => {
    const trimmed = q.trim();
    if (trimmed.length < 2) return;
    setLoading(true);
    setError(null);
    setLastAsked(trimmed);
    try {
      const res = await api.askMatch(matchId, trimmed, token);
      setAnswer(res.answer);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not answer question.");
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void ask(question);
  };

  return (
    <div className="rounded-2xl border border-slate-800 bg-[#0d1929] p-4">
      <div className="mb-3">
        <h2 className="text-sm font-bold uppercase tracking-wider text-slate-200">Ask the Match</h2>
        <p className="text-xs text-slate-400">Stats computed from DB · Numbers strictly verified</p>
      </div>

      <div className="mb-3 flex flex-wrap gap-1.5">
        {QUICK_QUESTIONS.map((q) => (
          <button
            key={q}
            type="button"
            disabled={loading}
            onClick={() => {
              setQuestion(q);
              void ask(q);
            }}
            className="rounded-full border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs text-slate-300 transition hover:border-emerald-500/60 hover:text-white"
          >
            {q}
          </button>
        ))}
      </div>

      <form onSubmit={handleSubmit} className="flex gap-2">
        <label htmlFor="ask-input" className="sr-only">
          Ask a question about the match
        </label>
        <input
          id="ask-input"
          type="text"
          value={question}
          maxLength={400}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Ask about score, run rate, top scorer…"
          className="min-w-0 flex-1 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-emerald-500"
        />
        <button
          type="submit"
          disabled={loading}
          className="shrink-0 rounded-xl bg-sky-500 px-4 py-2 text-sm font-bold text-slate-950 transition hover:bg-sky-400 disabled:opacity-60"
        >
          {loading ? "…" : "Ask"}
        </button>
      </form>

      {error && (
        <p role="alert" className="mt-3 rounded-xl border border-rose-500/40 bg-rose-950/60 px-3 py-2 text-xs text-rose-200">
          {error}
        </p>
      )}

      {answer && (
        <div className="mt-3 rounded-xl border border-sky-500/30 bg-sky-950/30 p-3" aria-live="polite">
          {lastAsked && <p className="mb-1 text-[11px] font-medium text-sky-300">Q: {lastAsked}</p>}
          <p className="text-sm text-slate-100">{answer}</p>
        </div>
      )}
    </div>
  );
}
