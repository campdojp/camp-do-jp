import { KNOCKOUT_LINEAGE } from '../config/constants.js';
import type {
  ChampionshipConfig,
  Group,
  KnockoutStage,
  Matchup,
  Participant,
  VotingFocusScope,
} from '../types/championship.js';
import { getKnockoutStageLabel, getVotingStatusInfo } from './votingRules.js';

export const NEXT_MATCHUP_MAP: Readonly<
  Record<string, { targetId: string; slot: 'A' | 'B' }>
> = {
  t1: { targetId: 'o1', slot: 'A' },
  t2: { targetId: 'o1', slot: 'B' },
  t3: { targetId: 'o2', slot: 'A' },
  t4: { targetId: 'o2', slot: 'B' },
  t5: { targetId: 'o3', slot: 'A' },
  t6: { targetId: 'o3', slot: 'B' },
  t7: { targetId: 'o4', slot: 'A' },
  t8: { targetId: 'o4', slot: 'B' },
  t9: { targetId: 'o5', slot: 'A' },
  t10: { targetId: 'o5', slot: 'B' },
  t11: { targetId: 'o6', slot: 'A' },
  t12: { targetId: 'o6', slot: 'B' },
  t13: { targetId: 'o7', slot: 'A' },
  t14: { targetId: 'o7', slot: 'B' },
  t15: { targetId: 'o8', slot: 'A' },
  t16: { targetId: 'o8', slot: 'B' },
  o1: { targetId: 'q1', slot: 'A' },
  o2: { targetId: 'q1', slot: 'B' },
  o3: { targetId: 'q2', slot: 'A' },
  o4: { targetId: 'q2', slot: 'B' },
  o5: { targetId: 'q3', slot: 'A' },
  o6: { targetId: 'q3', slot: 'B' },
  o7: { targetId: 'q4', slot: 'A' },
  o8: { targetId: 'q4', slot: 'B' },
  q1: { targetId: 's1', slot: 'A' },
  q2: { targetId: 's1', slot: 'B' },
  q3: { targetId: 's2', slot: 'A' },
  q4: { targetId: 's2', slot: 'B' },
  s1: { targetId: 'f1', slot: 'A' },
  s2: { targetId: 'f1', slot: 'B' },
};

export type TournamentPhaseKey =
  | 'groups'
  | 'round_of_32'
  | 'round_of_16'
  | 'quarterfinals'
  | 'semifinals'
  | 'final'
  | 'completed';

export interface StageHealthSnapshot {
  key: Exclude<TournamentPhaseKey, 'completed'>;
  label: string;
  shortLabel: string;
  total: number;
  filled: number;
  open: number;
  scheduled: number;
  closed: number;
  decided: number;
  published: number;
  tied: number;
  readyToOpen: number;
  completionPct: number;
  status: 'completed' | 'live' | 'ready' | 'tie' | 'upcoming';
}

export interface PendingAutoAdvanceItem {
  fromMatchupId: string;
  fromLabel: string;
  fromStage: KnockoutStage;
  winnerId: string;
  winnerName: string;
  source: 'winnerId' | 'votes';
  toMatchupId: string;
  toLabel: string;
  slot: 'A' | 'B';
}

export interface DetectedTieItem {
  contestId: string;
  contestLabel: string;
  kind: 'group' | 'matchup';
  stage: 'groups' | KnockoutStage;
  participantAId: string;
  participantAName: string;
  participantBId: string;
  participantBName: string;
  votesEach: number;
  hasActiveTiebreaker: boolean;
}

export interface ResolvableTiebreakerItem {
  tiebreakerId: string;
  tiebreakerLabel: string;
  winnerId: string;
  winnerName: string;
  sourceMatchupId: string;
  sourceMatchupLabel: string;
  sourceStage: KnockoutStage;
  nextMatchupId?: string;
  nextSlot?: 'A' | 'B';
}

