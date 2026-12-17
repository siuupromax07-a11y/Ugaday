import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  CategoryId,
  ClientMessage,
  GameMode,
  RoomStateView,
  ServerMessage,
} from '../shared/protocol';
import { soundFX } from '../utils/sound';

export interface ToastItem {
  id: string;
  tone: 'info' | 'success' | 'error';
  message: string;
}

export interface JoinParams {
  roomCode: string;
  playerName: string;
  mode?: GameMode;
  category?: CategoryId;
  turnDurationSec?: number;
  workerUrl?: string;
}

export function normalizeWorkerWsUrl(rawUrl: string, roomCode: string): string {
  let clean = rawUrl.trim();
  if (!/^wss?:\/\//i.test(clean)) {
    if (/^https?:\/\//i.test(clean)) {
      clean = clean.replace(/^http/i, 'ws');
    } else {
      clean = `wss://${clean}`;
    }
  }
  const parsed = new URL(clean);
  if (!parsed.pathname || parsed.pathname === '/') {
    parsed.pathname = '/ws';
  }
  parsed.searchParams.set('room', roomCode.toUpperCase());
  return parsed.toString();
}

export function useGameSocket() {
  const [status, setStatus] = useState<'disconnected' | 'connecting' | 'connected'>('disconnected');
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [playerId, setPlayerId] = useState<string | null>(null);
  const [roomState, setRoomState] = useState<RoomStateView | null>(null);
  const [serverTimeOffset, setServerTimeOffset] = useState(0);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const wsRef = useRef<WebSocket | null>(null);
  const joinParamsRef = useRef<JoinParams | null>(null);
  const playerIdRef = useRef<string | null>(null);
  const manualCloseRef = useRef(false);
  const reconnectTimerRef = useRef<number | null>(null);
  const connectTimeoutRef = useRef<number | null>(null);
  const prevTurnIdRef = useRef<string | null>(null);
  const prevHintCountRef = useRef<number>(0);

  const pushToast = useCallback((tone: ToastItem['tone'], message: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-3), { id, tone, message }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const send = useCallback((msg: ClientMessage) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(msg));
    }
  }, []);

  const clearTimers = () => {
    if (reconnectTimerRef.current) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    if (connectTimeoutRef.current) {
      window.clearTimeout(connectTimeoutRef.current);
      connectTimeoutRef.current = null;
    }
  };

  const openSocket = useCallback(
    (params: JoinParams) => {
      clearTimers();
      if (wsRef.current) {
        manualCloseRef.current = true;
        wsRef.current.close();
      }
      manualCloseRef.current = false;
      setConnectionError(null);
      setStatus('connecting');

      const upperRoom = params.roomCode.toUpperCase();
      const storedId =
        sessionStorage.getItem(`ktoya_pid_${upperRoom}`) ||
        playerIdRef.current ||
        undefined;

      let wsEndpoint: string;
      try {
        if (params.workerUrl && params.workerUrl.trim()) {
          wsEndpoint = normalizeWorkerWsUrl(params.workerUrl, upperRoom);
        } else {
          const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
          wsEndpoint = `${proto}//${window.location.host}/ws?room=${encodeURIComponent(upperRoom)}`;
        }
      } catch {
        setStatus('disconnected');
        const msg = 'Некорректный адрес Cloudflare Worker. Укажите ссылку вида wss://имя.workers.dev/ws';
        setConnectionError(msg);
        pushToast('error', msg);
        return;
      }

      let ws: WebSocket;
      try {
        ws = new WebSocket(wsEndpoint);
      } catch {
        setStatus('disconnected');
        const msg = 'Не удалось открыть WebSocket-соединение с этим адресом.';
        setConnectionError(msg);
        pushToast('error', msg);
        return;
      }

      wsRef.current = ws;
      let didOpen = false;

      connectTimeoutRef.current = window.setTimeout(() => {
        if (!didOpen && ws.readyState !== WebSocket.OPEN) {
          ws.close();
        }
      }, 6000);

      ws.onopen = () => {
        didOpen = true;
        if (connectTimeoutRef.current) {
          window.clearTimeout(connectTimeoutRef.current);
          connectTimeoutRef.current = null;
        }
        setConnectionError(null);
        setStatus('connected');
        ws.send(
          JSON.stringify({
            type: 'join_room',
            roomCode: upperRoom,
            playerName: params.playerName,
            playerId: storedId,
            mode: params.mode,
            category: params.category,
            turnDurationSec: params.turnDurationSec,
          } satisfies ClientMessage)
        );
      };

      ws.onmessage = (ev) => {
        let msg: ServerMessage;
        try {
          msg = JSON.parse(String(ev.data)) as ServerMessage;
        } catch {
          return;
        }
        if (msg.type === 'joined') {
          playerIdRef.current = msg.playerId;
          setPlayerId(msg.playerId);
          sessionStorage.setItem(`ktoya_pid_${msg.roomCode}`, msg.playerId);
        } else if (msg.type === 'state') {
          setServerTimeOffset(msg.state.serverTime - Date.now());
          setRoomState(msg.state);

          if (
            msg.state.phase === 'PLAYING' &&
            msg.state.currentTurnPlayerId &&
            msg.state.currentTurnPlayerId !== prevTurnIdRef.current
          ) {
            if (msg.state.currentTurnPlayerId === playerIdRef.current) {
              soundFX.playTurnStart();
            }
            prevTurnIdRef.current = msg.state.currentTurnPlayerId;
          }
          if (msg.state.myHints.length > prevHintCountRef.current) {
            soundFX.playHint();
          }
          prevHintCountRef.current = msg.state.myHints.length;
        } else if (msg.type === 'error') {
          setConnectionError(msg.message);
          pushToast('error', msg.message);
        } else if (msg.type === 'toast') {
          pushToast(msg.tone, msg.message);
          if (msg.tone === 'success') {
            soundFX.playSuccess();
          }
        }
      };

      ws.onclose = () => {
        if (connectTimeoutRef.current) {
          window.clearTimeout(connectTimeoutRef.current);
          connectTimeoutRef.current = null;
        }
        setStatus('disconnected');

        if (manualCloseRef.current) {
          return;
        }

        if (!didOpen) {
          const isPages = window.location.hostname.endsWith('.pages.dev');
          const msg = isPages
            ? 'На Cloudflare Pages работает только статика (без WebSocket /ws). Деплойте репозиторий как Cloudflare Worker (через wrangler.toml) или укажите wss:// адрес воркера.'
            : 'Сервер комнаты (/ws) не отвечает. Если сайт задеплоен как статика, подключите Cloudflare Worker URL в настройках ниже.';
          setConnectionError(msg);
          pushToast('error', 'Не удалось подключиться к комнате (/ws).');
          return;
        }

        if (joinParamsRef.current) {
          reconnectTimerRef.current = window.setTimeout(() => {
            if (joinParamsRef.current && !manualCloseRef.current) {
              openSocket(joinParamsRef.current);
            }
          }, 1800);
        }
      };

      ws.onerror = () => {
        // Handled cleanly in onclose
      };
    },
    [pushToast]
  );

  const connectAndJoin = useCallback(
    (params: JoinParams) => {
      joinParamsRef.current = params;
      openSocket(params);
    },
    [openSocket]
  );

  const leaveRoom = useCallback(() => {
    manualCloseRef.current = true;
    joinParamsRef.current = null;
    clearTimers();
    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }
    playerIdRef.current = null;
    prevTurnIdRef.current = null;
    prevHintCountRef.current = 0;
    setPlayerId(null);
    setRoomState(null);
    setConnectionError(null);
    setStatus('disconnected');
  }, []);

  useEffect(() => {
    return () => {
      manualCloseRef.current = true;
      clearTimers();
      if (wsRef.current) wsRef.current.close();
    };
  }, []);

  return {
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
    clearConnectionError: () => setConnectionError(null),
  };
}
