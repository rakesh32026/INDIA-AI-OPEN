import { useEffect, useRef, useState, type FormEvent } from "react";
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

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: ((e: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function AskBox({ matchId, token }: Props) {
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState<string | null>(null);
  const [lastAsked, setLastAsked] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [listening, setListening] = useState(false);
  const [voiceSupported] = useState(() => Boolean(getSpeechRecognitionCtor()));
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

  useEffect(() => {
    return () => {
      recognitionRef.current?.stop();
    };
  }, []);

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
      const transcript = event.results?.[0]?.[0]?.transcript?.trim() ?? "";
      if (transcript) {
        setQuestion(transcript);
        void ask(transcript);
      }
    };
    recognition.onerror = (event) => {
      const code = event.error ?? "unknown";
      if (code === "not-allowed") {
        setError("Microphone permission denied. Please allow mic access to ask by voice.");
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
    <div className="rounded-2xl border border-slate-800 bg-[#0d1929] p-4">
      <div className="mb-3 flex items-start justify-between gap-2">
        <div>
          <h2 className="text-sm font-bold uppercase tracking-wider text-slate-200">Ask the Match</h2>
          <p className="text-xs text-slate-400">Stats computed from DB · Numbers strictly verified</p>
        </div>
        {voiceSupported && (
          <span className="rounded-full border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 text-[10px] font-semibold text-sky-300">
            Voice ready
          </span>
        )}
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
          placeholder={listening ? "Listening…" : "Ask about score, run rate, top scorer…"}
          className="min-w-0 flex-1 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-emerald-500"
        />
        <button
          type="button"
          onClick={handleVoiceToggle}
          disabled={!voiceSupported || loading}
          title={voiceSupported ? (listening ? "Stop listening" : "Ask with voice") : "Voice input unsupported in this browser"}
          aria-label={listening ? "Stop voice input" : "Ask with voice"}
          aria-pressed={listening}
          className={`shrink-0 rounded-xl border px-3 py-2 text-sm font-bold transition disabled:opacity-40 ${
            listening
              ? "animate-pulse border-rose-400 bg-rose-500/25 text-rose-200"
              : "border-slate-700 bg-slate-900 text-slate-200 hover:border-sky-400 hover:text-sky-200"
          }`}
        >
          {listening ? "Stop" : "Mic"}
        </button>
        <button
          type="submit"
          disabled={loading}
          className="shrink-0 rounded-xl bg-sky-500 px-4 py-2 text-sm font-bold text-slate-950 transition hover:bg-sky-400 disabled:opacity-60"
        >
          {loading ? "…" : "Ask"}
        </button>
      </form>

      {listening && (
        <p role="status" className="mt-2 text-xs font-medium text-rose-300">
          Listening… speak your question clearly (e.g. “Who is the top scorer?”).
        </p>
      )}

      {error && (
        <p role="alert" className="mt-3 rounded-xl border border-rose-500/40 bg-rose-950/60 px-3 py-2 text-xs text-rose-200">
          {error}
        </p>
      )}

      {answer && (
        <div className="mt-3 rounded-xl border border-sky-500/30 bg-sky-950/30 p-3" aria-live="polite">
          <div className="mb-1 flex items-center justify-between gap-2">
            {lastAsked ? <p className="text-[11px] font-medium text-sky-300">Q: {lastAsked}</p> : <span />}
            {typeof window !== "undefined" && "speechSynthesis" in window && (
              <button
                type="button"
                onClick={speakAnswer}
                className="text-[10px] font-semibold text-sky-300 underline hover:text-white"
              >
                Read aloud
              </button>
            )}
          </div>
          <p className="text-sm text-slate-100">{answer}</p>
        </div>
      )}
    </div>
  );
}
