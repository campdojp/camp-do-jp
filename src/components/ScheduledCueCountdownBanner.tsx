import { ArrowRight, CalendarClock, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { isSafeHttpUrl } from '../config/constants';
import { useRouter } from '../context/RouterContext';
import type { LiveStageCue, ScheduledStageCue } from '../types/championship';
import { formatDateTimeBR } from '../utils/votingRules';

interface ScheduledCueCountdownBannerProps {
  cues?: ScheduledStageCue[];
  nowMs: number;
  onAutoLaunchCue: (cue: LiveStageCue) => void;
}

const DISMISSED_BANNER_PREFIX = 'campjp_dismissed_sched_banner_';
const AUTO_LAUNCHED_PREFIX = 'campjp_auto_launched_cue_';

function formatCompactCountdown(diffMs: number): string {
  const totalSec = Math.max(0, Math.floor(diffMs / 1000));
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (days > 0) return `${days}d ${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
  return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
}

const THEME_ACCENTS: Record<ScheduledStageCue['theme'], string> = {
  gold: 'border-amber-400/50 bg-amber-400/[0.06] text-amber-300',
  emerald: 'border-emerald-400/50 bg-emerald-400/[0.06] text-emerald-300',
  crimson: 'border-rose-500/50 bg-rose-500/[0.07] text-rose-300',
  cinema: 'border-zinc-500/60 bg-zinc-200/[0.05] text-zinc-200',
  newyear: 'border-amber-300/55 bg-amber-300/[0.07] text-amber-200',
};

export function ScheduledCueCountdownBanner({
  cues = [],
  nowMs,
  onAutoLaunchCue,
}: ScheduledCueCountdownBannerProps) {
  const { navigate } = useRouter();
  const [tickMs, setTickMs] = useState<number>(() => nowMs || Date.now());
  const [dismissedKey, setDismissedKey] = useState<string>('');

  useEffect(() => {
    setTickMs(nowMs);
  }, [nowMs]);

  useEffect(() => {
    const id = window.setInterval(() => {
      setTickMs((prev) => prev + 1000);
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  // Trigger auto-launch once per cue signature within a 10-minute window after scheduled time
  useEffect(() => {
    if (!cues.length) return;
    const dueCue = cues.find((cue) => {
      if (!cue.enabled || !cue.autoLaunchAtTime || !cue.scheduledAtMs) return false;
      const elapsed = tickMs - cue.scheduledAtMs;
      return elapsed >= 0 && elapsed <= 10 * 60_000;
    });
    if (!dueCue) return;
    const key = `${AUTO_LAUNCHED_PREFIX}${dueCue.id}:${dueCue.scheduledAtMs}`;
    try {
      if (window.sessionStorage.getItem(key) === '1') return;
      window.sessionStorage.setItem(key, '1');
    } catch {
      // Ignore storage errors
    }
    onAutoLaunchCue({
      id: `sched_${dueCue.id}`,
      active: true,
      preset: dueCue.preset,
      badge: dueCue.badge,
      title: dueCue.title,
      subtitle: dueCue.subtitle,
      theme: dueCue.theme,
      ctaLabel: dueCue.ctaLabel,
      ctaRoute: dueCue.ctaRoute,
      durationSec: dueCue.durationSec,
      pinned: Boolean(dueCue.pinned),
      triggeredAtMs: dueCue.scheduledAtMs,
    });
  }, [cues, tickMs, onAutoLaunchCue]);

  const upcomingCue = useMemo(() => {
    const candidates = cues
      .filter((cue) => {
        if (!cue.enabled || cue.showCountdownBanner === false || !cue.scheduledAtMs) return false;
        const remaining = cue.scheduledAtMs - tickMs;
        if (remaining <= 0) return false;
        const preAlertMs =
          typeof cue.showPreAlertMinutes === 'number' && cue.showPreAlertMinutes > 0
            ? cue.showPreAlertMinutes * 60_000
            : 0;
        if (preAlertMs > 0 && remaining > preAlertMs) return false;
        return true;
      })
      .sort((a, b) => a.scheduledAtMs - b.scheduledAtMs);
    return candidates[0] || null;
  }, [cues, tickMs]);

  if (!upcomingCue) return null;

  const signature = `${upcomingCue.id}:${upcomingCue.scheduledAtMs}`;
  const isDismissed = (() => {
    if (dismissedKey === signature) return true;
    try {
      return window.sessionStorage.getItem(`${DISMISSED_BANNER_PREFIX}${signature}`) === '1';
    } catch {
      return false;
    }
  })();
  if (isDismissed) return null;

  const remainingMs = Math.max(0, upcomingCue.scheduledAtMs - tickMs);
  const accentClass = THEME_ACCENTS[upcomingCue.theme] || THEME_ACCENTS.gold;

  const handleDismiss = () => {
    try {
      window.sessionStorage.setItem(`${DISMISSED_BANNER_PREFIX}${signature}`, '1');
    } catch {
      // Ignore storage errors
    }
    setDismissedKey(signature);
  };

  const handleCta = () => {
    const route = (upcomingCue.ctaRoute || '').trim();
    if (!route) return;
    if (route.startsWith('/')) {
      navigate(route);
    } else if (isSafeHttpUrl(route)) {
      window.location.assign(route);
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-3">
      <div
        role="region"
        aria-label={`Contagem regressiva: ${upcomingCue.title}`}
        className={`rounded-sm border px-3.5 py-3 sm:px-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs ${accentClass}`}
      >
        <div className="min-w-0 flex items-start sm:items-center gap-2.5">
          <CalendarClock className="w-4 h-4 shrink-0 mt-0.5 sm:mt-0" />
          <div className="min-w-0">
            <p className="font-mono-tabular text-[10px] uppercase tracking-[0.14em] opacity-85 truncate">
              {upcomingCue.badge || upcomingCue.label} · {formatDateTimeBR(upcomingCue.scheduledAtIso)}
            </p>
            <p className="font-semibold text-zinc-100 truncate mt-0.5">{upcomingCue.title}</p>
          </div>
        </div>

        <div className="flex items-center justify-between sm:justify-end gap-2.5 shrink-0">
          <span className="font-mono-tabular text-sm sm:text-base font-bold text-white tracking-tight">
            {formatCompactCountdown(remainingMs)}
          </span>
          {upcomingCue.ctaLabel && upcomingCue.ctaRoute && (
            <button
              type="button"
              onClick={handleCta}
              className="min-h-[36px] inline-flex items-center gap-1 px-2.5 py-1.5 rounded-sm border border-current/40 bg-black/25 hover:bg-black/40 text-white font-semibold whitespace-nowrap transition-colors"
            >
              <span>{upcomingCue.ctaLabel}</span>
              <ArrowRight className="w-3.5 h-3.5 shrink-0" />
            </button>
          )}
          <button
            type="button"
            onClick={handleDismiss}
            aria-label="Dispensar aviso programado"
            className="min-w-[34px] min-h-[34px] inline-flex items-center justify-center rounded-sm text-zinc-300 hover:text-white hover:bg-white/10 transition-colors"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
