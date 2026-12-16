import type {
  ChampionshipConfig,
  Group,
  KnockoutStage,
  Matchup,
  Participant,
  RegulationSections,
  StageRecord,
} from '../types/championship.js';

export const GROUP_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'] as const;

export const KNOCKOUT_STAGES: ReadonlyArray<{
  id: KnockoutStage;
  label: string;
  shortLabel: string;
  count: number;
}> = [
  { id: 'round_of_16', label: 'Oitavas de Final', shortLabel: 'Oitavas', count: 8 },
  { id: 'quarterfinals', label: 'Quartas de Final', shortLabel: 'Quartas', count: 4 },
  { id: 'semifinals', label: 'Semifinais', shortLabel: 'Semis', count: 2 },
  { id: 'final', label: 'Grande Final', shortLabel: 'Final', count: 1 },
];

export const ROUND_OF_16_SEEDS: Record<
  string,
  { seedA: string; seedB: string; groupA: string; rankA: 0 | 1; groupB: string; rankB: 0 | 1; side: 'left' | 'right' }
> = {
  o1: { seedA: '1º Grupo A', seedB: '2º Grupo B', groupA: 'A', rankA: 0, groupB: 'B', rankB: 1, side: 'left' },
  o2: { seedA: '1º Grupo C', seedB: '2º Grupo D', groupA: 'C', rankA: 0, groupB: 'D', rankB: 1, side: 'left' },
  o3: { seedA: '1º Grupo E', seedB: '2º Grupo F', groupA: 'E', rankA: 0, groupB: 'F', rankB: 1, side: 'left' },
  o4: { seedA: '1º Grupo G', seedB: '2º Grupo H', groupA: 'G', rankA: 0, groupB: 'H', rankB: 1, side: 'left' },
  o5: { seedA: '1º Grupo B', seedB: '2º Grupo A', groupA: 'B', rankA: 0, groupB: 'A', rankB: 1, side: 'right' },
  o6: { seedA: '1º Grupo D', seedB: '2º Grupo C', groupA: 'D', rankA: 0, groupB: 'C', rankB: 1, side: 'right' },
  o7: { seedA: '1º Grupo F', seedB: '2º Grupo E', groupA: 'F', rankA: 0, groupB: 'E', rankB: 1, side: 'right' },
  o8: { seedA: '1º Grupo H', seedB: '2º Grupo G', groupA: 'H', rankA: 0, groupB: 'G', rankB: 1, side: 'right' },
};

export const KNOCKOUT_LINEAGE: Record<string, { labelA: string; labelB: string }> = {
  q1: { labelA: 'Venc. Oitavas 01', labelB: 'Venc. Oitavas 02' },
  q2: { labelA: 'Venc. Oitavas 03', labelB: 'Venc. Oitavas 04' },
  q3: { labelA: 'Venc. Oitavas 05', labelB: 'Venc. Oitavas 06' },
  q4: { labelA: 'Venc. Oitavas 07', labelB: 'Venc. Oitavas 08' },
  s1: { labelA: 'Venc. Quartas 01', labelB: 'Venc. Quartas 02' },
  s2: { labelA: 'Venc. Quartas 03', labelB: 'Venc. Quartas 04' },
  f1: { labelA: 'Venc. Semifinal 01', labelB: 'Venc. Semifinal 02' },
};

export const DEFAULT_REGULATION: RegulationSections = {
  generalRules:
    'Conteúdo editável: O CAMP JP é o campeonato oficial de edição de vídeos organizado por @JPEdits00 (JP Edits). Todas as diretrizes oficiais de entrega, formatos aceitos e prazos são definidas pela organização antes de cada etapa.',
  participationRules:
    'Conteúdo editável: A competição reúne 32 editores distribuídos em 8 grupos (A até H). Cada participante envia sua edição autoral para avaliação e votação da comunidade.',
  evaluationCriteria:
    'Conteúdo editável: Em todas as etapas, os vídeos ficam disponíveis para reprodução antes do voto. Critérios como ritmo, sound design, color grading, narrativa visual e precisão de cortes orientam a escolha.',
  groupFormat:
    'Conteúdo editável: Na Fase de Grupos, todos os 8 grupos (A a H) abrem votação simultaneamente. Os 2 mais votados de cada chave avançam para o mata-mata em cruzamento olímpico (1º de um grupo contra 2º de outro).',
  votingFormat:
    'Conteúdo editável: Cada visitante tem direito a 1 voto por dispositivo em cada grupo e em cada confronto direto do mata-mata (Oitavas, Quartas, Semis e Final).',
  tiebreakers:
    'Conteúdo editável: Em caso de empate técnico na contagem oficial de votos em um grupo ou confronto eliminatório, aplicam-se os critérios de desempate definidos pela organização @JPEdits00.',
  schedule:
    'Conteúdo editável: A abertura e o encerramento da Fase de Grupos e das fases eliminatórias (Oitavas, Quartas, Semis e Final) seguem o controle oficial do painel administrativo.',
  disqualificationRules:
    'Conteúdo editável: Uso de material não autorizado fora das regras, manipulação automatizada de votos, envio fora do prazo ou violação de conduta podem resultar em desclassificação imediata.',
};

