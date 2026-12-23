import { Clock, Heart } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useEffect, useState } from 'react';
import type { ChampionshipConfig, Group, Matchup } from '../types/championship';
import { formatDateTimeBR, getKnockoutStageLabel } from '../utils/votingRules';

export type CountdownPhase = 'until_start' | 'until_end';

export interface ActiveCountdownInfo {
  targetIso: string;
  startsAtIso?: string;
  label: string;
  phase: CountdownPhase;
  isDefaultCycle: boolean;
}

const SAME_ROUND_WINDOW_MS = 5 * 60 * 1000;

function pickGroupedCountdown(
  entries: Array<{ ms: number; iso: string; startsAtIso?: string; label: string; stage?: string }>,
  prefix: 'Início' | 'Encerramento',
): { ms: number; iso: string; startsAtIso?: string; label: string } | null {
  if (entries.length === 0) return null;
  const sorted = [...entries].sort((a, b) => a.ms - b.ms);
  const first = sorted[0];
  const simultaneous = sorted.filter((item) => Math.abs(item.ms - first.ms) <= SAME_ROUND_WINDOW_MS);

  if (simultaneous.length > 1) {
    const stages = Array.from(new Set(simultaneous.map((s) => s.stage).filter(Boolean))) as string[];
    if (stages.length === 1 && stages[0] !== 'groups') {
      const stageLabel = getKnockoutStageLabel(stages[0] as Matchup['stage']);
      return {
        ms: first.ms,
        iso: first.iso,
        startsAtIso: first.startsAtIso,
        label: `${prefix} · ${stageLabel}`,
      };
    }
    if (stages.length === 1 && stages[0] === 'groups') {
      return {
        ms: first.ms,
        iso: first.iso,
        startsAtIso: first.startsAtIso,
        label: `${prefix} · Fase de Grupos`,
      };
    }
    return {
      ms: first.ms,
      iso: first.iso,
      startsAtIso: first.startsAtIso,
      label: `${prefix} da Rodada (${simultaneous.length} confrontos)`,
    };
  }

  return { ms: first.ms, iso: first.iso, startsAtIso: first.startsAtIso, label: first.label };
}

