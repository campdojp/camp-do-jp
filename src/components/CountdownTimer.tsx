import { Clock, Heart } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useEffect, useState } from 'react';
import type { ChampionshipConfig, Group, Matchup } from '../types/championship';
import { formatDateTimeBR, getKnockoutStageLabel } from '../utils/votingRules';

export type CountdownPhase = 'until_start' | 'until_end';

export interface ActiveCountdownInfo {
  targetIso: string;
  label: string;
  phase: CountdownPhase;
  isDefaultCycle: boolean;
}

const SAME_ROUND_WINDOW_MS = 5 * 60 * 1000;

function pickGroupedCountdown(
  entries: Array<{ ms: number; iso: string; label: string; stage?: string }>,
  prefix: 'Início' | 'Encerramento',
): { ms: number; iso: string; label: string } | null {
  if (entries.length === 0) return null;
  const sorted = [...entries].sort((a, b) => a.ms - b.ms);
  const first = sorted[0];
  const simultaneous = sorted.filter((item) => Math.abs(item.ms - first.ms) <= SAME_ROUND_WINDOW_MS);

  if (simultaneous.length > 1) {
    const stages = Array.from(new Set(simultaneous.map((s) => s.stage).filter(Boolean))) as string[];
    if (stages.length === 1 && stages[0] !== 'groups') {
      const stageLabel = getKnockoutStageLabel(stages[0] as Matchup['stage']);
      return { ms: first.ms, iso: first.iso, label: `${prefix} · ${stageLabel}` };
    }
    if (stages.length === 1 && stages[0] === 'groups') {
      return { ms: first.ms, iso: first.iso, label: `${prefix} · Fase de Grupos` };
    }
    return {
      ms: first.ms,
      iso: first.iso,
      label: `${prefix} da Rodada (${simultaneous.length} confrontos)`,
    };
  }

  return { ms: first.ms, iso: first.iso, label: first.label };
}

