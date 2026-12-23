import { useEffect, useState } from 'react';
import type {
  ChampionshipConfig,
  ChampionshipStatus,
  ContestTarget,
  Group,
  KnockoutStage,
  Matchup,
  RegistrationMode,
  VotingStatus,
} from '../types/championship.js';

export function useNowTick(intervalMs = 1000): number {
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [intervalMs]);
  return nowMs;
}

export function resolveRegistrationMode(
  config: Pick<
    ChampionshipConfig,
    'registrationOpen' | 'registrationStatus' | 'registrationOpensAt' | 'registrationOpensAtMs' | 'status'
  >,
  nowMs: number = Date.now(),
): RegistrationMode {
  const scheduledMs =
    typeof config.registrationOpensAtMs === 'number' && config.registrationOpensAtMs > 0
      ? config.registrationOpensAtMs
      : config.registrationOpensAt
        ? Date.parse(config.registrationOpensAt)
        : 0;
  if (Number.isFinite(scheduledMs) && scheduledMs > 0 && nowMs >= scheduledMs) {
    return 'open';
  }
  if (
    config.registrationStatus === 'open' ||
    config.registrationStatus === 'paused' ||
    config.registrationStatus === 'finished'
  ) {
    return config.registrationStatus;
  }
  if (config.registrationOpen === false) {
    return config.status === 'finished' ? 'finished' : 'paused';
  }
  return 'open';
}

export function resolvePreRegistrationSlots(
  config: Pick<
    ChampionshipConfig,
    | 'preRegistrationOpen'
    | 'preRegistrationLimit'
    | 'preRegistrationCount'
    | 'preRegistrationOpensAt'
    | 'preRegistrationOpensAtMs'
    | 'preRegistrationHidden'
  >,
  nowMs: number = Date.now(),
): {
  open: boolean;
  hidden: boolean;
  limit: number;
  count: number;
  remaining: number | null;
  isFull: boolean;
  percentUsed: number;
  isScheduledActive: boolean;
  hasFutureSchedule: boolean;
  scheduledOpenIso: string;
} {
  const hidden = Boolean(config.preRegistrationHidden);
  const limit = Math.max(0, Number(config.preRegistrationLimit) || 0);
  const count = Math.max(0, Number(config.preRegistrationCount) || 0);
  const isFull = limit > 0 && count >= limit;
  const remaining = limit > 0 ? Math.max(0, limit - count) : null;

  const rawIso = (config.preRegistrationOpensAt || '').trim();
  const scheduledMs =
    typeof config.preRegistrationOpensAtMs === 'number' && config.preRegistrationOpensAtMs > 0
      ? config.preRegistrationOpensAtMs
      : rawIso
        ? Date.parse(rawIso)
        : 0;
  const validScheduledMs = Number.isFinite(scheduledMs) && scheduledMs > 0 ? scheduledMs : 0;
  const isScheduledActive = validScheduledMs > 0 && nowMs >= validScheduledMs;
  const hasFutureSchedule =
    validScheduledMs > nowMs && !Boolean(config.preRegistrationOpen) && !hidden;

  const open = !hidden && (Boolean(config.preRegistrationOpen) || isScheduledActive) && !isFull;
  const percentUsed = limit > 0 ? Math.min(100, Math.round((count / limit) * 100)) : 0;
  return {
    open,
    hidden,
    limit,
    count,
    remaining,
    isFull,
    percentUsed,
    isScheduledActive,
    hasFutureSchedule,
    scheduledOpenIso: validScheduledMs > 0 ? rawIso || new Date(validScheduledMs).toISOString() : '',
  };
}

export function isKnockoutStageUnlocked(
  config: Pick<ChampionshipConfig, 'knockoutUnlocked' | 'status' | 'votingFocusEnabled' | 'votingFocusScope'>,
  groups: Array<Pick<Group, 'votingStatus' | 'votingOpensAt' | 'votingClosesAt' | 'resultsPublished'>>,
  matchups: Array<Pick<Matchup, 'votingStatus' | 'votingOpensAt' | 'votingClosesAt' | 'resultsPublished' | 'winnerId'>>,
  isPreviewDemo: boolean,
  nowMs: number = Date.now(),
): boolean {
  if (isPreviewDemo) return false;
  if (config.knockoutUnlocked) return true;
  if (config.votingFocusEnabled && config.votingFocusScope && config.votingFocusScope !== 'groups') {
    return true;
  }
  const allGroupsFinishedAndPublished =
    groups.length > 0 &&
    groups.every((g) => getGroupPublicState(g, false, nowMs).kind === 'published');
  if (allGroupsFinishedAndPublished) return true;
  return matchups.some(
    (m) =>
      Boolean(m.resultsPublished) ||
      Boolean(m.winnerId) ||
      getVotingStatusInfo(m, nowMs).effectiveStatus === 'open',
  );
}