export function resolveActiveCountdown(
  config: ChampionshipConfig,
  groups: Group[],
  matchups: Matchup[] = [],
  nowMs: number = Date.now(),
): ActiveCountdownInfo {
  const now = nowMs;

  // Priority 0: An active lightning tiebreaker always takes over the official broadcast clock
  const activeTiebreaker = matchups
    .filter((m) => {
      if (m.stage !== 'tiebreaker' || m.votingStatus !== 'open' || !m.votingClosesAt) return false;
      const ms = Date.parse(m.votingClosesAt);
      return !Number.isNaN(ms) && ms > now;
    })
    .sort((a, b) => Date.parse(a.votingClosesAt) - Date.parse(b.votingClosesAt))[0];

  if (activeTiebreaker) {
    return {
      targetIso: activeTiebreaker.votingClosesAt,
      startsAtIso: activeTiebreaker.votingOpensAt || undefined,
      label: activeTiebreaker.label || 'Desempate Oficial',
      phase: 'until_end',
      isDefaultCycle: false,
    };
  }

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

  const futureEnds: Array<{
    ms: number;
    iso: string;
    startsAtIso?: string;
    label: string;
    stage?: string;
  }> = [];
  for (const m of matchups) {
    if (m.votingStatus !== 'closed' && m.votingClosesAt) {
      const ms = Date.parse(m.votingClosesAt);
      if (!Number.isNaN(ms) && ms > now) {
        futureEnds.push({
          ms,
          iso: m.votingClosesAt,
          startsAtIso: m.votingOpensAt || undefined,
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
          startsAtIso: g.votingOpensAt || undefined,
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
        startsAtIso: picked.startsAtIso,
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
  startsAtIso?: string;
  label: string;
  phase?: CountdownPhase;
  isDefaultCycle?: boolean;
  variant?: 'hero' | 'inline';
  subtitle?: string;
}

function ChronoTile({
  value,
  unitLabel,
  accent,
  isStartPhase,
  reduceMotion,
  urgent,
}: {
  value: string;
  unitLabel: string;
  accent?: boolean;
  isStartPhase: boolean;
  reduceMotion: boolean;
  urgent: boolean;
}) {
  const digitColor = accent
    ? isStartPhase
      ? 'text-emerald-300'
      : 'text-amber-300'
    : 'text-white';

  const tileBorder = accent
    ? isStartPhase
      ? 'border-emerald-400/40 bg-emerald-500/[0.06]'
      : urgent
        ? 'border-amber-300/75 bg-amber-400/[0.12] shadow-[0_0_24px_-8px_rgba(251,191,36,0.55)]'
        : 'border-amber-400/35 bg-amber-400/[0.05]'
    : 'border-white/[0.08] bg-black/35';

  return (
    <div className="flex flex-col items-center flex-1 min-w-0">
      <div
        className={`relative w-full max-w-[82px] h-[62px] sm:h-[72px] rounded-xl border flex items-center justify-center overflow-hidden shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_10px_24px_-16px_rgba(0,0,0,0.85)] transition-colors duration-300 ${tileBorder}`}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-1/2 bg-gradient-to-b from-white/[0.06] to-transparent"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-1/2 h-px bg-black/45"
        />

        {reduceMotion ? (
          <span
            className={`relative font-mono-tabular text-[clamp(1.6rem,5.4vw,2.5rem)] font-extrabold leading-none tracking-[-0.03em] ${digitColor}`}
          >
            {value}
          </span>
        ) : (
          <AnimatePresence initial={false} mode="popLayout">
            <motion.span
              key={value}
              initial={{ y: urgent ? '-55%' : '-40%', opacity: 0, scale: 0.96 }}
              animate={{ y: '0%', opacity: 1, scale: 1 }}
              exit={{ y: urgent ? '55%' : '40%', opacity: 0, scale: 0.96 }}
              transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
              className={`relative font-mono-tabular text-[clamp(1.6rem,5.4vw,2.5rem)] font-extrabold leading-none tracking-[-0.03em] ${digitColor}`}
            >
              {value}
            </motion.span>
          </AnimatePresence>
        )}
      </div>

      <span
        className={`mt-2 text-[10px] sm:text-[11px] font-semibold uppercase tracking-[0.08em] ${
          accent
            ? isStartPhase
              ? 'text-emerald-400'
              : 'text-amber-400'
            : 'text-zinc-400'
        }`}
      >
        {unitLabel}
      </span>
    </div>
  );
}

export function CountdownTimer({
  targetIso,
  startsAtIso,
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
  const isFinalMinute = !isDefaultCycle && !isStartPhase && !parts.expired && parts.diffMs <= 60_000;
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

  const targetMs = Date.parse(targetIso);
  const startMs = startsAtIso ? Date.parse(startsAtIso) : NaN;
  const hasRealWindow =
    !isStartPhase &&
    !Number.isNaN(startMs) &&
    !Number.isNaN(targetMs) &&
    targetMs > startMs &&
    Date.now() >= startMs;

  const progressRatio = parts.expired
    ? 1
    : hasRealWindow
      ? Math.max(0.03, Math.min(1, (Date.now() - startMs) / (targetMs - startMs)))
      : isFinalTen
        ? Math.max(0.04, Math.min(1, 1 - parts.diffMs / 10_000))
        : isUnderHour
          ? Math.max(0.06, Math.min(1, 1 - parts.diffMs / 3_600_000))
          : isUnder24h
            ? Math.max(0.08, Math.min(1, 1 - parts.diffMs / 86_400_000))
            : 0.14;

  const elapsedPct = Math.round(progressRatio * 100);

  const statusText = parts.expired
    ? isStartPhase
      ? 'Votação aberta'
      : 'Encerrado'
    : isFinalTen
      ? 'Últimos segundos'
      : isFinalMinute
        ? 'Reta final'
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
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-400">
          <span
            className={`inline-flex items-center gap-1.5 font-semibold ${
              parts.expired
                ? 'text-zinc-400'
                : isStartPhase
                  ? 'text-emerald-400'
                  : isFinalMinute
                    ? 'text-amber-300'
                    : 'text-amber-400'
            }`}
          >
            {!parts.expired && (
              <span
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                  isStartPhase ? 'bg-emerald-400' : 'bg-amber-400'
                } ${shouldReduceMotion ? '' : 'animate-pulse'}`}
              />
            )}
            <span>{statusText}</span>
          </span>
          {!parts.expired && (
            <span className="font-mono-tabular text-zinc-400">{formatDateTimeBR(targetIso)}</span>
          )}
        </div>
        <p className="font-display text-sm sm:text-base font-bold text-white leading-snug line-clamp-2">
          {label}
        </p>
      </div>

      {parts.expired ? (
        <div className="rounded-xl border border-zinc-800/80 bg-black/25 py-6 text-center space-y-2">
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
          <div className="flex items-center justify-center gap-1.5 sm:gap-2">
            {units.map((u, idx) => (
              <div key={u.label} className="contents">
                <ChronoTile
                  value={u.val}
                  unitLabel={u.label}
                  accent={u.accent}
                  isStartPhase={isStartPhase}
                  reduceMotion={shouldReduceMotion}
                  urgent={isFinalMinute}
                />
                {idx < units.length - 1 && (
                  <span
                    aria-hidden="true"
                    className={`font-mono-tabular text-xl sm:text-2xl font-bold text-zinc-600 leading-none select-none pb-6 ${
                      shouldReduceMotion ? '' : 'animate-pulse'
                    }`}
                  >
                    :
                  </span>
                )}
              </div>
            ))}
          </div>

          <div className="space-y-1.5">
            <div className="h-[3px] w-full bg-white/[0.08] overflow-hidden rounded-full">
              <div
                style={{
                  transform: `scaleX(${progressRatio})`,
                  transformOrigin: 'left center',
                }}
                className={`h-full w-full transition-transform duration-500 ease-out rounded-full ${
                  isStartPhase
                    ? 'bg-gradient-to-r from-emerald-500 to-emerald-300'
                    : 'bg-gradient-to-r from-amber-500 to-amber-300'
                }`}
              />
            </div>
            {hasRealWindow && (
              <div className="flex items-center justify-between text-[10px] text-zinc-500 font-mono-tabular">
                <span>Progresso da janela</span>
                <span className={isStartPhase ? 'text-emerald-400' : 'text-amber-400'}>
                  {elapsedPct}% decorrido
                </span>
              </div>
            )}
          </div>
        </div>
      )}

      {subtitle && <p className="text-[11px] text-zinc-400 leading-relaxed">{subtitle}</p>}
    </div>
  );
}
