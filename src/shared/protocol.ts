export const MAX_PLAYERS = 10;
export const DEFAULT_TURN_DURATION_SEC = 45;
export const DEFAULT_MAX_HINTS = 3;

export type GameMode = 'ai' | 'friends';

export type CategoryId =
  | 'mix'
  | 'movies'
  | 'history'
  | 'games_anime'
  | 'music_stars'
  | 'animals_objects';

export type GamePhase = 'LOBBY' | 'ASSIGNING' | 'PLAYING' | 'GAME_OVER';

export type VoteOption = 'yes' | 'no' | 'maybe';

export interface CategoryInfo {
  id: CategoryId;
  label: string;
  description: string;
}

export const CATEGORIES: CategoryInfo[] = [
  { id: 'mix', label: 'Всё подряд', description: 'Кино, история, игры и неожиданные образы' },
  { id: 'movies', label: 'Кино и сериалы', description: 'Культовые герои фильмов, мультфильмов и сериалов' },
  { id: 'history', label: 'Исторические личности', description: 'Учёные, правители, первооткрыватели' },
  { id: 'games_anime', label: 'Игры и аниме', description: 'Персонажи видеоигр, манги и анимации' },
  { id: 'music_stars', label: 'Музыка и звёзды', description: 'Музыканты, артисты и известные персоны' },
  { id: 'animals_objects', label: 'Звери и предметы', description: 'Необычные существа, животные и вещи' },
];

export const QUICK_QUESTIONS: string[] = [
  'Я человек?',
  'Я вымышленный персонаж?',
  'Я существую в реальности?',
  'Я из фильма или сериала?',
  'Я мужчина?',
  'Я живу в наше время?',
  'У меня есть суперспособности?',
  'Я знаменитость?',
];

export interface PlayerView {
  id: string;
  name: string;
  seatIndex: number;
  connected: boolean;
  isHost: boolean;
  isBot?: boolean;
  character: string | null; // Hidden (null) for the viewer themselves until guessed or GAME_OVER
  characterCategory?: string;
  assignedBy?: string;
  guessed: boolean;
  guessRank?: number;
  questionsAsked: number;
  hintsUsed: number;
  maxHints: number;
  score: number;
  hasAssignedTarget: boolean;
}

export interface QuestionVote {
  playerId: string;
  playerName: string;
  vote: VoteOption;
}

export interface ActiveQuestion {
  id: string;
  askerId: string;
  askerName: string;
  text: string;
  createdAt: number;
  votes: QuestionVote[];
  aiAnswer?: {
    vote: VoteOption;
    note?: string;
  };
}

export interface HintEntry {
  id: string;
  text: string;
  from: string;
  timestamp: number;
}

export interface ChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  type: 'chat' | 'question' | 'guess' | 'hint' | 'system';
  text: string;
  timestamp: number;
}

export interface PendingGuessCheck {
  playerId: string;
  playerName: string;
  guess: string;
  createdAt: number;
}

export interface RoomStateView {
  roomCode: string;
  phase: GamePhase;
  mode: GameMode;
  category: CategoryId;
  turnDurationSec: number;
  maxHintsPerPlayer: number;
  roundNumber: number;
  players: PlayerView[];
  currentTurnPlayerId: string | null;
  turnEndsAt: number | null;
  serverTime: number;
  activeQuestion: ActiveQuestion | null;
  pendingGuess: PendingGuessCheck | null;
  myHints: HintEntry[];
  assignmentTarget: { id: string; name: string } | null;
  chat: ChatMessage[];
  aiBusy: boolean;
}

export type ClientMessage =
  | {
      type: 'join_room';
      roomCode: string;
      playerName: string;
      playerId?: string;
      mode?: GameMode;
      category?: CategoryId;
      turnDurationSec?: number;
    }
  | {
      type: 'update_settings';
      mode?: GameMode;
      category?: CategoryId;
      turnDurationSec?: number;
    }
  | { type: 'start_game' }
  | { type: 'submit_assignment'; targetPlayerId: string; character: string }
  | { type: 'ask_question'; text: string }
  | { type: 'vote_question'; questionId: string; vote: VoteOption }
  | { type: 'request_hint' }
  | { type: 'send_custom_hint'; targetPlayerId: string; text: string }
  | { type: 'submit_guess'; guess: string }
  | { type: 'confirm_guess'; playerId: string; accepted: boolean }
  | { type: 'end_turn' }
  | { type: 'send_chat'; text: string }
  | { type: 'next_round' }
  | { type: 'add_bot' }
  | { type: 'remove_bot'; botId: string }
  | { type: 'ping' };

export type ServerMessage =
  | { type: 'joined'; playerId: string; roomCode: string }
  | { type: 'state'; state: RoomStateView }
  | { type: 'error'; message: string }
  | { type: 'toast'; tone: 'info' | 'success' | 'error'; message: string }
  | { type: 'pong'; serverTime: number };
