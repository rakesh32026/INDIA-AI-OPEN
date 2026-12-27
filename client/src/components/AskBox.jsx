import { useEffect, useRef, useState } from "react";
import { api, ApiError } from "../api/client";
import { MicIcon, SendIcon, ShieldCheckIcon, SparklesIcon, VolumeIcon } from "./Icons.jsx";

const QUICK_QUESTIONS = [
  "Top scorer?",
  "Run rate?",
  "Extras?",
  "Best bowler?",
];

function getSpeechRecognitionCtor() {
  if (typeof window === "undefined") return null;
  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
}

export function AskBox({ matchId, token }) {
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState(null);
  const [lastAsked, setLastAsked] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [listening, setListening] = useState(false);
  const [voiceSupported] = useState(() => Boolean(getSpeechRecognitionCtor()));
  const recognitionRef = useRef(null);

  useEffect(() => {
    return () => {
      recognitionRef.current?.stop();
    };
  }, []);

  const ask = async (q) => {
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

  const handleSubmit = (e) => {
    e.preventDefault();
    void ask(question);
  };

  const handleVoiceToggle = () => {
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }

    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setError("Voice input is not supported in this browser. Try Chrome or Edge.");
      return;
    }

    setError(null);
    const recognition = new Ctor();
    recognition.lang = "en-IN";
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;

    recognition.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript?.trim() || "";
      if (transcript) {
        setQuestion(transcript);
        void ask(transcript);
      }
    };
    recognition.onerror = (event) => {
      const code = event.error || "unknown";
      if (code === "not-allowed") {
        setError("Microphone permission denied. Allow mic access to ask by voice.");
      } else if (code === "no-speech") {
        setError("No speech detected. Tap the mic and ask again.");
      } else {
        setError(`Voice input error (${code}).`);
      }
      setListening(false);
    };
    recognition.onend = () => {
      setListening(false);
    };

    recognitionRef.current = recognition;
    setListening(true);
    try {
      recognition.start();
    } catch {
      setListening(false);
      setError("Could not start microphone.");
    }
  };

  const speakAnswer = () => {
    if (!answer || typeof window === "undefined" || !("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(answer);
    utter.lang = "en-IN";
    window.speechSynthesis.speak(utter);
  };

  return (
    <div className="glass-card rounded-2xl border-sky-500/25 p-4">
      <div className="mb-3 flex items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <SparklesIcon className="h-4 w-4 text-sky-400" />
            <h2 className="font-display text-sm font-bold uppercase tracking-wider text-white">Ask the Match</h2>
          </div>
          <p className="mt-0.5 flex items-center gap-1 text-[11px] text-slate-400">
            <ShieldCheckIcon className="h-3 w-3 text-sky-400" />
            Grounded in DB stats · No hallucinations
          </p>
        </div>
        {voiceSupported && (
          <span className="rounded-full border border-sky-400/30 bg-sky-500/10 px-2 py-0.5 text-[10px] font-semibold text-sky-300">
            Voice
          </span>
        )}
      </div>

      <div className="mb-3 flex flex-wrap gap-1.5">
        {QUICK_QUESTIONS.map((q) => (
          <button
            key={q}
            type="button"
            disabled={loading}
            onClick={() => { setQuestion(q); void ask(q); }}
            className="rounded-full border border-slate-700/80 bg-slate-900/80 px-2.5 py-1 text-[11px] font-medium text-slate-300 transition hover:border-sky-400/60 hover:bg-sky-500/10 hover:text-white"
          >
            {q}
          </button>
        ))}
      </div>

      <form onSubmit={handleSubmit} className="flex gap-1.5">
        <label htmlFor="ask-input" className="sr-only">
          Ask a question about the match
        </label>
        <input
          id="ask-input"
          type="text"
          value={question}
          maxLength={400}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder={listening ? "Listening…" : "Ask about stats…"}
          className="min-w-0 flex-1 rounded-xl border border-slate-700/80 bg-slate-950/70 px-3 py-2.5 text-sm text-white placeholder-slate-500 transition focus:border-sky-400"
        />
        <button
          type="button"
          onClick={handleVoiceToggle}
          disabled={!voiceSupported || loading}
          title={voiceSupported ? (listening ? "Stop listening" : "Ask with voice") : "Voice input unsupported in this browser"}
          aria-label={listening ? "Stop voice input" : "Ask with voice"}
          aria-pressed={listening}
          className={`flex shrink-0 items-center justify-center rounded-xl border px-2.5 py-2.5 transition disabled:opacity-40 ${
            listening
              ? "animate-pulse border-rose-400 bg-rose-500/25 text-rose-200"
              : "border-slate-700/80 bg-slate-900 text-slate-200 hover:border-sky-400 hover:text-sky-200"
          }`}
        >
          <MicIcon className="h-4 w-4" />
        </button>
        <button
          type="submit"
          disabled={loading}
          aria-label="Ask question"
          className="flex shrink-0 items-center justify-center rounded-xl bg-gradient-to-r from-sky-400 to-cyan-400 px-3.5 py-2.5 text-xs font-bold text-slate-950 transition hover:brightness-110 disabled:opacity-60"
        >
          {loading ? "…" : <SendIcon className="h-3.5 w-3.5" />}
        </button>
      </form>

      {listening && (
        <p role="status" className="mt-2 text-xs font-medium text-rose-300">
          Listening… speak your question clearly.
        </p>
      )}

      {error && (
        <p role="alert" className="mt-3 rounded-xl border border-rose-500/40 bg-rose-950/60 px-3 py-2 text-xs text-rose-200">
          {error}
        </p>
      )}

      {answer && (
        <div className="mt-3 rounded-xl border border-sky-400/30 bg-sky-950/35 p-3" aria-live="polite">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            {lastAsked ? <p className="text-[11px] font-medium text-sky-300">{lastAsked}</p> : <span />}
            {typeof window !== "undefined" && "speechSynthesis" in window && (
              <button
                type="button"
                onClick={speakAnswer}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-sky-500/15 px-2 py-0.5 text-[10px] font-semibold text-sky-200 transition hover:bg-sky-500/25"
              >
                <VolumeIcon className="h-3 w-3" />
                Listen
              </button>
            )}
          </div>
          <p className="text-[13px] leading-relaxed text-slate-100">{answer}</p>
        </div>
      )}
    </div>
  );
}
