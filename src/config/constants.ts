import type {
  ChampionshipConfig,
  Group,
  KnockoutStage,
  LiveStageCue,
  Matchup,
  NewYearTeaserConfig,
  Participant,
  RegulationSections,
  ScheduledStageCue,
  SeasonalGreetingsConfig,
  StageCuePreset,
  StageCueTheme,
  StageRecord,
  StageVideoRules,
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

export const KNOCKOUT_STAGES_64: ReadonlyArray<{
  id: KnockoutStage;
  label: string;
  shortLabel: string;
  count: number;
}> = [
  { id: 'round_of_32', label: '16-avos de Final', shortLabel: '16-avos', count: 16 },
  { id: 'round_of_16', label: 'Oitavas de Final', shortLabel: 'Oitavas', count: 8 },
  { id: 'quarterfinals', label: 'Quartas de Final', shortLabel: 'Quartas', count: 4 },
  { id: 'semifinals', label: 'Semifinais', shortLabel: 'Semis', count: 2 },
  { id: 'final', label: 'Grande Final', shortLabel: 'Final', count: 1 },
];

export const ROUND_OF_32_SEEDS: Record<
  string,
  {
    seedA: string;
    seedB: string;
    groupA: string;
    rankA: 0 | 1 | 2 | 3;
    groupB: string;
    rankB: 0 | 1 | 2 | 3;
    side: 'left' | 'right';
    nextId: string;
    nextSlot: 'A' | 'B';
  }
> = {
  t1: { seedA: '1º Grupo A', seedB: '4º Grupo B', groupA: 'A', rankA: 0, groupB: 'B', rankB: 3, side: 'left', nextId: 'o1', nextSlot: 'A' },
  t2: { seedA: '2º Grupo C', seedB: '3º Grupo D', groupA: 'C', rankA: 1, groupB: 'D', rankB: 2, side: 'left', nextId: 'o1', nextSlot: 'B' },
  t3: { seedA: '1º Grupo E', seedB: '4º Grupo F', groupA: 'E', rankA: 0, groupB: 'F', rankB: 3, side: 'left', nextId: 'o2', nextSlot: 'A' },
  t4: { seedA: '2º Grupo G', seedB: '3º Grupo H', groupA: 'G', rankA: 1, groupB: 'H', rankB: 2, side: 'left', nextId: 'o2', nextSlot: 'B' },
  t5: { seedA: '2º Grupo A', seedB: '3º Grupo B', groupA: 'A', rankA: 1, groupB: 'B', rankB: 2, side: 'left', nextId: 'o3', nextSlot: 'A' },
  t6: { seedA: '1º Grupo C', seedB: '4º Grupo D', groupA: 'C', rankA: 0, groupB: 'D', rankB: 3, side: 'left', nextId: 'o3', nextSlot: 'B' },
  t7: { seedA: '2º Grupo E', seedB: '3º Grupo F', groupA: 'E', rankA: 1, groupB: 'F', rankB: 2, side: 'left', nextId: 'o4', nextSlot: 'A' },
  t8: { seedA: '1º Grupo G', seedB: '4º Grupo H', groupA: 'G', rankA: 0, groupB: 'H', rankB: 3, side: 'left', nextId: 'o4', nextSlot: 'B' },
  t9: { seedA: '1º Grupo B', seedB: '4º Grupo A', groupA: 'B', rankA: 0, groupB: 'A', rankB: 3, side: 'right', nextId: 'o5', nextSlot: 'A' },
  t10: { seedA: '2º Grupo D', seedB: '3º Grupo C', groupA: 'D', rankA: 1, groupB: 'C', rankB: 2, side: 'right', nextId: 'o5', nextSlot: 'B' },
  t11: { seedA: '1º Grupo F', seedB: '4º Grupo E', groupA: 'F', rankA: 0, groupB: 'E', rankB: 3, side: 'right', nextId: 'o6', nextSlot: 'A' },
  t12: { seedA: '2º Grupo H', seedB: '3º Grupo G', groupA: 'H', rankA: 1, groupB: 'G', rankB: 2, side: 'right', nextId: 'o6', nextSlot: 'B' },
  t13: { seedA: '2º Grupo B', seedB: '3º Grupo A', groupA: 'B', rankA: 1, groupB: 'A', rankB: 2, side: 'right', nextId: 'o7', nextSlot: 'A' },
  t14: { seedA: '1º Grupo D', seedB: '4º Grupo C', groupA: 'D', rankA: 0, groupB: 'C', rankB: 3, side: 'right', nextId: 'o7', nextSlot: 'B' },
  t15: { seedA: '2º Grupo F', seedB: '3º Grupo E', groupA: 'F', rankA: 1, groupB: 'E', rankB: 2, side: 'right', nextId: 'o8', nextSlot: 'A' },
  t16: { seedA: '1º Grupo H', seedB: '4º Grupo G', groupA: 'H', rankA: 0, groupB: 'G', rankB: 3, side: 'right', nextId: 'o8', nextSlot: 'B' },
};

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
  o1: { labelA: 'Venc. 16-avos 01', labelB: 'Venc. 16-avos 02' },
  o2: { labelA: 'Venc. 16-avos 03', labelB: 'Venc. 16-avos 04' },
  o3: { labelA: 'Venc. 16-avos 05', labelB: 'Venc. 16-avos 06' },
  o4: { labelA: 'Venc. 16-avos 07', labelB: 'Venc. 16-avos 08' },
  o5: { labelA: 'Venc. 16-avos 09', labelB: 'Venc. 16-avos 10' },
  o6: { labelA: 'Venc. 16-avos 11', labelB: 'Venc. 16-avos 12' },
  o7: { labelA: 'Venc. 16-avos 13', labelB: 'Venc. 16-avos 14' },
  o8: { labelA: 'Venc. 16-avos 15', labelB: 'Venc. 16-avos 16' },
  q1: { labelA: 'Venc. Oitavas 01', labelB: 'Venc. Oitavas 02' },
  q2: { labelA: 'Venc. Oitavas 03', labelB: 'Venc. Oitavas 04' },
  q3: { labelA: 'Venc. Oitavas 05', labelB: 'Venc. Oitavas 06' },
  q4: { labelA: 'Venc. Oitavas 07', labelB: 'Venc. Oitavas 08' },
  s1: { labelA: 'Venc. Quartas 01', labelB: 'Venc. Quartas 02' },
  s2: { labelA: 'Venc. Quartas 03', labelB: 'Venc. Quartas 04' },
  f1: { labelA: 'Venc. Semifinal 01', labelB: 'Venc. Semifinal 02' },
};