export interface SmartNextAction {
  id: string;
  priority: number;
  tone: 'amber' | 'emerald' | 'rose' | 'neutral';
  title: string;
  description: string;
  ctaLabel: string;
  kind:
    | 'auto_advance'
    | 'apply_tiebreaker'
    | 'create_tiebreaker'
    | 'publish_stage'
    | 'sync_focus'
    | 'open_stage'
    | 'manage_videos'
    | 'review_regs';
  stage?: KnockoutStage;
  matchupId?: string;
  tiebreakerId?: string;
  winnerId?: string;
  participantAId?: string;
  participantBId?: string;
  label?: string;
  targetTab?: 'voting' | 'bracket' | 'participants' | 'settings';
  targetSub?: string;
}

export interface SmartTournamentAnalysis {
  activePhase: TournamentPhaseKey;
  activePhaseLabel: string;
  recommendedFocusScope: VotingFocusScope;
  recommendedFocusTargetId: string;
  stages: StageHealthSnapshot[];
  pendingAutoAdvances: PendingAutoAdvanceItem[];
  pendingWinnerInferences: Array<{
    matchupId: string;
    matchupLabel: string;
    winnerId: string;
    winnerName: string;
  }>;
  exactTies: DetectedTieItem[];
  resolvableTiebreakers: ResolvableTiebreakerItem[];
  activeTiebreakersCount: number;
  unpublishedClosedMatchups: Matchup[];
  unpublishedByStage: Partial<Record<KnockoutStage, number>>;
  missingVideoCount: number;
  champion: {
    id: string;
    name: string;
    fromMatchupId: string;
  } | null;
  focusOutOfSync: boolean;
  recommendedActions: SmartNextAction[];
}

function getParticipantName(
  participantsById: Map<string, Participant>,
  id: string,
): string {
  return participantsById.get(id)?.name || id;
}

function getMatchupWinnerCandidate(
  matchup: Matchup,
  votesByContest?: Record<string, Record<string, number>>,
  nowMs?: number,
): { winnerId: string; source: 'winnerId' | 'votes'; isExactTie: boolean; votesEach: number } {
  if (matchup.winnerId) {
    return { winnerId: matchup.winnerId, source: 'winnerId', isExactTie: false, votesEach: 0 };
  }
  const counts = votesByContest?.[matchup.id];
  if (!counts || !matchup.participantAId || !matchup.participantBId) {
    return { winnerId: '', source: 'votes', isExactTie: false, votesEach: 0 };
  }
  const va = Number(counts[matchup.participantAId] || 0);
  const vb = Number(counts[matchup.participantBId] || 0);
  const total = va + vb;
  const effectiveClosed =
    nowMs !== undefined
      ? getVotingStatusInfo(matchup, nowMs).effectiveStatus === 'closed'
      : matchup.votingStatus === 'closed';

  if (total <= 0) {
    return { winnerId: '', source: 'votes', isExactTie: false, votesEach: 0 };
  }
  if (va === vb) {
    return {
      winnerId: '',
      source: 'votes',
      isExactTie: effectiveClosed || matchup.resultsPublished,
      votesEach: va,
    };
  }
  if (effectiveClosed || matchup.resultsPublished) {
    return {
      winnerId: va > vb ? matchup.participantAId : matchup.participantBId,
      source: 'votes',
      isExactTie: false,
      votesEach: 0,
    };
  }
  return { winnerId: '', source: 'votes', isExactTie: false, votesEach: 0 };
}

/**
 * Pure, deterministic analyzer that inspects the live championship state and
 * computes current phase, ready-to-advance winners, ties, tiebreaker links,
 * and prioritized one-click actions for both the Admin UI and Kroma AI.
 */
