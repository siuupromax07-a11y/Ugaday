(() => {
  'use strict';

  const QUICK_QUESTIONS = [
    'Я человек?',
    'Я вымышленный персонаж?',
    'Я существую в реальности?',
    'Я из фильма или сериала?',
    'Я мужчина?',
    'Я живу в наше время?',
    'У меня есть суперспособности?',
    'Я знаменитость?',
  ];

  const FRIEND_IDEAS = [
    'Шерлок Холмс',
    'Илон Маск',
    'Дарт Вейдер',
    'Шрек',
    'Клеопатра',
    'Человек-паук',
  ];

  const $ = (id) => document.getElementById(id);

  const state = {
    ws: null,
    playerId: null,
    room: null,
    serverOffset: 0,
    mode: 'ai',
    duration: 45,
    workerUrl: localStorage.getItem('ktoya_worker_url') || '',
    muted: false,
    manualClose: false,
    joinParams: null,
    prevTurnId: null,
    prevHintsCount: 0,
    timerInterval: null,
  };

  // --- Sound FX ---
  let audioCtx = null;
  function beep(freq, duration, delay = 0) {
    if (state.muted) return;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    if (!audioCtx) audioCtx = new Ctx();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const now = audioCtx.currentTime + delay;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.06, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  function showToast(message, tone = 'info') {
    const el = document.createElement('div');
    el.className = `toast ${tone}`;
    el.textContent = message;
    $('toast-container').appendChild(el);
    setTimeout(() => el.remove(), 4000);
  }

  function copyTextSafe(text) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text).catch(() => fallbackCopy(text));
    }
    return fallbackCopy(text);
  }

  function fallbackCopy(text) {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.focus();
    area.select();
    try {
      document.execCommand('copy');
    } finally {
      area.remove();
    }
    return Promise.resolve();
  }

  function genCode() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let out = '';
    for (let i = 0; i < 5; i++) out += chars[Math.floor(Math.random() * chars.length)];
    return out;
  }

  function send(payload) {
    if (state.ws && state.ws.readyState === WebSocket.OPEN) {
      state.ws.send(JSON.stringify(payload));
    }
  }

  function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str == null ? '' : String(str);
    return div.innerHTML;
  }

  function buildWsEndpoint(roomCode) {
    if (state.workerUrl.trim()) {
      let clean = state.workerUrl.trim();
      if (!/^wss?:\/\//i.test(clean)) {
        clean = /^https?:\/\//i.test(clean)
          ? clean.replace(/^http/i, 'ws')
          : `wss://${clean}`;
      }
      const parsed = new URL(clean);
      if (!parsed.pathname || parsed.pathname === '/') {
        parsed.pathname = '/ws';
      }
      parsed.searchParams.set('room', roomCode);
      return parsed.toString();
    }
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${location.host}/ws?room=${encodeURIComponent(roomCode)}`;
  }

  function connect(params) {
    state.joinParams = params;
    state.manualClose = false;
    if (state.ws) {
      state.manualClose = true;
      state.ws.close();
      state.manualClose = false;
    }

    let endpoint;
    try {
      endpoint = buildWsEndpoint(params.roomCode);
    } catch {
      showToast('Некорректный адрес Cloudflare Worker (нужен wss://.../ws)', 'error');
      return;
    }

    const storedId = sessionStorage.getItem(`ktoya_pid_${params.roomCode}`) || undefined;
    let ws;
    try {
      ws = new WebSocket(endpoint);
    } catch {
      showToast('Не удалось открыть WebSocket-соединение.', 'error');
      return;
    }

    state.ws = ws;
    let didOpen = false;
    $('btn-join').disabled = true;
    $('btn-join').textContent = 'Подключение...';

    const timeoutId = setTimeout(() => {
      if (!didOpen && ws.readyState !== WebSocket.OPEN) {
        ws.close();
      }
    }, 6000);

    ws.onopen = () => {
      didOpen = true;
      clearTimeout(timeoutId);
      $('btn-join').disabled = false;
      $('btn-join').textContent = 'Войти за стол';
      ws.send(
        JSON.stringify({
          type: 'join_room',
          roomCode: params.roomCode,
          playerName: params.playerName,
          playerId: storedId,
          mode: params.mode,
          category: params.category,
          turnDurationSec: params.turnDurationSec,
        })
      );
    };

    ws.onmessage = (ev) => {
      let msg;
      try {
        msg = JSON.parse(String(ev.data));
      } catch {
        return;
      }
      if (msg.type === 'joined') {
        state.playerId = msg.playerId;
        sessionStorage.setItem(`ktoya_pid_${msg.roomCode}`, msg.playerId);
      } else if (msg.type === 'state') {
        state.serverOffset = msg.state.serverTime - Date.now();
        state.room = msg.state;
        const url = new URL(location.href);
        url.searchParams.set('room', msg.state.roomCode);
        history.replaceState({}, '', url.toString());

        if (
          msg.state.phase === 'PLAYING' &&
          msg.state.currentTurnPlayerId &&
          msg.state.currentTurnPlayerId !== state.prevTurnId
        ) {
          if (msg.state.currentTurnPlayerId === state.playerId) {
            beep(523, 0.14);
            beep(659, 0.18, 0.09);
          }
          state.prevTurnId = msg.state.currentTurnPlayerId;
        }
        if (msg.state.myHints.length > state.prevHintsCount) {
          beep(784, 0.16);
        }
        state.prevHintsCount = msg.state.myHints.length;
        renderRoom();
      } else if (msg.type === 'error') {
        showToast(msg.message, 'error');
      } else if (msg.type === 'toast') {
        showToast(msg.message, msg.tone || 'info');
        if (msg.tone === 'success') {
          beep(523, 0.12);
          beep(659, 0.12, 0.08);
          beep(784, 0.2, 0.16);
        }
      }
    };

    ws.onclose = () => {
      clearTimeout(timeoutId);
      $('btn-join').disabled = false;
      $('btn-join').textContent = 'Войти за стол';
      if (state.manualClose) return;
      if (!didOpen) {
        showToast(
          'Сервер /ws недоступен. Укажите адрес Cloudflare Worker или деплойте через wrangler.toml.',
          'error'
        );
        return;
      }
      if (state.joinParams) {
        setTimeout(() => {
          if (state.joinParams && !state.manualClose) connect(state.joinParams);
        }, 2000);
      }
    };
  }

  function leaveRoom() {
    state.manualClose = true;
    state.joinParams = null;
    if (state.ws) state.ws.close();
    state.ws = null;
    state.room = null;
    state.playerId = null;
    $('view-room').classList.add('hidden');
    $('view-landing').classList.remove('hidden');
    $('btn-top-action').textContent = 'Новая комната';
    const url = new URL(location.href);
    url.searchParams.delete('room');
    history.replaceState({}, '', url.toString());
  }

  function startTimerLoop() {
    if (state.timerInterval) clearInterval(state.timerInterval);
    state.timerInterval = setInterval(() => {
      const r = state.room;
      if (!r || !r.turnEndsAt || r.phase !== 'PLAYING') return;
      const left = Math.max(0, r.turnEndsAt - (Date.now() + state.serverOffset));
      const secs = Math.ceil(left / 1000);
      const mins = Math.floor(secs / 60);
      const rem = secs % 60;
      $('timer-value').textContent = `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
      const urgent = secs <= 10;
      $('timer-value').classList.toggle('urgent', urgent);
      $('timer-fill').classList.toggle('urgent', urgent);
      $('timer-status-text').textContent = urgent ? 'Мало времени' : 'Таймер хода';
      const pct = Math.min(100, Math.max(0, (left / (r.turnDurationSec * 1000)) * 100));
      $('timer-fill').style.transform = `scaleX(${pct / 100})`;
    }, 200);
  }

  function renderRoom() {
    const r = state.room;
    if (!r) return;
    $('view-landing').classList.add('hidden');
    $('view-room').classList.remove('hidden');
    $('btn-top-action').textContent = 'Покинуть стол';

    const me = r.players.find((p) => p.id === state.playerId);
    const isHost = Boolean(me && me.isHost);
    const isMyTurn = Boolean(r.phase === 'PLAYING' && r.currentTurnPlayerId === state.playerId && me && !me.guessed);
    const activePlayer = r.players.find((p) => p.id === r.currentTurnPlayerId);

    $('room-meta').innerHTML = `<strong class="mono text-amber">Комната ${escapeHtml(r.roomCode)}</strong> · Раунд ${r.roundNumber} · ${r.players.length}/10 игроков · ${r.mode === 'ai' ? 'Загадывает ИИ' : 'Загадывают друзья'}`;

    const inviteUrl = new URL(location.href);
    inviteUrl.searchParams.set('room', r.roomCode);
    $('invite-url-input').value = inviteUrl.toString();

    // Phases visibility
    $('phase-lobby').classList.toggle('hidden', r.phase !== 'LOBBY');
    $('phase-assigning').classList.toggle('hidden', r.phase !== 'ASSIGNING');
    $('turn-banner').classList.toggle('hidden', r.phase !== 'PLAYING');
    $('phase-gameover').classList.toggle('hidden', r.phase !== 'GAME_OVER');
    $('players-grid').classList.toggle('hidden', r.phase === 'GAME_OVER');
    $('turn-console').classList.toggle('hidden', !isMyTurn);

    if (r.phase === 'LOBBY') {
      $('btn-add-bot').classList.toggle('hidden', !isHost);
      $('btn-add-bot').disabled = r.players.length >= 10;
      $('btn-start-game').classList.toggle('hidden', !isHost);
      $('btn-start-game').disabled = r.aiBusy;
      $('btn-start-game').textContent = r.aiBusy ? 'ИИ раздаёт роли...' : 'Начать игру';
      $('host-settings').classList.toggle('hidden', !isHost);
      $('guest-waiting').classList.toggle('hidden', isHost);
      $('room-mode').value = r.mode;
      $('room-category').value = r.category;
      $('room-category').disabled = r.mode !== 'ai';
      $('room-timer').value = String(r.turnDurationSec);
    }

    if (r.phase === 'ASSIGNING') {
      const done = Boolean(me && me.hasAssignedTarget);
      $('assign-done').classList.toggle('hidden', !done);
      $('assign-form').classList.toggle('hidden', done);
      if (r.assignmentTarget) {
        $('assign-title').textContent = `Придумайте персонажа для соседа: ${r.assignmentTarget.name}`;
      }
    }

    if (r.phase === 'PLAYING') {
      $('turn-player-title').textContent = isMyTurn
        ? 'Ваш ход — задайте вопрос или назовите себя'
        : `Ходит ${activePlayer ? activePlayer.name : 'игрок'}`;
    }

    // Active question
    const aq = r.activeQuestion;
    $('active-question-card').classList.toggle('hidden', !(r.phase === 'PLAYING' && aq));
    if (r.phase === 'PLAYING' && aq) {
      const yesC = aq.votes.filter((v) => v.vote === 'yes').length;
      const noC = aq.votes.filter((v) => v.vote === 'no').length;
      const maybeC = aq.votes.filter((v) => v.vote === 'maybe').length;
      const myVote = (aq.votes.find((v) => v.playerId === state.playerId) || {}).vote;
      $('aq-asker').textContent = `Вопрос игрока ${aq.askerName}`;
      $('aq-counts').textContent = `Да: ${yesC} · Нет: ${noC} · Частично: ${maybeC}`;
      $('aq-text').textContent = `«${aq.text}»`;
      const aiEl = $('aq-ai-answer');
      if (aq.aiAnswer) {
        aiEl.classList.remove('hidden');
        const label = aq.aiAnswer.vote === 'yes' ? 'Да' : aq.aiAnswer.vote === 'no' ? 'Нет' : 'Частично';
        aiEl.textContent = `ИИ-ведущий: ${label}${aq.aiAnswer.note ? ` · ${aq.aiAnswer.note}` : ''}`;
      } else {
        aiEl.classList.add('hidden');
      }
      const voteRow = $('aq-vote-row');
      voteRow.classList.toggle('hidden', aq.askerId === state.playerId);
      voteRow.querySelectorAll('.vote-btn').forEach((btn) => {
        btn.classList.toggle('selected', btn.dataset.vote === myVote);
      });
    }

    // Pending guess
    const pg = r.pendingGuess;
    $('pending-guess-bar').classList.toggle('hidden', !(r.phase === 'PLAYING' && pg));
    if (r.phase === 'PLAYING' && pg) {
      $('pending-guess-text').textContent = `${pg.playerName} называет: «${pg.guess}»`;
      $('pending-guess-actions').classList.toggle('hidden', pg.playerId === state.playerId);
    }

    // Players grid
    if (r.phase !== 'GAME_OVER') {
      const grid = $('players-grid');
      grid.innerHTML = '';
      r.players.forEach((p) => {
        const isMe = p.id === state.playerId;
        const isTurn = p.id === r.currentTurnPlayerId && r.phase === 'PLAYING';
        const card = document.createElement('div');
        card.className = `seat-card${isTurn ? ' active-turn' : ''}`;

        let bodyHtml = '';
        if (r.phase === 'LOBBY') {
          bodyHtml = `<div class="seat-box-muted">Ожидание начала раунда</div>`;
        } else if (r.phase === 'ASSIGNING') {
          bodyHtml = `<div class="seat-box-muted">${p.hasAssignedTarget ? 'Загадал(а) соседу' : 'Придумывает персонажа...'}</div>`;
        } else if (isMe && !p.guessed) {
          bodyHtml = `<div class="secret-card-back" style="min-height:96px"><div class="secret-label">Ваш персонаж скрыт</div><div class="secret-sub">Задавайте вопросы</div></div>`;
        } else if (p.character) {
          bodyHtml = `<div class="seat-card-ivory${p.guessed ? ' guessed' : ''}"><div class="card-kicker">${escapeHtml(p.characterCategory || p.assignedBy || 'Персонаж')} · Вопр: ${p.questionsAsked}</div><div class="card-title">${escapeHtml(p.character)}</div></div>`;
        } else {
          bodyHtml = `<div class="seat-box-muted">Без карты</div>`;
        }

        const hintAction =
          r.phase === 'PLAYING' && !isMe && !p.guessed && r.mode === 'friends'
            ? `<button type="button" class="btn btn-ghost btn-sm js-friend-hint" data-target="${escapeHtml(p.id)}">Дать подсказку</button>`
            : '';

        const removeBotBtn =
          isHost && p.isBot && r.phase === 'LOBBY'
            ? `<button type="button" class="btn btn-ghost btn-sm js-remove-bot" data-bot="${escapeHtml(p.id)}">✕</button>`
            : '';

        card.innerHTML = `
          <div class="seat-head">
            <div>
              <div class="seat-name">${escapeHtml(p.name)}${isMe ? ' · Вы' : ''}</div>
              <div class="seat-sub">${p.isHost ? 'Хост' : p.isBot ? 'ИИ-бот' : `Место ${p.seatIndex + 1}`}${p.score > 0 ? ` · ${p.score} очк.` : ''}</div>
            </div>
            ${removeBotBtn || (isTurn ? '<span class="text-amber muted-xs font-bold">Ход</span>' : p.guessed ? `<span class="text-emerald muted-xs font-bold">#${p.guessRank || 1}</span>` : '')}
          </div>
          ${bodyHtml}
          ${hintAction}
        `;
        grid.appendChild(card);
      });
    }

    // Hints tray
    const showHints = r.phase === 'PLAYING' && me && (r.myHints.length > 0 || !me.guessed);
    $('hints-tray').classList.toggle('hidden', !showHints);
    if (showHints && me) {
      $('hints-counter').textContent = ` · ${me.hintsUsed}/${me.maxHints}`;
      $('btn-request-hint').classList.toggle('hidden', me.guessed);
      $('btn-request-hint').disabled = r.aiBusy || me.hintsUsed >= me.maxHints;
      $('btn-request-hint').textContent =
        r.aiBusy
          ? 'Думаем...'
          : me.hintsUsed >= me.maxHints
            ? 'Подсказки закончились'
            : 'Попросить подсказку у ИИ';
      const list = $('hints-list');
      list.innerHTML = r.myHints.length
        ? r.myHints
            .map((h) => `<li><span>${escapeHtml(h.text)}</span><span class="muted-xs">${escapeHtml(h.from)}</span></li>`)
            .join('')
        : '<li class="muted-xs">Пока нет подсказок.</li>';
    }

    // Game Over
    if (r.phase === 'GAME_OVER') {
      $('gameover-title').textContent = `Итоги раунда ${r.roundNumber}`;
      $('btn-next-round').classList.toggle('hidden', !isHost);
      const sorted = [...r.players].sort((a, b) => (b.score || 0) - (a.score || 0));
      $('leaderboard-body').innerHTML = sorted
        .map(
          (p, i) => `<tr>
          <td>${i + 1}. ${escapeHtml(p.name)}</td>
          <td class="text-amber font-bold">${escapeHtml(p.character || '—')}</td>
          <td class="num">${p.questionsAsked}</td>
          <td class="num">${p.hintsUsed}</td>
          <td class="num text-emerald font-bold">${p.score}</td>
        </tr>`
        )
        .join('');
    }

    // Chat
    $('chat-count').textContent = `${r.chat.length}`;
    const chatList = $('chat-list');
    chatList.innerHTML = r.chat
      .map((m) => {
        const cls = m.type === 'system' ? 'system' : m.senderId === state.playerId ? 'mine' : '';
        const t = new Date(m.timestamp).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
        if (m.type === 'system') {
          return `<div class="chat-item system"><span>${escapeHtml(m.text)}</span> <span class="mono">${t}</span></div>`;
        }
        return `<div class="chat-item ${cls}"><div class="chat-meta"><span>${escapeHtml(m.senderName)}</span><span class="mono">${t}</span></div><div>${escapeHtml(m.text)}</div></div>`;
      })
      .join('');
    chatList.scrollTop = chatList.scrollHeight;
  }

  // --- Wire Static UI ---
  const urlRoom = new URLSearchParams(location.search).get('room');
  $('input-room').value = urlRoom ? urlRoom.toUpperCase().slice(0, 12) : genCode();
  $('input-name').value = localStorage.getItem('ktoya_player_name') || '';
  $('input-worker-url').value = state.workerUrl;
  $('ws-mode-label').textContent = state.workerUrl
    ? 'Сервер: Cloudflare Worker'
    : 'Сервер: текущий домен (/ws)';

  QUICK_QUESTIONS.forEach((q) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip';
    b.textContent = q;
    b.onclick = () => send({ type: 'ask_question', text: q });
    $('quick-questions').appendChild(b);
  });

  FRIEND_IDEAS.forEach((idea) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip';
    b.textContent = idea;
    b.onclick = () => {
      $('input-assign').value = idea;
    };
    $('idea-chips').appendChild(b);
  });

  $('mode-segmented').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-mode]');
    if (!btn) return;
    state.mode = btn.dataset.mode;
    $('mode-segmented').querySelectorAll('button').forEach((b) => b.classList.toggle('active', b === btn));
    $('select-category').disabled = state.mode !== 'ai';
  });

  $('timer-segmented').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-sec]');
    if (!btn) return;
    state.duration = Number(btn.dataset.sec);
    $('timer-segmented').querySelectorAll('button').forEach((b) => b.classList.toggle('active', b === btn));
  });

  $('btn-gen-code').onclick = () => {
    $('input-room').value = genCode();
    $('input-name').focus();
  };

  $('btn-top-action').onclick = () => {
    if (state.room) leaveRoom();
    else {
      $('input-room').value = genCode();
      $('input-name').focus();
    }
  };

  $('brand-home').onclick = (e) => {
    e.preventDefault();
    if (state.room) leaveRoom();
  };

  $('join-form').onsubmit = (e) => {
    e.preventDefault();
    const playerName = $('input-name').value.trim();
    const roomCode = $('input-room').value.trim().toUpperCase();
    if (!playerName || !roomCode) return;
    localStorage.setItem('ktoya_player_name', playerName);
    connect({
      roomCode,
      playerName,
      mode: state.mode,
      category: $('select-category').value,
      turnDurationSec: state.duration,
    });
  };

  $('btn-copy-invite').onclick = () => {
    $('invite-bar').classList.toggle('hidden');
    copyTextSafe($('invite-url-input').value).then(() => {
      showToast('Ссылка-приглашение скопирована!', 'success');
    });
  };

  $('btn-copy-url-inline').onclick = () => {
    $('invite-url-input').select();
    copyTextSafe($('invite-url-input').value).then(() => {
      showToast('Ссылка скопирована!', 'success');
    });
  };

  $('btn-mute').onclick = () => {
    state.muted = !state.muted;
    $('btn-mute').textContent = state.muted ? 'Звук: Выкл' : 'Звук: Вкл';
  };

  $('btn-add-bot').onclick = () => send({ type: 'add_bot' });
  $('btn-start-game').onclick = () => send({ type: 'start_game' });
  $('room-mode').onchange = (e) => send({ type: 'update_settings', mode: e.target.value });
  $('room-category').onchange = (e) => send({ type: 'update_settings', category: e.target.value });
  $('room-timer').onchange = (e) => send({ type: 'update_settings', turnDurationSec: Number(e.target.value) });

  $('assign-form').onsubmit = (e) => {
    e.preventDefault();
    if (!state.room || !state.room.assignmentTarget) return;
    const val = $('input-assign').value.trim();
    if (val.length < 2) return;
    send({ type: 'submit_assignment', targetPlayerId: state.room.assignmentTarget.id, character: val });
    $('input-assign').value = '';
  };

  $('aq-vote-row').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-vote]');
    if (!btn || !state.room || !state.room.activeQuestion) return;
    send({ type: 'vote_question', questionId: state.room.activeQuestion.id, vote: btn.dataset.vote });
  });

  $('players-grid').addEventListener('click', (e) => {
    const remBtn = e.target.closest('.js-remove-bot');
    if (remBtn) {
      send({ type: 'remove_bot', botId: remBtn.dataset.bot });
      return;
    }
    const btn = e.target.closest('.js-friend-hint');
    if (!btn) return;
    const card = btn.closest('.seat-card');
    if (!card || card.querySelector('.js-hint-form')) return;
    const targetId = btn.dataset.target;
    btn.classList.add('hidden');
    const form = document.createElement('form');
    form.className = 'input-row js-hint-form';
    form.innerHTML = `<input type="text" maxlength="140" placeholder="Намёк без имени..." /><button type="submit" class="btn btn-amber btn-sm">ОК</button>`;
    form.onsubmit = (ev) => {
      ev.preventDefault();
      const val = form.querySelector('input').value.trim();
      if (val) send({ type: 'send_custom_hint', targetPlayerId: targetId, text: val });
      form.remove();
      btn.classList.remove('hidden');
    };
    card.appendChild(form);
    form.querySelector('input').focus();
  });

  $('btn-accept-guess').onclick = () => {
    if (state.room && state.room.pendingGuess) {
      send({ type: 'confirm_guess', playerId: state.room.pendingGuess.playerId, accepted: true });
    }
  };
  $('btn-reject-guess').onclick = () => {
    if (state.room && state.room.pendingGuess) {
      send({ type: 'confirm_guess', playerId: state.room.pendingGuess.playerId, accepted: false });
    }
  };

  $('btn-request-hint').onclick = () => send({ type: 'request_hint' });
  $('btn-end-turn').onclick = () => send({ type: 'end_turn' });
  $('btn-next-round').onclick = () => send({ type: 'next_round' });

  $('question-form').onsubmit = (e) => {
    e.preventDefault();
    const val = $('input-question').value.trim();
    if (!val) return;
    send({ type: 'ask_question', text: val });
    $('input-question').value = '';
  };

  $('guess-form').onsubmit = (e) => {
    e.preventDefault();
    const val = $('input-guess').value.trim();
    if (!val) return;
    send({ type: 'submit_guess', guess: val });
    $('input-guess').value = '';
  };

  $('chat-form').onsubmit = (e) => {
    e.preventDefault();
    const val = $('input-chat').value.trim();
    if (!val) return;
    send({ type: 'send_chat', text: val });
    $('input-chat').value = '';
  };

  // Modals
  const openModal = (id) => $(id).classList.remove('hidden');
  const closeModal = (id) => $(id).classList.add('hidden');
  $('btn-open-rules').onclick = () => openModal('modal-rules');
  $('btn-open-worker').onclick = () => openModal('modal-worker');
  $('btn-config-worker').onclick = () => openModal('modal-worker');
  document.querySelectorAll('[data-close-modal]').forEach((el) => {
    el.onclick = () => closeModal(el.dataset.closeModal);
  });

  $('btn-worker-save').onclick = () => {
    state.workerUrl = $('input-worker-url').value.trim();
    if (state.workerUrl) localStorage.setItem('ktoya_worker_url', state.workerUrl);
    else localStorage.removeItem('ktoya_worker_url');
    $('ws-mode-label').textContent = state.workerUrl
      ? 'Сервер: Cloudflare Worker'
      : 'Сервер: текущий домен (/ws)';
    closeModal('modal-worker');
  };

  $('btn-worker-reset').onclick = () => {
    $('input-worker-url').value = '';
    state.workerUrl = '';
    localStorage.removeItem('ktoya_worker_url');
    $('ws-mode-label').textContent = 'Сервер: текущий домен (/ws)';
    closeModal('modal-worker');
  };

  startTimerLoop();
})();
