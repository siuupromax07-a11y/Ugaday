const MAX_PLAYERS = 10;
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

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === '/ws') {
      const upgradeHeader = request.headers.get('Upgrade');
      if (!upgradeHeader || upgradeHeader.toLowerCase() !== 'websocket') {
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
      return Response.json({
        ok: true,
        runtime: 'cloudflare-workers',
        time: Date.now(),
      });
    }

    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response('Cloudflare Workers Multiplayer Server Ready (/ws)', {
      status: 200,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
  },
};

export class GameRoomDurableObject {
  constructor(state, env) {
    this.state = state;
    this.env = env;
    this.sockets = new Map();
    this.room = null;
  }

  async ensureRoom(roomCode = 'ROOM') {
    if (this.room) return this.room;
    const saved = await this.state.storage.get('room');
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

  async saveRoom() {
    if (this.room) {
      await this.state.storage.put('room', this.room);
    }
  }

  async fetch(request) {
    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];

    server.accept();
    this.sockets.set(server, { playerId: null });

    server.addEventListener('message', async (event) => {
      try {
        const msg = JSON.parse(String(event.data));
        await this.handleMessage(server, msg);
      } catch {
        this.send(server, { type: 'error', message: 'Некорректное сообщение.' });
      }
    });

    server.addEventListener('close', async () => {
      const meta = this.sockets.get(server);
      this.sockets.delete(server);
      if (meta && meta.playerId && this.room) {
        const player = this.room.players.find((p) => p.id === meta.playerId);
        if (player) {
          player.connected = false;
          if (player.isHost) {
            const nextHost = this.room.players.find(
              (p) => p.connected && p.id !== player.id
            );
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

  async alarm() {
    const room = await this.ensureRoom();
    if (room.phase !== 'PLAYING') return;
    const now = Date.now();

    if (room.botActionAt && now >= room.botActionAt - 150) {
      room.botActionAt = null;
      await this.executeBotStep(room);
      return;
    }

    if (room.turnEndsAt && now >= room.turnEndsAt - 150) {
      const active = room.players.find((p) => p.id === room.currentTurnPlayerId);
      this.pushChat(
        room,
        'system',
        'Таймер',
        'system',
        `Время хода игрока ${active ? active.name : ''} вышло.`
      );
      await this.advanceTurn(room);
    }
  }

  send(ws, payload) {
    try {
      ws.send(JSON.stringify(payload));
    } catch {
      // Ignore closed socket
    }
  }

  pushChat(room, senderId, senderName, type, text) {
    room.chat.push({
      id: crypto.randomUUID().slice(0, 12),
      senderId,
      senderName,
      type,
      text,
      timestamp: Date.now(),
    });
    if (room.chat.length > 100) {
      room.chat = room.chat.slice(-100);
    }
  }

  buildStateForViewer(room, viewerId) {
    const viewer = room.players.find((p) => p.id === viewerId);
    let assignmentTarget = null;
    if (room.phase === 'ASSIGNING' && room.mode === 'friends' && room.players.length >= 2) {
      const idx = room.players.findIndex((p) => p.id === viewerId);
      if (idx !== -1) {
        const target = room.players[(idx + 1) % room.players.length];
        assignmentTarget = { id: target.id, name: target.name };
      }
    }

    const players = room.players.map((p) => {
      const hide = p.id === viewerId && !p.guessed && room.phase !== 'GAME_OVER';
      return {
        id: p.id,
        name: p.name,
        seatIndex: p.seatIndex,
        connected: p.connected,
        isHost: p.isHost,
        isBot: p.isBot,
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
      myHints: viewer ? viewer.hints : [],
      assignmentTarget,
      chat: room.chat,
      aiBusy: room.aiBusy,
    };
  }

  broadcastState() {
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

  broadcastToast(tone, message) {
    for (const [ws] of this.sockets.entries()) {
      this.send(ws, { type: 'toast', tone, message });
    }
  }

  async scheduleNextAlarm(room) {
    if (room.phase !== 'PLAYING' || !room.currentTurnPlayerId) {
      room.turnEndsAt = null;
      room.botActionAt = null;
      await this.state.storage.deleteAlarm();
      return;
    }
    const candidates = [];
    if (room.turnEndsAt) candidates.push(room.turnEndsAt);
    if (room.botActionAt) candidates.push(room.botActionAt);
    if (candidates.length > 0) {
      await this.state.storage.setAlarm(Math.min(...candidates));
    }
  }

  async scheduleTurnAlarm(room) {
    if (room.phase !== 'PLAYING' || !room.currentTurnPlayerId) {
      room.turnEndsAt = null;
      room.botActionAt = null;
      await this.state.storage.deleteAlarm();
      return;
    }
    room.turnEndsAt = Date.now() + room.turnDurationSec * 1000;
    const active = room.players.find((p) => p.id === room.currentTurnPlayerId);
    room.botActionAt = active && active.isBot && !active.guessed ? Date.now() + 1300 : null;
    await this.scheduleNextAlarm(room);
  }

  async executeBotStep(room) {
    const bot = room.players.find((p) => p.id === room.currentTurnPlayerId);
    if (!bot || !bot.isBot || bot.guessed || !bot.character) {
      await this.advanceTurn(room);
      return;
    }
    if (room.activeQuestion && room.activeQuestion.askerId === bot.id) {
      await this.advanceTurn(room);
      return;
    }
    try {
      const qaHistory = bot.qaHistory || [];
      const histText = qaHistory.length
        ? qaHistory.map((x, i) => `${i + 1}. «${x.question}» -> ${x.answer}`).join('\n')
        : 'Вопросов ещё не было.';
      const move = await this.callGeminiJSON(
        `История вопросов:\n${histText}\nЗадано вопросов: ${bot.questionsAsked}. Выбери action="ask" (новый вопрос Да/Нет) или action="guess" (если уверен).`,
        'Ты игрок-бот в игре «Кто я?». Не зная своего персонажа, логически угадай его по ответам.',
        {
          type: 'object',
          properties: {
            action: { type: 'string', enum: ['ask', 'guess'] },
            text: { type: 'string' },
          },
          required: ['action', 'text'],
        }
      );

      if (move.action === 'guess') {
        const check = await this.callGeminiJSON(
          `Загадано: «${bot.character}». Догадка: «${move.text}».`,
          'Ты судья игры «Кто я?». Верни matched (boolean) и explanation (коротко).',
          {
            type: 'object',
            properties: { matched: { type: 'boolean' }, explanation: { type: 'string' } },
            required: ['matched', 'explanation'],
          }
        );
        if (check.matched) {
          await this.markPlayerGuessed(room, bot, check.explanation);
          return;
        }
        this.pushChat(room, bot.id, bot.name, 'guess', `${bot.name} назвал(а) «${move.text}» — мимо.`);
        await this.advanceTurn(room);
        return;
      }

      const qText = (move.text || 'Я человек?').trim().slice(0, 140);
      bot.questionsAsked += 1;
      bot.askedHistory.push(qText);
      const q = {
        id: crypto.randomUUID().slice(0, 12),
        askerId: bot.id,
        askerName: bot.name,
        text: qText,
        createdAt: Date.now(),
        votes: [],
      };
      room.activeQuestion = q;
      this.pushChat(room, bot.id, bot.name, 'question', qText);

      const ans = await this.callGeminiJSON(
        `Загаданный персонаж: «${bot.character}». Вопрос: «${qText}». Ответь vote ("yes"|"no"|"maybe") и коротко note без спойлеров.`,
        'Ты честный ведущий игры «Кто я?». Не называй имя персонажа.',
        {
          type: 'object',
          properties: {
            vote: { type: 'string', enum: ['yes', 'no', 'maybe'] },
            note: { type: 'string' },
          },
          required: ['vote', 'note'],
        }
      );
      room.activeQuestion.aiAnswer = ans;
      const label = ans.vote === 'yes' ? 'Да' : ans.vote === 'no' ? 'Нет' : 'Частично';
      if (!bot.qaHistory) bot.qaHistory = [];
      bot.qaHistory.push({ question: qText, answer: label });
      room.botActionAt = Date.now() + 1800;
      await this.scheduleNextAlarm(room);
      await this.saveRoom();
      this.broadcastState();
    } catch (err) {
      this.broadcastToast('error', err instanceof Error ? err.message : 'Ошибка хода бота.');
      await this.advanceTurn(room);
    }
  }

  async advanceTurn(room) {
    const unguessed = room.players.filter((p) => !p.guessed);
    if (unguessed.length === 0) {
      room.phase = 'GAME_OVER';
      room.currentTurnPlayerId = null;
      room.turnEndsAt = null;
      room.botActionAt = null;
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
    let next = null;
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

  async callGeminiJSON(prompt, systemInstruction, schema) {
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
          generation_config: { thinking_level: 'low' },
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema,
          },
        }),
      }
    );
    if (!resp.ok) {
      throw new Error(`Gemini API HTTP ${resp.status}`);
    }
    const data = await resp.json();
    return JSON.parse((data.output_text || '{}').trim());
  }

  async markPlayerGuessed(room, player, reasonText) {
    const rank = room.players.filter((p) => p.guessed).length + 1;
    player.guessed = true;
    player.guessRank = rank;
    const earned = Math.max(
      15,
      120 - (rank - 1) * 10 - player.questionsAsked * 4 - player.hintsUsed * 15
    );
    player.score += earned;
    this.pushChat(
      room,
      player.id,
      player.name,
      'guess',
      `${player.name} угадал(а) персонажа — «${player.character}» (+${earned} очк., #${rank}). ${reasonText}`
    );
    this.broadcastToast('success', `${player.name} угадал(а): ${player.character}!`);

    const remaining = room.players.filter((p) => !p.guessed);
    if (remaining.length === 0) {
      room.phase = 'GAME_OVER';
      room.currentTurnPlayerId = null;
      room.turnEndsAt = null;
      room.activeQuestion = null;
      room.pendingGuess = null;
      await this.state.storage.deleteAlarm();
      await this.saveRoom();
      this.broadcastState();
    } else if (room.currentTurnPlayerId === player.id) {
      await this.advanceTurn(room);
    } else {
      await this.saveRoom();
      this.broadcastState();
    }
  }

  async handleMessage(ws, msg) {
    if (msg.type === 'ping') {
      this.send(ws, { type: 'pong', serverTime: Date.now() });
      return;
    }

    if (msg.type === 'join_room') {
      const roomCode = (msg.roomCode || 'ROOM')
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9_-]/g, '')
        .slice(0, 12);
      const cleanName = (msg.playerName || '').trim().slice(0, 24);
      if (!roomCode || !cleanName) {
        this.send(ws, { type: 'error', message: 'Введите имя и код комнаты.' });
        return;
      }

      const room = await this.ensureRoom(roomCode);
      room.roomCode = roomCode;

      let player = msg.playerId
        ? room.players.find((p) => p.id === msg.playerId)
        : undefined;

      if (!player && room.phase !== 'LOBBY' && !room.players.some((p) => p.connected)) {
        room.phase = 'LOBBY';
        room.players = [];
        room.currentTurnPlayerId = null;
        room.turnEndsAt = null;
        room.activeQuestion = null;
        room.pendingGuess = null;
        room.chat = [];
        await this.state.storage.deleteAlarm();
      }

      if (player) {
        player.connected = true;
        player.name = cleanName;
      } else {
        if (room.players.length >= MAX_PLAYERS) {
          this.send(ws, {
            type: 'error',
            message: 'Комната заполнена (максимум 10 игроков).',
          });
          return;
        }
        if (room.phase !== 'LOBBY') {
          this.send(ws, {
            type: 'error',
            message: 'Игра в этой комнате уже идёт.',
          });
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
        if (room.players.length === 0) {
          if (msg.mode) room.mode = msg.mode;
          if (msg.category) room.category = msg.category;
          if (msg.turnDurationSec) room.turnDurationSec = msg.turnDurationSec;
        }
        room.players.push(player);
        this.pushChat(
          room,
          'system',
          'Лобби',
          'system',
          `${player.name} присоединился к столу.`
        );
      }

      this.sockets.set(ws, { playerId: player.id });
      this.send(ws, { type: 'joined', playerId: player.id, roomCode });
      await this.saveRoom();
      this.broadcastState();
      return;
    }

    const meta = this.sockets.get(ws);
    if (!meta || !meta.playerId || !this.room) {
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
            message: 'Для режима «Участник рядом» нужно минимум 2 игрока.',
          });
          return;
        }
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
        if (room.mode === 'friends') {
          room.phase = 'ASSIGNING';
          const bots = room.players.filter((p) => p.isBot);
          if (bots.length > 0) {
            try {
              const botChars = await this.callGeminiJSON(
                `Сгенерируй ровно ${bots.length} разных узнаваемых персонажей на русском языке.`,
                'Ты ведущий игры «Кто я?». Верни JSON массив {name, tag}.',
                {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: { name: { type: 'string' }, tag: { type: 'string' } },
                    required: ['name', 'tag'],
                  },
                }
              );
              bots.forEach((bot, idx) => {
                const bIdx = room.players.findIndex((pl) => pl.id === bot.id);
                const target = room.players[(bIdx + 1) % room.players.length];
                if (target) {
                  const pick = botChars[idx % botChars.length];
                  target.character = pick.name;
                  target.characterCategory = pick.tag;
                  target.assignedBy = bot.name;
                }
                bot.hasAssignedTarget = true;
              });
            } catch (err) {
              room.phase = 'LOBBY';
              this.send(ws, {
                type: 'error',
                message: err instanceof Error ? err.message : 'Ошибка ИИ при назначении ботов.',
              });
              this.broadcastState();
              return;
            }
          }
          this.pushChat(
            room,
            'system',
            'Игра',
            'system',
            'Каждый участник загадывает персонажа для соседа справа!'
          );
          if (room.players.every((p) => p.hasAssignedTarget)) {
            room.phase = 'PLAYING';
            room.currentTurnPlayerId = room.players[0] ? room.players[0].id : null;
            await this.scheduleTurnAlarm(room);
          }
          await this.saveRoom();
          this.broadcastState();
          return;
        }

        room.aiBusy = true;
        this.broadcastState();
        try {
          const list = await this.callGeminiJSON(
            `Сгенерируй ровно ${room.players.length} разных узнаваемых персонажей на русском языке для категории ${room.category}.`,
            'Ты ведущий игры «Кто я?». Возвращай только JSON массив {name, tag}.',
            {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  name: { type: 'string' },
                  tag: { type: 'string' },
                },
                required: ['name', 'tag'],
              },
            }
          );
          room.players.forEach((p, idx) => {
            const pick = list[idx % list.length];
            p.character = pick.name;
            p.characterCategory = pick.tag;
            p.assignedBy = 'ИИ Ведущий';
            room.usedCharacters.push(pick.name);
          });
          room.aiBusy = false;
          room.phase = 'PLAYING';
          room.currentTurnPlayerId = room.players[0] ? room.players[0].id : null;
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
        if (room.phase !== 'ASSIGNING' || room.mode !== 'friends') return;
        const idx = room.players.findIndex((p) => p.id === actor.id);
        const target = room.players[(idx + 1) % room.players.length];
        if (!target || target.id !== msg.targetPlayerId) return;
        const cleanChar = (msg.character || '').trim().slice(0, 48);
        if (cleanChar.length < 2) return;
        target.character = cleanChar;
        target.assignedBy = actor.name;
        actor.hasAssignedTarget = true;
        if (room.players.every((p) => p.hasAssignedTarget)) {
          room.phase = 'PLAYING';
          room.currentTurnPlayerId = room.players[0] ? room.players[0].id : null;
          await this.scheduleTurnAlarm(room);
        }
        await this.saveRoom();
        this.broadcastState();
        break;
      }

      case 'ask_question': {
        if (room.phase !== 'PLAYING' || room.currentTurnPlayerId !== actor.id) return;
        const text = (msg.text || '').trim().slice(0, 180);
        if (!text) return;
        actor.questionsAsked += 1;
        actor.askedHistory.push(text);
        const q = {
          id: crypto.randomUUID().slice(0, 12),
          askerId: actor.id,
          askerName: actor.name,
          text,
          createdAt: Date.now(),
          votes: [],
        };
        room.activeQuestion = q;
        this.pushChat(room, actor.id, actor.name, 'question', text);
        await this.saveRoom();
        this.broadcastState();

        if ((room.mode === 'ai' || room.players.length === 1) && actor.character) {
          try {
            const ans = await this.callGeminiJSON(
              `Загаданный персонаж: «${actor.character}». Вопрос: «${text}». Ответь vote ("yes"|"no"|"maybe") и коротко note без спойлеров.`,
              'Ты честный ведущий игры «Кто я?». Не называй имя персонажа.',
              {
                type: 'object',
                properties: {
                  vote: { type: 'string', enum: ['yes', 'no', 'maybe'] },
                  note: { type: 'string' },
                },
                required: ['vote', 'note'],
              }
            );
            if (room.activeQuestion && room.activeQuestion.id === q.id) {
              room.activeQuestion.aiAnswer = ans;
              await this.saveRoom();
              this.broadcastState();
            }
          } catch {
            // Optional AI answer error is non-fatal when human players vote
          }
        }
        break;
      }

      case 'vote_question': {
        if (!room.activeQuestion || room.activeQuestion.id !== msg.questionId) return;
        if (room.activeQuestion.askerId === actor.id) return;
        const vote = msg.vote === 'yes' || msg.vote === 'no' ? msg.vote : 'maybe';
        const existing = room.activeQuestion.votes.find((v) => v.playerId === actor.id);
        if (existing) existing.vote = vote;
        else {
          room.activeQuestion.votes.push({
            playerId: actor.id,
            playerName: actor.name,
            vote,
          });
        }
        await this.saveRoom();
        this.broadcastState();
        break;
      }

      case 'send_custom_hint': {
        const target = room.players.find((p) => p.id === msg.targetPlayerId);
        if (!target || target.id === actor.id || target.guessed) return;
        const cleanHint = (msg.text || '').trim().slice(0, 140);
        if (!cleanHint) return;
        target.hints.push({
          id: crypto.randomUUID().slice(0, 12),
          text: cleanHint,
          from: actor.name,
          timestamp: Date.now(),
        });
        this.pushChat(
          room,
          actor.id,
          actor.name,
          'hint',
          `${actor.name} отправил(а) подсказку для ${target.name}.`
        );
        await this.saveRoom();
        this.broadcastState();
        break;
      }

      case 'request_hint': {
        if (room.phase !== 'PLAYING' || actor.guessed || !actor.character) return;
        if (actor.hintsUsed >= actor.maxHints) return;
        room.aiBusy = true;
        this.broadcastState();
        try {
          const res = await this.callGeminiJSON(
            `Персонаж: «${actor.character}». Дай короткую подсказку без имени персонажа.`,
            'Ты ведущий игры «Кто я?». Не называй имя персонажа.',
            {
              type: 'object',
              properties: { hint: { type: 'string' } },
              required: ['hint'],
            }
          );
          actor.hintsUsed += 1;
          actor.hints.push({
            id: crypto.randomUUID().slice(0, 12),
            text: res.hint,
            from: 'ИИ Ведущий',
            timestamp: Date.now(),
          });
          this.pushChat(
            room,
            actor.id,
            actor.name,
            'hint',
            `${actor.name} взял(а) подсказку (${actor.hintsUsed}/${actor.maxHints}).`
          );
          room.aiBusy = false;
          await this.saveRoom();
          this.broadcastState();
        } catch (err) {
          room.aiBusy = false;
          this.send(ws, {
            type: 'error',
            message: err instanceof Error ? err.message : 'Ошибка подсказки.',
          });
          this.broadcastState();
        }
        break;
      }

      case 'submit_guess': {
        if (
          room.phase !== 'PLAYING' ||
          room.currentTurnPlayerId !== actor.id ||
          !actor.character
        ) {
          return;
        }
        const guess = (msg.guess || '').trim().slice(0, 64);
        if (!guess) return;
        const normSecret = actor.character.trim().toLowerCase().replace(/ё/g, 'е');
        const normGuess = guess.toLowerCase().replace(/ё/g, 'е');

        if (normSecret === normGuess) {
          await this.markPlayerGuessed(room, actor, 'Точное попадание!');
        } else if (room.mode === 'ai' || room.players.length === 1) {
          room.aiBusy = true;
          this.broadcastState();
          try {
            const check = await this.callGeminiJSON(
              `Загадано: «${actor.character}». Догадка: «${guess}».`,
              'Ты судья игры «Кто я?». Верни matched (boolean) и explanation (коротко).',
              {
                type: 'object',
                properties: {
                  matched: { type: 'boolean' },
                  explanation: { type: 'string' },
                },
                required: ['matched', 'explanation'],
              }
            );
            room.aiBusy = false;
            if (check.matched) {
              await this.markPlayerGuessed(room, actor, check.explanation);
            } else {
              this.pushChat(
                room,
                actor.id,
                actor.name,
                'guess',
                `${actor.name} назвал(а) «${guess}» — мимо.`
              );
              await this.advanceTurn(room);
            }
          } catch (err) {
            room.aiBusy = false;
            this.send(ws, {
              type: 'error',
              message: err instanceof Error ? err.message : 'Ошибка проверки.',
            });
            this.broadcastState();
          }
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
        const target = room.players.find(
          (p) => p.id === room.pendingGuess.playerId
        );
        const guessedText = room.pendingGuess.guess;
        room.pendingGuess = null;
        if (target && msg.accepted) {
          await this.markPlayerGuessed(
            room,
            target,
            `Подтверждено игроком ${actor.name}.`
          );
        } else {
          this.pushChat(
            room,
            actor.id,
            actor.name,
            'guess',
            `${actor.name} отклонил(а) вариант «${guessedText}».`
          );
          await this.advanceTurn(room);
        }
        break;
      }

      case 'end_turn': {
        if (room.phase === 'PLAYING' && room.currentTurnPlayerId === actor.id) {
          await this.advanceTurn(room);
        }
        break;
      }

      case 'send_chat': {
        const text = (msg.text || '').trim().slice(0, 240);
        if (!text) return;
        this.pushChat(room, actor.id, actor.name, 'chat', text);
        await this.saveRoom();
        this.broadcastState();
        break;
      }

      case 'add_bot': {
        if (!actor.isHost || room.phase !== 'LOBBY') return;
        if (room.players.length >= MAX_PLAYERS) {
          this.send(ws, { type: 'error', message: 'Комната заполнена (максимум 10 игроков).' });
          return;
        }
        const existing = new Set(room.players.map((p) => p.name));
        const botName =
          BOT_NAMES.find((n) => !existing.has(n)) ||
          `Бот #${room.players.filter((p) => p.isBot).length + 1}`;
        room.players.push({
          id: crypto.randomUUID().slice(0, 12),
          name: botName,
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
        });
        this.pushChat(room, 'system', 'Лобби', 'system', `${botName} (ИИ) сел за стол.`);
        await this.saveRoom();
        this.broadcastState();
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
        this.pushChat(room, 'system', 'Лобби', 'system', `${removed.name} убран со стола.`);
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
        room.botActionAt = null;
        room.activeQuestion = null;
        room.pendingGuess = null;
        await this.state.storage.deleteAlarm();
        await this.saveRoom();
        this.broadcastState();
        break;
      }
    }
  }
}
