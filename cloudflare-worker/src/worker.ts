import type {
  ActiveQuestion,
  CategoryId,
  ChatMessage,
  ClientMessage,
  GameMode,
  GamePhase,
  HintEntry,
  PendingGuessCheck,
  PlayerView,
  RoomStateView,
  ServerMessage,
  VoteOption,
} from '../../src/shared/protocol';

interface Env {
  GAME_ROOMS: DurableObjectNamespace;
  GEMINI_API_KEY?: string;
  ASSETS?: { fetch: (req: Request) => Promise<Response> };
}

interface StoredPlayer {
  id: string;
  name: string;
  seatIndex: number;
  connected: boolean;
  isHost: boolean;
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
}

interface StoredRoomState {
  roomCode: string;
  phase: GamePhase;
  mode: GameMode;
  category: CategoryId;
  turnDurationSec: number;
  maxHintsPerPlayer: number;
  roundNumber: number;
  players: StoredPlayer[];
  currentTurnPlayerId: string | null;
  turnEndsAt: number | null;
  activeQuestion: ActiveQuestion | null;
  pendingGuess: PendingGuessCheck | null;
  chat: ChatMessage[];
  usedCharacters: string[];
  aiBusy: boolean;
}

const MAX_PLAYERS = 10;

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === '/ws') {
      const upgradeHeader = request.headers.get('Upgrade');
      if (upgradeHeader !== 'websocket') {
        return new Response('Expected WebSocket Upgrade', { status: 426 });
      }
      const roomCode = (url.searchParams.get('room') || 'LOBBY')
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9_-]/g, '')
        .slice(0, 12) || 'LOBBY';

      const id = env.GAME_ROOMS.idFromName(roomCode);
      const stub = env.GAME_ROOMS.get(id);
      return stub.fetch(request);
    }

    if (url.pathname === '/api/health') {
      return Response.json({ ok: true, runtime: 'cloudflare-workers', time: Date.now() });
    }

    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response('Cloudflare Workers Multiplayer Server Ready (/ws)', { status: 200 });
  },
};

export class GameRoomDurableObject implements DurableObject {
  private state: DurableObjectState;
  private env: Env;
  private sockets = new Map<WebSocket, { playerId: string | null }>();
  private room: StoredRoomState | null = null;

  constructor(state: DurableObjectState, env: Env) {
    this.state = state;
    this.env = env;
  }

  private async ensureRoom(roomCode = 'ROOM'): Promise<StoredRoomState> {
    if (this.room) return this.room;
    const saved = await this.state.storage.get<StoredRoomState>('room');
    if (saved) {
      this.room = saved;
      return saved;
    }
    this.room = {
      roomCode,
      phase: 'LOBBY',
      mode: 'ai',
      category: 'mix',
      turnDurationSec: 45,
      maxHintsPerPlayer: 3,
      roundNumber: 1,
      players: [],
      currentTurnPlayerId: null,
      turnEndsAt: null,
      activeQuestion: null,
      pendingGuess: null,
      chat: [],
      usedCharacters: [],
      aiBusy: false,
    };
    return this.room;
  }

  private async saveRoom(): Promise<void> {
    if (this.room) {
      await this.state.storage.put('room', this.room);
    }
  }

  async fetch(request: Request): Promise<Response> {
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);

    server.accept();
    this.sockets.set(server, { playerId: null });

    server.addEventListener('message', async (event) => {
      try {
        const msg = JSON.parse(String(event.data)) as ClientMessage;
        await this.handleMessage(server, msg);
      } catch {
        this.send(server, { type: 'error', message: 'Некорректное сообщение.' });
      }
    });

