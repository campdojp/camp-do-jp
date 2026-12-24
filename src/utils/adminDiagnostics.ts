import type { AdminSystemStatus } from '../services/adminApiClient';
import type {
  AdminAuditLog,
  ChampionshipConfig,
  Group,
  LiveAnnouncement,
  Matchup,
  Participant,
  RegistrationRecord,
  VoteRecord,
} from '../types/championship';
import type { SmartTournamentAnalysis } from './smartTournament.js';
import { getKnockoutStageLabel, getVotingStatusInfo } from './votingRules.js';

export interface DiagnosticAlert {
  id: string;
  severity: 'critical' | 'warning' | 'info';
  category: 'inconsistencia' | 'configuracao' | 'sincronizacao' | 'pendencia';
  title: string;
  description: string;
  targetTab: 'overview' | 'voting' | 'bracket' | 'participants' | 'community' | 'settings' | 'broadcast' | 'kroma-hq';
  targetSub?: string;
}

export interface UpcomingEventItem {
  id: string;
  kind: 'cue' | 'matchup_open' | 'matchup_close' | 'group_open' | 'group_close' | 'countdown';
  label: string;
  sublabel: string;
  atMs: number;
  targetTab: 'voting' | 'bracket' | 'broadcast' | 'settings';
  targetSub?: string;
}

export interface AdminActivityItem {
  id: string;
  kind: 'audit' | 'vote' | 'registration' | 'announcement';
  title: string;
  detail: string;
  timestampMs: number;
  targetTab: 'voting' | 'participants' | 'community' | 'settings' | 'overview';
  targetSub?: string;
}

export interface KromaStarterPrompt {
  id: string;
  label: string;
  prompt: string;
  priority: number;
}

const AUDIT_ACTION_LABELS: Record<string, string> = {
  'save-config': 'Configuração atualizada',
  'save-participant': 'Participante salvo',
  'delete-participant': 'Participante removido',
  'save-group': 'Grupo atualizado',
  'save-matchup': 'Confronto atualizado',
  'publish-result': 'Resultado publicado (%)',
  'publish-all-matchups': 'Resultados do mata-mata publicados',
  'auto-advance-bracket': 'Fases auto-completadas',
  'create-tiebreaker': 'Desempate relâmpago criado',
  'apply-tiebreaker-winner': 'Vencedor do desempate aplicado',
  'trigger-stage-cue': 'Telão ao vivo disparado',
  'clear-stage-cue': 'Telão ao vivo encerrado',
  'review-registration': 'Inscrição analisada',
  'save-chat-role': 'Cargo do chat salvo',
  'delete-chat-role': 'Cargo do chat removido',
  'clear-chat': 'Mensagens do chat limpas',
  'create-announcement': 'Aviso oficial publicado',
  'resolve-ai-queue': 'Retenção de moderação revisada',
};

function parseMs(value?: unknown): number {
  if (!value) return 0;
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isFinite(ms) ? ms : 0;
  }
  if (typeof value === 'object' && value !== null && 'toMillis' in value) {
    const fn = (value as { toMillis?: unknown }).toMillis;
    if (typeof fn === 'function') {
      const ms = Number(fn.call(value));
      return Number.isFinite(ms) ? ms : 0;
    }
  }
  if (typeof value === 'string') {
    const ms = Date.parse(value);
    return Number.isFinite(ms) ? ms : 0;
  }
  return 0;
}

/**
 * Computes real operational diagnostics (data inconsistencies, incomplete config,
 * sync warnings) without mutating any state or inventing alerts.
 */
