import crypto from 'node:crypto';
import type { WebSocket } from 'ws';
import {
  DEFAULT_MAX_HINTS,
  DEFAULT_TURN_DURATION_SEC,
  MAX_PLAYERS,
  type ActiveQuestion,
  type CategoryId,
  type ChatMessage,
  type ClientMessage,
  type GameMode,
  type GamePhase,
  type HintEntry,
  type PendingGuessCheck,
  type PlayerView,
  type RoomStateView,
  type ServerMessage,
  type VoteOption,
} from '../src/shared/protocol.ts';
import {
  answerQuestionWithAI,
  decideBotMoveWithAI,
  generateCharactersWithAI,
  generateHintWithAI,
  verifyGuessWithAI,
} from './ai.ts';

const BOT_NAMES = [
  'Бот Макс',
  'Бот Алиса',
  'Бот Рома',
  'Бот Лера',
  'Бот Тимур',
  'Бот Ника',
  'Бот Денис',
  'Бот Соня',
  'Бот Кирилл',
];

interface InternalPlayer {
  id: string;
  name: string;
  seatIndex: number;
  connected: boolean;
  isHost: boolean;
  isBot?: boolean;
  character: string | null;
  characterCategory?: string;
  assignedBy?: string;
  guessed: boolean;
  guessRank?: number;
  questionsAsked: number;
  hintsUsed: number;
  maxHints: number;
  score: number;
  hasAssignedTarget: boolean;
  hints: HintEntry[];
  askedHistory: string[];
  qaHistory: Array<{ question: string; answer: string }>;
  ws: WebSocket | null;
}

interface InternalRoom {
  roomCode: string;
  phase: GamePhase;
  mode: GameMode;
  category: CategoryId;
  turnDurationSec: number;
  maxHintsPerPlayer: number;
  roundNumber: number;
  players: InternalPlayer[];
  currentTurnPlayerId: string | null;
  turnEndsAt: number | null;
  turnTimer: NodeJS.Timeout | null;
  botTimer: NodeJS.Timeout | null;
  activeQuestion: ActiveQuestion | null;
  pendingGuess: PendingGuessCheck | null;
  chat: ChatMessage[];
  usedCharacters: string[];
  aiBusy: boolean;
  lastActivityAt: number;
}

const rooms = new Map<string, InternalRoom>();

// Cleanup inactive empty rooms every 5 minutes
setInterval(() => {
  const now = Date.now();
  for (const [code, room] of rooms.entries()) {
    const anyHumanConnected = room.players.some((p) => !p.isBot && p.connected);
    if (!anyHumanConnected && now - room.lastActivityAt > 15 * 60 * 1000) {
      if (room.turnTimer) clearTimeout(room.turnTimer);
      if (room.botTimer) clearTimeout(room.botTimer);
      rooms.delete(code);
    }
  }
}, 5 * 60 * 1000);

function makeId(): string {
  return crypto.randomBytes(6).toString('hex');
}

function sendToSocket(ws: WebSocket | null, msg: ServerMessage): void {
  if (ws && ws.readyState === 1) {
    ws.send(JSON.stringify(msg));
  }
}

function pushChat(
  room: InternalRoom,
  entry: Omit<ChatMessage, 'id' | 'timestamp'>
): void {
  room.chat.push({
    ...entry,
    id: makeId(),
    timestamp: Date.now(),
  });
  if (room.chat.length > 100) {
    room.chat = room.chat.slice(-100);
  }
}

function getAssignmentTarget(
  room: InternalRoom,
  playerId: string
): { id: string; name: string } | null {
  if (room.phase !== 'ASSIGNING' || room.mode !== 'friends' || room.players.length < 2) {
    return null;
  }
  const idx = room.players.findIndex((p) => p.id === playerId);
  if (idx === -1) return null;
  const target = room.players[(idx + 1) % room.players.length];
  return { id: target.id, name: target.name };
}