export function analyzeTournamentState(input: {
  config: Partial<ChampionshipConfig>;
  groups: Group[];
  matchups: Matchup[];
  participants: Participant[];
  votesByContest?: Record<string, Record<string, number>>;
  pendingRegistrationsCount?: number;
  nowMs?: number;
}): SmartTournamentAnalysis {
  const {
    config,
    groups,
    matchups,
    participants,
    votesByContest,
    pendingRegistrationsCount = 0,
    nowMs = Date.now(),
  } = input;

  const participantById = new Map(participants.map((p) => [p.id, p]));
  const matchupById = new Map(matchups.map((m) => [m.id, m]));
  const hasRoundOf32 =
    config.tournamentFormat === '64_8x8' || matchups.some((m) => m.stage === 'round_of_32');

  const knockoutOrder: KnockoutStage[] = hasRoundOf32
    ? ['round_of_32', 'round_of_16', 'quarterfinals', 'semifinals', 'final']
    : ['round_of_16', 'quarterfinals', 'semifinals', 'final'];

  const tiebreakers = matchups.filter((m) => m.stage === 'tiebreaker');
  const activeTiebreakers = tiebreakers.filter(
    (m) => getVotingStatusInfo(m, nowMs).effectiveStatus === 'open',
  );

  const hasTiebreakerPair = (idA: string, idB: string): boolean =>
    tiebreakers.some((tb) => {
      const pair = [tb.participantAId, tb.participantBId];
      return pair.includes(idA) && pair.includes(idB);
    });

  // 1) Detect exact ties in Groups & Knockout
  const exactTies: DetectedTieItem[] = [];
  if (votesByContest) {
    for (const g of groups) {
      const status = getVotingStatusInfo(g, nowMs).effectiveStatus;
      if (status !== 'closed' && !g.resultsPublished) continue;
      const counts = votesByContest[g.id];
      if (!counts) continue;
      const members = participants
        .filter((p) => p.groupId === g.id && !p.isDemo)
        .map((p) => ({ p, v: Number(counts[p.id] || 0) }))
        .sort((a, b) => b.v - a.v);
      const qCount = Math.max(1, Number(g.qualifiedCount || 2));
      if (members.length > qCount && members[qCount - 1].v > 0 && members[qCount - 1].v === members[qCount].v) {
        const tiedA = members[qCount - 1].p;
        const tiedB = members[qCount].p;
        exactTies.push({
          contestId: g.id,
          contestLabel: g.name,
          kind: 'group',
          stage: 'groups',
          participantAId: tiedA.id,
          participantAName: tiedA.name,
          participantBId: tiedB.id,
          participantBName: tiedB.name,
          votesEach: members[qCount - 1].v,
          hasActiveTiebreaker: hasTiebreakerPair(tiedA.id, tiedB.id),
        });
      }
    }
  }

  // 2) Inspect knockout matchups for ties, inferred winners, and ready auto-advances
  const pendingAutoAdvances: PendingAutoAdvanceItem[] = [];
  const pendingWinnerInferences: Array<{
    matchupId: string;
    matchupLabel: string;
    winnerId: string;
    winnerName: string;
  }> = [];
  const unpublishedClosedMatchups: Matchup[] = [];
  const unpublishedByStage: Partial<Record<KnockoutStage, number>> = {};

  for (const stage of knockoutOrder) {
    const stageList = matchups.filter((m) => m.stage === stage);
    for (const m of stageList) {
      const effectiveStatus = getVotingStatusInfo(m, nowMs).effectiveStatus;
      const bothFilled = Boolean(m.participantAId && m.participantBId);
      const candidate = getMatchupWinnerCandidate(m, votesByContest, nowMs);

      if (bothFilled && effectiveStatus === 'closed' && !m.resultsPublished) {
        unpublishedClosedMatchups.push(m);
        unpublishedByStage[stage] = (unpublishedByStage[stage] || 0) + 1;
      }

      if (bothFilled && !m.winnerId && candidate.isExactTie) {
        exactTies.push({
          contestId: m.id,
          contestLabel: m.label,
          kind: 'matchup',
          stage: m.stage,
          participantAId: m.participantAId,
          participantAName: getParticipantName(participantById, m.participantAId),
          participantBId: m.participantBId,
          participantBName: getParticipantName(participantById, m.participantBId),
          votesEach: candidate.votesEach,
          hasActiveTiebreaker: hasTiebreakerPair(m.participantAId, m.participantBId),
        });
      }

      if (!m.winnerId && candidate.winnerId && candidate.source === 'votes') {
        pendingWinnerInferences.push({
          matchupId: m.id,
          matchupLabel: m.label,
          winnerId: candidate.winnerId,
          winnerName: getParticipantName(participantById, candidate.winnerId),
        });
      }

      if (candidate.winnerId) {
        const nextLink = NEXT_MATCHUP_MAP[m.id];
        if (nextLink) {
          const target = matchupById.get(nextLink.targetId);
          if (target) {
            const currentSlotVal =
              nextLink.slot === 'A' ? target.participantAId : target.participantBId;
            if (!currentSlotVal) {
              pendingAutoAdvances.push({
                fromMatchupId: m.id,
                fromLabel: m.label,
                fromStage: m.stage,
                winnerId: candidate.winnerId,
                winnerName: getParticipantName(participantById, candidate.winnerId),
                source: candidate.source,
                toMatchupId: target.id,
                toLabel: target.label || KNOCKOUT_LINEAGE[target.id]?.labelA || target.id.toUpperCase(),
                slot: nextLink.slot,
              });
            }
          }
        }
      }
    }
  }

  // 3) Match resolved tiebreakers back to unresolved tied source matchups
  const resolvableTiebreakers: ResolvableTiebreakerItem[] = [];
  for (const tb of tiebreakers) {
    const candidate = getMatchupWinnerCandidate(tb, votesByContest, nowMs);
    if (!candidate.winnerId) continue;
    const sourceMatchup = matchups.find((m) => {
      if (m.stage === 'tiebreaker') return false;
      if (m.winnerId) return false;
      if (!m.participantAId || !m.participantBId) return false;
      const pair = [m.participantAId, m.participantBId];
      return pair.includes(tb.participantAId) && pair.includes(tb.participantBId);
    });
    if (!sourceMatchup) continue;
    const nextLink = NEXT_MATCHUP_MAP[sourceMatchup.id];
    resolvableTiebreakers.push({
      tiebreakerId: tb.id,
      tiebreakerLabel: tb.label,
      winnerId: candidate.winnerId,
      winnerName: getParticipantName(participantById, candidate.winnerId),
      sourceMatchupId: sourceMatchup.id,
      sourceMatchupLabel: sourceMatchup.label,
      sourceStage: sourceMatchup.stage,
      nextMatchupId: nextLink?.targetId,
      nextSlot: nextLink?.slot,
    });
  }

  // 4) Build per-stage health snapshots
  const stages: StageHealthSnapshot[] = [];

  const groupStatuses = groups.map((g) => getVotingStatusInfo(g, nowMs).effectiveStatus);
  const groupOpen = groupStatuses.filter((s) => s === 'open').length;
  const groupSched = groupStatuses.filter((s) => s === 'scheduled').length;
  const groupClosed = groupStatuses.filter((s) => s === 'closed').length;
  const groupPub = groups.filter((g) => g.resultsPublished).length;
  const groupFilled = groups.filter((g) =>
    participants.some((p) => p.groupId === g.id && !p.isDemo),
  ).length;
  const groupTies = exactTies.filter((t) => t.stage === 'groups').length;
  const groupDecided = groupPub;
  const groupPct = groups.length > 0 ? Math.round((groupDecided / groups.length) * 100) : 0;

  stages.push({
    key: 'groups',
    label: 'Fase de Grupos',
    shortLabel: 'Grupos',
    total: groups.length,
    filled: groupFilled,
    open: groupOpen,
    scheduled: groupSched,
    closed: groupClosed,
    decided: groupDecided,
    published: groupPub,
    tied: groupTies,
    readyToOpen: groupFilled - groupOpen - groupClosed > 0 ? groupFilled - groupOpen - groupClosed : 0,
    completionPct: groupPct,
    status:
      groupTies > 0
        ? 'tie'
        : groupOpen > 0
          ? 'live'
          : groups.length > 0 && groupPub >= groups.length
            ? 'completed'
            : groupFilled > 0
              ? 'ready'
              : 'upcoming',
  });

  for (const stage of knockoutOrder) {
    const stageList = matchups.filter((m) => m.stage === stage);
    const total = stageList.length;
    const filled = stageList.filter((m) => Boolean(m.participantAId && m.participantBId)).length;
    const statuses = stageList.map((m) => getVotingStatusInfo(m, nowMs).effectiveStatus);
    const open = statuses.filter((s) => s === 'open').length;
    const scheduled = statuses.filter((s) => s === 'scheduled').length;
    const closed = statuses.filter((s) => s === 'closed').length;
    const published = stageList.filter((m) => m.resultsPublished).length;
    const decided = stageList.filter((m) => Boolean(m.winnerId)).length;
    const tied = exactTies.filter((t) => t.stage === stage).length;
    const readyToOpen = stageList.filter(
      (m) =>
        Boolean(m.participantAId && m.participantBId) &&
        !m.winnerId &&
        getVotingStatusInfo(m, nowMs).effectiveStatus === 'scheduled',
    ).length;
    const completionPct = total > 0 ? Math.round((decided / total) * 100) : 0;
    const shortLabel =
      stage === 'round_of_32'
        ? '16-avos'
        : stage === 'round_of_16'
          ? 'Oitavas'
          : stage === 'quarterfinals'
            ? 'Quartas'
            : stage === 'semifinals'
              ? 'Semis'
              : 'Final';

    stages.push({
      key: stage as Exclude<TournamentPhaseKey, 'completed'>,
      label: getKnockoutStageLabel(stage),
      shortLabel,
      total,
      filled,
      open,
      scheduled,
      closed,
      decided,
      published,
      tied,
      readyToOpen,
      completionPct,
      status:
        tied > 0
          ? 'tie'
          : open > 0
            ? 'live'
            : total > 0 && decided >= total
              ? 'completed'
              : filled > 0
                ? 'ready'
                : 'upcoming',
    });
  }

  // 5) Determine Champion & Current Active Phase
  const finalMatch = matchups.find((m) => m.stage === 'final');
  const champion =
    finalMatch?.winnerId
      ? {
          id: finalMatch.winnerId,
          name: getParticipantName(participantById, finalMatch.winnerId),
          fromMatchupId: finalMatch.id,
        }
      : null;

  let activePhase: TournamentPhaseKey = 'groups';
  if (champion) {
    activePhase = 'completed';
  } else {
    const liveStage = [...stages].reverse().find((s) => s.open > 0);
    if (liveStage) {
      activePhase = liveStage.key;
    } else {
      const tieStage = [...stages].reverse().find((s) => s.tied > 0);
      if (tieStage) {
        activePhase = tieStage.key;
      } else {
        const furthestActive = [...stages]
          .reverse()
          .find((s) => s.key !== 'groups' && s.filled > 0 && s.decided < s.total);
        if (furthestActive) {
          activePhase = furthestActive.key;
        } else {
          const furthestPopulated = [...stages]
            .reverse()
            .find((s) => s.key !== 'groups' && s.filled > 0);
          activePhase = furthestPopulated ? furthestPopulated.key : 'groups';
        }
      }
    }
  }

  const activePhaseLabel =
    activePhase === 'completed'
      ? 'Finalizado'
      : activePhase === 'groups'
        ? 'Fase de Grupos'
        : getKnockoutStageLabel(activePhase);

  const recommendedFocusScope: VotingFocusScope =
    activePhase === 'completed' ? 'final' : activePhase;

  const recommendedFocusTargetId = (() => {
    if (recommendedFocusScope === 'groups') {
      const openGroup = groups.find((g) => getVotingStatusInfo(g, nowMs).effectiveStatus === 'open');
      return openGroup?.id || groups[0]?.id || 'a';
    }
    const stageList = matchups.filter((m) => m.stage === recommendedFocusScope);
    const openMatch = stageList.find(
      (m) =>
        Boolean(m.participantAId && m.participantBId) &&
        getVotingStatusInfo(m, nowMs).effectiveStatus === 'open',
    );
    const filledMatch = stageList.find((m) => Boolean(m.participantAId && m.participantBId));
    return openMatch?.id || filledMatch?.id || stageList[0]?.id || 'o1';
  })();

  const currentFocusScope = config.votingFocusScope || 'groups';
  const focusOutOfSync =
    activePhase !== 'completed' &&
    currentFocusScope !== recommendedFocusScope &&
    (activePhase !== 'groups' || config.knockoutUnlocked);

  const missingVideoCount = participants.filter(
    (p) => !p.isDemo && !p.youtubeUrl?.trim(),
  ).length;

  // 6) Prioritized Smart Next Actions
  const recommendedActions: SmartNextAction[] = [];

  for (const rtb of resolvableTiebreakers) {
    recommendedActions.push({
      id: `apply-tb-${rtb.tiebreakerId}`,
      priority: 1,
      tone: 'emerald',
      title: `Aplicar vencedor do desempate: ${rtb.winnerName}`,
      description: `Fecha "${rtb.sourceMatchupLabel}" e já coloca ${rtb.winnerName} na próxima fase automaticamente.`,
      ctaLabel: 'Aplicar & Avançar',
      kind: 'apply_tiebreaker',
      tiebreakerId: rtb.tiebreakerId,
      matchupId: rtb.sourceMatchupId,
      winnerId: rtb.winnerId,
      stage: rtb.sourceStage,
    });
  }

  if (pendingAutoAdvances.length > 0 || pendingWinnerInferences.length > 0) {
    const count = pendingAutoAdvances.length;
    const sample = pendingAutoAdvances
      .slice(0, 2)
      .map((a) => `${a.winnerName} → ${a.toMatchupId.toUpperCase()}`)
      .join(', ');
    recommendedActions.push({
      id: 'auto-advance-bracket',
      priority: 2,
      tone: 'amber',
      title:
        count > 0
          ? `Completar ${count} ${count === 1 ? 'vaga' : 'vagas'} da próxima fase`
          : `Confirmar ${pendingWinnerInferences.length} vencedor(es) pendente(s)`,
      description:
        count > 0
          ? `Vencedores já definidos aguardando preenchimento automático (${sample}${count > 2 ? '…' : ''}).`
          : 'Há duelos encerrados com líder claro nos votos pronto para avançar.',
      ctaLabel: 'Completar Agora',
      kind: 'auto_advance',
    });
  }

  for (const tie of exactTies.slice(0, 3)) {
    if (tie.hasActiveTiebreaker) continue;
    recommendedActions.push({
      id: `create-tb-${tie.contestId}`,
      priority: 3,
      tone: 'rose',
      title: `Empate em ${tie.contestLabel}`,
      description: `${tie.participantAName} × ${tie.participantBName} empatados com ${tie.votesEach} votos cada.`,
      ctaLabel: 'Criar Desempate 5m',
      kind: 'create_tiebreaker',
      participantAId: tie.participantAId,
      participantBId: tie.participantBId,
      label: `Desempate · ${tie.contestLabel}`,
      targetTab: 'voting',
      targetSub: 'oitavas',
    });
  }

  const unpubStages = Object.entries(unpublishedByStage) as Array<[KnockoutStage, number]>;
  for (const [st, cnt] of unpubStages) {
    if (!cnt) continue;
    recommendedActions.push({
      id: `publish-${st}`,
      priority: 4,
      tone: 'amber',
      title: `Publicar ${getKnockoutStageLabel(st)} (%)`,
      description: `${cnt} ${cnt === 1 ? 'confronto encerrado' : 'confrontos encerrados'} aguardando liberação em porcentagem no site público.`,
      ctaLabel: 'Publicar (%)',
      kind: 'publish_stage',
      stage: st,
    });
  }

  if (focusOutOfSync) {
    recommendedActions.push({
      id: 'sync-focus-stage',
      priority: 5,
      tone: 'neutral',
      title: `Sincronizar foco da Home para ${activePhaseLabel}`,
      description: `O site ainda aponta para "${currentFocusScope === 'groups' ? 'Grupos' : getKnockoutStageLabel(currentFocusScope as KnockoutStage)}", mas a etapa atual já é ${activePhaseLabel}.`,
      ctaLabel: 'Atualizar Foco',
      kind: 'sync_focus',
      stage: activePhase === 'groups' || activePhase === 'completed' ? undefined : activePhase,
    });
  }

  const nextReadyStage = stages.find(
    (s) => s.key !== 'groups' && s.readyToOpen > 0 && s.open === 0,
  );
  if (nextReadyStage) {
    recommendedActions.push({
      id: `open-${nextReadyStage.key}`,
      priority: 6,
      tone: 'neutral',
      title: `Abrir votação: ${nextReadyStage.label}`,
      description: `${nextReadyStage.readyToOpen} ${nextReadyStage.readyToOpen === 1 ? 'duelo preenchido' : 'duelos preenchidos'} aguardando abertura.`,
      ctaLabel: 'Configurar Fase',
      kind: 'open_stage',
      stage: nextReadyStage.key as KnockoutStage,
      targetTab: 'bracket',
      targetSub: 'knockout',
    });
  }

  if (pendingRegistrationsCount > 0) {
    recommendedActions.push({
      id: 'review-regs',
      priority: 7,
      tone: 'neutral',
      title: `Revisar ${pendingRegistrationsCount} inscriç${pendingRegistrationsCount === 1 ? 'ão' : 'ões'} pendente(s)`,
      description: 'Novos editores aguardando aprovação no painel.',
      ctaLabel: 'Ver Inscrições',
      kind: 'review_regs',
      targetTab: 'participants',
      targetSub: 'registrations',
    });
  }

  if (missingVideoCount > 0) {
    recommendedActions.push({
      id: 'manage-videos',
      priority: 8,
      tone: 'neutral',
      title: `${missingVideoCount} competidor(es) sem vídeo`,
      description: 'Vincule os edits do YouTube antes de abrir os duelos.',
      ctaLabel: 'Abrir Edits',
      kind: 'manage_videos',
      targetTab: 'participants',
      targetSub: 'videos',
    });
  }

  recommendedActions.sort((a, b) => a.priority - b.priority);

  return {
    activePhase,
    activePhaseLabel,
    recommendedFocusScope,
    recommendedFocusTargetId,
    stages,
    pendingAutoAdvances,
    pendingWinnerInferences,
    exactTies,
    resolvableTiebreakers,
    activeTiebreakersCount: activeTiebreakers.length,
    unpublishedClosedMatchups,
    unpublishedByStage,
    missingVideoCount,
    champion,
    focusOutOfSync: Boolean(focusOutOfSync),
    recommendedActions,
  };
}