export function buildAdminDiagnostics(params: {
  config: ChampionshipConfig;
  groups: Group[];
  matchups: Matchup[];
  participants: Participant[];
  votesByContest: Record<string, Record<string, number>>;
  systemStatus?: AdminSystemStatus;
  smart: SmartTournamentAnalysis;
  nowMs?: number;
  pendingRegistrationsCount?: number;
}): DiagnosticAlert[] {
  const {
    config,
    groups,
    matchups,
    participants,
    systemStatus,
    smart,
    nowMs = Date.now(),
    pendingRegistrationsCount = 0,
  } = params;

  const alerts: DiagnosticAlert[] = [];
  const participantIds = new Set(participants.map((p) => p.id));

  // 1. Data inconsistencies in matchups
  for (const m of matchups) {
    const isTiebreaker = m.stage === 'tiebreaker' || m.id.startsWith('tb-');
    const hasA = Boolean(m.participantAId);
    const hasB = Boolean(m.participantBId);
    const status = getVotingStatusInfo(m, nowMs);

    if (m.winnerId && m.winnerId !== m.participantAId && m.winnerId !== m.participantBId) {
      alerts.push({
        id: `inc-winner-${m.id}`,
        severity: 'critical',
        category: 'inconsistencia',
        title: `Vencedor incompatível em ${m.label}`,
        description:
          'O vencedor gravado não corresponde a nenhum dos dois competidores atuais do duelo.',
        targetTab: 'bracket',
        targetSub: 'knockout',
      });
    }

    if (status.effectiveStatus === 'open' && (!hasA || !hasB)) {
      alerts.push({
        id: `inc-open-missing-${m.id}`,
        severity: 'critical',
        category: 'inconsistencia',
        title: `Duelo aberto sem dois editores: ${m.label}`,
        description:
          'A votação está liberada, mas ainda falta definir pelo menos um competidor.',
        targetTab: isTiebreaker ? 'voting' : 'bracket',
        targetSub: isTiebreaker ? 'oitavas' : 'knockout',
      });
    }

    if (hasA && !participantIds.has(m.participantAId!)) {
      alerts.push({
        id: `inc-orphan-a-${m.id}`,
        severity: 'warning',
        category: 'inconsistencia',
        title: `Referência ausente no Lado A (${m.label})`,
        description: 'O ID salvo no Lado A não existe mais na lista de participantes.',
        targetTab: 'bracket',
        targetSub: 'knockout',
      });
    }

    if (hasB && !participantIds.has(m.participantBId!)) {
      alerts.push({
        id: `inc-orphan-b-${m.id}`,
        severity: 'warning',
        category: 'inconsistencia',
        title: `Referência ausente no Lado B (${m.label})`,
        description: 'O ID salvo no Lado B não existe mais na lista de participantes.',
        targetTab: 'bracket',
        targetSub: 'knockout',
      });
    }

    if (
      m.votingStatus === 'scheduled' &&
      m.votingClosesAt &&
      parseMs(m.votingClosesAt) > 0 &&
      parseMs(m.votingClosesAt) < nowMs
    ) {
      alerts.push({
        id: `inc-expired-sched-${m.id}`,
        severity: 'warning',
        category: 'inconsistencia',
        title: `Janela expirada em ${m.label}`,
        description:
          'O confronto segue marcado como agendado, mas a data de encerramento já passou.',
        targetTab: 'voting',
        targetSub: 'oitavas',
      });
    }
  }

  // 2. Group inconsistencies
  for (const g of groups) {
    if (
      g.votingStatus === 'scheduled' &&
      g.votingClosesAt &&
      parseMs(g.votingClosesAt) > 0 &&
      parseMs(g.votingClosesAt) < nowMs
    ) {
      alerts.push({
        id: `inc-grp-expired-${g.id}`,
        severity: 'warning',
        category: 'inconsistencia',
        title: `Janela expirada no ${g.name}`,
        description: 'O grupo está como agendado, mas o prazo de fechamento já venceu.',
        targetTab: 'voting',
        targetSub: 'groups',
      });
    }
  }

  // 3. Configuration completeness & operational safety
  if (config.maintenanceMode) {
    alerts.push({
      id: 'cfg-maintenance',
      severity: 'critical',
      category: 'configuracao',
      title: 'Modo manutenção ativado',
      description: 'Visitantes estão vendo a tela de manutenção em vez do site público.',
      targetTab: 'settings',
      targetSub: 'identidade',
    });
  }

  if (!config.title?.trim() || !config.edition?.trim()) {
    alerts.push({
      id: 'cfg-identity-missing',
      severity: 'warning',
      category: 'configuracao',
      title: 'Identidade do campeonato incompleta',
      description: 'Defina o título oficial e a edição nas configurações para exibição correta.',
      targetTab: 'settings',
      targetSub: 'identidade',
    });
  }

  const countdownMs = parseMs(config.countdownEndsAt);
  if (config.countdownLabel?.trim() && countdownMs > 0 && countdownMs < nowMs) {
    alerts.push({
      id: 'cfg-countdown-past',
      severity: 'info',
      category: 'configuracao',
      title: 'Cronômetro global já encerrou',
      description: `A contagem "${config.countdownLabel}" chegou ao fim. Atualize ou limpe o prazo.`,
      targetTab: 'settings',
      targetSub: 'timeline',
    });
  }

  if (smart.focusOutOfSync) {
    alerts.push({
      id: 'sync-focus-mismatch',
      severity: 'warning',
      category: 'sincronizacao',
      title: 'Foco da Home fora da fase atual',
      description: `A fase ativa é ${smart.activePhaseLabel}, mas a Home ainda aponta para outra etapa.`,
      targetTab: 'settings',
      targetSub: 'votacao',
    });
  }

  if (systemStatus) {
    if (!systemStatus.dbConfigured) {
      alerts.push({
        id: 'sync-db-missing',
        severity: 'critical',
        category: 'sincronizacao',
        title: 'Banco PostgreSQL não configurado',
        description: 'DATABASE_URL ausente no ambiente. As gravações definitivas estão bloqueadas.',
        targetTab: 'overview',
      });
    }
    if (!systemStatus.firebaseServiceAccountConfigured) {
      alerts.push({
        id: 'sync-fb-sa-missing',
        severity: 'warning',
        category: 'sincronizacao',
        title: 'Credencial do servidor Firebase ausente',
        description: 'Defina FIREBASE_SERVICE_ACCOUNT_JSON para validação administrativa completa.',
        targetTab: 'settings',
        targetSub: 'sistema',
      });
    }
    if (!systemStatus.hmacSecretConfigured) {
      alerts.push({
        id: 'sync-hmac-missing',
        severity: 'warning',
        category: 'sincronizacao',
        title: 'VOTING_HMAC_SECRET efêmera',
        description:
          'Configure VOTING_HMAC_SECRET fixa no servidor para consistência entre reinicializações.',
        targetTab: 'settings',
        targetSub: 'sistema',
      });
    }
    if (!systemStatus.appUrlConfigured) {
      alerts.push({
        id: 'cfg-app-url-missing',
        severity: 'info',
        category: 'configuracao',
        title: 'APP_URL não definida no ambiente',
        description: 'Links automáticos de e-mail e lembretes ficam mais confiáveis com APP_URL fixa.',
        targetTab: 'settings',
        targetSub: 'sistema',
      });
    }
  }

  if (pendingRegistrationsCount > 0) {
    alerts.push({
      id: 'pend-regs',
      severity: 'info',
      category: 'pendencia',
      title: `${pendingRegistrationsCount} inscriç${pendingRegistrationsCount === 1 ? 'ão' : 'ões'} aguardando aprovação`,
      description: 'Revise canais enviados na aba de Inscrições antes do próximo sorteio.',
      targetTab: 'participants',
      targetSub: 'registrations',
    });
  }

  const order: Record<DiagnosticAlert['severity'], number> = {
    critical: 0,
    warning: 1,
    info: 2,
  };
  return alerts.sort((a, b) => order[a.severity] - order[b.severity]);
}