export function resolveActiveCountdown(
  config: ChampionshipConfig,
  groups: Group[],
  matchups: Matchup[] = [],
  nowMs: number = Date.now(),
): ActiveCountdownInfo {
  const now = nowMs;

  if (config.countdownEndsAt && !Number.isNaN(Date.parse(config.countdownEndsAt))) {
    const manualMs = Date.parse(config.countdownEndsAt);
    if (manualMs > now || (groups.length === 0 && matchups.length === 0)) {
      const label = config.countdownLabel?.trim() || 'Encerramento da fase atual';
      const hasStartWord = /in[íi]cio|come[çc]a|abertura/i.test(label);
      const futureStarts = groups.filter(
        (g) => g.votingStatus !== 'closed' && g.votingOpensAt && Date.parse(g.votingOpensAt) > now,
      );
      const anyGroupCurrentlyOpen = groups.some((g) => {
        if (g.votingStatus === 'closed') return false;
        const opens = g.votingOpensAt ? Date.parse(g.votingOpensAt) : 0;
        const closes = g.votingClosesAt ? Date.parse(g.votingClosesAt) : Infinity;
        if (g.votingStatus === 'scheduled') {
          return (
            Boolean(g.votingOpensAt) &&
            !Number.isNaN(opens) &&
            now >= opens &&
            (Number.isNaN(closes) || now <= closes)
          );
        }
        return (Number.isNaN(opens) || now >= opens) && (Number.isNaN(closes) || now <= closes);
      });

      const phase: CountdownPhase =
        hasStartWord || (!anyGroupCurrentlyOpen && futureStarts.length > 0)
          ? 'until_start'
          : 'until_end';

      return {
        targetIso: config.countdownEndsAt,
        label,
        phase,
        isDefaultCycle: false,
      };
    }
  }

  const isContestLiveOpen = (c: {
    votingStatus: string;
    votingOpensAt: string;
    votingClosesAt: string;
  }) => {
    if (c.votingStatus === 'closed') return false;
    const opens = c.votingOpensAt ? Date.parse(c.votingOpensAt) : 0;
    const closes = c.votingClosesAt ? Date.parse(c.votingClosesAt) : Infinity;
    if (c.votingStatus === 'scheduled') {
      return (
        Boolean(c.votingOpensAt) &&
        !Number.isNaN(opens) &&
        now >= opens &&
        (Number.isNaN(closes) || now <= closes)
      );
    }
    return (Number.isNaN(opens) || now >= opens) && (Number.isNaN(closes) || now <= closes);
  };

  const anyCurrentlyOpen = groups.some(isContestLiveOpen) || matchups.some(isContestLiveOpen);

  const futureStarts: Array<{ ms: number; iso: string; label: string; stage?: string }> = [];
  for (const g of groups) {
    if (g.votingStatus !== 'closed' && g.votingOpensAt) {
      const ms = Date.parse(g.votingOpensAt);
      if (!Number.isNaN(ms) && ms > now) {
        futureStarts.push({
          ms,
          iso: g.votingOpensAt,
          label: 'Início da Votação · Fase de Grupos',
          stage: 'groups',
        });
      }
    }
  }
  for (const m of matchups) {
    if (m.votingStatus !== 'closed' && m.votingOpensAt) {
      const ms = Date.parse(m.votingOpensAt);
      if (!Number.isNaN(ms) && ms > now) {
        futureStarts.push({
          ms,
          iso: m.votingOpensAt,
          label: `Início · ${m.label}`,
          stage: m.stage,
        });
      }
    }
  }

  if (!anyCurrentlyOpen && futureStarts.length > 0) {
    const picked = pickGroupedCountdown(futureStarts, 'Início');
    if (picked) {
      return {
        targetIso: picked.iso,
        label: picked.label,
        phase: 'until_start',
        isDefaultCycle: false,
      };
    }
  }

  const futureEnds: Array<{ ms: number; iso: string; label: string; stage?: string }> = [];
  for (const m of matchups) {
    if (m.votingStatus !== 'closed' && m.votingClosesAt) {
      const ms = Date.parse(m.votingClosesAt);
      if (!Number.isNaN(ms) && ms > now) {
        futureEnds.push({
          ms,
          iso: m.votingClosesAt,
          label: `Encerramento · ${m.label}`,
          stage: m.stage,
        });
      }
    }
  }
  for (const g of groups) {
    if (g.votingStatus !== 'closed' && g.votingClosesAt) {
      const ms = Date.parse(g.votingClosesAt);
      if (!Number.isNaN(ms) && ms > now) {
        futureEnds.push({
          ms,
          iso: g.votingClosesAt,
          label: 'Encerramento · Fase de Grupos',
          stage: 'groups',
        });
      }
    }
  }

  if (futureEnds.length > 0) {
    const picked = pickGroupedCountdown(futureEnds, 'Encerramento');
    if (picked) {
      return {
        targetIso: picked.iso,
        label: picked.label,
        phase: 'until_end',
        isDefaultCycle: false,
      };
    }
  }

  return {
    targetIso: '',
    label: 'Aguardando horário oficial',
    phase: 'until_end',
    isDefaultCycle: true,
  };
}

interface TimeParts {
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  diffMs: number;
  expired: boolean;
}

