import type {
  Group,
  KnockoutStage,
  Matchup,
  Participant,
  PublishedResult,
} from '../types/championship';
import { getKnockoutStageLabel, getVotingStatusInfo } from './votingRules';

export interface DuelHighlight {
  matchupId: string;
  label: string;
  stageLabel: string;
  winnerId: string;
  winnerName: string;
  winnerPct: number;
  runnerUpName: string;
  runnerUpPct: number;
  marginPct: number;
  isTiebreaker: boolean;
}

export interface GroupLeaderHighlight {
  groupId: string;
  groupName: string;
  leaderId: string;
  leaderName: string;
  leaderPct: number;
}

export interface TournamentHighlights {
  publishedGroupsCount: number;
  totalGroupsCount: number;
  publishedMatchupsCount: number;
  totalMatchupsCount: number;
  publishedTiebreakersCount: number;
  closestDuel: DuelHighlight | null;
  biggestVictory: DuelHighlight | null;
  strongestGroupLeader: GroupLeaderHighlight | null;
  champion: {
    participantId: string;
    name: string;
    percentage: number;
  } | null;
  openContestsCount: number;
  hasAnyPublishedData: boolean;
}

export interface JourneyStep {
  id: string;
  kind: 'group' | 'knockout' | 'tiebreaker';
  title: string;
  stageLabel: string;
  opponentNames: string[];
  outcome: 'won' | 'eliminated' | 'qualified' | 'open' | 'pending';
  percentage: number | null;
  rank: number | null;
  deepLink: string;
  matchupId?: string;
}

export interface ParticipantJourney {
  participantId: string;
  steps: JourneyStep[];
  activeOpenMatchup: Matchup | null;
  activeOpponent: Participant | null;
  winsCount: number;
  isChampion: boolean;
}

const KNOCKOUT_CHRONO_ORDER: Record<string, number> = {
  round_of_32: 1,
  round_of_16: 2,
  quarterfinals: 3,
  semifinals: 4,
  final: 5,
  tiebreaker: 6,
};

function roundOne(val: number): number {
  return Math.round(val * 10) / 10;
}

function getPublishedResultMap(publishedResults: PublishedResult[]): Map<string, PublishedResult> {
  const map = new Map<string, PublishedResult>();
  for (const r of publishedResults) {
    if (r.published) {
      map.set(r.groupId, r);
    }
  }
  return map;
}

/**
 * Calcula destaques editoriais reais da edição exclusivamente com base em
 * resultados publicados em porcentagem (%) — nunca expõe contagem bruta de votos.
 */