/**
 * Collects upcoming real scheduled events (stage cues, group/matchup windows, global countdown).
 */
export function buildUpcomingEvents(params: {
  config: ChampionshipConfig;
  groups: Group[];
  matchups: Matchup[];
  nowMs?: number;
  limit?: number;
}): UpcomingEventItem[] {
  const { config, groups, matchups, nowMs = Date.now(), limit = 8 } = params;
  const items: UpcomingEventItem[] = [];

  for (const cue of config.scheduledStageCues || []) {
    if (!cue.enabled) continue;
    const atMs =
      typeof cue.scheduledAtMs === 'number' && cue.scheduledAtMs > 0
        ? cue.scheduledAtMs
        : parseMs(cue.scheduledAtIso);
    if (atMs > nowMs) {
      items.push({
        id: `cue-${cue.id}`,
        kind: 'cue',
        label: cue.title || cue.label || 'Telão programado',
        sublabel: 'Telão ao vivo',
        atMs,
        targetTab: 'broadcast',
      });
    }
  }

  for (const g of groups) {
    const openMs = parseMs(g.votingOpensAt);
    const closeMs = parseMs(g.votingClosesAt);
    if (g.votingStatus === 'scheduled' && openMs > nowMs) {
      items.push({
        id: `grp-open-${g.id}`,
        kind: 'group_open',
        label: `Abertura · ${g.name}`,
        sublabel: 'Fase de Grupos',
        atMs: openMs,
        targetTab: 'voting',
        targetSub: 'groups',
      });
    }
    if (g.votingStatus === 'open' && closeMs > nowMs) {
      items.push({
        id: `grp-close-${g.id}`,
        kind: 'group_close',
        label: `Encerramento · ${g.name}`,
        sublabel: 'Fase de Grupos',
        atMs: closeMs,
        targetTab: 'voting',
        targetSub: 'groups',
      });
    }
  }

  for (const m of matchups) {
    const openMs = parseMs(m.votingOpensAt);
    const closeMs = parseMs(m.votingClosesAt);
    const stageName = getKnockoutStageLabel(m.stage);
    if (m.votingStatus === 'scheduled' && openMs > nowMs) {
      items.push({
        id: `m-open-${m.id}`,
        kind: 'matchup_open',
        label: `Abertura · ${m.label}`,
        sublabel: stageName,
        atMs: openMs,
        targetTab: m.stage === 'round_of_16' ? 'voting' : 'bracket',
        targetSub: m.stage === 'round_of_16' ? 'oitavas' : 'knockout',
      });
    }
    if (m.votingStatus === 'open' && closeMs > nowMs) {
      items.push({
        id: `m-close-${m.id}`,
        kind: 'matchup_close',
        label: `Encerramento · ${m.label}`,
        sublabel: stageName,
        atMs: closeMs,
        targetTab: m.stage === 'round_of_16' ? 'voting' : 'bracket',
        targetSub: m.stage === 'round_of_16' ? 'oitavas' : 'knockout',
      });
    }
  }

  const cdMs = parseMs(config.countdownEndsAt);
  if (cdMs > nowMs) {
    items.push({
      id: 'global-countdown',
      kind: 'countdown',
      label: config.countdownLabel?.trim() || 'Próximo marco oficial',
      sublabel: 'Cronômetro global',
      atMs: cdMs,
      targetTab: 'settings',
      targetSub: 'timeline',
    });
  }

  return items.sort((a, b) => a.atMs - b.atMs).slice(0, limit);
}