export const DEFAULT_STAGE_HISTORY: StageRecord[] = [
  {
    id: 'stage-1',
    name: 'Fase de Grupos — Chaves A a H',
    dateLabel: 'Etapa 01',
    status: 'active',
    summary:
      'Todos os 8 grupos abrem juntos. Cada dispositivo vota em 1 edição por grupo e os 2 melhores avançam.',
  },
  {
    id: 'stage-2',
    name: 'Oitavas de Final',
    dateLabel: 'Etapa 02',
    status: 'upcoming',
    summary:
      '16 classificados em cruzamento 1º vs 2º de grupos diferentes (1 voto por dispositivo em cada confronto).',
  },
  {
    id: 'stage-3',
    name: 'Quartas de Final',
    dateLabel: 'Etapa 03',
    status: 'upcoming',
    summary:
      'Os 8 vencedores das Oitavas duelam em 4 confrontos eliminatórios.',
  },
  {
    id: 'stage-4',
    name: 'Semifinais',
    dateLabel: 'Etapa 04',
    status: 'upcoming',
    summary:
      '2 confrontos decisivos definem quem chega à decisão do CAMP JP.',
  },
  {
    id: 'stage-5',
    name: 'Grande Final',
    dateLabel: 'Etapa 05',
    status: 'upcoming',
    summary:
      'Confronto único para consagrar o campeão oficial do CAMP JP.',
  },
];

export const DEFAULT_CHAMPIONSHIP_CONFIG: ChampionshipConfig = {
  id: 'main',
  version: 1,
  title: 'CAMP JP',
  organizer: 'JP Edits (@JPEdits00)',
  edition: 'Temporada Oficial · Edição 01',
  description:
    'Campeonato oficial de edição de vídeos organizado por @JPEdits00. Na Fase de Grupos todos os 8 grupos (A–H) abrem juntos com 1 voto por dispositivo em cada grupo, seguindo para Oitavas (1º vs 2º), Quartas, Semifinais e Grande Final.',
  status: 'open',
  totalGroups: 8,
  totalParticipants: 32,
  regulation: DEFAULT_REGULATION,
  stageHistory: DEFAULT_STAGE_HISTORY,
  countdownEndsAt: '',
  countdownLabel: '',
  registrationOpen: true,
  registrationStatus: 'open',
  registrationOpensAt: '',
  registrationOpensAtMs: 0,
  preRegistrationOpen: false,
  preRegistrationLimit: 32,
  preRegistrationCount: 0,
  preRegistrationOpensAt: '',
  preRegistrationOpensAtMs: 0,
  preRegistrationHidden: false,
  votingFocusMode: false,
  votingFocusEnabled: false,
  votingFocusGroupId: 'a',
  votingFocusAutoRotate: false,
  votingFocusAutoPaused: false,
  votingFocusIntervalMinutes: 10,
  votingFocusNextSwitchAt: '',
  votingFocusNextSwitchAtMs: 0,
  votingFocusRemainingMs: 0,
  votingFocusLastSwitchedAtMs: 0,
  preRegistrationTitle: 'Pré-Inscrição · Edição de Ano Novo',
  preRegistrationDescription:
    'Garanta seu lugar na fila de prioridade da Edição de Ano Novo do CAMP JP. Editores que ainda não competiram nesta edição têm prioridade!',
  knockoutUnlocked: false,
  announcement: {
    enabled: false,
    badge: 'Novidade Oficial',
    title: '',
    message: '',
    ctaLabel: '',
    ctaRoute: '/grupos',
    updatedAtIso: '',
  },
  partnerYoutubers: [],
  showPartnersCorner: true,
  liveChatEnabled: true,
  liveChatOpen: true,
  liveChatLocked: false,
  liveChatSlowModeSeconds: 10,
};