export function computeTournamentHighlights(params: {
  groups: Group[];
  matchups: Matchup[];
  participants: Participant[];
  publishedResults: PublishedResult[];
  nowMs?: number;
}): TournamentHighlights {
  const { groups, matchups, publishedResults, nowMs = Date.now() } = params;
  const resultMap = getPublishedResultMap(publishedResults);

  const mainMatchups = matchups.filter((m) => m.stage !== 'tiebreaker');
  const tiebreakers = matchups.filter((m) => m.stage === 'tiebreaker');

  const publishedGroups = groups.filter((g) => Boolean(resultMap.get(g.id)));
  const publishedMainMatchups = mainMatchups.filter(
    (m) => m.resultsPublished && Boolean(resultMap.get(m.id)),
  );
  const publishedTiebreakers = tiebreakers.filter(
    (m) => m.resultsPublished && Boolean(resultMap.get(m.id)),
  );

  const duelHighlights: DuelHighlight[] = [];
  for (const m of [...publishedMainMatchups, ...publishedTiebreakers]) {
    const res = resultMap.get(m.id);
    if (!res || res.standings.length < 2) continue;
    const sorted = [...res.standings].sort((a, b) => {
      if (a.qualified !== b.qualified) return a.qualified ? -1 : 1;
      return b.percentage - a.percentage;
    });
    const winner = sorted[0];
    const runnerUp = sorted[1];
    if (!winner || !runnerUp) continue;
    duelHighlights.push({
      matchupId: m.id,
      label: m.label,
      stageLabel: m.stage === 'tiebreaker' ? 'Desempate' : getKnockoutStageLabel(m.stage),
      winnerId: winner.participantId,
      winnerName: winner.participantName,
      winnerPct: roundOne(winner.percentage),
      runnerUpName: runnerUp.participantName,
      runnerUpPct: roundOne(runnerUp.percentage),
      marginPct: roundOne(Math.abs(winner.percentage - runnerUp.percentage)),
      isTiebreaker: m.stage === 'tiebreaker',
    });
  }

  let closestDuel: DuelHighlight | null = null;
  let biggestVictory: DuelHighlight | null = null;
  for (const d of duelHighlights) {
    if (!closestDuel || d.marginPct < closestDuel.marginPct) {
      closestDuel = d;
    }
    if (!biggestVictory || d.winnerPct > biggestVictory.winnerPct) {
      biggestVictory = d;
    }
  }

  let strongestGroupLeader: GroupLeaderHighlight | null = null;
  for (const g of publishedGroups) {
    const res = resultMap.get(g.id);
    if (!res || res.standings.length === 0) continue;
    const leader = [...res.standings].sort((a, b) => a.rank - b.rank)[0];
    if (!leader) continue;
    if (!strongestGroupLeader || leader.percentage > strongestGroupLeader.leaderPct) {
      strongestGroupLeader = {
        groupId: g.id,
        groupName: g.name,
        leaderId: leader.participantId,
        leaderName: leader.participantName,
        leaderPct: roundOne(leader.percentage),
      };
    }
  }

  let champion: TournamentHighlights['champion'] = null;
  const finalMatch = mainMatchups.find((m) => m.stage === 'final' && m.resultsPublished);
  if (finalMatch) {
    const res = resultMap.get(finalMatch.id);
    const champRow =
      res?.standings.find((s) => s.qualified) ||
      res?.standings.slice().sort((a, b) => b.percentage - a.percentage)[0];
    if (champRow) {
      champion = {
        participantId: champRow.participantId,
        name: champRow.participantName,
        percentage: roundOne(champRow.percentage),
      };
    }
  }

  const openGroupsCount = groups.filter(
    (g) => getVotingStatusInfo(g, nowMs).effectiveStatus === 'open',
  ).length;
  const openMatchupsCount = matchups.filter(
    (m) =>
      getVotingStatusInfo(m, nowMs).effectiveStatus === 'open' &&
      Boolean(m.participantAId && m.participantBId),
  ).length;

  return {
    publishedGroupsCount: publishedGroups.length,
    totalGroupsCount: groups.length,
    publishedMatchupsCount: publishedMainMatchups.length,
    totalMatchupsCount: mainMatchups.length,
    publishedTiebreakersCount: publishedTiebreakers.length,
    closestDuel,
    biggestVictory,
    strongestGroupLeader,
    champion,
    openContestsCount: openGroupsCount + openMatchupsCount,
    hasAnyPublishedData:
      publishedGroups.length > 0 ||
      publishedMainMatchups.length > 0 ||
      publishedTiebreakers.length > 0,
  };
}

/**
 * Monta a linha do tempo real de um editor (grupo + confrontos do mata-mata + desempates).
 * Retorna porcentagem apenas quando o resultado oficial está publicado.
 */