/**
 * Picks the smartest default stage to show on the public Bracket page:
 * prefers an active open stage, then a stage with pending tie/next matches,
 * then the latest populated stage (so fans aren't stuck viewing finished Oitavas
 * once Quartas/Semis/Final are ready!).
 */
export function pickSmartBracketStage(input: {
  matchups: Matchup[];
  hasRoundOf32: boolean;
  nowMs?: number;
}): KnockoutStage {
  const { matchups, hasRoundOf32, nowMs = Date.now() } = input;
  const order: KnockoutStage[] = hasRoundOf32
    ? ['round_of_32', 'round_of_16', 'quarterfinals', 'semifinals', 'final']
    : ['round_of_16', 'quarterfinals', 'semifinals', 'final'];

  // 1) Latest stage with an open matchup
  for (let i = order.length - 1; i >= 0; i--) {
    const st = order[i];
    if (
      matchups.some(
        (m) =>
          m.stage === st &&
          Boolean(m.participantAId || m.participantBId) &&
          getVotingStatusInfo(m, nowMs).effectiveStatus === 'open',
      )
    ) {
      return st;
    }
  }

  // 2) Latest stage with filled matchups that aren't all decided yet
  for (let i = order.length - 1; i >= 0; i--) {
    const st = order[i];
    const list = matchups.filter((m) => m.stage === st);
    const hasFilled = list.some((m) => Boolean(m.participantAId || m.participantBId));
    const hasUndecided = list.some((m) => !m.winnerId);
    if (hasFilled && hasUndecided) return st;
  }

  // 3) Latest populated stage (e.g., Final once finished!)
  for (let i = order.length - 1; i >= 0; i--) {
    const st = order[i];
    if (matchups.some((m) => m.stage === st && Boolean(m.participantAId || m.participantBId))) {
      return st;
    }
  }

  return hasRoundOf32 ? 'round_of_32' : 'round_of_16';
}