export function buildInitialGroups(): Group[] {
  return GROUP_LETTERS.map((letter, idx) => ({
    id: letter.toLowerCase(),
    letter,
    name: `Grupo ${letter}`,
    order: idx + 1,
    votingStatus: 'open',
    votingOpensAt: '',
    votingClosesAt: '',
    allowVoteChange: false,
    resultsPublished: false,
    qualifiedCount: 2,
  }));
}

export function buildInitialMatchups(): Matchup[] {
  const list: Matchup[] = [];
  for (let i = 1; i <= 8; i++) {
    list.push({
      id: `o${i}`,
      stage: 'round_of_16',
      matchOrder: i,
      label: `Oitavas · Confronto ${String(i).padStart(2, '0')}`,
      participantAId: '',
      participantBId: '',
      votingStatus: 'scheduled',
      votingOpensAt: '',
      votingClosesAt: '',
      allowVoteChange: false,
      resultsPublished: false,
      winnerId: '',
    });
  }
  for (let i = 1; i <= 4; i++) {
    list.push({
      id: `q${i}`,
      stage: 'quarterfinals',
      matchOrder: 8 + i,
      label: `Quartas · Confronto ${String(i).padStart(2, '0')}`,
      participantAId: '',
      participantBId: '',
      votingStatus: 'scheduled',
      votingOpensAt: '',
      votingClosesAt: '',
      allowVoteChange: false,
      resultsPublished: false,
      winnerId: '',
    });
  }
  for (let i = 1; i <= 2; i++) {
    list.push({
      id: `s${i}`,
      stage: 'semifinals',
      matchOrder: 12 + i,
      label: `Semifinal ${String(i).padStart(2, '0')}`,
      participantAId: '',
      participantBId: '',
      votingStatus: 'scheduled',
      votingOpensAt: '',
      votingClosesAt: '',
      allowVoteChange: false,
      resultsPublished: false,
      winnerId: '',
    });
  }
  list.push({
    id: 'f1',
    stage: 'final',
    matchOrder: 15,
    label: 'Grande Final',
    participantAId: '',
    participantBId: '',
    votingStatus: 'scheduled',
    votingOpensAt: '',
    votingClosesAt: '',
    allowVoteChange: false,
    resultsPublished: false,
    winnerId: '',
  });
  return list;
}

export function buildDemoParticipants(): Participant[] {
  const list: Participant[] = [];
  GROUP_LETTERS.forEach((letter) => {
    const groupId = letter.toLowerCase();
    for (let slot = 1; slot <= 4; slot++) {
      list.push({
        id: `demo_${groupId}_${slot}`,
        name: `Exemplo ${letter}${slot}`,
        channelName: `Vaga de exemplo · Grupo ${letter}`,
        channelUrl: '',
        groupId,
        slotOrder: slot,
        avatarUrl: '',
        bannerUrl: '',
        youtubeUrl: '',
        thumbnailUrl: '',
        editTitle: `Espaço de exemplo #${slot} (Grupo ${letter})`,
        description:
          'Participante de exemplo para grupos ainda sem competidores confirmados. Substituído automaticamente ao aprovar inscrições ou adicionar editores.',
        isDemo: true,
        qualified: false,
      });
    }
  });
  return list;
}

export function extractYouTubeId(url: string): string | null {
  if (!url || typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.replace(/^www\./, '').toLowerCase();
    if (host === 'youtu.be') {
      const id = parsed.pathname.slice(1).split('/')[0];
      return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
    }
    if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'youtube-nocookie.com') {
      if (parsed.pathname === '/watch') {
        const v = parsed.searchParams.get('v');
        return v && /^[a-zA-Z0-9_-]{11}$/.test(v) ? v : null;
      }
      const embedMatch = parsed.pathname.match(/^\/(embed|shorts|live)\/([a-zA-Z0-9_-]{11})/);
      if (embedMatch) {
        return embedMatch[2];
      }
    }
  } catch {
    return null;
  }
  return null;
}

export function getYouTubeEmbedUrl(url: string): string | null {
  const id = extractYouTubeId(url);
  if (!id) return null;
  return `https://www.youtube.com/embed/${id}?rel=0&modestbranding=1`;
}

export function getYouTubeThumbnailUrl(url: string): string | null {
  const id = extractYouTubeId(url);
  if (!id) return null;
  return `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
}

export function resolveVideoThumbnailUrl(participant: Pick<Participant, 'thumbnailUrl' | 'youtubeUrl'>): string | null {
  if (participant.thumbnailUrl && isSafeHttpUrl(participant.thumbnailUrl)) {
    return participant.thumbnailUrl;
  }
  return getYouTubeThumbnailUrl(participant.youtubeUrl);
}

export function isSafeHttpUrl(url: string): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}
