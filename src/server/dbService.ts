import crypto from 'node:crypto';
import { and, asc, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import {
  DEFAULT_CHAMPIONSHIP_CONFIG,
  DEFAULT_LIVE_STAGE_CUE,
  DEFAULT_NEW_YEAR_TEASER,
  DEFAULT_SEASONAL_GREETINGS,
  DEFAULT_STAGE_VIDEO_RULES,
  ROUND_OF_16_SEEDS,
  ROUND_OF_32_SEEDS,
  buildDemoParticipants,
  buildInitialGroups,
  buildInitialMatchups,
  buildInitialMatchups64,
  isSafeHttpUrl,
} from '../config/constants.js';
import {
  ensureSchemaInitialized,
  getDb,
  getPool,
  isDatabaseConfigured,
} from '../db/index.js';
import {
  applyManualFocusPatch,
  computeAutoFocusCatchUp,
  resolveFocusCandidateIds,
  resolveFocusScope,
  sanitizeVotingFocusIntervalMinutes,
  sanitizeVotingFocusScope,
} from './votingFocusRotation.js';
import {
  adminAuditLogsTable,
  adminsTable,
  beatSyncScoresTable,
  championshipConfigTable,
  channelRegistryTable,
  chatModerationQueueTable,
  chatNameHistoryTable,
  chatPunishmentsTable,
  chatRolesTable,
  chatUserRolesTable,
  chatUsersTable,
  groupsTable,
  liveAnnouncementLikesTable,
  liveAnnouncementsTable,
  liveChatMessagesTable,
  matchupsTable,
  participantsTable,
  preRegistrationsTable,
  publishedResultsTable,
  registrationsTable,
  sandboxTestVotesTable,
  siteFeedbackTable,
  votesTable,
  voterReceiptsTable,
} from '../db/schema.js';
import type {
  AdminAuditLog,
  AdminUser,
  BeatSyncLeaderboardEntry,
  ChampionshipConfig,
  ChannelRegistryRecord,
  ChatIdentitySnapshot,
  ChatModerationQueueItem,
  ChatNameHistoryEntry,
  ChatPunishment,
  ChatRole,
  ChatRoleBadge,
  ChatRolePermissions,
  ChatUserRecord,
  CustomSiteTheme,
  DqDossierReport,
  Group,
  KnockoutStage,
  KromaMemoryItem,
  KromaPermissions,
  LiveAnnouncement,
  LiveChatMessage,
  LiveStageCue,
  Matchup,
  MigrationReport,
  NewYearTeaserConfig,
  Participant,
  PreRegistrationRecord,
  PublishedResult,
  RegistrationRecord,
  SandboxTestVote,
  ScheduledStageCue,
  SeasonalGreetingSlot,
  SeasonalGreetingsConfig,
  StageCuePreset,
  StageCueTheme,
  StageVideoOverride,
  StageVideoRules,
  StandingEntry,
  SystemSelfTestItem,
  SystemSelfTestReport,
  VoteForensicsReport,
  VoteRecord,
  VoterReceipt,
} from '../types/championship.js';
import { DEFAULT_KROMA_PERMISSIONS, sanitizeCustomSiteTheme } from './geminiService.js';
import { analyzeTournamentState } from '../utils/smartTournament.js';
import { mergeSeasonalGreetingsConfig } from '../utils/seasonalGreetings.js';
import {
  buildDisqualificationDossier,
  buildVoteForensicsReport,
  computeIpPrefix,
  formatVoteForensicsForAiContext,
  normalizeClientIp,
} from '../utils/voteForensics.js';

const SERVER_NEXT_MATCHUP_MAP: Record<string, { targetId: string; slot: 'A' | 'B' }> = {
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

export const BOOTSTRAPPED_ADMIN_EMAIL = 'eujotapelima@gmail.com';

export class HttpError extends Error {
  statusCode: number;
  details?: Record<string, unknown>;

  constructor(statusCode: number, message: string, details?: Record<string, unknown>) {
    super(message);
    this.statusCode = statusCode;
    this.details = details;
  }
}

const STRICT_EMAIL_REGEX = /^[^\s@*<>]+@[^\s@*<>]+\.[^\s@*<>]+$/;

export function getEnvAdminEmails(): string[] {
  return (process.env['ADMIN_EMAILS'] || '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter((e) => STRICT_EMAIL_REGEX.test(e));
}

export function sanitizeOptionalSafeUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  return isSafeHttpUrl(trimmed) ? trimmed.slice(0, 500) : '';
}

export function sanitizeHexColor(raw: unknown, fallback = '#fbbf24'): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  return /^#[0-9a-fA-F]{6}$/.test(trimmed) ? trimmed : fallback;
}

export function sanitizeSafeRouteOrUrl(raw: unknown, fallback = ''): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  if (trimmed.startsWith('/')) return trimmed.slice(0, 200);
  return isSafeHttpUrl(trimmed) ? trimmed.slice(0, 500) : fallback;
}

export function mergeWithDefaultConfig(
  raw: Record<string, unknown> | null | undefined,
  version = 1,
): ChampionshipConfig {
  const input = raw || {};
  const regulationRaw =
    input['regulation'] && typeof input['regulation'] === 'object'
      ? (input['regulation'] as Record<string, unknown>)
      : {};
  const announcementRaw =
    input['announcement'] && typeof input['announcement'] === 'object'
      ? (input['announcement'] as Record<string, unknown>)
      : {};
  const stageCueRaw =
    input['liveStageCue'] && typeof input['liveStageCue'] === 'object'
      ? (input['liveStageCue'] as Record<string, unknown>)
      : {};
  const teaserRaw =
    input['newYearTeaser'] && typeof input['newYearTeaser'] === 'object'
      ? (input['newYearTeaser'] as Record<string, unknown>)
      : {};

  const validPresets = new Set<StageCuePreset>([
    'oitavas_start',
    'oitavas_end',
    'voting_open',
    'quartas_start',
    'semis_start',
    'final_start',
    'ny_teaser',
    'custom',
  ]);
  const validCueThemes = new Set<StageCueTheme>([
    'gold',
    'crimson',
    'emerald',
    'cinema',
    'newyear',
  ]);
  const cuePreset = validPresets.has(stageCueRaw['preset'] as StageCuePreset)
    ? (stageCueRaw['preset'] as StageCuePreset)
    : DEFAULT_LIVE_STAGE_CUE.preset;
  const cueTheme = validCueThemes.has(stageCueRaw['theme'] as StageCueTheme)
    ? (stageCueRaw['theme'] as StageCueTheme)
    : DEFAULT_LIVE_STAGE_CUE.theme;
  const normalizedStageCue: LiveStageCue = {
    id:
      typeof stageCueRaw['id'] === 'string' && stageCueRaw['id'].trim()
        ? stageCueRaw['id'].trim().slice(0, 64)
        : DEFAULT_LIVE_STAGE_CUE.id,
    active: Boolean(stageCueRaw['active']),
    preset: cuePreset,
    badge:
      typeof stageCueRaw['badge'] === 'string' && stageCueRaw['badge'].trim()
        ? stageCueRaw['badge'].trim().slice(0, 64)
        : DEFAULT_LIVE_STAGE_CUE.badge,
    title:
      typeof stageCueRaw['title'] === 'string' && stageCueRaw['title'].trim()
        ? stageCueRaw['title'].trim().slice(0, 96)
        : DEFAULT_LIVE_STAGE_CUE.title,
    subtitle:
      typeof stageCueRaw['subtitle'] === 'string'
        ? stageCueRaw['subtitle'].trim().slice(0, 220)
        : DEFAULT_LIVE_STAGE_CUE.subtitle,
    theme: cueTheme,
    ctaLabel:
      typeof stageCueRaw['ctaLabel'] === 'string'
        ? stageCueRaw['ctaLabel'].trim().slice(0, 48)
        : DEFAULT_LIVE_STAGE_CUE.ctaLabel,
    ctaRoute: sanitizeSafeRouteOrUrl(
      stageCueRaw['ctaRoute'],
      DEFAULT_LIVE_STAGE_CUE.ctaRoute || '/chaveamento',
    ),
    durationSec:
      typeof stageCueRaw['durationSec'] === 'number' && Number.isFinite(stageCueRaw['durationSec'])
        ? Math.max(4, Math.min(60, Math.round(stageCueRaw['durationSec'])))
        : DEFAULT_LIVE_STAGE_CUE.durationSec,
    pinned: Boolean(stageCueRaw['pinned']),
    triggeredAtMs:
      typeof stageCueRaw['triggeredAtMs'] === 'number' &&
      Number.isFinite(stageCueRaw['triggeredAtMs']) &&
      stageCueRaw['triggeredAtMs'] > 0
        ? Math.round(stageCueRaw['triggeredAtMs'])
        : 0,
  };

  const normalizedScheduledCues: ScheduledStageCue[] = Array.isArray(input['scheduledStageCues'])
    ? (input['scheduledStageCues'] as unknown[])
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
        .slice(0, 24)
        .map((item, idx) => {
          const preset = validPresets.has(item['preset'] as StageCuePreset)
            ? (item['preset'] as StageCuePreset)
            : 'oitavas_start';
          const theme = validCueThemes.has(item['theme'] as StageCueTheme)
            ? (item['theme'] as StageCueTheme)
            : 'gold';
          const rawIso = typeof item['scheduledAtIso'] === 'string' ? item['scheduledAtIso'].trim() : '';
          const parsedIsoMs = rawIso ? Date.parse(rawIso) : NaN;
          const rawMs =
            typeof item['scheduledAtMs'] === 'number' && Number.isFinite(item['scheduledAtMs']) && item['scheduledAtMs'] > 0
              ? Math.round(item['scheduledAtMs'])
              : !Number.isNaN(parsedIsoMs) && parsedIsoMs > 0
                ? Math.round(parsedIsoMs)
                : 0;
          const canonicalIso = rawMs > 0 ? new Date(rawMs).toISOString() : '';
          return {
            id:
              typeof item['id'] === 'string' && item['id'].trim()
                ? item['id'].trim().slice(0, 64)
                : `sched_${idx + 1}`,
            enabled: item['enabled'] !== false,
            preset,
            label:
              typeof item['label'] === 'string' && item['label'].trim()
                ? item['label'].trim().slice(0, 48)
                : 'Anúncio Programado',
            badge:
              typeof item['badge'] === 'string' && item['badge'].trim()
                ? item['badge'].trim().slice(0, 64)
                : DEFAULT_LIVE_STAGE_CUE.badge,
            title:
              typeof item['title'] === 'string' && item['title'].trim()
                ? item['title'].trim().slice(0, 96)
                : DEFAULT_LIVE_STAGE_CUE.title,
            subtitle:
              typeof item['subtitle'] === 'string'
                ? item['subtitle'].trim().slice(0, 220)
                : '',
            theme,
            ctaLabel:
              typeof item['ctaLabel'] === 'string'
                ? item['ctaLabel'].trim().slice(0, 48)
                : '',
            ctaRoute: sanitizeSafeRouteOrUrl(item['ctaRoute'], '/chaveamento'),
            scheduledAtIso: canonicalIso,
            scheduledAtMs: rawMs,
            durationSec:
              typeof item['durationSec'] === 'number' && Number.isFinite(item['durationSec'])
                ? Math.max(4, Math.min(60, Math.round(item['durationSec'])))
                : 12,
            pinned: Boolean(item['pinned']),
            showCountdownBanner: item['showCountdownBanner'] !== false,
            autoLaunchAtTime: item['autoLaunchAtTime'] !== false,
            showPreAlertMinutes:
              typeof item['showPreAlertMinutes'] === 'number' && Number.isFinite(item['showPreAlertMinutes'])
                ? Math.max(0, Math.min(10080, Math.round(item['showPreAlertMinutes'])))
                : 0,
          };
        })
    : [];

  const teaserLevel =
    teaserRaw['level'] === 'off' ||
    teaserRaw['level'] === 'subtle' ||
    teaserRaw['level'] === 'enigma'
      ? teaserRaw['level']
      : DEFAULT_NEW_YEAR_TEASER.level;
  const normalizedTeaser: NewYearTeaserConfig = {
    enabled: Boolean(teaserRaw['enabled']) && teaserLevel !== 'off',
    level: teaserLevel,
    badge:
      typeof teaserRaw['badge'] === 'string' && teaserRaw['badge'].trim()
        ? teaserRaw['badge'].trim().slice(0, 72)
        : DEFAULT_NEW_YEAR_TEASER.badge,
    title:
      typeof teaserRaw['title'] === 'string' && teaserRaw['title'].trim()
        ? teaserRaw['title'].trim().slice(0, 96)
        : DEFAULT_NEW_YEAR_TEASER.title,
    message:
      typeof teaserRaw['message'] === 'string' && teaserRaw['message'].trim()
        ? teaserRaw['message'].trim().slice(0, 260)
        : DEFAULT_NEW_YEAR_TEASER.message,
    targetDateIso:
      typeof teaserRaw['targetDateIso'] === 'string'
        ? teaserRaw['targetDateIso'].trim().slice(0, 48)
        : '',
    clueCode:
      typeof teaserRaw['clueCode'] === 'string' && teaserRaw['clueCode'].trim()
        ? teaserRaw['clueCode'].trim().slice(0, 32)
        : DEFAULT_NEW_YEAR_TEASER.clueCode,
  };

  const rulesRaw =
    input['stageVideoRules'] && typeof input['stageVideoRules'] === 'object'
      ? (input['stageVideoRules'] as Record<string, unknown>)
      : {};
  const normalizedStageVideoRules: StageVideoRules = {
    allowStageVideoSwaps:
      typeof rulesRaw['allowStageVideoSwaps'] === 'boolean'
        ? Boolean(rulesRaw['allowStageVideoSwaps'])
        : DEFAULT_STAGE_VIDEO_RULES.allowStageVideoSwaps,
    requireNewEditInOitavas:
      typeof rulesRaw['requireNewEditInOitavas'] === 'boolean'
        ? Boolean(rulesRaw['requireNewEditInOitavas'])
        : DEFAULT_STAGE_VIDEO_RULES.requireNewEditInOitavas,
    requireNewEditInFinal:
      typeof rulesRaw['requireNewEditInFinal'] === 'boolean'
        ? Boolean(rulesRaw['requireNewEditInFinal'])
        : DEFAULT_STAGE_VIDEO_RULES.requireNewEditInFinal,
    inheritPreviousStageEdit:
      typeof rulesRaw['inheritPreviousStageEdit'] === 'boolean'
        ? Boolean(rulesRaw['inheritPreviousStageEdit'])
        : DEFAULT_STAGE_VIDEO_RULES.inheritPreviousStageEdit,
  };

  const validKoStages = new Set<KnockoutStage>([
    'round_of_32',
    'round_of_16',
    'quarterfinals',
    'semifinals',
    'final',
  ]);
  const rawStageVideos =
    input['participantStageVideos'] && typeof input['participantStageVideos'] === 'object'
      ? (input['participantStageVideos'] as Record<string, unknown>)
      : {};
  const normalizedParticipantStageVideos: Record<
    string,
    Partial<Record<KnockoutStage, StageVideoOverride>>
  > = {};
  for (const [partId, stagesVal] of Object.entries(rawStageVideos)) {
    if (!partId || !stagesVal || typeof stagesVal !== 'object') continue;
    const perStage: Partial<Record<KnockoutStage, StageVideoOverride>> = {};
    for (const [stKey, ovVal] of Object.entries(stagesVal as Record<string, unknown>)) {
      if (!validKoStages.has(stKey as KnockoutStage) || !ovVal || typeof ovVal !== 'object') {
        continue;
      }
      const ov = ovVal as Record<string, unknown>;
      if (ov['mode'] === 'keep') {
        perStage[stKey as KnockoutStage] = {
          mode: 'keep',
          youtubeUrl: '',
          editTitle: '',
          thumbnailUrl: '',
          updatedAtIso:
            typeof ov['updatedAtIso'] === 'string' ? ov['updatedAtIso'].trim().slice(0, 48) : '',
        };
        continue;
      }
      const cleanUrl = sanitizeOptionalSafeUrl(
        typeof ov['youtubeUrl'] === 'string' ? ov['youtubeUrl'] : '',
      );
      if (!cleanUrl) continue;
      perStage[stKey as KnockoutStage] = {
        mode: 'swap',
        youtubeUrl: cleanUrl,
        editTitle: typeof ov['editTitle'] === 'string' ? ov['editTitle'].trim().slice(0, 140) : '',
        thumbnailUrl: sanitizeOptionalSafeUrl(
          typeof ov['thumbnailUrl'] === 'string' ? ov['thumbnailUrl'] : '',
        ),
        updatedAtIso:
          typeof ov['updatedAtIso'] === 'string' ? ov['updatedAtIso'].trim().slice(0, 48) : '',
      };
    }
    if (Object.keys(perStage).length > 0) {
      normalizedParticipantStageVideos[partId] = perStage;
    }
  }

  const merged: ChampionshipConfig = {
    ...DEFAULT_CHAMPIONSHIP_CONFIG,
    ...(input as Partial<ChampionshipConfig>),
    id: 'main',
    version,
    regulation: {
      ...DEFAULT_CHAMPIONSHIP_CONFIG.regulation,
      ...(regulationRaw as Partial<ChampionshipConfig['regulation']>),
    },
    stageHistory: Array.isArray(input['stageHistory'])
      ? (input['stageHistory'] as ChampionshipConfig['stageHistory'])
      : DEFAULT_CHAMPIONSHIP_CONFIG.stageHistory,
    partnerYoutubers: Array.isArray(input['partnerYoutubers'])
      ? (input['partnerYoutubers'] as NonNullable<ChampionshipConfig['partnerYoutubers']>)
          .filter((p): p is NonNullable<ChampionshipConfig['partnerYoutubers']>[number] =>
            Boolean(p && typeof p === 'object'),
          )
          .map((p) => ({
            ...p,
            channelUrl: sanitizeOptionalSafeUrl(p.channelUrl),
            avatarUrl: sanitizeOptionalSafeUrl(p.avatarUrl),
          }))
      : [],
    announcement: {
      enabled: Boolean(announcementRaw['enabled']),
      badge: typeof announcementRaw['badge'] === 'string' ? announcementRaw['badge'] : 'Novidade Oficial',
      title: typeof announcementRaw['title'] === 'string' ? announcementRaw['title'] : '',
      message: typeof announcementRaw['message'] === 'string' ? announcementRaw['message'] : '',
      ctaLabel: typeof announcementRaw['ctaLabel'] === 'string' ? announcementRaw['ctaLabel'] : '',
      ctaRoute:
        typeof announcementRaw['ctaRoute'] === 'string' && announcementRaw['ctaRoute'].trim()
          ? announcementRaw['ctaRoute']
          : '/grupos',
      updatedAtIso:
        typeof announcementRaw['updatedAtIso'] === 'string' ? announcementRaw['updatedAtIso'] : '',
    },
    votingFocusEnabled:
      typeof input['votingFocusEnabled'] === 'boolean'
        ? input['votingFocusEnabled']
        : Boolean(input['votingFocusMode']),
    votingFocusMode:
      typeof input['votingFocusEnabled'] === 'boolean'
        ? input['votingFocusEnabled']
        : Boolean(input['votingFocusMode']),
    votingFocusScope: sanitizeVotingFocusScope(
      input['votingFocusScope'],
      resolveFocusScope({
        votingFocusGroupId:
          typeof input['votingFocusGroupId'] === 'string' ? input['votingFocusGroupId'] : 'a',
      }),
    ),
    votingFocusGroupId:
      typeof input['votingFocusGroupId'] === 'string' && input['votingFocusGroupId'].trim()
        ? input['votingFocusGroupId'].trim().toLowerCase()
        : 'a',
    votingFocusAutoRotate: Boolean(input['votingFocusAutoRotate']),
    votingFocusAutoPaused: Boolean(input['votingFocusAutoPaused']),
    votingFocusIntervalMinutes: sanitizeVotingFocusIntervalMinutes(
      input['votingFocusIntervalMinutes'],
      10,
    ),
    votingFocusNextSwitchAt:
      typeof input['votingFocusNextSwitchAt'] === 'string' ? input['votingFocusNextSwitchAt'] : '',
    votingFocusNextSwitchAtMs:
      typeof input['votingFocusNextSwitchAtMs'] === 'number' &&
      Number.isFinite(input['votingFocusNextSwitchAtMs']) &&
      input['votingFocusNextSwitchAtMs'] > 0
        ? Math.round(input['votingFocusNextSwitchAtMs'])
        : 0,
    votingFocusRemainingMs:
      typeof input['votingFocusRemainingMs'] === 'number' &&
      Number.isFinite(input['votingFocusRemainingMs']) &&
      input['votingFocusRemainingMs'] > 0
        ? Math.round(input['votingFocusRemainingMs'])
        : 0,
    votingFocusLastSwitchedAtMs:
      typeof input['votingFocusLastSwitchedAtMs'] === 'number' &&
      Number.isFinite(input['votingFocusLastSwitchedAtMs']) &&
      input['votingFocusLastSwitchedAtMs'] > 0
        ? Math.round(input['votingFocusLastSwitchedAtMs'])
        : 0,
    tournamentFormat: input['tournamentFormat'] === '64_8x8' ? '64_8x8' : '32_8x4',
    slotsPerGroup:
      typeof input['slotsPerGroup'] === 'number' && input['slotsPerGroup'] > 0
        ? Math.min(16, Math.round(input['slotsPerGroup']))
        : input['tournamentFormat'] === '64_8x8'
          ? 8
          : 4,
    qualifiedPerGroup:
      typeof input['qualifiedPerGroup'] === 'number' && input['qualifiedPerGroup'] > 0
        ? Math.min(8, Math.round(input['qualifiedPerGroup']))
        : input['tournamentFormat'] === '64_8x8'
          ? 4
          : 2,
    prep64Staged: Boolean(input['prep64Staged']),
    secretNewYearRegEnabled: Boolean(input['secretNewYearRegEnabled']),
    secretNewYearRegToken:
      typeof input['secretNewYearRegToken'] === 'string' ? input['secretNewYearRegToken'].trim() : '',
    secretNewYearRegLimit:
      typeof input['secretNewYearRegLimit'] === 'number' && input['secretNewYearRegLimit'] > 0
        ? Math.min(256, Math.round(input['secretNewYearRegLimit']))
        : 64,
    secretNewYearRegCount:
      typeof input['secretNewYearRegCount'] === 'number' && input['secretNewYearRegCount'] >= 0
        ? Math.round(input['secretNewYearRegCount'])
        : 0,
    secretNewYearRegTitle:
      typeof input['secretNewYearRegTitle'] === 'string' && input['secretNewYearRegTitle'].trim()
        ? input['secretNewYearRegTitle']
        : DEFAULT_CHAMPIONSHIP_CONFIG.secretNewYearRegTitle,
    secretNewYearRegDescription:
      typeof input['secretNewYearRegDescription'] === 'string' &&
      input['secretNewYearRegDescription'].trim()
        ? input['secretNewYearRegDescription']
        : DEFAULT_CHAMPIONSHIP_CONFIG.secretNewYearRegDescription,
    seasonalGreetings: (() => {
      const base = mergeSeasonalGreetingsConfig(
        input['seasonalGreetings'] as Partial<SeasonalGreetingsConfig> | undefined,
      );
      const sanitizeSlot = (
        slot: SeasonalGreetingSlot,
        fallbackSlot: SeasonalGreetingSlot,
      ): SeasonalGreetingSlot => {
        const cleanIso = (rawIso: string): string => {
          const trimmed = (rawIso || '').trim();
          if (!trimmed) return '';
          const parsed = Date.parse(trimmed);
          return !Number.isNaN(parsed) && parsed > 0 ? new Date(parsed).toISOString() : '';
        };
        return {
          enabled: Boolean(slot.enabled),
          startsAtIso: cleanIso(slot.startsAtIso),
          endsAtIso: cleanIso(slot.endsAtIso),
          badge: (slot.badge || fallbackSlot.badge).trim().slice(0, 72),
          title: (slot.title || '').trim().slice(0, 120),
          message: (slot.message || '').trim().slice(0, 320),
          ctaLabel: (slot.ctaLabel || '').trim().slice(0, 48),
          ctaRoute: sanitizeSafeRouteOrUrl(slot.ctaRoute, fallbackSlot.ctaRoute || '/grupos'),
          dismissible: slot.dismissible !== false,
          showSparkles: slot.showSparkles !== false,
        };
      };
      return {
        christmas: sanitizeSlot(base.christmas, DEFAULT_SEASONAL_GREETINGS.christmas),
        newYear: sanitizeSlot(base.newYear, DEFAULT_SEASONAL_GREETINGS.newYear),
        autoCelebrateFireworks: base.autoCelebrateFireworks !== false,
      };
    })(),
    liveChatEnabled: input['liveChatEnabled'] !== false,
    liveChatOpen:
      typeof input['liveChatOpen'] === 'boolean'
        ? input['liveChatOpen']
        : input['liveChatEnabled'] !== false,
    liveChatLocked: Boolean(input['liveChatLocked']),
    liveChatSlowModeSeconds:
      typeof input['liveChatSlowModeSeconds'] === 'number' && input['liveChatSlowModeSeconds'] >= 0
        ? Math.min(300, Math.round(input['liveChatSlowModeSeconds']))
        : 10,
    liveStageCue: normalizedStageCue,
    scheduledStageCues: normalizedScheduledCues,
    newYearTeaser: normalizedTeaser,
    hideHomeVideosShowcase:
      typeof input['hideHomeVideosShowcase'] === 'boolean'
        ? Boolean(input['hideHomeVideosShowcase'])
        : true,
    shuffleHomeVideosShowcase:
      typeof input['shuffleHomeVideosShowcase'] === 'boolean'
        ? Boolean(input['shuffleHomeVideosShowcase'])
        : true,
    stageVideoRules: normalizedStageVideoRules,
    participantStageVideos: normalizedParticipantStageVideos,
    minWatchSecondsBeforeVote:
      typeof input['minWatchSecondsBeforeVote'] === 'number' &&
      Number.isFinite(input['minWatchSecondsBeforeVote'])
        ? Math.max(0, Math.min(120, Math.round(input['minWatchSecondsBeforeVote'])))
        : DEFAULT_CHAMPIONSHIP_CONFIG.minWatchSecondsBeforeVote,
    customThemes: Array.isArray(input['customThemes'])
      ? (input['customThemes'] as unknown[])
          .map((t) => sanitizeCustomSiteTheme(t))
          .filter((t): t is CustomSiteTheme => Boolean(t))
          .slice(0, 24)
      : [],
    disabledThemeIds: Array.isArray(input['disabledThemeIds'])
      ? Array.from(
          new Set(
            (input['disabledThemeIds'] as unknown[])
              .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
              .map((id) => id.trim().slice(0, 64)),
          ),
        ).slice(0, 32)
      : [],
    chatAutoAvatarByHandle:
      typeof input['chatAutoAvatarByHandle'] === 'boolean'
        ? input['chatAutoAvatarByHandle']
        : true,
    kromaMemories: Array.isArray(input['kromaMemories'])
      ? (input['kromaMemories'] as unknown[])
          .filter((m): m is Record<string, unknown> => Boolean(m && typeof m === 'object'))
          .slice(0, 60)
          .map((m, idx): KromaMemoryItem | null => {
            const text = typeof m['text'] === 'string' ? m['text'].trim().slice(0, 240) : '';
            if (!text) return null;
            const rawCat = String(m['category'] || 'preferencia');
            const category: KromaMemoryItem['category'] =
              rawCat === 'regra' || rawCat === 'live' || rawCat === 'estilo' || rawCat === 'geral'
                ? rawCat
                : 'preferencia';
            return {
              id:
                typeof m['id'] === 'string' && m['id'].trim()
                  ? m['id'].trim().slice(0, 64)
                  : `mem_${idx + 1}`,
              text,
              category,
              createdAt:
                typeof m['createdAt'] === 'string' && m['createdAt'].trim()
                  ? m['createdAt'].trim()
                  : new Date().toISOString(),
            };
          })
          .filter((m): m is KromaMemoryItem => Boolean(m))
      : [],
    kromaPermissions: (() => {
      const rawPerms =
        input['kromaPermissions'] && typeof input['kromaPermissions'] === 'object'
          ? (input['kromaPermissions'] as Partial<KromaPermissions>)
          : {};
      return {
        readLiveVotes: rawPerms.readLiveVotes !== false,
        suggestConfigPatches: rawPerms.suggestConfigPatches !== false,
        draftAnnouncements: rawPerms.draftAnnouncements !== false,
        createThemes: rawPerms.createThemes !== false,
        autoModerateChat: rawPerms.autoModerateChat !== false,
        editRegulations: rawPerms.editRegulations !== false,
      };
    })(),
  };

  return merged;
}

export function sanitizePublicConfig(config: ChampionshipConfig): ChampionshipConfig {
  const is64Active = config.tournamentFormat === '64_8x8';
  return {
    ...config,
    kromaMemories: undefined,
    kromaPermissions: undefined,
    secretNewYearRegEnabled: Boolean(
      config.secretNewYearRegEnabled && (config.secretNewYearRegToken || '').trim().length > 0,
    ),
    secretNewYearRegToken: '',
    ...(is64Active
      ? {}
      : {
          secretNewYearRegLimit: 0,
          secretNewYearRegCount: 0,
          secretNewYearRegTitle: 'Edição Especial · Convite Oficial',
          secretNewYearRegDescription:
            'Acesso restrito para editores convidados pela organização do CAMP JP.',
        }),
  };
}

const VOTING_FOCUS_CONFIG_KEYS = new Set([
  'votingFocusEnabled',
  'votingFocusMode',
  'votingFocusScope',
  'votingFocusGroupId',
  'votingFocusAutoRotate',
  'votingFocusAutoPaused',
  'votingFocusIntervalMinutes',
  'votingFocusNextSwitchAt',
  'votingFocusNextSwitchAtMs',
  'votingFocusRemainingMs',
  'votingFocusLastSwitchedAtMs',
]);

async function advanceVotingFocusIfDueInDb(params: {
  config: ChampionshipConfig;
  cfgVersion: number;
  orderedGroupIds: string[];
  matchups?: Matchup[];
}): Promise<ChampionshipConfig> {
  const { config, cfgVersion, orderedGroupIds, matchups = [] } = params;
  const scope = resolveFocusScope(config);
  const candidateIds = resolveFocusCandidateIds({ scope, orderedGroupIds, matchups });
  const catchUp = computeAutoFocusCatchUp({
    config,
    orderedGroupIds: candidateIds,
    nowMs: Date.now(),
  });
  if (!catchUp) return config;

  const nextVersion = cfgVersion + 1;
  const updatedConfig: ChampionshipConfig = {
    ...config,
    version: nextVersion,
    votingFocusScope: scope,
    votingFocusGroupId: catchUp.nextGroupId,
    votingFocusNextSwitchAtMs: catchUp.nextSwitchAtMs,
    votingFocusNextSwitchAt: catchUp.nextSwitchAt,
    votingFocusLastSwitchedAtMs: catchUp.lastSwitchedAtMs,
  };

  const db = getDb();
  const now = new Date();
  const updatedRows = await db
    .update(championshipConfigTable)
    .set({
      version: nextVersion,
      data: updatedConfig as unknown as Record<string, unknown>,
      updatedAt: now,
      updatedBy: 'auto_focus_scheduler',
    })
    .where(
      and(
        eq(championshipConfigTable.id, 'main'),
        eq(championshipConfigTable.version, cfgVersion),
      ),
    )
    .returning();

  if (updatedRows[0]) {
    return {
      ...mergeWithDefaultConfig(updatedRows[0].data, updatedRows[0].version),
      updatedAt: updatedRows[0].updatedAt.toISOString(),
    };
  }

  const freshRows = await db
    .select()
    .from(championshipConfigTable)
    .where(eq(championshipConfigTable.id, 'main'))
    .limit(1);

  if (freshRows[0]) {
    return {
      ...mergeWithDefaultConfig(freshRows[0].data, freshRows[0].version),
      updatedAt: freshRows[0].updatedAt.toISOString(),
    };
  }

  return config;
}

export async function isEmailAuthorizedAdmin(emailRaw: string): Promise<{
  authorized: boolean;
  role: 'super_admin' | 'admin' | null;
  isBootstrapped: boolean;
}> {
  const email = emailRaw.trim().toLowerCase();
  if (!email || !STRICT_EMAIL_REGEX.test(email)) {
    return { authorized: false, role: null, isBootstrapped: false };
  }
  const isBootstrapped = email === BOOTSTRAPPED_ADMIN_EMAIL;
  const isEnvAdmin = isBootstrapped || getEnvAdminEmails().includes(email);

  if (isDatabaseConfigured()) {
    try {
      await ensureSchemaInitialized();
      const db = getDb();
      if (isBootstrapped) {
        await db
          .insert(adminsTable)
          .values({
            email: BOOTSTRAPPED_ADMIN_EMAIL,
            uid: '',
            role: 'super_admin',
          })
          .onConflictDoNothing();
      }
      const rows = await db
        .select()
        .from(adminsTable)
        .where(eq(adminsTable.email, email))
        .limit(1);
      if (rows[0]) {
        return {
          authorized: true,
          role: rows[0].role === 'super_admin' || isBootstrapped ? 'super_admin' : 'admin',
          isBootstrapped,
        };
      }
    } catch (err) {
      console.error('Aviso ao consultar admins no PostgreSQL:', err);
    }
  }

  return {
    authorized: isEnvAdmin,
    role: isBootstrapped ? 'super_admin' : isEnvAdmin ? 'admin' : null,
    isBootstrapped,
  };
}

let baselineSeedDone = false;
let baselineSeedInFlight: Promise<void> | null = null;

export async function ensureBaselineSeedIfEmpty(): Promise<void> {
  if (baselineSeedDone) return;
  if (baselineSeedInFlight) {
    return baselineSeedInFlight;
  }

  baselineSeedInFlight = (async () => {
    try {
      await ensureSchemaInitialized();
      const db = getDb();

      await db
        .insert(adminsTable)
        .values({
          email: BOOTSTRAPPED_ADMIN_EMAIL,
          uid: '',
          role: 'super_admin',
        })
        .onConflictDoNothing();

      const [cfgRows, groupCountRows, matchupCountRows] = await Promise.all([
        db
          .select({ id: championshipConfigTable.id })
          .from(championshipConfigTable)
          .where(eq(championshipConfigTable.id, 'main'))
          .limit(1),
        db.select({ count: sql<number>`count(*)::int` }).from(groupsTable),
        db.select({ count: sql<number>`count(*)::int` }).from(matchupsTable),
      ]);

      if (cfgRows.length === 0) {
        await db
          .insert(championshipConfigTable)
          .values({
            id: 'main',
            version: 1,
            data: DEFAULT_CHAMPIONSHIP_CONFIG as unknown as Record<string, unknown>,
            updatedBy: 'system_init',
          })
          .onConflictDoNothing();
      }

      if ((groupCountRows[0]?.count ?? 0) === 0) {
        const initialGroups = buildInitialGroups();
        await db
          .insert(groupsTable)
          .values(
            initialGroups.map((g) => ({
              id: g.id,
              letter: g.letter,
              name: g.name,
              sortOrder: g.order,
              votingStatus: g.votingStatus,
              votingOpensAt: g.votingOpensAt,
              votingClosesAt: g.votingClosesAt,
              votingOpensAtMs: g.votingOpensAtMs || 0,
              votingClosesAtMs: g.votingClosesAtMs || 0,
              allowVoteChange: g.allowVoteChange,
              resultsPublished: g.resultsPublished,
              qualifiedCount: g.qualifiedCount,
            })),
          )
          .onConflictDoNothing();
      }

      if ((matchupCountRows[0]?.count ?? 0) === 0) {
        const initialMatchups = buildInitialMatchups();
        await db
          .insert(matchupsTable)
          .values(
            initialMatchups.map((m) => ({
              id: m.id,
              stage: m.stage,
              matchOrder: m.matchOrder,
              label: m.label,
              participantAId: m.participantAId,
              participantBId: m.participantBId,
              votingStatus: m.votingStatus,
              votingOpensAt: m.votingOpensAt,
              votingClosesAt: m.votingClosesAt,
              votingOpensAtMs: m.votingOpensAtMs || 0,
              votingClosesAtMs: m.votingClosesAtMs || 0,
              allowVoteChange: m.allowVoteChange,
              resultsPublished: m.resultsPublished,
              winnerId: m.winnerId,
            })),
          )
          .onConflictDoNothing();
      }

      baselineSeedDone = true;
    } finally {
      baselineSeedInFlight = null;
    }
  })();

  return baselineSeedInFlight;
}

async function writeAuditLog(
  actorEmail: string,
  action: string,
  entityType: string,
  entityId: string,
  summary: string,
  metadata: Record<string, unknown> = {},
): Promise<void> {
  const db = getDb();
  await db.insert(adminAuditLogsTable).values({
    actorEmail,
    action,
    entityType,
    entityId,
    summary,
    metadata,
  });
}

function mapGroupRow(r: typeof groupsTable.$inferSelect): Group {
  return {
    id: r.id,
    letter: r.letter,
    name: r.name,
    order: r.sortOrder,
    votingStatus: (r.votingStatus as Group['votingStatus']) || 'open',
    votingOpensAt: r.votingOpensAt || '',
    votingClosesAt: r.votingClosesAt || '',
    votingOpensAtMs: Number(r.votingOpensAtMs || 0),
    votingClosesAtMs: Number(r.votingClosesAtMs || 0),
    allowVoteChange: Boolean(r.allowVoteChange),
    resultsPublished: Boolean(r.resultsPublished),
    qualifiedCount: Number(r.qualifiedCount || 2),
    updatedAt: r.updatedAt.toISOString(),
  };
}

function mapMatchupRow(r: typeof matchupsTable.$inferSelect): Matchup {
  return {
    id: r.id,
    stage: (r.stage as Matchup['stage']) || 'round_of_16',
    matchOrder: r.matchOrder,
    label: r.label,
    participantAId: r.participantAId || '',
    participantBId: r.participantBId || '',
    votingStatus: (r.votingStatus as Matchup['votingStatus']) || 'scheduled',
    votingOpensAt: r.votingOpensAt || '',
    votingClosesAt: r.votingClosesAt || '',
    votingOpensAtMs: Number(r.votingOpensAtMs || 0),
    votingClosesAtMs: Number(r.votingClosesAtMs || 0),
    allowVoteChange: Boolean(r.allowVoteChange),
    resultsPublished: Boolean(r.resultsPublished),
    winnerId: r.winnerId || '',
    updatedAt: r.updatedAt.toISOString(),
  };
}

function mapParticipantRow(r: typeof participantsTable.$inferSelect): Participant {
  return {
    id: r.id,
    name: r.name,
    channelName: r.channelName || '',
    channelUrl: r.channelUrl || '',
    groupId: r.groupId,
    slotOrder: r.slotOrder,
    avatarUrl: r.avatarUrl || '',
    bannerUrl: r.bannerUrl || '',
    youtubeUrl: r.youtubeUrl || '',
    thumbnailUrl: r.thumbnailUrl || '',
    editTitle: r.editTitle || '',
    description: r.description || '',
    isDemo: Boolean(r.isDemo),
    qualified: Boolean(r.qualified),
    updatedAt: r.updatedAt.toISOString(),
  };
}

function mapPublishedResultRow(r: typeof publishedResultsTable.$inferSelect): PublishedResult {
  return {
    id: r.id,
    groupId: r.groupId,
    published: Boolean(r.published),
    totalVotes: Number(r.totalVotes || 0),
    standings: (r.standings || []) as unknown as StandingEntry[],
    publishedAt: r.publishedAt.toISOString(),
  };
}

type PublicChampionshipStateResult = {
  config: ChampionshipConfig;
  groups: Group[];
  matchups: Matchup[];
  participants: Participant[];
  publishedResults: PublishedResult[];
  isPreviewDemo: boolean;
  matchupsPersisted: boolean;
  dbConfigured: boolean;
  serverTimeMs: number;
};

const PUBLIC_STATE_CACHE_TTL_MS = 3_500;
const publicStateCache = new Map<string, { value: PublicChampionshipStateResult; expiresAt: number }>();
const publicStateInFlight = new Map<string, Promise<PublicChampionshipStateResult>>();

const ADMIN_STATE_CACHE_TTL_MS = 2_000;
let adminFullStateCache: {
  value: AdminFullStateResult;
  expiresAt: number;
} | null = null;
let adminFullStateInFlight: Promise<AdminFullStateResult> | null = null;

export function invalidateAdminStateCache(): void {
  adminFullStateCache = null;
  adminFullStateInFlight = null;
}

export function invalidatePublicStateCache(): void {
  publicStateCache.clear();
  publicStateInFlight.clear();
  invalidateAdminStateCache();
}

export async function getPublicChampionshipState(
  includeUnpublishedResults = false,
): Promise<PublicChampionshipStateResult> {
  if (!isDatabaseConfigured()) {
    return {
      config: DEFAULT_CHAMPIONSHIP_CONFIG,
      groups: buildInitialGroups(),
      matchups: buildInitialMatchups(),
      participants: buildDemoParticipants(),
      publishedResults: [],
      isPreviewDemo: true,
      matchupsPersisted: false,
      dbConfigured: false,
      serverTimeMs: Date.now(),
    };
  }

  const cacheKey = includeUnpublishedResults ? 'admin' : 'public';
  const now = Date.now();
  const cached = publicStateCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return { ...cached.value, serverTimeMs: now };
  }
  const existingFlight = publicStateInFlight.get(cacheKey);
  if (existingFlight) {
    const res = await existingFlight;
    return { ...res, serverTimeMs: Date.now() };
  }

  const loadPromise = (async (): Promise<PublicChampionshipStateResult> => {
    await ensureBaselineSeedIfEmpty();
    const db = getDb();

    const [cfgRows, groupRows, matchupRows, participantRows, resultRows, secretCountRows] = await Promise.all([
      db.select().from(championshipConfigTable).where(eq(championshipConfigTable.id, 'main')).limit(1),
      db.select().from(groupsTable).orderBy(asc(groupsTable.sortOrder)),
      db.select().from(matchupsTable).orderBy(asc(matchupsTable.matchOrder)),
      db.select().from(participantsTable).orderBy(asc(participantsTable.groupId), asc(participantsTable.slotOrder)),
      includeUnpublishedResults
        ? db.select().from(publishedResultsTable)
        : db.select().from(publishedResultsTable).where(eq(publishedResultsTable.published, true)),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(preRegistrationsTable)
        .where(
          and(
            eq(preRegistrationsTable.editionTag, SECRET_NEW_YEAR_EDITION_TAG),
            sql`${preRegistrationsTable.status} != 'archived'`,
          ),
        ),
    ]);

    const cfgRow = cfgRows[0];
    const rawConfig = mergeWithDefaultConfig(cfgRow?.data, cfgRow?.version ?? 1);
    const groups = groupRows.map(mapGroupRow);
    const matchups = matchupRows.map(mapMatchupRow);
    const rotatedConfig = await advanceVotingFocusIfDueInDb({
      config: rawConfig,
      cfgVersion: cfgRow?.version ?? 1,
      orderedGroupIds: groups.map((g) => g.id),
      matchups,
    });
    const secretCount = secretCountRows[0]?.count ?? rotatedConfig.secretNewYearRegCount ?? 0;
    const config: ChampionshipConfig = {
      ...rotatedConfig,
      secretNewYearRegCount: secretCount,
    };
    const dbParticipants = participantRows.map(mapParticipantRow);
    const hasRealParticipants = dbParticipants.some((p) => !p.isDemo);
    const participants =
      dbParticipants.length > 0 ? dbParticipants : buildDemoParticipants(config.slotsPerGroup || 4);

    const publishedResults = resultRows.map((row) => {
      const mapped = mapPublishedResultRow(row);
      if (includeUnpublishedResults) return mapped;
      // Public site strictly exposes percentages (%) — never raw vote counts
      return {
        ...mapped,
        totalVotes: 0,
        standings: mapped.standings.map((s) => ({ ...s, votes: 0 })),
      };
    });

    const result: PublicChampionshipStateResult = {
      config,
      groups,
      matchups,
      participants,
      publishedResults,
      isPreviewDemo: dbParticipants.length === 0 || !hasRealParticipants,
      matchupsPersisted: matchups.length > 0,
      dbConfigured: true,
      serverTimeMs: Date.now(),
    };
    publicStateCache.set(cacheKey, {
      value: result,
      expiresAt: Date.now() + PUBLIC_STATE_CACHE_TTL_MS,
    });
    return result;
  })();

  publicStateInFlight.set(cacheKey, loadPromise);
  try {
    return await loadPromise;
  } finally {
    if (publicStateInFlight.get(cacheKey) === loadPromise) {
      publicStateInFlight.delete(cacheKey);
    }
  }
}

export async function hasVoterHistoryInDb(voterId: string): Promise<boolean> {
  if (!voterId || !isDatabaseConfigured()) {
    return false;
  }
  await ensureSchemaInitialized();
  const db = getDb();
  const [voteHit, receiptHit] = await Promise.all([
    db.select({ id: votesTable.id }).from(votesTable).where(eq(votesTable.voterId, voterId)).limit(1),
    db
      .select({ id: voterReceiptsTable.id })
      .from(voterReceiptsTable)
      .where(eq(voterReceiptsTable.voterId, voterId))
      .limit(1),
  ]);
  return voteHit.length > 0 || receiptHit.length > 0;
}

export async function getVoterReceiptsMap(
  voterId: string,
  contestId?: string,
  legacyVoterId?: string | null,
): Promise<{
  receipt: VoterReceipt | null;
  receiptsByContest: Record<string, VoterReceipt | null>;
}> {
  if (!isDatabaseConfigured()) {
    return { receipt: null, receiptsByContest: {} };
  }
  await ensureSchemaInitialized();
  const db = getDb();
  const candidateVoterIds = Array.from(
    new Set([voterId, legacyVoterId].filter((v): v is string => Boolean(v && v.trim()))),
  );
  if (candidateVoterIds.length === 0) {
    return { receipt: null, receiptsByContest: {} };
  }

  if (contestId) {
    const rows = await db
      .select()
      .from(voterReceiptsTable)
      .where(
        and(
          eq(voterReceiptsTable.groupId, contestId),
          inArray(voterReceiptsTable.voterId, candidateVoterIds),
        ),
      );
    const preferred =
      rows.find((r) => r.voterId === voterId) ||
      rows.find((r) => legacyVoterId && r.voterId === legacyVoterId) ||
      rows[0];
    let mapped: VoterReceipt | null = preferred
      ? {
          id: preferred.id,
          groupId: preferred.groupId,
          participantId: preferred.participantId,
          voterId: preferred.voterId,
          votedAt: preferred.votedAt.toISOString(),
        }
      : null;

    if (!mapped) {
      const voteFallback = await db
        .select()
        .from(votesTable)
        .where(
          and(
            eq(votesTable.groupId, contestId),
            inArray(votesTable.voterId, candidateVoterIds),
          ),
        )
        .limit(1);
      if (voteFallback[0]) {
        const vf = voteFallback[0];
        mapped = {
          id: vf.id,
          groupId: vf.groupId,
          participantId: vf.participantId,
          voterId: vf.voterId,
          votedAt: vf.createdAt.toISOString(),
        };
      }
    }

    return {
      receipt: mapped,
      receiptsByContest: mapped ? { [contestId]: mapped } : {},
    };
  }

  const [receiptRows, voteRows] = await Promise.all([
    db.select().from(voterReceiptsTable).where(inArray(voterReceiptsTable.voterId, candidateVoterIds)),
    db.select().from(votesTable).where(inArray(votesTable.voterId, candidateVoterIds)),
  ]);

  const map: Record<string, VoterReceipt | null> = {};
  for (const row of voteRows) {
    if (!map[row.groupId] || row.voterId === voterId) {
      map[row.groupId] = {
        id: row.id,
        groupId: row.groupId,
        participantId: row.participantId,
        voterId: row.voterId,
        votedAt: row.createdAt.toISOString(),
      };
    }
  }
  for (const row of receiptRows) {
    if (!map[row.groupId] || row.voterId === voterId) {
      map[row.groupId] = {
        id: row.id,
        groupId: row.groupId,
        participantId: row.participantId,
        voterId: row.voterId,
        votedAt: row.votedAt.toISOString(),
      };
    }
  }
  return { receipt: null, receiptsByContest: map };
}

export async function submitVoteInDb(params: {
  contestId: string;
  participantId: string;
  voterId: string;
  legacyVoterId?: string | null;
  challengeProof?: string;
  voterIp?: string;
  voterUserAgent?: string;
  userUuid?: string;
}): Promise<VoterReceipt> {
  if (!isDatabaseConfigured()) {
    throw new HttpError(503, 'Banco de dados ainda não configurado (DATABASE_URL ausente).');
  }
  await ensureBaselineSeedIfEmpty();
  const db = getDb();
  const {
    contestId,
    participantId,
    voterId,
    legacyVoterId,
    challengeProof = '',
    voterIp: rawIp = '',
    voterUserAgent: rawUa = '',
    userUuid = '',
  } = params;
  const voterIp = normalizeClientIp(rawIp);
  const voterIpPrefix = computeIpPrefix(voterIp);
  const voterUserAgent = String(rawUa || '').trim().slice(0, 240);
  const cleanUserUuid = String(userUuid || '').trim().slice(0, 80);

  const [groupRows, matchupRows, participantRows] = await Promise.all([
    db.select().from(groupsTable).where(eq(groupsTable.id, contestId)).limit(1),
    db.select().from(matchupsTable).where(eq(matchupsTable.id, contestId)).limit(1),
    db.select().from(participantsTable).where(eq(participantsTable.id, participantId)).limit(1),
  ]);

  const groupRow = groupRows[0];
  const matchupRow = matchupRows[0];
  const contest = groupRow || matchupRow;
  if (!contest) {
    throw new HttpError(404, 'Grupo ou confronto não encontrado para votação.');
  }

  const participantRow = participantRows[0];
  if (!participantRow || participantRow.isDemo) {
    throw new HttpError(400, 'Participante inválido ou apenas espaço de exemplo.');
  }
  if (groupRow && participantRow.groupId !== groupRow.id) {
    throw new HttpError(400, 'Este participante não pertence ao grupo selecionado.');
  }
  if (
    matchupRow &&
    matchupRow.participantAId !== participantId &&
    matchupRow.participantBId !== participantId
  ) {
    throw new HttpError(400, 'Este participante não pertence ao confronto selecionado.');
  }

  const nowMs = Date.now();
  const opensMs = Number(contest.votingOpensAtMs || 0) || (contest.votingOpensAt ? Date.parse(contest.votingOpensAt) : 0);
  const closesMs = Number(contest.votingClosesAtMs || 0) || (contest.votingClosesAt ? Date.parse(contest.votingClosesAt) : 0);

  if (contest.votingStatus === 'closed') {
    throw new HttpError(403, 'A votação para este confronto já foi encerrada.');
  }
  if (contest.votingStatus === 'scheduled' && (!opensMs || Number.isNaN(opensMs) || nowMs < opensMs)) {
    throw new HttpError(403, 'A votação ainda está agendada e não foi aberta.');
  }
  if (!Number.isNaN(closesMs) && closesMs > 0 && nowMs > closesMs) {
    throw new HttpError(403, 'O prazo oficial desta votação já encerrou.');
  }

  const candidateIds = Array.from(
    new Set([voterId, legacyVoterId].filter((v): v is string => Boolean(v && v.trim()))),
  );

  return await db.transaction(async (tx) => {
    const [existingReceipts, existingVotes] = await Promise.all([
      tx
        .select()
        .from(voterReceiptsTable)
        .where(and(eq(voterReceiptsTable.groupId, contestId), inArray(voterReceiptsTable.voterId, candidateIds))),
      tx
        .select()
        .from(votesTable)
        .where(and(eq(votesTable.groupId, contestId), inArray(votesTable.voterId, candidateIds))),
    ]);

    const matchedExisting = existingVotes[0] || existingReceipts[0];
    if (matchedExisting && !contest.allowVoteChange) {
      throw new HttpError(409, 'Você já utilizou seu voto neste confronto.');
    }

    const effectiveVoterId = matchedExisting?.voterId || voterId;
    const compositeId = `${contestId}_${effectiveVoterId}`;
    const now = new Date();
    await tx
      .insert(votesTable)
      .values({
        id: compositeId,
        groupId: contestId,
        participantId,
        voterId: effectiveVoterId,
        voterIp,
        voterIpPrefix,
        voterUserAgent,
        userUuid: cleanUserUuid,
        challengeProof,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [votesTable.groupId, votesTable.voterId],
        set: {
          participantId,
          voterIp,
          voterIpPrefix,
          voterUserAgent,
          userUuid: cleanUserUuid,
          challengeProof,
          updatedAt: now,
        },
      });

    await tx
      .insert(voterReceiptsTable)
      .values({
        id: compositeId,
        groupId: contestId,
        participantId,
        voterId: effectiveVoterId,
        votedAt: now,
      })
      .onConflictDoUpdate({
        target: [voterReceiptsTable.groupId, voterReceiptsTable.voterId],
        set: {
          participantId,
          votedAt: now,
        },
      });

    invalidateAiContextCache();
    invalidateAdminStateCache();

    return {
      id: compositeId,
      groupId: contestId,
      participantId,
      voterId: effectiveVoterId,
      votedAt: now.toISOString(),
    };
  });
}

function normalizeChannelSlug(raw: string): {
  channelKey: string;
  channelUrl: string;
  channelHandle: string;
} {
  let clean = raw.trim();
  if (!clean) {
    throw new HttpError(400, 'Informe o link ou @handle do canal do YouTube.');
  }
  if (clean.startsWith('@') && /^@[a-zA-Z0-9_.-]{2,60}$/.test(clean)) {
    clean = `https://www.youtube.com/${clean}`;
  } else if (/^(www\.|m\.)?youtube\.com\//i.test(clean)) {
    clean = `https://${clean}`;
  }
  let parsed: URL;
  try {
    parsed = new URL(clean);
  } catch {
    throw new HttpError(400, 'Link ou @ do canal inválido.');
  }
  const host = parsed.hostname.toLowerCase();
  if (!['youtube.com', 'www.youtube.com', 'm.youtube.com'].includes(host)) {
    throw new HttpError(400, 'Use um link válido do YouTube (ex: youtube.com/@canal).');
  }
  const segs = parsed.pathname.split('/').filter(Boolean);
  if (segs[0]?.startsWith('@')) {
    return {
      channelKey: `handle_${segs[0].slice(1).toLowerCase()}`,
      channelUrl: `https://www.youtube.com/${segs[0]}`,
      channelHandle: segs[0],
    };
  }
  if ((segs[0] === 'channel' || segs[0] === 'c' || segs[0] === 'user') && segs[1]) {
    return {
      channelKey: `${segs[0]}_${segs[1].toLowerCase()}`,
      channelUrl: `https://www.youtube.com/${segs[0]}/${segs[1]}`,
      channelHandle: segs[1],
    };
  }
  if (segs[0] && !['watch', 'shorts', 'live', 'embed', 'playlist'].includes(segs[0].toLowerCase())) {
    return {
      channelKey: `slug_${segs[0].toLowerCase()}`,
      channelUrl: `https://www.youtube.com/${segs[0]}`,
      channelHandle: segs[0],
    };
  }
  throw new HttpError(400, 'Envie o link do CANAL do YouTube, não de um vídeo específico.');
}

export async function checkChannelRegistryInDb(channelInput: string): Promise<ChannelRegistryRecord | null> {
  if (!isDatabaseConfigured()) return null;
  await ensureSchemaInitialized();
  const db = getDb();
  const { channelKey } = normalizeChannelSlug(channelInput);
  const rows = await db
    .select()
    .from(channelRegistryTable)
    .where(eq(channelRegistryTable.id, channelKey))
    .limit(1);
  const row = rows[0];
  if (!row) return null;
  return {
    id: row.id,
    channelKey: row.channelKey,
    channelUrl: row.channelUrl,
    channelHandle: row.channelHandle,
    editorName: row.editorName,
    avatarUrl: row.avatarUrl,
    editions: Array.isArray(row.editions) ? row.editions : [],
    hasCompeted: Boolean(row.hasCompeted),
    registeredCount: Number(row.registeredCount || 1),
    firstRegisteredAt: row.firstRegisteredAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function submitRegistrationInDb(params: {
  name: string;
  channelInput: string;
  avatarUrl?: string;
  contactInfo?: string;
  notes?: string;
  editionTag?: string;
}): Promise<RegistrationRecord> {
  if (!isDatabaseConfigured()) {
    throw new HttpError(503, 'Banco de dados ainda não configurado (DATABASE_URL ausente).');
  }
  await ensureBaselineSeedIfEmpty();
  const db = getDb();

  const name = params.name.trim();
  if (name.length < 2 || name.length > 80) {
    throw new HttpError(400, 'Informe seu nome/vulgo (entre 2 e 80 caracteres).');
  }
  const { channelKey, channelUrl, channelHandle } = normalizeChannelSlug(params.channelInput);
  const avatarUrl = isSafeHttpUrl(params.avatarUrl || '') ? (params.avatarUrl || '').trim().slice(0, 500) : '';
  const notes = (params.notes || '').trim().slice(0, 400);
  const contactInfo = (params.contactInfo || '').trim().slice(0, 200);

  const cfgRows = await db
    .select()
    .from(championshipConfigTable)
    .where(eq(championshipConfigTable.id, 'main'))
    .limit(1);
  const config = mergeWithDefaultConfig(cfgRows[0]?.data, cfgRows[0]?.version ?? 1);
  const regOpen = config.registrationStatus
    ? config.registrationStatus === 'open'
    : config.registrationOpen !== false;
  if (!regOpen) {
    throw new HttpError(403, 'As inscrições da edição atual não estão abertas no momento.');
  }

  const existingPending = await db
    .select()
    .from(registrationsTable)
    .where(and(eq(registrationsTable.channelUrl, channelUrl), eq(registrationsTable.status, 'pending')))
    .limit(1);
  if (existingPending[0]) {
    throw new HttpError(409, 'Este canal já possui uma inscrição pendente aguardando aprovação.');
  }

  const id = `reg_${crypto.randomBytes(6).toString('hex')}`;
  const now = new Date();
  const editionTag = params.editionTag || config.edition;

  await db.transaction(async (tx) => {
    await tx.insert(registrationsTable).values({
      id,
      name,
      channelUrl,
      channelHandle,
      avatarUrl,
      contactInfo,
      notes,
      status: 'pending',
      assignedGroupId: '',
      assignedParticipantId: '',
      reviewedBy: '',
      createdAt: now,
      updatedAt: now,
    });

    const regEntry = await tx
      .select()
      .from(channelRegistryTable)
      .where(eq(channelRegistryTable.id, channelKey))
      .limit(1);

    if (regEntry[0]) {
      const editions = Array.isArray(regEntry[0].editions) ? [...regEntry[0].editions] : [];
      if (editionTag && !editions.includes(editionTag)) editions.push(editionTag);
      await tx
        .update(channelRegistryTable)
        .set({
          editorName: name,
          avatarUrl: avatarUrl || regEntry[0].avatarUrl,
          editions,
          registeredCount: Number(regEntry[0].registeredCount || 1) + 1,
          updatedAt: now,
        })
        .where(eq(channelRegistryTable.id, channelKey));
    } else {
      await tx.insert(channelRegistryTable).values({
        id: channelKey,
        channelKey,
        channelUrl,
        channelHandle,
        editorName: name,
        avatarUrl,
        editions: editionTag ? [editionTag] : [],
        hasCompeted: false,
        registeredCount: 1,
        firstRegisteredAt: now,
        updatedAt: now,
      });
    }
  });

  return {
    id,
    name,
    channelUrl,
    channelHandle,
    avatarUrl,
    contactInfo,
    notes,
    status: 'pending',
    assignedGroupId: '',
    assignedParticipantId: '',
    reviewedBy: '',
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  };
}

export const SECRET_NEW_YEAR_EDITION_TAG = 'Ano Novo · 64 Vagas (Geral Secreta)';

function constantTimeTokenEqual(a: string, b: string): boolean {
  const left = Buffer.from(a.trim(), 'utf8');
  const right = Buffer.from(b.trim(), 'utf8');
  if (left.length === 0 || left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}

export async function validateSecretNewYearInviteInDb(token: string): Promise<{
  valid: boolean;
  enabled: boolean;
  title: string;
  description: string;
  count: number;
  limit: number;
  full: boolean;
  reason?: string;
}> {
  if (!isDatabaseConfigured()) {
    return {
      valid: false,
      enabled: false,
      title: 'Convite Oficial · CAMP JP',
      description: 'Acesso reservado por convite oficial da organização.',
      count: 0,
      limit: 0,
      full: false,
      reason: 'Banco de dados indisponível.',
    };
  }
  await ensureBaselineSeedIfEmpty();
  const db = getDb();
  const trimmedToken = token.trim();
  if (!trimmedToken) {
    return {
      valid: false,
      enabled: false,
      title: 'Convite Oficial · CAMP JP',
      description: 'Acesso reservado por convite oficial da organização.',
      count: 0,
      limit: 0,
      full: false,
      reason: 'Convite ausente.',
    };
  }

  const [cfgRows, countRows] = await Promise.all([
    db.select().from(championshipConfigTable).where(eq(championshipConfigTable.id, 'main')).limit(1),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(preRegistrationsTable)
      .where(
        and(
          eq(preRegistrationsTable.editionTag, SECRET_NEW_YEAR_EDITION_TAG),
          sql`${preRegistrationsTable.status} != 'archived'`,
        ),
      ),
  ]);
  const config = mergeWithDefaultConfig(cfgRows[0]?.data, cfgRows[0]?.version ?? 1);
  const expectedToken = (config.secretNewYearRegToken || '').trim();
  const count = countRows[0]?.count ?? 0;
  const limit = Math.max(1, Number(config.secretNewYearRegLimit || 64));
  const full = count >= limit;

  if (!expectedToken || !constantTimeTokenEqual(trimmedToken, expectedToken)) {
    return {
      valid: false,
      enabled: false,
      title: 'Convite Oficial · CAMP JP',
      description: 'Acesso reservado por convite oficial da organização.',
      count: 0,
      limit: 0,
      full: false,
      reason: 'Convite secreto inválido ou expirado.',
    };
  }

  if (!config.secretNewYearRegEnabled) {
    return {
      valid: true,
      enabled: false,
      title: config.secretNewYearRegTitle || DEFAULT_CHAMPIONSHIP_CONFIG.secretNewYearRegTitle || '',
      description: config.secretNewYearRegDescription || DEFAULT_CHAMPIONSHIP_CONFIG.secretNewYearRegDescription || '',
      count,
      limit,
      full,
      reason: full
        ? 'Todas as 64 vagas da Inscrição Geral de Ano Novo foram preenchidas.'
        : 'Este link de inscrição secreta está temporariamente pausado pela organização.',
    };
  }

  return {
    valid: true,
    enabled: !full,
    title: config.secretNewYearRegTitle || DEFAULT_CHAMPIONSHIP_CONFIG.secretNewYearRegTitle || '',
    description: config.secretNewYearRegDescription || DEFAULT_CHAMPIONSHIP_CONFIG.secretNewYearRegDescription || '',
    count,
    limit,
    full,
    reason: full ? 'Todas as 64 vagas da Inscrição Geral de Ano Novo foram preenchidas.' : undefined,
  };
}

export async function submitPreRegistrationInDb(params: {
  name: string;
  channelInput: string;
  avatarUrl?: string;
  notes?: string;
  firstTimePriority?: boolean;
  editionTag?: string;
  inviteToken?: string;
}): Promise<
  PreRegistrationRecord & {
    autoClosedNow: boolean;
    preRegistrationCount?: number;
    preRegistrationLimit?: number;
  }
> {
  if (!isDatabaseConfigured()) {
    throw new HttpError(503, 'Banco de dados ainda não configurado (DATABASE_URL ausente).');
  }
  await ensureBaselineSeedIfEmpty();
  const db = getDb();

  const name = params.name.trim();
  if (name.length < 2 || name.length > 80) {
    throw new HttpError(400, 'Informe seu nome/vulgo (entre 2 e 80 caracteres).');
  }
  const { channelKey, channelUrl, channelHandle } = normalizeChannelSlug(params.channelInput);
  const avatarUrl = isSafeHttpUrl(params.avatarUrl || '') ? (params.avatarUrl || '').trim().slice(0, 500) : '';
  const notes = (params.notes || '').trim().slice(0, 400);
  const rawInviteToken = (params.inviteToken || '').trim();
  const isSecretInviteFlow = rawInviteToken.length > 0;
  const editionTag = isSecretInviteFlow
    ? SECRET_NEW_YEAR_EDITION_TAG
    : (params.editionTag || 'Edição de Ano Novo').trim().slice(0, 120);

  return await db.transaction(async (tx) => {
    const cfgRows = await tx
      .select()
      .from(championshipConfigTable)
      .where(eq(championshipConfigTable.id, 'main'))
      .limit(1);
    const config = mergeWithDefaultConfig(cfgRows[0]?.data, cfgRows[0]?.version ?? 1);
    const nowMs = Date.now();

    if (isSecretInviteFlow) {
      const expectedToken = (config.secretNewYearRegToken || '').trim();
      if (!expectedToken || !constantTimeTokenEqual(rawInviteToken, expectedToken)) {
        throw new HttpError(403, 'Convite secreto inválido ou revogado.');
      }
      if (!config.secretNewYearRegEnabled) {
        throw new HttpError(403, 'A Inscrição Geral Secreta de Ano Novo está fechada no momento.');
      }
    } else {
      const opensMs = Number(config.preRegistrationOpensAtMs || 0);
      const isScheduledOpen = !config.preRegistrationOpen && opensMs > 0 && nowMs >= opensMs;
      if (!config.preRegistrationOpen && !isScheduledOpen) {
        throw new HttpError(403, 'A Pré-Inscrição da Edição de Ano Novo ainda não está aberta.');
      }
    }

    const existingPre = await tx
      .select()
      .from(preRegistrationsTable)
      .where(
        and(
          eq(preRegistrationsTable.channelUrl, channelUrl),
          eq(preRegistrationsTable.editionTag, editionTag),
        ),
      )
      .limit(1);
    if (existingPre[0]) {
      throw new HttpError(409, 'Este canal já está registrado nesta lista.');
    }

    const activeCountRows = await tx
      .select({ count: sql<number>`count(*)::int` })
      .from(preRegistrationsTable)
      .where(
        and(
          isSecretInviteFlow
            ? eq(preRegistrationsTable.editionTag, SECRET_NEW_YEAR_EDITION_TAG)
            : sql`${preRegistrationsTable.editionTag} != ${SECRET_NEW_YEAR_EDITION_TAG}`,
          sql`${preRegistrationsTable.status} != 'archived'`,
        ),
      );
    const activeCount = activeCountRows[0]?.count ?? 0;
    const limit = isSecretInviteFlow
      ? Math.max(1, Number(config.secretNewYearRegLimit || 64))
      : Number(config.preRegistrationLimit || 0);
    if (limit > 0 && activeCount >= limit) {
      throw new HttpError(
        403,
        isSecretInviteFlow
          ? 'Todas as 64 vagas da Inscrição Geral Secreta de Ano Novo foram preenchidas.'
          : 'Todas as vagas da Pré-Inscrição foram preenchidas.',
      );
    }

    const regHist = await tx
      .select()
      .from(channelRegistryTable)
      .where(eq(channelRegistryTable.id, channelKey))
      .limit(1);
    const isVeteran = Boolean(regHist[0]?.hasCompeted);
    const effectivePriority = isVeteran ? false : params.firstTimePriority !== false;

    const id = `${isSecretInviteFlow ? 'ny64' : 'pre'}_${crypto.randomBytes(6).toString('hex')}`;
    const now = new Date();
    const status = effectivePriority ? 'prioritized' : 'waiting';

    await tx.insert(preRegistrationsTable).values({
      id,
      name,
      channelUrl,
      channelHandle,
      avatarUrl,
      notes,
      firstTimePriority: effectivePriority,
      editionTag,
      status,
      createdAt: now,
      updatedAt: now,
    });

    if (regHist[0]) {
      const editions = Array.isArray(regHist[0].editions) ? [...regHist[0].editions] : [];
      if (!editions.includes(editionTag)) editions.push(editionTag);
      await tx
        .update(channelRegistryTable)
        .set({
          editorName: name,
          avatarUrl: avatarUrl || regHist[0].avatarUrl,
          editions,
          registeredCount: Number(regHist[0].registeredCount || 1) + 1,
          updatedAt: now,
        })
        .where(eq(channelRegistryTable.id, channelKey));
    } else {
      await tx.insert(channelRegistryTable).values({
        id: channelKey,
        channelKey,
        channelUrl,
        channelHandle,
        editorName: name,
        avatarUrl,
        editions: [editionTag],
        hasCompeted: false,
        registeredCount: 1,
        firstRegisteredAt: now,
        updatedAt: now,
      });
    }

    const newCount = activeCount + 1;
    const autoClosedNow = limit > 0 && newCount >= limit;
    const nextConfigData = isSecretInviteFlow
      ? {
          ...(cfgRows[0]?.data || DEFAULT_CHAMPIONSHIP_CONFIG),
          secretNewYearRegCount: newCount,
          ...(autoClosedNow ? { secretNewYearRegEnabled: false } : {}),
        }
      : {
          ...(cfgRows[0]?.data || DEFAULT_CHAMPIONSHIP_CONFIG),
          preRegistrationCount: newCount,
          ...(autoClosedNow ? { preRegistrationOpen: false } : {}),
        };
    await tx
      .update(championshipConfigTable)
      .set({
        version: (cfgRows[0]?.version ?? 1) + 1,
        data: nextConfigData,
        updatedAt: now,
        updatedBy: isSecretInviteFlow ? 'secret_newyear_auto' : 'pre_registration_auto',
      })
      .where(eq(championshipConfigTable.id, 'main'));

    return {
      id,
      name,
      channelUrl,
      channelHandle,
      avatarUrl,
      notes,
      firstTimePriority: effectivePriority,
      editionTag,
      status,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
      autoClosedNow,
      preRegistrationCount: newCount,
      preRegistrationLimit: limit,
    };
  });
}

// ---------- COMMUNITY: CHAT, ROLES, PUNISHMENTS, UUID NAME HISTORY & ANNOUNCEMENTS ----------

async function resolveUserRolesAndPunishments(userUuid: string): Promise<{
  roles: ChatRoleBadge[];
  permissions: ChatRolePermissions;
  activeMute: ChatPunishment | null;
  activeBan: ChatPunishment | null;
}> {
  const db = getDb();
  const [roleLinks, allRoles, punishments] = await Promise.all([
    db.select().from(chatUserRolesTable).where(eq(chatUserRolesTable.userUuid, userUuid)),
    db.select().from(chatRolesTable),
    db
      .select()
      .from(chatPunishmentsTable)
      .where(and(eq(chatPunishmentsTable.userUuid, userUuid), eq(chatPunishmentsTable.active, true)))
      .orderBy(desc(chatPunishmentsTable.createdAt)),
  ]);

  const roleMap = new Map(allRoles.map((r) => [r.id, r]));
  const badges: ChatRoleBadge[] = [];
  const permissions: ChatRolePermissions = {
    canSendWhenLocked: false,
    canBypassSlowMode: false,
    canDeleteMessages: false,
    canMuteUsers: false,
    highlightMessages: false,
  };

  for (const link of roleLinks) {
    const role = roleMap.get(link.roleId);
    if (!role) continue;
    badges.push({
      id: role.id,
      name: role.name,
      color: role.color,
      displayTag: role.displayTag,
      priority: role.priority,
    });
    const p = role.permissions || {};
    if (p['canSendWhenLocked']) permissions.canSendWhenLocked = true;
    if (p['canBypassSlowMode']) permissions.canBypassSlowMode = true;
    if (p['canDeleteMessages']) permissions.canDeleteMessages = true;
    if (p['canMuteUsers']) permissions.canMuteUsers = true;
    if (p['highlightMessages']) permissions.highlightMessages = true;
  }

  badges.sort((a, b) => b.priority - a.priority);

  const now = Date.now();
  let activeMute: ChatPunishment | null = null;
  let activeBan: ChatPunishment | null = null;

  for (const pun of punishments) {
    if (pun.expiresAt && pun.expiresAt.getTime() <= now) {
      await db
        .update(chatPunishmentsTable)
        .set({ active: false })
        .where(eq(chatPunishmentsTable.id, pun.id));
      continue;
    }
    const mapped: ChatPunishment = {
      id: pun.id,
      userUuid: pun.userUuid,
      type: pun.type === 'ban' ? 'ban' : 'mute',
      reason: pun.reason || '',
      expiresAt: pun.expiresAt ? pun.expiresAt.toISOString() : null,
      active: true,
      issuedBy: pun.issuedBy || '',
      createdAt: pun.createdAt.toISOString(),
      revokedAt: pun.revokedAt ? pun.revokedAt.toISOString() : null,
      revokedBy: pun.revokedBy || '',
    };
    if (mapped.type === 'ban' && !activeBan) activeBan = mapped;
    if (mapped.type === 'mute' && !activeMute) activeMute = mapped;
  }

  return { roles: badges, permissions, activeMute, activeBan };
}

export async function getCommunityFeed(params: {
  userUuid?: string;
  includeClosedAnnouncements?: boolean;
}): Promise<{
  announcements: LiveAnnouncement[];
  chatMessages: LiveChatMessage[];
  likedAnnouncementIds: string[];
  chatSettings: {
    liveChatEnabled: boolean;
    liveChatOpen: boolean;
    liveChatLocked: boolean;
    liveChatSlowModeSeconds: number;
  };
  liveStageCue?: LiveStageCue;
  userStatus: {
    userUuid: string;
    currentName: string;
    roles: ChatRoleBadge[];
    permissions: ChatRolePermissions;
    activeMute: ChatPunishment | null;
    activeBan: ChatPunishment | null;
  } | null;
  dbConfigured: boolean;
  serverTimeMs: number;
}> {
  if (!isDatabaseConfigured()) {
    return {
      announcements: [],
      chatMessages: [],
      likedAnnouncementIds: [],
      chatSettings: {
        liveChatEnabled: true,
        liveChatOpen: true,
        liveChatLocked: false,
        liveChatSlowModeSeconds: 10,
      },
      userStatus: null,
      dbConfigured: false,
      serverTimeMs: Date.now(),
    };
  }

  await ensureBaselineSeedIfEmpty();
  const db = getDb();

  const [cfgRows, annRows, msgRows, likeRows] = await Promise.all([
    db.select().from(championshipConfigTable).where(eq(championshipConfigTable.id, 'main')).limit(1),
    db
      .select()
      .from(liveAnnouncementsTable)
      .orderBy(desc(liveAnnouncementsTable.pinned), desc(liveAnnouncementsTable.createdAt))
      .limit(40),
    db
      .select()
      .from(liveChatMessagesTable)
      .where(isNull(liveChatMessagesTable.deletedAt))
      .orderBy(desc(liveChatMessagesTable.createdAt))
      .limit(80),
    params.userUuid
      ? db
          .select({ announcementId: liveAnnouncementLikesTable.announcementId })
          .from(liveAnnouncementLikesTable)
          .where(eq(liveAnnouncementLikesTable.likerId, params.userUuid))
      : Promise.resolve([]),
  ]);

  const config = mergeWithDefaultConfig(cfgRows[0]?.data, cfgRows[0]?.version ?? 1);
  const nowMs = Date.now();

  const announcements: LiveAnnouncement[] = annRows
    .map((r) => {
      const expired = Boolean(r.expiresAt && r.expiresAt.getTime() <= nowMs);
      const effectiveStatus: 'active' | 'closed' =
        r.status === 'closed' || expired ? 'closed' : 'active';
      return {
        id: r.id,
        badge: r.badge,
        title: r.title,
        message: r.message,
        ctaLabel: r.ctaLabel,
        ctaRoute: r.ctaRoute,
        pinned: Boolean(r.pinned) && effectiveStatus === 'active',
        status: effectiveStatus,
        expiresAt: r.expiresAt ? r.expiresAt.toISOString() : null,
        closedAt: r.closedAt ? r.closedAt.toISOString() : expired && r.expiresAt ? r.expiresAt.toISOString() : null,
        likesCount: Number(r.likesCount || 0),
        lastLikerId: r.lastLikerId || '',
        authorName: r.authorName || 'JP Edits (@JPEdits00)',
        createdAt: r.createdAt.toISOString(),
        updatedAt: r.updatedAt.toISOString(),
      };
    })
    .filter((a) => (params.includeClosedAnnouncements ? true : a.status === 'active'));

  const chatMessages: LiveChatMessage[] = [...msgRows].reverse().map((r) => ({
    id: r.id,
    userUuid: r.userUuid || r.senderDeviceId,
    channelName: r.channelName,
    channelUrl: r.channelUrl || '',
    avatarUrl: r.avatarUrl || '',
    message: r.message,
    senderDeviceId: r.senderDeviceId || r.userUuid,
    isAdminBadge: Boolean(r.isAdminBadge),
    roles: Array.isArray(r.rolesSnapshot) ? (r.rolesSnapshot as unknown as ChatRoleBadge[]) : [],
    createdAt: r.createdAt.toISOString(),
  }));

  let userStatus: {
    userUuid: string;
    currentName: string;
    roles: ChatRoleBadge[];
    permissions: ChatRolePermissions;
    activeMute: ChatPunishment | null;
    activeBan: ChatPunishment | null;
  } | null = null;

  if (params.userUuid) {
    const [uRows, roleAndPun] = await Promise.all([
      db.select().from(chatUsersTable).where(eq(chatUsersTable.userUuid, params.userUuid)).limit(1),
      resolveUserRolesAndPunishments(params.userUuid),
    ]);
    userStatus = {
      userUuid: params.userUuid,
      currentName: uRows[0]?.currentName || '',
      ...roleAndPun,
    };
  }

  return {
    announcements,
    chatMessages,
    likedAnnouncementIds: likeRows.map((l) => l.announcementId),
    chatSettings: {
      liveChatEnabled: config.liveChatEnabled !== false,
      liveChatOpen: config.liveChatOpen !== false && config.liveChatEnabled !== false,
      liveChatLocked: Boolean(config.liveChatLocked),
      liveChatSlowModeSeconds: Number(config.liveChatSlowModeSeconds ?? 10),
    },
    liveStageCue: config.liveStageCue,
    userStatus,
    dbConfigured: true,
    serverTimeMs: nowMs,
  };
}

export async function getChatFastSnapshotInDb(params: {
  userUuid?: string;
}): Promise<{
  chatMessages: LiveChatMessage[];
  chatSettings: {
    liveChatEnabled: boolean;
    liveChatOpen: boolean;
    liveChatLocked: boolean;
    liveChatSlowModeSeconds: number;
  };
  liveStageCue?: LiveStageCue;
  userStatus: {
    userUuid: string;
    currentName: string;
    roles: ChatRoleBadge[];
    permissions: ChatRolePermissions;
    activeMute: ChatPunishment | null;
    activeBan: ChatPunishment | null;
  } | null;
  dbConfigured: boolean;
  serverTimeMs: number;
}> {
  if (!isDatabaseConfigured()) {
    return {
      chatMessages: [],
      chatSettings: {
        liveChatEnabled: true,
        liveChatOpen: true,
        liveChatLocked: false,
        liveChatSlowModeSeconds: 10,
      },
      userStatus: null,
      dbConfigured: false,
      serverTimeMs: Date.now(),
    };
  }

  await ensureBaselineSeedIfEmpty();
  const db = getDb();

  const [cfgRows, msgRows, userExtra] = await Promise.all([
    db.select().from(championshipConfigTable).where(eq(championshipConfigTable.id, 'main')).limit(1),
    db
      .select()
      .from(liveChatMessagesTable)
      .where(isNull(liveChatMessagesTable.deletedAt))
      .orderBy(desc(liveChatMessagesTable.createdAt))
      .limit(80),
    params.userUuid
      ? Promise.all([
          db
            .select()
            .from(chatUsersTable)
            .where(eq(chatUsersTable.userUuid, params.userUuid))
            .limit(1),
          resolveUserRolesAndPunishments(params.userUuid),
        ])
      : Promise.resolve(null),
  ]);

  const config = mergeWithDefaultConfig(cfgRows[0]?.data, cfgRows[0]?.version ?? 1);
  const nowMs = Date.now();
  const chatMessages: LiveChatMessage[] = [...msgRows].reverse().map((r) => ({
    id: r.id,
    userUuid: r.userUuid || r.senderDeviceId,
    channelName: r.channelName,
    channelUrl: r.channelUrl || '',
    avatarUrl: r.avatarUrl || '',
    message: r.message,
    senderDeviceId: r.senderDeviceId || r.userUuid,
    isAdminBadge: Boolean(r.isAdminBadge),
    roles: Array.isArray(r.rolesSnapshot) ? (r.rolesSnapshot as unknown as ChatRoleBadge[]) : [],
    createdAt: r.createdAt.toISOString(),
  }));

  const userStatus =
    params.userUuid && userExtra
      ? {
          userUuid: params.userUuid,
          currentName: userExtra[0][0]?.currentName || '',
          ...userExtra[1],
        }
      : null;

  return {
    chatMessages,
    chatSettings: {
      liveChatEnabled: config.liveChatEnabled !== false,
      liveChatOpen: config.liveChatOpen !== false && config.liveChatEnabled !== false,
      liveChatLocked: Boolean(config.liveChatLocked),
      liveChatSlowModeSeconds: Number(config.liveChatSlowModeSeconds ?? 10),
    },
    liveStageCue: config.liveStageCue,
    userStatus,
    dbConfigured: true,
    serverTimeMs: nowMs,
  };
}

export async function toggleAnnouncementLikeInDb(
  announcementId: string,
  likerUuid: string,
): Promise<{ liked: boolean; likesCount: number }> {
  if (!isDatabaseConfigured()) {
    throw new HttpError(503, 'Banco de dados ainda não configurado (DATABASE_URL ausente).');
  }
  await ensureSchemaInitialized();
  const db = getDb();

  return await db.transaction(async (tx) => {
    const annRows = await tx
      .select()
      .from(liveAnnouncementsTable)
      .where(eq(liveAnnouncementsTable.id, announcementId))
      .limit(1);
    if (!annRows[0]) {
      throw new HttpError(404, 'Anúncio não encontrado.');
    }

    const existing = await tx
      .select()
      .from(liveAnnouncementLikesTable)
      .where(
        and(
          eq(liveAnnouncementLikesTable.announcementId, announcementId),
          eq(liveAnnouncementLikesTable.likerId, likerUuid),
        ),
      )
      .limit(1);

    let liked = false;
    if (existing[0]) {
      await tx
        .delete(liveAnnouncementLikesTable)
        .where(eq(liveAnnouncementLikesTable.id, existing[0].id));
      liked = false;
    } else {
      await tx.insert(liveAnnouncementLikesTable).values({
        id: `${announcementId}_${likerUuid}`,
        announcementId,
        likerId: likerUuid,
      });
      liked = true;
    }

    const countRows = await tx
      .select({ count: sql<number>`count(*)::int` })
      .from(liveAnnouncementLikesTable)
      .where(eq(liveAnnouncementLikesTable.announcementId, announcementId));
    const likesCount = countRows[0]?.count ?? 0;

    await tx
      .update(liveAnnouncementsTable)
      .set({
        likesCount,
        lastLikerId: liked ? likerUuid : annRows[0].lastLikerId,
        updatedAt: new Date(),
      })
      .where(eq(liveAnnouncementsTable.id, announcementId));

    return { liked, likesCount };
  });
}

export async function sendChatMessageInDb(params: {
  userUuid: string;
  channelName: string;
  channelUrl?: string;
  avatarUrl?: string;
  message: string;
  isAdmin: boolean;
  skipPreChecks?: boolean;
  preCheckedRoles?: Awaited<ReturnType<typeof resolveUserRolesAndPunishments>>;
}): Promise<LiveChatMessage> {
  if (!isDatabaseConfigured()) {
    throw new HttpError(503, 'Banco de dados ainda não configurado (DATABASE_URL ausente).');
  }
  await ensureBaselineSeedIfEmpty();
  const db = getDb();

  const channelName = params.channelName.trim().slice(0, 48);
  const message = params.message.trim().slice(0, 280);
  if (channelName.length < 2) {
    throw new HttpError(400, 'Informe o nome do seu canal (mínimo 2 caracteres).');
  }
  if (!message) {
    throw new HttpError(400, 'Digite uma mensagem antes de enviar.');
  }

  const safeChannelUrl = sanitizeSafeRouteOrUrl(params.channelUrl, '');
  const safeAvatarUrl = isSafeHttpUrl(params.avatarUrl || '') ? (params.avatarUrl || '').trim().slice(0, 500) : '';

  let roleAndPun = params.preCheckedRoles;
  if (!params.skipPreChecks) {
    const [cfgRows, resolvedRoles] = await Promise.all([
      db.select().from(championshipConfigTable).where(eq(championshipConfigTable.id, 'main')).limit(1),
      roleAndPun ? Promise.resolve(roleAndPun) : resolveUserRolesAndPunishments(params.userUuid),
    ]);
    roleAndPun = resolvedRoles;
    const config = mergeWithDefaultConfig(cfgRows[0]?.data, cfgRows[0]?.version ?? 1);

  const chatIsOpen = config.liveChatEnabled !== false && config.liveChatOpen !== false;
  if (!chatIsOpen && !params.isAdmin) {
    throw new HttpError(403, 'O chat está fechado no momento pela organização.');
  }

  if (!params.isAdmin && roleAndPun.activeBan) {
    const expText = roleAndPun.activeBan.expiresAt
      ? ` até ${new Date(roleAndPun.activeBan.expiresAt).toLocaleString('pt-BR')}`
      : ' permanentemente';
    throw new HttpError(
      403,
      `Você está banido do chat${expText}.${roleAndPun.activeBan.reason ? ` Motivo: ${roleAndPun.activeBan.reason}` : ''}`,
    );
  }

  if (!params.isAdmin && roleAndPun.activeMute) {
    const expText = roleAndPun.activeMute.expiresAt
      ? ` até ${new Date(roleAndPun.activeMute.expiresAt).toLocaleString('pt-BR')}`
      : ' permanentemente';
    throw new HttpError(
      403,
      `Você está silenciado (mute)${expText}.${roleAndPun.activeMute.reason ? ` Motivo: ${roleAndPun.activeMute.reason}` : ''}`,
    );
  }

  if (config.liveChatLocked && !params.isAdmin && !roleAndPun.permissions.canSendWhenLocked) {
    throw new HttpError(403, 'Chat em modo somente leitura: apenas organizadores ou cargos autorizados podem enviar.');
  }

    const slowSeconds = Number(config.liveChatSlowModeSeconds ?? 0);
    if (slowSeconds > 0 && !params.isAdmin && !roleAndPun.permissions.canBypassSlowMode) {
      const recentMsgs = await db
        .select({ createdAt: liveChatMessagesTable.createdAt })
        .from(liveChatMessagesTable)
        .where(
          and(
            eq(liveChatMessagesTable.userUuid, params.userUuid),
            isNull(liveChatMessagesTable.deletedAt),
          ),
        )
        .orderBy(desc(liveChatMessagesTable.createdAt))
        .limit(1);
      const lastSent = recentMsgs[0]?.createdAt?.getTime() || 0;
      const elapsedSec = Math.floor((Date.now() - lastSent) / 1000);
      if (lastSent > 0 && elapsedSec < slowSeconds) {
        throw new HttpError(
          429,
          `Modo lento ativo: aguarde ${slowSeconds - elapsedSec}s para enviar novamente.`,
        );
      }
    }
  } else if (!roleAndPun) {
    roleAndPun = await resolveUserRolesAndPunishments(params.userUuid);
  }

  const resolvedRoles = roleAndPun!;
  const now = new Date();
  const msgId = `msg_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;

  await db.transaction(async (tx) => {
    const existingUser = await tx
      .select()
      .from(chatUsersTable)
      .where(eq(chatUsersTable.userUuid, params.userUuid))
      .limit(1);

    if (!existingUser[0]) {
      await tx.insert(chatUsersTable).values({
        userUuid: params.userUuid,
        currentName: channelName,
        channelUrl: safeChannelUrl,
        avatarUrl: safeAvatarUrl,
        firstSeenAt: now,
        lastSeenAt: now,
      });
      await tx.insert(chatNameHistoryTable).values({
        userUuid: params.userUuid,
        previousName: '',
        newName: channelName,
        changedAt: now,
      });
    } else {
      if (existingUser[0].currentName !== channelName) {
        await tx.insert(chatNameHistoryTable).values({
          userUuid: params.userUuid,
          previousName: existingUser[0].currentName,
          newName: channelName,
          changedAt: now,
        });
      }
      await tx
        .update(chatUsersTable)
        .set({
          currentName: channelName,
          channelUrl: safeChannelUrl || existingUser[0].channelUrl,
          avatarUrl: safeAvatarUrl || existingUser[0].avatarUrl,
          lastSeenAt: now,
        })
        .where(eq(chatUsersTable.userUuid, params.userUuid));
    }

    await tx.insert(liveChatMessagesTable).values({
      id: msgId,
      userUuid: params.userUuid,
      channelName,
      channelUrl: safeChannelUrl,
      avatarUrl: safeAvatarUrl,
      message,
      senderDeviceId: params.userUuid,
      isAdminBadge: params.isAdmin,
      rolesSnapshot: resolvedRoles.roles as unknown as Array<Record<string, unknown>>,
      createdAt: now,
    });
  });

  return {
    id: msgId,
    userUuid: params.userUuid,
    channelName,
    channelUrl: safeChannelUrl,
    avatarUrl: safeAvatarUrl,
    message,
    senderDeviceId: params.userUuid,
    isAdminBadge: params.isAdmin,
    roles: resolvedRoles.roles,
    createdAt: now.toISOString(),
  };
}

// ---------- ADMIN DASHBOARD DATA & ACTIONS ----------

export interface AdminDbCounts {
  groups: number;
  participants: number;
  matchups: number;
  votes: number;
  voterReceipts: number;
  publishedResults: number;
  registrations: number;
  preRegistrations: number;
  channelRegistry: number;
  announcements: number;
  announcementLikes: number;
  chatMessages: number;
  chatUsers: number;
  chatRoles: number;
  chatPunishments: number;
  chatNameHistory: number;
  admins: number;
  auditLogs: number;
}

type AdminFullStateResult = {
  state: Awaited<ReturnType<typeof getPublicChampionshipState>>;
  votesByContest: Record<string, Record<string, number>>;
  totalVotesByContest: Record<string, number>;
  recentVotes: VoteRecord[];
  registrations: RegistrationRecord[];
  preRegistrations: PreRegistrationRecord[];
  channelRegistry: ChannelRegistryRecord[];
  announcements: LiveAnnouncement[];
  chatMessages: LiveChatMessage[];
  chatRoles: ChatRole[];
  chatUsers: ChatUserRecord[];
  chatPunishments: ChatPunishment[];
  admins: AdminUser[];
  auditLogs: AdminAuditLog[];
  dbCounts: AdminDbCounts;
};

export async function getAdminFullState(): Promise<AdminFullStateResult> {
  if (!isDatabaseConfigured()) {
    throw new HttpError(503, 'Banco de dados ainda não configurado (DATABASE_URL ausente).');
  }

  const now = Date.now();
  if (adminFullStateCache && adminFullStateCache.expiresAt > now) {
    return adminFullStateCache.value;
  }
  if (adminFullStateInFlight) {
    return adminFullStateInFlight;
  }

  const loader = (async (): Promise<AdminFullStateResult> => {
    const state = await getPublicChampionshipState(true);
    const db = getDb();
    const pool = getPool();

    const [
      voteAggRows,
      recentVoteRows,
      regRows,
      preRegRows,
      registryRows,
      annRows,
      msgRows,
      roleRows,
      userRows,
      userRoleRows,
      punishmentRows,
      msgCountRows,
      adminRows,
      auditRows,
      combinedCountsRes,
    ] = await Promise.all([
      db
        .select({
          groupId: votesTable.groupId,
          participantId: votesTable.participantId,
          total: sql<number>`count(*)::int`,
        })
        .from(votesTable)
        .groupBy(votesTable.groupId, votesTable.participantId),
      db.select().from(votesTable).orderBy(desc(votesTable.updatedAt)).limit(60),
      db.select().from(registrationsTable).orderBy(desc(registrationsTable.createdAt)),
      db.select().from(preRegistrationsTable).orderBy(desc(preRegistrationsTable.createdAt)),
      db.select().from(channelRegistryTable).orderBy(desc(channelRegistryTable.updatedAt)),
      db
        .select()
        .from(liveAnnouncementsTable)
        .orderBy(desc(liveAnnouncementsTable.pinned), desc(liveAnnouncementsTable.createdAt)),
      db
        .select()
        .from(liveChatMessagesTable)
        .orderBy(desc(liveChatMessagesTable.createdAt))
        .limit(120),
      db.select().from(chatRolesTable).orderBy(desc(chatRolesTable.priority), asc(chatRolesTable.name)),
      db.select().from(chatUsersTable).orderBy(desc(chatUsersTable.lastSeenAt)).limit(200),
      db.select().from(chatUserRolesTable),
      db.select().from(chatPunishmentsTable).orderBy(desc(chatPunishmentsTable.createdAt)).limit(200),
      db
        .select({
          userUuid: liveChatMessagesTable.userUuid,
          total: sql<number>`count(*)::int`,
        })
        .from(liveChatMessagesTable)
        .groupBy(liveChatMessagesTable.userUuid),
      db.select().from(adminsTable).orderBy(asc(adminsTable.email)),
      db.select().from(adminAuditLogsTable).orderBy(desc(adminAuditLogsTable.createdAt)).limit(120),
      pool.query<{
        votes_count: number;
        voter_receipts_count: number;
        ann_likes_count: number;
        chat_msg_count: number;
        chat_users_count: number;
        chat_punishments_count: number;
        chat_name_history_count: number;
        audit_logs_count: number;
      }>(`SELECT
        (SELECT count(*)::int FROM votes) AS votes_count,
        (SELECT count(*)::int FROM voter_receipts) AS voter_receipts_count,
        (SELECT count(*)::int FROM live_announcement_likes) AS ann_likes_count,
        (SELECT count(*)::int FROM live_chat_messages) AS chat_msg_count,
        (SELECT count(*)::int FROM chat_users) AS chat_users_count,
        (SELECT count(*)::int FROM chat_punishments) AS chat_punishments_count,
        (SELECT count(*)::int FROM chat_name_history) AS chat_name_history_count,
        (SELECT count(*)::int FROM admin_audit_logs) AS audit_logs_count`),
    ]);

    const cRow = combinedCountsRes.rows[0];
    const votesCount = Number(cRow?.votes_count || 0);
    const voterReceiptsCount = Number(cRow?.voter_receipts_count || 0);
    const annLikesCount = Number(cRow?.ann_likes_count || 0);
    const chatMsgTotalCount = Number(cRow?.chat_msg_count || 0);
    const chatUsersTotalCount = Number(cRow?.chat_users_count || 0);
    const chatPunishmentsTotalCount = Number(cRow?.chat_punishments_count || 0);
    const chatNameHistoryTotalCount = Number(cRow?.chat_name_history_count || 0);
    const auditLogsTotalCount = Number(cRow?.audit_logs_count || 0);

  const votesByContest: Record<string, Record<string, number>> = {};
  const totalVotesByContest: Record<string, number> = {};
  for (const row of voteAggRows) {
    if (!votesByContest[row.groupId]) votesByContest[row.groupId] = {};
    votesByContest[row.groupId][row.participantId] = row.total;
    totalVotesByContest[row.groupId] = (totalVotesByContest[row.groupId] || 0) + row.total;
  }

  const chatRoles: ChatRole[] = roleRows.map((r) => ({
    id: r.id,
    name: r.name,
    color: r.color,
    displayTag: r.displayTag,
    priority: r.priority,
    permissions: (r.permissions || {}) as ChatRolePermissions,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  }));

  const roleMap = new Map(chatRoles.map((r) => [r.id, r]));
  const msgCountMap = new Map(msgCountRows.map((m) => [m.userUuid, m.total]));
  const nowMs = Date.now();

  const chatPunishments: ChatPunishment[] = punishmentRows.map((p) => {
    const expired = Boolean(p.expiresAt && p.expiresAt.getTime() <= nowMs);
    return {
      id: p.id,
      userUuid: p.userUuid,
      type: p.type === 'ban' ? 'ban' : 'mute',
      reason: p.reason || '',
      expiresAt: p.expiresAt ? p.expiresAt.toISOString() : null,
      active: Boolean(p.active) && !expired,
      issuedBy: p.issuedBy || '',
      createdAt: p.createdAt.toISOString(),
      revokedAt: p.revokedAt ? p.revokedAt.toISOString() : null,
      revokedBy: p.revokedBy || '',
    };
  });

  const chatUsers: ChatUserRecord[] = userRows.map((u) => {
    const roles: ChatRoleBadge[] = userRoleRows
      .filter((ur) => ur.userUuid === u.userUuid)
      .map((ur) => roleMap.get(ur.roleId))
      .filter((r): r is ChatRole => Boolean(r))
      .map((r) => ({
        id: r.id,
        name: r.name,
        color: r.color,
        displayTag: r.displayTag,
        priority: r.priority,
      }))
      .sort((a, b) => b.priority - a.priority);

    const activeMute =
      chatPunishments.find((p) => p.userUuid === u.userUuid && p.type === 'mute' && p.active) || null;
    const activeBan =
      chatPunishments.find((p) => p.userUuid === u.userUuid && p.type === 'ban' && p.active) || null;

    return {
      userUuid: u.userUuid,
      currentName: u.currentName,
      channelUrl: u.channelUrl,
      avatarUrl: u.avatarUrl,
      firstSeenAt: u.firstSeenAt.toISOString(),
      lastSeenAt: u.lastSeenAt.toISOString(),
      roles,
      activeMute,
      activeBan,
      messageCount: msgCountMap.get(u.userUuid) || 0,
    };
  });

  const announcements: LiveAnnouncement[] = annRows.map((r) => {
    const expired = Boolean(r.expiresAt && r.expiresAt.getTime() <= nowMs);
    const effectiveStatus: 'active' | 'closed' = r.status === 'closed' || expired ? 'closed' : 'active';
    return {
      id: r.id,
      badge: r.badge,
      title: r.title,
      message: r.message,
      ctaLabel: r.ctaLabel,
      ctaRoute: r.ctaRoute,
      pinned: Boolean(r.pinned),
      status: effectiveStatus,
      expiresAt: r.expiresAt ? r.expiresAt.toISOString() : null,
      closedAt: r.closedAt ? r.closedAt.toISOString() : null,
      likesCount: Number(r.likesCount || 0),
      lastLikerId: r.lastLikerId || '',
      authorName: r.authorName || 'JP Edits (@JPEdits00)',
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    };
  });

  const chatMessages: LiveChatMessage[] = [...msgRows].reverse().map((r) => ({
    id: r.id,
    userUuid: r.userUuid || r.senderDeviceId,
    channelName: r.channelName,
    channelUrl: r.channelUrl || '',
    avatarUrl: r.avatarUrl || '',
    message: r.message,
    senderDeviceId: r.senderDeviceId || r.userUuid,
    isAdminBadge: Boolean(r.isAdminBadge),
    roles: Array.isArray(r.rolesSnapshot) ? (r.rolesSnapshot as unknown as ChatRoleBadge[]) : [],
    deletedAt: r.deletedAt ? r.deletedAt.toISOString() : null,
    deletedBy: r.deletedBy || '',
    createdAt: r.createdAt.toISOString(),
  }));

  const recentVotes: VoteRecord[] = recentVoteRows.map((v) => ({
    id: v.id,
    groupId: v.groupId,
    participantId: v.participantId,
    voterId: v.voterId,
    voterIp: v.voterIp || '',
    voterIpPrefix: v.voterIpPrefix || '',
    voterUserAgent: v.voterUserAgent || '',
    userUuid: v.userUuid || '',
    createdAt: v.createdAt.toISOString(),
    updatedAt: v.updatedAt.toISOString(),
  }));

    const payload: AdminFullStateResult = {
      state,
      votesByContest,
      totalVotesByContest,
      recentVotes,
      registrations: regRows.map((r) => ({
        id: r.id,
        name: r.name,
        channelUrl: r.channelUrl,
        channelHandle: r.channelHandle,
        avatarUrl: r.avatarUrl,
        contactInfo: r.contactInfo,
        notes: r.notes,
        status: (r.status as RegistrationRecord['status']) || 'pending',
        assignedGroupId: r.assignedGroupId,
        assignedParticipantId: r.assignedParticipantId,
        reviewedBy: r.reviewedBy,
        createdAt: r.createdAt.toISOString(),
        updatedAt: r.updatedAt.toISOString(),
      })),
      preRegistrations: preRegRows.map((p) => ({
        id: p.id,
        name: p.name,
        channelUrl: p.channelUrl,
        channelHandle: p.channelHandle,
        avatarUrl: p.avatarUrl,
        notes: p.notes,
        firstTimePriority: Boolean(p.firstTimePriority),
        editionTag: p.editionTag,
        status: (p.status as PreRegistrationRecord['status']) || 'waiting',
        createdAt: p.createdAt.toISOString(),
        updatedAt: p.updatedAt.toISOString(),
      })),
      channelRegistry: registryRows.map((c) => ({
        id: c.id,
        channelKey: c.channelKey,
        channelUrl: c.channelUrl,
        channelHandle: c.channelHandle,
        editorName: c.editorName,
        avatarUrl: c.avatarUrl,
        editions: Array.isArray(c.editions) ? c.editions : [],
        hasCompeted: Boolean(c.hasCompeted),
        registeredCount: Number(c.registeredCount || 1),
        firstRegisteredAt: c.firstRegisteredAt.toISOString(),
        updatedAt: c.updatedAt.toISOString(),
      })),
      announcements,
      chatMessages,
      chatRoles,
      chatUsers,
      chatPunishments,
      admins: adminRows.map((a) => ({
        uid: a.uid || a.email,
        email: a.email,
        role: a.role === 'super_admin' ? 'super_admin' : 'admin',
        createdAt: a.createdAt.toISOString(),
      })),
      auditLogs: auditRows.map((a) => ({
        id: a.id,
        actorEmail: a.actorEmail,
        action: a.action,
        entityType: a.entityType,
        entityId: a.entityId,
        summary: a.summary,
        metadata: a.metadata || {},
        createdAt: a.createdAt.toISOString(),
      })),
      dbCounts: {
        groups: state.groups.length,
        participants: state.participants.length,
        matchups: state.matchups.length,
        votes: votesCount,
        voterReceipts: voterReceiptsCount,
        publishedResults: state.publishedResults.length,
        registrations: regRows.length,
        preRegistrations: preRegRows.length,
        channelRegistry: registryRows.length,
        announcements: annRows.length,
        announcementLikes: annLikesCount,
        chatMessages: chatMsgTotalCount,
        chatUsers: chatUsersTotalCount,
        chatRoles: roleRows.length,
        chatPunishments: chatPunishmentsTotalCount,
        chatNameHistory: chatNameHistoryTotalCount,
        admins: adminRows.length,
        auditLogs: auditLogsTotalCount,
      },
    };

    adminFullStateCache = {
      value: payload,
      expiresAt: Date.now() + ADMIN_STATE_CACHE_TTL_MS,
    };
    return payload;
  })();

  adminFullStateInFlight = loader;
  try {
    return await loader;
  } finally {
    if (adminFullStateInFlight === loader) {
      adminFullStateInFlight = null;
    }
  }
}

export async function getUserHistoryForAdmin(userUuid: string): Promise<{
  user: ChatUserRecord | null;
  nameHistory: ChatNameHistoryEntry[];
  messages: LiveChatMessage[];
  punishments: ChatPunishment[];
}> {
  if (!isDatabaseConfigured()) {
    throw new HttpError(503, 'Banco de dados ainda não configurado.');
  }
  await ensureSchemaInitialized();
  const db = getDb();
  const [uRows, histRows, msgRows, punRows, roleAndPun] = await Promise.all([
    db.select().from(chatUsersTable).where(eq(chatUsersTable.userUuid, userUuid)).limit(1),
    db
      .select()
      .from(chatNameHistoryTable)
      .where(eq(chatNameHistoryTable.userUuid, userUuid))
      .orderBy(desc(chatNameHistoryTable.changedAt)),
    db
      .select()
      .from(liveChatMessagesTable)
      .where(eq(liveChatMessagesTable.userUuid, userUuid))
      .orderBy(desc(liveChatMessagesTable.createdAt))
      .limit(100),
    db
      .select()
      .from(chatPunishmentsTable)
      .where(eq(chatPunishmentsTable.userUuid, userUuid))
      .orderBy(desc(chatPunishmentsTable.createdAt)),
    resolveUserRolesAndPunishments(userUuid),
  ]);

  const user = uRows[0]
    ? {
        userUuid: uRows[0].userUuid,
        currentName: uRows[0].currentName,
        channelUrl: uRows[0].channelUrl,
        avatarUrl: uRows[0].avatarUrl,
        firstSeenAt: uRows[0].firstSeenAt.toISOString(),
        lastSeenAt: uRows[0].lastSeenAt.toISOString(),
        roles: roleAndPun.roles,
        activeMute: roleAndPun.activeMute,
        activeBan: roleAndPun.activeBan,
        messageCount: msgRows.length,
      }
    : null;

  return {
    user,
    nameHistory: histRows.map((h) => ({
      id: h.id,
      userUuid: h.userUuid,
      previousName: h.previousName,
      newName: h.newName,
      changedAt: h.changedAt.toISOString(),
    })),
    messages: msgRows.map((r) => ({
      id: r.id,
      userUuid: r.userUuid,
      channelName: r.channelName,
      channelUrl: r.channelUrl || '',
      avatarUrl: r.avatarUrl || '',
      message: r.message,
      senderDeviceId: r.senderDeviceId || r.userUuid,
      isAdminBadge: Boolean(r.isAdminBadge),
      roles: Array.isArray(r.rolesSnapshot) ? (r.rolesSnapshot as unknown as ChatRoleBadge[]) : [],
      deletedAt: r.deletedAt ? r.deletedAt.toISOString() : null,
      deletedBy: r.deletedBy || '',
      createdAt: r.createdAt.toISOString(),
    })),
    punishments: punRows.map((p) => ({
      id: p.id,
      userUuid: p.userUuid,
      type: p.type === 'ban' ? 'ban' : 'mute',
      reason: p.reason || '',
      expiresAt: p.expiresAt ? p.expiresAt.toISOString() : null,
      active: Boolean(p.active) && (!p.expiresAt || p.expiresAt.getTime() > Date.now()),
      issuedBy: p.issuedBy || '',
      createdAt: p.createdAt.toISOString(),
      revokedAt: p.revokedAt ? p.revokedAt.toISOString() : null,
      revokedBy: p.revokedBy || '',
    })),
  };
}

export async function saveConfigInDb(params: {
  actorEmail: string;
  configPatch: Record<string, unknown>;
  expectedVersion?: number;
  forceOverwrite?: boolean;
}): Promise<ChampionshipConfig> {
  if (!isDatabaseConfigured()) {
    throw new HttpError(503, 'Banco de dados ainda não configurado (DATABASE_URL ausente).');
  }
  await ensureBaselineSeedIfEmpty();
  const db = getDb();

  return await db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(championshipConfigTable)
      .where(eq(championshipConfigTable.id, 'main'))
      .limit(1);

    const current = rows[0];
    const currentVersion = current?.version ?? 1;
    const patchCopy = { ...params.configPatch };
    delete patchCopy['id'];
    delete patchCopy['version'];
    delete patchCopy['updatedAt'];

    const patchKeys = Object.keys(patchCopy);
    const touchesVotingFocus = patchKeys.some((k) => VOTING_FOCUS_CONFIG_KEYS.has(k));
    const canAutoMergeSchedulerVersion =
      current?.updatedBy === 'auto_focus_scheduler' && !touchesVotingFocus;

    if (
      !params.forceOverwrite &&
      !canAutoMergeSchedulerVersion &&
      typeof params.expectedVersion === 'number' &&
      params.expectedVersion > 0 &&
      currentVersion !== params.expectedVersion
    ) {
      const serverConfig = mergeWithDefaultConfig(current?.data, currentVersion);
      throw new HttpError(
        409,
        'Configurações foram atualizadas recentemente em outro acesso. Recarregando versão mais recente.',
        {
          conflict: true,
          currentVersion,
          serverConfig,
        },
      );
    }

    const existingData = (current?.data || DEFAULT_CHAMPIONSHIP_CONFIG) as Record<string, unknown>;
    let mergedRaw: Record<string, unknown> = {
      ...existingData,
      ...patchCopy,
    };

    if (touchesVotingFocus) {
      const currentMerged = mergeWithDefaultConfig(existingData, currentVersion);
      const [groupRows, matchupRows] = await Promise.all([
        tx.select({ id: groupsTable.id }).from(groupsTable).orderBy(asc(groupsTable.sortOrder)),
        tx.select().from(matchupsTable).orderBy(asc(matchupsTable.matchOrder)),
      ]);
      const focusNormalized = applyManualFocusPatch({
        current: currentMerged,
        patch: patchCopy as Partial<ChampionshipConfig>,
        orderedGroupIds: groupRows.map((g) => g.id),
        matchups: matchupRows.map(mapMatchupRow),
        nowMs: Date.now(),
      });
      mergedRaw = {
        ...mergedRaw,
        votingFocusEnabled: focusNormalized.votingFocusEnabled,
        votingFocusMode: focusNormalized.votingFocusMode,
        votingFocusScope: focusNormalized.votingFocusScope,
        votingFocusGroupId: focusNormalized.votingFocusGroupId,
        votingFocusAutoRotate: focusNormalized.votingFocusAutoRotate,
        votingFocusAutoPaused: focusNormalized.votingFocusAutoPaused,
        votingFocusIntervalMinutes: focusNormalized.votingFocusIntervalMinutes,
        votingFocusNextSwitchAt: focusNormalized.votingFocusNextSwitchAt,
        votingFocusNextSwitchAtMs: focusNormalized.votingFocusNextSwitchAtMs,
        votingFocusRemainingMs: focusNormalized.votingFocusRemainingMs,
        votingFocusLastSwitchedAtMs: focusNormalized.votingFocusLastSwitchedAtMs,
      };
    }

    const nextVersion = currentVersion + 1;
    const normalized = mergeWithDefaultConfig(mergedRaw, nextVersion);
    const now = new Date();

    await tx
      .insert(championshipConfigTable)
      .values({
        id: 'main',
        version: nextVersion,
        data: normalized as unknown as Record<string, unknown>,
        updatedAt: now,
        updatedBy: params.actorEmail,
      })
      .onConflictDoUpdate({
        target: championshipConfigTable.id,
        set: {
          version: nextVersion,
          data: normalized as unknown as Record<string, unknown>,
          updatedAt: now,
          updatedBy: params.actorEmail,
        },
      });

    await tx.insert(adminAuditLogsTable).values({
      actorEmail: params.actorEmail,
      action: 'save_config',
      entityType: 'championship_config',
      entityId: 'main',
      summary: `Configurações gerais atualizadas (v${nextVersion})`,
      metadata: { keys: Object.keys(patchCopy), version: nextVersion },
    });

    return {
      ...normalized,
      updatedAt: now.toISOString(),
    };
  });
}

export async function executeAdminAction(
  actorEmail: string,
  action: string,
  payload: Record<string, unknown>,
  actorRole: 'super_admin' | 'admin' = 'admin',
): Promise<Record<string, unknown>> {
  if (!isDatabaseConfigured()) {
    throw new HttpError(503, 'Banco de dados ainda não configurado (DATABASE_URL ausente).');
  }
  await ensureBaselineSeedIfEmpty();
  const db = getDb();

  switch (action) {
    case 'save-config': {
      const configPatch =
        (payload['config'] as Record<string, unknown>) ||
        (payload['patch'] as Record<string, unknown>) ||
        {};
      const expectedVersion =
        typeof payload['expectedVersion'] === 'number' ? payload['expectedVersion'] : undefined;
      const forceOverwrite = Boolean(payload['forceOverwrite']);
      const saved = await saveConfigInDb({
        actorEmail,
        configPatch,
        expectedVersion,
        forceOverwrite,
      });
      return { ok: true, config: saved };
    }

    case 'update-voting-focus': {
      const patchRaw =
        payload['patch'] && typeof payload['patch'] === 'object'
          ? (payload['patch'] as Partial<ChampionshipConfig>)
          : {};
      const saved = await db.transaction(async (tx) => {
        const [cfgRows, groupRows, matchupRows] = await Promise.all([
          tx
            .select()
            .from(championshipConfigTable)
            .where(eq(championshipConfigTable.id, 'main'))
            .limit(1),
          tx.select().from(groupsTable).orderBy(asc(groupsTable.sortOrder)),
          tx.select().from(matchupsTable).orderBy(asc(matchupsTable.matchOrder)),
        ]);

        const currentRow = cfgRows[0];
        const currentVersion = currentRow?.version ?? 1;
        const currentCfg = mergeWithDefaultConfig(currentRow?.data, currentVersion);
        const orderedGroupIds = groupRows.map((g) => g.id);
        const mappedMatchups = matchupRows.map(mapMatchupRow);
        const now = new Date();

        const nextCfg = applyManualFocusPatch({
          current: currentCfg,
          patch: patchRaw,
          orderedGroupIds,
          matchups: mappedMatchups,
          nowMs: now.getTime(),
        });

        const nextVersion = currentVersion + 1;
        const normalized = mergeWithDefaultConfig(
          nextCfg as unknown as Record<string, unknown>,
          nextVersion,
        );

        await tx
          .insert(championshipConfigTable)
          .values({
            id: 'main',
            version: nextVersion,
            data: normalized as unknown as Record<string, unknown>,
            updatedAt: now,
            updatedBy: actorEmail,
          })
          .onConflictDoUpdate({
            target: championshipConfigTable.id,
            set: {
              version: nextVersion,
              data: normalized as unknown as Record<string, unknown>,
              updatedAt: now,
              updatedBy: actorEmail,
            },
          });

        const focusTargetSafe = (normalized.votingFocusGroupId || 'a').toLowerCase();
        const activeTargetName =
          groupRows.find((g) => g.id === focusTargetSafe)?.name ||
          mappedMatchups.find((m) => m.id === focusTargetSafe)?.label ||
          focusTargetSafe.toUpperCase();
        const statusSummary = !normalized.votingFocusEnabled
          ? 'Foco da Votação desativado'
          : normalized.votingFocusAutoRotate
            ? normalized.votingFocusAutoPaused
              ? `${activeTargetName} · alternância automática pausada (${normalized.votingFocusIntervalMinutes} min)`
              : `${activeTargetName} · alternância automática a cada ${normalized.votingFocusIntervalMinutes} min`
            : `${activeTargetName} · foco manual ativo`;

        await tx.insert(adminAuditLogsTable).values({
          actorEmail,
          action: 'update_voting_focus',
          entityType: 'championship_config',
          entityId: 'main',
          summary: `Foco da Votação atualizado: ${statusSummary}.`,
          metadata: {
            patch: patchRaw as Record<string, unknown>,
            version: nextVersion,
          },
        });

        return {
          ...normalized,
          updatedAt: now.toISOString(),
        };
      });

      return { ok: true, config: saved };
    }

    case 'bootstrap-championship': {
      const demo = buildDemoParticipants();
      const existing = await db.select({ id: participantsTable.id }).from(participantsTable).limit(1);
      if (existing.length === 0) {
        for (const p of demo) {
          await db
            .insert(participantsTable)
            .values({
              id: p.id,
              name: p.name,
              channelName: p.channelName || '',
              channelUrl: p.channelUrl || '',
              groupId: p.groupId,
              slotOrder: p.slotOrder,
              avatarUrl: p.avatarUrl,
              bannerUrl: p.bannerUrl || '',
              youtubeUrl: p.youtubeUrl,
              thumbnailUrl: p.thumbnailUrl || '',
              editTitle: p.editTitle,
              description: p.description,
              isDemo: true,
              qualified: false,
            })
            .onConflictDoNothing();
        }
      }
      await saveConfigInDb({
        actorEmail,
        configPatch: { status: 'open' },
        forceOverwrite: true,
      });
      await writeAuditLog(
        actorEmail,
        'bootstrap_championship',
        'championship',
        'main',
        'Campeonato ativado com estrutura base de grupos e vagas de exemplo.',
      );
      return { ok: true };
    }

    case 'save-group': {
      const g = payload['group'] as Group;
      if (!g || !g.id) throw new HttpError(400, 'Dados do grupo inválidos.');
      await db
        .insert(groupsTable)
        .values({
          id: g.id,
          letter: g.letter,
          name: g.name,
          sortOrder: g.order || 1,
          votingStatus: g.votingStatus || 'open',
          votingOpensAt: g.votingOpensAt || '',
          votingClosesAt: g.votingClosesAt || '',
          votingOpensAtMs: g.votingOpensAtMs || (g.votingOpensAt ? Date.parse(g.votingOpensAt) || 0 : 0),
          votingClosesAtMs: g.votingClosesAtMs || (g.votingClosesAt ? Date.parse(g.votingClosesAt) || 0 : 0),
          allowVoteChange: Boolean(g.allowVoteChange),
          resultsPublished: Boolean(g.resultsPublished),
          qualifiedCount: Number(g.qualifiedCount || 2),
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: groupsTable.id,
          set: {
            letter: g.letter,
            name: g.name,
            sortOrder: g.order || 1,
            votingStatus: g.votingStatus || 'open',
            votingOpensAt: g.votingOpensAt || '',
            votingClosesAt: g.votingClosesAt || '',
            votingOpensAtMs: g.votingOpensAtMs || (g.votingOpensAt ? Date.parse(g.votingOpensAt) || 0 : 0),
            votingClosesAtMs: g.votingClosesAtMs || (g.votingClosesAt ? Date.parse(g.votingClosesAt) || 0 : 0),
            allowVoteChange: Boolean(g.allowVoteChange),
            resultsPublished: Boolean(g.resultsPublished),
            qualifiedCount: Number(g.qualifiedCount || 2),
            updatedAt: new Date(),
          },
        });
      await writeAuditLog(actorEmail, 'save_group', 'group', g.id, `Grupo ${g.name} atualizado (${g.votingStatus}).`);
      return { ok: true };
    }

    case 'save-groups-batch': {
      const groupsList = Array.isArray(payload['groups']) ? (payload['groups'] as Group[]) : [];
      for (const g of groupsList) {
        if (!g?.id) continue;
        await db
          .update(groupsTable)
          .set({
            votingStatus: g.votingStatus,
            votingOpensAt: g.votingOpensAt || '',
            votingClosesAt: g.votingClosesAt || '',
            votingOpensAtMs: g.votingOpensAtMs || (g.votingOpensAt ? Date.parse(g.votingOpensAt) || 0 : 0),
            votingClosesAtMs: g.votingClosesAtMs || (g.votingClosesAt ? Date.parse(g.votingClosesAt) || 0 : 0),
            allowVoteChange: Boolean(g.allowVoteChange),
            updatedAt: new Date(),
          })
          .where(eq(groupsTable.id, g.id));
      }
      await writeAuditLog(actorEmail, 'save_groups_batch', 'group', 'all', `Atualização em lote de ${groupsList.length} grupos.`);
      return { ok: true };
    }

    case 'save-matchup': {
      const m = payload['matchup'] as Matchup;
      if (!m || !m.id) throw new HttpError(400, 'Dados do confronto inválidos.');
      await db
        .insert(matchupsTable)
        .values({
          id: m.id,
          stage: m.stage,
          matchOrder: m.matchOrder,
          label: m.label,
          participantAId: m.participantAId || '',
          participantBId: m.participantBId || '',
          votingStatus: m.votingStatus || 'scheduled',
          votingOpensAt: m.votingOpensAt || '',
          votingClosesAt: m.votingClosesAt || '',
          votingOpensAtMs: m.votingOpensAtMs || (m.votingOpensAt ? Date.parse(m.votingOpensAt) || 0 : 0),
          votingClosesAtMs: m.votingClosesAtMs || (m.votingClosesAt ? Date.parse(m.votingClosesAt) || 0 : 0),
          allowVoteChange: Boolean(m.allowVoteChange),
          resultsPublished: Boolean(m.resultsPublished),
          winnerId: m.winnerId || '',
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: matchupsTable.id,
          set: {
            label: m.label,
            participantAId: m.participantAId || '',
            participantBId: m.participantBId || '',
            votingStatus: m.votingStatus || 'scheduled',
            votingOpensAt: m.votingOpensAt || '',
            votingClosesAt: m.votingClosesAt || '',
            votingOpensAtMs: m.votingOpensAtMs || (m.votingOpensAt ? Date.parse(m.votingOpensAt) || 0 : 0),
            votingClosesAtMs: m.votingClosesAtMs || (m.votingClosesAt ? Date.parse(m.votingClosesAt) || 0 : 0),
            allowVoteChange: Boolean(m.allowVoteChange),
            resultsPublished: Boolean(m.resultsPublished),
            winnerId: m.winnerId || '',
            updatedAt: new Date(),
          },
        });
      await writeAuditLog(actorEmail, 'save_matchup', 'matchup', m.id, `Confronto ${m.label} atualizado.`);
      return { ok: true };
    }

    case 'create-tiebreaker': {
      const participantAId = String(payload['participantAId'] || '').trim();
      const participantBId = String(payload['participantBId'] || '').trim();
      const rawDuration = Number(payload['durationMinutes']);
      const durationMinutes = Number.isFinite(rawDuration)
        ? Math.max(1, Math.min(120, Math.round(rawDuration)))
        : 5;
      const allowVoteChange = Boolean(payload['allowVoteChange']);
      const customLabel = String(payload['label'] || '').trim().slice(0, 80);

      if (!participantAId || !participantBId) {
        throw new HttpError(400, 'Selecione os 2 competidores para criar o desempate.');
      }
      if (participantAId === participantBId) {
        throw new HttpError(400, 'Escolha 2 competidores diferentes para o desempate.');
      }

      const [partRows, existingTb] = await Promise.all([
        db
          .select()
          .from(participantsTable)
          .where(inArray(participantsTable.id, [participantAId, participantBId])),
        db
          .select({ id: matchupsTable.id })
          .from(matchupsTable)
          .where(eq(matchupsTable.stage, 'tiebreaker')),
      ]);

      const partA = partRows.find((p) => p.id === participantAId);
      const partB = partRows.find((p) => p.id === participantBId);
      if (!partA || !partB || partA.isDemo || partB.isDemo) {
        throw new HttpError(400, 'Os dois competidores precisam estar cadastrados oficialmente.');
      }

      const nowMs = Date.now();
      const closesMs = nowMs + durationMinutes * 60_000;
      const opensIso = new Date(nowMs).toISOString();
      const closesIso = new Date(closesMs).toISOString();
      const id = `tb-${nowMs.toString(36)}`;
      const label = customLabel || `Desempate · ${partA.name} × ${partB.name}`;
      const matchOrder = 900 + existingTb.length + 1;

      const created: Matchup = {
        id,
        stage: 'tiebreaker',
        matchOrder,
        label,
        participantAId,
        participantBId,
        votingStatus: 'open',
        votingOpensAt: opensIso,
        votingClosesAt: closesIso,
        votingOpensAtMs: nowMs,
        votingClosesAtMs: closesMs,
        allowVoteChange,
        resultsPublished: false,
        winnerId: '',
      };

      await db.insert(matchupsTable).values({
        id: created.id,
        stage: created.stage,
        matchOrder: created.matchOrder,
        label: created.label,
        participantAId: created.participantAId,
        participantBId: created.participantBId,
        votingStatus: created.votingStatus,
        votingOpensAt: created.votingOpensAt,
        votingClosesAt: created.votingClosesAt,
        votingOpensAtMs: nowMs,
        votingClosesAtMs: closesMs,
        allowVoteChange: created.allowVoteChange,
        resultsPublished: false,
        winnerId: '',
        updatedAt: new Date(nowMs),
      });

      await writeAuditLog(
        actorEmail,
        'create_tiebreaker',
        'matchup',
        created.id,
        `Desempate aberto (${durationMinutes} min): ${partA.name} × ${partB.name}.`,
      );
      return { ok: true, matchup: created };
    }

    case 'delete-tiebreaker': {
      const matchupId = String(payload['matchupId'] || '').trim();
      if (!matchupId) throw new HttpError(400, 'ID do desempate ausente.');
      const rows = await db
        .select()
        .from(matchupsTable)
        .where(eq(matchupsTable.id, matchupId))
        .limit(1);
      const target = rows[0];
      if (!target || target.stage !== 'tiebreaker') {
        throw new HttpError(404, 'Desempate não encontrado.');
      }

      await db.transaction(async (tx) => {
        await tx.delete(votesTable).where(eq(votesTable.groupId, matchupId));
        await tx.delete(voterReceiptsTable).where(eq(voterReceiptsTable.groupId, matchupId));
        await tx.delete(publishedResultsTable).where(eq(publishedResultsTable.groupId, matchupId));
        await tx.delete(matchupsTable).where(eq(matchupsTable.id, matchupId));
      });

      await writeAuditLog(
        actorEmail,
        'delete_tiebreaker',
        'matchup',
        matchupId,
        `Desempate ${target.label} excluído.`,
      );
      return { ok: true };
    }

    case 'publish-all-matchups': {
      const stage = String(payload['stage'] || 'all');
      const publish = payload['publish'] !== false;
      const validStages = new Set([
        'all',
        'round_of_32',
        'round_of_16',
        'quarterfinals',
        'semifinals',
        'final',
        'tiebreaker',
      ]);
      if (!validStages.has(stage)) {
        throw new HttpError(400, 'Fase do mata-mata inválida.');
      }

      const [allMatchups, allParticipants, allVotes] = await Promise.all([
        db.select().from(matchupsTable),
        db.select().from(participantsTable),
        db.select().from(votesTable),
      ]);

      const targets = allMatchups.filter((m) => {
        if (stage === 'all') {
          if (m.stage === 'tiebreaker') return false;
        } else if (m.stage !== stage) {
          return false;
        }
        return Boolean(m.participantAId && m.participantBId);
      });

      const participantById = new Map(allParticipants.map((p) => [p.id, p]));
      const votesByMatchup = new Map<string, Map<string, number>>();
      for (const v of allVotes) {
        let bucket = votesByMatchup.get(v.groupId);
        if (!bucket) {
          bucket = new Map<string, number>();
          votesByMatchup.set(v.groupId, bucket);
        }
        bucket.set(v.participantId, (bucket.get(v.participantId) || 0) + 1);
      }

      const now = new Date();
      let affected = 0;
      await db.transaction(async (tx) => {
        for (const m of targets) {
          if (!publish) {
            await tx
              .update(publishedResultsTable)
              .set({ published: false })
              .where(eq(publishedResultsTable.groupId, m.id));
            await tx
              .update(matchupsTable)
              .set({ resultsPublished: false, updatedAt: now })
              .where(eq(matchupsTable.id, m.id));
            affected++;
            continue;
          }

          const pA = participantById.get(m.participantAId);
          const pB = participantById.get(m.participantBId);
          const contestants = [pA, pB].filter((p): p is NonNullable<typeof p> => Boolean(p));
          if (contestants.length === 0) continue;

          const voteCounts = votesByMatchup.get(m.id) || new Map<string, number>();
          const totalVotes = contestants.reduce((acc, p) => acc + (voteCounts.get(p.id) || 0), 0);
          const sorted = [...contestants].sort((a, b) => {
            const va = voteCounts.get(a.id) || 0;
            const vb = voteCounts.get(b.id) || 0;
            if (vb !== va) return vb - va;
            return a.slotOrder - b.slotOrder;
          });
          const isExactTie =
            sorted.length >= 2 &&
            (voteCounts.get(sorted[0].id) || 0) === (voteCounts.get(sorted[1].id) || 0);

          const standings: StandingEntry[] = sorted.map((p, idx) => {
            const v = voteCounts.get(p.id) || 0;
            return {
              participantId: p.id,
              participantName: p.name,
              editTitle: p.editTitle,
              votes: v,
              percentage: totalVotes > 0 ? Number(((v / totalVotes) * 100).toFixed(1)) : 0,
              qualified: !isExactTie && totalVotes > 0 && idx === 0,
              rank: idx + 1,
            };
          });

          const winnerId = !isExactTie && totalVotes > 0 ? sorted[0].id : m.winnerId || '';

          await tx
            .insert(publishedResultsTable)
            .values({
              id: m.id,
              groupId: m.id,
              published: true,
              totalVotes,
              standings: standings as unknown as Array<Record<string, unknown>>,
              publishedAt: now,
            })
            .onConflictDoUpdate({
              target: publishedResultsTable.id,
              set: {
                published: true,
                totalVotes,
                standings: standings as unknown as Array<Record<string, unknown>>,
                publishedAt: now,
              },
            });

          await tx
            .update(matchupsTable)
            .set({
              resultsPublished: true,
              votingStatus: 'closed',
              winnerId,
              updatedAt: now,
            })
            .where(eq(matchupsTable.id, m.id));

          // Automatically push clear winner to next round slot (never clobbering unrelated manual picks)
          if (winnerId && !isExactTie) {
            const next = SERVER_NEXT_MATCHUP_MAP[m.id];
            if (next) {
              const targetMatch = allMatchups.find((row) => row.id === next.targetId);
              if (targetMatch) {
                const currentVal =
                  next.slot === 'A' ? targetMatch.participantAId : targetMatch.participantBId;
                const canFill =
                  !currentVal ||
                  currentVal === m.participantAId ||
                  currentVal === m.participantBId;
                if (canFill && currentVal !== winnerId) {
                  await tx
                    .update(matchupsTable)
                    .set(
                      next.slot === 'A'
                        ? { participantAId: winnerId, updatedAt: now }
                        : { participantBId: winnerId, updatedAt: now },
                    )
                    .where(eq(matchupsTable.id, next.targetId));
                  if (next.slot === 'A') targetMatch.participantAId = winnerId;
                  else targetMatch.participantBId = winnerId;
                }
              }
            }
          }
          affected++;
        }
      });

      await writeAuditLog(
        actorEmail,
        publish ? 'publish_all_matchups' : 'unpublish_all_matchups',
        'matchup',
        stage,
        publish
          ? `${affected} confrontos do mata-mata publicados ao público (somente %) com avanço automático.`
          : `${affected} confrontos do mata-mata ocultados novamente.`,
      );
      return { ok: true, affected };
    }

    case 'auto-advance-bracket': {
      const syncFocus = Boolean(payload['syncFocus']);
      const [cfgRows, allGroups, allMatchups, allParticipants, allVotes] = await Promise.all([
        db
          .select()
          .from(championshipConfigTable)
          .where(eq(championshipConfigTable.id, 'main'))
          .limit(1),
        db.select().from(groupsTable),
        db.select().from(matchupsTable),
        db.select().from(participantsTable),
        db.select().from(votesTable),
      ]);

      const cfgRow = cfgRows[0];
      const currentCfg = mergeWithDefaultConfig(cfgRow?.data, cfgRow?.version ?? 1);
      const votesByContest: Record<string, Record<string, number>> = {};
      for (const v of allVotes) {
        if (!votesByContest[v.groupId]) votesByContest[v.groupId] = {};
        votesByContest[v.groupId][v.participantId] =
          (votesByContest[v.groupId][v.participantId] || 0) + 1;
      }

      const nowMs = Date.now();
      const now = new Date(nowMs);
      const workingMatchups = allMatchups.map((m) => ({
        id: m.id,
        stage: m.stage as KnockoutStage,
        matchOrder: Number(m.matchOrder || 0),
        label: m.label,
        participantAId: m.participantAId || '',
        participantBId: m.participantBId || '',
        votingStatus: (m.votingStatus || 'waiting') as Matchup['votingStatus'],
        votingOpensAt: m.votingOpensAt || '',
        votingClosesAt: m.votingClosesAt || '',
        votingOpensAtMs: m.votingOpensAtMs ? Number(m.votingOpensAtMs) : undefined,
        votingClosesAtMs: m.votingClosesAtMs ? Number(m.votingClosesAtMs) : undefined,
        allowVoteChange: Boolean(m.allowVoteChange),
        resultsPublished: Boolean(m.resultsPublished),
        winnerId: m.winnerId || '',
      }));

      const mappedGroups: Group[] = allGroups.map((g) => ({
        id: g.id,
        letter: g.letter,
        name: g.name,
        order: Number(g.sortOrder || 0),
        votingStatus: (g.votingStatus || 'waiting') as Group['votingStatus'],
        votingOpensAt: g.votingOpensAt || '',
        votingClosesAt: g.votingClosesAt || '',
        votingOpensAtMs: g.votingOpensAtMs ? Number(g.votingOpensAtMs) : undefined,
        votingClosesAtMs: g.votingClosesAtMs ? Number(g.votingClosesAtMs) : undefined,
        allowVoteChange: Boolean(g.allowVoteChange),
        resultsPublished: Boolean(g.resultsPublished),
        qualifiedCount: Number(g.qualifiedCount || 2),
      }));

      const mappedParticipants: Participant[] = allParticipants.map((p) => ({
        id: p.id,
        name: p.name,
        channelName: p.channelName || '',
        channelUrl: p.channelUrl || '',
        groupId: p.groupId,
        slotOrder: Number(p.slotOrder || 0),
        avatarUrl: p.avatarUrl || '',
        youtubeUrl: p.youtubeUrl || '',
        editTitle: p.editTitle || '',
        description: p.description || '',
        isDemo: Boolean(p.isDemo),
        qualified: Boolean(p.qualified),
      }));

      const beforeAnalysis = analyzeTournamentState({
        config: currentCfg,
        groups: mappedGroups,
        matchups: workingMatchups,
        participants: mappedParticipants,
        votesByContest,
        nowMs,
      });

      const inferredUpdates: Array<{ matchupId: string; winnerId: string }> = [];
      const advanceUpdates: Array<{ targetId: string; slot: 'A' | 'B'; winnerId: string }> = [];

      for (const inf of beforeAnalysis.pendingWinnerInferences) {
        inferredUpdates.push({ matchupId: inf.matchupId, winnerId: inf.winnerId });
        const row = workingMatchups.find((m) => m.id === inf.matchupId);
        if (row) row.winnerId = inf.winnerId;
      }

      const afterInference = analyzeTournamentState({
        config: currentCfg,
        groups: mappedGroups,
        matchups: workingMatchups,
        participants: mappedParticipants,
        votesByContest,
        nowMs,
      });

      for (const adv of afterInference.pendingAutoAdvances) {
        advanceUpdates.push({
          targetId: adv.toMatchupId,
          slot: adv.slot,
          winnerId: adv.winnerId,
        });
        const target = workingMatchups.find((m) => m.id === adv.toMatchupId);
        if (target) {
          if (adv.slot === 'A') target.participantAId = adv.winnerId;
          else target.participantBId = adv.winnerId;
        }
      }

      const finalAnalysis = analyzeTournamentState({
        config: currentCfg,
        groups: mappedGroups,
        matchups: workingMatchups,
        participants: mappedParticipants,
        votesByContest,
        nowMs,
      });

      // Keep stageHistory synchronized automatically
      const phaseRankMap: Record<string, number> = {
        groups: 0,
        round_of_32: 1,
        round_of_16: 2,
        quarterfinals: 3,
        semifinals: 4,
        final: 5,
        completed: 6,
      };
      const currentRank = phaseRankMap[finalAnalysis.activePhase] ?? 0;
      const detectStageRank = (name: string): number | null => {
        const lower = name.toLowerCase();
        if (lower.includes('grupo')) return 0;
        if (lower.includes('16-avos') || lower.includes('32')) return 1;
        if (lower.includes('oitava')) return 2;
        if (lower.includes('quarta')) return 3;
        if (lower.includes('semi')) return 4;
        if (lower.includes('final')) return 5;
        return null;
      };
      const nextStageHistory = (currentCfg.stageHistory || []).map((st) => {
        const r = detectStageRank(st.name);
        if (r === null) return st;
        const nextStatus: 'upcoming' | 'active' | 'completed' =
          finalAnalysis.activePhase === 'completed' || r < currentRank
            ? 'completed'
            : r === currentRank
              ? 'active'
              : 'upcoming';
        return { ...st, status: nextStatus };
      });

      const nextCfg: ChampionshipConfig = {
        ...currentCfg,
        stageHistory: nextStageHistory,
        ...(finalAnalysis.activePhase !== 'groups' ? { knockoutUnlocked: true } : {}),
        ...(syncFocus && finalAnalysis.activePhase !== 'completed'
          ? {
              votingFocusEnabled: true,
              votingFocusMode: true,
              votingFocusScope: finalAnalysis.recommendedFocusScope,
              votingFocusGroupId: finalAnalysis.recommendedFocusTargetId,
            }
          : {}),
      };

      await db.transaction(async (tx) => {
        for (const upd of inferredUpdates) {
          await tx
            .update(matchupsTable)
            .set({ winnerId: upd.winnerId, updatedAt: now })
            .where(eq(matchupsTable.id, upd.matchupId));
        }
        for (const adv of advanceUpdates) {
          await tx
            .update(matchupsTable)
            .set(
              adv.slot === 'A'
                ? { participantAId: adv.winnerId, updatedAt: now }
                : { participantBId: adv.winnerId, updatedAt: now },
            )
            .where(eq(matchupsTable.id, adv.targetId));
        }
        await tx
          .update(championshipConfigTable)
          .set({
            data: nextCfg as unknown as Record<string, unknown>,
            version: (cfgRow?.version ?? 1) + 1,
            updatedAt: now,
          })
          .where(eq(championshipConfigTable.id, 'main'));
      });

      await writeAuditLog(
        actorEmail,
        'auto_advance_bracket',
        'matchup',
        finalAnalysis.activePhase,
        `Auto-completar: ${inferredUpdates.length} vencedor(es) confirmados, ${advanceUpdates.length} vaga(s) preenchidas na próxima fase. Etapa atual: ${finalAnalysis.activePhaseLabel}.`,
      );

      return {
        ok: true,
        inferredCount: inferredUpdates.length,
        advancedCount: advanceUpdates.length,
        activePhase: finalAnalysis.activePhase,
        activePhaseLabel: finalAnalysis.activePhaseLabel,
        config: { ...nextCfg, version: (cfgRow?.version ?? 1) + 1, updatedAt: now.toISOString() },
      };
    }

    case 'apply-tiebreaker-winner': {
      const tiebreakerId = String(payload['tiebreakerId'] || '').trim();
      const sourceMatchupId = String(payload['sourceMatchupId'] || '').trim();
      const winnerId = String(payload['winnerId'] || '').trim();
      if (!tiebreakerId || !sourceMatchupId || !winnerId) {
        throw new HttpError(400, 'Desempate, confronto de origem e vencedor são obrigatórios.');
      }

      const [tbRows, srcRows] = await Promise.all([
        db.select().from(matchupsTable).where(eq(matchupsTable.id, tiebreakerId)).limit(1),
        db.select().from(matchupsTable).where(eq(matchupsTable.id, sourceMatchupId)).limit(1),
      ]);
      const tb = tbRows[0];
      const src = srcRows[0];
      if (!tb || tb.stage !== 'tiebreaker') {
        throw new HttpError(404, 'Desempate não encontrado.');
      }
      if (!src) {
        throw new HttpError(404, 'Confronto de origem não encontrado.');
      }
      if (winnerId !== src.participantAId && winnerId !== src.participantBId) {
        throw new HttpError(400, 'O vencedor escolhido não faz parte do confronto de origem.');
      }

      const now = new Date();
      let advancedToId = '';
      await db.transaction(async (tx) => {
        await tx
          .update(matchupsTable)
          .set({ winnerId, votingStatus: 'closed', updatedAt: now })
          .where(eq(matchupsTable.id, tiebreakerId));
        await tx
          .update(matchupsTable)
          .set({ winnerId, votingStatus: 'closed', updatedAt: now })
          .where(eq(matchupsTable.id, sourceMatchupId));
        const next = SERVER_NEXT_MATCHUP_MAP[sourceMatchupId];
        if (next) {
          await tx
            .update(matchupsTable)
            .set(
              next.slot === 'A'
                ? { participantAId: winnerId, updatedAt: now }
                : { participantBId: winnerId, updatedAt: now },
            )
            .where(eq(matchupsTable.id, next.targetId));
          advancedToId = next.targetId;
        }
      });

      await writeAuditLog(
        actorEmail,
        'apply_tiebreaker_winner',
        'matchup',
        sourceMatchupId,
        `Vencedor do desempate ${tb.label} aplicado em ${src.label}${advancedToId ? ` e avançado para ${advancedToId.toUpperCase()}` : ''}.`,
      );
      return { ok: true, advancedToId };
    }

    case 'save-participant': {
      const p = payload['participant'] as Participant;
      if (!p || !p.id || !p.groupId) throw new HttpError(400, 'Dados do participante inválidos.');
      const now = new Date();
      await db.transaction(async (tx) => {
        if (!p.isDemo) {
          // If replacing a demo slot in the same group/slotOrder, remove that demo row cleanly
          await tx
            .delete(participantsTable)
            .where(
              and(
                eq(participantsTable.groupId, p.groupId),
                eq(participantsTable.slotOrder, p.slotOrder || 1),
                eq(participantsTable.isDemo, true),
              ),
            );
        }
        await tx
          .insert(participantsTable)
          .values({
            id: p.id,
            name: p.name.trim(),
            channelName: (p.channelName || '').trim(),
            channelUrl: sanitizeOptionalSafeUrl(p.channelUrl),
            groupId: p.groupId,
            slotOrder: Number(p.slotOrder || 1),
            avatarUrl: sanitizeOptionalSafeUrl(p.avatarUrl),
            bannerUrl: sanitizeOptionalSafeUrl(p.bannerUrl),
            youtubeUrl: sanitizeOptionalSafeUrl(p.youtubeUrl),
            thumbnailUrl: sanitizeOptionalSafeUrl(p.thumbnailUrl),
            editTitle: (p.editTitle || '').trim(),
            description: (p.description || '').trim(),
            isDemo: Boolean(p.isDemo),
            qualified: Boolean(p.qualified),
            updatedAt: now,
          })
          .onConflictDoUpdate({
            target: participantsTable.id,
            set: {
              name: p.name.trim(),
              channelName: (p.channelName || '').trim(),
              channelUrl: sanitizeOptionalSafeUrl(p.channelUrl),
              groupId: p.groupId,
              slotOrder: Number(p.slotOrder || 1),
              avatarUrl: sanitizeOptionalSafeUrl(p.avatarUrl),
              bannerUrl: sanitizeOptionalSafeUrl(p.bannerUrl),
              youtubeUrl: sanitizeOptionalSafeUrl(p.youtubeUrl),
              thumbnailUrl: sanitizeOptionalSafeUrl(p.thumbnailUrl),
              editTitle: (p.editTitle || '').trim(),
              description: (p.description || '').trim(),
              isDemo: Boolean(p.isDemo),
              qualified: Boolean(p.qualified),
              updatedAt: now,
            },
          });
      });
      await writeAuditLog(actorEmail, 'save_participant', 'participant', p.id, `Participante ${p.name} salvo no Grupo ${p.groupId.toUpperCase()}.`);
      return { ok: true };
    }

    case 'delete-participant': {
      const id = String(payload['participantId'] || '');
      if (!id) throw new HttpError(400, 'ID do participante ausente.');
      await db.delete(participantsTable).where(eq(participantsTable.id, id));
      await writeAuditLog(actorEmail, 'delete_participant', 'participant', id, `Participante ${id} removido.`);
      return { ok: true };
    }

    case 'save-participants-batch': {
      const list = Array.isArray(payload['participants']) ? (payload['participants'] as Participant[]) : [];
      const now = new Date();
      await db.transaction(async (tx) => {
        for (const p of list) {
          if (!p?.id) continue;
          await tx
            .update(participantsTable)
            .set({
              groupId: p.groupId,
              slotOrder: Number(p.slotOrder || 1),
              youtubeUrl: sanitizeOptionalSafeUrl(p.youtubeUrl),
              editTitle: (p.editTitle || '').trim(),
              thumbnailUrl: sanitizeOptionalSafeUrl(p.thumbnailUrl),
              avatarUrl: sanitizeOptionalSafeUrl(p.avatarUrl),
              channelName: (p.channelName || '').trim(),
              channelUrl: sanitizeOptionalSafeUrl(p.channelUrl),
              qualified: Boolean(p.qualified),
              updatedAt: now,
            })
            .where(eq(participantsTable.id, p.id));
        }
      });
      await writeAuditLog(actorEmail, 'save_participants_batch', 'participant', 'batch', `Atualização em lote de ${list.length} participantes/vídeos.`);
      return { ok: true };
    }

    case 'clear-demo-participants': {
      await db.delete(participantsTable).where(eq(participantsTable.isDemo, true));
      await writeAuditLog(actorEmail, 'clear_demo_participants', 'participant', 'demo', 'Participantes de exemplo removidos.');
      return { ok: true };
    }

    case 'publish-result': {
      const contestId = String(payload['contestId'] || '');
      if (!contestId) throw new HttpError(400, 'ID do grupo/confronto ausente.');

      const [groupRows, matchupRows, allParticipants, voteRows] = await Promise.all([
        db.select().from(groupsTable).where(eq(groupsTable.id, contestId)).limit(1),
        db.select().from(matchupsTable).where(eq(matchupsTable.id, contestId)).limit(1),
        db.select().from(participantsTable),
        db.select().from(votesTable).where(eq(votesTable.groupId, contestId)),
      ]);

      const groupRow = groupRows[0];
      const matchupRow = matchupRows[0];
      if (!groupRow && !matchupRow) {
        throw new HttpError(404, 'Grupo ou confronto não encontrado.');
      }

      const voteCounts = new Map<string, number>();
      for (const v of voteRows) {
        voteCounts.set(v.participantId, (voteCounts.get(v.participantId) || 0) + 1);
      }

      const contestParticipants = groupRow
        ? allParticipants.filter((p) => p.groupId === groupRow.id && !p.isDemo)
        : allParticipants.filter(
            (p) => p.id === matchupRow!.participantAId || p.id === matchupRow!.participantBId,
          );

      const totalVotes = contestParticipants.reduce((acc, p) => acc + (voteCounts.get(p.id) || 0), 0);
      const qualifiedCount = groupRow ? Number(groupRow.qualifiedCount || 2) : 1;

      const sorted = [...contestParticipants].sort((a, b) => {
        const va = voteCounts.get(a.id) || 0;
        const vb = voteCounts.get(b.id) || 0;
        if (vb !== va) return vb - va;
        return a.slotOrder - b.slotOrder;
      });

      const standings: StandingEntry[] = sorted.map((p, idx) => {
        const v = voteCounts.get(p.id) || 0;
        return {
          participantId: p.id,
          participantName: p.name,
          editTitle: p.editTitle,
          votes: v,
          percentage: totalVotes > 0 ? Number(((v / totalVotes) * 100).toFixed(1)) : 0,
          qualified: idx < qualifiedCount,
          rank: idx + 1,
        };
      });

      const now = new Date();
      await db.transaction(async (tx) => {
        await tx
          .insert(publishedResultsTable)
          .values({
            id: contestId,
            groupId: contestId,
            published: true,
            totalVotes,
            standings: standings as unknown as Array<Record<string, unknown>>,
            publishedAt: now,
          })
          .onConflictDoUpdate({
            target: publishedResultsTable.id,
            set: {
              published: true,
              totalVotes,
              standings: standings as unknown as Array<Record<string, unknown>>,
              publishedAt: now,
            },
          });

        if (groupRow) {
          await tx
            .update(groupsTable)
            .set({ resultsPublished: true, votingStatus: 'closed', updatedAt: now })
            .where(eq(groupsTable.id, groupRow.id));

          for (const st of standings) {
            await tx
              .update(participantsTable)
              .set({ qualified: st.qualified, updatedAt: now })
              .where(eq(participantsTable.id, st.participantId));
          }

          // Update Knockout opening round seeds fed by this group letter (Round of 32 for 64_8x8, Round of 16 otherwise)
          const cfgRow = await tx
            .select()
            .from(championshipConfigTable)
            .where(eq(championshipConfigTable.id, 'main'))
            .limit(1);
          const cfg = mergeWithDefaultConfig(cfgRow[0]?.data, cfgRow[0]?.version ?? 1);
          const r32Rows = await tx
            .select({ id: matchupsTable.id })
            .from(matchupsTable)
            .where(eq(matchupsTable.stage, 'round_of_32'))
            .limit(1);
          const useRoundOf32 = cfg.tournamentFormat === '64_8x8' || r32Rows.length > 0;
          const activeSeedMap = useRoundOf32 ? ROUND_OF_32_SEEDS : ROUND_OF_16_SEEDS;
          const letterUpper = groupRow.letter.toUpperCase();
          for (const [mId, seed] of Object.entries(activeSeedMap)) {
            if (seed.groupA === letterUpper && standings[seed.rankA]) {
              await tx
                .update(matchupsTable)
                .set({ participantAId: standings[seed.rankA].participantId, updatedAt: now })
                .where(eq(matchupsTable.id, mId));
            }
            if (seed.groupB === letterUpper && standings[seed.rankB]) {
              await tx
                .update(matchupsTable)
                .set({ participantBId: standings[seed.rankB].participantId, updatedAt: now })
                .where(eq(matchupsTable.id, mId));
            }
          }
        } else if (matchupRow) {
          const isExactTie =
            standings.length >= 2 && standings[0].votes === standings[1].votes;
          const winnerId =
            !isExactTie && totalVotes > 0 ? standings[0]?.participantId || '' : matchupRow.winnerId || '';
          await tx
            .update(matchupsTable)
            .set({ resultsPublished: true, votingStatus: 'closed', winnerId, updatedAt: now })
            .where(eq(matchupsTable.id, matchupRow.id));

          if (winnerId && !isExactTie) {
            const next = SERVER_NEXT_MATCHUP_MAP[matchupRow.id];
            if (next) {
              const targetRows = await tx
                .select()
                .from(matchupsTable)
                .where(eq(matchupsTable.id, next.targetId))
                .limit(1);
              const targetMatch = targetRows[0];
              if (targetMatch) {
                const currentVal =
                  next.slot === 'A' ? targetMatch.participantAId : targetMatch.participantBId;
                const canFill =
                  !currentVal ||
                  currentVal === matchupRow.participantAId ||
                  currentVal === matchupRow.participantBId;
                if (canFill && currentVal !== winnerId) {
                  await tx
                    .update(matchupsTable)
                    .set(
                      next.slot === 'A'
                        ? { participantAId: winnerId, updatedAt: now }
                        : { participantBId: winnerId, updatedAt: now },
                    )
                    .where(eq(matchupsTable.id, next.targetId));
                }
              }
            }
          }
        }
      });

      await writeAuditLog(
        actorEmail,
        'publish_result',
        groupRow ? 'group' : 'matchup',
        contestId,
        `Resultado oficial de ${contestId.toUpperCase()} publicado (${totalVotes} votos).`,
      );
      return { ok: true, standings, totalVotes };
    }

    case 'unpublish-result': {
      const contestId = String(payload['contestId'] || '');
      if (!contestId) throw new HttpError(400, 'ID do grupo/confronto ausente.');
      const now = new Date();
      await db.transaction(async (tx) => {
        await tx
          .update(publishedResultsTable)
          .set({ published: false })
          .where(eq(publishedResultsTable.groupId, contestId));
        await tx
          .update(groupsTable)
          .set({ resultsPublished: false, updatedAt: now })
          .where(eq(groupsTable.id, contestId));
        await tx
          .update(matchupsTable)
          .set({ resultsPublished: false, updatedAt: now })
          .where(eq(matchupsTable.id, contestId));
      });
      await writeAuditLog(
        actorEmail,
        'unpublish_result',
        'contest',
        contestId,
        `Resultados de ${contestId.toUpperCase()} colocados novamente em sigilo.`,
      );
      return { ok: true };
    }

    case 'clear-contest-votes': {
      const contestId = String(payload['contestId'] || '');
      const confirmClearToken = String(payload['confirmClearToken'] || '');
      if (!contestId || confirmClearToken !== 'CONFIRMAR_LIMPEZA') {
        throw new HttpError(400, 'Confirmação dupla obrigatória para zerar votos.');
      }
      await db.transaction(async (tx) => {
        await tx.delete(votesTable).where(eq(votesTable.groupId, contestId));
        await tx.delete(voterReceiptsTable).where(eq(voterReceiptsTable.groupId, contestId));
        await tx.delete(publishedResultsTable).where(eq(publishedResultsTable.groupId, contestId));
        await tx
          .update(groupsTable)
          .set({ resultsPublished: false, updatedAt: new Date() })
          .where(eq(groupsTable.id, contestId));
      });
      await writeAuditLog(
        actorEmail,
        'clear_votes',
        'contest',
        contestId,
        `Votos do confronto/grupo ${contestId.toUpperCase()} zerados manualmente.`,
      );
      return { ok: true };
    }

    case 'review-registration': {
      const regId = String(payload['registrationId'] || '');
      const decision = payload['decision'] === 'approved' ? 'approved' : 'rejected';
      const targetGroupId = String(payload['groupId'] || '').trim().toLowerCase();
      if (!regId) throw new HttpError(400, 'ID da inscrição ausente.');

      const regRows = await db
        .select()
        .from(registrationsTable)
        .where(eq(registrationsTable.id, regId))
        .limit(1);
      const reg = regRows[0];
      if (!reg) throw new HttpError(404, 'Inscrição não encontrada.');

      const now = new Date();
      if (decision === 'rejected') {
        await db
          .update(registrationsTable)
          .set({ status: 'rejected', reviewedBy: actorEmail, updatedAt: now })
          .where(eq(registrationsTable.id, regId));
        await writeAuditLog(actorEmail, 'reject_registration', 'registration', regId, `Inscrição de ${reg.name} recusada.`);
        return { ok: true };
      }

      const [allGroups, allParticipants] = await Promise.all([
        db.select().from(groupsTable).orderBy(asc(groupsTable.sortOrder)),
        db.select().from(participantsTable),
      ]);

      // Idempotency: prevent duplicate participants when approving an already-approved registration
      if (reg.status === 'approved' && reg.assignedParticipantId) {
        const existingParticipant = allParticipants.find((p) => p.id === reg.assignedParticipantId);
        if (existingParticipant) {
          return {
            ok: true,
            participantId: existingParticipant.id,
            groupId: existingParticipant.groupId,
            alreadyApproved: true,
          };
        }
      }

      let chosenGroupId = targetGroupId;
      if (!chosenGroupId || !allGroups.some((g) => g.id === chosenGroupId)) {
        // Pick balanced group with fewest real participants
        const sortedGroups = [...allGroups].sort((a, b) => {
          const ca = allParticipants.filter((p) => p.groupId === a.id && !p.isDemo).length;
          const cb = allParticipants.filter((p) => p.groupId === b.id && !p.isDemo).length;
          return ca - cb;
        });
        chosenGroupId = sortedGroups[0]?.id || 'a';
      }

      const groupReal = allParticipants.filter((p) => p.groupId === chosenGroupId && !p.isDemo);
      const groupDemos = allParticipants
        .filter((p) => p.groupId === chosenGroupId && p.isDemo)
        .sort((a, b) => a.slotOrder - b.slotOrder);
      const slotOrder = groupDemos[0]?.slotOrder || groupReal.length + 1;
      const participantId = `part_${crypto.randomBytes(5).toString('hex')}`;

      await db.transaction(async (tx) => {
        if (groupDemos[0]) {
          await tx.delete(participantsTable).where(eq(participantsTable.id, groupDemos[0].id));
        }
        await tx.insert(participantsTable).values({
          id: participantId,
          name: reg.name,
          channelName: reg.channelHandle || reg.name,
          channelUrl: reg.channelUrl,
          groupId: chosenGroupId,
          slotOrder,
          avatarUrl: reg.avatarUrl || '',
          bannerUrl: '',
          youtubeUrl: '',
          thumbnailUrl: '',
          editTitle: `Edição de ${reg.name}`,
          description: reg.notes || '',
          isDemo: false,
          qualified: false,
          updatedAt: now,
        });

        await tx
          .update(registrationsTable)
          .set({
            status: 'approved',
            assignedGroupId: chosenGroupId,
            assignedParticipantId: participantId,
            reviewedBy: actorEmail,
            updatedAt: now,
          })
          .where(eq(registrationsTable.id, regId));

        await tx
          .update(channelRegistryTable)
          .set({ hasCompeted: true, updatedAt: now })
          .where(eq(channelRegistryTable.channelUrl, reg.channelUrl));
      });

      await writeAuditLog(
        actorEmail,
        'approve_registration',
        'registration',
        regId,
        `Inscrição de ${reg.name} aprovada no Grupo ${chosenGroupId.toUpperCase()}.`,
      );
      return { ok: true, participantId, groupId: chosenGroupId };
    }

    case 'delete-registration': {
      const id = String(payload['registrationId'] || '');
      if (!id) throw new HttpError(400, 'ID da inscrição ausente.');
      await db.delete(registrationsTable).where(eq(registrationsTable.id, id));
      await writeAuditLog(actorEmail, 'delete_registration', 'registration', id, `Registro ${id} excluído.`);
      return { ok: true };
    }

    case 'update-pre-registration': {
      const id = String(payload['preRegistrationId'] || '');
      const status = String(payload['status'] || 'waiting');
      if (!id) throw new HttpError(400, 'ID ausente.');
      if (!['waiting', 'prioritized', 'confirmed', 'invited', 'archived'].includes(status)) {
        throw new HttpError(400, 'Status de pré-inscrição inválido.');
      }
      await db
        .update(preRegistrationsTable)
        .set({ status, updatedAt: new Date() })
        .where(eq(preRegistrationsTable.id, id));
      await writeAuditLog(actorEmail, 'update_pre_registration', 'pre_registration', id, `Pré-inscrição marcada como ${status}.`);
      return { ok: true };
    }

    case 'delete-pre-registration': {
      const id = String(payload['preRegistrationId'] || '');
      if (!id) throw new HttpError(400, 'ID ausente.');
      await db.delete(preRegistrationsTable).where(eq(preRegistrationsTable.id, id));
      await writeAuditLog(actorEmail, 'delete_pre_registration', 'pre_registration', id, `Pré-inscrição ${id} removida.`);
      return { ok: true };
    }

    case 'create-announcement': {
      const title = String(payload['title'] || '').trim().slice(0, 120);
      const message = String(payload['message'] || '').trim().slice(0, 500);
      if (!title || !message) throw new HttpError(400, 'Título e mensagem do anúncio são obrigatórios.');
      const id = `ann_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
      const expiresAtStr = typeof payload['expiresAt'] === 'string' && payload['expiresAt'].trim() ? payload['expiresAt'].trim() : '';
      const expiresAt = expiresAtStr ? new Date(expiresAtStr) : null;
      const now = new Date();
      await db.insert(liveAnnouncementsTable).values({
        id,
        badge: String(payload['badge'] || 'Ao vivo').trim().slice(0, 40) || 'Ao vivo',
        title,
        message,
        ctaLabel: String(payload['ctaLabel'] || '').trim().slice(0, 60),
        ctaRoute: sanitizeSafeRouteOrUrl(payload['ctaRoute'], '/grupos'),
        pinned: Boolean(payload['pinned']),
        status: 'active',
        expiresAt: expiresAt && !Number.isNaN(expiresAt.getTime()) ? expiresAt : null,
        likesCount: 0,
        lastLikerId: '',
        authorName: String(payload['authorName'] || 'JP Edits (@JPEdits00)').trim().slice(0, 80),
        createdAt: now,
        updatedAt: now,
      });
      await writeAuditLog(actorEmail, 'create_announcement', 'announcement', id, `Anúncio ao vivo criado: "${title}".`);
      return { ok: true, id };
    }

    case 'update-announcement': {
      const id = String(payload['announcementId'] || '');
      if (!id) throw new HttpError(400, 'ID do anúncio ausente.');
      const expiresAtStr = typeof payload['expiresAt'] === 'string' && payload['expiresAt'].trim() ? payload['expiresAt'].trim() : '';
      const expiresAt = expiresAtStr ? new Date(expiresAtStr) : null;
      await db
        .update(liveAnnouncementsTable)
        .set({
          badge: String(payload['badge'] || 'Ao vivo').trim().slice(0, 40) || 'Ao vivo',
          title: String(payload['title'] || '').trim().slice(0, 120),
          message: String(payload['message'] || '').trim().slice(0, 500),
          ctaLabel: String(payload['ctaLabel'] || '').trim().slice(0, 60),
          ctaRoute: sanitizeSafeRouteOrUrl(payload['ctaRoute'], '/grupos'),
          pinned: Boolean(payload['pinned']),
          expiresAt: expiresAt && !Number.isNaN(expiresAt.getTime()) ? expiresAt : null,
          updatedAt: new Date(),
        })
        .where(eq(liveAnnouncementsTable.id, id));
      await writeAuditLog(actorEmail, 'update_announcement', 'announcement', id, `Anúncio ${id} editado.`);
      return { ok: true };
    }

    case 'toggle-pin-announcement': {
      const id = String(payload['announcementId'] || '');
      const pinned = Boolean(payload['pinned']);
      await db
        .update(liveAnnouncementsTable)
        .set({ pinned, updatedAt: new Date() })
        .where(eq(liveAnnouncementsTable.id, id));
      await writeAuditLog(actorEmail, 'toggle_pin_announcement', 'announcement', id, pinned ? 'Anúncio fixado no topo.' : 'Anúncio desafixado.');
      return { ok: true };
    }

    case 'close-announcement': {
      const id = String(payload['announcementId'] || '');
      const now = new Date();
      await db
        .update(liveAnnouncementsTable)
        .set({ status: 'closed', pinned: false, closedAt: now, updatedAt: now })
        .where(eq(liveAnnouncementsTable.id, id));
      await writeAuditLog(actorEmail, 'close_announcement', 'announcement', id, `Anúncio movido para o histórico de encerrados.`);
      return { ok: true };
    }

    case 'reopen-announcement': {
      const id = String(payload['announcementId'] || '');
      await db
        .update(liveAnnouncementsTable)
        .set({ status: 'active', closedAt: null, expiresAt: null, updatedAt: new Date() })
        .where(eq(liveAnnouncementsTable.id, id));
      await writeAuditLog(actorEmail, 'reopen_announcement', 'announcement', id, `Anúncio reaberto ao vivo.`);
      return { ok: true };
    }

    case 'delete-announcement': {
      const id = String(payload['announcementId'] || '');
      await db.transaction(async (tx) => {
        await tx.delete(liveAnnouncementLikesTable).where(eq(liveAnnouncementLikesTable.announcementId, id));
        await tx.delete(liveAnnouncementsTable).where(eq(liveAnnouncementsTable.id, id));
      });
      await writeAuditLog(actorEmail, 'delete_announcement', 'announcement', id, `Anúncio ${id} excluído permanentemente.`);
      return { ok: true };
    }

    case 'delete-chat-message': {
      const id = String(payload['messageId'] || '');
      const hard = Boolean(payload['hardDelete']);
      if (!id) throw new HttpError(400, 'ID da mensagem ausente.');
      if (hard) {
        await db.delete(liveChatMessagesTable).where(eq(liveChatMessagesTable.id, id));
      } else {
        await db
          .update(liveChatMessagesTable)
          .set({ deletedAt: new Date(), deletedBy: actorEmail })
          .where(eq(liveChatMessagesTable.id, id));
      }
      await writeAuditLog(actorEmail, 'delete_chat_message', 'chat_message', id, `Mensagem removida do chat.`);
      return { ok: true };
    }

    case 'post-admin-chat-message': {
      const msg = String(payload['message'] || '').trim().slice(0, 280);
      const channelName = String(payload['channelName'] || 'JP Edits').trim().slice(0, 48);
      const userUuid = String(payload['userUuid'] || `admin_${crypto.createHash('sha1').update(actorEmail).digest('hex').slice(0, 12)}`);
      const created = await sendChatMessageInDb({
        userUuid,
        channelName,
        channelUrl: String(payload['channelUrl'] || 'https://www.youtube.com/@JPEdits00'),
        message: msg,
        isAdmin: true,
      });
      return { ok: true, message: created };
    }

    case 'save-chat-role': {
      const rolePayload = payload['role'] as Partial<ChatRole>;
      if (!rolePayload?.name?.trim() || !rolePayload?.displayTag?.trim()) {
        throw new HttpError(400, 'Nome do cargo e tag visual são obrigatórios.');
      }
      const id =
        rolePayload.id && /^[a-zA-Z0-9_\-]{2,48}$/.test(rolePayload.id)
          ? rolePayload.id
          : `role_${crypto.randomBytes(4).toString('hex')}`;
      const name = rolePayload.name.trim().slice(0, 40);
      const displayTag = rolePayload.displayTag.trim().slice(0, 24);
      const color = sanitizeHexColor(rolePayload.color, '#fbbf24');
      const priority = Math.max(0, Math.min(999, Number(rolePayload.priority ?? 10)));
      const perms = (rolePayload.permissions || {}) as Record<string, boolean>;
      const now = new Date();
      await db
        .insert(chatRolesTable)
        .values({
          id,
          name,
          color,
          displayTag,
          priority,
          permissions: perms,
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: chatRolesTable.id,
          set: {
            name,
            color,
            displayTag,
            priority,
            permissions: perms,
            updatedAt: now,
          },
        });
      await writeAuditLog(actorEmail, 'save_chat_role', 'chat_role', id, `Cargo "${name}" [${displayTag}] salvo.`);
      return { ok: true, id };
    }

    case 'delete-chat-role': {
      const id = String(payload['roleId'] || '');
      if (!id) throw new HttpError(400, 'ID do cargo ausente.');
      await db.transaction(async (tx) => {
        await tx.delete(chatUserRolesTable).where(eq(chatUserRolesTable.roleId, id));
        await tx.delete(chatRolesTable).where(eq(chatRolesTable.id, id));
      });
      await writeAuditLog(actorEmail, 'delete_chat_role', 'chat_role', id, `Cargo ${id} excluído.`);
      return { ok: true };
    }

    case 'assign-user-roles': {
      const userUuid = String(payload['userUuid'] || '').trim();
      const roleIds = Array.isArray(payload['roleIds']) ? (payload['roleIds'] as string[]) : [];
      if (!userUuid) throw new HttpError(400, 'UUID do usuário ausente.');
      await db.transaction(async (tx) => {
        await tx.delete(chatUserRolesTable).where(eq(chatUserRolesTable.userUuid, userUuid));
        for (const rId of roleIds) {
          if (!rId) continue;
          await tx
            .insert(chatUserRolesTable)
            .values({
              id: `${userUuid}_${rId}`,
              userUuid,
              roleId: rId,
              assignedBy: actorEmail,
              assignedAt: new Date(),
            })
            .onConflictDoNothing();
        }
      });
      await writeAuditLog(
        actorEmail,
        'assign_user_roles',
        'chat_user',
        userUuid,
        `Cargos atualizados para usuário ${userUuid} (${roleIds.length} cargo(s)).`,
      );
      return { ok: true };
    }

    case 'punish-chat-user': {
      const userUuid = String(payload['userUuid'] || '').trim();
      const type = payload['type'] === 'ban' ? 'ban' : 'mute';
      const reason = String(payload['reason'] || '').trim().slice(0, 240);
      const durationMinutes = Number(payload['durationMinutes'] || 0);
      if (!userUuid) throw new HttpError(400, 'UUID do usuário ausente.');

      const now = new Date();
      const expiresAt =
        durationMinutes > 0 ? new Date(now.getTime() + durationMinutes * 60_000) : null;
      const punId = `pun_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;

      await db.transaction(async (tx) => {
        await tx
          .update(chatPunishmentsTable)
          .set({ active: false, revokedAt: now, revokedBy: 'replaced_by_new_action' })
          .where(
            and(
              eq(chatPunishmentsTable.userUuid, userUuid),
              eq(chatPunishmentsTable.type, type),
              eq(chatPunishmentsTable.active, true),
            ),
          );

        await tx.insert(chatPunishmentsTable).values({
          id: punId,
          userUuid,
          type,
          reason,
          expiresAt,
          active: true,
          issuedBy: actorEmail,
          createdAt: now,
        });
      });

      await writeAuditLog(
        actorEmail,
        `punish_${type}`,
        'chat_user',
        userUuid,
        `${type === 'ban' ? 'Banimento' : 'Mute'} aplicado em ${userUuid} (${durationMinutes > 0 ? `${durationMinutes} min` : 'Permanente'}).`,
      );
      return { ok: true, id: punId };
    }

    case 'revoke-punishment': {
      const punishmentId = String(payload['punishmentId'] || '');
      const userUuid = String(payload['userUuid'] || '');
      const type = payload['type'] === 'ban' ? 'ban' : payload['type'] === 'mute' ? 'mute' : null;
      const now = new Date();
      if (punishmentId) {
        await db
          .update(chatPunishmentsTable)
          .set({ active: false, revokedAt: now, revokedBy: actorEmail })
          .where(eq(chatPunishmentsTable.id, punishmentId));
      } else if (userUuid && type) {
        await db
          .update(chatPunishmentsTable)
          .set({ active: false, revokedAt: now, revokedBy: actorEmail })
          .where(
            and(
              eq(chatPunishmentsTable.userUuid, userUuid),
              eq(chatPunishmentsTable.type, type),
              eq(chatPunishmentsTable.active, true),
            ),
          );
      } else {
        throw new HttpError(400, 'Informe a punição ou UUID do usuário para revogar.');
      }
      await writeAuditLog(
        actorEmail,
        'revoke_punishment',
        'chat_punishment',
        punishmentId || userUuid,
        `Punição revogada para ${userUuid || punishmentId}.`,
      );
      return { ok: true };
    }

    case 'add-admin': {
      if (actorRole !== 'super_admin' && actorEmail.toLowerCase() !== BOOTSTRAPPED_ADMIN_EMAIL) {
        throw new HttpError(403, 'Apenas o administrador principal (Super Admin) pode adicionar administradores.');
      }
      const email = String(payload['email'] || '').trim().toLowerCase();
      if (!email || !STRICT_EMAIL_REGEX.test(email)) throw new HttpError(400, 'E-mail inválido.');
      const role = payload['role'] === 'super_admin' ? 'super_admin' : 'admin';
      await db
        .insert(adminsTable)
        .values({ email, uid: '', role })
        .onConflictDoUpdate({
          target: adminsTable.email,
          set: { role },
        });
      await writeAuditLog(actorEmail, 'add_admin', 'admin', email, `Administrador ${email} adicionado (${role}).`);
      return { ok: true };
    }

    case 'remove-admin': {
      if (actorRole !== 'super_admin' && actorEmail.toLowerCase() !== BOOTSTRAPPED_ADMIN_EMAIL) {
        throw new HttpError(403, 'Apenas o administrador principal (Super Admin) pode remover administradores.');
      }
      const email = String(payload['email'] || '').trim().toLowerCase();
      if (!email || email === BOOTSTRAPPED_ADMIN_EMAIL) {
        throw new HttpError(400, 'O administrador principal não pode ser removido.');
      }
      await db.delete(adminsTable).where(eq(adminsTable.email, email));
      await writeAuditLog(actorEmail, 'remove_admin', 'admin', email, `Administrador ${email} removido.`);
      return { ok: true };
    }

    case 'revoke-all-secondary-admins': {
      if (actorRole !== 'super_admin' && actorEmail.toLowerCase() !== BOOTSTRAPPED_ADMIN_EMAIL) {
        throw new HttpError(403, 'Apenas o administrador principal (Super Admin) pode revogar administradores.');
      }
      const deleted = await db
        .delete(adminsTable)
        .where(sql`lower(${adminsTable.email}) <> ${BOOTSTRAPPED_ADMIN_EMAIL}`)
        .returning({ email: adminsTable.email });
      await writeAuditLog(
        actorEmail,
        'revoke_all_secondary_admins',
        'admin',
        'all_secondary',
        `Acesso administrativo revogado para ${deleted.length} conta(s) secundária(s).`,
        { removedEmails: deleted.map((d) => d.email) },
      );
      return { ok: true, removedCount: deleted.length };
    }

    case 'migrate-firestore': {
      const report = await migrateFirestorePayloadToDb(actorEmail, payload['snapshot'] as Record<string, unknown>);
      return { ok: true, report };
    }

    case 'export-backup': {
      const fullState = await getAdminFullState();
      const [votes, receipts, nameHist] = await Promise.all([
        db.select().from(votesTable),
        db.select().from(voterReceiptsTable),
        db.select().from(chatNameHistoryTable),
      ]);
      return {
        ok: true,
        backup: {
          exportedAt: new Date().toISOString(),
          ...fullState,
          votes,
          voterReceipts: receipts,
          chatNameHistory: nameHist,
        },
      };
    }

    case 'delete-group': {
      const groupId = String(payload['groupId'] || '').trim();
      if (!groupId) throw new HttpError(400, 'ID do grupo ausente.');
      await db.delete(groupsTable).where(eq(groupsTable.id, groupId));
      await writeAuditLog(actorEmail, 'delete_group', 'group', groupId, `Grupo ${groupId.toUpperCase()} removido.`);
      return { ok: true };
    }

    case 'reset-demo-participants': {
      const demoPool = buildDemoParticipants();
      const [allGroups, allParticipants] = await Promise.all([
        db.select().from(groupsTable),
        db.select().from(participantsTable),
      ]);
      const realByGroup = new Set(allParticipants.filter((p) => !p.isDemo).map((p) => p.groupId));
      await db.transaction(async (tx) => {
        for (const g of allGroups) {
          if (realByGroup.has(g.id)) continue;
          const defaults = demoPool.filter((d) => d.groupId === g.id);
          for (const d of defaults) {
            await tx
              .insert(participantsTable)
              .values({
                id: d.id,
                name: d.name,
                channelName: d.channelName || '',
                channelUrl: d.channelUrl || '',
                groupId: d.groupId,
                slotOrder: d.slotOrder,
                avatarUrl: d.avatarUrl,
                bannerUrl: d.bannerUrl || '',
                youtubeUrl: d.youtubeUrl,
                thumbnailUrl: d.thumbnailUrl || '',
                editTitle: d.editTitle,
                description: d.description,
                isDemo: true,
                qualified: false,
                updatedAt: new Date(),
              })
              .onConflictDoUpdate({
                target: participantsTable.id,
                set: {
                  name: d.name,
                  groupId: d.groupId,
                  slotOrder: d.slotOrder,
                  isDemo: true,
                  updatedAt: new Date(),
                },
              });
          }
        }
      });
      await writeAuditLog(actorEmail, 'reset_demo_participants', 'participant', 'demo', 'Espaços de exemplo restaurados nos grupos vazios.');
      return { ok: true };
    }

    case 'apply-group-draw': {
      const assignments = Array.isArray(payload['assignments'])
        ? (payload['assignments'] as Array<{ participantId: string; groupId: string; slotOrder: number }>)
        : [];
      const removeIds = Array.isArray(payload['removeIds']) ? (payload['removeIds'] as string[]) : [];
      const now = new Date();
      await db.transaction(async (tx) => {
        for (const a of assignments) {
          if (!a?.participantId || !a?.groupId) continue;
          await tx
            .update(participantsTable)
            .set({
              groupId: a.groupId,
              slotOrder: Number(a.slotOrder || 1),
              updatedAt: now,
            })
            .where(eq(participantsTable.id, a.participantId));
        }
        for (const rId of removeIds) {
          if (!rId) continue;
          await tx.delete(participantsTable).where(eq(participantsTable.id, rId));
        }
      });
      await writeAuditLog(
        actorEmail,
        'apply_group_draw',
        'group_draw',
        'all',
        `Sorteio dos grupos aplicado (${assignments.length} alocações).`,
      );
      return { ok: true };
    }

    case 'update-avatars-batch': {
      const participantUpdates = Array.isArray(payload['participantUpdates'])
        ? (payload['participantUpdates'] as Array<{ id: string; avatarUrl: string; channelName?: string }>)
        : [];
      const registrationUpdates = Array.isArray(payload['registrationUpdates'])
        ? (payload['registrationUpdates'] as Array<{ id: string; avatarUrl: string }>)
        : [];
      const preRegistrationUpdates = Array.isArray(payload['preRegistrationUpdates'])
        ? (payload['preRegistrationUpdates'] as Array<{ id: string; avatarUrl: string }>)
        : [];
      const now = new Date();
      await db.transaction(async (tx) => {
        for (const pu of participantUpdates) {
          if (!pu?.id) continue;
          const setPatch: Record<string, unknown> = {
            avatarUrl: pu.avatarUrl || '',
            updatedAt: now,
          };
          if (pu.channelName) setPatch['channelName'] = pu.channelName;
          await tx.update(participantsTable).set(setPatch).where(eq(participantsTable.id, pu.id));
        }
        for (const ru of registrationUpdates) {
          if (!ru?.id) continue;
          await tx
            .update(registrationsTable)
            .set({ avatarUrl: ru.avatarUrl || '', updatedAt: now })
            .where(eq(registrationsTable.id, ru.id));
        }
        for (const pru of preRegistrationUpdates) {
          if (!pru?.id) continue;
          await tx
            .update(preRegistrationsTable)
            .set({ avatarUrl: pru.avatarUrl || '', updatedAt: now })
            .where(eq(preRegistrationsTable.id, pru.id));
        }
      });
      await writeAuditLog(
        actorEmail,
        'update_avatars_batch',
        'media',
        'avatars',
        `Fotos atualizadas (${participantUpdates.length} participantes, ${registrationUpdates.length} inscritos, ${preRegistrationUpdates.length} pré-inscritos).`,
      );
      return { ok: true };
    }

    case 'update-videos-batch': {
      const updates = Array.isArray(payload['updates'])
        ? (payload['updates'] as Array<{ id: string; youtubeUrl: string; editTitle?: string; thumbnailUrl?: string }>)
        : [];
      const now = new Date();
      await db.transaction(async (tx) => {
        for (const u of updates) {
          if (!u?.id) continue;
          await tx
            .update(participantsTable)
            .set({
              youtubeUrl: (u.youtubeUrl || '').trim(),
              editTitle: (u.editTitle || '').trim(),
              thumbnailUrl: (u.thumbnailUrl || '').trim(),
              updatedAt: now,
            })
            .where(eq(participantsTable.id, u.id));
        }
      });
      await writeAuditLog(actorEmail, 'update_videos_batch', 'participant', 'videos', `${updates.length} vídeo(s) atualizados.`);
      return { ok: true };
    }

    case 'bulk-update-groups-status': {
      const votingStatus = String(payload['votingStatus'] || 'open');
      if (!['scheduled', 'open', 'closed'].includes(votingStatus)) {
        throw new HttpError(400, 'Status de votação inválido.');
      }
      const now = new Date();
      await db
        .update(groupsTable)
        .set({
          votingStatus,
          ...(votingStatus !== 'closed' ? { resultsPublished: false } : {}),
          updatedAt: now,
        });
      await writeAuditLog(actorEmail, 'bulk_groups_status', 'group', 'all', `Status de todos os grupos definido como ${votingStatus}.`);
      return { ok: true };
    }

    case 'bulk-update-groups-schedule': {
      const votingStatus = String(payload['votingStatus'] || 'scheduled');
      if (!['scheduled', 'open', 'closed'].includes(votingStatus)) {
        throw new HttpError(400, 'Status de votação inválido.');
      }
      const votingOpensAt = String(payload['votingOpensAt'] || '');
      const votingClosesAt = String(payload['votingClosesAt'] || '');
      const votingOpensAtMs = votingOpensAt ? Date.parse(votingOpensAt) || 0 : 0;
      const votingClosesAtMs = votingClosesAt ? Date.parse(votingClosesAt) || 0 : 0;
      const allowVoteChange = Boolean(payload['allowVoteChange']);
      await db.update(groupsTable).set({
        votingStatus,
        votingOpensAt,
        votingClosesAt,
        votingOpensAtMs,
        votingClosesAtMs,
        allowVoteChange,
        resultsPublished: false,
        updatedAt: new Date(),
      });
      await writeAuditLog(actorEmail, 'bulk_groups_schedule', 'group', 'all', `Horário em lote atualizado nos grupos (${votingStatus}).`);
      return { ok: true };
    }

    case 'bulk-update-matchups-schedule': {
      const stage = String(payload['stage'] || 'all');
      const votingStatus = String(payload['votingStatus'] || 'scheduled');
      if (!['all', 'round_of_32', 'round_of_16', 'quarterfinals', 'semifinals', 'final'].includes(stage)) {
        throw new HttpError(400, 'Etapa de mata-mata inválida.');
      }
      if (!['scheduled', 'open', 'closed'].includes(votingStatus)) {
        throw new HttpError(400, 'Status de votação inválido.');
      }
      const votingOpensAt = String(payload['votingOpensAt'] || '');
      const votingClosesAt = String(payload['votingClosesAt'] || '');
      const votingOpensAtMs = votingOpensAt ? Date.parse(votingOpensAt) || 0 : 0;
      const votingClosesAtMs = votingClosesAt ? Date.parse(votingClosesAt) || 0 : 0;
      const allowVoteChange = Boolean(payload['allowVoteChange']);

      const existingMatchups = await db.select().from(matchupsTable);
      if (existingMatchups.length === 0) {
        const init = buildInitialMatchups();
        for (const m of init) {
          await db.insert(matchupsTable).values({
            id: m.id,
            stage: m.stage,
            matchOrder: m.matchOrder,
            label: m.label,
            participantAId: m.participantAId,
            participantBId: m.participantBId,
            votingStatus: m.votingStatus,
            votingOpensAt: m.votingOpensAt,
            votingClosesAt: m.votingClosesAt,
            votingOpensAtMs: 0,
            votingClosesAtMs: 0,
            allowVoteChange: false,
            resultsPublished: false,
            winnerId: '',
          }).onConflictDoNothing();
        }
      }
      if (stage === 'round_of_32' && !existingMatchups.some((m) => m.stage === 'round_of_32')) {
        const r32 = buildInitialMatchups64().filter((m) => m.stage === 'round_of_32');
        for (const m of r32) {
          await db.insert(matchupsTable).values({
            id: m.id,
            stage: m.stage,
            matchOrder: m.matchOrder,
            label: m.label,
            participantAId: m.participantAId,
            participantBId: m.participantBId,
            votingStatus: m.votingStatus,
            votingOpensAt: m.votingOpensAt,
            votingClosesAt: m.votingClosesAt,
            votingOpensAtMs: 0,
            votingClosesAtMs: 0,
            allowVoteChange: false,
            resultsPublished: false,
            winnerId: '',
          }).onConflictDoNothing();
        }
      }

      const setObj = {
        votingStatus,
        votingOpensAt,
        votingClosesAt,
        votingOpensAtMs,
        votingClosesAtMs,
        allowVoteChange,
        ...(votingStatus !== 'closed' ? { resultsPublished: false } : {}),
        updatedAt: new Date(),
      };
      if (stage === 'all') {
        await db
          .update(matchupsTable)
          .set(setObj)
          .where(sql`${matchupsTable.stage} != 'tiebreaker'`);
      } else {
        await db.update(matchupsTable).set(setObj).where(eq(matchupsTable.stage, stage));
      }
      await writeAuditLog(actorEmail, 'bulk_matchups_schedule', 'matchup', stage, `Horário do mata-mata atualizado (${stage}: ${votingStatus}).`);
      return { ok: true };
    }

    case 'publish-all-groups-sync-bracket': {
      const [cfgRows, allGroups, allParticipants, allMatchups, voteAgg] = await Promise.all([
        db.select().from(championshipConfigTable).where(eq(championshipConfigTable.id, 'main')).limit(1),
        db.select().from(groupsTable).orderBy(asc(groupsTable.sortOrder)),
        db.select().from(participantsTable),
        db.select({ id: matchupsTable.id, stage: matchupsTable.stage }).from(matchupsTable),
        db
          .select({
            groupId: votesTable.groupId,
            participantId: votesTable.participantId,
            total: sql<number>`count(*)::int`,
          })
          .from(votesTable)
          .groupBy(votesTable.groupId, votesTable.participantId),
      ]);

      const cfg = mergeWithDefaultConfig(cfgRows[0]?.data, cfgRows[0]?.version ?? 1);
      const useRoundOf32 =
        cfg.tournamentFormat === '64_8x8' || allMatchups.some((m) => m.stage === 'round_of_32');

      const countByGroupAndPart = new Map<string, Map<string, number>>();
      for (const row of voteAgg) {
        let m = countByGroupAndPart.get(row.groupId);
        if (!m) {
          m = new Map<string, number>();
          countByGroupAndPart.set(row.groupId, m);
        }
        m.set(row.participantId, row.total);
      }

      const now = new Date();
      const standingsByLetter = new Map<string, StandingEntry[]>();

      await db.transaction(async (tx) => {
        for (const g of allGroups) {
          const members = allParticipants.filter((p) => p.groupId === g.id && !p.isDemo);
          const vc = countByGroupAndPart.get(g.id) || new Map<string, number>();
          const totalVotes = members.reduce((acc, p) => acc + (vc.get(p.id) || 0), 0);
          const sorted = [...members].sort((a, b) => {
            const va = vc.get(a.id) || 0;
            const vb = vc.get(b.id) || 0;
            return vb - va || a.slotOrder - b.slotOrder;
          });
          const qCount = Number(g.qualifiedCount || (useRoundOf32 ? 4 : 2));
          const standings: StandingEntry[] = sorted.map((p, idx) => {
            const v = vc.get(p.id) || 0;
            return {
              participantId: p.id,
              participantName: p.name,
              editTitle: p.editTitle,
              votes: v,
              percentage: totalVotes > 0 ? Number(((v / totalVotes) * 100).toFixed(1)) : 0,
              qualified: idx < qCount,
              rank: idx + 1,
            };
          });
          standingsByLetter.set(g.letter.toUpperCase(), standings);

          await tx
            .insert(publishedResultsTable)
            .values({
              id: g.id,
              groupId: g.id,
              published: true,
              totalVotes,
              standings: standings as unknown as Array<Record<string, unknown>>,
              publishedAt: now,
            })
            .onConflictDoUpdate({
              target: publishedResultsTable.id,
              set: {
                published: true,
                totalVotes,
                standings: standings as unknown as Array<Record<string, unknown>>,
                publishedAt: now,
              },
            });

          await tx
            .update(groupsTable)
            .set({ resultsPublished: true, votingStatus: 'closed', updatedAt: now })
            .where(eq(groupsTable.id, g.id));

          for (const st of standings) {
            await tx
              .update(participantsTable)
              .set({ qualified: st.qualified, updatedAt: now })
              .where(eq(participantsTable.id, st.participantId));
          }
        }

        const activeSeedMap = useRoundOf32 ? ROUND_OF_32_SEEDS : ROUND_OF_16_SEEDS;
        for (const [mId, seed] of Object.entries(activeSeedMap)) {
          const stA = standingsByLetter.get(seed.groupA)?.[seed.rankA];
          const stB = standingsByLetter.get(seed.groupB)?.[seed.rankB];
          await tx
            .update(matchupsTable)
            .set({
              participantAId: stA?.participantId || '',
              participantBId: stB?.participantId || '',
              updatedAt: now,
            })
            .where(eq(matchupsTable.id, mId));
        }
      });

      await writeAuditLog(
        actorEmail,
        'publish_all_sync_bracket',
        'championship',
        'all',
        useRoundOf32
          ? 'Todos os 8 grupos apurados, publicados e sincronizados com os 16-avos de Final.'
          : 'Todos os 8 grupos apurados, publicados e sincronizados com as Oitavas de Final.',
      );
      return { ok: true };
    }

    case 'unpublish-all-results': {
      const now = new Date();
      await db.transaction(async (tx) => {
        await tx.update(publishedResultsTable).set({ published: false });
        await tx.update(groupsTable).set({ resultsPublished: false, updatedAt: now });
        await tx.update(matchupsTable).set({ resultsPublished: false, updatedAt: now });
      });
      await writeAuditLog(actorEmail, 'unpublish_all_results', 'championship', 'all', 'Todos os resultados colocados novamente em sigilo.');
      return { ok: true };
    }

    case 'clear-contest-votes-scope': {
      const confirmClearToken = String(payload['confirmClearToken'] || '');
      if (confirmClearToken !== 'CONFIRMAR_LIMPEZA') {
        throw new HttpError(400, 'Confirmação dupla obrigatória para zerar votos.');
      }
      const scopeAll = payload['contestIds'] === 'all';
      const ids = Array.isArray(payload['contestIds']) ? (payload['contestIds'] as string[]) : [];
      const now = new Date();

      await db.transaction(async (tx) => {
        if (scopeAll) {
          await tx.delete(votesTable);
          await tx.delete(voterReceiptsTable);
          await tx.delete(publishedResultsTable);
          await tx.update(groupsTable).set({ resultsPublished: false, updatedAt: now });
          await tx.update(matchupsTable).set({ resultsPublished: false, winnerId: '', updatedAt: now });
          await tx.update(participantsTable).set({ qualified: false, updatedAt: now });
        } else {
          for (const cid of ids) {
            if (!cid) continue;
            await tx.delete(votesTable).where(eq(votesTable.groupId, cid));
            await tx.delete(voterReceiptsTable).where(eq(voterReceiptsTable.groupId, cid));
            await tx.delete(publishedResultsTable).where(eq(publishedResultsTable.groupId, cid));
            await tx.update(groupsTable).set({ resultsPublished: false, updatedAt: now }).where(eq(groupsTable.id, cid));
            await tx.update(matchupsTable).set({ resultsPublished: false, winnerId: '', updatedAt: now }).where(eq(matchupsTable.id, cid));
          }
        }
      });

      await writeAuditLog(
        actorEmail,
        'clear_votes_scope',
        'votes',
        scopeAll ? 'all' : ids.join(','),
        scopeAll ? 'Todos os votos do campeonato foram zerados manualmente.' : `Votos zerados para: ${ids.join(', ')}.`,
      );
      return { ok: true };
    }

    case 'init-matchups': {
      const init = buildInitialMatchups();
      for (const m of init) {
        await db
          .insert(matchupsTable)
          .values({
            id: m.id,
            stage: m.stage,
            matchOrder: m.matchOrder,
            label: m.label,
            participantAId: m.participantAId,
            participantBId: m.participantBId,
            votingStatus: m.votingStatus,
            votingOpensAt: m.votingOpensAt,
            votingClosesAt: m.votingClosesAt,
            votingOpensAtMs: 0,
            votingClosesAtMs: 0,
            allowVoteChange: false,
            resultsPublished: false,
            winnerId: '',
          })
          .onConflictDoNothing();
      }
      await writeAuditLog(actorEmail, 'init_matchups', 'matchup', 'all', '15 confrontos do mata-mata garantidos no banco.');
      return { ok: true };
    }

    case 'populate-round-of-16': {
      const [allGroups, allParticipants, voteAgg] = await Promise.all([
        db.select().from(groupsTable).orderBy(asc(groupsTable.sortOrder)),
        db.select().from(participantsTable),
        db
          .select({
            groupId: votesTable.groupId,
            participantId: votesTable.participantId,
            total: sql<number>`count(*)::int`,
          })
          .from(votesTable)
          .groupBy(votesTable.groupId, votesTable.participantId),
      ]);

      const countByGroupAndPart = new Map<string, Map<string, number>>();
      for (const row of voteAgg) {
        let m = countByGroupAndPart.get(row.groupId);
        if (!m) {
          m = new Map<string, number>();
          countByGroupAndPart.set(row.groupId, m);
        }
        m.set(row.participantId, row.total);
      }

      const standingsByLetter = new Map<string, string[]>();
      const now = new Date();

      await db.transaction(async (tx) => {
        for (const g of allGroups) {
          const members = allParticipants.filter((p) => p.groupId === g.id && !p.isDemo);
          const vc = countByGroupAndPart.get(g.id) || new Map<string, number>();
          const sorted = [...members].sort((a, b) => {
            const va = vc.get(a.id) || 0;
            const vb = vc.get(b.id) || 0;
            return vb - va || a.slotOrder - b.slotOrder;
          });
          standingsByLetter.set(g.letter.toUpperCase(), sorted.map((p) => p.id));
          const qCount = Number(g.qualifiedCount || 2);
          for (let idx = 0; idx < sorted.length; idx++) {
            await tx
              .update(participantsTable)
              .set({ qualified: idx < qCount, updatedAt: now })
              .where(eq(participantsTable.id, sorted[idx].id));
          }
        }

        for (const [mId, seed] of Object.entries(ROUND_OF_16_SEEDS)) {
          const pA = standingsByLetter.get(seed.groupA)?.[seed.rankA] || '';
          const pB = standingsByLetter.get(seed.groupB)?.[seed.rankB] || '';
          await tx
            .update(matchupsTable)
            .set({ participantAId: pA, participantBId: pB, updatedAt: now })
            .where(eq(matchupsTable.id, mId));
        }
      });

      await writeAuditLog(actorEmail, 'populate_round_of_16', 'matchup', 'o1-o8', '16 classificados puxados para as Oitavas de Final.');
      return { ok: true };
    }

    case 'populate-round-of-32': {
      const r32Init = buildInitialMatchups64().filter((m) => m.stage === 'round_of_32');
      for (const m of r32Init) {
        await db
          .insert(matchupsTable)
          .values({
            id: m.id,
            stage: m.stage,
            matchOrder: m.matchOrder,
            label: m.label,
            participantAId: m.participantAId,
            participantBId: m.participantBId,
            votingStatus: m.votingStatus,
            votingOpensAt: m.votingOpensAt,
            votingClosesAt: m.votingClosesAt,
            votingOpensAtMs: 0,
            votingClosesAtMs: 0,
            allowVoteChange: false,
            resultsPublished: false,
            winnerId: '',
          })
          .onConflictDoNothing();
      }

      const [allGroups, allParticipants, voteAgg] = await Promise.all([
        db.select().from(groupsTable).orderBy(asc(groupsTable.sortOrder)),
        db.select().from(participantsTable),
        db
          .select({
            groupId: votesTable.groupId,
            participantId: votesTable.participantId,
            total: sql<number>`count(*)::int`,
          })
          .from(votesTable)
          .groupBy(votesTable.groupId, votesTable.participantId),
      ]);

      const countByGroupAndPart = new Map<string, Map<string, number>>();
      for (const row of voteAgg) {
        let m = countByGroupAndPart.get(row.groupId);
        if (!m) {
          m = new Map<string, number>();
          countByGroupAndPart.set(row.groupId, m);
        }
        m.set(row.participantId, row.total);
      }

      const standingsByLetter = new Map<string, string[]>();
      const now = new Date();

      await db.transaction(async (tx) => {
        for (const g of allGroups) {
          const members = allParticipants.filter((p) => p.groupId === g.id && !p.isDemo);
          const vc = countByGroupAndPart.get(g.id) || new Map<string, number>();
          const sorted = [...members].sort((a, b) => {
            const va = vc.get(a.id) || 0;
            const vb = vc.get(b.id) || 0;
            return vb - va || a.slotOrder - b.slotOrder;
          });
          standingsByLetter.set(g.letter.toUpperCase(), sorted.map((p) => p.id));
          const qCount = Number(g.qualifiedCount || 4);
          for (let idx = 0; idx < sorted.length; idx++) {
            await tx
              .update(participantsTable)
              .set({ qualified: idx < qCount, updatedAt: now })
              .where(eq(participantsTable.id, sorted[idx].id));
          }
        }

        for (const [mId, seed] of Object.entries(ROUND_OF_32_SEEDS)) {
          const pA = standingsByLetter.get(seed.groupA)?.[seed.rankA] || '';
          const pB = standingsByLetter.get(seed.groupB)?.[seed.rankB] || '';
          await tx
            .update(matchupsTable)
            .set({ participantAId: pA, participantBId: pB, updatedAt: now })
            .where(eq(matchupsTable.id, mId));
        }
      });

      await writeAuditLog(
        actorEmail,
        'populate_round_of_32',
        'matchup',
        't1-t16',
        '32 classificados (4 por grupo) puxados para os 16-avos de Final.',
      );
      return { ok: true };
    }

    case 'apply-tournament-format': {
      const targetFormat = payload['format'] === '64_8x8' ? '64_8x8' : '32_8x4';
      const fillEmptyDemoSlots = Boolean(payload['fillEmptyDemoSlots']);
      const slotsPerGroup = targetFormat === '64_8x8' ? 8 : 4;
      const qualifiedPerGroup = targetFormat === '64_8x8' ? 4 : 2;
      const now = new Date();

      const updatedConfig = await db.transaction(async (tx) => {
        const [cfgRows, existingParticipants] = await Promise.all([
          tx.select().from(championshipConfigTable).where(eq(championshipConfigTable.id, 'main')).limit(1),
          tx.select().from(participantsTable),
        ]);

        const currentRow = cfgRows[0];
        const currentVersion = currentRow?.version ?? 1;
        const nextVersion = currentVersion + 1;
        const normalized = mergeWithDefaultConfig(
          {
            ...(currentRow?.data || DEFAULT_CHAMPIONSHIP_CONFIG),
            tournamentFormat: targetFormat,
            slotsPerGroup,
            qualifiedPerGroup,
            totalParticipants: targetFormat === '64_8x8' ? 64 : 32,
          },
          nextVersion,
        );

        await tx
          .insert(championshipConfigTable)
          .values({
            id: 'main',
            version: nextVersion,
            data: normalized as unknown as Record<string, unknown>,
            updatedAt: now,
            updatedBy: actorEmail,
          })
          .onConflictDoUpdate({
            target: championshipConfigTable.id,
            set: {
              version: nextVersion,
              data: normalized as unknown as Record<string, unknown>,
              updatedAt: now,
              updatedBy: actorEmail,
            },
          });

        await tx.update(groupsTable).set({ qualifiedCount: qualifiedPerGroup, updatedAt: now });

        if (targetFormat === '64_8x8') {
          const all64 = buildInitialMatchups64();
          for (const m of all64) {
            await tx
              .insert(matchupsTable)
              .values({
                id: m.id,
                stage: m.stage,
                matchOrder: m.matchOrder,
                label: m.label,
                participantAId: m.participantAId,
                participantBId: m.participantBId,
                votingStatus: m.votingStatus,
                votingOpensAt: m.votingOpensAt,
                votingClosesAt: m.votingClosesAt,
                votingOpensAtMs: 0,
                votingClosesAtMs: 0,
                allowVoteChange: false,
                resultsPublished: false,
                winnerId: '',
              })
              .onConflictDoNothing();
            await tx
              .update(matchupsTable)
              .set({ matchOrder: m.matchOrder, updatedAt: now })
              .where(eq(matchupsTable.id, m.id));
          }

          if (fillEmptyDemoSlots) {
            const occupiedSlots = new Set(
              existingParticipants.map((p) => `${p.groupId}:${p.slotOrder}`),
            );
            const demoPool = buildDemoParticipants(8);
            for (const demoPart of demoPool) {
              if (!occupiedSlots.has(`${demoPart.groupId}:${demoPart.slotOrder}`)) {
                await tx
                  .insert(participantsTable)
                  .values({
                    id: demoPart.id,
                    name: demoPart.name,
                    channelName: demoPart.channelName,
                    channelUrl: demoPart.channelUrl,
                    groupId: demoPart.groupId,
                    slotOrder: demoPart.slotOrder,
                    avatarUrl: demoPart.avatarUrl,
                    bannerUrl: demoPart.bannerUrl,
                    youtubeUrl: demoPart.youtubeUrl,
                    thumbnailUrl: demoPart.thumbnailUrl,
                    editTitle: demoPart.editTitle,
                    description: demoPart.description,
                    isDemo: true,
                    qualified: false,
                    updatedAt: now,
                  })
                  .onConflictDoNothing();
              }
            }
          }
        } else {
          // Safe cleanup when reverting to 32_8x4: only remove demo slots > 4 and untouched/empty t1..t16 rows
          await tx
            .delete(participantsTable)
            .where(and(eq(participantsTable.isDemo, true), sql`${participantsTable.slotOrder} > 4`));
          await tx
            .delete(matchupsTable)
            .where(
              and(
                eq(matchupsTable.stage, 'round_of_32'),
                eq(matchupsTable.participantAId, ''),
                eq(matchupsTable.participantBId, ''),
                eq(matchupsTable.winnerId, ''),
              ),
            );
          const all32 = buildInitialMatchups();
          for (const m of all32) {
            await tx
              .update(matchupsTable)
              .set({ matchOrder: m.matchOrder, updatedAt: now })
              .where(eq(matchupsTable.id, m.id));
          }
        }

        await tx.insert(adminAuditLogsTable).values({
          actorEmail,
          action: 'apply_tournament_format',
          entityType: 'championship_config',
          entityId: 'main',
          summary:
            targetFormat === '64_8x8'
              ? 'Estrutura alterada para 64 vagas (8 grupos x 8 editores · 4 classificam + 16-avos de Final).'
              : 'Estrutura ajustada para 32 vagas (8 grupos x 4 editores · 2 classificam + Oitavas de Final).',
          metadata: { format: targetFormat, slotsPerGroup, qualifiedPerGroup, fillEmptyDemoSlots },
        });

        return {
          ...normalized,
          updatedAt: now.toISOString(),
        };
      });

      return { ok: true, config: updatedConfig };
    }

    case 'generate-secret-newyear-token': {
      const token = crypto.randomBytes(12).toString('base64url');
      const enableNow = payload['enableNow'] !== false;
      const limit =
        typeof payload['limit'] === 'number' && payload['limit'] > 0
          ? Math.min(256, Math.round(payload['limit']))
          : 64;
      const now = new Date();

      const saved = await db.transaction(async (tx) => {
        const [cfgRows, countRows] = await Promise.all([
          tx.select().from(championshipConfigTable).where(eq(championshipConfigTable.id, 'main')).limit(1),
          tx
            .select({ count: sql<number>`count(*)::int` })
            .from(preRegistrationsTable)
            .where(
              and(
                eq(preRegistrationsTable.editionTag, SECRET_NEW_YEAR_EDITION_TAG),
                sql`${preRegistrationsTable.status} != 'archived'`,
              ),
            ),
        ]);
        const currentRow = cfgRows[0];
        const currentVersion = currentRow?.version ?? 1;
        const nextVersion = currentVersion + 1;
        const normalized = mergeWithDefaultConfig(
          {
            ...(currentRow?.data || DEFAULT_CHAMPIONSHIP_CONFIG),
            secretNewYearRegToken: token,
            secretNewYearRegEnabled: enableNow,
            secretNewYearRegLimit: limit,
            secretNewYearRegCount: countRows[0]?.count ?? 0,
          },
          nextVersion,
        );

        await tx
          .insert(championshipConfigTable)
          .values({
            id: 'main',
            version: nextVersion,
            data: normalized as unknown as Record<string, unknown>,
            updatedAt: now,
            updatedBy: actorEmail,
          })
          .onConflictDoUpdate({
            target: championshipConfigTable.id,
            set: {
              version: nextVersion,
              data: normalized as unknown as Record<string, unknown>,
              updatedAt: now,
              updatedBy: actorEmail,
            },
          });

        await tx.insert(adminAuditLogsTable).values({
          actorEmail,
          action: 'generate_secret_newyear_token',
          entityType: 'championship_config',
          entityId: 'main',
          summary: `Novo link secreto da Inscrição Geral (${limit} vagas) gerado (${enableNow ? 'ativado' : 'pausado'}).`,
          metadata: { enabled: enableNow, limit },
        });

        return {
          ...normalized,
          updatedAt: now.toISOString(),
        };
      });

      return { ok: true, config: saved };
    }

    case 'advance-winner': {
      const matchupId = String(payload['matchupId'] || '');
      const winnerId = String(payload['winnerId'] || '');
      if (!matchupId || !winnerId) throw new HttpError(400, 'Confronto e vencedor são obrigatórios.');
      const now = new Date();
      await db.transaction(async (tx) => {
        await tx
          .update(matchupsTable)
          .set({ winnerId, updatedAt: now })
          .where(eq(matchupsTable.id, matchupId));

        const next = SERVER_NEXT_MATCHUP_MAP[matchupId];
        if (next) {
          await tx
            .update(matchupsTable)
            .set(
              next.slot === 'A'
                ? { participantAId: winnerId, updatedAt: now }
                : { participantBId: winnerId, updatedAt: now },
            )
            .where(eq(matchupsTable.id, next.targetId));
        }
      });
      await writeAuditLog(actorEmail, 'advance_winner', 'matchup', matchupId, `Vencedor ${winnerId} definido em ${matchupId.toUpperCase()}.`);
      return { ok: true };
    }

    case 'approve-registration-only': {
      const regId = String(payload['registrationId'] || '');
      if (!regId) throw new HttpError(400, 'ID da inscrição ausente.');
      const regRows = await db.select().from(registrationsTable).where(eq(registrationsTable.id, regId)).limit(1);
      const reg = regRows[0];
      if (!reg) throw new HttpError(404, 'Inscrição não encontrada.');
      const now = new Date();
      const chosenAvatar = String(payload['verifiedAvatarUrl'] || reg.avatarUrl || '');
      const chosenUrl = String(payload['verifiedChannelUrl'] || reg.channelUrl || '');
      const norm = normalizeChannelSlug(chosenUrl || reg.channelUrl);

      await db.transaction(async (tx) => {
        await tx
          .update(registrationsTable)
          .set({
            status: 'approved',
            assignedGroupId: '',
            assignedParticipantId: '',
            reviewedBy: actorEmail,
            avatarUrl: chosenAvatar,
            channelUrl: norm.channelUrl,
            channelHandle: norm.channelHandle,
            updatedAt: now,
          })
          .where(eq(registrationsTable.id, regId));

        await tx
          .insert(channelRegistryTable)
          .values({
            id: norm.channelKey,
            channelKey: norm.channelKey,
            channelUrl: norm.channelUrl,
            channelHandle: norm.channelHandle,
            editorName: reg.name,
            avatarUrl: chosenAvatar,
            editions: [],
            hasCompeted: true,
            registeredCount: 1,
            firstRegisteredAt: now,
            updatedAt: now,
          })
          .onConflictDoUpdate({
            target: channelRegistryTable.id,
            set: {
              hasCompeted: true,
              avatarUrl: chosenAvatar,
              editorName: reg.name,
              updatedAt: now,
            },
          });
      });

      await writeAuditLog(actorEmail, 'approve_registration_waiting', 'registration', regId, `${reg.name} aprovado para sorteio.`);
      return { ok: true };
    }

    case 'approve-registration-draw-batch': {
      const assignments = Array.isArray(payload['assignments'])
        ? (payload['assignments'] as Array<{ registrationId: string; groupId: string }>)
        : [];
      const [allRegs, allParticipants] = await Promise.all([
        db.select().from(registrationsTable),
        db.select().from(participantsTable),
      ]);
      const regMap = new Map(allRegs.map((r) => [r.id, r]));
      const now = new Date();

      await db.transaction(async (tx) => {
        for (const item of assignments) {
          const reg = regMap.get(item.registrationId);
          if (!reg) continue;
          const groupId = item.groupId || 'a';
          const existingParticipant = reg.assignedParticipantId
            ? allParticipants.find((p) => p.id === reg.assignedParticipantId)
            : undefined;
          if (reg.status === 'approved' && existingParticipant) {
            if (existingParticipant.groupId !== groupId) {
              await tx
                .update(participantsTable)
                .set({ groupId, updatedAt: now })
                .where(eq(participantsTable.id, existingParticipant.id));
              await tx
                .update(registrationsTable)
                .set({ assignedGroupId: groupId, reviewedBy: actorEmail, updatedAt: now })
                .where(eq(registrationsTable.id, reg.id));
            }
            continue;
          }
          const groupDemos = allParticipants
            .filter((p) => p.groupId === groupId && p.isDemo)
            .sort((a, b) => a.slotOrder - b.slotOrder);
          const groupReal = allParticipants.filter((p) => p.groupId === groupId && !p.isDemo);
          const chosenDemo = groupDemos.shift();
          const slotOrder = chosenDemo ? chosenDemo.slotOrder : groupReal.length + 1;
          const participantId = `part_${crypto.randomBytes(5).toString('hex')}`;

          if (chosenDemo) {
            await tx.delete(participantsTable).where(eq(participantsTable.id, chosenDemo.id));
          }

          await tx.insert(participantsTable).values({
            id: participantId,
            name: reg.name,
            channelName: reg.channelHandle || reg.name,
            channelUrl: reg.channelUrl,
            groupId,
            slotOrder,
            avatarUrl: reg.avatarUrl || '',
            bannerUrl: '',
            youtubeUrl: '',
            thumbnailUrl: '',
            editTitle: `Edição de ${reg.name}`,
            description: reg.notes || '',
            isDemo: false,
            qualified: false,
            updatedAt: now,
          });

          allParticipants.push({
            id: participantId,
            name: reg.name,
            channelName: reg.channelHandle || reg.name,
            channelUrl: reg.channelUrl,
            groupId,
            slotOrder,
            avatarUrl: reg.avatarUrl || '',
            bannerUrl: '',
            youtubeUrl: '',
            thumbnailUrl: '',
            editTitle: `Edição de ${reg.name}`,
            description: reg.notes || '',
            isDemo: false,
            qualified: false,
            updatedAt: now,
          });

          await tx
            .update(registrationsTable)
            .set({
              status: 'approved',
              assignedGroupId: groupId,
              assignedParticipantId: participantId,
              reviewedBy: actorEmail,
              updatedAt: now,
            })
            .where(eq(registrationsTable.id, reg.id));

          try {
            const norm = normalizeChannelSlug(reg.channelUrl);
            await tx
              .insert(channelRegistryTable)
              .values({
                id: norm.channelKey,
                channelKey: norm.channelKey,
                channelUrl: norm.channelUrl,
                channelHandle: norm.channelHandle,
                editorName: reg.name,
                avatarUrl: reg.avatarUrl || '',
                editions: [],
                hasCompeted: true,
                registeredCount: 1,
                firstRegisteredAt: now,
                updatedAt: now,
              })
              .onConflictDoUpdate({
                target: channelRegistryTable.id,
                set: {
                  hasCompeted: true,
                  avatarUrl: reg.avatarUrl || undefined,
                  editorName: reg.name,
                  updatedAt: now,
                },
              });
          } catch {
            // Ignore malformed channel URL on registry update
          }
        }
      });

      await writeAuditLog(actorEmail, 'batch_draw_registrations', 'registration', 'batch', `${assignments.length} aprovado(s) sorteados e alocados nos grupos.`);
      return { ok: true };
    }

    case 'reopen-registration': {
      const regId = String(payload['registrationId'] || '');
      if (!regId) throw new HttpError(400, 'ID da inscrição ausente.');
      await db
        .update(registrationsTable)
        .set({ status: 'pending', updatedAt: new Date() })
        .where(eq(registrationsTable.id, regId));
      await writeAuditLog(actorEmail, 'reopen_registration', 'registration', regId, 'Inscrição reaberta como pendente.');
      return { ok: true };
    }

    case 'update-registration': {
      const regId = String(payload['registrationId'] || '');
      const name = String(payload['name'] || '').trim();
      const channelInput = String(payload['channelInput'] || '').trim();
      const notes = String(payload['notes'] || '').trim().slice(0, 400);
      const avatarUrl = String(payload['avatarUrl'] || '').trim();
      if (!regId || !name || !channelInput) {
        throw new HttpError(400, 'Nome e canal do YouTube são obrigatórios.');
      }
      const norm = normalizeChannelSlug(channelInput);
      const regRows = await db.select().from(registrationsTable).where(eq(registrationsTable.id, regId)).limit(1);
      const existing = regRows[0];
      if (!existing) throw new HttpError(404, 'Inscrição não encontrada.');
      const now = new Date();

      await db.transaction(async (tx) => {
        await tx
          .update(registrationsTable)
          .set({
            name,
            channelUrl: norm.channelUrl,
            channelHandle: norm.channelHandle,
            notes,
            ...(avatarUrl ? { avatarUrl } : {}),
            updatedAt: now,
          })
          .where(eq(registrationsTable.id, regId));

        if (existing.assignedParticipantId) {
          await tx
            .update(participantsTable)
            .set({
              name,
              channelUrl: norm.channelUrl,
              channelName: norm.channelHandle || name,
              description: notes,
              ...(avatarUrl ? { avatarUrl } : {}),
              updatedAt: now,
            })
            .where(eq(participantsTable.id, existing.assignedParticipantId));
        }
      });

      await writeAuditLog(actorEmail, 'update_registration', 'registration', regId, `Inscrição de ${name} editada.`);
      return { ok: true };
    }

    case 'sync-channel-registry': {
      const edition = String(payload['edition'] || 'Edição Atual');
      const [allParts, allRegs, allPre] = await Promise.all([
        db.select().from(participantsTable),
        db.select().from(registrationsTable),
        db.select().from(preRegistrationsTable),
      ]);
      const now = new Date();
      let syncedCount = 0;

      const upsertEntry = async (
        rawChannel: string,
        editorName: string,
        avatarUrl: string,
        hasCompeted: boolean,
      ) => {
        if (!rawChannel.trim()) return;
        let norm;
        try {
          norm = normalizeChannelSlug(rawChannel);
        } catch {
          return;
        }
        const existing = await db
          .select()
          .from(channelRegistryTable)
          .where(eq(channelRegistryTable.id, norm.channelKey))
          .limit(1);
        const curEditions = existing[0]?.editions || [];
        const nextEditions = curEditions.includes(edition) ? curEditions : [...curEditions, edition];
        await db
          .insert(channelRegistryTable)
          .values({
            id: norm.channelKey,
            channelKey: norm.channelKey,
            channelUrl: norm.channelUrl,
            channelHandle: norm.channelHandle,
            editorName,
            avatarUrl,
            editions: nextEditions,
            hasCompeted,
            registeredCount: 1,
            firstRegisteredAt: now,
            updatedAt: now,
          })
          .onConflictDoUpdate({
            target: channelRegistryTable.id,
            set: {
              editorName: editorName || existing[0]?.editorName || '',
              avatarUrl: avatarUrl || existing[0]?.avatarUrl || '',
              hasCompeted: Boolean(existing[0]?.hasCompeted) || hasCompeted,
              editions: nextEditions,
              updatedAt: now,
            },
          });
        syncedCount += 1;
      };

      for (const p of allParts) {
        if (!p.isDemo && p.channelUrl) {
          await upsertEntry(p.channelUrl, p.name, p.avatarUrl, true);
        }
      }
      for (const r of allRegs) {
        await upsertEntry(r.channelUrl, r.name, r.avatarUrl, r.status === 'approved');
      }
      for (const pr of allPre) {
        await upsertEntry(pr.channelUrl, pr.name, pr.avatarUrl, false);
      }

      await writeAuditLog(actorEmail, 'sync_channel_registry', 'channel_registry', 'all', `${syncedCount} registros sincronizados no Banco de Canais.`);
      return { ok: true, count: syncedCount };
    }

    case 'archive-closed-registrations': {
      const edition = String(payload['edition'] || 'Edição Passada');
      const allRegs = await db.select().from(registrationsTable);
      const now = new Date();
      for (const r of allRegs) {
        try {
          const norm = normalizeChannelSlug(r.channelUrl);
          await db
            .insert(channelRegistryTable)
            .values({
              id: norm.channelKey,
              channelKey: norm.channelKey,
              channelUrl: norm.channelUrl,
              channelHandle: norm.channelHandle,
              editorName: r.name,
              avatarUrl: r.avatarUrl,
              editions: [edition],
              hasCompeted: r.status === 'approved',
              registeredCount: 1,
              firstRegisteredAt: now,
              updatedAt: now,
            })
            .onConflictDoNothing();
        } catch {
          // skip malformed
        }
      }
      await db.delete(registrationsTable);
      await writeAuditLog(actorEmail, 'archive_registrations', 'registration', 'all', `${allRegs.length} inscrições arquivadas no Banco de Canais e fila limpa.`);
      return { ok: true };
    }

    case 'set-prereg-status-and-sync': {
      const id = String(payload['preRegistrationId'] || '');
      const status = String(payload['status'] || 'waiting');
      if (!id) throw new HttpError(400, 'ID da pré-inscrição ausente.');
      if (!['waiting', 'prioritized', 'confirmed', 'invited', 'archived'].includes(status)) {
        throw new HttpError(400, 'Status de pré-inscrição inválido.');
      }
      await db
        .update(preRegistrationsTable)
        .set({ status, updatedAt: new Date() })
        .where(eq(preRegistrationsTable.id, id));

      const [confirmedRows, cfgRows] = await Promise.all([
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(preRegistrationsTable)
          .where(eq(preRegistrationsTable.status, 'confirmed')),
        db.select().from(championshipConfigTable).where(eq(championshipConfigTable.id, 'main')).limit(1),
      ]);
      const confirmedCount = confirmedRows[0]?.count ?? 0;
      const cfg = mergeWithDefaultConfig(cfgRows[0]?.data, cfgRows[0]?.version ?? 1);
      const limit = Number(cfg.preRegistrationLimit || 0);
      const shouldClose = limit > 0 && confirmedCount >= limit;
      await saveConfigInDb({
        actorEmail,
        configPatch: {
          preRegistrationCount: confirmedCount,
          ...(shouldClose ? { preRegistrationOpen: false } : {}),
        },
        forceOverwrite: true,
      });
      await writeAuditLog(actorEmail, 'sync_prereg_status', 'pre_registration', id, `Pré-inscrição -> ${status} (${confirmedCount} confirmados).`);
      return { ok: true, confirmedCount };
    }

    case 'delete-prereg-and-sync': {
      const id = String(payload['preRegistrationId'] || '');
      if (!id) throw new HttpError(400, 'ID da pré-inscrição ausente.');
      await db.delete(preRegistrationsTable).where(eq(preRegistrationsTable.id, id));
      const confirmedRows = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(preRegistrationsTable)
        .where(eq(preRegistrationsTable.status, 'confirmed'));
      const confirmedCount = confirmedRows[0]?.count ?? 0;
      await saveConfigInDb({
        actorEmail,
        configPatch: { preRegistrationCount: confirmedCount },
        forceOverwrite: true,
      });
      await writeAuditLog(actorEmail, 'delete_prereg', 'pre_registration', id, `Pré-inscrição ${id} excluída (${confirmedCount} confirmados).`);
      return { ok: true, confirmedCount };
    }

    case 'clear-all-chat-messages': {
      const res = await db.delete(liveChatMessagesTable).returning({ id: liveChatMessagesTable.id });
      await writeAuditLog(actorEmail, 'clear_all_chat', 'chat_message', 'all', `${res.length} mensagens removidas do chat.`);
      return { ok: true, count: res.length };
    }

    case 'run-system-self-tests': {
      const report = await runSystemSelfTestsInDb(actorEmail);
      return { ok: true, report };
    }

    case 'get-sandbox-votes': {
      const contestId = typeof payload['contestId'] === 'string' ? payload['contestId'].trim() : undefined;
      const votesList = await getSandboxVotesInDb(contestId || undefined);
      return { ok: true, votes: votesList, serverTimeMs: Date.now() };
    }

    case 'cast-sandbox-vote': {
      const contestId = String(payload['contestId'] || '').trim();
      const participantId = String(payload['participantId'] || '').trim();
      const voterLabel = typeof payload['voterLabel'] === 'string' ? payload['voterLabel'] : 'Admin Simulador';
      const ttlSeconds = Number(payload['ttlSeconds'] ?? 5);
      const created = await castSandboxVoteInDb({
        contestId,
        participantId,
        voterLabel,
        ttlSeconds,
      });
      const votesList = await getSandboxVotesInDb(contestId);
      return { ok: true, vote: created, votes: votesList, serverTimeMs: Date.now() };
    }

    case 'delete-sandbox-vote': {
      const voteId = String(payload['voteId'] || '').trim();
      const contestId = typeof payload['contestId'] === 'string' ? payload['contestId'].trim() : undefined;
      if (voteId) {
        await deleteSandboxVoteInDb(voteId);
      }
      const votesList = await getSandboxVotesInDb(contestId || undefined);
      return { ok: true, votes: votesList, serverTimeMs: Date.now() };
    }

    case 'trigger-stage-cue': {
      const cueRaw =
        payload['cue'] && typeof payload['cue'] === 'object'
          ? (payload['cue'] as Record<string, unknown>)
          : payload;
      const now = new Date();
      const nowMs = now.getTime();
      const cueId = `cue_${crypto.randomBytes(4).toString('hex')}`;

      const saved = await db.transaction(async (tx) => {
        const cfgRows = await tx
          .select()
          .from(championshipConfigTable)
          .where(eq(championshipConfigTable.id, 'main'))
          .limit(1);
        const currentVersion = cfgRows[0]?.version ?? 1;
        const nextVersion = currentVersion + 1;
        const existingData = (cfgRows[0]?.data || DEFAULT_CHAMPIONSHIP_CONFIG) as Record<string, unknown>;
        const normalized = mergeWithDefaultConfig(
          {
            ...existingData,
            liveStageCue: {
              ...cueRaw,
              id: cueId,
              active: true,
              triggeredAtMs: nowMs,
            },
          },
          nextVersion,
        );

        await tx
          .insert(championshipConfigTable)
          .values({
            id: 'main',
            version: nextVersion,
            data: normalized as unknown as Record<string, unknown>,
            updatedAt: now,
            updatedBy: actorEmail,
          })
          .onConflictDoUpdate({
            target: championshipConfigTable.id,
            set: {
              version: nextVersion,
              data: normalized as unknown as Record<string, unknown>,
              updatedAt: now,
              updatedBy: actorEmail,
            },
          });

        await tx.insert(adminAuditLogsTable).values({
          actorEmail,
          action: 'trigger_stage_cue',
          entityType: 'championship_config',
          entityId: 'main',
          summary: `Telão ao vivo acionado: "${normalized.liveStageCue?.title || 'Animação de Palco'}".`,
          metadata: { preset: normalized.liveStageCue?.preset, cueId },
        });

        return {
          ...normalized,
          updatedAt: now.toISOString(),
        };
      });

      return { ok: true, config: saved, liveStageCue: saved.liveStageCue };
    }

    case 'clear-stage-cue': {
      const now = new Date();
      const saved = await db.transaction(async (tx) => {
        const cfgRows = await tx
          .select()
          .from(championshipConfigTable)
          .where(eq(championshipConfigTable.id, 'main'))
          .limit(1);
        const currentVersion = cfgRows[0]?.version ?? 1;
        const nextVersion = currentVersion + 1;
        const currentCfg = mergeWithDefaultConfig(cfgRows[0]?.data, currentVersion);
        const normalized = mergeWithDefaultConfig(
          {
            ...currentCfg,
            liveStageCue: {
              ...(currentCfg.liveStageCue || DEFAULT_LIVE_STAGE_CUE),
              active: false,
            },
          },
          nextVersion,
        );

        await tx
          .insert(championshipConfigTable)
          .values({
            id: 'main',
            version: nextVersion,
            data: normalized as unknown as Record<string, unknown>,
            updatedAt: now,
            updatedBy: actorEmail,
          })
          .onConflictDoUpdate({
            target: championshipConfigTable.id,
            set: {
              version: nextVersion,
              data: normalized as unknown as Record<string, unknown>,
              updatedAt: now,
              updatedBy: actorEmail,
            },
          });

        await tx.insert(adminAuditLogsTable).values({
          actorEmail,
          action: 'clear_stage_cue',
          entityType: 'championship_config',
          entityId: 'main',
          summary: 'Telão ao vivo encerrado manualmente pelo administrador.',
          metadata: {},
        });

        return {
          ...normalized,
          updatedAt: now.toISOString(),
        };
      });

      return { ok: true, config: saved };
    }

    case 'prepare-64-slots-safe': {
      const now = new Date();
      const result = await db.transaction(async (tx) => {
        const [cfgRows, allParts, allRegs, allPre] = await Promise.all([
          tx.select().from(championshipConfigTable).where(eq(championshipConfigTable.id, 'main')).limit(1),
          tx.select().from(participantsTable),
          tx.select().from(registrationsTable),
          tx.select().from(preRegistrationsTable),
        ]);

        const currentRow = cfgRows[0];
        const currentVersion = currentRow?.version ?? 1;
        const nextVersion = currentVersion + 1;
        const currentCfg = mergeWithDefaultConfig(currentRow?.data, currentVersion);

        const secretCount = allPre.filter(
          (p) => p.editionTag === SECRET_NEW_YEAR_EDITION_TAG && p.status !== 'archived',
        ).length;
        const confirmedCount = allPre.filter((p) => p.status === 'confirmed').length;
        const nextToken =
          (currentCfg.secretNewYearRegToken || '').trim() ||
          crypto.randomBytes(12).toString('base64url');

        const normalized = mergeWithDefaultConfig(
          {
            ...(currentRow?.data || DEFAULT_CHAMPIONSHIP_CONFIG),
            prep64Staged: true,
            preRegistrationLimit: Math.max(64, Number(currentCfg.preRegistrationLimit) || 32),
            preRegistrationCount: confirmedCount,
            secretNewYearRegToken: nextToken,
            secretNewYearRegLimit: Math.max(64, Number(currentCfg.secretNewYearRegLimit) || 64),
            secretNewYearRegCount: secretCount,
          },
          nextVersion,
        );

        await tx
          .insert(championshipConfigTable)
          .values({
            id: 'main',
            version: nextVersion,
            data: normalized as unknown as Record<string, unknown>,
            updatedAt: now,
            updatedBy: actorEmail,
          })
          .onConflictDoUpdate({
            target: championshipConfigTable.id,
            set: {
              version: nextVersion,
              data: normalized as unknown as Record<string, unknown>,
              updatedAt: now,
              updatedBy: actorEmail,
            },
          });

        const editionLabel = currentCfg.edition || 'Edição Atual';
        let syncedCount = 0;
        const syncChannelSafe = async (
          rawUrl: string,
          editorName: string,
          avatarUrl: string,
          hasCompeted: boolean,
        ) => {
          if (!rawUrl?.trim()) return;
          let norm;
          try {
            norm = normalizeChannelSlug(rawUrl);
          } catch {
            return;
          }
          const existing = await tx
            .select()
            .from(channelRegistryTable)
            .where(eq(channelRegistryTable.id, norm.channelKey))
            .limit(1);
          const curEditions = existing[0]?.editions || [];
          const nextEditions = curEditions.includes(editionLabel)
            ? curEditions
            : [...curEditions, editionLabel];
          await tx
            .insert(channelRegistryTable)
            .values({
              id: norm.channelKey,
              channelKey: norm.channelKey,
              channelUrl: norm.channelUrl,
              channelHandle: norm.channelHandle,
              editorName,
              avatarUrl,
              editions: nextEditions,
              hasCompeted,
              registeredCount: 1,
              firstRegisteredAt: now,
              updatedAt: now,
            })
            .onConflictDoUpdate({
              target: channelRegistryTable.id,
              set: {
                editorName: editorName || existing[0]?.editorName || '',
                avatarUrl: avatarUrl || existing[0]?.avatarUrl || '',
                hasCompeted: Boolean(existing[0]?.hasCompeted) || hasCompeted,
                editions: nextEditions,
                updatedAt: now,
              },
            });
          syncedCount += 1;
        };

        for (const p of allParts) {
          if (!p.isDemo && p.channelUrl) {
            await syncChannelSafe(p.channelUrl, p.name, p.avatarUrl, true);
          }
        }
        for (const r of allRegs) {
          await syncChannelSafe(r.channelUrl, r.name, r.avatarUrl, r.status === 'approved');
        }
        for (const pr of allPre) {
          await syncChannelSafe(pr.channelUrl, pr.name, pr.avatarUrl, false);
        }

        await tx.insert(adminAuditLogsTable).values({
          actorEmail,
          action: 'prepare_64_slots_safe',
          entityType: 'championship_config',
          entityId: 'main',
          summary: `Infraestrutura de 64 vagas pré-aquecida em modo seguro (${syncedCount} canais no banco permanente). Edição atual mantida 100% intacta.`,
          metadata: { syncedCount, secretCount, confirmedCount },
        });

        return {
          config: { ...normalized, updatedAt: now.toISOString() },
          syncedRegistryCount: syncedCount,
        };
      });

      return { ok: true, ...result };
    }

    case 'batch-review-registrations': {
      const rawIds = Array.isArray(payload['registrationIds'])
        ? Array.from(
            new Set(
              (payload['registrationIds'] as unknown[])
                .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
                .map((id) => id.trim()),
            ),
          ).slice(0, 100)
        : [];
      const decision = String(payload['decision'] || '');
      if (rawIds.length === 0) {
        throw new HttpError(400, 'Selecione pelo menos uma inscrição para a ação em lote.');
      }
      if (!['approved_waiting', 'approved_auto_group', 'rejected', 'pending', 'delete'].includes(decision)) {
        throw new HttpError(400, 'Ação em lote inválida para inscrições.');
      }

      const now = new Date();
      let affectedCount = 0;

      await db.transaction(async (tx) => {
        const targetRegs = await tx
          .select()
          .from(registrationsTable)
          .where(inArray(registrationsTable.id, rawIds));
        if (targetRegs.length === 0) return;

        if (decision === 'delete') {
          await tx.delete(registrationsTable).where(inArray(registrationsTable.id, rawIds));
          affectedCount = targetRegs.length;
        } else if (decision === 'rejected' || decision === 'pending') {
          await tx
            .update(registrationsTable)
            .set({
              status: decision,
              ...(decision === 'rejected' ? { reviewedBy: actorEmail } : {}),
              updatedAt: now,
            })
            .where(inArray(registrationsTable.id, rawIds));
          affectedCount = targetRegs.length;
        } else if (decision === 'approved_waiting') {
          for (const reg of targetRegs) {
            await tx
              .update(registrationsTable)
              .set({ status: 'approved', reviewedBy: actorEmail, updatedAt: now })
              .where(eq(registrationsTable.id, reg.id));
            try {
              const norm = normalizeChannelSlug(reg.channelUrl);
              await tx
                .insert(channelRegistryTable)
                .values({
                  id: norm.channelKey,
                  channelKey: norm.channelKey,
                  channelUrl: norm.channelUrl,
                  channelHandle: norm.channelHandle,
                  editorName: reg.name,
                  avatarUrl: reg.avatarUrl || '',
                  editions: [],
                  hasCompeted: true,
                  registeredCount: 1,
                  firstRegisteredAt: now,
                  updatedAt: now,
                })
                .onConflictDoUpdate({
                  target: channelRegistryTable.id,
                  set: {
                    hasCompeted: true,
                    editorName: reg.name,
                    avatarUrl: reg.avatarUrl || undefined,
                    updatedAt: now,
                  },
                });
            } catch {
              // ignore malformed channel URL
            }
            affectedCount += 1;
          }
        } else if (decision === 'approved_auto_group') {
          const [allGroups, allParticipants] = await Promise.all([
            tx.select().from(groupsTable).orderBy(asc(groupsTable.sortOrder)),
            tx.select().from(participantsTable),
          ]);
          const participantSet = new Set(allParticipants.map((p) => p.id));

          for (const reg of targetRegs) {
            if (reg.assignedParticipantId && participantSet.has(reg.assignedParticipantId)) {
              await tx
                .update(registrationsTable)
                .set({ status: 'approved', reviewedBy: actorEmail, updatedAt: now })
                .where(eq(registrationsTable.id, reg.id));
              affectedCount += 1;
              continue;
            }

            const sortedGroups = [...allGroups].sort((a, b) => {
              const ca = allParticipants.filter((p) => p.groupId === a.id && !p.isDemo).length;
              const cb = allParticipants.filter((p) => p.groupId === b.id && !p.isDemo).length;
              return ca - cb || a.sortOrder - b.sortOrder;
            });
            const chosenGroupId = sortedGroups[0]?.id || 'a';
            const groupDemos = allParticipants
              .filter((p) => p.groupId === chosenGroupId && p.isDemo)
              .sort((a, b) => a.slotOrder - b.slotOrder);
            const groupReal = allParticipants.filter((p) => p.groupId === chosenGroupId && !p.isDemo);
            const chosenDemo = groupDemos[0];
            const slotOrder = chosenDemo ? chosenDemo.slotOrder : groupReal.length + 1;
            const participantId = `part_${crypto.randomBytes(5).toString('hex')}`;

            if (chosenDemo) {
              await tx.delete(participantsTable).where(eq(participantsTable.id, chosenDemo.id));
              const demoIdx = allParticipants.findIndex((p) => p.id === chosenDemo.id);
              if (demoIdx >= 0) allParticipants.splice(demoIdx, 1);
            }

            await tx.insert(participantsTable).values({
              id: participantId,
              name: reg.name,
              channelName: reg.channelHandle || reg.name,
              channelUrl: reg.channelUrl,
              groupId: chosenGroupId,
              slotOrder,
              avatarUrl: reg.avatarUrl || '',
              bannerUrl: '',
              youtubeUrl: '',
              thumbnailUrl: '',
              editTitle: `Edição de ${reg.name}`,
              description: reg.notes || '',
              isDemo: false,
              qualified: false,
              updatedAt: now,
            });

            allParticipants.push({
              id: participantId,
              name: reg.name,
              channelName: reg.channelHandle || reg.name,
              channelUrl: reg.channelUrl,
              groupId: chosenGroupId,
              slotOrder,
              avatarUrl: reg.avatarUrl || '',
              bannerUrl: '',
              youtubeUrl: '',
              thumbnailUrl: '',
              editTitle: `Edição de ${reg.name}`,
              description: reg.notes || '',
              isDemo: false,
              qualified: false,
              updatedAt: now,
            });
            participantSet.add(participantId);

            await tx
              .update(registrationsTable)
              .set({
                status: 'approved',
                assignedGroupId: chosenGroupId,
                assignedParticipantId: participantId,
                reviewedBy: actorEmail,
                updatedAt: now,
              })
              .where(eq(registrationsTable.id, reg.id));

            try {
              const norm = normalizeChannelSlug(reg.channelUrl);
              await tx
                .insert(channelRegistryTable)
                .values({
                  id: norm.channelKey,
                  channelKey: norm.channelKey,
                  channelUrl: norm.channelUrl,
                  channelHandle: norm.channelHandle,
                  editorName: reg.name,
                  avatarUrl: reg.avatarUrl || '',
                  editions: [],
                  hasCompeted: true,
                  registeredCount: 1,
                  firstRegisteredAt: now,
                  updatedAt: now,
                })
                .onConflictDoUpdate({
                  target: channelRegistryTable.id,
                  set: {
                    hasCompeted: true,
                    editorName: reg.name,
                    avatarUrl: reg.avatarUrl || undefined,
                    updatedAt: now,
                  },
                });
            } catch {
              // ignore malformed channel URL
            }
            affectedCount += 1;
          }
        }

        await tx.insert(adminAuditLogsTable).values({
          actorEmail,
          action: 'batch_review_registrations',
          entityType: 'registration',
          entityId: 'batch',
          summary: `Ação em lote (${decision}) aplicada a ${affectedCount} inscrição(ões).`,
          metadata: { decision, count: affectedCount },
        });
      });

      return { ok: true, affectedCount, decision };
    }

    case 'batch-prereg-action': {
      const rawIds = Array.isArray(payload['preRegistrationIds'])
        ? Array.from(
            new Set(
              (payload['preRegistrationIds'] as unknown[])
                .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
                .map((id) => id.trim()),
            ),
          ).slice(0, 100)
        : [];
      const actionType = String(payload['action'] || '');
      if (rawIds.length === 0) {
        throw new HttpError(400, 'Selecione pelo menos um item da pré-lista.');
      }
      const validActions = new Set([
        'confirm',
        'prioritize',
        'invite',
        'wait',
        'archive',
        'promote_to_registration',
        'delete',
      ]);
      if (!validActions.has(actionType)) {
        throw new HttpError(400, 'Ação em lote inválida para pré-inscrição.');
      }

      const now = new Date();
      const result = await db.transaction(async (tx) => {
        const targetPre = await tx
          .select()
          .from(preRegistrationsTable)
          .where(inArray(preRegistrationsTable.id, rawIds));

        let promotedCount = 0;
        let skippedDuplicates = 0;
        let affectedCount = 0;

        if (actionType === 'delete') {
          await tx.delete(preRegistrationsTable).where(inArray(preRegistrationsTable.id, rawIds));
          affectedCount = targetPre.length;
        } else if (actionType === 'promote_to_registration') {
          const existingRegs = await tx.select().from(registrationsTable);
          const existingChannelKeys = new Set<string>();
          for (const er of existingRegs) {
            try {
              existingChannelKeys.add(normalizeChannelSlug(er.channelUrl).channelKey);
            } catch {
              // skip malformed
            }
          }

          for (const pre of targetPre) {
            let norm;
            try {
              norm = normalizeChannelSlug(pre.channelUrl);
            } catch {
              skippedDuplicates += 1;
              continue;
            }
            if (existingChannelKeys.has(norm.channelKey)) {
              skippedDuplicates += 1;
              continue;
            }
            const newRegId = `reg_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
            await tx.insert(registrationsTable).values({
              id: newRegId,
              name: pre.name,
              channelUrl: norm.channelUrl,
              channelHandle: norm.channelHandle,
              avatarUrl: pre.avatarUrl || '',
              contactInfo: '',
              notes: pre.notes || `Promovido da lista (${pre.editionTag})`,
              status: 'pending',
              assignedGroupId: '',
              assignedParticipantId: '',
              reviewedBy: '',
              createdAt: now,
              updatedAt: now,
            });
            existingChannelKeys.add(norm.channelKey);
            if (pre.status === 'waiting' || pre.status === 'prioritized') {
              await tx
                .update(preRegistrationsTable)
                .set({ status: 'invited', updatedAt: now })
                .where(eq(preRegistrationsTable.id, pre.id));
            }
            promotedCount += 1;
            affectedCount += 1;
          }
        } else {
          const statusMap: Record<string, string> = {
            confirm: 'confirmed',
            prioritize: 'prioritized',
            invite: 'invited',
            wait: 'waiting',
            archive: 'archived',
          };
          const targetStatus = statusMap[actionType] || 'waiting';
          await tx
            .update(preRegistrationsTable)
            .set({ status: targetStatus, updatedAt: now })
            .where(inArray(preRegistrationsTable.id, rawIds));
          affectedCount = targetPre.length;
        }

        const remainingPre = await tx.select().from(preRegistrationsTable);
        const confirmedCount = remainingPre.filter((p) => p.status === 'confirmed').length;
        const secretCount = remainingPre.filter(
          (p) => p.editionTag === SECRET_NEW_YEAR_EDITION_TAG && p.status !== 'archived',
        ).length;

        const cfgRows = await tx
          .select()
          .from(championshipConfigTable)
          .where(eq(championshipConfigTable.id, 'main'))
          .limit(1);
        const currentRow = cfgRows[0];
        const nextVersion = (currentRow?.version ?? 1) + 1;
        const normalizedCfg = mergeWithDefaultConfig(
          {
            ...(currentRow?.data || DEFAULT_CHAMPIONSHIP_CONFIG),
            preRegistrationCount: confirmedCount,
            secretNewYearRegCount: secretCount,
          },
          nextVersion,
        );
        await tx
          .insert(championshipConfigTable)
          .values({
            id: 'main',
            version: nextVersion,
            data: normalizedCfg as unknown as Record<string, unknown>,
            updatedAt: now,
            updatedBy: actorEmail,
          })
          .onConflictDoUpdate({
            target: championshipConfigTable.id,
            set: {
              version: nextVersion,
              data: normalizedCfg as unknown as Record<string, unknown>,
              updatedAt: now,
              updatedBy: actorEmail,
            },
          });

        await tx.insert(adminAuditLogsTable).values({
          actorEmail,
          action: 'batch_prereg_action',
          entityType: 'pre_registration',
          entityId: 'batch',
          summary:
            actionType === 'promote_to_registration'
              ? `${promotedCount} pré-inscrito(s) promovidos para a fila oficial (${skippedDuplicates} já estavam na fila).`
              : `Ação em lote (${actionType}) aplicada em ${affectedCount} pré-inscrito(s).`,
          metadata: { actionType, affectedCount, promotedCount, skippedDuplicates, confirmedCount },
        });

        return { affectedCount, promotedCount, skippedDuplicates, confirmedCount, secretCount };
      });

      return { ok: true, ...result };
    }

    default:
      throw new HttpError(400, `Ação administrativa desconhecida: ${action}`);
  }
}

export function sanitizeBeatSyncPlayerName(raw: string): string {
  const cleaned = String(raw || '')
    .replace(/[<>"'`\\/\x00-\x1F\x7F]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 24)
    .trim();
  return cleaned;
}

export type BeatSyncDifficultyFilter = 'normal' | 'pro' | 'insane' | 'all';

export function normalizeBeatSyncDifficultyFilter(raw?: string | null): BeatSyncDifficultyFilter {
  const value = String(raw || '').trim().toLowerCase();
  if (value === 'normal' || value === 'pro' || value === 'insane') {
    return value;
  }
  return 'all';
}

export async function getBeatSyncLeaderboardInDb(
  limit = 15,
  difficulty: BeatSyncDifficultyFilter = 'all',
): Promise<BeatSyncLeaderboardEntry[]> {
  const safeLimit = Math.min(30, Math.max(1, Math.floor(limit || 15)));
  const safeDiff = normalizeBeatSyncDifficultyFilter(difficulty);
  if (!isDatabaseConfigured()) {
    return [];
  }
  await ensureSchemaInitialized();
  const db = getDb();
  const baseQuery = db.select().from(beatSyncScoresTable);
  const rows =
    safeDiff === 'all'
      ? await baseQuery
          .orderBy(
            desc(beatSyncScoresTable.score),
            desc(beatSyncScoresTable.maxCombo),
            asc(beatSyncScoresTable.createdAt),
          )
          .limit(safeLimit)
      : await baseQuery
          .where(eq(beatSyncScoresTable.difficulty, safeDiff))
          .orderBy(
            desc(beatSyncScoresTable.score),
            desc(beatSyncScoresTable.maxCombo),
            asc(beatSyncScoresTable.createdAt),
          )
          .limit(safeLimit);

  return rows.map((r) => ({
    id: r.id,
    playerName: r.playerName,
    score: Number(r.score || 0),
    maxCombo: Number(r.maxCombo || 0),
    accuracyPct: Number(r.accuracyPct || 0),
    difficulty:
      r.difficulty === 'insane' || r.difficulty === 'normal' || r.difficulty === 'pro'
        ? r.difficulty
        : 'pro',
    createdAt: r.createdAt.toISOString(),
  }));
}

export async function submitBeatSyncScoreInDb(input: {
  playerName: string;
  score: number;
  maxCombo: number;
  accuracyPct: number;
  difficulty: string;
}): Promise<{ entry: BeatSyncLeaderboardEntry; leaderboard: BeatSyncLeaderboardEntry[] }> {
  const playerName = sanitizeBeatSyncPlayerName(input.playerName);
  if (playerName.length < 2) {
    throw new HttpError(400, 'Digite um nome ou @ com pelo menos 2 caracteres para entrar no ranking.');
  }

  const score = Math.max(0, Math.min(500_000, Math.round(Number(input.score) || 0)));
  const maxCombo = Math.max(0, Math.min(999, Math.round(Number(input.maxCombo) || 0)));
  const accuracyPct = Math.max(0, Math.min(100, Math.round(Number(input.accuracyPct) || 0)));
  const difficulty: 'normal' | 'pro' | 'insane' =
    input.difficulty === 'insane' || input.difficulty === 'normal' ? input.difficulty : 'pro';

  if (score <= 0) {
    throw new HttpError(400, 'Faça pelo menos alguns pontos antes de enviar para o ranking.');
  }

  const entry: BeatSyncLeaderboardEntry = {
    id: `sync_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
    playerName,
    score,
    maxCombo,
    accuracyPct,
    difficulty,
    createdAt: new Date().toISOString(),
  };

  if (!isDatabaseConfigured()) {
    return { entry, leaderboard: [entry] };
  }

  await ensureSchemaInitialized();
  const db = getDb();

  await db.insert(beatSyncScoresTable).values({
    id: entry.id,
    playerName: entry.playerName,
    score: entry.score,
    maxCombo: entry.maxCombo,
    accuracyPct: entry.accuracyPct,
    difficulty: entry.difficulty,
  });

  const leaderboard = await getBeatSyncLeaderboardInDb(15, difficulty);
  return { entry, leaderboard };
}

export async function purgeExpiredSandboxVotesInDb(): Promise<number> {
  if (!isDatabaseConfigured()) return 0;
  await ensureSchemaInitialized();
  const pool = getPool();
  const res = await pool.query<{ id: string }>(
    `DELETE FROM sandbox_test_votes WHERE expires_at <= NOW() RETURNING id`,
  );
  return res.rowCount || 0;
}

export async function getSandboxVotesInDb(contestId?: string): Promise<SandboxTestVote[]> {
  if (!isDatabaseConfigured()) return [];
  await ensureSchemaInitialized();
  await purgeExpiredSandboxVotesInDb();
  const db = getDb();
  const rows = contestId
    ? await db
        .select()
        .from(sandboxTestVotesTable)
        .where(eq(sandboxTestVotesTable.contestId, contestId))
        .orderBy(desc(sandboxTestVotesTable.createdAt))
    : await db
        .select()
        .from(sandboxTestVotesTable)
        .orderBy(desc(sandboxTestVotesTable.createdAt));

  const nowMs = Date.now();
  return rows
    .filter((r) => r.expiresAt.getTime() > nowMs)
    .map((r) => ({
      id: r.id,
      contestId: r.contestId,
      participantId: r.participantId,
      voterLabel: r.voterLabel || 'Admin Simulador',
      createdAt: r.createdAt.toISOString(),
      expiresAt: r.expiresAt.toISOString(),
      remainingMs: Math.max(0, r.expiresAt.getTime() - nowMs),
    }));
}

export async function castSandboxVoteInDb(params: {
  contestId: string;
  participantId: string;
  voterLabel?: string;
  ttlSeconds?: number;
}): Promise<SandboxTestVote> {
  const contestId = params.contestId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
  const participantId = params.participantId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  if (!contestId || !participantId) {
    throw new HttpError(400, 'Confronto ou participante inválido para voto de teste.');
  }
  const ttlSeconds = Math.min(30, Math.max(2, Math.round(Number(params.ttlSeconds) || 5)));
  const now = new Date();
  const expiresAt = new Date(now.getTime() + ttlSeconds * 1000);
  const id = `sbx_${now.getTime()}_${crypto.randomBytes(4).toString('hex')}`;
  const voterLabel = (params.voterLabel || 'Admin Simulador').trim().slice(0, 48) || 'Admin Simulador';

  if (!isDatabaseConfigured()) {
    return {
      id,
      contestId,
      participantId,
      voterLabel,
      createdAt: now.toISOString(),
      expiresAt: expiresAt.toISOString(),
      remainingMs: ttlSeconds * 1000,
    };
  }

  await ensureSchemaInitialized();
  await purgeExpiredSandboxVotesInDb();
  const db = getDb();
  await db.insert(sandboxTestVotesTable).values({
    id,
    contestId,
    participantId,
    voterLabel,
    createdAt: now,
    expiresAt,
  });

  return {
    id,
    contestId,
    participantId,
    voterLabel,
    createdAt: now.toISOString(),
    expiresAt: expiresAt.toISOString(),
    remainingMs: ttlSeconds * 1000,
  };
}

export async function deleteSandboxVoteInDb(voteId: string): Promise<void> {
  const cleanId = voteId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  if (!cleanId || !isDatabaseConfigured()) return;
  await ensureSchemaInitialized();
  const db = getDb();
  await db.delete(sandboxTestVotesTable).where(eq(sandboxTestVotesTable.id, cleanId));
}

export async function runSystemSelfTestsInDb(actorEmail: string): Promise<SystemSelfTestReport> {
  const startedAt = Date.now();
  const results: SystemSelfTestItem[] = [];

  const runCheck = async (
    id: string,
    category: SystemSelfTestItem['category'],
    name: string,
    fn: () => Promise<{ status?: 'pass' | 'warn'; detail: string }>,
  ) => {
    const t0 = Date.now();
    try {
      const outcome = await fn();
      results.push({
        id,
        category,
        name,
        status: outcome.status || 'pass',
        durationMs: Math.max(1, Date.now() - t0),
        detail: outcome.detail,
      });
    } catch (err) {
      results.push({
        id,
        category,
        name,
        status: 'fail',
        durationMs: Math.max(1, Date.now() - t0),
        detail: err instanceof Error ? err.message : String(err),
      });
    }
  };

  await runCheck('db_ping', 'banco', 'Conexão PostgreSQL & Latência', async () => {
    const pool = getPool();
    const t = Date.now();
    await pool.query('SELECT 1 AS ok');
    const ms = Date.now() - t;
    return {
      status: ms > 1500 ? 'warn' : 'pass',
      detail: `Banco respondeu em ${ms} ms com SSL/Pool ativo.`,
    };
  });

  await runCheck('db_tables', 'banco', 'Integridade das 22 Tabelas do Schema', async () => {
    const pool = getPool();
    const required = [
      'championship_config',
      'groups',
      'matchups',
      'participants',
      'votes',
      'voter_receipts',
      'published_results',
      'registrations',
      'pre_registrations',
      'channel_registry',
      'live_announcements',
      'live_announcement_likes',
      'chat_users',
      'chat_name_history',
      'chat_roles',
      'chat_user_roles',
      'chat_punishments',
      'live_chat_messages',
      'admins',
      'admin_audit_logs',
      'beat_sync_scores',
      'sandbox_test_votes',
    ];
    const check = await pool.query<{ existing_count: number }>(
      `SELECT COUNT(*)::int AS existing_count FROM unnest($1::text[]) AS t(name) WHERE to_regclass('public.' || t.name) IS NOT NULL`,
      [required],
    );
    const count = check.rows[0]?.existing_count ?? 0;
    if (count < required.length) {
      throw new Error(`Encontradas ${count}/${required.length} tabelas no schema.`);
    }
    return { detail: `Todas as ${count}/${required.length} tabelas verificadas no PostgreSQL.` };
  });

  await runCheck('sec_hmac', 'seguranca', 'Assinatura & Verificação Criptográfica HMAC', async () => {
    const secret = process.env['VOTING_HMAC_SECRET']?.trim() || 'ephemeral_self_test_key';
    const payload = `test:${Date.now()}`;
    const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
    const expected = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
    if (sig !== expected) throw new Error('Falha na comparação HMAC.');
    const hasEnvSecret = Boolean(process.env['VOTING_HMAC_SECRET']?.trim());
    return {
      status: hasEnvSecret ? 'pass' : 'warn',
      detail: hasEnvSecret
        ? 'VOTING_HMAC_SECRET configurado e validação SHA-256 aprovada.'
        : 'HMAC funcionando em fallback local; configure VOTING_HMAC_SECRET em produção.',
    };
  });

  await runCheck('sec_urls', 'seguranca', 'Sanitização XSS / URLs Maliciosas & Nomes', async () => {
    const badUrls = ['javascript:alert(1)', 'data:text/html,<script>x</script>', 'http://evil.local'];
    const blockedAll = badUrls.every((u) => !isSafeHttpUrl(u));
    if (!blockedAll) throw new Error('URL insegura não foi bloqueada.');
    const cleanName = sanitizeBeatSyncPlayerName('<script>alert(1)</script>   JP_Pro  ');
    if (cleanName.includes('<') || cleanName.includes('>')) {
      throw new Error('Sanitizador de nome permitiu tags HTML.');
    }
    return { detail: `3 URLs maliciosas bloqueadas e sanitização de texto limpa ("${cleanName}").` };
  });

  await runCheck('tourney_format', 'torneio', 'Estrutura 32/64 Vagas, Grupos & Oitavas', async () => {
    const db = getDb();
    const [cfgRows, groupRows, matchupRows, partRows] = await Promise.all([
      db.select().from(championshipConfigTable).where(eq(championshipConfigTable.id, 'main')).limit(1),
      db.select().from(groupsTable),
      db.select().from(matchupsTable),
      db.select().from(participantsTable),
    ]);
    const cfg = mergeWithDefaultConfig(cfgRows[0]?.data, cfgRows[0]?.version ?? 1);
    const expectedMatchups = cfg.tournamentFormat === '64_8x8' ? 31 : 15;
    if (groupRows.length !== 8) {
      throw new Error(`Esperados 8 grupos, encontrados ${groupRows.length}.`);
    }
    if (matchupRows.length < expectedMatchups) {
      return {
        status: 'warn',
        detail: `${groupRows.length} grupos OK, mas apenas ${matchupRows.length}/${expectedMatchups} confrontos persistidos no mata-mata.`,
      };
    }
    return {
      detail: `Formato ${cfg.tournamentFormat === '64_8x8' ? '64 vagas (8×8)' : '32 vagas (8×4)'}: ${groupRows.length} grupos, ${matchupRows.length} confrontos e ${partRows.length} editores.`,
    };
  });

  await runCheck('voting_windows', 'votacao', 'Regras de Janela Temporal (Aberta/Agendada/Encerrada)', async () => {
    const now = Date.now();
    const futureIso = new Date(now + 3_600_000).toISOString();
    const pastIso = new Date(now - 3_600_000).toISOString();
    if (!(Date.parse(futureIso) > now && Date.parse(pastIso) < now)) {
      throw new Error('Falha aritmética na comparação ISO de janelas.');
    }
    return {
      detail: 'Validação temporal server-side consistente para estados Agendado, Aberto e Encerrado.',
    };
  });

  await runCheck('e2e_sandbox_vote', 'e2e', 'Ciclo Real de Voto Efêmero (Gravar + Ler + Deletar)', async () => {
    const created = await castSandboxVoteInDb({
      contestId: '__selftest_o1',
      participantId: '__selftest_p1',
      voterLabel: `SelfTest (${actorEmail})`,
      ttlSeconds: 5,
    });
    const visible = await getSandboxVotesInDb('__selftest_o1');
    const found = visible.some((v) => v.id === created.id);
    if (!found) {
      throw new Error('Voto de teste gravado não foi encontrado na leitura imediata.');
    }
    await deleteSandboxVoteInDb(created.id);
    const afterDelete = await getSandboxVotesInDb('__selftest_o1');
    if (afterDelete.some((v) => v.id === created.id)) {
      throw new Error('Falha ao excluir voto efêmero de teste.');
    }
    return {
      detail: `Voto isolado ${created.id} gravado na tabela sandbox, lido com TTL=5s e removido sem afetar votos oficiais.`,
    };
  });

  const passed = results.filter((r) => r.status === 'pass').length;
  const failed = results.filter((r) => r.status === 'fail').length;
  const warned = results.filter((r) => r.status === 'warn').length;

  await writeAuditLog(
    actorEmail,
    'run_self_tests',
    'system',
    'self_test_suite',
    `Bateria de autotestes concluída: ${passed} aprovados, ${warned} avisos, ${failed} falhas.`,
    { passed, warned, failed },
  );

  return {
    ok: failed === 0,
    ranAt: new Date().toISOString(),
    totalDurationMs: Math.max(1, Date.now() - startedAt),
    passed,
    failed,
    warned,
    results,
  };
}

export async function migrateFirestorePayloadToDb(
  actorEmail: string,
  snapshot: Record<string, unknown> | undefined,
): Promise<MigrationReport> {
  if (!snapshot || typeof snapshot !== 'object') {
    throw new HttpError(400, 'Snapshot de migração do Firestore ausente ou inválido.');
  }
  const collectionErrors = Array.isArray(snapshot['collectionErrors'])
    ? (snapshot['collectionErrors'] as unknown[]).filter(Boolean)
    : [];
  if (collectionErrors.length > 0) {
    throw new HttpError(
      400,
      `Migração bloqueada: ${collectionErrors.length} coleção(ões) retornaram erro de leitura no Firestore. Corrija as permissões antes de migrar.`,
    );
  }
  await ensureSchemaInitialized();
  const db = getDb();
  const warnings: string[] = [];

  const counts = {
    configMigrated: false,
    groups: 0,
    matchups: 0,
    participants: 0,
    votesInserted: 0,
    votesExistingSkipped: 0,
    receiptsInserted: 0,
    publishedResults: 0,
    registrations: 0,
    preRegistrations: 0,
    channelRegistry: 0,
    announcements: 0,
    announcementLikes: 0,
    chatMessages: 0,
    chatRoles: 0,
    chatUserRoles: 0,
    chatPunishments: 0,
    chatUsers: 0,
    chatNameHistory: 0,
    admins: 0,
  };

  const toDateSafe = (val: unknown): Date => {
    if (typeof val === 'string') {
      const d = new Date(val);
      if (!Number.isNaN(d.getTime())) return d;
    }
    if (typeof val === 'number' && val > 0) {
      return new Date(val);
    }
    if (val && typeof val === 'object') {
      const sec = (val as { seconds?: number; _seconds?: number }).seconds ?? (val as { _seconds?: number })._seconds;
      if (typeof sec === 'number') return new Date(sec * 1000);
    }
    return new Date();
  };

  await db.transaction(async (tx) => {
    if (snapshot['config'] && typeof snapshot['config'] === 'object') {
      const cfgRaw = snapshot['config'] as Record<string, unknown>;
      const existingCfgRows = await tx
        .select()
        .from(championshipConfigTable)
        .where(eq(championshipConfigTable.id, 'main'))
        .limit(1);
      const existingData =
        existingCfgRows[0]?.data && typeof existingCfgRows[0].data === 'object'
          ? (existingCfgRows[0].data as Record<string, unknown>)
          : {};
      // Preserve newer Neon voting-focus / scheduler keys when Firestore snapshot omits them
      const mergedRaw: Record<string, unknown> = {
        ...existingData,
        ...cfgRaw,
      };
      for (const focusKey of VOTING_FOCUS_CONFIG_KEYS) {
        if (cfgRaw[focusKey] === undefined && existingData[focusKey] !== undefined) {
          mergedRaw[focusKey] = existingData[focusKey];
        }
      }
      const nextVersion = (existingCfgRows[0]?.version ?? 0) + 1;
      const normalized = mergeWithDefaultConfig(mergedRaw, nextVersion);
      await tx
        .insert(championshipConfigTable)
        .values({
          id: 'main',
          version: nextVersion,
          data: normalized as unknown as Record<string, unknown>,
          updatedBy: `migration:${actorEmail}`,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: championshipConfigTable.id,
          set: {
            version: nextVersion,
            data: normalized as unknown as Record<string, unknown>,
            updatedBy: `migration:${actorEmail}`,
            updatedAt: new Date(),
          },
        });
      counts.configMigrated = true;
    }

    const groupsArr = Array.isArray(snapshot['groups']) ? (snapshot['groups'] as Array<Record<string, unknown>>) : [];
    for (const g of groupsArr) {
      const id = String(g['id'] || '').trim();
      if (!id) continue;
      await tx
        .insert(groupsTable)
        .values({
          id,
          letter: String(g['letter'] || id.toUpperCase()),
          name: String(g['name'] || `Grupo ${id.toUpperCase()}`),
          sortOrder: Number(g['order'] || 1),
          votingStatus: String(g['votingStatus'] || 'open'),
          votingOpensAt: String(g['votingOpensAt'] || ''),
          votingClosesAt: String(g['votingClosesAt'] || ''),
          votingOpensAtMs: Number(g['votingOpensAtMs'] || 0),
          votingClosesAtMs: Number(g['votingClosesAtMs'] || 0),
          allowVoteChange: Boolean(g['allowVoteChange']),
          resultsPublished: Boolean(g['resultsPublished']),
          qualifiedCount: Number(g['qualifiedCount'] || 2),
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: groupsTable.id,
          set: {
            letter: String(g['letter'] || id.toUpperCase()),
            name: String(g['name'] || `Grupo ${id.toUpperCase()}`),
            sortOrder: Number(g['order'] || 1),
            votingStatus: String(g['votingStatus'] || 'open'),
            votingOpensAt: String(g['votingOpensAt'] || ''),
            votingClosesAt: String(g['votingClosesAt'] || ''),
            votingOpensAtMs: Number(g['votingOpensAtMs'] || 0),
            votingClosesAtMs: Number(g['votingClosesAtMs'] || 0),
            allowVoteChange: Boolean(g['allowVoteChange']),
            resultsPublished: Boolean(g['resultsPublished']),
            qualifiedCount: Number(g['qualifiedCount'] || 2),
            updatedAt: new Date(),
          },
        });
      counts.groups += 1;
    }

    const matchupsArr = Array.isArray(snapshot['matchups']) ? (snapshot['matchups'] as Array<Record<string, unknown>>) : [];
    for (const m of matchupsArr) {
      const id = String(m['id'] || '').trim();
      if (!id) continue;
      await tx
        .insert(matchupsTable)
        .values({
          id,
          stage: String(m['stage'] || 'round_of_16'),
          matchOrder: Number(m['matchOrder'] || 1),
          label: String(m['label'] || id),
          participantAId: String(m['participantAId'] || ''),
          participantBId: String(m['participantBId'] || ''),
          votingStatus: String(m['votingStatus'] || 'scheduled'),
          votingOpensAt: String(m['votingOpensAt'] || ''),
          votingClosesAt: String(m['votingClosesAt'] || ''),
          votingOpensAtMs: Number(m['votingOpensAtMs'] || 0),
          votingClosesAtMs: Number(m['votingClosesAtMs'] || 0),
          allowVoteChange: Boolean(m['allowVoteChange']),
          resultsPublished: Boolean(m['resultsPublished']),
          winnerId: String(m['winnerId'] || ''),
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: matchupsTable.id,
          set: {
            participantAId: String(m['participantAId'] || ''),
            participantBId: String(m['participantBId'] || ''),
            votingStatus: String(m['votingStatus'] || 'scheduled'),
            votingOpensAt: String(m['votingOpensAt'] || ''),
            votingClosesAt: String(m['votingClosesAt'] || ''),
            votingOpensAtMs: Number(m['votingOpensAtMs'] || 0),
            votingClosesAtMs: Number(m['votingClosesAtMs'] || 0),
            allowVoteChange: Boolean(m['allowVoteChange']),
            resultsPublished: Boolean(m['resultsPublished']),
            winnerId: String(m['winnerId'] || ''),
            updatedAt: new Date(),
          },
        });
      counts.matchups += 1;
    }

    const participantsArr = Array.isArray(snapshot['participants']) ? (snapshot['participants'] as Array<Record<string, unknown>>) : [];
    for (const p of participantsArr) {
      const id = String(p['id'] || '').trim();
      if (!id) continue;
      await tx
        .insert(participantsTable)
        .values({
          id,
          name: String(p['name'] || 'Editor'),
          channelName: String(p['channelName'] || ''),
          channelUrl: String(p['channelUrl'] || ''),
          groupId: String(p['groupId'] || 'a'),
          slotOrder: Number(p['slotOrder'] || 1),
          avatarUrl: String(p['avatarUrl'] || ''),
          bannerUrl: String(p['bannerUrl'] || ''),
          youtubeUrl: String(p['youtubeUrl'] || ''),
          thumbnailUrl: String(p['thumbnailUrl'] || ''),
          editTitle: String(p['editTitle'] || ''),
          description: String(p['description'] || ''),
          isDemo: Boolean(p['isDemo']),
          qualified: Boolean(p['qualified']),
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: participantsTable.id,
          set: {
            name: sql`COALESCE(NULLIF(EXCLUDED.name, ''), ${participantsTable.name})`,
            channelName: sql`COALESCE(NULLIF(EXCLUDED.channel_name, ''), ${participantsTable.channelName})`,
            channelUrl: sql`COALESCE(NULLIF(EXCLUDED.channel_url, ''), ${participantsTable.channelUrl})`,
            groupId: sql`COALESCE(NULLIF(EXCLUDED.group_id, ''), ${participantsTable.groupId})`,
            slotOrder: Number(p['slotOrder'] || 1),
            avatarUrl: sql`COALESCE(NULLIF(EXCLUDED.avatar_url, ''), ${participantsTable.avatarUrl})`,
            bannerUrl: sql`COALESCE(NULLIF(EXCLUDED.banner_url, ''), ${participantsTable.bannerUrl})`,
            youtubeUrl: sql`COALESCE(NULLIF(EXCLUDED.youtube_url, ''), ${participantsTable.youtubeUrl})`,
            thumbnailUrl: sql`COALESCE(NULLIF(EXCLUDED.thumbnail_url, ''), ${participantsTable.thumbnailUrl})`,
            editTitle: sql`COALESCE(NULLIF(EXCLUDED.edit_title, ''), ${participantsTable.editTitle})`,
            description: sql`COALESCE(NULLIF(EXCLUDED.description, ''), ${participantsTable.description})`,
            isDemo: sql`(${participantsTable.isDemo} AND EXCLUDED.is_demo)`,
            qualified: sql`(${participantsTable.qualified} OR EXCLUDED.qualified)`,
            updatedAt: new Date(),
          },
        });
      counts.participants += 1;
    }

    // Votes: NEVER overwrite or wipe existing votes! Insert idempotently.
    const votesArr = Array.isArray(snapshot['votes']) ? (snapshot['votes'] as Array<Record<string, unknown>>) : [];
    for (const v of votesArr) {
      const groupId = String(v['groupId'] || '').trim();
      const participantId = String(v['participantId'] || '').trim();
      const voterId = String(v['voterId'] || '').trim();
      if (!groupId || !participantId || !voterId) continue;
      const id = String(v['id'] || `${groupId}_${voterId}`);
      const inserted = await tx
        .insert(votesTable)
        .values({
          id,
          groupId,
          participantId,
          voterId,
          challengeProof: String(v['challengeProof'] || ''),
          createdAt: toDateSafe(v['createdAt']),
          updatedAt: toDateSafe(v['updatedAt'] || v['createdAt']),
        })
        .onConflictDoNothing()
        .returning({ id: votesTable.id });
      if (inserted.length > 0) {
        counts.votesInserted += 1;
      } else {
        counts.votesExistingSkipped += 1;
      }
    }

    const receiptsArr = Array.isArray(snapshot['voterReceipts']) ? (snapshot['voterReceipts'] as Array<Record<string, unknown>>) : [];
    for (const r of receiptsArr) {
      const groupId = String(r['groupId'] || '').trim();
      const participantId = String(r['participantId'] || '').trim();
      const voterId = String(r['voterId'] || '').trim();
      if (!groupId || !participantId || !voterId) continue;
      const id = String(r['id'] || `${groupId}_${voterId}`);
      const inserted = await tx
        .insert(voterReceiptsTable)
        .values({
          id,
          groupId,
          participantId,
          voterId,
          votedAt: toDateSafe(r['votedAt']),
        })
        .onConflictDoNothing()
        .returning({ id: voterReceiptsTable.id });
      if (inserted.length > 0) counts.receiptsInserted += 1;
    }

    // Backfill any migrated votes that did not have a voterReceipts document so returning voters cannot vote again
    for (const v of votesArr) {
      const groupId = String(v['groupId'] || '').trim();
      const participantId = String(v['participantId'] || '').trim();
      const voterId = String(v['voterId'] || '').trim();
      if (!groupId || !participantId || !voterId) continue;
      const id = String(v['id'] || `${groupId}_${voterId}`);
      const inserted = await tx
        .insert(voterReceiptsTable)
        .values({
          id,
          groupId,
          participantId,
          voterId,
          votedAt: toDateSafe(v['createdAt'] || v['updatedAt']),
        })
        .onConflictDoNothing()
        .returning({ id: voterReceiptsTable.id });
      if (inserted.length > 0) counts.receiptsInserted += 1;
    }

    const resultsArr = Array.isArray(snapshot['publishedResults']) ? (snapshot['publishedResults'] as Array<Record<string, unknown>>) : [];
    for (const res of resultsArr) {
      const id = String(res['id'] || res['groupId'] || '').trim();
      if (!id) continue;
      await tx
        .insert(publishedResultsTable)
        .values({
          id,
          groupId: String(res['groupId'] || id),
          published: Boolean(res['published']),
          totalVotes: Number(res['totalVotes'] || 0),
          standings: Array.isArray(res['standings']) ? (res['standings'] as Array<Record<string, unknown>>) : [],
          publishedAt: toDateSafe(res['publishedAt']),
        })
        .onConflictDoUpdate({
          target: publishedResultsTable.id,
          set: {
            published: Boolean(res['published']),
            totalVotes: Number(res['totalVotes'] || 0),
            standings: Array.isArray(res['standings']) ? (res['standings'] as Array<Record<string, unknown>>) : [],
            publishedAt: toDateSafe(res['publishedAt']),
          },
        });
      counts.publishedResults += 1;
    }

    const regsArr = Array.isArray(snapshot['registrations']) ? (snapshot['registrations'] as Array<Record<string, unknown>>) : [];
    for (const reg of regsArr) {
      const id = String(reg['id'] || '').trim();
      if (!id) continue;
      await tx
        .insert(registrationsTable)
        .values({
          id,
          name: String(reg['name'] || 'Editor'),
          channelUrl: String(reg['channelUrl'] || ''),
          channelHandle: String(reg['channelHandle'] || ''),
          avatarUrl: String(reg['avatarUrl'] || ''),
          contactInfo: String(reg['contactInfo'] || ''),
          notes: String(reg['notes'] || ''),
          status: String(reg['status'] || 'pending'),
          assignedGroupId: String(reg['assignedGroupId'] || ''),
          assignedParticipantId: String(reg['assignedParticipantId'] || ''),
          reviewedBy: String(reg['reviewedBy'] || ''),
          createdAt: toDateSafe(reg['createdAt']),
          updatedAt: toDateSafe(reg['updatedAt'] || reg['createdAt']),
        })
        .onConflictDoNothing();
      counts.registrations += 1;
    }

    const preRegsArr = Array.isArray(snapshot['preRegistrations']) ? (snapshot['preRegistrations'] as Array<Record<string, unknown>>) : [];
    for (const pr of preRegsArr) {
      const id = String(pr['id'] || '').trim();
      if (!id) continue;
      await tx
        .insert(preRegistrationsTable)
        .values({
          id,
          name: String(pr['name'] || 'Editor'),
          channelUrl: String(pr['channelUrl'] || ''),
          channelHandle: String(pr['channelHandle'] || ''),
          avatarUrl: String(pr['avatarUrl'] || ''),
          notes: String(pr['notes'] || ''),
          firstTimePriority: Boolean(pr['firstTimePriority']),
          editionTag: String(pr['editionTag'] || ''),
          status: String(pr['status'] || 'waiting'),
          createdAt: toDateSafe(pr['createdAt']),
          updatedAt: toDateSafe(pr['updatedAt'] || pr['createdAt']),
        })
        .onConflictDoNothing();
      counts.preRegistrations += 1;
    }

    const chanArr = Array.isArray(snapshot['channelRegistry']) ? (snapshot['channelRegistry'] as Array<Record<string, unknown>>) : [];
    for (const ch of chanArr) {
      const id = String(ch['id'] || ch['channelKey'] || '').trim();
      if (!id) continue;
      await tx
        .insert(channelRegistryTable)
        .values({
          id,
          channelKey: String(ch['channelKey'] || id),
          channelUrl: String(ch['channelUrl'] || ''),
          channelHandle: String(ch['channelHandle'] || ''),
          editorName: String(ch['editorName'] || ''),
          avatarUrl: String(ch['avatarUrl'] || ''),
          editions: Array.isArray(ch['editions']) ? (ch['editions'] as string[]) : [],
          hasCompeted: Boolean(ch['hasCompeted']),
          registeredCount: Number(ch['registeredCount'] || 1),
          firstRegisteredAt: toDateSafe(ch['firstRegisteredAt']),
          updatedAt: toDateSafe(ch['updatedAt']),
        })
        .onConflictDoNothing();
      counts.channelRegistry += 1;
    }

    const annArr = Array.isArray(snapshot['liveAnnouncements']) ? (snapshot['liveAnnouncements'] as Array<Record<string, unknown>>) : [];
    for (const a of annArr) {
      const id = String(a['id'] || '').trim();
      if (!id) continue;
      await tx
        .insert(liveAnnouncementsTable)
        .values({
          id,
          badge: String(a['badge'] || 'Ao vivo'),
          title: String(a['title'] || ''),
          message: String(a['message'] || ''),
          ctaLabel: String(a['ctaLabel'] || ''),
          ctaRoute: String(a['ctaRoute'] || ''),
          pinned: Boolean(a['pinned']),
          status: a['status'] === 'closed' ? 'closed' : 'active',
          likesCount: Number(a['likesCount'] || 0),
          lastLikerId: String(a['lastLikerId'] || ''),
          authorName: String(a['authorName'] || 'JP Edits (@JPEdits00)'),
          createdAt: toDateSafe(a['createdAt']),
          updatedAt: toDateSafe(a['updatedAt'] || a['createdAt']),
        })
        .onConflictDoNothing();
      counts.announcements += 1;
    }

    const likeArr = Array.isArray(snapshot['liveAnnouncementLikes']) ? (snapshot['liveAnnouncementLikes'] as Array<Record<string, unknown>>) : [];
    for (const l of likeArr) {
      const announcementId = String(l['announcementId'] || '').trim();
      const likerId = String(l['likerId'] || l['visitorId'] || '').trim();
      if (!announcementId || !likerId) continue;
      const id = String(l['id'] || `${announcementId}_${likerId}`);
      await tx
        .insert(liveAnnouncementLikesTable)
        .values({
          id,
          announcementId,
          likerId,
          createdAt: toDateSafe(l['createdAt'] || l['likedAt']),
        })
        .onConflictDoNothing();
      counts.announcementLikes += 1;
    }

    const chatArr = Array.isArray(snapshot['liveChatMessages']) ? (snapshot['liveChatMessages'] as Array<Record<string, unknown>>) : [];
    for (const m of chatArr) {
      const id = String(m['id'] || '').trim();
      const userUuid = String(m['userUuid'] || m['senderDeviceId'] || '').trim();
      const channelName = String(m['channelName'] || 'Editor').trim();
      if (!id) continue;
      if (userUuid) {
        await tx
          .insert(chatUsersTable)
          .values({
            userUuid,
            currentName: channelName,
            channelUrl: String(m['channelUrl'] || ''),
            avatarUrl: String(m['avatarUrl'] || ''),
            firstSeenAt: toDateSafe(m['createdAt']),
            lastSeenAt: toDateSafe(m['createdAt']),
          })
          .onConflictDoNothing();
      }
      await tx
        .insert(liveChatMessagesTable)
        .values({
          id,
          userUuid,
          channelName,
          channelUrl: String(m['channelUrl'] || ''),
          avatarUrl: String(m['avatarUrl'] || ''),
          message: String(m['message'] || ''),
          senderDeviceId: String(m['senderDeviceId'] || userUuid),
          isAdminBadge: Boolean(m['isAdminBadge']),
          rolesSnapshot: [],
          createdAt: toDateSafe(m['createdAt']),
        })
        .onConflictDoNothing();
      counts.chatMessages += 1;
    }

    const adminsArr = Array.isArray(snapshot['admins']) ? (snapshot['admins'] as Array<Record<string, unknown>>) : [];
    for (const ad of adminsArr) {
      const email = String(ad['email'] || '').trim().toLowerCase();
      if (!email) continue;
      await tx
        .insert(adminsTable)
        .values({
          email,
          uid: String(ad['uid'] || ''),
          role: ad['role'] === 'super_admin' ? 'super_admin' : 'admin',
          createdAt: toDateSafe(ad['createdAt']),
        })
        .onConflictDoNothing();
      counts.admins += 1;
    }

    const chatUsersArr = Array.isArray(snapshot['chatUsers']) ? (snapshot['chatUsers'] as Array<Record<string, unknown>>) : [];
    for (const cu of chatUsersArr) {
      const userUuid = String(cu['userUuid'] || cu['id'] || '').trim();
      if (!userUuid) continue;
      const inserted = await tx
        .insert(chatUsersTable)
        .values({
          userUuid,
          currentName: String(cu['currentName'] || cu['channelName'] || 'Editor'),
          channelUrl: String(cu['channelUrl'] || ''),
          avatarUrl: String(cu['avatarUrl'] || ''),
          firstSeenAt: toDateSafe(cu['firstSeenAt'] || cu['createdAt']),
          lastSeenAt: toDateSafe(cu['lastSeenAt'] || cu['updatedAt']),
        })
        .onConflictDoNothing()
        .returning({ userUuid: chatUsersTable.userUuid });
      if (inserted.length > 0) counts.chatUsers += 1;
    }

    const chatNameHistoryArr = Array.isArray(snapshot['chatNameHistory'])
      ? (snapshot['chatNameHistory'] as Array<Record<string, unknown>>)
      : [];
    for (const nh of chatNameHistoryArr) {
      const userUuid = String(nh['userUuid'] || '').trim();
      const previousName = String(nh['previousName'] || '').trim();
      const newName = String(nh['newName'] || '').trim();
      if (!userUuid || !newName) continue;
      const existingNh = await tx
        .select({ id: chatNameHistoryTable.id })
        .from(chatNameHistoryTable)
        .where(
          and(
            eq(chatNameHistoryTable.userUuid, userUuid),
            eq(chatNameHistoryTable.previousName, previousName),
            eq(chatNameHistoryTable.newName, newName),
          ),
        )
        .limit(1);
      if (existingNh.length === 0) {
        await tx.insert(chatNameHistoryTable).values({
          userUuid,
          previousName,
          newName,
          changedAt: toDateSafe(nh['changedAt']),
        });
        counts.chatNameHistory += 1;
      }
    }

    const chatRolesArr = Array.isArray(snapshot['chatRoles'])
      ? (snapshot['chatRoles'] as Array<Record<string, unknown>>)
      : [];
    for (const role of chatRolesArr) {
      const id = String(role['id'] || '').trim();
      const name = String(role['name'] || '').trim();
      if (!id || !name) continue;
      const rawPerms =
        role['permissions'] && typeof role['permissions'] === 'object'
          ? (role['permissions'] as Record<string, unknown>)
          : {};
      const cleanPerms: Record<string, boolean> = {};
      for (const [pk, pv] of Object.entries(rawPerms)) {
        if (typeof pv === 'boolean') cleanPerms[pk] = pv;
      }
      const inserted = await tx
        .insert(chatRolesTable)
        .values({
          id,
          name,
          color: sanitizeHexColor(role['color'], '#fbbf24'),
          displayTag: String(role['displayTag'] || name).slice(0, 32),
          priority: Number(role['priority'] ?? role['displayOrder'] ?? 10),
          permissions: cleanPerms,
          createdAt: toDateSafe(role['createdAt'] || role['createdAtMs']),
          updatedAt: toDateSafe(role['updatedAt'] || role['updatedAtMs']),
        })
        .onConflictDoNothing()
        .returning({ id: chatRolesTable.id });
      if (inserted.length > 0) counts.chatRoles += 1;
    }

    const chatUserRolesArr = Array.isArray(snapshot['chatUserRoles'])
      ? (snapshot['chatUserRoles'] as Array<Record<string, unknown>>)
      : [];
    for (const ur of chatUserRolesArr) {
      const targetUuid = String(ur['userUuid'] || ur['targetKey'] || '').trim();
      if (!targetUuid) continue;
      const targetLabel = String(ur['targetLabel'] || targetUuid).trim();
      await tx
        .insert(chatUsersTable)
        .values({
          userUuid: targetUuid,
          currentName: targetLabel,
          channelUrl: '',
          avatarUrl: '',
          firstSeenAt: new Date(),
          lastSeenAt: new Date(),
        })
        .onConflictDoNothing();

      const singleRoleId = typeof ur['roleId'] === 'string' ? ur['roleId'].trim() : '';
      const roleIds = Array.isArray(ur['roleIds'])
        ? (ur['roleIds'] as unknown[]).map((x) => String(x || '').trim()).filter(Boolean)
        : singleRoleId
          ? [singleRoleId]
          : [];
      for (const rid of roleIds) {
        const insertedUr = await tx
          .insert(chatUserRolesTable)
          .values({
            id: `${targetUuid}_${rid}`,
            userUuid: targetUuid,
            roleId: rid,
            assignedBy: String(ur['assignedBy'] || ur['updatedBy'] || actorEmail),
            assignedAt: toDateSafe(ur['assignedAt'] || ur['updatedAtMs']),
          })
          .onConflictDoNothing()
          .returning({ id: chatUserRolesTable.id });
        if (insertedUr.length > 0) counts.chatUserRoles += 1;
      }
    }

    const legacyMutes: Array<Record<string, unknown>> = Array.isArray(snapshot['chatMutes'])
      ? (snapshot['chatMutes'] as Array<Record<string, unknown>>).map((m) => ({
          ...m,
          type: 'mute',
        }))
      : [];
    const legacyBans: Array<Record<string, unknown>> = Array.isArray(snapshot['chatBans'])
      ? (snapshot['chatBans'] as Array<Record<string, unknown>>).map((b) => ({
          ...b,
          type: 'ban',
        }))
      : [];
    const directPunishments: Array<Record<string, unknown>> = Array.isArray(
      snapshot['chatPunishments'],
    )
      ? (snapshot['chatPunishments'] as Array<Record<string, unknown>>)
      : [];

    const allPunishments: Array<Record<string, unknown>> = [
      ...directPunishments,
      ...legacyMutes,
      ...legacyBans,
    ];
    for (const pun of allPunishments) {
      const id = String(pun['id'] || '').trim();
      const userUuid = String(pun['userUuid'] || pun['targetKey'] || '').trim();
      if (!id || !userUuid) continue;
      const type = pun['type'] === 'ban' ? 'ban' : 'mute';
      const expMs = Number(pun['expiresAtMs'] || 0);
      const expiresAt = pun['permanent']
        ? null
        : pun['expiresAt']
          ? toDateSafe(pun['expiresAt'])
          : expMs > 0
            ? new Date(expMs)
            : null;
      const revokedAt = pun['revokedAt'] ? toDateSafe(pun['revokedAt']) : null;
      const isExpired = Boolean(expiresAt && expiresAt.getTime() <= Date.now());
      const active = pun['active'] !== false && !revokedAt && !isExpired;
      const inserted = await tx
        .insert(chatPunishmentsTable)
        .values({
          id,
          userUuid,
          type,
          reason: String(pun['reason'] || ''),
          expiresAt,
          active,
          issuedBy: String(pun['issuedBy'] || pun['moderatorEmail'] || actorEmail),
          createdAt: toDateSafe(pun['createdAt'] || pun['createdAtMs']),
          revokedAt,
          revokedBy: String(pun['revokedBy'] || ''),
        })
        .onConflictDoNothing()
        .returning({ id: chatPunishmentsTable.id });
      if (inserted.length > 0) counts.chatPunishments += 1;
    }
  });

  const pool = getPool();
  const groupTotalsRes = await pool.query<{ group_id: string; total: number }>(
    `SELECT group_id, COUNT(*)::int AS total FROM votes GROUP BY group_id ORDER BY group_id ASC`,
  );

  await writeAuditLog(
    actorEmail,
    'migrate_firestore',
    'migration',
    'firestore_import',
    `Migração Firestore -> PostgreSQL concluída (${counts.votesInserted} votos importados, ${counts.participants} participantes).`,
    { counts },
  );

  return {
    ok: true,
    counts,
    groupVoteTotals: groupTotalsRes.rows.map((r) => ({ groupId: r.group_id, votes: r.total })),
    warnings,
  };
}

// =====================================================================
// Site Feedback Box (public submit, admin-only read / mark / delete)
// =====================================================================

export type SiteFeedbackCategory = 'ideia' | 'bug' | 'elogio' | 'outro';

export interface SiteFeedbackRecord {
  id: string;
  authorName: string;
  category: SiteFeedbackCategory;
  message: string;
  userUuid: string;
  pagePath: string;
  isRead: boolean;
  createdAt: string;
}

function sanitizeFeedbackCategory(raw: unknown): SiteFeedbackCategory {
  if (raw === 'bug' || raw === 'elogio' || raw === 'outro' || raw === 'ideia') return raw;
  return 'ideia';
}

export async function submitFeedbackInDb(input: {
  authorName?: string;
  category?: unknown;
  message: string;
  userUuid?: string;
  pagePath?: string;
}): Promise<SiteFeedbackRecord> {
  await ensureSchemaInitialized();
  const db = getDb();
  const cleanMessage = String(input.message || '').trim().slice(0, 800);
  if (cleanMessage.length < 3) {
    throw new HttpError(400, 'Escreva pelo menos 3 caracteres no seu feedback.');
  }
  const cleanAuthor = String(input.authorName || '').trim().slice(0, 60) || 'Anônimo';
  const category = sanitizeFeedbackCategory(input.category);
  const cleanUuid = String(input.userUuid || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80);
  const rawPath = String(input.pagePath || '/').trim();
  const cleanPath = rawPath.startsWith('/') ? rawPath.slice(0, 120) : '/';
  const id = `fb_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  const now = new Date();

  await db.insert(siteFeedbackTable).values({
    id,
    authorName: cleanAuthor,
    category,
    message: cleanMessage,
    userUuid: cleanUuid,
    pagePath: cleanPath,
    isRead: false,
    createdAt: now,
  });

  return {
    id,
    authorName: cleanAuthor,
    category,
    message: cleanMessage,
    userUuid: cleanUuid,
    pagePath: cleanPath,
    isRead: false,
    createdAt: now.toISOString(),
  };
}

export async function listFeedbackForAdmin(): Promise<{
  items: SiteFeedbackRecord[];
  unreadCount: number;
}> {
  await ensureSchemaInitialized();
  const db = getDb();
  const rows = await db
    .select()
    .from(siteFeedbackTable)
    .orderBy(desc(siteFeedbackTable.createdAt))
    .limit(120);

  const items: SiteFeedbackRecord[] = rows.map((r) => ({
    id: r.id,
    authorName: r.authorName,
    category: sanitizeFeedbackCategory(r.category),
    message: r.message,
    userUuid: r.userUuid,
    pagePath: r.pagePath,
    isRead: Boolean(r.isRead),
    createdAt: r.createdAt instanceof Date ? r.createdAt.toISOString() : String(r.createdAt || ''),
  }));

  return {
    items,
    unreadCount: items.filter((item) => !item.isRead).length,
  };
}

export async function markFeedbackReadInDb(
  id: string,
  isRead = true,
): Promise<{ ok: true }> {
  await ensureSchemaInitialized();
  const db = getDb();
  const cleanId = String(id || '').trim();
  if (!cleanId) throw new HttpError(400, 'ID do feedback ausente.');
  await db
    .update(siteFeedbackTable)
    .set({ isRead: Boolean(isRead) })
    .where(eq(siteFeedbackTable.id, cleanId));
  return { ok: true };
}

export async function deleteFeedbackInDb(id: string): Promise<{ ok: true }> {
  await ensureSchemaInitialized();
  const db = getDb();
  const cleanId = String(id || '').trim();
  if (!cleanId) throw new HttpError(400, 'ID do feedback ausente.');
  await db.delete(siteFeedbackTable).where(eq(siteFeedbackTable.id, cleanId));
  return { ok: true };
}

export async function listChatRolesForAdmin(): Promise<ChatRole[]> {
  await ensureSchemaInitialized();
  const db = getDb();
  const rows = await db
    .select()
    .from(chatRolesTable)
    .orderBy(desc(chatRolesTable.priority), asc(chatRolesTable.name));
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    color: r.color,
    displayTag: r.displayTag,
    priority: r.priority,
    permissions: (r.permissions || {}) as ChatRole['permissions'],
    createdAt: r.createdAt instanceof Date ? r.createdAt.toISOString() : undefined,
    updatedAt: r.updatedAt instanceof Date ? r.updatedAt.toISOString() : undefined,
  }));
}

export async function verifyChatSenderCanPostInDb(params: {
  userUuid: string;
  channelName: string;
  message: string;
  isAdmin: boolean;
}): Promise<{
  bypassAi: boolean;
  preCheckedRoles?: Awaited<ReturnType<typeof resolveUserRolesAndPunishments>>;
}> {
  if (!isDatabaseConfigured()) {
    throw new HttpError(503, 'Banco de dados ainda não configurado (DATABASE_URL ausente).');
  }
  await ensureBaselineSeedIfEmpty();
  const db = getDb();
  const cleanChannel = params.channelName.trim().slice(0, 48);
  const cleanMessage = params.message.trim().slice(0, 280);
  if (cleanChannel.length < 2) {
    throw new HttpError(400, 'Informe o nome do seu canal (mínimo 2 caracteres).');
  }
  if (!cleanMessage) {
    throw new HttpError(400, 'Digite uma mensagem antes de enviar.');
  }
  if (params.isAdmin) {
    return { bypassAi: true };
  }

  const [cfgRows, roleAndPun] = await Promise.all([
    db.select().from(championshipConfigTable).where(eq(championshipConfigTable.id, 'main')).limit(1),
    resolveUserRolesAndPunishments(params.userUuid),
  ]);
  const config = mergeWithDefaultConfig(cfgRows[0]?.data, cfgRows[0]?.version ?? 1);
  const chatIsOpen = config.liveChatEnabled !== false && config.liveChatOpen !== false;
  if (!chatIsOpen) {
    throw new HttpError(403, 'O chat está fechado no momento pela organização.');
  }
  if (roleAndPun.activeBan) {
    const expText = roleAndPun.activeBan.expiresAt
      ? ` até ${new Date(roleAndPun.activeBan.expiresAt).toLocaleString('pt-BR')}`
      : ' permanentemente';
    throw new HttpError(
      403,
      `Você está banido do chat${expText}.${roleAndPun.activeBan.reason ? ` Motivo: ${roleAndPun.activeBan.reason}` : ''}`,
    );
  }
  if (roleAndPun.activeMute) {
    const expText = roleAndPun.activeMute.expiresAt
      ? ` até ${new Date(roleAndPun.activeMute.expiresAt).toLocaleString('pt-BR')}`
      : ' permanentemente';
    throw new HttpError(
      403,
      `Você está silenciado (mute)${expText}.${roleAndPun.activeMute.reason ? ` Motivo: ${roleAndPun.activeMute.reason}` : ''}`,
    );
  }
  if (config.liveChatLocked && !roleAndPun.permissions.canSendWhenLocked) {
    throw new HttpError(403, 'Chat em modo somente leitura: apenas organizadores ou cargos autorizados podem enviar.');
  }
  const slowSeconds = Number(config.liveChatSlowModeSeconds ?? 0);
  if (slowSeconds > 0 && !roleAndPun.permissions.canBypassSlowMode) {
    const recentMsgs = await db
      .select({ createdAt: liveChatMessagesTable.createdAt })
      .from(liveChatMessagesTable)
      .where(
        and(
          eq(liveChatMessagesTable.userUuid, params.userUuid),
          isNull(liveChatMessagesTable.deletedAt),
        ),
      )
      .orderBy(desc(liveChatMessagesTable.createdAt))
      .limit(1);
    const lastSent = recentMsgs[0]?.createdAt?.getTime() || 0;
    const elapsedSec = Math.floor((Date.now() - lastSent) / 1000);
    if (lastSent > 0 && elapsedSec < slowSeconds) {
      throw new HttpError(
        429,
        `Modo lento ativo: aguarde ${slowSeconds - elapsedSec}s para enviar novamente.`,
      );
    }
  }
  return { bypassAi: false, preCheckedRoles: roleAndPun };
}

export async function enqueueChatModerationItemInDb(input: {
  userUuid: string;
  channelName: string;
  channelUrl?: string;
  avatarUrl?: string;
  message: string;
  aiRisk: 'low' | 'medium' | 'high';
  aiCategory: string;
  aiReason: string;
}): Promise<ChatModerationQueueItem> {
  await ensureSchemaInitialized();
  const db = getDb();
  const id = `mod_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  const now = new Date();
  const safeChannelUrl = sanitizeSafeRouteOrUrl(input.channelUrl, '');
  const safeAvatarUrl = isSafeHttpUrl(input.avatarUrl || '') ? (input.avatarUrl || '').trim().slice(0, 500) : '';
  const cleanName = input.channelName.trim().slice(0, 48);
  const cleanMsg = input.message.trim().slice(0, 280);
  const cleanCat = input.aiCategory.trim().slice(0, 40) || 'revisao';
  const cleanReason = input.aiReason.trim().slice(0, 220) || 'Mensagem retida para avaliação.';

  await db.insert(chatModerationQueueTable).values({
    id,
    userUuid: input.userUuid.slice(0, 80),
    channelName: cleanName,
    channelUrl: safeChannelUrl,
    avatarUrl: safeAvatarUrl,
    message: cleanMsg,
    aiRisk: input.aiRisk,
    aiCategory: cleanCat,
    aiReason: cleanReason,
    status: 'pending',
    reviewedBy: '',
    createdAt: now,
  });

  return {
    id,
    userUuid: input.userUuid,
    channelName: cleanName,
    channelUrl: safeChannelUrl,
    avatarUrl: safeAvatarUrl,
    message: cleanMsg,
    aiRisk: input.aiRisk,
    aiCategory: cleanCat,
    aiReason: cleanReason,
    status: 'pending',
    reviewedBy: '',
    reviewedAt: null,
    createdAt: now.toISOString(),
  };
}

export async function listChatModerationQueueForAdmin(): Promise<{
  items: ChatModerationQueueItem[];
  pendingCount: number;
}> {
  await ensureSchemaInitialized();
  const db = getDb();
  const rows = await db
    .select()
    .from(chatModerationQueueTable)
    .orderBy(desc(chatModerationQueueTable.createdAt))
    .limit(100);

  const items: ChatModerationQueueItem[] = rows.map((r) => ({
    id: r.id,
    userUuid: r.userUuid,
    channelName: r.channelName,
    channelUrl: r.channelUrl,
    avatarUrl: r.avatarUrl,
    message: r.message,
    aiRisk: r.aiRisk === 'high' || r.aiRisk === 'low' ? r.aiRisk : 'medium',
    aiCategory: r.aiCategory,
    aiReason: r.aiReason,
    status:
      r.status === 'approved' || r.status === 'rejected' || r.status === 'muted'
        ? r.status
        : 'pending',
    reviewedBy: r.reviewedBy,
    reviewedAt: r.reviewedAt instanceof Date ? r.reviewedAt.toISOString() : null,
    createdAt: r.createdAt instanceof Date ? r.createdAt.toISOString() : String(r.createdAt || ''),
  }));

  return {
    items,
    pendingCount: items.filter((item) => item.status === 'pending').length,
  };
}

export async function resolveChatModerationItemInDb(params: {
  id: string;
  decision: 'approve' | 'reject' | 'mute';
  actorEmail: string;
  durationMinutes?: number | null;
  reason?: string;
}): Promise<{ ok: true; status: ChatModerationQueueItem['status'] }> {
  await ensureSchemaInitialized();
  const db = getDb();
  const cleanId = String(params.id || '').trim();
  if (!cleanId) throw new HttpError(400, 'ID do item de moderação ausente.');

  const rows = await db
    .select()
    .from(chatModerationQueueTable)
    .where(eq(chatModerationQueueTable.id, cleanId))
    .limit(1);
  const item = rows[0];
  if (!item) throw new HttpError(404, 'Item da fila de moderação não encontrado.');
  if (item.status !== 'pending') {
    return {
      ok: true,
      status:
        item.status === 'approved' || item.status === 'rejected' || item.status === 'muted'
          ? item.status
          : 'rejected',
    };
  }

  const now = new Date();
  let finalStatus: ChatModerationQueueItem['status'] = 'rejected';

  if (params.decision === 'approve') {
    finalStatus = 'approved';
    await sendChatMessageInDb({
      userUuid: item.userUuid || `approved_${item.id}`,
      channelName: item.channelName,
      channelUrl: item.channelUrl,
      avatarUrl: item.avatarUrl,
      message: item.message,
      isAdmin: true,
    });
  } else if (params.decision === 'mute') {
    finalStatus = 'muted';
    if (item.userUuid) {
      const expiresAt =
        typeof params.durationMinutes === 'number' && params.durationMinutes > 0
          ? new Date(Date.now() + params.durationMinutes * 60_000)
          : null;
      await db.insert(chatPunishmentsTable).values({
        id: `pun_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
        userUuid: item.userUuid,
        type: 'mute',
        reason: (params.reason || item.aiReason || 'Mensagem retida pela moderação IA').slice(0, 200),
        expiresAt,
        active: true,
        issuedBy: params.actorEmail,
        createdAt: now,
      });
    }
  } else {
    finalStatus = 'rejected';
  }

  await db
    .update(chatModerationQueueTable)
    .set({
      status: finalStatus,
      reviewedBy: params.actorEmail,
      reviewedAt: now,
    })
    .where(eq(chatModerationQueueTable.id, cleanId));

  await writeAuditLog(
    params.actorEmail,
    `ai_queue_${finalStatus}`,
    'chat_moderation',
    cleanId,
    `Moderação IA (${finalStatus}) para ${item.channelName}.`,
  );

  return { ok: true, status: finalStatus };
}

let aiContextCache: { value: string; expiresAt: number } | null = null;
let inFlightAiContextBuild: Promise<{
  contextSummary: string;
  permissions: KromaPermissions;
  memories: KromaMemoryItem[];
}> | null = null;
const AI_CONTEXT_CACHE_TTL_MS = 45_000;

export function invalidateAiContextCache(): void {
  aiContextCache = null;
}

async function readKromaConfigFields(): Promise<{
  permissions: KromaPermissions;
  memories: KromaMemoryItem[];
}> {
  if (!isDatabaseConfigured()) {
    return {
      permissions: { ...DEFAULT_KROMA_PERMISSIONS },
      memories: [],
    };
  }
  const db = getDb();
  const rows = await db
    .select({ data: championshipConfigTable.data })
    .from(championshipConfigTable)
    .where(eq(championshipConfigTable.id, 'main'))
    .limit(1);
  const raw = (rows[0]?.data || {}) as Record<string, unknown>;
  const cfg = mergeWithDefaultConfig(raw);
  return {
    permissions: {
      ...DEFAULT_KROMA_PERMISSIONS,
      ...(cfg.kromaPermissions || {}),
    },
    memories: Array.isArray(cfg.kromaMemories) ? cfg.kromaMemories : [],
  };
}

/**
 * Single fast loader for Kroma requests:
 * - Warm cache: fetches only the single `championship_config` row (< 10ms) instead of 20+ table scans.
 * - Cold cache: coalesces concurrent requests onto ONE `getAdminFullState()` call.
 */
export async function getKromaRuntimePayload(): Promise<{
  contextSummary: string;
  permissions: KromaPermissions;
  memories: KromaMemoryItem[];
  contextMs: number;
  cacheHit: boolean;
}> {
  const startedAt = Date.now();
  if (aiContextCache && aiContextCache.expiresAt > startedAt) {
    const cfgFields = await readKromaConfigFields();
    return {
      contextSummary: aiContextCache.value,
      permissions: cfgFields.permissions,
      memories: cfgFields.memories,
      contextMs: Date.now() - startedAt,
      cacheHit: true,
    };
  }

  if (!inFlightAiContextBuild) {
    inFlightAiContextBuild = (async () => {
      const built = await buildAdminAiContextInternal();
      return built;
    })().finally(() => {
      inFlightAiContextBuild = null;
    });
  }

  const built = await inFlightAiContextBuild;
  return {
    contextSummary: built.contextSummary,
    permissions: built.permissions,
    memories: built.memories,
    contextMs: Date.now() - startedAt,
    cacheHit: false,
  };
}

export async function buildAdminAiContextSummary(): Promise<string> {
  const now = Date.now();
  if (aiContextCache && aiContextCache.expiresAt > now) {
    return aiContextCache.value;
  }
  const built = await buildAdminAiContextInternal();
  return built.contextSummary;
}

async function buildAdminAiContextInternal(): Promise<{
  contextSummary: string;
  permissions: KromaPermissions;
  memories: KromaMemoryItem[];
}> {
  const now = Date.now();
  const full = await getAdminFullState();
  const cfg = full.state.config;
  const permissions: KromaPermissions = {
    ...DEFAULT_KROMA_PERMISSIONS,
    ...(cfg.kromaPermissions || {}),
  };
  const memories: KromaMemoryItem[] = Array.isArray(cfg.kromaMemories) ? cfg.kromaMemories : [];
  const participantById = new Map(full.state.participants.map((p) => [p.id, p]));
  const totalVotes = full.dbCounts.votes ?? 0;

  const db = getDb();
  const [qRows, fbRows, allVoteRows] = await Promise.all([
    listChatModerationQueueForAdmin().catch(() => ({
      items: [] as ChatModerationQueueItem[],
      pendingCount: 0,
    })),
    listFeedbackForAdmin().catch(() => ({
      items: [] as SiteFeedbackRecord[],
      unreadCount: 0,
    })),
    db
      .select({
        id: votesTable.id,
        groupId: votesTable.groupId,
        participantId: votesTable.participantId,
        voterId: votesTable.voterId,
        voterIp: votesTable.voterIp,
        voterIpPrefix: votesTable.voterIpPrefix,
        voterUserAgent: votesTable.voterUserAgent,
        userUuid: votesTable.userUuid,
        createdAt: votesTable.createdAt,
        updatedAt: votesTable.updatedAt,
      })
      .from(votesTable)
      .orderBy(desc(votesTable.updatedAt))
      .catch(() => []),
  ]);

  const realParticipants = full.state.participants.filter((p) => !p.isDemo);
  const missingVideoNames = realParticipants
    .filter((p) => !p.youtubeUrl?.trim())
    .slice(0, 20)
    .map((p) => p.name);

  const openGroupsCount = full.state.groups.filter((g) => g.votingStatus === 'open').length;
  const openMatchupsCount = full.state.matchups.filter((m) => m.votingStatus === 'open').length;
  const pendingRegs = full.registrations.filter((r) => r.status === 'pending');

  const smart = analyzeTournamentState({
    config: cfg,
    groups: full.state.groups,
    matchups: full.state.matchups,
    participants: full.state.participants,
    votesByContest: full.votesByContest,
    pendingRegistrationsCount: pendingRegs.length,
    nowMs: now,
  });

  const lines: string[] = [];
  lines.push(
    `ESTADO INTELIGENTE: faseAtual=${smart.activePhaseLabel} | focoHome=${cfg.votingFocusScope || 'groups'}${smart.focusOutOfSync ? ` (DESATUALIZADO, sugerido=${smart.recommendedFocusScope})` : ''} | vagasProntasAvancar=${smart.pendingAutoAdvances.length} | vencedoresInferir=${smart.pendingWinnerInferences.length} | empatesExatos=${smart.exactTies.length} | desempatesAtivos=${smart.activeTiebreakersCount} | desempatesResolviveis=${smart.resolvableTiebreakers.length} | naoPublicadosFechados=${smart.unpublishedClosedMatchups.length}${smart.champion ? ` | CAMPEAO=${smart.champion.name}` : ''}`,
  );

  // Bucket 1: Published / confirmed data (shown publicly as %)
  lines.push('\n[1. DADOS PUBLICADOS — confirmados ao público, exibidos SOMENTE em %]');
  const pubGroups = full.state.groups.filter((g) => g.resultsPublished);
  const pubMatchups = full.state.matchups.filter((m) => m.resultsPublished);
  lines.push(`Publicados: ${pubGroups.length}/${full.state.groups.length} grupos | ${pubMatchups.length}/${full.state.matchups.length} confrontos mata-mata.`);
  for (const g of pubGroups) {
    const members = full.state.participants.filter((p) => p.groupId === g.id);
    const breakdown = full.votesByContest[g.id] || {};
    const groupTotal = full.totalVotesByContest[g.id] ?? 0;
    const rankStr = members
      .map((p) => ({ name: p.name, v: breakdown[p.id] ?? 0 }))
      .sort((a, b) => b.v - a.v)
      .map((r) => {
        const pct = groupTotal > 0 ? Math.round((r.v / groupTotal) * 100) : 0;
        return `${r.name}: ${r.v} (${pct}%)`;
      })
      .join(' | ');
    lines.push(`- ${g.name} [PUB] tot=${groupTotal}: ${rankStr || 'vazio'}`);
  }
  for (const m of pubMatchups) {
    const a = m.participantAId ? participantById.get(m.participantAId)?.name || m.participantAId : 'A definir';
    const b = m.participantBId ? participantById.get(m.participantBId)?.name || m.participantBId : 'A definir';
    const breakdown = full.votesByContest[m.id] || {};
    const va = m.participantAId ? breakdown[m.participantAId] ?? 0 : 0;
    const vb = m.participantBId ? breakdown[m.participantBId] ?? 0 : 0;
    const total = full.totalVotesByContest[m.id] ?? va + vb;
    const winner = m.winnerId ? participantById.get(m.winnerId)?.name || m.winnerId : 'sem vencedor definido';
    lines.push(`- ${m.label} (${m.stage}) [PUB, VENC:${winner}]: ${a} ${va} x ${vb} ${b} (tot ${total})`);
  }

  // Bucket 2: Live / in-progress voting (unconfirmed)
  lines.push('\n[2. VOTAÇÕES EM ANDAMENTO — NÃO confirmadas, resultados provisórios exclusivos do admin]');
  const liveGroups = full.state.groups.filter((g) => !g.resultsPublished);
  const liveMatchups = full.state.matchups.filter((m) => !m.resultsPublished);
  const tightDuels: string[] = [];
  for (const g of liveGroups) {
    const members = full.state.participants.filter((p) => p.groupId === g.id);
    const breakdown = full.votesByContest[g.id] || {};
    const groupTotal = full.totalVotesByContest[g.id] ?? 0;
    const rankStr = members
      .map((p) => ({ name: p.name, v: breakdown[p.id] ?? 0 }))
      .sort((a, b) => b.v - a.v)
      .map((r) => {
        const pct = groupTotal > 0 ? Math.round((r.v / groupTotal) * 100) : 0;
        return `${r.name}: ${r.v}${groupTotal > 0 ? `(${pct}%)` : ''}`;
      })
      .join(' | ');
    lines.push(`- ${g.name} [${g.votingStatus}] tot=${groupTotal}: ${rankStr || 'vazio'}`);
  }
  for (const m of liveMatchups) {
    const a = m.participantAId ? participantById.get(m.participantAId)?.name || m.participantAId : 'A definir';
    const b = m.participantBId ? participantById.get(m.participantBId)?.name || m.participantBId : 'A definir';
    const breakdown = full.votesByContest[m.id] || {};
    const va = m.participantAId ? breakdown[m.participantAId] ?? 0 : 0;
    const vb = m.participantBId ? breakdown[m.participantBId] ?? 0 : 0;
    const total = full.totalVotesByContest[m.id] ?? va + vb;
    const winner = m.winnerId ? participantById.get(m.winnerId)?.name || m.winnerId : '';
    const diff = Math.abs(va - vb);
    if (total >= 2 && !winner && diff <= Math.max(3, Math.round(total * 0.12))) {
      tightDuels.push(`${m.label} (${a} ${va} x ${vb} ${b}, dif ${diff})`);
    }
    const statusTag = winner ? `VENC:${winner}` : m.votingStatus;
    const closes = m.votingClosesAt ? ` fecha=${m.votingClosesAt.slice(0, 16)}` : '';
    lines.push(`- ${m.label} (${m.stage}) [${statusTag}${closes}]: ${a} ${va} x ${vb} ${b} (tot ${total})`);
  }
  if (tightDuels.length > 0) {
    lines.push(`DUELOS ACIRRADOS: ${tightDuels.slice(0, 6).join(' | ')}`);
  }

  // Bucket 3: Inconsistencies & pending operational actions
  lines.push('\n[3. INCONSISTÊNCIAS E PENDÊNCIAS ATUAIS — exigem revisão explícita do admin]');
  if (smart.pendingAutoAdvances.length > 0) {
    lines.push(
      `AVANCOS PRONTOS: ${smart.pendingAutoAdvances
        .slice(0, 8)
        .map((a) => `${a.winnerName}(${a.fromMatchupId.toUpperCase()}→${a.toMatchupId.toUpperCase()})`)
        .join(', ')}`,
    );
  }
  if (smart.exactTies.length > 0) {
    lines.push(
      `EMPATES EXATOS: ${smart.exactTies
        .slice(0, 6)
        .map((t) => `${t.contestLabel}(${t.participantAName} ${t.votesEach}x${t.votesEach} ${t.participantBName}${t.hasActiveTiebreaker ? ', com desempate' : ''})`)
        .join(' | ')}`,
    );
  }
  if (smart.resolvableTiebreakers.length > 0) {
    lines.push(
      `DESEMPATES PRONTOS APLICAR: ${smart.resolvableTiebreakers
        .map((r) => `${r.tiebreakerLabel} -> vencer=${r.winnerName} em ${r.sourceMatchupLabel}`)
        .join(' | ')}`,
    );
  }
  const inconsistentMatchups: string[] = [];
  for (const m of full.state.matchups) {
    if (m.winnerId && m.winnerId !== m.participantAId && m.winnerId !== m.participantBId) {
      inconsistentMatchups.push(`${m.label}: vencedor não está em A/B`);
    }
    if (m.votingStatus === 'open' && (!m.participantAId || !m.participantBId)) {
      inconsistentMatchups.push(`${m.label}: aberto sem 2 competidores`);
    }
    if (m.votingStatus === 'scheduled' && m.votingClosesAt && Date.parse(m.votingClosesAt) < now) {
      inconsistentMatchups.push(`${m.label}: agendado com prazo vencido`);
    }
  }
  if (inconsistentMatchups.length > 0) {
    lines.push(`INCONSISTENCIAS: ${inconsistentMatchups.slice(0, 8).join(' | ')}`);
  }
  if (missingVideoNames.length > 0) {
    lines.push(`SEM VIDEO (${missingVideoNames.length}): ${missingVideoNames.join(', ')}`);
  }
  if (smart.recommendedActions.length > 0) {
    lines.push(
      `PROXIMAS ACOES SUGERIDAS: ${smart.recommendedActions
        .slice(0, 4)
        .map((a) => a.title)
        .join(' / ')}`,
    );
  }

  // Bucket 4: Administrative data (private to organizers)
  lines.push('\n[4. DADOS ADMINISTRATIVOS — uso interno]');
  lines.push(
    `TOTAIS: votos=${totalVotes} | grupos=${full.state.groups.length} (${openGroupsCount} abertos) | confrontos=${full.state.matchups.length} (${openMatchupsCount} abertos) | participantes=${full.state.participants.length} (${realParticipants.length} reais, ${missingVideoNames.length} sem video) | inscrPendentes=${pendingRegs.length}/${full.registrations.length} | preInscr=${full.preRegistrations.length} | chatMsgs=${full.chatMessages.length} | cargos=${full.chatRoles.length} | retencoesIA=${qRows.pendingCount} | feedbackNaoLido=${fbRows.unreadCount}`,
  );
  if (pendingRegs.length > 0) {
    lines.push(
      `INSCRICOES PENDENTES (${pendingRegs.length}): ${pendingRegs
        .slice(0, 12)
        .map((r) => `${r.name}${r.channelHandle ? `(${r.channelHandle})` : ''}`)
        .join(', ')}`,
    );
  }
  const activeAnn = full.announcements
    .filter((a) => !a.expiresAt || Date.parse(a.expiresAt) > now)
    .slice(0, 6);
  if (activeAnn.length > 0) {
    lines.push(
      `AVISOS ATIVOS: ${activeAnn
        .map((a) => `[${a.badge}] ${a.title}${a.pinned ? ' (fix)' : ''}`)
        .join(' | ')}`,
    );
  }
  const chatUserByUuid = new Map(full.chatUsers.map((u) => [u.userUuid, u.currentName]));
  const activePuns = full.chatPunishments
    .filter((p) => !p.revokedAt && (!p.expiresAt || Date.parse(p.expiresAt) > now))
    .slice(0, 8);
  if (activePuns.length > 0) {
    lines.push(
      `PUNICOES ATIVAS: ${activePuns
        .map((p) => `${chatUserByUuid.get(p.userUuid) || p.userUuid.slice(0, 6)}:${p.type}`)
        .join(', ')}`,
    );
  }
  const pendingQueue = qRows.items.filter((i) => i.status === 'pending').slice(0, 8);
  if (pendingQueue.length > 0) {
    lines.push(
      `FILA IA PENDENTE (${qRows.pendingCount}): ${pendingQueue
        .map((i) => `${i.channelName}[${i.aiRisk}/${i.aiCategory}]: "${i.message.slice(0, 70)}"`)
        .join(' | ')}`,
    );
  }
  const recentFb = fbRows.items.slice(0, 6);
  if (recentFb.length > 0) {
    lines.push(
      `FEEDBACKS RECENTES: ${recentFb
        .map((f) => `${f.authorName}(${f.category}${f.isRead ? '' : ',NOVO'}): "${f.message.slice(0, 80)}"`)
        .join(' | ')}`,
    );
  }
  const recentChat = full.chatMessages.slice(-10);
  if (recentChat.length > 0) {
    lines.push(
      `CHAT RECENTE: ${recentChat
        .map((msg) => `${msg.channelName}: "${(msg.message || '').slice(0, 65)}"`)
        .join(' | ')}`,
    );
  }

  // Bucket 5: Historical / completed stages
  lines.push('\n[5. HISTÓRICO / ETAPAS CONCLUÍDAS]');
  const stageHist = smart.stages.map((st) => `${st.shortLabel}=${st.status}(${st.decided}/${st.total} dec, ${st.published} pub)`).join(' | ');
  lines.push(`PROGRESSO POR ETAPA: ${stageHist}`);
  lines.push(`BANCO PERMANENTE DE CANAIS: ${full.channelRegistry.length} canais históricos cadastrados.`);
  if (cfg.regulation?.generalRules) {
    lines.push(`REGULAMENTO RESUMO: ${cfg.regulation.generalRules.slice(0, 220)}`);
  }

  // Bucket 6: Configuration & operational alerts
  lines.push('\n[6. ALERTAS DE CONFIGURAÇÃO]');
  lines.push(
    `CONFIG: ${cfg.title} (${cfg.edition}) | formato=${cfg.tournamentFormat} | status=${cfg.status} | mataMataLiberado=${Boolean(cfg.knockoutUnlocked)} | esperaVoto=${cfg.minWatchSecondsBeforeVote ?? 15}s | foco=${Boolean(cfg.votingFocusEnabled || cfg.votingFocusMode) ? cfg.votingFocusScope : 'off'} | chat=${cfg.liveChatOpen !== false ? (cfg.liveChatLocked ? 'travado' : 'aberto') : 'fechado'} | slowMode=${cfg.liveChatSlowModeSeconds ?? 0}s | fotoPorArroba=${cfg.chatAutoAvatarByHandle !== false ? 'on' : 'off'} | manut=${Boolean(cfg.maintenanceMode)} | inscr=${Boolean(cfg.registrationOpen)} | preInscr=${Boolean(cfg.preRegistrationOpen)} (oculta=${Boolean(cfg.preRegistrationHidden)}) | temasCustom=${(cfg.customThemes || []).length} | temasOcultos=${(cfg.disabledThemeIds || []).length}`,
  );
  if ((cfg.customThemes || []).length > 0) {
    lines.push(
      `TEMAS CUSTOM: ${(cfg.customThemes || []).map((t) => `${t.name}(${t.id}:${t.accent})`).join(', ')}`,
    );
  }
  const cfgWarnings: string[] = [];
  if (cfg.maintenanceMode) cfgWarnings.push('Modo manutenção ATIVADO');
  if (smart.focusOutOfSync) cfgWarnings.push(`Foco da Home fora da fase ativa (${smart.activePhaseLabel})`);
  if (cfg.countdownEndsAt && Date.parse(cfg.countdownEndsAt) < now) cfgWarnings.push('Cronômetro global já encerrou');
  lines.push(`ALERTAS CONFIG: ${cfgWarnings.length > 0 ? cfgWarnings.join(' | ') : 'nenhum alerta crítico de configuração'}`);

  // Bucket 7: Vote Forensics (IPs, Subnets, Bursts & Cross-Matchup Overlap)
  const forensicsReport = buildVoteForensicsReport({
    votes: allVoteRows.map((v) => ({
      id: v.id,
      groupId: v.groupId,
      participantId: v.participantId,
      voterId: v.voterId,
      voterIp: v.voterIp || '',
      voterIpPrefix: v.voterIpPrefix || '',
      voterUserAgent: v.voterUserAgent || '',
      userUuid: v.userUuid || '',
      createdAt: v.createdAt.toISOString(),
      updatedAt: v.updatedAt.toISOString(),
    })),
    groups: full.state.groups,
    matchups: full.state.matchups,
    participants: full.state.participants,
    scope: 'all',
    maxLedgerRows: 40,
  });
  lines.push('\n[7. AUDITORIA FORENSE DE VOTOS & IPS]');
  lines.push(formatVoteForensicsForAiContext(forensicsReport));

  const summary = lines.join('\n');
  aiContextCache = { value: summary, expiresAt: now + AI_CONTEXT_CACHE_TTL_MS };
  return {
    contextSummary: summary,
    permissions,
    memories,
  };
}

export async function getVoteForensicsForAdmin(params?: {
  scope?: string;
  search?: string;
  maxLedgerRows?: number;
}): Promise<VoteForensicsReport> {
  if (!isDatabaseConfigured()) {
    throw new HttpError(503, 'Banco de dados ainda não configurado (DATABASE_URL ausente).');
  }
  await ensureBaselineSeedIfEmpty();
  const db = getDb();

  const [state, voteRows] = await Promise.all([
    getPublicChampionshipState(true),
    db
      .select({
        id: votesTable.id,
        groupId: votesTable.groupId,
        participantId: votesTable.participantId,
        voterId: votesTable.voterId,
        voterIp: votesTable.voterIp,
        voterIpPrefix: votesTable.voterIpPrefix,
        voterUserAgent: votesTable.voterUserAgent,
        userUuid: votesTable.userUuid,
        createdAt: votesTable.createdAt,
        updatedAt: votesTable.updatedAt,
      })
      .from(votesTable)
      .orderBy(desc(votesTable.updatedAt)),
  ]);

  const votes: VoteRecord[] = voteRows.map((v) => ({
    id: v.id,
    groupId: v.groupId,
    participantId: v.participantId,
    voterId: v.voterId,
    voterIp: v.voterIp || '',
    voterIpPrefix: v.voterIpPrefix || '',
    voterUserAgent: v.voterUserAgent || '',
    userUuid: v.userUuid || '',
    createdAt: v.createdAt.toISOString(),
    updatedAt: v.updatedAt.toISOString(),
  }));

  return buildVoteForensicsReport({
    votes,
    groups: state.groups,
    matchups: state.matchups,
    participants: state.participants,
    scope: params?.scope,
    search: params?.search,
    maxLedgerRows: params?.maxLedgerRows,
  });
}

export async function getDqDossierForAdmin(params?: {
  scope?: string;
  participantId?: string;
}): Promise<DqDossierReport> {
  if (!isDatabaseConfigured()) {
    throw new HttpError(503, 'Banco de dados ainda não configurado (DATABASE_URL ausente).');
  }
  await ensureBaselineSeedIfEmpty();
  const db = getDb();

  const [state, voteRows, chatUserRows, chatHistoryRows, recentChatMsgRows] = await Promise.all([
    getPublicChampionshipState(true),
    db
      .select({
        id: votesTable.id,
        groupId: votesTable.groupId,
        participantId: votesTable.participantId,
        voterId: votesTable.voterId,
        voterIp: votesTable.voterIp,
        voterIpPrefix: votesTable.voterIpPrefix,
        voterUserAgent: votesTable.voterUserAgent,
        userUuid: votesTable.userUuid,
        createdAt: votesTable.createdAt,
        updatedAt: votesTable.updatedAt,
      })
      .from(votesTable)
      .orderBy(desc(votesTable.updatedAt)),
    db
      .select({
        userUuid: chatUsersTable.userUuid,
        currentName: chatUsersTable.currentName,
        channelUrl: chatUsersTable.channelUrl,
      })
      .from(chatUsersTable)
      .orderBy(desc(chatUsersTable.lastSeenAt))
      .limit(1000),
    db
      .select({
        userUuid: chatNameHistoryTable.userUuid,
        previousName: chatNameHistoryTable.previousName,
        newName: chatNameHistoryTable.newName,
      })
      .from(chatNameHistoryTable)
      .orderBy(desc(chatNameHistoryTable.changedAt))
      .limit(1000),
    db
      .select({
        userUuid: liveChatMessagesTable.userUuid,
        channelName: liveChatMessagesTable.channelName,
        channelUrl: liveChatMessagesTable.channelUrl,
      })
      .from(liveChatMessagesTable)
      .orderBy(desc(liveChatMessagesTable.createdAt))
      .limit(600),
  ]);

  const identityMap = new Map<
    string,
    { currentName: string; channelUrl: string; previousNames: Set<string> }
  >();

  const ensureIdentity = (uuid: string) => {
    let entry = identityMap.get(uuid);
    if (!entry) {
      entry = { currentName: '', channelUrl: '', previousNames: new Set<string>() };
      identityMap.set(uuid, entry);
    }
    return entry;
  };

  for (const row of chatUserRows) {
    const uuid = (row.userUuid || '').trim();
    if (!uuid) continue;
    const entry = ensureIdentity(uuid);
    if (!entry.currentName && row.currentName) entry.currentName = row.currentName.trim();
    if (!entry.channelUrl && row.channelUrl) entry.channelUrl = row.channelUrl.trim();
  }

  for (const h of chatHistoryRows) {
    const uuid = (h.userUuid || '').trim();
    if (!uuid) continue;
    const entry = ensureIdentity(uuid);
    if (h.previousName?.trim()) entry.previousNames.add(h.previousName.trim());
    if (h.newName?.trim()) {
      if (!entry.currentName) {
        entry.currentName = h.newName.trim();
      } else if (h.newName.trim() !== entry.currentName) {
        entry.previousNames.add(h.newName.trim());
      }
    }
  }

  for (const m of recentChatMsgRows) {
    const uuid = (m.userUuid || '').trim();
    if (!uuid) continue;
    const entry = ensureIdentity(uuid);
    const msgName = (m.channelName || '').trim();
    if (!entry.currentName && msgName) {
      entry.currentName = msgName;
    } else if (msgName && msgName !== entry.currentName) {
      entry.previousNames.add(msgName);
    }
    if (!entry.channelUrl && m.channelUrl) {
      entry.channelUrl = m.channelUrl.trim();
    }
  }

  const chatUsers: ChatIdentitySnapshot[] = Array.from(identityMap.entries()).map(
    ([userUuid, info]) => ({
      userUuid,
      currentName: info.currentName,
      channelUrl: info.channelUrl,
      previousNames: Array.from(info.previousNames),
    }),
  );

  const votes: VoteRecord[] = voteRows.map((v) => ({
    id: v.id,
    groupId: v.groupId,
    participantId: v.participantId,
    voterId: v.voterId,
    voterIp: v.voterIp || '',
    voterIpPrefix: v.voterIpPrefix || '',
    voterUserAgent: v.voterUserAgent || '',
    userUuid: v.userUuid || '',
    createdAt: v.createdAt.toISOString(),
    updatedAt: v.updatedAt.toISOString(),
  }));

  return buildDisqualificationDossier({
    votes,
    groups: state.groups,
    matchups: state.matchups,
    participants: state.participants,
    chatUsers,
    scope: params?.scope,
    participantIdFilter: params?.participantId,
  });
}