export function getParticipantJourney(params: {
  participantId: string;
  groups: Group[];
  matchups: Matchup[];
  participants: Participant[];
  publishedResults: PublishedResult[];
  nowMs?: number;
}): ParticipantJourney {
  const { participantId, groups, matchups, participants, publishedResults, nowMs = Date.now() } = params;
  const resultMap = getPublishedResultMap(publishedResults);
  const participant = participants.find((p) => p.id === participantId);
  const participantsById = new Map(participants.map((p) => [p.id, p]));
  const steps: JourneyStep[] = [];

  if (participant) {
    const group = groups.find((g) => g.id === participant.groupId);
    if (group) {
      const groupRes = resultMap.get(group.id);
      const standing = groupRes?.standings.find((s) => s.participantId === participantId);
      const groupStatus = getVotingStatusInfo(group, nowMs).effectiveStatus;
      const peers = participants
        .filter((p) => p.groupId === group.id && p.id !== participantId)
        .map((p) => p.name);

      let outcome: JourneyStep['outcome'] = 'pending';
      if (standing) {
        outcome = standing.qualified ? 'qualified' : 'eliminated';
      } else if (participant.qualified) {
        outcome = 'qualified';
      } else if (groupStatus === 'open') {
        outcome = 'open';
      }

      steps.push({
        id: `group-${group.id}`,
        kind: 'group',
        title: group.name,
        stageLabel: 'Fase de Grupos',
        opponentNames: peers.slice(0, 4),
        outcome,
        percentage: standing ? roundOne(standing.percentage) : null,
        rank: standing?.rank ?? null,
        deepLink: `/grupos/${group.id}`,
      });
    }
  }

  const relatedMatchups = matchups
    .filter((m) => m.participantAId === participantId || m.participantBId === participantId)
    .sort((a, b) => {
      const oa = KNOCKOUT_CHRONO_ORDER[a.stage] ?? 9;
      const ob = KNOCKOUT_CHRONO_ORDER[b.stage] ?? 9;
      if (oa !== ob) return oa - ob;
      return a.id.localeCompare(b.id, undefined, { numeric: true });
    });

  let winsCount = 0;
  let isChampion = false;
  let activeOpenMatchup: Matchup | null = null;
  let activeOpponent: Participant | null = null;

  for (const m of relatedMatchups) {
    const opponentId = m.participantAId === participantId ? m.participantBId : m.participantAId;
    const opponent = opponentId ? participantsById.get(opponentId) : undefined;
    const res = m.resultsPublished ? resultMap.get(m.id) : undefined;
    const standing = res?.standings.find((s) => s.participantId === participantId);
    const status = getVotingStatusInfo(m, nowMs).effectiveStatus;

    let outcome: JourneyStep['outcome'] = 'pending';
    if (m.winnerId) {
      if (m.winnerId === participantId) {
        outcome = 'won';
        if (m.stage !== 'tiebreaker') winsCount += 1;
        if (m.stage === 'final') isChampion = true;
      } else {
        outcome = 'eliminated';
      }
    } else if (status === 'open') {
      outcome = 'open';
      if (!activeOpenMatchup && opponent) {
        activeOpenMatchup = m;
        activeOpponent = opponent;
      }
    }

    steps.push({
      id: `match-${m.id}`,
      kind: m.stage === 'tiebreaker' ? 'tiebreaker' : 'knockout',
      title: m.label,
      stageLabel: m.stage === 'tiebreaker' ? 'Desempate' : getKnockoutStageLabel(m.stage),
      opponentNames: opponent ? [opponent.name] : [],
      outcome,
      percentage: standing ? roundOne(standing.percentage) : null,
      rank: standing?.rank ?? null,
      deepLink: `/chaveamento?duelo=${encodeURIComponent(m.id)}`,
      matchupId: m.id,
    });
  }

  return {
    participantId,
    steps,
    activeOpenMatchup,
    activeOpponent,
    winsCount,
    isChampion,
  };
}

function readThemeCanvasColors(): { bg: string; surface: string; accent: string; text: string } {
  if (typeof window === 'undefined') {
    return { bg: '#08080a', surface: '#121218', accent: '#fbbf24', text: '#fafafa' };
  }
  const styles = window.getComputedStyle(document.documentElement);
  return {
    bg: styles.getPropertyValue('--surface-base').trim() || '#08080a',
    surface: styles.getPropertyValue('--surface-elevated').trim() || '#121218',
    accent: styles.getPropertyValue('--accent-main').trim() || '#fbbf24',
    text: styles.getPropertyValue('--text-primary').trim() || '#fafafa',
  };
}

function downloadCanvasPng(canvas: HTMLCanvasElement, filename: string): Promise<void> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error('Falha ao gerar imagem PNG.'));
        return;
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);
      resolve();
    }, 'image/png');
  });
}

/**
 * Gera poster editorial 1080×1350 dos destaques oficiais da edição (apenas %).
 */