function buildStateForViewer(room: InternalRoom, viewerId: string): RoomStateView {
  const viewer = room.players.find((p) => p.id === viewerId);
  const players: PlayerView[] = room.players.map((p) => {
    const hideCharacter =
      p.id === viewerId && !p.guessed && room.phase !== 'GAME_OVER';
    return {
      id: p.id,
      name: p.name,
      seatIndex: p.seatIndex,
      connected: p.connected,
      isHost: p.isHost,
      isBot: p.isBot,
      character: hideCharacter ? null : p.character,
      characterCategory: hideCharacter ? undefined : p.characterCategory,
      assignedBy: hideCharacter ? undefined : p.assignedBy,
      guessed: p.guessed,
      guessRank: p.guessRank,
      questionsAsked: p.questionsAsked,
      hintsUsed: p.hintsUsed,
      maxHints: p.maxHints,
      score: p.score,
      hasAssignedTarget: p.hasAssignedTarget,
    };
  });

  return {
    roomCode: room.roomCode,
    phase: room.phase,
    mode: room.mode,
    category: room.category,
    turnDurationSec: room.turnDurationSec,
    maxHintsPerPlayer: room.maxHintsPerPlayer,
    roundNumber: room.roundNumber,
    players,
    currentTurnPlayerId: room.currentTurnPlayerId,
    turnEndsAt: room.turnEndsAt,
    serverTime: Date.now(),
    activeQuestion: room.activeQuestion,
    pendingGuess: room.pendingGuess,
    myHints: viewer ? viewer.hints : [],
    assignmentTarget: getAssignmentTarget(room, viewerId),
    chat: room.chat,
    aiBusy: room.aiBusy,
  };
}

function broadcastState(room: InternalRoom): void {
  room.lastActivityAt = Date.now();
  for (const p of room.players) {
    if (p.ws && p.ws.readyState === 1) {
      sendToSocket(p.ws, {
        type: 'state',
        state: buildStateForViewer(room, p.id),
      });
    }
  }
}

function broadcastToast(
  room: InternalRoom,
  tone: 'info' | 'success' | 'error',
  message: string
): void {
  for (const p of room.players) {
    sendToSocket(p.ws, { type: 'toast', tone, message });
  }
}

function scheduleTurnTimer(room: InternalRoom): void {
  if (room.turnTimer) {
    clearTimeout(room.turnTimer);
    room.turnTimer = null;
  }
  if (room.phase !== 'PLAYING' || !room.currentTurnPlayerId) {
    room.turnEndsAt = null;
    return;
  }
  room.turnEndsAt = Date.now() + room.turnDurationSec * 1000;
  const activeId = room.currentTurnPlayerId;
  room.turnTimer = setTimeout(() => {
    if (room.phase === 'PLAYING' && room.currentTurnPlayerId === activeId) {
      const activePlayer = room.players.find((p) => p.id === activeId);
      pushChat(room, {
        senderId: 'system',
        senderName: 'Таймер',
        type: 'system',
        text: `Время хода игрока ${activePlayer?.name ?? ''} вышло.`,
      });
      advanceTurn(room);
    }
  }, room.turnDurationSec * 1000);
}

