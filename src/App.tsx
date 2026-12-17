import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  Check,
  Copy,
  HelpCircle,
  Lightbulb,
  RotateCcw,
  Send,
  Sparkles,
  Trophy,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  CATEGORIES,
  MAX_PLAYERS,
  QUICK_QUESTIONS,
  type CategoryId,
  type GameMode,
  type VoteOption,
} from './shared/protocol';
import { useGameSocket } from './hooks/useGameSocket';
import { TurnTimer } from './components/TurnTimer';
import { PlayerCard } from './components/PlayerCard';
import { ChatPanel } from './components/ChatPanel';
import { CloudflareModal } from './components/CloudflareModal';
import { RulesModal } from './components/RulesModal';
import { soundFX } from './utils/sound';

const TABLE_FELT_IMAGE = '/src/assets/images/game_table_felt_1797484905259.jpg';
const CARD_BACK_IMAGE = '/src/assets/images/mystery_card_back_1797484905732.jpg';

const FRIEND_IDEAS = [
  'Шерлок Холмс',
  'Илон Маск',
  'Дарт Вейдер',
  'Шрек',
  'Клеопатра',
  'Человек-паук',
];

function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 5; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

export default function App() {
  const {
    status,
    connectionError,
    playerId,
    roomState,
    serverTimeOffset,
    toasts,
    connectAndJoin,
    leaveRoom,
    send,
    pushToast,
    clearConnectionError,
  } = useGameSocket();

  const [playerName, setPlayerName] = useState(() => {
    return localStorage.getItem('ktoya_player_name') || '';
  });
  const [roomCodeInput, setRoomCodeInput] = useState(() => {
    const param = new URLSearchParams(window.location.search).get('room');
    return param ? param.toUpperCase().slice(0, 12) : generateRoomCode();
  });
  const [selectedMode, setSelectedMode] = useState<GameMode>('ai');
  const [selectedCategory, setSelectedCategory] = useState<CategoryId>('mix');
  const [selectedDuration, setSelectedDuration] = useState<number>(45);

  const [workerUrl, setWorkerUrl] = useState(() => {
    return localStorage.getItem('ktoya_worker_url') || '';
  });
  const [cfModalOpen, setCfModalOpen] = useState(false);
  const [rulesModalOpen, setRulesModalOpen] = useState(false);
  const [muted, setMuted] = useState(false);

  // In-game inputs
  const [assignmentDraft, setAssignmentDraft] = useState('');
  const [questionDraft, setQuestionDraft] = useState('');
  const [guessDraft, setGuessDraft] = useState('');
  const [copiedLink, setCopiedLink] = useState(false);
  const [inviteBarOpen, setInviteBarOpen] = useState(false);
  const [feltImgFailed, setFeltImgFailed] = useState(false);
  const [cardImgFailed, setCardImgFailed] = useState(false);

  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const modesSectionRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (roomState?.roomCode) {
      const url = new URL(window.location.href);
      if (url.searchParams.get('room') !== roomState.roomCode) {
        url.searchParams.set('room', roomState.roomCode);
        window.history.replaceState({}, '', url.toString());
      }
    }
  }, [roomState?.roomCode]);

  const handleSaveWorkerUrl = (url: string) => {
    setWorkerUrl(url);
    if (url) localStorage.setItem('ktoya_worker_url', url);
    else localStorage.removeItem('ktoya_worker_url');
  };

  const handleJoinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = playerName.trim();
    const cleanCode = roomCodeInput.trim().toUpperCase();
    if (!cleanName) {
      pushToast('error', 'Введите ваше имя перед входом.');
      nameInputRef.current?.focus();
      return;
    }
    if (!cleanCode) {
      pushToast('error', 'Укажите код комнаты.');
      return;
    }
    localStorage.setItem('ktoya_player_name', cleanName);
    connectAndJoin({
      roomCode: cleanCode,
      playerName: cleanName,
      mode: selectedMode,
      category: selectedCategory,
      turnDurationSec: selectedDuration,
      workerUrl,
    });
  };

  const handleQuickCreateRoom = () => {
    const fresh = generateRoomCode();
    setRoomCodeInput(fresh);
    nameInputRef.current?.focus();
  };

  const handleLeaveRoom = () => {
    leaveRoom();
    const url = new URL(window.location.href);
    url.searchParams.delete('room');
    window.history.replaceState({}, '', url.toString());
  };

  const copyTextSafe = (text: string) => {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text).catch(() => {
        const area = document.createElement('textarea');
        area.value = text;
        area.style.position = 'fixed';
        area.style.opacity = '0';
        document.body.appendChild(area);
        area.focus();
        area.select();
        document.execCommand('copy');
        area.remove();
      });
    }
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.focus();
    area.select();
    document.execCommand('copy');
    area.remove();
    return Promise.resolve();
  };

  const getInviteUrl = () => {
    if (!roomState) return window.location.href;
    const url = new URL(window.location.href);
    url.searchParams.set('room', roomState.roomCode);
    return url.toString();
  };

  const handleCopyInvite = () => {
    if (!roomState) return;
    setInviteBarOpen((prev) => !prev);
    void copyTextSafe(getInviteUrl()).then(() => {
      setCopiedLink(true);
      pushToast('success', `Код комнаты ${roomState.roomCode} и ссылка скопированы!`);
      window.setTimeout(() => setCopiedLink(false), 1800);
    });
  };

  const toggleMute = () => {
    const next = !muted;
    soundFX.muted = next;
    setMuted(next);
  };

  const handleSendCustomHint = useCallback(
    (targetPlayerId: string, text: string) => {
      send({ type: 'send_custom_hint', targetPlayerId, text });
    },
    [send]
  );

  const me = useMemo(
    () => roomState?.players.find((p) => p.id === playerId) ?? null,
    [roomState, playerId]
  );

  const isHost = Boolean(me?.isHost);
  const isMyTurn = Boolean(
    roomState &&
      roomState.phase === 'PLAYING' &&
      roomState.currentTurnPlayerId === playerId &&
      !me?.guessed
  );
  const activePlayer = useMemo(
    () =>
      roomState?.players.find((p) => p.id === roomState.currentTurnPlayerId) ??
      null,
    [roomState]
  );

  const sortedLeaderboard = useMemo(() => {
    if (!roomState) return [];
    return [...roomState.players].sort((a, b) => {
      if (a.guessed && !b.guessed) return -1;
      if (!a.guessed && b.guessed) return 1;
      if (a.guessRank && b.guessRank) return a.guessRank - b.guessRank;
      return b.score - a.score;
    });
  }, [roomState]);

  const voteSummary = useMemo(() => {
    const votes = roomState?.activeQuestion?.votes ?? [];
    return {
      yes: votes.filter((v) => v.vote === 'yes').length,
      no: votes.filter((v) => v.vote === 'no').length,
      maybe: votes.filter((v) => v.vote === 'maybe').length,
      myVote: votes.find((v) => v.playerId === playerId)?.vote ?? null,
    };
  }, [roomState?.activeQuestion, playerId]);

  const handleAskSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = questionDraft.trim();
    if (!clean) return;
    soundFX.playQuestion();
    send({ type: 'ask_question', text: clean });
    setQuestionDraft('');
  };

  const handleQuickQuestion = (q: string) => {
    soundFX.playQuestion();
    send({ type: 'ask_question', text: q });
  };

  const handleGuessSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = guessDraft.trim();
    if (!clean) return;
    send({ type: 'submit_guess', guess: clean });
    setGuessDraft('');
  };

  const handleAssignmentSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!roomState?.assignmentTarget) return;
    const clean = assignmentDraft.trim();
    if (clean.length < 2) return;
    send({
      type: 'submit_assignment',
      targetPlayerId: roomState.assignmentTarget.id,
      character: clean,
    });
    setAssignmentDraft('');
  };

  const handleVote = (vote: VoteOption) => {
    if (!roomState?.activeQuestion) return;
    send({
      type: 'vote_question',
      questionId: roomState.activeQuestion.id,
      vote,
    });
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#081C15] text-slate-100">
      {/* Top Bar: Strictly 3 zones */}
      <header className="border-b border-white/10 bg-[#071711]/90 backdrop-blur-md sticky top-0 z-30">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              if (roomState) handleLeaveRoom();
            }}
            className="font-display font-extrabold text-xl tracking-tight text-white whitespace-nowrap shrink-0"
          >
            Кто я?
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-emerald-100/75">
            <button
              type="button"
              onClick={() => setRulesModalOpen(true)}
              className="hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Правила
            </button>
            <button
              type="button"
              onClick={() => {
                if (roomState) setRulesModalOpen(true);
                else modesSectionRef.current?.scrollIntoView({ behavior: 'smooth' });
              }}
              className="hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Режимы игры
            </button>
            <button
              type="button"
              onClick={() => setCfModalOpen(true)}
              className="hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Cloudflare Workers
            </button>
          </nav>

          <div className="shrink-0">
            {roomState ? (
              <button
                type="button"
                onClick={handleLeaveRoom}
                className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-sm font-semibold text-white transition-colors whitespace-nowrap shrink-0"
              >
                Покинуть стол
              </button>
            ) : (
              <button
                type="button"
                onClick={handleQuickCreateRoom}
                className="px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-sm font-semibold text-zinc-950 transition-colors whitespace-nowrap shrink-0"
              >
                Новая комната
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Toasts */}
      {toasts.length > 0 && (
        <div className="fixed bottom-5 right-5 z-50 flex flex-col gap-2 max-w-sm pointer-events-none">
          {toasts.map((t) => (
            <div
              key={t.id}
              className={`pointer-events-auto rounded-xl px-4 py-3 text-sm font-medium shadow-xl border ${
                t.tone === 'error'
                  ? 'bg-rose-950/95 border-rose-500/40 text-rose-100'
                  : t.tone === 'success'
                    ? 'bg-emerald-950/95 border-emerald-400/40 text-emerald-100'
                    : 'bg-[#0F291F]/95 border-white/15 text-white'
              }`}
            >
              {t.message}
            </div>
          ))}
        </div>
      )}

      {/* LANDING / JOIN LOBBY */}
      {!roomState && (
        <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-8 lg:py-12">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
            {/* Left column: Join / Create Form */}
            <section className="lg:col-span-5 rounded-3xl bg-[#0D231B] border border-white/10 p-6 sm:p-8 flex flex-col justify-between shadow-2xl">
              <div>
                <h1 className="font-display font-extrabold text-3xl sm:text-4xl text-white tracking-tight leading-tight text-balance mb-3">
                  Угадай своего персонажа за столом
                </h1>
                <p className="text-sm sm:text-base text-emerald-100/75 leading-relaxed mb-6">
                  Комнаты до 10 игроков в реальном времени. Задавайте вопросы на «Да» и «Нет» под таймер, берите подсказки и соревнуйтесь с друзьями или ИИ.
                </p>

                <form onSubmit={handleJoinSubmit} className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor="player-name"
                        className="block text-xs font-medium text-emerald-100/75 mb-1.5"
                      >
                        Ваше имя
                      </label>
                      <input
                        id="player-name"
                        ref={nameInputRef}
                        type="text"
                        value={playerName}
                        onChange={(e) => setPlayerName(e.target.value)}
                        placeholder="Например, Артём"
                        maxLength={24}
                        className="w-full rounded-xl bg-black/30 border border-white/15 px-3.5 py-2.5 text-sm text-white placeholder:text-emerald-100/35 focus:outline-none focus:ring-2 focus:ring-amber-400"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="room-code"
                        className="block text-xs font-medium text-emerald-100/75 mb-1.5"
                      >
                        Код комнаты
                      </label>
                      <div className="flex items-center gap-1.5">
                        <input
                          id="room-code"
                          type="text"
                          value={roomCodeInput}
                          onChange={(e) =>
                            setRoomCodeInput(e.target.value.toUpperCase())
                          }
                          placeholder="KTO84"
                          maxLength={12}
                          className="w-full min-w-0 font-mono font-bold tracking-wider rounded-xl bg-black/30 border border-white/15 px-3.5 py-2.5 text-sm text-amber-300 placeholder:text-emerald-100/35 focus:outline-none focus:ring-2 focus:ring-amber-400"
                        />
                        <button
                          type="button"
                          onClick={handleQuickCreateRoom}
                          title="Сгенерировать новый код"
                          className="p-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-emerald-100 transition-colors shrink-0"
                        >
                          <RotateCcw className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Mode segmented control */}
                  <div>
                    <span className="block text-xs font-medium text-emerald-100/75 mb-1.5">
                      Кто загадывает персонажей
                    </span>
                    <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-black/35 border border-white/10">
                      <button
                        type="button"
                        onClick={() => setSelectedMode('ai')}
                        className={`py-2 px-3 rounded-lg text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap ${
                          selectedMode === 'ai'
                            ? 'bg-amber-400 text-zinc-950'
                            : 'text-emerald-100/75 hover:text-white'
                        }`}
                      >
                        Загадывает ИИ
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedMode('friends')}
                        className={`py-2 px-3 rounded-lg text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap ${
                          selectedMode === 'friends'
                            ? 'bg-amber-400 text-zinc-950'
                            : 'text-emerald-100/75 hover:text-white'
                        }`}
                      >
                        Участник рядом
                      </button>
                    </div>
                  </div>

                  {/* Category + Turn Timer */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor="category-select"
                        className="block text-xs font-medium text-emerald-100/75 mb-1.5"
                      >
                        Тематика (для ИИ)
                      </label>
                      <select
                        id="category-select"
                        value={selectedCategory}
                        onChange={(e) =>
                          setSelectedCategory(e.target.value as CategoryId)
                        }
                        disabled={selectedMode !== 'ai'}
                        className="w-full rounded-xl bg-black/30 border border-white/15 px-3 py-2.5 text-sm text-white focus:outline-none focus:ring-2 focus:ring-amber-400 disabled:opacity-45"
                      >
                        {CATEGORIES.map((cat) => (
                          <option key={cat.id} value={cat.id} className="bg-[#0D231B]">
                            {cat.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <span className="block text-xs font-medium text-emerald-100/75 mb-1.5">
                        Таймер на ход
                      </span>
                      <div className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-black/35 border border-white/10">
                        {[30, 45, 60, 90].map((sec) => (
                          <button
                            key={sec}
                            type="button"
                            onClick={() => setSelectedDuration(sec)}
                            className={`py-1.5 rounded-lg font-mono text-xs font-semibold tabular-nums transition-colors ${
                              selectedDuration === sec
                                ? 'bg-white text-zinc-950'
                                : 'text-emerald-100/70 hover:text-white'
                            }`}
                          >
                            {sec}с
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {connectionError && (
                    <div className="rounded-xl bg-rose-950/80 border border-rose-500/40 px-3.5 py-3 text-xs text-rose-100 space-y-2">
                      <p className="leading-relaxed">{connectionError}</p>
                      <button
                        type="button"
                        onClick={() => {
                          clearConnectionError();
                          setCfModalOpen(true);
                        }}
                        className="font-semibold text-amber-300 hover:underline underline-offset-4"
                      >
                        Открыть настройки Cloudflare Workers
                      </button>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={status === 'connecting'}
                    className="w-full min-h-[46px] mt-2 px-6 py-3 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 font-display font-bold text-base transition-colors disabled:opacity-60"
                  >
                    {status === 'connecting' ? 'Подключение к комнате...' : 'Войти за стол'}
                  </button>
                </form>
              </div>

              <div className="mt-6 pt-4 border-t border-white/10 flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-100/60">
                <span>
                  Синхронизация:{' '}
                  {workerUrl ? 'Cloudflare Workers' : 'Встроенный WebSocket'}
                </span>
                <button
                  type="button"
                  onClick={() => setCfModalOpen(true)}
                  className="text-amber-300 hover:underline underline-offset-4 font-medium"
                >
                  Настроить Cloudflare Workers
                </button>
              </div>
            </section>

            {/* Right column: Tabletop visual + 3 steps */}
            <section
              ref={modesSectionRef}
              className="lg:col-span-7 flex flex-col gap-6 justify-between"
            >
              <div className="relative flex-1 min-h-[300px] rounded-3xl overflow-hidden border border-[#3E2723] felt-surface p-6 sm:p-8 flex flex-col justify-between shadow-2xl">
                {!feltImgFailed && (
                  <img
                    src={TABLE_FELT_IMAGE}
                    alt="Игровой стол с зелёным сукном"
                    referrerPolicy="no-referrer"
                    onError={() => setFeltImgFailed(true)}
                    className="absolute inset-0 w-full h-full object-cover opacity-55 pointer-events-none"
                  />
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-[#061A13] via-[#061A13]/45 to-transparent pointer-events-none" />

                <div className="relative z-10 flex items-center justify-between text-xs text-emerald-100/80">
                  <span>Стол на 1–10 игроков</span>
                  <span className="font-mono tabular-nums">WebSocket · Real-Time</span>
                </div>

                {/* Preview cards showcase */}
                <div className="relative z-10 my-6 grid grid-cols-3 gap-3 sm:gap-5 items-center max-w-xl mx-auto w-full">
                  <div className="rounded-2xl bg-[#FAF8F5] text-zinc-900 p-3.5 shadow-xl -rotate-2">
                    <div className="text-[11px] text-zinc-500 mb-1">Алина · Кино</div>
                    <div className="font-display font-bold text-sm sm:text-base">
                      Джек Воробей
                    </div>
                  </div>

                  <div className="relative rounded-2xl overflow-hidden border-2 border-amber-400/70 bg-[#08241A] aspect-[3/4] max-h-[168px] w-full flex flex-col items-center justify-center p-3 text-center shadow-2xl">
                    {!cardImgFailed && (
                      <img
                        src={CARD_BACK_IMAGE}
                        alt="Рубашка тайной карты"
                        referrerPolicy="no-referrer"
                        onError={() => setCardImgFailed(true)}
                        className="absolute inset-0 w-full h-full object-cover opacity-45 pointer-events-none"
                      />
                    )}
                    <div className="relative z-10">
                      <HelpCircle className="w-7 h-7 text-amber-300 mx-auto mb-1" />
                      <div className="font-display font-bold text-xs sm:text-sm text-white">
                        Ваша карта
                      </div>
                      <div className="text-[11px] text-amber-200/80">Скрыта от вас</div>
                    </div>
                  </div>

                  <div className="rounded-2xl bg-[#FAF8F5] text-zinc-900 p-3.5 shadow-xl rotate-2">
                    <div className="text-[11px] text-zinc-500 mb-1">Макс · Игры</div>
                    <div className="font-display font-bold text-sm sm:text-base">
                      Геральт из Ривии
                    </div>
                  </div>
                </div>

                <div className="relative z-10 grid grid-cols-1 sm:grid-cols-3 gap-4 pt-4 border-t border-white/10">
                  <div>
                    <div className="font-display font-semibold text-sm text-white mb-1">
                      01. ИИ или друзья
                    </div>
                    <p className="text-xs text-emerald-100/75 leading-relaxed">
                      ИИ раздаст роли сам — или каждый игрок втайне придумает героя для соседа.
                    </p>
                  </div>
                  <div>
                    <div className="font-display font-semibold text-sm text-white mb-1">
                      02. Вопросы на таймере
                    </div>
                    <p className="text-xs text-emerald-100/75 leading-relaxed">
                      Успейте задать вопрос за ход, а стол ответит «Да», «Нет» или «Частично».
                    </p>
                  </div>
                  <div>
                    <div className="font-display font-semibold text-sm text-white mb-1">
                      03. Умные подсказки
                    </div>
                    <p className="text-xs text-emerald-100/75 leading-relaxed">
                      Зашли в тупик? Возьмите подсказку от ИИ-ведущего или от друга за столом.
                    </p>
                  </div>
                </div>
              </div>
            </section>
          </div>
        </main>
      )}

      {/* ACTIVE ROOM WORKSPACE */}
      {roomState && (
        <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-5 flex flex-col gap-4">
          {/* Room Sub-Toolbar: Unboxed metadata with typographic separators */}
          <div className="flex flex-wrap items-center justify-between gap-3 px-1">
            <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm text-emerald-100/80">
              <span className="font-mono font-bold text-amber-300">
                Комната {roomState.roomCode}
              </span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">Раунд {roomState.roundNumber}</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums inline-flex items-center gap-1">
                <Users className="w-3.5 h-3.5" />
                {roomState.players.length}/{MAX_PLAYERS} игроков
              </span>
              <span aria-hidden="true">·</span>
              <span>
                {roomState.mode === 'ai' ? 'Загадывает ИИ' : 'Загадывают друзья'}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCopyInvite}
                className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-medium text-white inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
              >
                {copiedLink ? (
                  <Check className="w-3.5 h-3.5 text-emerald-300" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>Пригласить друзей</span>
              </button>
              <button
                type="button"
                onClick={toggleMute}
                aria-label={muted ? 'Включить звук' : 'Выключить звук'}
                className="p-2 rounded-xl bg-white/10 hover:bg-white/15 text-emerald-100 transition-colors"
              >
                {muted ? (
                  <VolumeX className="w-4 h-4" />
                ) : (
                  <Volume2 className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>

          {inviteBarOpen && (
            <div className="rounded-2xl bg-[#0D231B] border border-amber-400/35 px-4 py-3 flex flex-wrap items-center gap-3">
              <span className="text-xs font-semibold text-amber-300 shrink-0">
                Код: <span className="font-mono text-sm">{roomState.roomCode}</span>
              </span>
              <input
                type="text"
                readOnly
                value={getInviteUrl()}
                onClick={(e) => e.currentTarget.select()}
                className="flex-1 min-w-[200px] rounded-lg bg-black/35 border border-white/15 px-3 py-1.5 font-mono text-xs text-emerald-50"
              />
              <button
                type="button"
                onClick={() => {
                  void copyTextSafe(getInviteUrl()).then(() =>
                    pushToast('success', 'Ссылка скопирована!')
                  );
                }}
                className="px-3 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-zinc-950 text-xs font-bold whitespace-nowrap"
              >
                Копировать ссылку
              </button>
            </div>
          )}

          {/* 2-Column Workspace: Left Tabletop (~68%) + Right Chat (~32%) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 flex-1 min-h-0">
            <section className="lg:col-span-8 flex flex-col gap-4">
              {/* Felt Tabletop Container */}
              <div className="relative rounded-3xl border-2 border-[#3E2723] felt-surface p-4 sm:p-6 shadow-2xl overflow-hidden flex flex-col gap-5">
                {!feltImgFailed && (
                  <img
                    src={TABLE_FELT_IMAGE}
                    alt=""
                    referrerPolicy="no-referrer"
                    onError={() => setFeltImgFailed(true)}
                    className="absolute inset-0 w-full h-full object-cover opacity-20 pointer-events-none"
                  />
                )}

                {/* Phase Banner & Turn Timer */}
                {roomState.phase === 'PLAYING' && (
                  <div className="relative z-10 flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-black/35 border border-white/10 px-4 py-3">
                    <div>
                      <div className="text-xs text-emerald-100/65">Текущий ход</div>
                      <div className="font-display font-bold text-base sm:text-lg text-white">
                        {isMyTurn
                          ? 'Ваш ход — задайте вопрос или назовите себя'
                          : `Ходит ${activePlayer?.name ?? 'игрок'}`}
                      </div>
                    </div>

                    <TurnTimer
                      turnEndsAt={roomState.turnEndsAt}
                      serverTimeOffset={serverTimeOffset}
                      totalDurationSec={roomState.turnDurationSec}
                      isMyTurn={isMyTurn}
                    />
                  </div>
                )}

                {/* LOBBY CONTROLS */}
                {roomState.phase === 'LOBBY' && (
                  <div className="relative z-10 rounded-2xl bg-black/30 border border-white/10 p-4 sm:p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h2 className="font-display font-bold text-lg text-white">
                          Сбор игроков за столом
                        </h2>
                        <p className="text-xs text-emerald-100/70 mt-0.5">
                          Отправьте ссылку друзьям (до 10 человек) или начинайте игру с ИИ-ведущим прямо сейчас.
                        </p>
                      </div>
                      {isHost && (
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={roomState.players.length >= MAX_PLAYERS}
                            onClick={() => send({ type: 'add_bot' })}
                            className="min-h-[42px] px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-sm font-semibold text-white inline-flex items-center gap-1.5 transition-colors disabled:opacity-45 whitespace-nowrap"
                          >
                            <Bot className="w-4 h-4 text-amber-300" />
                            <span>Добавить бота</span>
                          </button>
                          <button
                            type="button"
                            disabled={roomState.aiBusy}
                            onClick={() => send({ type: 'start_game' })}
                            className="min-h-[42px] px-5 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 font-display font-bold text-sm transition-colors disabled:opacity-60 whitespace-nowrap"
                          >
                            {roomState.aiBusy ? 'ИИ раздаёт роли...' : 'Начать игру'}
                          </button>
                        </div>
                      )}
                    </div>

                    {isHost ? (
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-3 border-t border-white/10">
                        <div>
                          <label className="block text-xs text-emerald-100/65 mb-1">
                            Режим
                          </label>
                          <select
                            value={roomState.mode}
                            onChange={(e) =>
                              send({
                                type: 'update_settings',
                                mode: e.target.value as GameMode,
                              })
                            }
                            className="w-full rounded-xl bg-black/40 border border-white/15 px-3 py-2 text-xs sm:text-sm text-white"
                          >
                            <option value="ai" className="bg-[#0D231B]">
                              Загадывает ИИ
                            </option>
                            <option value="friends" className="bg-[#0D231B]">
                              Участник рядом (2+)
                            </option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-xs text-emerald-100/65 mb-1">
                            Категория (ИИ)
                          </label>
                          <select
                            value={roomState.category}
                            disabled={roomState.mode !== 'ai'}
                            onChange={(e) =>
                              send({
                                type: 'update_settings',
                                category: e.target.value as CategoryId,
                              })
                            }
                            className="w-full rounded-xl bg-black/40 border border-white/15 px-3 py-2 text-xs sm:text-sm text-white disabled:opacity-45"
                          >
                            {CATEGORIES.map((c) => (
                              <option key={c.id} value={c.id} className="bg-[#0D231B]">
                                {c.label}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-xs text-emerald-100/65 mb-1">
                            Время на ход
                          </label>
                          <select
                            value={roomState.turnDurationSec}
                            onChange={(e) =>
                              send({
                                type: 'update_settings',
                                turnDurationSec: Number(e.target.value),
                              })
                            }
                            className="w-full rounded-xl bg-black/40 border border-white/15 px-3 py-2 text-xs sm:text-sm text-white"
                          >
                            {[30, 45, 60, 90].map((s) => (
                              <option key={s} value={s} className="bg-[#0D231B]">
                                {s} секунд
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                    ) : (
                      <div className="text-xs text-amber-200/80 pt-2 border-t border-white/10">
                        Ожидаем, пока хост комнаты запустит игру.
                      </div>
                    )}
                  </div>
                )}

                {/* ASSIGNING PHASE (FRIENDS MODE) */}
                {roomState.phase === 'ASSIGNING' && (
                  <div className="relative z-10 rounded-2xl bg-black/40 border border-amber-400/30 p-5 space-y-4">
                    {me?.hasAssignedTarget ? (
                      <div className="text-center py-3">
                        <div className="font-display font-bold text-lg text-emerald-300 mb-1">
                          Персонаж загадан!
                        </div>
                        <p className="text-sm text-emerald-100/75">
                          Ждём остальных участников за столом.
                        </p>
                      </div>
                    ) : (
                      <form onSubmit={handleAssignmentSubmit} className="space-y-3">
                        <div>
                          <div className="text-xs text-amber-300 font-medium mb-1">
                            Тайное задание
                          </div>
                          <h2 className="font-display font-bold text-xl text-white">
                            Придумайте персонажа для соседа:{' '}
                            <span className="text-amber-300">
                              {roomState.assignmentTarget?.name}
                            </span>
                          </h2>
                        </div>

                        <div className="flex flex-col sm:flex-row gap-2">
                          <input
                            type="text"
                            value={assignmentDraft}
                            onChange={(e) => setAssignmentDraft(e.target.value)}
                            placeholder="Например, Гарри Поттер или Бэтмен"
                            maxLength={48}
                            className="flex-1 rounded-xl bg-black/40 border border-white/15 px-4 py-2.5 text-sm text-white placeholder:text-emerald-100/40 focus:outline-none focus:ring-2 focus:ring-amber-400"
                          />
                          <button
                            type="submit"
                            className="min-h-[42px] px-5 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 font-semibold text-sm transition-colors whitespace-nowrap"
                          >
                            Загадать
                          </button>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 pt-1">
                          <span className="text-xs text-emerald-100/55 mr-1">
                            Идеи:
                          </span>
                          {FRIEND_IDEAS.map((idea) => (
                            <button
                              key={idea}
                              type="button"
                              onClick={() => setAssignmentDraft(idea)}
                              className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-xs text-emerald-50 transition-colors"
                            >
                              {idea}
                            </button>
                          ))}
                        </div>
                      </form>
                    )}
                  </div>
                )}

                {/* ACTIVE QUESTION & VOTING STAGE */}
                {roomState.phase === 'PLAYING' && roomState.activeQuestion && (
                  <div className="relative z-10 rounded-2xl bg-[#FAF8F5] text-zinc-900 p-4 sm:p-5 shadow-xl space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-500">
                      <span>
                        Вопрос игрока{' '}
                        <strong className="text-zinc-900">
                          {roomState.activeQuestion.askerName}
                        </strong>
                      </span>
                      <span className="font-mono tabular-nums">
                        Да: {voteSummary.yes} · Нет: {voteSummary.no} · Частично:{' '}
                        {voteSummary.maybe}
                      </span>
                    </div>

                    <p className="font-display font-bold text-lg sm:text-xl text-zinc-950 leading-snug">
                      «{roomState.activeQuestion.text}»
                    </p>

                    {roomState.activeQuestion.aiAnswer && (
                      <div className="rounded-xl bg-emerald-950 text-emerald-50 px-3.5 py-2.5 text-xs sm:text-sm flex flex-wrap items-center gap-2">
                        <Sparkles className="w-4 h-4 text-amber-300 shrink-0" />
                        <span className="font-semibold">ИИ-ведущий:</span>
                        <span className="font-bold text-amber-300">
                          {roomState.activeQuestion.aiAnswer.vote === 'yes'
                            ? 'Да'
                            : roomState.activeQuestion.aiAnswer.vote === 'no'
                              ? 'Нет'
                              : 'Частично'}
                        </span>
                        {roomState.activeQuestion.aiAnswer.note && (
                          <span className="text-emerald-100/80">
                            · {roomState.activeQuestion.aiAnswer.note}
                          </span>
                        )}
                      </div>
                    )}

                    {/* Voting buttons for everyone except the asker */}
                    {roomState.activeQuestion.askerId !== playerId && (
                      <div className="grid grid-cols-3 gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => handleVote('yes')}
                          className={`min-h-[42px] py-2 px-3 rounded-xl text-sm font-bold transition-colors ${
                            voteSummary.myVote === 'yes'
                              ? 'bg-emerald-600 text-white'
                              : 'bg-emerald-100 text-emerald-900 hover:bg-emerald-200'
                          }`}
                        >
                          Да
                        </button>
                        <button
                          type="button"
                          onClick={() => handleVote('no')}
                          className={`min-h-[42px] py-2 px-3 rounded-xl text-sm font-bold transition-colors ${
                            voteSummary.myVote === 'no'
                              ? 'bg-rose-600 text-white'
                              : 'bg-rose-100 text-rose-900 hover:bg-rose-200'
                          }`}
                        >
                          Нет
                        </button>
                        <button
                          type="button"
                          onClick={() => handleVote('maybe')}
                          className={`min-h-[42px] py-2 px-3 rounded-xl text-sm font-bold transition-colors ${
                            voteSummary.myVote === 'maybe'
                              ? 'bg-amber-500 text-zinc-950'
                              : 'bg-amber-100 text-amber-950 hover:bg-amber-200'
                          }`}
                        >
                          Частично
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* PENDING GUESS CONFIRMATION (FRIENDS MODE) */}
                {roomState.phase === 'PLAYING' && roomState.pendingGuess && (
                  <div className="relative z-10 rounded-2xl bg-amber-400 text-zinc-950 p-4 flex flex-wrap items-center justify-between gap-3 shadow-xl">
                    <div>
                      <div className="text-xs font-semibold uppercase tracking-wide opacity-75">
                        Проверка ответа
                      </div>
                      <div className="font-display font-bold text-base sm:text-lg">
                        {roomState.pendingGuess.playerName} называет: «
                        {roomState.pendingGuess.guess}»
                      </div>
                    </div>
                    {roomState.pendingGuess.playerId !== playerId && (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            send({
                              type: 'confirm_guess',
                              playerId: roomState.pendingGuess!.playerId,
                              accepted: true,
                            })
                          }
                          className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-bold inline-flex items-center gap-1.5"
                        >
                          <Check className="w-4 h-4" />
                          <span>Засчитать</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            send({
                              type: 'confirm_guess',
                              playerId: roomState.pendingGuess!.playerId,
                              accepted: false,
                            })
                          }
                          className="px-4 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-white text-sm font-bold inline-flex items-center gap-1.5"
                        >
                          <X className="w-4 h-4" />
                          <span>Мимо</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* 10-SEAT TABLE GRID */}
                {roomState.phase !== 'GAME_OVER' && (
                  <div className="relative z-10 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
                    {roomState.players.map((p) => (
                      <PlayerCard
                        key={p.id}
                        player={p}
                        isMe={p.id === playerId}
                        isTurn={p.id === roomState.currentTurnPlayerId}
                        isViewerHost={isHost}
                        phase={roomState.phase}
                        mode={roomState.mode}
                        onSendCustomHint={handleSendCustomHint}
                        onRemoveBot={(botId) => send({ type: 'remove_bot', botId })}
                      />
                    ))}
                  </div>
                )}

                {/* GAME OVER PODIUM */}
                {roomState.phase === 'GAME_OVER' && (
                  <div className="relative z-10 rounded-2xl bg-black/40 border border-white/15 p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5">
                        <Trophy className="w-6 h-6 text-amber-300" />
                        <h2 className="font-display font-bold text-xl text-white">
                          Итоги раунда {roomState.roundNumber}
                        </h2>
                      </div>
                      {isHost && (
                        <button
                          type="button"
                          onClick={() => send({ type: 'next_round' })}
                          className="min-h-[42px] px-5 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 font-display font-bold text-sm transition-colors whitespace-nowrap"
                        >
                          Следующий раунд
                        </button>
                      )}
                    </div>

                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-sm">
                        <thead>
                          <tr className="border-b border-white/10 text-xs text-emerald-100/60">
                            <th className="py-2 pr-3 font-medium">Игрок</th>
                            <th className="py-2 px-3 font-medium">Персонаж</th>
                            <th className="py-2 px-3 font-medium text-right">Вопросы</th>
                            <th className="py-2 px-3 font-medium text-right">Подсказки</th>
                            <th className="py-2 pl-3 font-medium text-right">Очки</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-white/10">
                          {sortedLeaderboard.map((p, idx) => (
                            <tr key={p.id}>
                              <td className="py-2.5 pr-3 font-semibold text-white">
                                {idx + 1}. {p.name}
                              </td>
                              <td className="py-2.5 px-3 text-amber-200 font-medium">
                                {p.character || '—'}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums text-emerald-100/80">
                                {p.questionsAsked}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums text-emerald-100/80">
                                {p.hintsUsed}
                              </td>
                              <td className="py-2.5 pl-3 text-right font-mono font-bold tabular-nums text-emerald-300">
                                {p.score}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {/* MY HINTS TRAY */}
                {roomState.phase === 'PLAYING' &&
                  me &&
                  (roomState.myHints.length > 0 || !me.guessed) && (
                    <div className="relative z-10 rounded-2xl bg-black/30 border border-white/10 p-4 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-xs sm:text-sm font-semibold text-white">
                          <Lightbulb className="w-4 h-4 text-amber-300" />
                          <span>Ваши личные подсказки</span>
                          <span className="text-emerald-100/55 font-normal tabular-nums">
                            · Использовано {me.hintsUsed}/{me.maxHints}
                          </span>
                        </div>
                        {!me.guessed && (
                          <button
                            type="button"
                            disabled={
                              roomState.aiBusy || me.hintsUsed >= me.maxHints
                            }
                            onClick={() => send({ type: 'request_hint' })}
                            className="px-3.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-amber-200 disabled:opacity-45 transition-colors whitespace-nowrap"
                          >
                            {roomState.aiBusy
                              ? 'Думаем...'
                              : me.hintsUsed >= me.maxHints
                                ? 'Подсказки закончились'
                                : 'Попросить подсказку у ИИ'}
                          </button>
                        )}
                      </div>

                      {roomState.myHints.length > 0 ? (
                        <ul className="space-y-1.5 text-xs sm:text-sm text-emerald-50">
                          {roomState.myHints.map((h) => (
                            <li
                              key={h.id}
                              className="rounded-xl bg-white/[0.06] px-3 py-2 flex items-baseline justify-between gap-3"
                            >
                              <span>{h.text}</span>
                              <span className="text-[11px] text-amber-200/70 shrink-0">
                                {h.from}
                              </span>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="text-xs text-emerald-100/50">
                          Пока нет подсказок. Нажмите кнопку справа, если зашли в тупик.
                        </p>
                      )}
                    </div>
                  )}
              </div>

              {/* ACTIVE TURN ACTION CONSOLE */}
              {roomState.phase === 'PLAYING' && isMyTurn && (
                <div className="rounded-2xl bg-[#0D231B] border border-amber-400/40 p-4 sm:p-5 space-y-4 shadow-xl">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-display font-bold text-sm sm:text-base text-amber-300">
                      Ваш ход — задайте вопрос или попробуйте угадать
                    </span>
                    <button
                      type="button"
                      onClick={() => send({ type: 'end_turn' })}
                      className="px-3.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white transition-colors whitespace-nowrap"
                    >
                      Передать ход
                    </button>
                  </div>

                  {/* Quick question chips */}
                  <div className="flex flex-wrap gap-1.5">
                    {QUICK_QUESTIONS.map((q) => (
                      <button
                        key={q}
                        type="button"
                        onClick={() => handleQuickQuestion(q)}
                        className="px-3 py-1.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.15] text-xs font-medium text-emerald-50 transition-colors"
                      >
                        {q}
                      </button>
                    ))}
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <form onSubmit={handleAskSubmit} className="flex gap-2">
                      <input
                        type="text"
                        value={questionDraft}
                        onChange={(e) => setQuestionDraft(e.target.value)}
                        placeholder="Свой вопрос (на Да/Нет)..."
                        maxLength={180}
                        className="flex-1 min-w-0 rounded-xl bg-black/35 border border-white/15 px-3.5 py-2.5 text-sm text-white placeholder:text-emerald-100/40 focus:outline-none focus:ring-2 focus:ring-amber-400"
                      />
                      <button
                        type="submit"
                        className="min-h-[42px] px-4 py-2 rounded-xl bg-white text-zinc-950 font-semibold text-sm hover:bg-emerald-50 transition-colors inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>Спросить</span>
                      </button>
                    </form>

                    <form onSubmit={handleGuessSubmit} className="flex gap-2">
                      <input
                        type="text"
                        value={guessDraft}
                        onChange={(e) => setGuessDraft(e.target.value)}
                        placeholder="Я думаю, я — ..."
                        maxLength={64}
                        className="flex-1 min-w-0 rounded-xl bg-black/35 border border-emerald-400/35 px-3.5 py-2.5 text-sm text-white placeholder:text-emerald-100/40 focus:outline-none focus:ring-2 focus:ring-emerald-400"
                      />
                      <button
                        type="submit"
                        disabled={roomState.aiBusy}
                        className="min-h-[42px] px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 font-bold text-sm transition-colors disabled:opacity-55 shrink-0 whitespace-nowrap"
                      >
                        Угадать!
                      </button>
                    </form>
                  </div>
                </div>
              )}
            </section>

            {/* Right Sidebar: Real-Time Chat */}
            <div className="lg:col-span-4 lg:h-[calc(100vh-140px)] lg:sticky lg:top-20">
              <ChatPanel
                messages={roomState.chat}
                myPlayerId={playerId}
                onSendChat={(text) => send({ type: 'send_chat', text })}
              />
            </div>
          </div>
        </main>
      )}

      <CloudflareModal
        open={cfModalOpen}
        workerUrl={workerUrl}
        onSaveWorkerUrl={handleSaveWorkerUrl}
        onClose={() => setCfModalOpen(false)}
      />

      <RulesModal
        open={rulesModalOpen}
        onClose={() => setRulesModalOpen(false)}
      />
    </div>
  );
}
