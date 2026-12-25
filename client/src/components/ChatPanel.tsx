import { useState, type FormEvent } from "react";
import { api, ApiError } from "../api/client";
import type { ChatMessageDTO } from "../types";

interface Props {
  matchId: string;
  messages: ChatMessageDTO[];
  token: string | null;
  loading: boolean;
  onRequireAuth: () => void;
}

export function ChatPanel({ matchId, messages, token, loading, onRequireAuth }: Props) {
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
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
    <div className="flex flex-col rounded-2xl border border-slate-800 bg-[#0d1929] p-4">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-sm font-bold uppercase tracking-wider text-slate-200">Fan Chat</h2>
        <span className="text-[11px] text-slate-400">5 msgs / 10 s · Moderated</span>
      </div>

      <div className="mb-3 h-64 overflow-y-auto rounded-xl border border-slate-800/80 bg-slate-900/50 p-3">
        {loading && messages.length === 0 ? (
          <p className="text-xs text-slate-500">Loading chat…</p>
        ) : messages.length === 0 ? (
          <p className="text-xs text-slate-500">No messages yet. Say hello to fellow fans!</p>
        ) : (
          <ul className="space-y-2" aria-label="Live chat messages">
            {messages.map((m) => (
              <li key={m.id} className="text-sm">
                <span className="font-semibold text-emerald-400">{m.userName}: </span>
                <span className="break-words text-slate-200">{m.text}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {error && (
        <p role="alert" className="mb-2 rounded-lg border border-rose-500/40 bg-rose-950/60 px-3 py-1.5 text-xs text-rose-200">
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
          placeholder={token ? "Write a message…" : "Sign in to join live chat"}
          className="min-w-0 flex-1 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-emerald-500"
        />
        <button
          type="submit"
          disabled={sending}
          className="shrink-0 rounded-xl bg-emerald-500 px-4 py-2 text-sm font-bold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-60"
        >
          {sending ? "…" : token ? "Send" : "Sign in"}
        </button>
      </form>
    </div>
  );
}