function scheduleBotTurn(room: InternalRoom): void {
  if (room.botTimer) {
    clearTimeout(room.botTimer);
    room.botTimer = null;
  }
  if (room.phase !== 'PLAYING' || !room.currentTurnPlayerId) return;
  const bot = room.players.find((p) => p.id === room.currentTurnPlayerId);
  if (!bot || !bot.isBot || bot.guessed || !bot.character) return;

  const botId = bot.id;
  room.botTimer = setTimeout(async () => {
    if (room.phase !== 'PLAYING' || room.currentTurnPlayerId !== botId || bot.guessed || !bot.character) {
      return;
    }
    try {
      const move = await decideBotMoveWithAI(
        bot.qaHistory,
        bot.hints.map((h) => h.text),
        bot.questionsAsked
      );
      if (room.phase !== 'PLAYING' || room.currentTurnPlayerId !== botId) return;

      if (move.action === 'guess') {
        const check = await verifyGuessWithAI(bot.character, move.text);
        if (room.phase !== 'PLAYING' || room.currentTurnPlayerId !== botId) return;
        if (check.matched) {
          markPlayerGuessed(room, bot, check.explanation);
          return;
        }
        pushChat(room, {
          senderId: bot.id,
          senderName: bot.name,
          type: 'guess',
          text: `${bot.name} предположил(а): «${move.text}» — мимо.`,
        });
        broadcastState(room);
        room.botTimer = setTimeout(() => {
          if (room.phase === 'PLAYING' && room.currentTurnPlayerId === botId) {
            advanceTurn(room);
          }
        }, 1200);
        return;
      }

      bot.questionsAsked += 1;
      bot.askedHistory.push(move.text);
      const q: ActiveQuestion = {
        id: makeId(),
        askerId: bot.id,
        askerName: bot.name,
        text: move.text,
        createdAt: Date.now(),
        votes: [],
      };
      room.activeQuestion = q;
      pushChat(room, {
        senderId: bot.id,
        senderName: bot.name,
        type: 'question',
        text: move.text,
      });
      broadcastState(room);

      const ans = await answerQuestionWithAI(bot.character, move.text);
      if (room.phase !== 'PLAYING' || room.currentTurnPlayerId !== botId) return;
      if (room.activeQuestion?.id === q.id) {
        room.activeQuestion.aiAnswer = ans;
      }
      const label = ans.vote === 'yes' ? 'Да' : ans.vote === 'no' ? 'Нет' : 'Частично';
      bot.qaHistory.push({ question: move.text, answer: label });
      broadcastState(room);

      room.botTimer = setTimeout(() => {
        if (room.phase === 'PLAYING' && room.currentTurnPlayerId === botId) {
          advanceTurn(room);
        }
      }, 1800);
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Бот пропустил ход из-за ошибки ИИ.';
      broadcastToast(room, 'error', errMsg);
      if (room.phase === 'PLAYING' && room.currentTurnPlayerId === botId) {
        advanceTurn(room);
      }
    }
  }, 1300);
}

function advanceTurn(room: InternalRoom): void {
  if (room.botTimer) {
    clearTimeout(room.botTimer);
    room.botTimer = null;
  }
  const unguessed = room.players.filter((p) => !p.guessed);
  if (unguessed.length === 0) {
    finishRound(room);
    return;
  }

  room.activeQuestion = null;
  room.pendingGuess = null;

  const currentIdx = room.players.findIndex(
    (p) => p.id === room.currentTurnPlayerId
  );
  let nextPlayer: InternalPlayer | null = null;
  for (let offset = 1; offset <= room.players.length; offset++) {
    const candidate =
      room.players[(Math.max(currentIdx, 0) + offset) % room.players.length];
    if (!candidate.guessed) {
      nextPlayer = candidate;
      break;
    }
  }

  room.currentTurnPlayerId = nextPlayer ? nextPlayer.id : unguessed[0].id;
  scheduleTurnTimer(room);
  broadcastState(room);
  scheduleBotTurn(room);
}

function finishRound(room: InternalRoom): void {
  if (room.turnTimer) {
    clearTimeout(room.turnTimer);
    room.turnTimer = null;
  }
  if (room.botTimer) {
    clearTimeout(room.botTimer);
    room.botTimer = null;
  }
  room.phase = 'GAME_OVER';
  room.currentTurnPlayerId = null;
  room.turnEndsAt = null;
  room.activeQuestion = null;
  room.pendingGuess = null;
  pushChat(room, {
    senderId: 'system',
    senderName: 'Игра',
    type: 'system',
    text: `Раунд ${room.roundNumber} завершён! Все карты раскрыты.`,
  });
  broadcastState(room);
}

function startPlayingPhase(room: InternalRoom): void {
  room.phase = 'PLAYING';
  room.activeQuestion = null;
  room.pendingGuess = null;
  const first = room.players.find((p) => !p.guessed) ?? room.players[0];
  room.currentTurnPlayerId = first ? first.id : null;
  scheduleTurnTimer(room);
  pushChat(room, {
    senderId: 'system',
    senderName: 'Игра',
    type: 'system',
    text: `Раунд ${room.roundNumber} начался! Первым ходит ${first?.name ?? 'игрок'}.`,
  });
  broadcastState(room);
  scheduleBotTurn(room);
}