    server.addEventListener('close', async () => {
      const meta = this.sockets.get(server);
      this.sockets.delete(server);
      if (meta?.playerId && this.room) {
        const player = this.room.players.find((p) => p.id === meta.playerId);
        if (player) {
          player.connected = false;
          if (player.isHost) {
            const nextHost = this.room.players.find((p) => p.connected && p.id !== player.id);
            if (nextHost) {
              player.isHost = false;
              nextHost.isHost = true;
            }
          }
          await this.saveRoom();
          this.broadcastState();
        }
      }
    });

    return new Response(null, { status: 101, webSocket: client });
  }

  async alarm(): Promise<void> {
    const room = await this.ensureRoom();
    if (room.phase === 'PLAYING' && room.turnEndsAt && Date.now() >= room.turnEndsAt - 200) {
      const active = room.players.find((p) => p.id === room.currentTurnPlayerId);
      this.pushChat(room, 'system', 'Таймер', 'system', `Время хода игрока ${active?.name ?? ''} вышло.`);
      await this.advanceTurn(room);
    }
  }

  private send(ws: WebSocket, payload: ServerMessage): void {
    try {
      ws.send(JSON.stringify(payload));
    } catch {
      // Ignore closed socket
    }
  }

  private pushChat(
    room: StoredRoomState,
    senderId: string,
    senderName: string,
    type: ChatMessage['type'],
    text: string
  ): void {
    room.chat.push({
      id: crypto.randomUUID().slice(0, 12),
      senderId,
      senderName,
      type,
      text,
      timestamp: Date.now(),
    });
    if (room.chat.length > 100) room.chat = room.chat.slice(-100);
  }

  private buildStateForViewer(room: StoredRoomState, viewerId: string): RoomStateView {
    const viewer = room.players.find((p) => p.id === viewerId);
    let assignmentTarget: { id: string; name: string } | null = null;
    if (room.phase === 'ASSIGNING' && room.mode === 'friends' && room.players.length >= 2) {
      const idx = room.players.findIndex((p) => p.id === viewerId);
      if (idx !== -1) {
        const t = room.players[(idx + 1) % room.players.length];
        assignmentTarget = { id: t.id, name: t.name };
      }
    }

    const players: PlayerView[] = room.players.map((p) => {
      const hide = p.id === viewerId && !p.guessed && room.phase !== 'GAME_OVER';
      return {
        id: p.id,
        name: p.name,
        seatIndex: p.seatIndex,
        connected: p.connected,
        isHost: p.isHost,
        character: hide ? null : p.character,
        characterCategory: hide ? undefined : p.characterCategory,
        assignedBy: hide ? undefined : p.assignedBy,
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
      myHints: viewer?.hints ?? [],
      assignmentTarget,
      chat: room.chat,
      aiBusy: room.aiBusy,
    };
  }

  private broadcastState(): void {
    if (!this.room) return;
    for (const [ws, meta] of this.sockets.entries()) {
      if (meta.playerId) {
        this.send(ws, {
          type: 'state',
          state: this.buildStateForViewer(this.room, meta.playerId),
        });
      }
    }
  }

  private async scheduleTurnAlarm(room: StoredRoomState): Promise<void> {
    if (room.phase !== 'PLAYING' || !room.currentTurnPlayerId) {
      room.turnEndsAt = null;
      await this.state.storage.deleteAlarm();
      return;
    }
    room.turnEndsAt = Date.now() + room.turnDurationSec * 1000;
    await this.state.storage.setAlarm(room.turnEndsAt);
  }

  private async advanceTurn(room: StoredRoomState): Promise<void> {
    const unguessed = room.players.filter((p) => !p.guessed);
    if (unguessed.length === 0) {
      room.phase = 'GAME_OVER';
      room.currentTurnPlayerId = null;
      room.turnEndsAt = null;
      room.activeQuestion = null;
      room.pendingGuess = null;
      await this.state.storage.deleteAlarm();
      await this.saveRoom();
      this.broadcastState();
      return;
    }
    room.activeQuestion = null;
    room.pendingGuess = null;
    const idx = room.players.findIndex((p) => p.id === room.currentTurnPlayerId);
    let next: StoredPlayer | null = null;
    for (let offset = 1; offset <= room.players.length; offset++) {
      const cand = room.players[(Math.max(idx, 0) + offset) % room.players.length];
      if (!cand.guessed) {
        next = cand;
        break;
      }
    }
    room.currentTurnPlayerId = next ? next.id : unguessed[0].id;
    await this.scheduleTurnAlarm(room);
    await this.saveRoom();
    this.broadcastState();
  }

  private async callGeminiJSON<T>(prompt: string, systemInstruction: string): Promise<T> {
    if (!this.env.GEMINI_API_KEY) {
      throw new Error('В Cloudflare Worker не задан секрет GEMINI_API_KEY.');
    }
    const resp = await fetch(
      'https://generativelanguage.googleapis.com/v1beta/interactions',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': this.env.GEMINI_API_KEY,
        },
        body: JSON.stringify({
          model: 'gemini-4-hydrogen',
          input: prompt,
          system_instruction: systemInstruction,
          store: false,
          response_format: { type: 'text', mime_type: 'application/json' },
        }),
      }
    );
    if (!resp.ok) {
      throw new Error(`Gemini API HTTP ${resp.status}`);
    }
    const data = (await resp.json()) as { output_text?: string };
    return JSON.parse(data.output_text || '{}') as T;
  }

  private async handleMessage(ws: WebSocket, msg: ClientMessage): Promise<void> {
    if (msg.type === 'ping') {
      this.send(ws, { type: 'pong', serverTime: Date.now() });
      return;
    }

    if (msg.type === 'join_room') {
      const roomCode = (msg.roomCode || 'ROOM').trim().toUpperCase().slice(0, 12);
      const cleanName = (msg.playerName || '').trim().slice(0, 24);
      if (!cleanName) {
        this.send(ws, { type: 'error', message: 'Введите имя игрока.' });
        return;
      }
      const room = await this.ensureRoom(roomCode);
      room.roomCode = roomCode;

      let player = msg.playerId ? room.players.find((p) => p.id === msg.playerId) : undefined;
      if (player) {
        player.connected = true;
        player.name = cleanName;
      } else {
        if (room.players.length >= MAX_PLAYERS) {
          this.send(ws, { type: 'error', message: 'Комната заполнена (максимум 10 игроков).' });
          return;
        }
        if (room.phase !== 'LOBBY') {
          this.send(ws, { type: 'error', message: 'Игра уже идёт.' });
          return;
        }
        player = {
          id: crypto.randomUUID().slice(0, 12),
          name: cleanName,
          seatIndex: room.players.length,
          connected: true,
          isHost: room.players.length === 0,
          character: null,
          guessed: false,
          questionsAsked: 0,
          hintsUsed: 0,
          maxHints: room.maxHintsPerPlayer,
          score: 0,
          hasAssignedTarget: false,
          hints: [],
          askedHistory: [],
        };
        if (msg.mode) room.mode = msg.mode;
        if (msg.category) room.category = msg.category;
        if (msg.turnDurationSec) room.turnDurationSec = msg.turnDurationSec;
        room.players.push(player);
        this.pushChat(room, 'system', 'Лобби', 'system', `${player.name} присоединился к столу.`);
      }

      this.sockets.set(ws, { playerId: player.id });
      this.send(ws, { type: 'joined', playerId: player.id, roomCode });
      await this.saveRoom();
      this.broadcastState();
      return;
    }

    const meta = this.sockets.get(ws);
    if (!meta?.playerId || !this.room) {
      this.send(ws, { type: 'error', message: 'Сначала войдите в комнату.' });
      return;
    }
    const room = this.room;
    const actor = room.players.find((p) => p.id === meta.playerId);
    if (!actor) return;

    switch (msg.type) {
      case 'update_settings': {
        if (!actor.isHost || room.phase !== 'LOBBY') return;
        if (msg.mode) room.mode = msg.mode;
        if (msg.category) room.category = msg.category;
        if (msg.turnDurationSec) room.turnDurationSec = msg.turnDurationSec;
        await this.saveRoom();
        this.broadcastState();
        break;
      }

      case 'start_game': {
        if (!actor.isHost || room.phase !== 'LOBBY') return;
        if (room.mode === 'friends' && room.players.length < 2) {
          this.send(ws, {
            type: 'error',
            message: 'Для режима с друзьями нужно минимум 2 игрока.',
          });
          return;
        }
        for (const p of room.players) {
          p.character = null;
          p.guessed = false;
          p.questionsAsked = 0;
          p.hintsUsed = 0;
          p.hasAssignedTarget = false;
          p.hints = [];
          p.askedHistory = [];
        }
        if (room.mode === 'friends') {
          room.phase = 'ASSIGNING';
          await this.saveRoom();
          this.broadcastState();
          return;
        }
        room.aiBusy = true;
        this.broadcastState();
        try {
          const list = await this.callGeminiJSON<Array<{ name: string; tag: string }>>(
            `Сгенерируй JSON массив из ${room.players.length} объектов {name, tag} с узнаваемыми персонажами на русском языке (категория ${room.category}).`,
            'Ты ведущий игры «Кто я?». Возвращай только валидный JSON массив.'
          );
          room.players.forEach((p, idx) => {
            const pick = list[idx % list.length];
            p.character = pick.name;
            p.characterCategory = pick.tag;
            p.assignedBy = 'ИИ Ведущий';
          });
          room.aiBusy = false;
          room.phase = 'PLAYING';
          room.currentTurnPlayerId = room.players[0]?.id ?? null;
          await this.scheduleTurnAlarm(room);
          await this.saveRoom();
          this.broadcastState();
        } catch (err) {
          room.aiBusy = false;
          this.send(ws, {
            type: 'error',
            message: err instanceof Error ? err.message : 'Ошибка ИИ.',
          });
          this.broadcastState();
        }
        break;
      }

      case 'submit_assignment': {
        if (room.phase !== 'ASSIGNING') return;
        const idx = room.players.findIndex((p) => p.id === actor.id);
        const target = room.players[(idx + 1) % room.players.length];
        if (!target || target.id !== msg.targetPlayerId) return;
        target.character = msg.character.trim().slice(0, 48);
        target.assignedBy = actor.name;
        actor.hasAssignedTarget = true;
        if (room.players.every((p) => p.hasAssignedTarget)) {
          room.phase = 'PLAYING';
          room.currentTurnPlayerId = room.players[0]?.id ?? null;
          await this.scheduleTurnAlarm(room);
        }
        await this.saveRoom();
        this.broadcastState();
        break;
      }

      case 'ask_question': {
        if (room.phase !== 'PLAYING' || room.currentTurnPlayerId !== actor.id) return;
        const text = msg.text.trim().slice(0, 180);
        if (!text) return;
        actor.questionsAsked += 1;
        actor.askedHistory.push(text);
        room.activeQuestion = {
          id: crypto.randomUUID().slice(0, 12),
          askerId: actor.id,
          askerName: actor.name,
          text,
          createdAt: Date.now(),
          votes: [],
        };
        this.pushChat(room, actor.id, actor.name, 'question', text);
        await this.saveRoom();
        this.broadcastState();
        break;
      }

      case 'vote_question': {
        if (!room.activeQuestion || room.activeQuestion.id !== msg.questionId) return;
        if (room.activeQuestion.askerId === actor.id) return;
        const vote: VoteOption = msg.vote === 'yes' || msg.vote === 'no' ? msg.vote : 'maybe';
        const existing = room.activeQuestion.votes.find((v) => v.playerId === actor.id);
        if (existing) existing.vote = vote;
        else room.activeQuestion.votes.push({ playerId: actor.id, playerName: actor.name, vote });
        await this.saveRoom();
        this.broadcastState();
        break;
      }

      case 'send_custom_hint': {
        const target = room.players.find((p) => p.id === msg.targetPlayerId);
        if (!target || target.id === actor.id || target.guessed) return;
        target.hints.push({
          id: crypto.randomUUID().slice(0, 12),
          text: msg.text.trim().slice(0, 140),
          from: actor.name,
          timestamp: Date.now(),
        });
        this.pushChat(room, actor.id, actor.name, 'hint', `${actor.name} отправил(а) подсказку для ${target.name}.`);
        await this.saveRoom();
        this.broadcastState();
        break;
      }

      case 'request_hint': {
        if (room.phase !== 'PLAYING' || actor.guessed || !actor.character) return;
        if (actor.hintsUsed >= actor.maxHints) return;
        try {
          const res = await this.callGeminiJSON<{ hint: string }>(
            `Персонаж: "${actor.character}". Верни JSON {"hint": "короткая подсказка без спойлеров"}.`,
            'Ты ведущий игры «Кто я?». Не называй имя персонажа.'
          );
          actor.hintsUsed += 1;
          actor.hints.push({
            id: crypto.randomUUID().slice(0, 12),
            text: res.hint,
            from: 'ИИ Ведущий',
            timestamp: Date.now(),
          });
          this.pushChat(room, actor.id, actor.name, 'hint', `${actor.name} взял(а) подсказку.`);
          await this.saveRoom();
          this.broadcastState();
        } catch (err) {
          this.send(ws, { type: 'error', message: err instanceof Error ? err.message : 'Ошибка подсказки' });
        }
        break;
      }

      case 'submit_guess': {
        if (room.phase !== 'PLAYING' || room.currentTurnPlayerId !== actor.id || !actor.character) return;
        const guess = msg.guess.trim().slice(0, 64);
        const normSecret = actor.character.trim().toLowerCase().replace(/ё/g, 'е');
        const normGuess = guess.toLowerCase().replace(/ё/g, 'е');
        if (normSecret === normGuess) {
          actor.guessed = true;
          actor.guessRank = room.players.filter((p) => p.guessed).length;
          actor.score += 100;
          this.pushChat(room, actor.id, actor.name, 'guess', `${actor.name} угадал(а) персонажа: «${actor.character}»!`);
          await this.advanceTurn(room);
        } else {
          room.pendingGuess = {
            playerId: actor.id,
            playerName: actor.name,
            guess,
            createdAt: Date.now(),
          };
          await this.saveRoom();
          this.broadcastState();
        }
        break;
      }

      case 'confirm_guess': {
        if (!room.pendingGuess || actor.id === room.pendingGuess.playerId) return;
        const target = room.players.find((p) => p.id === room.pendingGuess?.playerId);
        room.pendingGuess = null;
        if (target && msg.accepted) {
          target.guessed = true;
          target.guessRank = room.players.filter((p) => p.guessed).length;
          target.score += 100;
          this.pushChat(room, target.id, target.name, 'guess', `${target.name} угадал(а): «${target.character}»!`);
        }
        await this.advanceTurn(room);
        break;
      }

      case 'end_turn': {
        if (room.phase === 'PLAYING' && room.currentTurnPlayerId === actor.id) {
          await this.advanceTurn(room);
        }
        break;
      }

      case 'send_chat': {
        const text = msg.text.trim().slice(0, 240);
        if (!text) return;
        this.pushChat(room, actor.id, actor.name, 'chat', text);
        await this.saveRoom();
        this.broadcastState();
        break;
      }

      case 'next_round': {
        if (!actor.isHost) return;
        room.roundNumber += 1;
        room.phase = 'LOBBY';
        room.currentTurnPlayerId = null;
        room.turnEndsAt = null;
        await this.state.storage.deleteAlarm();
        await this.saveRoom();
        this.broadcastState();
        break;
      }
    }
  }
}