/**
 * Merges real audit logs, registrations, announcements and recent votes
 * into a single chronological command-center activity feed.
 */
export function buildRecentActivityFeed(params: {
  auditLogs: AdminAuditLog[];
  registrations: RegistrationRecord[];
  announcements: LiveAnnouncement[];
  votes: VoteRecord[];
  participants: Participant[];
  groups: Group[];
  matchups: Matchup[];
  limit?: number;
}): AdminActivityItem[] {
  const {
    auditLogs,
    registrations,
    announcements,
    votes,
    participants,
    groups,
    matchups,
    limit = 12,
  } = params;

  const participantById = new Map(participants.map((p) => [p.id, p.name]));
  const groupById = new Map(groups.map((g) => [g.id, g.name]));
  const matchupById = new Map(matchups.map((m) => [m.id, m.label]));

  const items: AdminActivityItem[] = [];

  for (const log of auditLogs.slice(0, 12)) {
    const ms = parseMs(log.createdAt);
    if (!ms) continue;
    items.push({
      id: `aud-${log.id}`,
      kind: 'audit',
      title: AUDIT_ACTION_LABELS[log.action] || log.summary || log.action,
      detail: `${log.entityId ? `${log.entityId} · ` : ''}${log.actorEmail || 'Admin'}`,
      timestampMs: ms,
      targetTab: log.action.includes('vote') || log.action.includes('tiebreaker') ? 'voting' : 'overview',
    });
  }

  for (const reg of registrations.slice(0, 10)) {
    const ms = parseMs(reg.updatedAt || reg.createdAt);
    if (!ms) continue;
    const statusText =
      reg.status === 'approved'
        ? 'Aprovada'
        : reg.status === 'rejected'
          ? 'Recusada'
          : 'Pendente';
    items.push({
      id: `reg-${reg.id}`,
      kind: 'registration',
      title: `Inscrição: ${reg.name}`,
      detail: `${statusText}${reg.channelHandle ? ` · ${reg.channelHandle}` : ''}`,
      timestampMs: ms,
      targetTab: 'participants',
      targetSub: 'registrations',
    });
  }

  for (const ann of announcements.slice(0, 6)) {
    const ms = parseMs(ann.createdAt);
    if (!ms) continue;
    items.push({
      id: `ann-${ann.id}`,
      kind: 'announcement',
      title: `Aviso: ${ann.title}`,
      detail: ann.badge || 'Comunicado oficial',
      timestampMs: ms,
      targetTab: 'community',
      targetSub: 'announcements',
    });
  }

  // Group recent votes cleanly by contest (avoid flooding the feed with single votes)
  const latestVoteByContest = new Map<string, { count: number; lastMs: number; lastPart: string }>();
  for (const v of votes.slice(0, 40)) {
    const ms = parseMs(v.updatedAt || v.createdAt);
    if (!ms) continue;
    const cid = String(v.groupId || '');
    if (!cid) continue;
    const prev = latestVoteByContest.get(cid);
    const pName = participantById.get(v.participantId) || v.participantId;
    if (!prev) {
      latestVoteByContest.set(cid, { count: 1, lastMs: ms, lastPart: pName });
    } else {
      prev.count += 1;
      if (ms > prev.lastMs) {
        prev.lastMs = ms;
        prev.lastPart = pName;
      }
    }
  }

  for (const [cid, info] of latestVoteByContest.entries()) {
    const label = groupById.get(cid) || matchupById.get(cid) || cid.toUpperCase();
    items.push({
      id: `vote-batch-${cid}`,
      kind: 'vote',
      title: `${info.count} voto${info.count === 1 ? '' : 's'} recente${info.count === 1 ? '' : 's'} · ${label}`,
      detail: `Último em ${info.lastPart}`,
      timestampMs: info.lastMs,
      targetTab: 'voting',
      targetSub: 'votes',
    });
  }

  return items.sort((a, b) => b.timestampMs - a.timestampMs).slice(0, limit);
}

