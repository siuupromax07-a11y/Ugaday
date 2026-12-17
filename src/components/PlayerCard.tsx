import { memo, useState } from 'react';
import { Bot, Check, HelpCircle, Lightbulb, Send, User, X } from 'lucide-react';
import type { GameMode, GamePhase, PlayerView } from '../shared/protocol';

const CARD_BACK_IMAGE = '/src/assets/images/mystery_card_back_1797484905732.jpg';

interface PlayerCardProps {
  player: PlayerView;
  isMe: boolean;
  isTurn: boolean;
  isViewerHost: boolean;
  phase: GamePhase;
  mode: GameMode;
  onSendCustomHint: (targetPlayerId: string, text: string) => void;
  onRemoveBot: (botId: string) => void;
}

export const PlayerCard = memo(function PlayerCard({
  player,
  isMe,
  isTurn,
  isViewerHost,
  phase,
  mode,
  onSendCustomHint,
  onRemoveBot,
}: PlayerCardProps) {
  const [hintOpen, setHintOpen] = useState(false);
  const [hintDraft, setHintDraft] = useState('');
  const [imgFailed, setImgFailed] = useState(false);

  const showSecretCardBack = isMe && !player.guessed && phase === 'PLAYING';
  const showAssignedCharacter =
    Boolean(player.character) && (!isMe || player.guessed || phase === 'GAME_OVER');

  const handleHintSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = hintDraft.trim();
    if (!trimmed) return;
    onSendCustomHint(player.id, trimmed);
    setHintDraft('');
    setHintOpen(false);
  };

  return (
    <div
      className={`relative flex flex-col justify-between rounded-2xl p-4 transition-all duration-200 ${
        isTurn
          ? 'bg-[#173D2E] ring-2 ring-amber-400 shadow-lg shadow-black/30'
          : 'bg-[#0F291F]/90 border border-white/10'
      } ${!player.connected ? 'opacity-65' : ''}`}
    >
      {/* Top player identity row */}
      <div className="flex items-start justify-between gap-2 mb-3">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            {player.isBot && <Bot className="w-3.5 h-3.5 text-amber-300 shrink-0" />}
            <span className="font-display font-semibold text-sm text-white truncate">
              {player.name}
            </span>
            {isMe && (
              <span className="text-xs text-amber-300 font-medium shrink-0">· Вы</span>
            )}
          </div>
          <div className="text-xs text-emerald-100/60 mt-0.5 tabular-nums truncate">
            {player.isHost ? 'Хост' : player.isBot ? 'ИИ-бот' : `Место ${player.seatIndex + 1}`}
            {!player.connected && ' · не в сети'}
            {player.score > 0 && ` · ${player.score} очк.`}
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {isViewerHost && player.isBot && phase === 'LOBBY' && (
            <button
              type="button"
              onClick={() => onRemoveBot(player.id)}
              aria-label={`Убрать ${player.name}`}
              className="p-1 rounded-lg text-emerald-100/60 hover:text-white hover:bg-white/10 transition-colors"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          {isTurn && phase === 'PLAYING' && (
            <span className="text-xs font-semibold text-amber-300 whitespace-nowrap">
              Ход
            </span>
          )}
          {player.guessed && (
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-300 whitespace-nowrap">
              <Check className="w-3.5 h-3.5" />
              #{player.guessRank ?? 1}
            </span>
          )}
        </div>
      </div>

      {/* Forehead Character Card Slot */}
      {phase === 'LOBBY' && (
        <div className="rounded-xl bg-black/25 border border-white/5 px-3 py-4 text-center text-xs text-emerald-100/60">
          Ожидание начала раунда
        </div>
      )}

      {phase === 'ASSIGNING' && (
        <div className="rounded-xl bg-black/25 border border-white/5 px-3 py-4 text-center text-xs">
          {player.hasAssignedTarget ? (
            <span className="text-emerald-300 font-medium inline-flex items-center gap-1.5">
              <Check className="w-3.5 h-3.5" />
              Загадал(а) соседу
            </span>
          ) : (
            <span className="text-amber-200/80">Придумывает персонажа...</span>
          )}
        </div>
      )}

      {(phase === 'PLAYING' || phase === 'GAME_OVER') && showSecretCardBack && (
        <div className="relative overflow-hidden rounded-xl border border-amber-400/35 bg-[#08241A] min-h-[108px] flex items-center justify-center p-3 text-center">
          {!imgFailed ? (
            <img
              src={CARD_BACK_IMAGE}
              alt="Скрытая карта персонажа"
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="absolute inset-0 w-full h-full object-cover opacity-35 pointer-events-none"
            />
          ) : null}
          <div className="relative z-10 flex flex-col items-center gap-1.5">
            <HelpCircle className="w-6 h-6 text-amber-300" />
            <div className="font-display font-bold text-sm text-amber-100">
              Ваш персонаж скрыт
            </div>
            <div className="text-xs text-emerald-100/75">
              Задавайте вопросы, чтобы угадать
            </div>
          </div>
        </div>
      )}

      {(phase === 'PLAYING' || phase === 'GAME_OVER') && showAssignedCharacter && (
        <div
          className={`rounded-xl px-3.5 py-3 shadow-sm ${
            player.guessed
              ? 'bg-emerald-50 text-emerald-950 ring-1 ring-emerald-400/50'
              : 'bg-[#FAF8F5] text-zinc-900'
          }`}
        >
          <div className="flex items-center justify-between gap-2 text-[11px] text-zinc-500 mb-1">
            <span className="truncate">
              {player.characterCategory || player.assignedBy || 'Персонаж'}
            </span>
            <span className="tabular-nums shrink-0">
              Вопр: {player.questionsAsked}
            </span>
          </div>
          <div className="font-display font-bold text-base leading-snug break-words">
            {player.character}
          </div>
        </div>
      )}

      {(phase === 'PLAYING' || phase === 'GAME_OVER') && !showSecretCardBack && !showAssignedCharacter && (
        <div className="rounded-xl bg-black/25 px-3 py-4 text-center text-xs text-emerald-100/50 inline-flex items-center justify-center gap-1.5">
          <User className="w-3.5 h-3.5" />
          <span>Без карты</span>
        </div>
      )}

      {/* Optional friend hint action */}
      {phase === 'PLAYING' && !isMe && !player.guessed && mode === 'friends' && (
        <div className="mt-2.5">
          {!hintOpen ? (
            <button
              type="button"
              onClick={() => setHintOpen(true)}
              className="w-full py-1.5 px-2.5 rounded-lg text-xs font-medium text-emerald-100/80 hover:text-white hover:bg-white/10 transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
            >
              <Lightbulb className="w-3.5 h-3.5 text-amber-300" />
              <span>Дать подсказку</span>
            </button>
          ) : (
            <form onSubmit={handleHintSubmit} className="flex items-center gap-1.5">
              <input
                type="text"
                value={hintDraft}
                onChange={(e) => setHintDraft(e.target.value)}
                placeholder="Намёк без имени..."
                maxLength={140}
                className="flex-1 min-w-0 rounded-lg bg-black/35 border border-white/15 px-2.5 py-1.5 text-xs text-white placeholder:text-emerald-100/40 focus:outline-none focus:ring-1 focus:ring-amber-400"
              />
              <button
                type="submit"
                aria-label="Отправить подсказку"
                className="p-1.5 rounded-lg bg-amber-400 text-zinc-950 hover:bg-amber-300 transition-colors shrink-0"
              >
                <Send className="w-3.5 h-3.5" />
              </button>
            </form>
          )}
        </div>
      )}
    </div>
  );
});
