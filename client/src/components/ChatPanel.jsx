import { useEffect, useRef, useState } from "react";
import { api, ApiError } from "../api/client";
import { MessageIcon, SendIcon, ShieldCheckIcon } from "./Icons.jsx";

const AVATAR_TONES = [
  "bg-emerald-500/25 text-emerald-200",
  "bg-sky-500/25 text-sky-200",
  "bg-amber-500/25 text-amber-200",
  "bg-violet-500/25 text-violet-200",
  "bg-rose-500/25 text-rose-200",
];

function avatarTone(name) {
  let sum = 0;
  for (let i = 0; i < (name || "").length; i++) sum += name.charCodeAt(i);
  return AVATAR_TONES[sum % AVATAR_TONES.length];
}

function initials(name) {
  const parts = (name || "?").trim().split(/\s+/);
  return parts.length >= 2 ? (parts[0][0] + parts[1][0]).toUpperCase() : (parts[0] || "?").slice(0, 2).toUpperCase();
}

export function ChatPanel({ matchId, messages, token, loading, onRequireAuth }) {
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState(null);
  const listEndRef = useRef(null);

  useEffect(() => {
    listEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!token) {
      onRequireAuth();
      return;
    }
    const trimmed = text.trim();
    if (!trimmed) return;
    setError(null);
    setSending(true);
    try {
      await api.sendChat(matchId, trimmed, token);
      setText("");
    } catch (err) {
      if (err instanceof ApiError && err.status === 429) {
        setError("Slow down! Max 5 messages every 10 seconds.");
      } else if (err instanceof ApiError && err.status === 422) {
        setError("Message blocked by moderation. Keep it respectful!");
      } else {
        setError(err instanceof ApiError ? err.message : "Failed to send message.");
      }
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="glass-card flex flex-col rounded-2xl p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <MessageIcon className="h-4 w-4 text-emerald-400" />
          <h2 className="font-display text-sm font-bold uppercase tracking-wider text-white">Fan Chat</h2>
        </div>
        <span className="inline-flex items-center gap-1 rounded-full bg-slate-800/80 px-2 py-0.5 text-[10px] font-medium text-slate-400">
          <ShieldCheckIcon className="h-3 w-3 text-emerald-400" />
          5/10s · AI mod
        </span>
      </div>

      <div className="thin-scroll mb-3 h-72 overflow-y-auto rounded-xl border border-slate-800/80 bg-slate-950/45 p-3">
        {loading && messages.length === 0 ? (
          <p className="py-8 text-center text-xs text-slate-500">Loading chat…</p>
        ) : messages.length === 0 ? (
          <p className="py-8 text-center text-xs text-slate-500">No messages yet. Start the banter!</p>
        ) : (
          <ul className="space-y-2.5" aria-label="Live chat messages">
            {messages.map((m) => (
              <li key={m.id} className="flex items-start gap-2.5">
                <span className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${avatarTone(m.userName)}`}>
                  {initials(m.userName)}
                </span>
                <div className="min-w-0 flex-1 rounded-xl rounded-tl-sm bg-slate-900/85 px-3 py-1.5">
                  <p className="text-[11px] font-semibold text-emerald-300">{m.userName}</p>
                  <p className="break-words text-[13px] leading-snug text-slate-200">{m.text}</p>
                </div>
              </li>
            ))}
            <div ref={listEndRef} />
          </ul>
        )}
      </div>

      {error && (
        <p role="alert" className="mb-2 rounded-xl border border-rose-500/40 bg-rose-950/60 px-3 py-1.5 text-xs font-medium text-rose-200">
          {error}
        </p>
      )}

      <form onSubmit={handleSubmit} className="flex gap-2">
        <label htmlFor="chat-input" className="sr-only">
          Chat message
        </label>
        <input
          id="chat-input"
          type="text"
          value={text}
          maxLength={400}
          onChange={(e) => setText(e.target.value)}
          placeholder={token ? "Write a message…" : "Sign in to chat"}
          className="min-w-0 flex-1 rounded-xl border border-slate-700/80 bg-slate-950/70 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 transition focus:border-emerald-500"
        />
        <button
          type="submit"
          disabled={sending}
          aria-label="Send message"
          className="flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-2.5 text-xs font-bold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-60"
        >
          <SendIcon className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">{sending ? "…" : token ? "Send" : "Sign in"}</span>
        </button>
      </form>
    </div>
  );
}