/**
 * Generates dynamic, phase-aware starter prompts for Kroma from real tournament state.
 */
export function buildKromaStarterPrompts(params: {
  smart?: SmartTournamentAnalysis | null;
  pendingRegistrationsCount?: number;
  missingVideosCount?: number;
  inconsistencyCount?: number;
}): KromaStarterPrompt[] {
  const { smart, pendingRegistrationsCount = 0, missingVideosCount = 0, inconsistencyCount = 0 } = params;
  const out: KromaStarterPrompt[] = [];

  if (smart && smart.exactTies.length > 0) {
    out.push({
      id: 'ties',
      label: `Resolver ${smart.exactTies.length} empate${smart.exactTies.length === 1 ? '' : 's'} agora`,
      prompt:
        'Liste os empates exatos atuais (separando dados confirmados de votações em andamento) e sugira como abrir o desempate relâmpago ou o aviso oficial.',
      priority: 1,
    });
  }

  if (smart && smart.pendingAutoAdvances.length + smart.pendingWinnerInferences.length > 0) {
    const n = smart.pendingAutoAdvances.length + smart.pendingWinnerInferences.length;
    out.push({
      id: 'advance',
      label: `Auto-completar ${n} vaga${n === 1 ? '' : 's'} pronta${n === 1 ? '' : 's'}`,
      prompt:
        'Mostre exatamente quais vencedores já podem avançar no mata-mata e gere o cartão para auto-completar a próxima fase.',
      priority: 2,
    });
  }

  if (inconsistencyCount > 0) {
    out.push({
      id: 'audit',
      label: `Auditar ${inconsistencyCount} alerta${inconsistencyCount === 1 ? '' : 's'} do painel`,
      prompt:
        'Faça uma auditoria objetiva de inconsistências, configurações incompletas e pendências de sincronização do CAMP JP atual.',
      priority: 3,
    });
  }

  if (smart && smart.unpublishedClosedMatchups.length > 0) {
    out.push({
      id: 'publish',
      label: `Publicar ${smart.unpublishedClosedMatchups.length} resultado${smart.unpublishedClosedMatchups.length === 1 ? '' : 's'} (%)`,
      prompt:
        'Quais confrontos encerrados ainda não foram publicados em porcentagem (%)? Prepare o resumo e o cartão de publicação.',
      priority: 4,
    });
  }

  if (pendingRegistrationsCount > 0 || missingVideosCount > 0) {
    out.push({
      id: 'pendings',
      label: 'Revisar pendências do elenco',
      prompt:
        'Resumo separado de inscrições pendentes, participantes sem vídeo e fila de retenção do chat.',
      priority: 5,
    });
  }

  out.push({
    id: 'phase-summary',
    label: smart ? `Resumo de ${smart.activePhaseLabel}` : 'Resumo executivo atual',
    prompt:
      'Monte um resumo executivo claro da fase atual separando: (1) dados publicados, (2) votações em andamento, (3) pendências e (4) próximo passo recomendado.',
    priority: 6,
  });

  out.push({
    id: 'announcement',
    label: 'Preparar aviso oficial',
    prompt:
      'Escreva um aviso oficial curto e envolvente para publicar no site agora sobre a fase atual do CAMP JP (e gere o cartão de aviso).',
    priority: 7,
  });

  out.push({
    id: 'next-edition',
    label: 'Planejar próxima edição (64 vagas)',
    prompt:
      'Ajude a planejar um checklist operacional para a próxima edição (64 vagas / 8x8), destacando o que reaproveitar e o que preparar antes de abrir inscrições.',
    priority: 8,
  });

  return out.sort((a, b) => a.priority - b.priority).slice(0, 4);
}
