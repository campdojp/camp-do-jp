import { Clock, Heart, Sparkles } from 'lucide-react';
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

  // 1) Check currently open contests first so active rounds show remaining closing time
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

  // 2) If nothing is currently open, prioritize earliest upcoming scheduled opening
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

  // 3) Otherwise look for earliest closing deadline among open/active contests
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
  const justThankYou = !isDefaultCycle && !isStartPhase && parts.expired;

  if (variant === 'inline') {
    return (
      <div
        className={`inline-flex flex-wrap items-center gap-3 border px-3.5 py-2 rounded-sm text-xs transition-colors ${
          isFinalTen
            ? 'border-amber-400/80 bg-amber-400/10'
            : justThankYou
              ? 'border-amber-500/40 bg-[#0b0b0e]'
              : 'border-zinc-800/90 bg-[#0b0b0e]'
        }`}
      >
        <span className="inline-flex items-center gap-1.5 text-zinc-400">
          <Clock
            className={`w-3.5 h-3.5 shrink-0 ${
              isStartPhase ? 'text-emerald-400' : 'text-amber-400/90'
            }`}
          />
          <span>{label}</span>
        </span>
        <span aria-hidden="true" className="text-zinc-700">
          |
        </span>
        {parts.expired ? (
          <span className="font-mono-tabular font-medium text-amber-300 inline-flex items-center gap-1.5">
            {isStartPhase ? (
              'Abertura iniciada'
            ) : isDefaultCycle ? (
              'Prazo encerrado'
            ) : (
              <>
                <Heart className="w-3 h-3 fill-amber-400 text-amber-400 shrink-0" />
                <span>Encerrado · Obrigado por virem votar!</span>
              </>
            )}
          </span>
        ) : (
          <span className="font-mono-tabular font-semibold text-white tracking-tight inline-flex items-center gap-2">
            <span>
              {isStartPhase ? 'Começa em ' : ''}
              {parts.days > 0 ? `${pad(parts.days)}d ` : ''}
              {pad(parts.hours)}:{pad(parts.minutes)}:
              <span className={isStartPhase ? 'text-emerald-400' : 'text-amber-400'}>
                {pad(parts.seconds)}
              </span>
            </span>
            {isFinalTen && (
              <span className="text-amber-300 font-sans font-semibold">
                · Obrigado por virem votar!
              </span>
            )}
          </span>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="inline-flex items-center gap-2 font-medium text-zinc-200">
          <Clock
            className={`w-3.5 h-3.5 shrink-0 ${
              isStartPhase ? 'text-emerald-400' : 'text-amber-400'
            }`}
          />
          <span>{label}</span>
        </span>
        <span className="font-mono-tabular text-[11px] text-zinc-500">
          {parts.expired
            ? isStartPhase
              ? 'Aberta'
              : 'Encerrado'
            : isStartPhase
              ? `Abre em ${formatDateTimeBR(targetIso)}`
              : `Até ${formatDateTimeBR(targetIso)}`}
        </span>
      </div>

      {parts.expired ? (
        <div
          className={`border px-4 py-5 rounded-sm text-center space-y-1.5 ${
            justThankYou
              ? 'border-amber-400/55 bg-amber-400/[0.06]'
              : 'border-zinc-800 bg-[#050506]'
          }`}
        >
          <p className="font-mono-tabular text-lg font-semibold text-zinc-100">00 : 00 : 00 : 00</p>
          {justThankYou ? (
            <p className="inline-flex items-center justify-center gap-1.5 text-xs font-semibold text-amber-300">
              <Heart className="w-3.5 h-3.5 fill-amber-400 text-amber-400 shrink-0" />
              <span>Muito obrigado por virem votar no CAMP JP!</span>
            </p>
          ) : (
            <p className="text-xs text-zinc-500">
              {isStartPhase ? 'Votação iniciada' : 'Janela cronometrada concluída'}
            </p>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          <div className="grid grid-cols-4 gap-2.5">
            {[
              { value: pad(parts.days), unit: 'Dias', highlight: false },
              { value: pad(parts.hours), unit: 'Horas', highlight: false },
              { value: pad(parts.minutes), unit: 'Min', highlight: false },
              { value: pad(parts.seconds), unit: 'Seg', highlight: true },
            ].map((cell) => (
              <div
                key={cell.unit}
                className={`border px-2.5 py-3.5 rounded-sm text-center transition-colors ${
                  cell.highlight && isFinalTen
                    ? 'border-amber-400 bg-amber-400/15'
                    : 'border-zinc-800/90 bg-[#050506]'
                }`}
              >
                {cell.highlight && isFinalTen && !shouldReduceMotion ? (
                  <AnimatePresence mode="popLayout">
                    <motion.p
                      key={cell.value}
                      initial={{ scale: 1.3, opacity: 0.5 }}
                      animate={{ scale: 1, opacity: 1 }}
                      transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                      className="font-mono-tabular text-2xl sm:text-3xl font-extrabold tracking-tight leading-none text-amber-400"
                    >
                      {cell.value}
                    </motion.p>
                  </AnimatePresence>
                ) : (
                  <p
                    className={`font-mono-tabular text-2xl sm:text-3xl font-semibold tracking-tight leading-none ${
                      cell.highlight
                        ? isStartPhase
                          ? 'text-emerald-400'
                          : 'text-amber-400'
                        : 'text-white'
                    }`}
                  >
                    {cell.value}
                  </p>
                )}
                <p className="text-[11px] text-zinc-500 mt-1.5">{cell.unit}</p>
              </div>
            ))}
          </div>

          {isFinalTen && (
            <div className="border border-amber-400/55 bg-amber-400/10 px-3 py-2 rounded-sm space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-amber-200">
                <span className="inline-flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  <span>Reta final · Obrigado por virem votar!</span>
                </span>
                <span className="font-mono-tabular text-amber-300">{parts.seconds}s</span>
              </div>
              <div className="h-1 w-full bg-zinc-900 rounded-sm overflow-hidden">
                <div
                  style={{
                    transform: `scaleX(${Math.max(0.05, Math.min(1, parts.diffMs / 10_000))})`,
                    transformOrigin: 'left',
                  }}
                  className="h-full w-full bg-amber-400 transition-transform duration-150 ease-linear"
                />
              </div>
            </div>
          )}
        </div>
      )}

      {subtitle && <p className="text-[11px] text-zinc-500 leading-relaxed">{subtitle}</p>}
    </div>
  );
}
