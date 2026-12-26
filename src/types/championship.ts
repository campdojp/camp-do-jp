export type ChampionshipStatus = 'draft' | 'open' | 'evaluating' | 'finished';
export type VotingStatus = 'scheduled' | 'open' | 'closed';
export type KnockoutStage =
  | 'round_of_32'
  | 'round_of_16'
  | 'quarterfinals'
  | 'semifinals'
  | 'final'
  | 'tiebreaker';
export type TournamentFormat = '32_8x4' | '64_8x8';
export type VotingFocusScope =
  | 'groups'
  | 'round_of_32'
  | 'round_of_16'
  | 'quarterfinals'
  | 'semifinals'
  | 'final'
  | 'knockout';
export type RegistrationStatus = 'pending' | 'approved' | 'rejected';
export type RegistrationMode = 'open' | 'paused' | 'finished';
export type PreRegistrationStatus =
  | 'waiting'
  | 'prioritized'
  | 'confirmed'
  | 'invited'
  | 'archived';

export interface RegistrationRecord {
  id: string;
  name: string;
  channelUrl: string;
  channelHandle: string;
  avatarUrl?: string;
  contactInfo: string;
  notes: string;
  status: RegistrationStatus;
  assignedGroupId: string;
  assignedParticipantId: string;
  reviewedBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PreRegistrationRecord {
  id: string;
  name: string;
  channelUrl: string;
  channelHandle: string;
  avatarUrl: string;
  notes: string;
  firstTimePriority: boolean;
  editionTag: string;
  status: PreRegistrationStatus;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ContestTarget {
  id: string;
  name: string;
  votingStatus: VotingStatus;
  votingOpensAt: string;
  votingClosesAt: string;
  votingOpensAtMs?: number;
  votingClosesAtMs?: number;
  allowVoteChange: boolean;
}

export interface RegulationSections {
  generalRules: string;
  participationRules: string;
  evaluationCriteria: string;
  groupFormat: string;
  votingFormat: string;
  tiebreakers: string;
  schedule: string;
  disqualificationRules: string;
}

export interface StageRecord {
  id: string;
  name: string;
  dateLabel: string;
  status: 'completed' | 'active' | 'upcoming';
  summary: string;
}

export interface ChampionshipAnnouncement {
  enabled: boolean;
  badge: string;
  title: string;
  message: string;
  ctaLabel: string;
  ctaRoute: string;
  updatedAtIso?: string;
}

export interface PartnerYouTuber {
  id: string;
  name: string;
  channelUrl: string;
  avatarUrl: string;
  role: string;
  isOrganizer?: boolean;
  highlightNote?: string;
}

export interface ChannelRegistryRecord {
  id: string;
  channelKey: string;
  channelUrl: string;
  channelHandle: string;
  editorName: string;
  avatarUrl: string;
  editions: string[];
  hasCompeted: boolean;
  registeredCount: number;
  firstRegisteredAt?: unknown;
  updatedAt?: unknown;
}

export type StageCuePreset =
  | 'oitavas_start'
  | 'oitavas_end'
  | 'voting_open'
  | 'quartas_start'
  | 'semis_start'
  | 'final_start'
  | 'ny_teaser'
  | 'custom';

export type StageCueTheme = 'gold' | 'crimson' | 'emerald' | 'cinema' | 'newyear';

export interface LiveStageCue {
  id: string;
  active: boolean;
  preset: StageCuePreset;
  badge: string;
  title: string;
  subtitle: string;
  theme: StageCueTheme;
  ctaLabel?: string;
  ctaRoute?: string;
  durationSec: number;
  pinned?: boolean;
  triggeredAtMs: number;
}

export interface NewYearTeaserConfig {
  enabled: boolean;
  level: 'off' | 'subtle' | 'enigma';
  badge: string;
  title: string;
  message: string;
  targetDateIso?: string;
  clueCode?: string;
}

export interface ScheduledStageCue {
  id: string;
  enabled: boolean;
  preset: StageCuePreset;
  label: string;
  badge: string;
  title: string;
  subtitle: string;
  theme: StageCueTheme;
  ctaLabel?: string;
  ctaRoute?: string;
  scheduledAtIso: string;
  scheduledAtMs: number;
  durationSec: number;
  pinned?: boolean;
  showCountdownBanner: boolean;
  autoLaunchAtTime: boolean;
  showPreAlertMinutes?: number;
}

export interface StageVideoOverride {
  mode?: 'swap' | 'keep';
  youtubeUrl: string;
  editTitle?: string;
  thumbnailUrl?: string;
  updatedAtIso?: string;
}

export interface StageVideoRules {
  allowStageVideoSwaps: boolean;
  requireNewEditInOitavas: boolean;
  requireNewEditInFinal: boolean;
  inheritPreviousStageEdit: boolean;
}

export interface SeasonalGreetingSlot {
  enabled: boolean;
  startsAtIso: string;
  endsAtIso: string;
  badge: string;
  title: string;
  message: string;
  ctaLabel?: string;
  ctaRoute?: string;
  dismissible: boolean;
  showSparkles: boolean;
}

export interface SeasonalGreetingsConfig {
  christmas: SeasonalGreetingSlot;
  newYear: SeasonalGreetingSlot;
  autoCelebrateFireworks: boolean;
}

export interface ChampionshipConfig {
  id?: string;
  version?: number;
  title: string;
  organizer: string;
  edition: string;
  description: string;
  status: ChampionshipStatus;
  totalGroups: number;
  totalParticipants: number;
  regulation: RegulationSections;
  stageHistory: StageRecord[];
  countdownEndsAt?: string;
  countdownLabel?: string;
  registrationOpen?: boolean;
  registrationStatus?: RegistrationMode;
  registrationOpensAt?: string;
  registrationOpensAtMs?: number;
  preRegistrationOpen?: boolean;
  preRegistrationLimit?: number;
  preRegistrationCount?: number;
  preRegistrationOpensAt?: string;
  preRegistrationOpensAtMs?: number;
  preRegistrationHidden?: boolean;
  votingFocusMode?: boolean;
  votingFocusEnabled?: boolean;
  votingFocusScope?: VotingFocusScope;
  votingFocusGroupId?: string;
  votingFocusAutoRotate?: boolean;
  votingFocusAutoPaused?: boolean;
  votingFocusIntervalMinutes?: number;
  votingFocusNextSwitchAt?: string;
  votingFocusNextSwitchAtMs?: number;
  votingFocusRemainingMs?: number;
  votingFocusLastSwitchedAtMs?: number;
  preRegistrationTitle?: string;
  preRegistrationDescription?: string;
  tournamentFormat?: TournamentFormat;
  slotsPerGroup?: number;
  qualifiedPerGroup?: number;
  prep64Staged?: boolean;
  secretNewYearRegEnabled?: boolean;
  secretNewYearRegToken?: string;
  secretNewYearRegLimit?: number;
  secretNewYearRegCount?: number;
  secretNewYearRegTitle?: string;
  secretNewYearRegDescription?: string;
  knockoutUnlocked?: boolean;
  announcement?: ChampionshipAnnouncement;
  seasonalGreetings?: SeasonalGreetingsConfig;
  liveStageCue?: LiveStageCue;
  scheduledStageCues?: ScheduledStageCue[];
  newYearTeaser?: NewYearTeaserConfig;
  hideHomeVideosShowcase?: boolean;
  shuffleHomeVideosShowcase?: boolean;
  stageVideoRules?: StageVideoRules;
  participantStageVideos?: Record<string, Partial<Record<KnockoutStage, StageVideoOverride>>>;
  partnerYoutubers?: PartnerYouTuber[];
  showPartnersCorner?: boolean;
  liveChatEnabled?: boolean;
  liveChatOpen?: boolean;
  liveChatLocked?: boolean;
  liveChatSlowModeSeconds?: number;
  heroBadgeLabel?: string;
  heroTagline?: string;
  customFooterNote?: string;
  publicVoteBannerText?: string;
  maintenanceMode?: boolean;
  maintenanceMessage?: string;
  autoSortOpenGroupsFirst?: boolean;
  minWatchSecondsBeforeVote?: number;
  customThemes?: CustomSiteTheme[];
  disabledThemeIds?: string[];
  chatAutoAvatarByHandle?: boolean;
  kromaMemories?: KromaMemoryItem[];
  kromaPermissions?: KromaPermissions;
  updatedAt?: unknown;
}

export type AtmosphereMotion =
  | 'fall'
  | 'rise'
  | 'drift'
  | 'diagonal'
  | 'orbit'
  | 'pulse';

export type AtmosphereShape =
  | 'orb'
  | 'petal'
  | 'spark'
  | 'diamond'
  | 'ring'
  | 'heart'
  | 'glyph';

export interface CustomThemeAtmosphere {
  enabled: boolean;
  label: string;
  shape: AtmosphereShape;
  glyphs?: string[];
  colors: string[];
  motion: AtmosphereMotion;
  density: 'subtle' | 'balanced' | 'rich';
  speed: number;
  size: number;
  sway: number;
  glow: boolean;
  twinkle: boolean;
  spin: boolean;
  opacity: number;
  wind: number;
  topBarColors?: string[];
  interactiveBurst?: boolean;
  burstLabel?: string;
}

export interface CustomSiteTheme {
  id: string;
  name: string;
  subtitle: string;
  badge: string;
  mode: 'dark' | 'light';
  swatches: [string, string, string];
  bg: string;
  surface: string;
  surfaceAlt: string;
  text: string;
  textMuted: string;
  accent: string;
  accentHover: string;
  accentContrast: string;
  border: string;
  borderStrong: string;
  atmosphere?: CustomThemeAtmosphere;
  featureTitle?: string;
  featureDescription?: string;
  createdAtIso?: string;
  createdByAi?: boolean;
}

export interface KromaPermissions {
  readLiveVotes: boolean;
  suggestConfigPatches: boolean;
  draftAnnouncements: boolean;
  createThemes: boolean;
  autoModerateChat: boolean;
  editRegulations: boolean;
}

export interface KromaMemoryItem {
  id: string;
  text: string;
  category: 'preferencia' | 'regra' | 'live' | 'estilo' | 'geral';
  createdAt: string;
}

export type KromaOperatorTone = 'direta' | 'estrategica' | 'live';
export type KromaOperatorVerbosity = 'concisa' | 'equilibrada' | 'profunda';

export interface KromaOperatorProfile {
  operatorName: string;
  tone: KromaOperatorTone;
  verbosity: KromaOperatorVerbosity;
  signatureRules: string;
}

export interface KromaActionLogItem {
  id: string;
  kind: 'pergunta' | 'tema' | 'config' | 'anuncio' | 'moderacao' | 'memoria' | 'ping';
  summary: string;
  detail?: string;
  model?: string;
  elapsedMs?: number;
  createdAt: string;
}

export interface KromaErrorLogItem {
  id: string;
  model: string;
  statusCode?: number;
  code?: string;
  message: string;
  isQuotaError?: boolean;
  createdAt: string;
}

export interface KromaHqSnapshot {
  status: 'online' | 'degraded' | 'quota_limited' | 'unconfigured';
  configured: boolean;
  localFilterActive: boolean;
  primaryModel: string;
  fallbackModel: string;
  lastModelUsed: string;
  usage: {
    dayKey: string;
    callsToday: number;
    callsLastMinute: number;
    softDailyLimit: number;
    softMinuteLimit: number;
    succeededCount: number;
    failedCount: number;
    rateLimitedCount: number;
    fallbackCount: number;
    avgLatencyMs: number;
    lastLatencyMs: number;
    quotaPctDay: number;
    quotaExhausted: boolean;
    quotaWarning: boolean;
    lastQuotaErrorAt: string | null;
  };
  pendingModerationCount: number;
  recentModeration: ChatModerationQueueItem[];
  recentActions: KromaActionLogItem[];
  recentErrors: KromaErrorLogItem[];
  memories: KromaMemoryItem[];
  permissions: KromaPermissions;
}

export interface Group {
  id: string;
  letter: string;
  name: string;
  order: number;
  votingStatus: VotingStatus;
  votingOpensAt: string;
  votingClosesAt: string;
  votingOpensAtMs?: number;
  votingClosesAtMs?: number;
  allowVoteChange: boolean;
  resultsPublished: boolean;
  qualifiedCount: number;
  updatedAt?: unknown;
}

export interface Matchup {
  id: string;
  stage: KnockoutStage;
  matchOrder: number;
  label: string;
  participantAId: string;
  participantBId: string;
  votingStatus: VotingStatus;
  votingOpensAt: string;
  votingClosesAt: string;
  votingOpensAtMs?: number;
  votingClosesAtMs?: number;
  allowVoteChange: boolean;
  resultsPublished: boolean;
  winnerId: string;
  updatedAt?: unknown;
}

export interface Participant {
  id: string;
  name: string;
  channelName?: string;
  channelUrl?: string;
  groupId: string;
  slotOrder: number;
  avatarUrl: string;
  bannerUrl?: string;
  youtubeUrl: string;
  thumbnailUrl?: string;
  editTitle: string;
  description: string;
  isDemo: boolean;
  qualified: boolean;
  updatedAt?: unknown;
}

export interface YouTubeLookupResult {
  source: 'youtube_api' | 'oembed_metadata';
  channelName: string | null;
  channelUrl: string | null;
  avatarUrl: string | null;
  bannerUrl: string | null;
  videoTitle: string | null;
  thumbnailUrl: string | null;
  warnings: string[];
}

export interface VoteRecord {
  id: string;
  groupId: string;
  participantId: string;
  voterId: string;
  voterIp?: string;
  voterIpPrefix?: string;
  voterUserAgent?: string;
  userUuid?: string;
  challengeProof?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface VoterReceipt {
  id: string;
  groupId: string;
  participantId: string;
  voterId: string;
  votedAt?: unknown;
}

export interface StandingEntry {
  participantId: string;
  participantName: string;
  editTitle: string;
  votes: number;
  percentage: number;
  qualified: boolean;
  rank: number;
}

export interface PublishedResult {
  id: string;
  groupId: string;
  published: boolean;
  totalVotes: number;
  standings: StandingEntry[];
  publishedAt?: unknown;
}

export interface AdminUser {
  uid: string;
  email: string;
  role: 'super_admin' | 'admin';
  createdAt?: unknown;
}

export interface AuthSessionState {
  ready: boolean;
  user: {
    uid: string;
    email: string;
    displayName: string | null;
    emailVerified: boolean;
  } | null;
  isAdmin: boolean;
  isBootstrappedAdmin: boolean;
  actorRole?: 'super_admin' | 'admin' | null;
  serverVerifyError?: string | null;
  authError?: string | null;
}

export interface LiveAnnouncement {
  id: string;
  badge: string;
  title: string;
  message: string;
  ctaLabel: string;
  ctaRoute: string;
  pinned: boolean;
  status?: 'active' | 'closed';
  expiresAt?: string | null;
  closedAt?: string | null;
  likesCount: number;
  lastLikerId?: string;
  authorName: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ChatRolePermissions {
  canSendWhenLocked?: boolean;
  canBypassSlowMode?: boolean;
  canDeleteMessages?: boolean;
  canMuteUsers?: boolean;
  highlightMessages?: boolean;
}

export interface ChatRole {
  id: string;
  name: string;
  color: string;
  displayTag: string;
  priority: number;
  permissions: ChatRolePermissions;
  createdAt?: string;
  updatedAt?: string;
}

export interface ChatRoleBadge {
  id: string;
  name: string;
  color: string;
  displayTag: string;
  priority: number;
}

export interface LiveChatMessage {
  id: string;
  userUuid?: string;
  channelName: string;
  channelUrl?: string;
  avatarUrl?: string;
  message: string;
  senderDeviceId: string;
  isAdminBadge: boolean;
  roles?: ChatRoleBadge[];
  deletedAt?: string | null;
  deletedBy?: string;
  createdAt?: unknown;
}

export interface ChatNameHistoryEntry {
  id: number;
  userUuid: string;
  previousName: string;
  newName: string;
  changedAt: string;
}

export interface ChatPunishment {
  id: string;
  userUuid: string;
  type: 'mute' | 'ban';
  reason: string;
  expiresAt: string | null;
  active: boolean;
  issuedBy: string;
  createdAt: string;
  revokedAt?: string | null;
  revokedBy?: string;
}

export interface ChatUserRecord {
  userUuid: string;
  currentName: string;
  channelUrl: string;
  avatarUrl: string;
  firstSeenAt: string;
  lastSeenAt: string;
  roles: ChatRoleBadge[];
  activeMute: ChatPunishment | null;
  activeBan: ChatPunishment | null;
  messageCount?: number;
}

export interface AdminAuditLog {
  id: number;
  actorEmail: string;
  action: string;
  entityType: string;
  entityId: string;
  summary: string;
  metadata?: Record<string, unknown>;
  createdAt: string;
}

export type AiModerationStatus = 'pending' | 'approved' | 'rejected' | 'muted';

export interface AiModerationVerdict {
  action: 'allow' | 'hold';
  risk: 'low' | 'medium' | 'high';
  category: string;
  reason: string;
}

export interface ChatModerationQueueItem {
  id: string;
  userUuid: string;
  channelName: string;
  channelUrl: string;
  avatarUrl: string;
  message: string;
  aiRisk: 'low' | 'medium' | 'high';
  aiCategory: string;
  aiReason: string;
  status: AiModerationStatus;
  reviewedBy: string;
  reviewedAt: string | null;
  createdAt: string;
}

export interface AiSystemStatus {
  configured: boolean;
  localFilterActive?: boolean;
  model: string;
  pendingCount: number;
  quotaPctDay?: number;
  quotaExhausted?: boolean;
  quotaWarning?: boolean;
  status?: 'online' | 'degraded' | 'quota_limited' | 'unconfigured';
}

export interface AiConfigPatch {
  title?: string;
  championshipName?: string;
  edition?: string;
  description?: string;
  heroBadgeLabel?: string;
  heroTagline?: string;
  publicVoteBannerText?: string;
  minWatchSecondsBeforeVote?: number;
  liveChatEnabled?: boolean;
  liveChatOpen?: boolean;
  liveChatLocked?: boolean;
  liveChatSlowModeSeconds?: number;
  chatAutoAvatarByHandle?: boolean;
  maintenanceMode?: boolean;
  maintenanceMessage?: string;
  countdownLabel?: string;
  countdownEndsAt?: string;
  registrationOpen?: boolean;
  registrationStatus?: RegistrationMode;
  preRegistrationOpen?: boolean;
  preRegistrationHidden?: boolean;
  preRegistrationLimit?: number;
  preRegistrationTitle?: string;
  preRegistrationDescription?: string;
  votingFocusMode?: boolean;
  votingFocusEnabled?: boolean;
  votingFocusScope?: VotingFocusScope;
  knockoutUnlocked?: boolean;
  autoSortOpenGroupsFirst?: boolean;
  hideHomeVideosShowcase?: boolean;
  shuffleHomeVideosShowcase?: boolean;
  showPartnersCorner?: boolean;
  customFooterNote?: string;
  regulation?: Partial<RegulationSections>;
}

export interface AiSuggestedAnnouncement {
  badge: string;
  title: string;
  message: string;
  ctaLabel: string;
  ctaRoute: string;
  pinned?: boolean;
}

export interface AiSuggestedStageCue {
  preset: StageCuePreset;
  badge: string;
  title: string;
  subtitle: string;
  theme: StageCueTheme;
  durationSec?: number;
  ctaLabel?: string;
  ctaRoute?: string;
  pinned?: boolean;
}

export interface AiSuggestedChatAction {
  action: 'close' | 'open' | 'lock' | 'unlock' | 'clear';
  reason?: string;
}

export interface AiSuggestedRole {
  name: string;
  displayTag: string;
  color: string;
  priority?: number;
  permissions?: {
    canSendWhenLocked?: boolean;
    canBypassSlowMode?: boolean;
    canDeleteMessages?: boolean;
    canMuteUsers?: boolean;
    highlightMessages?: boolean;
  };
}

export interface AiConversationTurn {
  role: 'user' | 'assistant';
  text: string;
}

export interface AiSuggestedTournamentAction {
  action: 'auto_advance' | 'publish_knockout' | 'sync_focus';
  stage?: KnockoutStage | 'all';
  reason?: string;
}

export interface AiAssistResponse {
  reply: string;
  suggestedTitle?: string;
  recommendedTab?: string;
  recommendedSub?: string;
  suggestedConfigPatch?: AiConfigPatch;
  suggestedAnnouncement?: AiSuggestedAnnouncement;
  suggestedStageCue?: AiSuggestedStageCue;
  suggestedTheme?: CustomSiteTheme;
  suggestedChatAction?: AiSuggestedChatAction;
  suggestedRole?: AiSuggestedRole;
  suggestedTournamentAction?: AiSuggestedTournamentAction;
  newMemory?: string;
  followUps?: string[];
  elapsedMs?: number;
  mode?: 'fast' | 'deep';
  modelUsed?: string;
  fallbackUsed?: boolean;
  quotaPctDay?: number;
  quotaWarning?: boolean;
  quotaExhausted?: boolean;
  timings?: {
    authMs?: number;
    contextMs?: number;
    aiMs?: number;
    totalMs?: number;
    ttftMs?: number;
    cacheHit?: boolean;
    intent?: string;
  };
}

export interface MigrationReport {
  ok: boolean;
  counts: {
    configMigrated: boolean;
    groups: number;
    matchups: number;
    participants: number;
    votesInserted: number;
    votesExistingSkipped: number;
    receiptsInserted: number;
    publishedResults: number;
    registrations: number;
    preRegistrations: number;
    channelRegistry: number;
    announcements: number;
    announcementLikes: number;
    chatMessages: number;
    chatRoles?: number;
    chatUserRoles?: number;
    chatPunishments?: number;
    chatUsers?: number;
    chatNameHistory?: number;
    admins: number;
  };
  groupVoteTotals: Array<{ groupId: string; votes: number }>;
  warnings: string[];
}

export interface BeatSyncLeaderboardEntry {
  id: string;
  playerName: string;
  score: number;
  maxCombo: number;
  accuracyPct: number;
  difficulty: 'normal' | 'pro' | 'insane';
  createdAt: string;
}

export interface SandboxTestVote {
  id: string;
  contestId: string;
  participantId: string;
  voterLabel: string;
  createdAt: string;
  expiresAt: string;
  remainingMs: number;
}

export interface SystemSelfTestItem {
  id: string;
  category: 'banco' | 'seguranca' | 'votacao' | 'torneio' | 'e2e';
  name: string;
  status: 'pass' | 'fail' | 'warn';
  durationMs: number;
  detail: string;
}

export interface SystemSelfTestReport {
  ok: boolean;
  ranAt: string;
  totalDurationMs: number;
  passed: number;
  failed: number;
  warned: number;
  results: SystemSelfTestItem[];
}

export type FeedbackCategory = 'ideia' | 'bug' | 'elogio' | 'outro';

export interface SiteFeedbackItem {
  id: string;
  authorName: string;
  category: FeedbackCategory;
  message: string;
  userUuid: string;
  pagePath: string;
  isRead: boolean;
  createdAt: string;
}

export interface VoteForensicsContestOption {
  id: string;
  label: string;
  stage: string;
  stageCategory: 'groups' | KnockoutStage;
  totalVotes: number;
  votesWithIp: number;
  matchOrder: number;
}

export interface VoteForensicsCandidateSummary {
  contestId: string;
  contestLabel: string;
  stageLabel: string;
  participantId: string;
  participantName: string;
  totalVotes: number;
  sharePct: number;
  votesWithIp: number;
  uniqueIps: number;
  sharedIpVotes: number;
  isolatedSingleContestVotes: number;
  isolatedRatePct: number;
  multiContestVotes: number;
  peak60sVotes: number;
  peak5mVotes: number;
  burstClusterCount: number;
  minGapSeconds: number | null;
  anomalyScore: number;
  anomalyReasons: string[];
}

export interface VoteForensicsIpCluster {
  ip: string;
  ipPrefix: string;
  totalVotes: number;
  distinctVoterIds: number;
  distinctDevices: number;
  sameContestMaxVotes: number;
  sameContestDuplicates: number;
  contestsCount: number;
  candidatesBreakdown: Array<{
    contestId: string;
    contestLabel: string;
    participantId: string;
    participantName: string;
    votes: number;
    distinctVoters: number;
  }>;
  deviceLabels: string[];
  firstSeenAt: string;
  lastSeenAt: string;
  riskLevel: 'high' | 'medium' | 'low';
}

export interface VoteForensicsSubnetCluster {
  ipPrefix: string;
  totalVotes: number;
  uniqueIps: number;
  distinctVoterIds: number;
  sameContestDuplicates: number;
  contestsCount: number;
  topCandidates: Array<{
    contestLabel: string;
    participantName: string;
    votes: number;
  }>;
  firstSeenAt: string;
  lastSeenAt: string;
}

export interface VoteForensicsBurstEvent {
  id: string;
  contestId: string;
  contestLabel: string;
  participantId: string;
  participantName: string;
  voteCount: number;
  durationSeconds: number;
  avgGapSeconds: number;
  isolatedVotersInBurst: number;
  uniqueIpsInBurst: number;
  votesWithIpInBurst: number;
  startedAt: string;
  endedAt: string;
}

export interface VoteForensicsCrossMatchupLink {
  sourceContestId: string;
  sourceContestLabel: string;
  sourceParticipantId: string;
  sourceParticipantName: string;
  sourceVotes: number;
  targetContestId: string;
  targetContestLabel: string;
  targetParticipantId: string;
  targetParticipantName: string;
  sharedVoterIds: number;
  sharedIps: number;
  overlapPctOfSource: number;
}

export interface VoteForensicsLedgerEntry {
  id: string;
  contestId: string;
  contestLabel: string;
  stageLabel: string;
  participantId: string;
  participantName: string;
  voterId: string;
  voterIdShort: string;
  userUuid: string;
  voterIp: string;
  voterIpPrefix: string;
  userAgent: string;
  deviceLabel: string;
  createdAt: string;
  updatedAt: string;
  gapFromPrevSameCandidateSec: number | null;
  voterTotalContests: number;
  ipTotalVotes: number;
  ipSameContestVotes: number;
  isIsolatedVoter: boolean;
  flags: string[];
}

export interface VoteForensicsReport {
  generatedAt: string;
  scope: string;
  totalVotesInDb: number;
  scopeVotesCount: number;
  votesWithIpCount: number;
  legacyVotesWithoutIpCount: number;
  uniqueVoterIdsInScope: number;
  uniqueIpsInScope: number;
  sameContestIpDuplicateVotes: number;
  isolatedVotersCount: number;
  isolatedVotersPct: number;
  burstEventsCount: number;
  contestOptions: VoteForensicsContestOption[];
  candidateSummaries: VoteForensicsCandidateSummary[];
  ipClusters: VoteForensicsIpCluster[];
  subnetClusters: VoteForensicsSubnetCluster[];
  burstEvents: VoteForensicsBurstEvent[];
  crossMatchupLinks: VoteForensicsCrossMatchupLink[];
  matchedLedgerTotal: number;
  ledger: VoteForensicsLedgerEntry[];
}

export interface DeviceFingerprint {
  os: string;
  osVersion: string;
  browserFamily: string;
  label: string;
}

export interface ChatIdentitySnapshot {
  userUuid: string;
  currentName: string;
  channelUrl: string;
  previousNames: string[];
}

export interface DqLinkedChatIdentity {
  userUuid: string;
  currentName: string;
  previousNames: string[];
  channelUrl: string;
  matchedParticipantId?: string;
  matchedParticipantName?: string;
}

export interface DqBrowserCollisionCluster {
  ip: string;
  ipPrefix: string;
  totalVotes: number;
  distinctVoterIds: number;
  distinctUuids: number;
  sameContestDuplicates: number;
  sameOsDifferentBrowser: boolean;
  sameOsVersionMatch: boolean;
  browsersDetected: string[];
  osDetected: string[];
  suspectedBeneficiary: {
    participantId: string;
    participantName: string;
    contestLabel: string;
    votesForBeneficiary: number;
    concentrationPct: number;
  } | null;
  linkedChatIdentities: DqLinkedChatIdentity[];
  possibleEditorMatch: {
    participantId: string;
    participantName: string;
    matchReason: string;
  } | null;
  falsePositiveRisk: 'baixo' | 'medio' | 'alto';
  falsePositiveReasons: string[];
  firstSeenAt: string;
  lastSeenAt: string;
  votes: Array<{
    contestId: string;
    contestLabel: string;
    participantId: string;
    participantName: string;
    voterIdShort: string;
    userUuid: string;
    browserFamily: string;
    osLabel: string;
    updatedAt: string;
  }>;
}

export interface DqEditorCandidateAssessment {
  participantId: string;
  participantName: string;
  contestId: string;
  contestLabel: string;
  stageLabel: string;
  totalVotes: number;
  sharePct: number;
  votesWithIp: number;
  multiBrowserCollisionVotes: number;
  sameContestDuplicateIpVotes: number;
  isolatedVotesPct: number;
  burstClusterCount: number;
  peak60sVotes: number;
  linkedChatUserVotes: number;
  suspicionLevel: 'critico' | 'suspeito' | 'atencao' | 'limpo';
  evidenceSummary: string[];
  fairnessProtections: string[];
}

export interface DqDossierReport {
  generatedAt: string;
  scope: string;
  participantIdFilter: string;
  totalVotesInDb: number;
  votesWithIpCount: number;
  legacyVotesWithoutIpCount: number;
  browserCollisionClusters: DqBrowserCollisionCluster[];
  editorAssessments: DqEditorCandidateAssessment[];
  forensics: VoteForensicsReport;
}

export interface KromaDqSuspectCase {
  label: string;
  suspectedEditor: string;
  browserPattern: string;
  verdict: string;
  falsePositiveWarning: string;
}

export interface KromaDqVerdict {
  evaluatedAt: string;
  scope: string;
  focusLabel: string;
  modelUsed: string;
  elapsedMs: number;
  verdictLevel:
    | 'critico_desclassificar'
    | 'revisar_anular_duplicados'
    | 'inconclusivo_nao_punir'
    | 'limpo';
  headline: string;
  confidencePct: number;
  summaryMarkdown: string;
  suspectBreakdown: KromaDqSuspectCase[];
}


