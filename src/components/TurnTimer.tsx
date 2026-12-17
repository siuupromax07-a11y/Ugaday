import { memo, useEffect, useRef, useState } from 'react';
import { Clock } from 'lucide-react';
import { soundFX } from '../utils/sound';

interface TurnTimerProps {
  turnEndsAt: number | null;
  serverTimeOffset: number;
  totalDurationSec: number;
  isMyTurn: boolean;
}

export const TurnTimer = memo(function TurnTimer({
  turnEndsAt,
  serverTimeOffset,
  totalDurationSec,
  isMyTurn,
}: TurnTimerProps) {
  const [remainingMs, setRemainingMs] = useState<number>(0);
  const lastTickSecRef = useRef<number>(-1);

  useEffect(() => {
    if (!turnEndsAt) {
      setRemainingMs(0);
      lastTickSecRef.current = -1;
      return;
    }

    const update = () => {
      const nowServer = Date.now() + serverTimeOffset;
      const left = Math.max(0, turnEndsAt - nowServer);
      setRemainingMs(left);
      const sec = Math.ceil(left / 1000);
      if (isMyTurn && sec > 0 && sec <= 5 && sec !== lastTickSecRef.current) {
        lastTickSecRef.current = sec;
        soundFX.playTick();
      }
    };

    update();
    const id = window.setInterval(update, 200);
    return () => window.clearInterval(id);
  }, [turnEndsAt, serverTimeOffset, isMyTurn]);

  if (!turnEndsAt) return null;

  const seconds = Math.ceil(remainingMs / 1000);
  const pct = Math.min(100, Math.max(0, (remainingMs / (totalDurationSec * 1000)) * 100));
  const urgent = seconds <= 10;
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  const formatted = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;

  return (
    <div className="flex flex-col gap-1.5 min-w-[148px]">
      <div className="flex items-center justify-between gap-2 text-xs font-medium">
        <span className={`inline-flex items-center gap-1.5 ${urgent ? 'text-rose-300' : 'text-emerald-100/80'}`}>
          <Clock className="w-3.5 h-3.5 shrink-0" />
          <span>{urgent ? 'Мало времени' : 'Таймер хода'}</span>
        </span>
        <span
          className={`font-mono text-sm font-bold tabular-nums ${
            urgent ? 'text-rose-300' : 'text-amber-300'
          }`}
        >
          {formatted}
        </span>
      </div>
      <div className="h-1.5 w-full rounded-full bg-black/35 overflow-hidden">
        <div
          className={`h-full transition-transform duration-200 origin-left ${
            urgent ? 'bg-rose-500' : 'bg-amber-400'
          }`}
          style={{ transform: `scaleX(${pct / 100})` }}
        />
      </div>
    </div>
  );
});
