import { CheckCircle2, Clock, Eye } from 'lucide-react';
import { useEffect, useState } from 'react';

const STORAGE_PREFIX = 'campjp_vote_watch_ok_';

export function normalizeWatchWaitSeconds(raw?: number): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return 15;
  return Math.max(0, Math.min(120, Math.round(raw)));
}

function readUnlockedFromStorage(storageKey: string): boolean {
  try {
    return window.sessionStorage.getItem(storageKey) === '1';
  } catch {
    return false;
  }
}

function writeUnlockedToStorage(storageKey: string): void {
  try {
    window.sessionStorage.setItem(storageKey, '1');
  } catch {
    // Ignore storage errors
  }
}

export interface VoteWatchTimerState {
  totalSeconds: number;
  remainingMs: number;
  remainingSec: number;
  progress: number;
  unlocked: boolean;
}

export function useVoteWatchTimer(
  contestKey: string,
  rawWaitSeconds: number | undefined,
  active: boolean,
): VoteWatchTimerState {
  const totalSeconds = normalizeWatchWaitSeconds(rawWaitSeconds);
  const storageKey = `${STORAGE_PREFIX}${contestKey}:${totalSeconds}`;

  const [elapsedMs, setElapsedMs] = useState<number>(() => {
    if (totalSeconds === 0) return 0;
    if (typeof window !== 'undefined' && readUnlockedFromStorage(storageKey)) {
      return totalSeconds * 1000;
    }
    return 0;
  });

  useEffect(() => {
    if (totalSeconds === 0) {
      setElapsedMs(0);
      return;
    }
    if (readUnlockedFromStorage(storageKey)) {
      setElapsedMs(totalSeconds * 1000);
      return;
    }
    setElapsedMs(0);
  }, [storageKey, totalSeconds]);

  const totalMs = totalSeconds * 1000;
  const isUnlocked = totalSeconds === 0 || elapsedMs >= totalMs;

  useEffect(() => {
    if (!active || isUnlocked || totalSeconds === 0) return;

    let lastTick = Date.now();
    const id = window.setInterval(() => {
      const now = Date.now();
      const delta = Math.max(0, Math.min(1000, now - lastTick));
      lastTick = now;

      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        return;
      }

      setElapsedMs((prev) => {
        const next = Math.min(totalMs, prev + delta);
        if (next >= totalMs) {
          writeUnlockedToStorage(storageKey);
        }
        return next;
      });
    }, 200);

    return () => window.clearInterval(id);
  }, [active, isUnlocked, totalSeconds, totalMs, storageKey]);

  const remainingMs = totalSeconds === 0 ? 0 : Math.max(0, totalMs - elapsedMs);
  const remainingSec = remainingMs === 0 ? 0 : Math.ceil(remainingMs / 1000);
  const progress = totalSeconds === 0 ? 1 : Math.min(1, elapsedMs / totalMs);

  return {
    totalSeconds,
    remainingMs,
    remainingSec,
    progress,
    unlocked: isUnlocked,
  };
}

interface VoteWatchGateBarProps {
  timer: VoteWatchTimerState;
  compact?: boolean;
  label?: string;
  active?: boolean;
  waitingLabel?: string;
  onActivate?: () => void;
}

export function VoteWatchGateBar({
  timer,
  compact = false,
  label = 'Assista às edits antes de votar',
  active = true,
  waitingLabel = 'Role até este duelo ou clique em Assistir para liberar o voto',
}: VoteWatchGateBarProps) {
  if (timer.totalSeconds === 0) return null;

  if (timer.unlocked) {
    return (
      <div
        role="status"
        className={`rounded-md border border-emerald-500/35 bg-emerald-500/[0.06] flex items-center justify-between gap-3 ${
          compact ? 'px-3 py-2 text-[11px]' : 'px-4 py-2.5 text-xs'
        }`}
      >
        <span className="inline-flex items-center gap-2 text-emerald-300 font-medium">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          <span>Tempo mínimo concluído · Votação liberada!</span>
        </span>
        <span className="font-mono-tabular text-[11px] text-emerald-400/90 shrink-0">
          {timer.totalSeconds}s ok
        </span>
      </div>
    );
  }

  if (!active) {
    return (
      <div
        role="status"
        className={`rounded-md border border-zinc-800/90 bg-zinc-950/60 flex items-center justify-between gap-2.5 ${
          compact ? 'px-3 py-2 text-[11px]' : 'px-4 py-2.5 text-xs'
        }`}
      >
        <span className="inline-flex items-center gap-2 text-zinc-400 min-w-0">
          <Eye className="w-3.5 h-3.5 text-amber-400/75 shrink-0" />
          <span className="leading-snug truncate">{waitingLabel}</span>
        </span>
        <span className="font-mono-tabular text-[11px] text-zinc-400 shrink-0">
          {timer.remainingSec}s
        </span>
      </div>
    );
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className={`rounded-md border border-amber-400/40 bg-amber-400/[0.06] space-y-1.5 ${
        compact ? 'px-3 py-2 text-[11px]' : 'px-4 py-2.5 text-xs'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-2 text-zinc-100 font-medium min-w-0">
          <Eye className="w-3.5 h-3.5 text-amber-400 shrink-0 animate-pulse" />
          <span className="truncate">{label}</span>
        </span>
        <span className="inline-flex items-center gap-1.5 font-mono-tabular font-bold text-amber-300 shrink-0">
          <Clock className="w-3.5 h-3.5 shrink-0" />
          <span>Libera em {timer.remainingSec}s</span>
        </span>
      </div>

      <div className="h-1 w-full bg-zinc-900/90 rounded-full overflow-hidden">
        <div
          style={{
            transform: `scaleX(${Math.max(0.02, timer.progress)})`,
            transformOrigin: 'left',
          }}
          className="h-full w-full bg-amber-400 transition-transform duration-200 ease-linear"
        />
      </div>
    </div>
  );
}
