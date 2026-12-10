import type {
  ChampionshipConfig,
  Group,
  KnockoutStage,
  Matchup,
  Participant,
  RegulationSections,
  StageRecord,
} from '../types/championship';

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

export const DEFAULT_REGULATION: RegulationSections = {
  generalRules:
    'Conteúdo editável: O CAMP JP é o campeonato oficial de edição de vídeos organizado por @JPEdits00 (JP Edits). Todas as diretrizes oficiais de entrega, formatos aceitos e prazos são definidas pela administração antes de cada etapa.',
  participationRules:
    'Conteúdo editável: A competição reúne 32 editores distribuídos em 8 grupos (A até H). Cada participante envia sua edição autoral para avaliação e votação da comunidade.',
  evaluationCriteria:
    'Conteúdo editável: Em todas as etapas, as obras ficam disponíveis para reprodução antes do voto. Critérios como ritmo, sound design, color grading, narrativa visual e precisão de cortes orientam a escolha.',
  groupFormat:
    'Conteúdo editável: Na Fase de Grupos, todos os 8 grupos (A a H) abrem votação simultaneamente. Os 2 mais votados de cada chave avançam para o mata-mata: Oitavas, Quartas, Semifinais e Grande Final.',
  votingFormat:
    'Conteúdo editável: Cada visitante tem direito a 1 voto por confronto — seja em cada grupo da fase inicial ou em cada duelo direto do mata-mata (Oitavas, Quartas, Semis e Final). Medidas anti-abuso garantem 1 voto único por confronto.',
  tiebreakers:
    'Conteúdo editável: Em caso de empate técnico na contagem oficial de votos em um grupo ou confronto eliminatório, aplicam-se os critérios de desempate definidos pela organização @JPEdits00.',
  schedule:
    'Conteúdo editável: Abertura e encerramento da Fase de Grupos e das fases eliminatórias (Oitavas, Quartas, Semis e Final) seguem o controle oficial no painel administrativo.',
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
      'Todos os 8 grupos abrem votação juntos. O público escolhe 1 edição por grupo e os 2 melhores de cada chave avançam.',
  },
  {
    id: 'stage-2',
    name: 'Oitavas de Final',
    dateLabel: 'Etapa 02',
    status: 'upcoming',
    summary:
      '16 editores classificados em 8 confrontos diretos (1 voto por confronto).',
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
  title: 'CAMP JP',
  organizer: 'JP Edits (@JPEdits00)',
  edition: 'Temporada Oficial · Edição 01',
  description:
    'Campeonato oficial de edição de vídeos organizado por @JPEdits00. Na Fase de Grupos todos os 8 grupos (A–H) abrem juntos com 1 voto por confronto, seguindo para Oitavas, Quartas, Semifinais e Grande Final.',
  status: 'open',
  totalGroups: 8,
  totalParticipants: 32,
  regulation: DEFAULT_REGULATION,
  stageHistory: DEFAULT_STAGE_HISTORY,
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
  GROUP_LETTERS.forEach((letter, groupIdx) => {
    const groupId = letter.toLowerCase();
    for (let slot = 1; slot <= 4; slot++) {
      const globalNum = groupIdx * 4 + slot;
      list.push({
        id: `demo_${groupId}_${slot}`,
        name: `Editor Exemplo ${String(globalNum).padStart(2, '0')}`,
        channelName: `Canal Exemplo ${letter}${slot}`,
        channelUrl: '',
        groupId,
        slotOrder: slot,
        avatarUrl: '',
        bannerUrl: '',
        youtubeUrl: '',
        thumbnailUrl: '',
        editTitle: `Edição Demonstrativa ${letter}${slot}`,
        description:
          'Espaço reservado para cadastro do canal oficial e vídeo enviado pelo participante no painel administrativo.',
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
