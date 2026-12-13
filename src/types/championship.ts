export type ChampionshipStatus = 'draft' | 'open' | 'evaluating' | 'finished';
export type VotingStatus = 'scheduled' | 'open' | 'closed';
export type KnockoutStage = 'round_of_16' | 'quarterfinals' | 'semifinals' | 'final';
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

export interface ChampionshipConfig {
  id?: string;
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
  preRegistrationTitle?: string;
  preRegistrationDescription?: string;
  knockoutUnlocked?: boolean;
  announcement?: ChampionshipAnnouncement;
  partnerYoutubers?: PartnerYouTuber[];
  showPartnersCorner?: boolean;
  liveChatEnabled?: boolean;
  liveChatLocked?: boolean;
  liveChatSlowModeSeconds?: number;
  updatedAt?: unknown;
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
}

export interface LiveAnnouncement {
  id: string;
  badge: string;
  title: string;
  message: string;
  ctaLabel: string;
  ctaRoute: string;
  pinned: boolean;
  likesCount: number;
  lastLikerId?: string;
  authorName: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ChatRole {
  id: string;
  name: string;
  color: string;
  displayOrder: number;
  createdAtMs?: number;
  updatedAtMs?: number;
  createdBy?: string;
}

export interface ChatUserRoleAssignment {
  id: string;
  targetKey: string;
  targetLabel: string;
  roleIds: string[];
  updatedAtMs?: number;
  updatedBy?: string;
}

export interface ChatMuteRecord {
  id: string;
  targetKey: string;
  targetLabel: string;
  reason: string;
  permanent: boolean;
  durationMinutes: number;
  expiresAtMs: number;
  moderatorUid: string;
  moderatorEmail: string;
  createdAtMs: number;
  active: boolean;
}

export interface ChatBanRecord {
  id: string;
  targetKey: string;
  targetLabel: string;
  reason: string;
  permanent: boolean;
  durationMinutes: number;
  expiresAtMs: number;
  moderatorUid: string;
  moderatorEmail: string;
  createdAtMs: number;
  active: boolean;
}

export interface ModerationStatusSummary {
  muted: boolean;
  muteRecord?: ChatMuteRecord | null;
  banned: boolean;
  banRecord?: ChatBanRecord | null;
}

export interface LiveChatMessage {
  id: string;
  channelName: string;
  channelKey?: string;
  channelUrl?: string;
  avatarUrl?: string;
  message: string;
  senderDeviceId: string;
  senderUid?: string;
  isAdminBadge: boolean;
  roleIds?: string[];
  createdAt?: unknown;
  createdAtMs?: number;
}
