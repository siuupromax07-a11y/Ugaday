import { memo, useEffect, useRef, useState } from 'react';
import { MessageSquare, Send } from 'lucide-react';
import type { ChatMessage } from '../shared/protocol';

interface ChatPanelProps {
  messages: ChatMessage[];
  myPlayerId: string | null;
  onSendChat: (text: string) => void;
}

function formatTime(ts: number): string {
  const d = new Date(ts);
  return d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
}

export const ChatPanel = memo(function ChatPanel({
  messages,
  myPlayerId,
  onSendChat,
}: ChatPanelProps) {
  const [draft, setDraft] = useState('');
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = listRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages.length]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = draft.trim();
    if (!clean) return;
    onSendChat(clean);
    setDraft('');
  };

  return (
    <aside className="flex flex-col h-full min-h-[420px] lg:min-h-0 rounded-2xl bg-[#0B1D16] border border-white/10 overflow-hidden">
      <div className="flex items-center justify-between px-4 py-3 border-b border-white/10">
        <div className="flex items-center gap-2 font-display font-semibold text-sm text-white">
          <MessageSquare className="w-4 h-4 text-amber-300" />
          <span>Чат и лента хода</span>
        </div>
        <span className="text-xs text-emerald-100/50 tabular-nums">
          {messages.length} сообщ.
        </span>
      </div>

      <div
        ref={listRef}
        className="flex-1 overflow-y-auto px-4 py-3 space-y-2.5 text-sm"
      >
        {messages.length === 0 && (
          <div className="text-center py-8 text-xs text-emerald-100/45">
            Здесь появятся вопросы, ответы и переписка игроков.
          </div>
        )}

        {messages.map((m) => {
          const isMine = m.senderId === myPlayerId;
          if (m.type === 'system') {
            return (
              <div
                key={m.id}
                className="text-xs text-emerald-100/60 py-1 px-2.5 rounded-lg bg-white/[0.03] flex items-baseline justify-between gap-2"
              >
                <span>{m.text}</span>
                <span className="font-mono text-[10px] text-emerald-100/40 tabular-nums shrink-0">
                  {formatTime(m.timestamp)}
                </span>
              </div>
            );
          }

          if (m.type === 'question' || m.type === 'guess' || m.type === 'hint') {
            const label =
              m.type === 'question'
                ? 'Вопрос'
                : m.type === 'guess'
                  ? 'Догадка'
                  : 'Подсказка';
            const labelColor =
              m.type === 'question'
                ? 'text-amber-300'
                : m.type === 'guess'
                  ? 'text-emerald-300'
                  : 'text-sky-300';

            return (
              <div
                key={m.id}
                className="rounded-xl bg-white/[0.05] border border-white/10 px-3 py-2"
              >
                <div className="flex items-center justify-between gap-2 text-xs mb-0.5">
                  <span className="font-medium text-white">
                    {m.senderName}{' '}
                    <span className={`font-normal ${labelColor}`}>· {label}</span>
                  </span>
                  <span className="font-mono text-[10px] text-emerald-100/40 tabular-nums">
                    {formatTime(m.timestamp)}
                  </span>
                </div>
                <p className="text-emerald-50/90 text-xs leading-relaxed break-words">
                  {m.text}
                </p>
              </div>
            );
          }

          return (
            <div
              key={m.id}
              className={`rounded-xl px-3 py-2 ${
                isMine
                  ? 'bg-emerald-800/45 border border-emerald-500/25'
                  : 'bg-white/[0.04]'
              }`}
            >
              <div className="flex items-center justify-between gap-2 text-xs mb-0.5">
                <span className="font-semibold text-amber-200/95">
                  {m.senderName}
                </span>
                <span className="font-mono text-[10px] text-emerald-100/40 tabular-nums">
                  {formatTime(m.timestamp)}
                </span>
              </div>
              <p className="text-white/90 text-sm leading-snug break-words">{m.text}</p>
            </div>
          );
        })}
      </div>

      <form
        onSubmit={handleSubmit}
        className="p-3 border-t border-white/10 bg-black/20 flex items-center gap-2"
      >
        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Написать в чат..."
          maxLength={240}
          className="flex-1 min-w-0 rounded-xl bg-white/[0.07] border border-white/10 px-3.5 py-2.5 text-sm text-white placeholder:text-emerald-100/40 focus:outline-none focus:ring-2 focus:ring-amber-400/70"
        />
        <button
          type="submit"
          aria-label="Отправить сообщение"
          className="min-h-[42px] px-4 py-2 rounded-xl bg-amber-400 text-zinc-950 font-semibold text-sm hover:bg-amber-300 transition-colors inline-flex items-center justify-center shrink-0"
        >
          <Send className="w-4 h-4" />
        </button>
      </form>
    </aside>
  );
});