export function getKnockoutStagesForFormat(
  format?: ChampionshipConfig['tournamentFormat'],
  matchups?: ReadonlyArray<Pick<Matchup, 'stage'>>,
) {
  const hasRoundOf32 =
    format === '64_8x8' || Boolean(matchups?.some((m) => m.stage === 'round_of_32'));
  return hasRoundOf32 ? KNOCKOUT_STAGES_64 : KNOCKOUT_STAGES;
}

export function getMatchupSeedLabels(
  matchupId: string,
  hasRoundOf32 = false,
): { seedA: string; seedB: string } {
  if (matchupId in ROUND_OF_32_SEEDS) {
    const s = ROUND_OF_32_SEEDS[matchupId];
    return { seedA: s.seedA, seedB: s.seedB };
  }
  if (!hasRoundOf32 && matchupId in ROUND_OF_16_SEEDS) {
    const s = ROUND_OF_16_SEEDS[matchupId];
    return { seedA: s.seedA, seedB: s.seedB };
  }
  const lin = KNOCKOUT_LINEAGE[matchupId];
  return { seedA: lin?.labelA || 'Lado A', seedB: lin?.labelB || 'Lado B' };
}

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

export const DEFAULT_LIVE_STAGE_CUE: LiveStageCue = {
  id: 'cue_default',
  active: false,
  preset: 'oitavas_start',
  badge: 'MATA-MATA · OITAVAS DE FINAL',
  title: 'As Oitavas de Final Começaram!',
  subtitle:
    'Os melhores editores da fase de grupos agora duelam em confrontos diretos. Assista e vote em cada duelo.',
  theme: 'gold',
  ctaLabel: 'Ir para o Chaveamento',
  ctaRoute: '/chaveamento',
  durationSec: 12,
  pinned: false,
  triggeredAtMs: 0,
};

export const DEFAULT_NEW_YEAR_TEASER: NewYearTeaserConfig = {
  enabled: false,
  level: 'enigma',
  badge: 'TRANSMISSÃO CRIPTOGRAFADA · PRÓXIMA TEMPORADA',
  title: 'Temporada de Ano Novo em Preparação',
  message:
    'Novos arquivos, mais vagas que você imagina e um formato inédito estão sendo montados nos bastidores. Os dados oficiais serão revelados no momento certo.',
  targetDateIso: '',
  clueCode: 'NY-2026-SIGILO',
};

export const DEFAULT_STAGE_VIDEO_RULES: StageVideoRules = {
  allowStageVideoSwaps: true,
  requireNewEditInOitavas: false,
  requireNewEditInFinal: true,
  inheritPreviousStageEdit: true,
};

