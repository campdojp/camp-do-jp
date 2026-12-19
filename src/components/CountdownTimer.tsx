import { Clock, Heart } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useEffect, useState } from 'react';
import type { ChampionshipConfig, Group, Matchup } from '../types/championship';
import { formatDateTimeBR } from '../utils/votingRules';

export type CountdownPhase = 'until_start' | 'until_end';

export interface ActiveCountdownInfo {
  targetIso: string;
  label: string;
  phase: CountdownPhase;
  isDefaultCycle: boolean;
}

function getNextSundayEndIso(): string {
  const now = new Date();
  const daysUntilSunday = (7 - now.getDay()) % 7 || 7;
  const target = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + daysUntilSunday,
    23,
    59,
    59,
  );
  return target.toISOString();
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

  const futureStarts: Array<{ ms: number; iso: string; label: string }> = [];
  for (const g of groups) {
    if (g.votingStatus !== 'closed' && g.votingOpensAt) {
      const ms = Date.parse(g.votingOpensAt);
      if (!Number.isNaN(ms) && ms > now) {
        futureStarts.push({ ms, iso: g.votingOpensAt, label: 'Início da Votação · Fase de Grupos' });
      }
    }
  }
  for (const m of matchups) {
    if (m.votingStatus !== 'closed' && m.votingOpensAt) {
      const ms = Date.parse(m.votingOpensAt);
      if (!Number.isNaN(ms) && ms > now) {
        futureStarts.push({ ms, iso: m.votingOpensAt, label: `Início · ${m.label}` });
      }
    }
  }

  if (!anyCurrentlyOpen && futureStarts.length > 0) {
    futureStarts.sort((a, b) => a.ms - b.ms);
    return {
      targetIso: futureStarts[0].iso,
      label: futureStarts[0].label,
      phase: 'until_start',
      isDefaultCycle: false,
    };
  }

  const futureEnds: Array<{ ms: number; iso: string; label: string }> = [];
  for (const m of matchups) {
    if (m.votingStatus !== 'closed' && m.votingClosesAt) {
      const ms = Date.parse(m.votingClosesAt);
      if (!Number.isNaN(ms) && ms > now) {
        futureEnds.push({ ms, iso: m.votingClosesAt, label: `Encerramento · ${m.label}` });
      }
    }
  }
  for (const g of groups) {
    if (g.votingStatus !== 'closed' && g.votingClosesAt) {
      const ms = Date.parse(g.votingClosesAt);
      if (!Number.isNaN(ms) && ms > now) {
        futureEnds.push({ ms, iso: g.votingClosesAt, label: `Encerramento · Fase de Grupos` });
      }
    }
  }

  if (futureEnds.length > 0) {
    futureEnds.sort((a, b) => a.ms - b.ms);
    return {
      targetIso: futureEnds[0].iso,
      label: futureEnds[0].label,
      phase: 'until_end',
      isDefaultCycle: false,
    };
  }

  return {
    targetIso: getNextSundayEndIso(),
    label: 'Cronômetro da Rodada · Fase de Grupos',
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

export function CountdownTimer({
  targetIso,
  label,
  phase = 'until_end',
  isDefaultCycle = false,
  variant = 'hero',
  subtitle,
}: CountdownTimerProps) {
  const shouldReduceMotion = useReducedMotion();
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

  if (variant === 'inline') {
    return (
      <div
        className={`inline-flex flex-wrap items-center gap-2.5 border px-3 py-2 rounded-sm text-xs ${
          isFinalTen
            ? 'border-amber-400/80 bg-amber-400/10'
            : 'border-zinc-800/90 bg-[#0b0b0e]'
        }`}
      >
        <Clock
          className={`w-3.5 h-3.5 shrink-0 ${
            isStartPhase ? 'text-emerald-400' : 'text-amber-400'
          }`}
        />
        <span className="text-zinc-400">{label}</span>
        <span aria-hidden="true" className="text-zinc-700">
          ·
        </span>
        {parts.expired ? (
          <span className="font-mono-tabular font-semibold text-amber-300">
            {isStartPhase ? 'Aberta agora' : 'Encerrado'}
          </span>
        ) : (
          <span className="font-mono-tabular font-bold text-white">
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
      ? Math.max(0.05, Math.min(1, parts.diffMs / 10_000))
      : isUnderHour
        ? Math.max(0.06, Math.min(1, parts.diffMs / 3_600_000))
        : isUnder24h
          ? Math.max(0.08, Math.min(1, parts.diffMs / 86_400_000))
          : 1;

  const statusText = parts.expired
    ? isStartPhase
      ? 'Abertura iniciada'
      : 'Janela encerrada'
    : isFinalTen
      ? 'Reta final'
      : isStartPhase
        ? 'Começa em'
        : isUnder24h
          ? 'Últimas horas'
          : 'Restam';

  const units = [
    { val: pad(parts.days), label: 'Dias', accent: false },
    { val: pad(parts.hours), label: 'Horas', accent: false },
    { val: pad(parts.minutes), label: 'Min', accent: false },
    { val: pad(parts.seconds), label: 'Seg', accent: true },
  ];

  return (
    <div className="space-y-5">
      {/* Clean single-line event description */}
      <div className="space-y-1">
        <p className="text-xs font-medium text-zinc-400 flex items-center gap-1.5">
          <Clock
            className={`w-3.5 h-3.5 shrink-0 ${
              isStartPhase ? 'text-emerald-400' : 'text-amber-400'
            }`}
          />
          <span className={isFinalTen ? 'text-amber-300 font-semibold' : ''}>{statusText}</span>
          <span aria-hidden="true" className="text-zinc-600">
            ·
          </span>
          <span className="truncate font-mono-tabular text-zinc-300">
            {parts.expired
              ? isStartPhase
                ? 'Aberta'
                : 'Encerrado'
              : formatDateTimeBR(targetIso)}
          </span>
        </p>
        <p className="font-display text-sm sm:text-base font-bold text-white leading-snug">
          {label}
        </p>
      </div>

      {/* Open-air broadcast clock — zero nested boxes */}
      {parts.expired ? (
        <div className="py-5 text-center space-y-2 border-y border-zinc-800/80">
          <p className="font-mono-tabular text-4xl sm:text-5xl font-bold tracking-[0.06em] text-white">
            00:00:00
          </p>
          {justThankYou ? (
            <p className="inline-flex items-center justify-center gap-1.5 text-xs font-semibold text-amber-300">
              <Heart className="w-3.5 h-3.5 fill-amber-400 text-amber-400 shrink-0" />
              <span>Obrigado por virem votar no CAMP JP!</span>
            </p>
          ) : (
            <p className="text-xs text-zinc-400">
              {isStartPhase ? 'Votação liberada!' : 'Cronômetro finalizado.'}
            </p>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="py-2 flex items-baseline justify-between gap-1 sm:gap-2">
            {units.map((u, i) => (
              <div key={u.label} className="contents">
                <div className="flex-1 min-w-0 text-center">
                  <div className="min-h-[3.2rem] sm:min-h-[4rem] flex items-center justify-center overflow-hidden">
                    {u.accent && isFinalTen && !shouldReduceMotion ? (
                      <AnimatePresence mode="popLayout">
                        <motion.span
                          key={u.val}
                          initial={{ y: 12, opacity: 0.3 }}
                          animate={{ y: 0, opacity: 1 }}
                          exit={{ y: -12, opacity: 0 }}
                          transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                          className="font-mono-tabular text-[2.25rem] sm:text-[3.25rem] font-extrabold leading-none tracking-[-0.04em] text-amber-400"
                        >
                          {u.val}
                        </motion.span>
                      </AnimatePresence>
                    ) : (
                      <span
                        className={`font-mono-tabular text-[2.25rem] sm:text-[3.25rem] font-extrabold leading-none tracking-[-0.04em] ${
                          u.accent
                            ? isStartPhase
                              ? 'text-emerald-400'
                              : 'text-amber-400'
                            : 'text-white'
                        }`}
                      >
                        {u.val}
                      </span>
                    )}
                  </div>
                  <p className="text-[10px] sm:text-[11px] font-medium text-zinc-400 mt-1.5 tracking-wide">
                    {u.label}
                  </p>
                </div>

                {i < units.length - 1 && (
                  <span
                    aria-hidden="true"
                    className="font-mono-tabular text-2xl sm:text-3xl font-light text-zinc-600 select-none self-start mt-1 sm:mt-2 shrink-0"
                  >
                    :
                  </span>
                )}
              </div>
            ))}
          </div>

          {/* Hairline progress meter */}
          <div className="h-[2px] w-full bg-zinc-800/90 overflow-hidden rounded-full">
            <div
              style={{
                transform: `scaleX(${progressRatio})`,
                transformOrigin: 'left center',
              }}
              className={`h-full w-full transition-transform duration-300 ease-linear ${
                isFinalTen
                  ? 'bg-amber-400'
                  : isStartPhase
                    ? 'bg-emerald-400'
                    : isUnder24h
                      ? 'bg-amber-400'
                      : 'bg-zinc-500'
              }`}
            />
          </div>
        </div>
      )}

      {subtitle && <p className="text-xs text-zinc-400 leading-relaxed">{subtitle}</p>}
    </div>
  );
}
