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

export function useGameSocket() {
  const [status, setStatus] = useState<'disconnected' | 'connecting' | 'connected'>('disconnected');
  const [playerId, setPlayerId] = useState<string | null>(null);
  const [roomState, setRoomState] = useState<RoomStateView | null>(null);
  const [serverTimeOffset, setServerTimeOffset] = useState(0);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const wsRef = useRef<WebSocket | null>(null);
  const joinParamsRef = useRef<JoinParams | null>(null);
  const playerIdRef = useRef<string | null>(null);
  const manualCloseRef = useRef(false);
  const reconnectTimerRef = useRef<number | null>(null);
  const prevTurnIdRef = useRef<string | null>(null);
  const prevHintCountRef = useRef<number>(0);

  const pushToast = useCallback((tone: ToastItem['tone'], message: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-3), { id, tone, message }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4200);
  }, []);

  const send = useCallback((msg: ClientMessage) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(msg));
    }
  }, []);

  const openSocket = useCallback(
    (params: JoinParams) => {
      if (reconnectTimerRef.current) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      if (wsRef.current) {
        manualCloseRef.current = true;
        wsRef.current.close();
      }
      manualCloseRef.current = false;
      setStatus('connecting');

      const storedId =
        sessionStorage.getItem(`ktoya_pid_${params.roomCode.toUpperCase()}`) ||
        playerIdRef.current ||
        undefined;

      let wsEndpoint: string;
      if (params.workerUrl && params.workerUrl.trim()) {
        const cleanBase = params.workerUrl.trim().replace(/\/+$/, '');
        const sep = cleanBase.includes('?') ? '&' : '?';
        wsEndpoint = `${cleanBase}${sep}room=${encodeURIComponent(params.roomCode.toUpperCase())}`;
      } else {
        const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        wsEndpoint = `${proto}//${window.location.host}/ws`;
      }

      const ws = new WebSocket(wsEndpoint);
      wsRef.current = ws;

      ws.onopen = () => {
        setStatus('connected');
        ws.send(
          JSON.stringify({
            type: 'join_room',
            roomCode: params.roomCode,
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

          // Sound feedback on turn change or new hint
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
          pushToast('error', msg.message);
        } else if (msg.type === 'toast') {
          pushToast(msg.tone, msg.message);
          if (msg.tone === 'success') {
            soundFX.playSuccess();
          }
        }
      };

      ws.onclose = () => {
        setStatus('disconnected');
        if (!manualCloseRef.current && joinParamsRef.current) {
          reconnectTimerRef.current = window.setTimeout(() => {
            if (joinParamsRef.current) {
              openSocket(joinParamsRef.current);
            }
          }, 1800);
        }
      };

      ws.onerror = () => {
        // Error handled on close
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
    if (reconnectTimerRef.current) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }
    playerIdRef.current = null;
    prevTurnIdRef.current = null;
    prevHintCountRef.current = 0;
    setPlayerId(null);
    setRoomState(null);
    setStatus('disconnected');
  }, []);

  useEffect(() => {
    return () => {
      manualCloseRef.current = true;
      if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
      if (wsRef.current) wsRef.current.close();
    };
  }, []);

  return {
    status,
    playerId,
    roomState,
    serverTimeOffset,
    toasts,
    connectAndJoin,
    leaveRoom,
    send,
    pushToast,
  };
}