export const DEFAULT_SEASONAL_GREETINGS: SeasonalGreetingsConfig = {
  christmas: {
    enabled: false,
    startsAtIso: '',
    endsAtIso: '',
    badge: 'Boas Festas · Natal CAMP JP',
    title: 'Feliz Natal, editores e comunidade!',
    message:
      'Que a criatividade e o ritmo estejam presentes em cada corte neste Natal. Obrigado por fazerem parte do CAMP JP!',
    ctaLabel: 'Explorar o Camp',
    ctaRoute: '/grupos',
    dismissible: true,
    showSparkles: true,
  },
  newYear: {
    enabled: false,
    startsAtIso: '',
    endsAtIso: '',
    badge: 'Virada de Ano · CAMP JP',
    title: 'Feliz Ano Novo! Que venha a próxima temporada!',
    message:
      'Obrigado por cada voto, edição e torcida neste ano. Estamos preparando novidades e mais vagas para a nova temporada!',
    ctaLabel: 'Ver Pré-Lista',
    ctaRoute: '/inscricao?anonovo=1',
    dismissible: true,
    showSparkles: true,
  },
  autoCelebrateFireworks: true,
};

export const STAGE_CUE_PRESETS: Array<{
  preset: StageCuePreset;
  shortLabel: string;
  badge: string;
  title: string;
  subtitle: string;
  theme: StageCueTheme;
  ctaLabel: string;
  ctaRoute: string;
  durationSec: number;
}> = [
  {
    preset: 'oitavas_start',
    shortLabel: 'Início das Oitavas',
    badge: 'MATA-MATA · OITAVAS DE FINAL',
    title: 'As Oitavas de Final Começaram!',
    subtitle:
      'Os classificados da fase de grupos agora se enfrentam em duelos eliminatórios. Assista às edições e vote.',
    theme: 'gold',
    ctaLabel: 'Ir para as Oitavas',
    ctaRoute: '/chaveamento',
    durationSec: 12,
  },
  {
    preset: 'oitavas_end',
    shortLabel: 'Fim das Oitavas',
    badge: 'ENCERRAMENTO · OITAVAS DE FINAL',
    title: 'Oitavas de Final Encerradas!',
    subtitle:
      'Votações encerradas! Confira no chaveamento quem avançou para as Quartas de Final do CAMP JP.',
    theme: 'cinema',
    ctaLabel: 'Ver Classificados',
    ctaRoute: '/chaveamento',
    durationSec: 12,
  },
  {
    preset: 'voting_open',
    shortLabel: 'Votação Aberta',
    badge: 'CABINE LIBERADA · AO VIVO',
    title: 'Votação Oficial Aberta Agora!',
    subtitle:
      'Os confrontos e grupos abertos estão recebendo votos agora. Avalie com calma e registre seu voto.',
    theme: 'emerald',
    ctaLabel: 'Votar Agora',
    ctaRoute: '/grupos',
    durationSec: 10,
  },
  {
    preset: 'quartas_start',
    shortLabel: 'Início das Quartas',
    badge: 'MATA-MATA · QUARTAS DE FINAL',
    title: 'Quartas de Final no Ar!',
    subtitle:
      'Os 8 sobreviventes disputam vaga nas Semifinais. Cada detalhe de edição pesa na decisão.',
    theme: 'gold',
    ctaLabel: 'Abrir Chaveamento',
    ctaRoute: '/chaveamento',
    durationSec: 12,
  },
  {
    preset: 'semis_start',
    shortLabel: 'Início das Semis',
    badge: 'RETA DECISIVA · SEMIFINAIS',
    title: 'Semifinais do CAMP JP!',
    subtitle:
      'Quatro editores, duas vagas para a Grande Final. Assista aos duelos e decida os finalistas.',
    theme: 'crimson',
    ctaLabel: 'Ver Semifinais',
    ctaRoute: '/chaveamento',
    durationSec: 12,
  },
  {
    preset: 'final_start',
    shortLabel: 'Grande Final',
    badge: 'DECISÃO HISTÓRICA · GRANDE FINAL',
    title: 'A Grande Final Começou!',
    subtitle:
      'Os dois finalistas estão frente a frente pelo troféu oficial. Vote e faça história no CAMP JP!',
    theme: 'gold',
    ctaLabel: 'Votar na Final',
    ctaRoute: '/chaveamento',
    durationSec: 14,
  },
  {
    preset: 'ny_teaser',
    shortLabel: 'Spoiler Ano Novo',
    badge: 'TRANSMISSÃO CRIPTOGRAFADA · @JPEdits00',
    title: 'Algo Grande Vem Aí no Ano Novo...',
    subtitle:
      'Os bastidores da próxima temporada já estão em movimento. Prepare suas melhores transições — detalhes secretos em breve.',
    theme: 'newyear',
    ctaLabel: 'Ver Pré-Lista',
    ctaRoute: '/inscricao',
    durationSec: 12,
  },
  {
    preset: 'custom',
    shortLabel: 'Personalizado',
    badge: 'COMUNICADO AO VIVO · CAMP JP',
    title: 'Momento Especial no Estúdio',
    subtitle: 'Acompanhe as novidades oficiais agora no painel do campeonato.',
    theme: 'gold',
    ctaLabel: 'Explorar Site',
    ctaRoute: '/',
    durationSec: 10,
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
  votingFocusScope: 'groups',
  votingFocusGroupId: 'a',
  votingFocusAutoRotate: false,
  votingFocusAutoPaused: false,
  votingFocusIntervalMinutes: 10,
  votingFocusNextSwitchAt: '',
  votingFocusNextSwitchAtMs: 0,
  votingFocusRemainingMs: 0,
  votingFocusLastSwitchedAtMs: 0,
  tournamentFormat: '32_8x4',
  slotsPerGroup: 4,
  qualifiedPerGroup: 2,
  prep64Staged: false,
  secretNewYearRegEnabled: false,
  secretNewYearRegToken: '',
  secretNewYearRegLimit: 64,
  secretNewYearRegCount: 0,
  secretNewYearRegTitle: 'Inscrição Geral · Edição de Ano Novo (64 Vagas)',
  secretNewYearRegDescription:
    'Inscrição exclusiva por convite oficial para a edição especial de 64 vagas: 8 grupos com 8 competidores em cada, classificando 4 por grupo para os 16-avos de Final.',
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
  seasonalGreetings: DEFAULT_SEASONAL_GREETINGS,
  liveStageCue: DEFAULT_LIVE_STAGE_CUE,
  scheduledStageCues: [] as ScheduledStageCue[],
  newYearTeaser: DEFAULT_NEW_YEAR_TEASER,
  hideHomeVideosShowcase: true,
  shuffleHomeVideosShowcase: true,
  stageVideoRules: DEFAULT_STAGE_VIDEO_RULES,
  participantStageVideos: {},
  partnerYoutubers: [],
  showPartnersCorner: true,
  liveChatEnabled: true,
  liveChatOpen: true,
  liveChatLocked: false,
  liveChatSlowModeSeconds: 10,
  heroBadgeLabel: '',
  heroTagline: '',
  customFooterNote: '',
  publicVoteBannerText: '',
  maintenanceMode: false,
  maintenanceMessage: '',
  autoSortOpenGroupsFirst: false,
  minWatchSecondsBeforeVote: 15,
};

export function buildInitialGroups(qualifiedCount = 2): Group[] {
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
    qualifiedCount,
  }));
}