function computeRemaining(targetIso: string): TimeParts {
  const targetMs = Date.parse(targetIso);
  if (Number.isNaN(targetMs)) {
    return { days: 0, hours: 0, minutes: 0, seconds: 0, diffMs: 0, expired: true };
  }
  const diff = Math.max(0, targetMs - Date.now());
  if (diff === 0) {
    return { days: 0, hours: 0, minutes: 0, seconds: 0, diffMs: 0, expired: true };
  }
  const totalSec = diff <= 10_000 ? Math.ceil(diff / 1000) : Math.floor(diff / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;
  return { days, hours, minutes, seconds, diffMs: diff, expired: false };
}

interface CountdownTimerProps {
  targetIso: string;
  label: string;
  phase?: CountdownPhase;
  isDefaultCycle?: boolean;
  variant?: 'hero' | 'inline';
  subtitle?: string;
}

function ChronoDigit({
  value,
  accent,
  reduceMotion,
  urgent,
}: {
  value: string;
  accent?: boolean;
  reduceMotion: boolean;
  urgent: boolean;
}) {
  const sizeClass =
    'font-mono-tabular text-[clamp(1.7rem,6.8vw,2.85rem)] font-extrabold leading-none tracking-[-0.03em]';

  if (reduceMotion) {
    return (
      <span
        className={`inline-flex items-center justify-center w-[2ch] h-[1.18em] ${sizeClass} ${
          accent ? 'text-amber-400' : 'text-white'
        }`}
      >
        {value}
      </span>
    );
  }

  return (
    <div
      className={`relative inline-flex items-center justify-center w-[2.15ch] h-[1.18em] overflow-hidden select-none ${sizeClass} ${
        accent ? 'text-amber-400' : 'text-white'
      }`}
    >
      <AnimatePresence initial={false}>
        <motion.span
          key={value}
          initial={{ y: urgent ? '-65%' : '-55%', opacity: 0 }}
          animate={{ y: '0%', opacity: 1 }}
          exit={{ y: urgent ? '65%' : '55%', opacity: 0 }}
          transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          className="absolute inset-0 flex items-center justify-center"
        >
          {value}
        </motion.span>
      </AnimatePresence>
    </div>
  );
}

export function CountdownTimer({
  targetIso,
  label,
  phase = 'until_end',
  isDefaultCycle = false,
  variant = 'hero',
  subtitle,
}: CountdownTimerProps) {
  const shouldReduceMotion = Boolean(useReducedMotion());
  const [parts, setParts] = useState<TimeParts>(() => computeRemaining(targetIso));

  const isLowRemaining = parts.diffMs > 0 && parts.diffMs <= 15_000;

  useEffect(() => {
    setParts(computeRemaining(targetIso));
    const timer = window.setInterval(
      () => {
        setParts(computeRemaining(targetIso));
      },
      isLowRemaining ? 250 : 1000,
    );
    return () => window.clearInterval(timer);
  }, [targetIso, isLowRemaining]);

  const pad = (n: number) => String(n).padStart(2, '0');
  const isStartPhase = phase === 'until_start';
  const isFinalTen = !isDefaultCycle && !isStartPhase && !parts.expired && parts.diffMs <= 10_000;
  const isUnderHour = !parts.expired && parts.diffMs <= 3_600_000;
  const isUnder24h = !parts.expired && parts.diffMs <= 86_400_000;
  const justThankYou = !isDefaultCycle && !isStartPhase && parts.expired;

  if (isDefaultCycle || !targetIso) {
    if (variant === 'inline') return null;
    return (
      <div className="border-y border-zinc-800/80 py-6 text-center space-y-2">
        <div className="inline-flex items-center gap-2 text-xs text-zinc-400">
          <Clock className="w-3.5 h-3.5 text-amber-400 shrink-0" />
          <span className="font-medium text-zinc-200">{label || 'Aguardando horário oficial'}</span>
        </div>
        <p className="text-xs text-zinc-500 max-w-xs mx-auto leading-relaxed">
          O cronômetro entra no ar automaticamente assim que a próxima janela for agendada.
        </p>
      </div>
    );
  }

  if (variant === 'inline') {
    return (
      <div className="inline-flex items-center gap-2 text-xs whitespace-nowrap">
        <span className="text-zinc-400 truncate max-w-[160px]">{label}</span>
        <span aria-hidden="true" className="text-zinc-700">
          ·
        </span>
        {parts.expired ? (
          <span className="font-mono-tabular font-semibold text-amber-400">
            {isStartPhase ? 'Aberta agora' : 'Encerrado'}
          </span>
        ) : (
          <span className="font-mono-tabular font-bold text-white tracking-tight">
            {parts.days > 0 ? `${pad(parts.days)}d ` : ''}
            {pad(parts.hours)}:{pad(parts.minutes)}:
            <span className={isStartPhase ? 'text-emerald-400' : 'text-amber-400'}>
              {pad(parts.seconds)}
            </span>
          </span>
        )}
      </div>
    );
  }

  const progressRatio = parts.expired
    ? 0
    : isFinalTen
      ? Math.max(0.04, Math.min(1, parts.diffMs / 10_000))
      : isUnderHour
        ? Math.max(0.06, Math.min(1, parts.diffMs / 3_600_000))
        : isUnder24h
          ? Math.max(0.08, Math.min(1, parts.diffMs / 86_400_000))
          : 1;

  const statusText = parts.expired
    ? isStartPhase
      ? 'Votação aberta'
      : 'Encerrado'
    : isFinalTen
      ? 'Últimos segundos'
      : isStartPhase
        ? 'Abertura agendada'
        : isUnder24h
          ? 'Últimas horas'
          : 'Contagem oficial';

  const units =
    parts.days > 0
      ? [
          { val: pad(parts.days), label: 'dias', accent: false },
          { val: pad(parts.hours), label: 'horas', accent: false },
          { val: pad(parts.minutes), label: 'min', accent: false },
          { val: pad(parts.seconds), label: 'seg', accent: true },
        ]
      : [
          { val: pad(parts.hours), label: 'horas', accent: false },
          { val: pad(parts.minutes), label: 'min', accent: false },
          { val: pad(parts.seconds), label: 'seg', accent: true },
        ];

  return (
    <div className="space-y-4">
      {/* Unboxed editorial metadata header */}
      <div className="space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-400">
          <span
            className={`font-semibold ${
              parts.expired
                ? 'text-zinc-400'
                : isStartPhase
                  ? 'text-emerald-400'
                  : isFinalTen
                    ? 'text-amber-300'
                    : 'text-amber-400'
            }`}
          >
            {statusText}
          </span>
          {!parts.expired && (
            <span className="font-mono-tabular text-zinc-400">{formatDateTimeBR(targetIso)}</span>
          )}
        </div>
        <p className="font-display text-sm sm:text-base font-bold text-white leading-snug line-clamp-2">
          {label}
        </p>
      </div>

      {/* Minimalist Cinema Chronograph Band */}
      {parts.expired ? (
        <div className="border-y border-zinc-800/80 py-6 text-center space-y-2">
          <p className="font-mono-tabular text-3xl sm:text-5xl font-extrabold tracking-[0.06em] text-white leading-none">
            00:00:00
          </p>
          {justThankYou ? (
            <p className="inline-flex items-center justify-center gap-1.5 text-xs font-medium text-amber-300">
              <Heart className="w-3.5 h-3.5 fill-amber-400 text-amber-400 shrink-0" />
              <span>Obrigado por votarem no CAMP JP</span>
            </p>
          ) : (
            <p className="text-xs text-zinc-400">
              {isStartPhase ? 'A votação já está liberada.' : 'Esta janela foi encerrada.'}
            </p>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          <div className="border-y border-zinc-800/80 py-4 sm:py-5 flex items-baseline justify-between gap-1 sm:gap-2">
            {units.map((u, idx) => (
              <div key={u.label} className="flex items-baseline flex-1 min-w-0 justify-center">
                <div className="flex flex-col items-center">
                  <ChronoDigit
                    value={u.val}
                    accent={u.accent}
                    reduceMotion={shouldReduceMotion}
                    urgent={isFinalTen}
                  />
                  <span
                    className={`mt-1.5 text-[10px] sm:text-[11px] font-medium ${
                      u.accent
                        ? isStartPhase
                          ? 'text-emerald-400'
                          : 'text-amber-400'
                        : 'text-zinc-500'
                    }`}
                  >
                    {u.label}
                  </span>
                </div>
                {idx < units.length - 1 && (
                  <span
                    aria-hidden="true"
                    className="ml-auto font-mono-tabular text-[clamp(1.25rem,4.5vw,2rem)] font-bold text-zinc-700 leading-none select-none pb-4"
                  >
                    :
                  </span>
                )}
              </div>
            ))}
          </div>

          {/* Razor-thin GPU-composited progress line */}
          <div className="h-[2px] w-full bg-zinc-800/90 overflow-hidden rounded-full">
            <div
              style={{
                transform: `scaleX(${progressRatio})`,
                transformOrigin: 'left center',
              }}
              className={`h-full w-full transition-transform duration-300 ease-linear ${
                isStartPhase ? 'bg-emerald-400' : 'bg-amber-400'
              }`}
            />
          </div>
        </div>
      )}

      {subtitle && <p className="text-[11px] text-zinc-400 leading-relaxed">{subtitle}</p>}
    </div>
  );
}