function markPlayerGuessed(
  room: InternalRoom,
  player: InternalPlayer,
  reasonText: string
): void {
  const rank = room.players.filter((p) => p.guessed).length + 1;
  player.guessed = true;
  player.guessRank = rank;
  const earned = Math.max(
    15,
    120 - (rank - 1) * 10 - player.questionsAsked * 4 - player.hintsUsed * 15
  );
  player.score += earned;

  pushChat(room, {
    senderId: player.id,
    senderName: player.name,
    type: 'guess',
    text: `${player.name} угадал своего персонажа — «${player.character}»! (+${earned} очков, место #${rank}). ${reasonText}`,
  });
  broadcastToast(
    room,
    'success',
    `${player.name} угадал(а): ${player.character}!`
  );

  const remaining = room.players.filter((p) => !p.guessed);
  if (remaining.length === 0) {
    finishRound(room);
  } else if (room.currentTurnPlayerId === player.id) {
    advanceTurn(room);
  } else {
    broadcastState(room);
  }
}

export function attachSocketToEngine(ws: WebSocket): void {
  let boundRoomCode: string | null = null;
  let boundPlayerId: string | null = null;

  ws.on('message', async (raw) => {
    let msg: ClientMessage;
    try {
      msg = JSON.parse(raw.toString()) as ClientMessage;
    } catch {
      sendToSocket(ws, { type: 'error', message: 'Некорректный формат сообщения.' });
      return;
    }

    if (msg.type === 'ping') {
      sendToSocket(ws, { type: 'pong', serverTime: Date.now() });
      return;
    }

    if (msg.type === 'join_room') {
      const cleanCode = (msg.roomCode || '')
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9_-]/g, '')
        .slice(0, 12);
      const cleanName = (msg.playerName || '').trim().slice(0, 24);
      if (!cleanCode || !cleanName) {
        sendToSocket(ws, {
          type: 'error',
          message: 'Введите имя и код комнаты.',
        });
        return;
      }

      let room = rooms.get(cleanCode);
      if (!room) {
        room = {
          roomCode: cleanCode,
          phase: 'LOBBY',
          mode: msg.mode ?? 'ai',
          category: msg.category ?? 'mix',
          turnDurationSec: msg.turnDurationSec ?? DEFAULT_TURN_DURATION_SEC,
          maxHintsPerPlayer: DEFAULT_MAX_HINTS,
          roundNumber: 1,
          players: [],
          currentTurnPlayerId: null,
          turnEndsAt: null,
          turnTimer: null,
          botTimer: null,
          activeQuestion: null,
          pendingGuess: null,
          chat: [],
          usedCharacters: [],
          aiBusy: false,
          lastActivityAt: Date.now(),
        };
        rooms.set(cleanCode, room);
      }

      // Check reconnection by playerId
      let player = msg.playerId
        ? room.players.find((p) => p.id === msg.playerId)
        : undefined;

      if (!player && room.phase !== 'LOBBY' && !room.players.some((p) => !p.isBot && p.connected)) {
        if (room.turnTimer) {
          clearTimeout(room.turnTimer);
          room.turnTimer = null;
        }
        if (room.botTimer) {
          clearTimeout(room.botTimer);
          room.botTimer = null;
        }
        room.phase = 'LOBBY';
        room.players = [];
        room.currentTurnPlayerId = null;
        room.turnEndsAt = null;
        room.activeQuestion = null;
        room.pendingGuess = null;
        room.chat = [];
      }

      if (player) {
        player.connected = true;
        player.name = cleanName;
        player.ws = ws;
      } else {
        if (room.players.length >= MAX_PLAYERS) {
          sendToSocket(ws, {
            type: 'error',
            message: `Комната ${cleanCode} заполнена (максимум ${MAX_PLAYERS} игроков).`,
          });
          return;
        }
        if (room.phase !== 'LOBBY') {
          sendToSocket(ws, {
            type: 'error',
            message: 'Игра в этой комнате уже идёт. Подождите окончания раунда.',
          });
          return;
        }
        const isFirst = room.players.length === 0;
        player = {
          id: makeId(),
          name: cleanName,
          seatIndex: room.players.length,
          connected: true,
          isHost: isFirst,
          isBot: false,
          character: null,
          guessed: false,
          questionsAsked: 0,
          hintsUsed: 0,
          maxHints: room.maxHintsPerPlayer,
          score: 0,
          hasAssignedTarget: false,
          hints: [],
          askedHistory: [],
          qaHistory: [],
          ws,
        };
        room.players.push(player);
        pushChat(room, {
          senderId: 'system',
          senderName: 'Лобби',
          type: 'system',
          text: `${player.name} присоединился к столу.`,
        });
      }

      boundRoomCode = cleanCode;
      boundPlayerId = player.id;
      sendToSocket(ws, {
        type: 'joined',
        playerId: player.id,
        roomCode: cleanCode,
      });
      broadcastState(room);
      return;
    }

    if (!boundRoomCode || !boundPlayerId) {
      sendToSocket(ws, { type: 'error', message: 'Сначала войдите в комнату.' });
      return;
    }

    const room = rooms.get(boundRoomCode);
    if (!room) {
      sendToSocket(ws, { type: 'error', message: 'Комната не найдена.' });
      return;
    }
    const actor = room.players.find((p) => p.id === boundPlayerId);
    if (!actor) {
      sendToSocket(ws, { type: 'error', message: 'Игрок не найден в комнате.' });
      return;
    }

    switch (msg.type) {
      case 'update_settings': {
        if (!actor.isHost || room.phase !== 'LOBBY') return;
        if (msg.mode) room.mode = msg.mode;
        if (msg.category) room.category = msg.category;
        if (
          msg.turnDurationSec &&
          [30, 45, 60, 90].includes(msg.turnDurationSec)
        ) {
          room.turnDurationSec = msg.turnDurationSec;
        }
        broadcastState(room);
        break;
      }

      case 'start_game': {
        if (!actor.isHost || room.phase !== 'LOBBY') return;
        if (room.mode === 'friends' && room.players.length < 2) {
          sendToSocket(ws, {
            type: 'error',
            message:
              'Для режима «Загадывает участник рядом» нужно минимум 2 игрока (или выберите «Загадывает ИИ»).',
          });
          return;
        }

        // Reset round state
        for (const p of room.players) {
          p.character = null;
          p.characterCategory = undefined;
          p.assignedBy = undefined;
          p.guessed = false;
          p.guessRank = undefined;
          p.questionsAsked = 0;
          p.hintsUsed = 0;
          p.maxHints = room.maxHintsPerPlayer;
          p.hasAssignedTarget = false;
          p.hints = [];
          p.askedHistory = [];
          p.qaHistory = [];
        }

        if (room.mode === 'friends') {
          room.phase = 'ASSIGNING';
          const bots = room.players.filter((p) => p.isBot);
          if (bots.length > 0) {
            try {
              const botChars = await generateCharactersWithAI(
                bots.length,
                room.category,
                room.usedCharacters
              );
              bots.forEach((bot, idx) => {
                const targetInfo = getAssignmentTarget(room, bot.id);
                const targetPlayer = targetInfo
                  ? room.players.find((pl) => pl.id === targetInfo.id)
                  : undefined;
                if (targetPlayer) {
                  const pick = botChars[idx % botChars.length];
                  targetPlayer.character = pick.name;
                  targetPlayer.characterCategory = pick.tag;
                  targetPlayer.assignedBy = bot.name;
                  room.usedCharacters.push(pick.name);
                }
                bot.hasAssignedTarget = true;
              });
            } catch (err) {
              room.phase = 'LOBBY';
              const errMsg =
                err instanceof Error ? err.message : 'Ошибка ИИ при назначении ботов.';
              broadcastToast(room, 'error', errMsg);
              broadcastState(room);
              return;
            }
          }
          pushChat(room, {
            senderId: 'system',
            senderName: 'Игра',
            type: 'system',
            text: 'Каждый участник загадывает персонажа для соседа справа!',
          });
          if (room.players.every((p) => p.hasAssignedTarget)) {
            startPlayingPhase(room);
          } else {
            broadcastState(room);
          }
          return;
        }

        // AI mode
        room.aiBusy = true;
        broadcastState(room);
        try {
          const generated = await generateCharactersWithAI(
            room.players.length,
            room.category,
            room.usedCharacters
          );
          room.players.forEach((p, idx) => {
            const pick = generated[idx % generated.length];
            p.character = pick.name;
            p.characterCategory = pick.tag;
            p.assignedBy = 'ИИ Ведущий';
            room.usedCharacters.push(pick.name);
          });
          room.aiBusy = false;
          startPlayingPhase(room);
        } catch (err) {
          room.aiBusy = false;
          room.phase = 'LOBBY';
          const errMsg =
            err instanceof Error
              ? err.message
              : 'Ошибка генерации персонажей через ИИ.';
          broadcastToast(room, 'error', errMsg);
          broadcastState(room);
        }
        break;
      }

      case 'submit_assignment': {
        if (room.phase !== 'ASSIGNING' || room.mode !== 'friends') return;
        const expectedTarget = getAssignmentTarget(room, actor.id);
        if (!expectedTarget || expectedTarget.id !== msg.targetPlayerId) {
          sendToSocket(ws, {
            type: 'error',
            message: 'Неверный получатель персонажа.',
          });
          return;
        }
        const cleanChar = (msg.character || '').trim().slice(0, 48);
        if (cleanChar.length < 2) {
          sendToSocket(ws, {
            type: 'error',
            message: 'Введите имя персонажа (минимум 2 символа).',
          });
          return;
        }
        const targetPlayer = room.players.find((p) => p.id === expectedTarget.id);
        if (!targetPlayer) return;

        targetPlayer.character = cleanChar;
        targetPlayer.assignedBy = actor.name;
        actor.hasAssignedTarget = true;

        const allAssigned = room.players.every((p) => p.hasAssignedTarget);
        if (allAssigned) {
          startPlayingPhase(room);
        } else {
          broadcastState(room);
        }
        break;
      }

      case 'ask_question': {
        if (room.phase !== 'PLAYING') return;
        if (room.currentTurnPlayerId !== actor.id) {
          sendToSocket(ws, { type: 'error', message: 'Сейчас не ваш ход.' });
          return;
        }
        const qText = (msg.text || '').trim().slice(0, 180);
        if (!qText) return;

        actor.questionsAsked += 1;
        actor.askedHistory.push(qText);

        const q: ActiveQuestion = {
          id: makeId(),
          askerId: actor.id,
          askerName: actor.name,
          text: qText,
          createdAt: Date.now(),
          votes: [],
        };
        room.activeQuestion = q;
        pushChat(room, {
          senderId: actor.id,
          senderName: actor.name,
          type: 'question',
          text: qText,
        });
        broadcastState(room);

        // If AI mode (or solo player), let Gemini answer objectively
        if ((room.mode === 'ai' || room.players.length === 1) && actor.character) {
          try {
            const aiResp = await answerQuestionWithAI(actor.character, qText);
            if (room.activeQuestion?.id === q.id) {
              room.activeQuestion.aiAnswer = aiResp;
              broadcastState(room);
            }
          } catch (err) {
            const errMsg =
              err instanceof Error ? err.message : 'Ошибка ответа ИИ.';
            sendToSocket(ws, { type: 'toast', tone: 'error', message: errMsg });
          }
        }
        break;
      }

      case 'vote_question': {
        if (room.phase !== 'PLAYING' || !room.activeQuestion) return;
        if (room.activeQuestion.id !== msg.questionId) return;
        if (room.activeQuestion.askerId === actor.id) {
          sendToSocket(ws, {
            type: 'error',
            message: 'Нельзя голосовать за собственный вопрос.',
          });
          return;
        }
        const vote: VoteOption =
          msg.vote === 'yes' || msg.vote === 'no' ? msg.vote : 'maybe';
        const existing = room.activeQuestion.votes.find(
          (v) => v.playerId === actor.id
        );
        if (existing) {
          existing.vote = vote;
        } else {
          room.activeQuestion.votes.push({
            playerId: actor.id,
            playerName: actor.name,
            vote,
          });
        }
        broadcastState(room);
        break;
      }

      case 'request_hint': {
        if (room.phase !== 'PLAYING' || actor.guessed) return;
        if (actor.hintsUsed >= actor.maxHints) {
          sendToSocket(ws, {
            type: 'error',
            message: 'У вас закончились подсказки в этом раунде.',
          });
          return;
        }
        if (!actor.character) return;

        room.aiBusy = true;
        broadcastState(room);
        try {
          const hintText = await generateHintWithAI(
            actor.character,
            actor.hints.map((h) => h.text),
            actor.askedHistory
          );
          actor.hintsUsed += 1;
          actor.hints.push({
            id: makeId(),
            text: hintText,
            from: 'ИИ Ведущий',
            timestamp: Date.now(),
          });
          pushChat(room, {
            senderId: actor.id,
            senderName: actor.name,
            type: 'hint',
            text: `${actor.name} запросил(а) подсказку (${actor.hintsUsed}/${actor.maxHints}).`,
          });
          room.aiBusy = false;
          broadcastState(room);
        } catch (err) {
          room.aiBusy = false;
          const errMsg =
            err instanceof Error ? err.message : 'Не удалось получить подсказку.';
          sendToSocket(ws, { type: 'toast', tone: 'error', message: errMsg });
          broadcastState(room);
        }
        break;
      }

      case 'send_custom_hint': {
        if (room.phase !== 'PLAYING') return;
        const target = room.players.find((p) => p.id === msg.targetPlayerId);
        if (!target || target.id === actor.id || target.guessed) return;
        const cleanHint = (msg.text || '').trim().slice(0, 140);
        if (!cleanHint) return;

        target.hints.push({
          id: makeId(),
          text: cleanHint,
          from: actor.name,
          timestamp: Date.now(),
        });
        pushChat(room, {
          senderId: actor.id,
          senderName: actor.name,
          type: 'hint',
          text: `${actor.name} отправил(а) подсказку для ${target.name}.`,
        });
        sendToSocket(target.ws, {
          type: 'toast',
          tone: 'info',
          message: `Новая подсказка от ${actor.name}!`,
        });
        broadcastState(room);
        break;
      }

      case 'submit_guess': {
        if (room.phase !== 'PLAYING' || actor.guessed) return;
        if (room.currentTurnPlayerId !== actor.id) {
          sendToSocket(ws, { type: 'error', message: 'Угадывать можно только в свой ход.' });
          return;
        }
        const guess = (msg.guess || '').trim().slice(0, 64);
        if (!guess || !actor.character) return;

        if (room.mode === 'ai' || room.players.length === 1) {
          room.aiBusy = true;
          broadcastState(room);
          try {
            const check = await verifyGuessWithAI(actor.character, guess);
            room.aiBusy = false;
            if (check.matched) {
              markPlayerGuessed(room, actor, check.explanation);
            } else {
              pushChat(room, {
                senderId: actor.id,
                senderName: actor.name,
                type: 'guess',
                text: `${actor.name} предположил(а): «${guess}» — мимо! (${check.explanation})`,
              });
              broadcastToast(room, 'info', `Не угадали: «${guess}»`);
              advanceTurn(room);
            }
          } catch (err) {
            room.aiBusy = false;
            const errMsg =
              err instanceof Error ? err.message : 'Ошибка проверки ответа.';
            sendToSocket(ws, { type: 'toast', tone: 'error', message: errMsg });
            broadcastState(room);
          }
        } else {
          // Friends mode: check exact match first, otherwise let table confirm!
          const normSecret = actor.character.trim().toLowerCase().replace(/ё/g, 'е');
          const normGuess = guess.trim().toLowerCase().replace(/ё/g, 'е');
          if (normSecret === normGuess) {
            markPlayerGuessed(room, actor, 'Точное совпадение!');
          } else {
            room.pendingGuess = {
              playerId: actor.id,
              playerName: actor.name,
              guess,
              createdAt: Date.now(),
            };
            pushChat(room, {
              senderId: actor.id,
              senderName: actor.name,
              type: 'guess',
              text: `${actor.name} называет вариант: «${guess}». Друзья, засчитываем?`,
            });
            broadcastState(room);
          }
        }
        break;
      }

      case 'confirm_guess': {
        if (room.phase !== 'PLAYING' || !room.pendingGuess) return;
        if (actor.id === room.pendingGuess.playerId) return;
        const target = room.players.find((p) => p.id === room.pendingGuess?.playerId);
        if (!target) return;

        const guessedText = room.pendingGuess.guess;
        room.pendingGuess = null;
        if (msg.accepted) {
          markPlayerGuessed(room, target, `Подтверждено игроком ${actor.name}.`);
        } else {
          pushChat(room, {
            senderId: actor.id,
            senderName: actor.name,
            type: 'guess',
            text: `${actor.name} отклонил(а) догадку «${guessedText}». Ход переходит дальше.`,
          });
          advanceTurn(room);
        }
        break;
      }

      case 'end_turn': {
        if (room.phase !== 'PLAYING') return;
        if (room.currentTurnPlayerId !== actor.id) return;
        advanceTurn(room);
        break;
      }

      case 'send_chat': {
        const text = (msg.text || '').trim().slice(0, 240);
        if (!text) return;
        pushChat(room, {
          senderId: actor.id,
          senderName: actor.name,
          type: 'chat',
          text,
        });
        broadcastState(room);
        break;
      }

      case 'add_bot': {
        if (!actor.isHost || room.phase !== 'LOBBY') return;
        if (room.players.length >= MAX_PLAYERS) {
          sendToSocket(ws, {
            type: 'error',
            message: `За столом уже максимум ${MAX_PLAYERS} игроков.`,
          });
          return;
        }
        const existingNames = new Set(room.players.map((p) => p.name));
        const nextName =
          BOT_NAMES.find((n) => !existingNames.has(n)) ||
          `Бот #${room.players.filter((p) => p.isBot).length + 1}`;
        const bot: InternalPlayer = {
          id: makeId(),
          name: nextName,
          seatIndex: room.players.length,
          connected: true,
          isHost: false,
          isBot: true,
          character: null,
          guessed: false,
          questionsAsked: 0,
          hintsUsed: 0,
          maxHints: room.maxHintsPerPlayer,
          score: 0,
          hasAssignedTarget: false,
          hints: [],
          askedHistory: [],
          qaHistory: [],
          ws: null,
        };
        room.players.push(bot);
        pushChat(room, {
          senderId: 'system',
          senderName: 'Лобби',
          type: 'system',
          text: `${bot.name} (ИИ) сел за стол.`,
        });
        broadcastState(room);
        break;
      }

      case 'remove_bot': {
        if (!actor.isHost || room.phase !== 'LOBBY') return;
        const idx = room.players.findIndex((p) => p.id === msg.botId && p.isBot);
        if (idx === -1) return;
        const [removed] = room.players.splice(idx, 1);
        room.players.forEach((p, i) => {
          p.seatIndex = i;
        });
        pushChat(room, {
          senderId: 'system',
          senderName: 'Лобби',
          type: 'system',
          text: `${removed.name} убран со стола.`,
        });
        broadcastState(room);
        break;
      }

      case 'next_round': {
        if (!actor.isHost) return;
        if (room.turnTimer) {
          clearTimeout(room.turnTimer);
          room.turnTimer = null;
        }
        if (room.botTimer) {
          clearTimeout(room.botTimer);
          room.botTimer = null;
        }
        room.roundNumber += 1;
        room.phase = 'LOBBY';
        room.currentTurnPlayerId = null;
        room.turnEndsAt = null;
        room.activeQuestion = null;
        room.pendingGuess = null;
        for (const p of room.players) {
          p.character = null;
          p.characterCategory = undefined;
          p.assignedBy = undefined;
          p.guessed = false;
          p.guessRank = undefined;
          p.questionsAsked = 0;
          p.hintsUsed = 0;
          p.hasAssignedTarget = false;
          p.hints = [];
          p.askedHistory = [];
          p.qaHistory = [];
        }
        pushChat(room, {
          senderId: 'system',
          senderName: 'Лобби',
          type: 'system',
          text: `Подготовка к раунду ${room.roundNumber}.`,
        });
        broadcastState(room);
        break;
      }
    }
  });

  ws.on('close', () => {
    if (!boundRoomCode || !boundPlayerId) return;
    const room = rooms.get(boundRoomCode);
    if (!room) return;
    const player = room.players.find((p) => p.id === boundPlayerId);
    if (!player) return;

    player.connected = false;
    player.ws = null;

    // If host left in lobby, promote next connected player
    if (player.isHost) {
      const nextHost = room.players.find((p) => p.connected && p.id !== player.id);
      if (nextHost) {
        player.isHost = false;
        nextHost.isHost = true;
      }
    }

    broadcastState(room);
  });
}
