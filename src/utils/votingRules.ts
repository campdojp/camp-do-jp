import type {
  ChampionshipStatus,
  ContestTarget,
  KnockoutStage,
  VotingStatus,
} from '../types/championship';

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
    case 'round_of_16':
      return 'Oitavas de Final';
    case 'quarterfinals':
      return 'Quartas de Final';
    case 'semifinals':
      return 'Semifinais';
    case 'final':
      return 'Grande Final';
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
    return { effectiveStatus: 'scheduled', label: 'Fechado até o dia' };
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

export function formatDateTimeBR(iso: string): string {
  if (!iso) return 'Não definido';
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return iso;
  return new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(new Date(ms));
}