export function getChampionshipStatusLabel(status: ChampionshipStatus): string {
  switch (status) {
    case 'draft':
      return 'Em preparação';
    case 'open':
      return 'Votação em andamento';
    case 'evaluating':
      return 'Em apuração';
    case 'finished':
      return 'Edição encerrada';
    default:
      return 'Em andamento';
  }
}

export function getKnockoutStageLabel(stage: KnockoutStage): string {
  switch (stage) {
    case 'round_of_32':
      return '16-avos de Final';
    case 'round_of_16':
      return 'Oitavas de Final';
    case 'quarterfinals':
      return 'Quartas de Final';
    case 'semifinals':
      return 'Semifinais';
    case 'final':
      return 'Grande Final';
    case 'tiebreaker':
      return 'Desempate';
    default:
      return stage;
  }
}

export function getVotingStatusInfo(
  contest: Pick<ContestTarget, 'votingStatus' | 'votingOpensAt' | 'votingClosesAt'>,
  nowMs: number = Date.now(),
): {
  effectiveStatus: VotingStatus;
  label: string;
  reason?: string;
} {
  if (contest.votingStatus === 'closed') {
    return { effectiveStatus: 'closed', label: 'Votação encerrada' };
  }

  const opens = contest.votingOpensAt ? Date.parse(contest.votingOpensAt) : NaN;
  const closes = contest.votingClosesAt ? Date.parse(contest.votingClosesAt) : NaN;

  if (contest.votingStatus === 'scheduled') {
    if (!Number.isNaN(opens)) {
      if (nowMs < opens) {
        return {
          effectiveStatus: 'scheduled',
          label: `Abre ${formatDateTimeBR(contest.votingOpensAt)}`,
          reason: `Abertura programada: ${formatDateTimeBR(contest.votingOpensAt)}`,
        };
      }
      if (!Number.isNaN(closes) && nowMs > closes) {
        return {
          effectiveStatus: 'closed',
          label: 'Prazo encerrado',
          reason: `Encerrada em ${formatDateTimeBR(contest.votingClosesAt)}`,
        };
      }
      return { effectiveStatus: 'open', label: 'Votação aberta' };
    }
    return { effectiveStatus: 'scheduled', label: 'Abertura em breve' };
  }

  // Contest status is 'open' — also verify optional start/end bounds
  if (!Number.isNaN(opens) && nowMs < opens) {
    return {
      effectiveStatus: 'scheduled',
      label: `Abre ${formatDateTimeBR(contest.votingOpensAt)}`,
      reason: `Abre em ${formatDateTimeBR(contest.votingOpensAt)}`,
    };
  }

  if (!Number.isNaN(closes) && nowMs > closes) {
    return {
      effectiveStatus: 'closed',
      label: 'Prazo encerrado',
      reason: `Encerrada em ${formatDateTimeBR(contest.votingClosesAt)}`,
    };
  }

  return { effectiveStatus: 'open', label: 'Votação aberta' };
}

export type GroupPublicStateKind =
  | 'preview'
  | 'scheduled'
  | 'open'
  | 'awaiting_results'
  | 'published';

export function getGroupPublicState(
  group: Pick<Group, 'votingStatus' | 'votingOpensAt' | 'votingClosesAt' | 'resultsPublished'>,
  isPreviewDemo: boolean,
  nowMs: number = Date.now(),
): {
  kind: GroupPublicStateKind;
  effectiveStatus: VotingStatus;
  label: string;
  detail: string;
} {
  const status = getVotingStatusInfo(group, nowMs);

  if (isPreviewDemo) {
    return {
      kind: 'preview',
      effectiveStatus: status.effectiveStatus,
      label: 'Prévia',
      detail: 'Aguardando inicialização oficial da edição',
    };
  }

  if (status.effectiveStatus === 'scheduled') {
    return {
      kind: 'scheduled',
      effectiveStatus: 'scheduled',
      label: status.label,
      detail: status.reason || 'Abertura programada pela organização',
    };
  }

  if (status.effectiveStatus === 'open') {
    return {
      kind: 'open',
      effectiveStatus: 'open',
      label: 'Votação aberta',
      detail: group.votingClosesAt
        ? `Encerra ${formatDateTimeBR(group.votingClosesAt)}`
        : 'Voto secreto · 1 por dispositivo',
    };
  }

  if (group.resultsPublished) {
    return {
      kind: 'published',
      effectiveStatus: 'closed',
      label: 'Resultado liberado',
      detail: 'Classificação oficial publicada pelo organizador',
    };
  }

  return {
    kind: 'awaiting_results',
    effectiveStatus: 'closed',
    label: 'Em apuração',
    detail: 'Votação encerrada · Aguardando liberação do organizador',
  };
}

export function formatDateTimeBR(iso: string): string {
  if (!iso) return 'Não definido';
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return iso;
  return new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(new Date(ms));
}