export async function exportEditionHighlightsPosterPng(params: {
  title: string;
  edition: string;
  highlights: TournamentHighlights;
}): Promise<void> {
  const { bg, surface, accent, text } = readThemeCanvasColors();
  const width = 1080;
  const height = 1350;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas indisponível.');

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  const glow = ctx.createRadialGradient(width * 0.5, 220, 40, width * 0.5, 220, 680);
  glow.addColorStop(0, `${accent}2b`);
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);

  ctx.strokeStyle = `${accent}66`;
  ctx.lineWidth = 3;
  ctx.strokeRect(42, 42, width - 84, height - 84);

  // Header
  ctx.fillStyle = accent;
  ctx.font = '700 22px ui-monospace, SFMono-Regular, monospace';
  ctx.textAlign = 'center';
  ctx.fillText(`DESTAQUES OFICIAIS · ${params.edition.toUpperCase()}`, width / 2, 126);

  ctx.fillStyle = text;
  ctx.font = '900 54px system-ui, -apple-system, sans-serif';
  ctx.fillText(params.title.slice(0, 26), width / 2, 198);

  ctx.globalAlpha = 0.65;
  ctx.font = '600 22px system-ui, -apple-system, sans-serif';
  ctx.fillText('Apuração pública em porcentagem (%) · Zero votos brutos expostos', width / 2, 242);
  ctx.globalAlpha = 1;

  // Stat row
  const stats = [
    { label: 'GRUPOS', value: `${params.highlights.publishedGroupsCount}/${params.highlights.totalGroupsCount}` },
    { label: 'DUELOS', value: `${params.highlights.publishedMatchupsCount}/${params.highlights.totalMatchupsCount}` },
    { label: 'DESEMPATES', value: String(params.highlights.publishedTiebreakersCount) },
  ];
  const statW = (width - 196) / 3;
  stats.forEach((s, i) => {
    const x = 98 + i * statW;
    ctx.fillStyle = surface;
    ctx.strokeStyle = `${text}22`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(x + 8, 290, statW - 16, 130, 20);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = accent;
    ctx.font = '700 18px ui-monospace, SFMono-Regular, monospace';
    ctx.fillText(s.label, x + statW / 2, 338);
    ctx.fillStyle = text;
    ctx.font = '900 44px system-ui, sans-serif';
    ctx.fillText(s.value, x + statW / 2, 394);
  });

  const drawHighlightCard = (y: number, kicker: string, headline: string, subline: string, metric: string) => {
    ctx.fillStyle = surface;
    ctx.strokeStyle = `${accent}4a`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(106, y, width - 212, 168, 24);
    ctx.fill();
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.fillStyle = accent;
    ctx.font = '700 19px ui-monospace, SFMono-Regular, monospace';
    ctx.fillText(kicker, 142, y + 50);

    ctx.fillStyle = text;
    ctx.font = '800 34px system-ui, -apple-system, sans-serif';
    ctx.fillText(headline.slice(0, 30), 142, y + 98);

    ctx.globalAlpha = 0.7;
    ctx.font = '600 22px system-ui, -apple-system, sans-serif';
    ctx.fillText(subline.slice(0, 44), 142, y + 138);
    ctx.globalAlpha = 1;

    ctx.textAlign = 'right';
    ctx.fillStyle = accent;
    ctx.font = '900 48px ui-monospace, SFMono-Regular, monospace';
    ctx.fillText(metric, width - 142, y + 106);
  };

  let curY = 468;
  const { champion, closestDuel, biggestVictory, strongestGroupLeader } = params.highlights;

  if (champion) {
    drawHighlightCard(
      curY,
      'CAMPEÃO OFICIAL',
      champion.name,
      'Aproveitamento na Grande Final',
      `${champion.percentage.toFixed(1)}%`,
    );
    curY += 192;
  }

  if (closestDuel) {
    drawHighlightCard(
      curY,
      `DUELO MAIS ACIRRADO · ${closestDuel.stageLabel.toUpperCase()}`,
      `${closestDuel.winnerName} × ${closestDuel.runnerUpName}`,
      `${closestDuel.winnerPct.toFixed(1)}% contra ${closestDuel.runnerUpPct.toFixed(1)}%`,
      `Δ ${closestDuel.marginPct.toFixed(1)}%`,
    );
    curY += 192;
  }

  if (biggestVictory) {
    drawHighlightCard(
      curY,
      `MAIOR DOMÍNIO NO MATA-MATA · ${biggestVictory.stageLabel.toUpperCase()}`,
      biggestVictory.winnerName,
      `Superou ${biggestVictory.runnerUpName}`,
      `${biggestVictory.winnerPct.toFixed(1)}%`,
    );
    curY += 192;
  }

  if (strongestGroupLeader) {
    drawHighlightCard(
      curY,
      `MELHOR LÍDER DE GRUPO · ${strongestGroupLeader.groupName.toUpperCase()}`,
      strongestGroupLeader.leaderName,
      'Maior porcentagem publicada na Fase de Grupos',
      `${strongestGroupLeader.leaderPct.toFixed(1)}%`,
    );
  }

  ctx.textAlign = 'center';
  ctx.fillStyle = text;
  ctx.globalAlpha = 0.6;
  ctx.font = '600 22px system-ui, -apple-system, sans-serif';
  ctx.fillText('Resultados completos em /resultados · @JPEdits00', width / 2, 1262);
  ctx.globalAlpha = 1;

  await downloadCanvasPng(canvas, `destaques-campjp-${Date.now().toString(36)}.png`);
}

/**
 * Gera card quadrado 1080×1080 do editor com sua jornada real (apenas %).
 */