export function buildInitialGroups64(): Group[] {
  return buildInitialGroups(4);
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

export function buildInitialMatchups64(): Matchup[] {
  const list: Matchup[] = [];
  for (let i = 1; i <= 16; i++) {
    list.push({
      id: `t${i}`,
      stage: 'round_of_32',
      matchOrder: i,
      label: `16-avos · Confronto ${String(i).padStart(2, '0')}`,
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
  for (let i = 1; i <= 8; i++) {
    list.push({
      id: `o${i}`,
      stage: 'round_of_16',
      matchOrder: 16 + i,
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
      matchOrder: 24 + i,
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
      matchOrder: 28 + i,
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
    matchOrder: 31,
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

export function buildDemoParticipants(slotsPerGroup = 4): Participant[] {
  const list: Participant[] = [];
  const countPerGroup = Math.max(1, Math.min(16, Math.round(slotsPerGroup)));
  GROUP_LETTERS.forEach((letter) => {
    const groupId = letter.toLowerCase();
    for (let slot = 1; slot <= countPerGroup; slot++) {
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

const KNOCKOUT_STAGE_SEQUENCE: ReadonlyArray<KnockoutStage> = [
  'round_of_32',
  'round_of_16',
  'quarterfinals',
  'semifinals',
  'final',
];

export interface ResolvedStageVideo {
  youtubeUrl: string;
  editTitle: string;
  thumbnailUrl: string;
  activeStage: 'groups' | KnockoutStage;
  isStageSwap: boolean;
  isInherited: boolean;
  decision: 'swap' | 'keep' | 'unset';
}

export function resolveParticipantVideoForStage(
  participant: Pick<Participant, 'id' | 'youtubeUrl' | 'editTitle' | 'thumbnailUrl'>,
  stage: 'groups' | KnockoutStage,
  config?: Pick<ChampionshipConfig, 'participantStageVideos' | 'stageVideoRules'>,
): ResolvedStageVideo {
  const baseYoutube = (participant.youtubeUrl || '').trim();
  const baseTitle = (participant.editTitle || '').trim();
  const baseThumb = (participant.thumbnailUrl || '').trim();

  const rules = config?.stageVideoRules || DEFAULT_STAGE_VIDEO_RULES;
  const overrides = config?.participantStageVideos?.[participant.id];

  if (stage === 'groups' || !rules.allowStageVideoSwaps || !overrides) {
    return {
      youtubeUrl: baseYoutube,
      editTitle: baseTitle,
      thumbnailUrl: baseThumb,
      activeStage: 'groups',
      isStageSwap: false,
      isInherited: false,
      decision: 'unset',
    };
  }

  const exact = overrides[stage];
  if (exact && exact.mode === 'keep') {
    if (rules.inheritPreviousStageEdit !== false) {
      const idx = KNOCKOUT_STAGE_SEQUENCE.indexOf(stage);
      for (let i = idx - 1; i >= 0; i--) {
        const prevStage = KNOCKOUT_STAGE_SEQUENCE[i];
        const prev = overrides[prevStage];
        if (prev && prev.mode !== 'keep' && prev.youtubeUrl?.trim()) {
          const nextUrl = prev.youtubeUrl.trim();
          const nextTitle = prev.editTitle?.trim() || baseTitle;
          const nextThumb =
            prev.thumbnailUrl?.trim() ||
            getYouTubeThumbnailUrl(nextUrl) ||
            baseThumb;
          return {
            youtubeUrl: nextUrl,
            editTitle: nextTitle,
            thumbnailUrl: nextThumb,
            activeStage: prevStage,
            isStageSwap: true,
            isInherited: true,
            decision: 'keep',
          };
        }
      }
    }
    return {
      youtubeUrl: baseYoutube,
      editTitle: baseTitle,
      thumbnailUrl: baseThumb,
      activeStage: 'groups',
      isStageSwap: false,
      isInherited: false,
      decision: 'keep',
    };
  }

  if (exact && exact.youtubeUrl?.trim()) {
    const nextUrl = exact.youtubeUrl.trim();
    const nextTitle = exact.editTitle?.trim() || baseTitle;
    const nextThumb =
      exact.thumbnailUrl?.trim() ||
      getYouTubeThumbnailUrl(nextUrl) ||
      baseThumb;
    return {
      youtubeUrl: nextUrl,
      editTitle: nextTitle,
      thumbnailUrl: nextThumb,
      activeStage: stage,
      isStageSwap: true,
      isInherited: false,
      decision: 'swap',
    };
  }

  if (rules.inheritPreviousStageEdit !== false) {
    const idx = KNOCKOUT_STAGE_SEQUENCE.indexOf(stage);
    for (let i = idx - 1; i >= 0; i--) {
      const prevStage = KNOCKOUT_STAGE_SEQUENCE[i];
      const prev = overrides[prevStage];
      if (prev && prev.mode !== 'keep' && prev.youtubeUrl?.trim()) {
        const nextUrl = prev.youtubeUrl.trim();
        const nextTitle = prev.editTitle?.trim() || baseTitle;
        const nextThumb =
          prev.thumbnailUrl?.trim() ||
          getYouTubeThumbnailUrl(nextUrl) ||
          baseThumb;
        return {
          youtubeUrl: nextUrl,
          editTitle: nextTitle,
          thumbnailUrl: nextThumb,
          activeStage: prevStage,
          isStageSwap: true,
          isInherited: true,
          decision: 'unset',
        };
      }
    }
  }

  return {
    youtubeUrl: baseYoutube,
    editTitle: baseTitle,
    thumbnailUrl: baseThumb,
    activeStage: 'groups',
    isStageSwap: false,
    isInherited: false,
    decision: 'unset',
  };
}

export function applyParticipantStageVideo<T extends Participant>(
  participant: T,
  stage: 'groups' | KnockoutStage,
  config?: Pick<ChampionshipConfig, 'participantStageVideos' | 'stageVideoRules'>,
): T {
  const resolved = resolveParticipantVideoForStage(participant, stage, config);
  if (!resolved.isStageSwap) return participant;
  return {
    ...participant,
    youtubeUrl: resolved.youtubeUrl,
    editTitle: resolved.editTitle || participant.editTitle,
    thumbnailUrl: resolved.thumbnailUrl || participant.thumbnailUrl,
  };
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