export async function exportParticipantCardPng(params: {
  title: string;
  participant: Participant;
  groupName: string;
  journey: ParticipantJourney;
}): Promise<void> {
  const { bg, surface, accent, text } = readThemeCanvasColors();
  const size = 1080;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas indisponível.');

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, size, size);

  const glow = ctx.createRadialGradient(size / 2, 260, 40, size / 2, 260, 560);
  glow.addColorStop(0, `${accent}33`);
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, size, size);

  ctx.strokeStyle = `${accent}66`;
  ctx.lineWidth = 3;
  ctx.strokeRect(42, 42, size - 84, size - 84);

  ctx.fillStyle = accent;
  ctx.font = '700 21px ui-monospace, SFMono-Regular, monospace';
  ctx.textAlign = 'center';
  ctx.fillText(`${params.title.toUpperCase()} · ${params.groupName.toUpperCase()}`, size / 2, 120);

  // Monogram badge (CORS-safe, never taints canvas)
  const initials = params.participant.name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('') || 'JP';

  ctx.fillStyle = surface;
  ctx.strokeStyle = accent;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(size / 2, 268, 96, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = accent;
  ctx.font = '900 72px system-ui, -apple-system, sans-serif';
  ctx.fillText(initials, size / 2, 294);

  ctx.fillStyle = text;
  ctx.font = '900 62px system-ui, -apple-system, sans-serif';
  ctx.fillText(params.participant.name.slice(0, 22), size / 2, 446);

  ctx.globalAlpha = 0.72;
  ctx.font = '600 28px system-ui, -apple-system, sans-serif';
  ctx.fillText(
    params.participant.channelName?.trim() || params.participant.editTitle.slice(0, 34),
    size / 2,
    494,
  );
  ctx.globalAlpha = 1;

  // Journey milestones box
  const visibleSteps = params.journey.steps.slice(0, 5);
  ctx.fillStyle = surface;
  ctx.strokeStyle = `${accent}44`;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(102, 548, size - 204, 372, 26);
  ctx.fill();
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.fillStyle = accent;
  ctx.font = '700 20px ui-monospace, SFMono-Regular, monospace';
  ctx.fillText(
    params.journey.isChampion
      ? 'JORNADA DO CAMPEÃO'
      : 'JORNADA NO CAMPEONATO',
    140,
    604,
  );

  visibleSteps.forEach((step, idx) => {
    const ry = 656 + idx * 54;
    const badge =
      step.outcome === 'won'
        ? 'VENCEU'
        : step.outcome === 'qualified'
          ? 'CLASSIFICADO'
          : step.outcome === 'eliminated'
            ? 'ELIMINADO'
            : step.outcome === 'open'
              ? 'EM VOTAÇÃO'
              : 'PREVISTO';
    ctx.fillStyle = text;
    ctx.font = '700 24px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`${step.stageLabel} · ${step.title}`.slice(0, 34), 140, ry);

    ctx.fillStyle = step.outcome === 'won' || step.outcome === 'qualified' ? accent : text;
    ctx.globalAlpha = step.outcome === 'eliminated' ? 0.55 : 0.95;
    ctx.font = '700 21px ui-monospace, SFMono-Regular, monospace';
    ctx.textAlign = 'right';
    ctx.fillText(
      step.percentage !== null ? `${step.percentage.toFixed(1)}% · ${badge}` : badge,
      size - 140,
      ry,
    );
    ctx.globalAlpha = 1;
  });

  ctx.textAlign = 'center';
  ctx.fillStyle = text;
  ctx.globalAlpha = 0.6;
  ctx.font = '600 22px system-ui, -apple-system, sans-serif';
  ctx.fillText(`Perfil oficial em /participantes/${params.participant.id} · @JPEdits00`, size / 2, 988);
  ctx.globalAlpha = 1;

  await downloadCanvasPng(canvas, `card-${params.participant.id}-${Date.now().toString(36)}.png`);
}

export function formatJourneyOutcomeLabel(outcome: JourneyStep['outcome']): string {
  switch (outcome) {
    case 'won':
      return 'Avançou';
    case 'qualified':
      return 'Classificado';
    case 'eliminated':
      return 'Encerrado';
    case 'open':
      return 'Votação aberta';
    default:
      return 'Aguardando';
  }
}

export function matchesParticipantSearch(
  participant: Participant,
  rawQuery: string,
): boolean {
  const normalizedQuery = rawQuery
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  if (!normalizedQuery) return true;
  const terms = normalizedQuery.split(/\s+/).filter(Boolean);
  const haystack = [
    participant.name,
    participant.channelName || '',
    participant.editTitle || '',
  ]
    .join(' ')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  return terms.every((term) => haystack.includes(term));
}

export type { KnockoutStage };
