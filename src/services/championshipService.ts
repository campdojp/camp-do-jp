import {
  DEFAULT_CHAMPIONSHIP_CONFIG,
  buildDemoParticipants,
  buildInitialGroups,
  buildInitialMatchups,
} from '../config/constants';
import { parseApiJson } from '../lib/apiResponse';
import { mergeSeasonalGreetingsConfig } from '../utils/seasonalGreetings';
import { adminAction, fetchAdminDashboard } from './adminApiClient';
import type {
  AdminUser,
  ChampionshipConfig,
  Group,
  KnockoutStage,
  LiveStageCue,
  Matchup,
  Participant,
  PublishedResult,
  StandingEntry,
  VoteRecord,
  VotingStatus,
} from '../types/championship';

export interface LoadedChampionshipBundle {
  isPreviewDemo: boolean;
  matchupsPersisted: boolean;
  dbConfigured: boolean;
  serverTimeMs: number;
  config: ChampionshipConfig;
  groups: Group[];
  matchups: Matchup[];
  participants: Participant[];
  publishedResults: PublishedResult[];
}

const PUBLIC_BOOT_CACHE_KEY = 'campjp_public_boot_cache_v1';
const PUBLIC_BOOT_CACHE_VERSION = 2;

function isValidRecordWithId(item: unknown): item is { id: string } {
  return Boolean(
    item &&
      typeof item === 'object' &&
      typeof (item as { id?: unknown }).id === 'string' &&
      (item as { id: string }).id.trim().length > 0,
  );
}

function mergeChampionshipConfig(raw: unknown): ChampionshipConfig {
  const obj = raw && typeof raw === 'object' ? (raw as Partial<ChampionshipConfig>) : {};
  return {
    ...DEFAULT_CHAMPIONSHIP_CONFIG,
    ...obj,
    regulation: {
      ...DEFAULT_CHAMPIONSHIP_CONFIG.regulation,
      ...(obj.regulation && typeof obj.regulation === 'object' ? obj.regulation : {}),
    },
    customThemes: Array.isArray(obj.customThemes)
      ? obj.customThemes.filter(
          (t) =>
            Boolean(t) &&
            typeof t === 'object' &&
            typeof (t as { id?: unknown }).id === 'string' &&
            typeof (t as { name?: unknown }).name === 'string',
        )
      : [],
    disabledThemeIds: Array.isArray(obj.disabledThemeIds)
      ? obj.disabledThemeIds.filter((id): id is string => typeof id === 'string')
      : [],
    partnerYoutubers: Array.isArray(obj.partnerYoutubers)
      ? obj.partnerYoutubers.filter(isValidRecordWithId)
      : [],
    scheduledStageCues: Array.isArray(obj.scheduledStageCues)
      ? obj.scheduledStageCues.filter((c) => Boolean(c && typeof c === 'object'))
      : [],
    prep64Staged: Boolean(obj.prep64Staged),
    seasonalGreetings: mergeSeasonalGreetingsConfig(obj.seasonalGreetings),
  };
}

export function readCachedChampionshipBundle(): LoadedChampionshipBundle | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(PUBLIC_BOOT_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LoadedChampionshipBundle> & { v?: number };
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      parsed.v !== PUBLIC_BOOT_CACHE_VERSION ||
      !parsed.config ||
      typeof parsed.config !== 'object' ||
      !Array.isArray(parsed.groups) ||
      !Array.isArray(parsed.matchups) ||
      !Array.isArray(parsed.participants)
    ) {
      window.localStorage.removeItem(PUBLIC_BOOT_CACHE_KEY);
      return null;
    }
    return {
      isPreviewDemo: Boolean(parsed.isPreviewDemo),
      matchupsPersisted: Boolean(parsed.matchupsPersisted),
      dbConfigured: parsed.dbConfigured !== false,
      serverTimeMs:
        typeof parsed.serverTimeMs === 'number' && Number.isFinite(parsed.serverTimeMs)
          ? parsed.serverTimeMs
          : Date.now(),
      config: mergeChampionshipConfig(parsed.config),
      groups: parsed.groups.filter(isValidRecordWithId) as Group[],
      matchups: parsed.matchups.filter(isValidRecordWithId) as Matchup[],
      participants: parsed.participants.filter(isValidRecordWithId) as Participant[],
      publishedResults: Array.isArray(parsed.publishedResults)
        ? (parsed.publishedResults.filter(
            (r) => Boolean(r && typeof r === 'object'),
          ) as PublishedResult[])
        : [],
    };
  } catch {
    try {
      window.localStorage.removeItem(PUBLIC_BOOT_CACHE_KEY);
    } catch {
      // ignore storage errors
    }
    return null;
  }
}

export function writeCachedChampionshipBundle(bundle: LoadedChampionshipBundle): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      PUBLIC_BOOT_CACHE_KEY,
      JSON.stringify({
        v: PUBLIC_BOOT_CACHE_VERSION,
        isPreviewDemo: bundle.isPreviewDemo,
        matchupsPersisted: bundle.matchupsPersisted,
        dbConfigured: bundle.dbConfigured,
        serverTimeMs: bundle.serverTimeMs,
        config: bundle.config,
        groups: bundle.groups,
        matchups: bundle.matchups,
        participants: bundle.participants,
        publishedResults: bundle.publishedResults,
      }),
    );
  } catch {
    // Ignore storage quota errors
  }
}

const STATE_FETCH_TIMEOUT_MS = 12_000;

async function fetchStateOnce(isAdmin: boolean): Promise<Partial<LoadedChampionshipBundle>> {
  const controller = new AbortController();
  const timeoutId =
    typeof window !== 'undefined'
      ? window.setTimeout(() => controller.abort(), STATE_FETCH_TIMEOUT_MS)
      : null;

  try {
    const res = await fetch(`/api/state${isAdmin ? '?admin=1' : ''}`, {
      method: 'GET',
      credentials: 'include',
      cache: isAdmin ? 'no-store' : 'default',
      signal: controller.signal,
    });

    return await parseApiJson<Partial<LoadedChampionshipBundle>>(
      res,
      'Falha ao carregar o estado atual do campeonato.',
    );
  } catch (err) {
    if (controller.signal.aborted) {
      throw new Error('O servidor demorou para responder ao carregar o campeonato.');
    }
    throw err;
  } finally {
    if (timeoutId !== null && typeof window !== 'undefined') {
      window.clearTimeout(timeoutId);
    }
  }
}

export async function fetchChampionshipBundle(isAdmin: boolean): Promise<LoadedChampionshipBundle> {
  let data: Partial<LoadedChampionshipBundle> | null = null;
  let lastError: unknown = null;

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      data = await fetchStateOnce(isAdmin);
      break;
    } catch (err) {
      lastError = err;
      if (attempt === 0) {
        await new Promise((resolve) => setTimeout(resolve, 420));
      }
    }
  }

  if (!data) {
    throw lastError instanceof Error
      ? lastError
      : new Error('Falha ao carregar o estado atual do campeonato.');
  }

  const bundle: LoadedChampionshipBundle = {
    isPreviewDemo: Boolean(data.isPreviewDemo),
    matchupsPersisted: Boolean(data.matchupsPersisted),
    dbConfigured: data.dbConfigured !== false,
    serverTimeMs: typeof data.serverTimeMs === 'number' ? data.serverTimeMs : Date.now(),
    config: mergeChampionshipConfig(data.config),
    groups:
      Array.isArray(data.groups) && data.groups.length > 0
        ? (data.groups.filter(isValidRecordWithId) as Group[])
        : buildInitialGroups(),
    matchups:
      Array.isArray(data.matchups) && data.matchups.length > 0
        ? (data.matchups.filter(isValidRecordWithId) as Matchup[])
        : buildInitialMatchups(),
    participants: Array.isArray(data.participants)
      ? (data.participants.filter(isValidRecordWithId) as Participant[])
      : buildDemoParticipants(),
    publishedResults: Array.isArray(data.publishedResults)
      ? (data.publishedResults.filter((r) => Boolean(r && typeof r === 'object')) as PublishedResult[])
      : [],
  };
  if (!isAdmin) {
    writeCachedChampionshipBundle(bundle);
  }
  return bundle;
}

export function buildChampionshipConfigPayload(config: ChampionshipConfig): ChampionshipConfig {
  return {
    ...DEFAULT_CHAMPIONSHIP_CONFIG,
    ...config,
    votingFocusEnabled: Boolean(config.votingFocusEnabled),
    votingFocusMode: Boolean(config.votingFocusEnabled ?? config.votingFocusMode),
    votingFocusScope: config.votingFocusScope || 'groups',
    votingFocusGroupId: (config.votingFocusGroupId || 'a').toLowerCase(),
    votingFocusAutoRotate: Boolean(config.votingFocusAutoRotate),
    votingFocusAutoPaused: Boolean(config.votingFocusAutoPaused),
    votingFocusIntervalMinutes:
      typeof config.votingFocusIntervalMinutes === 'number' &&
      Number.isFinite(config.votingFocusIntervalMinutes)
        ? Math.max(1, Math.min(1440, Math.round(config.votingFocusIntervalMinutes)))
        : 10,
    votingFocusNextSwitchAt: config.votingFocusNextSwitchAt || '',
    votingFocusNextSwitchAtMs: Number(config.votingFocusNextSwitchAtMs || 0),
    votingFocusRemainingMs: Number(config.votingFocusRemainingMs || 0),
    votingFocusLastSwitchedAtMs: Number(config.votingFocusLastSwitchedAtMs || 0),
    tournamentFormat: config.tournamentFormat === '64_8x8' ? '64_8x8' : '32_8x4',
    slotsPerGroup: Number(config.slotsPerGroup || (config.tournamentFormat === '64_8x8' ? 8 : 4)),
    qualifiedPerGroup: Number(
      config.qualifiedPerGroup || (config.tournamentFormat === '64_8x8' ? 4 : 2),
    ),
    prep64Staged: Boolean(config.prep64Staged),
    seasonalGreetings: mergeSeasonalGreetingsConfig(config.seasonalGreetings),
    secretNewYearRegEnabled: Boolean(config.secretNewYearRegEnabled),
    secretNewYearRegToken: (config.secretNewYearRegToken || '').trim(),
    secretNewYearRegLimit: Math.max(1, Number(config.secretNewYearRegLimit) || 64),
    secretNewYearRegTitle:
      config.secretNewYearRegTitle || DEFAULT_CHAMPIONSHIP_CONFIG.secretNewYearRegTitle,
    secretNewYearRegDescription:
      config.secretNewYearRegDescription || DEFAULT_CHAMPIONSHIP_CONFIG.secretNewYearRegDescription,
    liveChatOpen: config.liveChatOpen !== false && config.liveChatEnabled !== false,
    liveChatEnabled: config.liveChatEnabled !== false,
    liveChatLocked: Boolean(config.liveChatLocked),
  };
}

export async function saveChampionshipConfig(
  config: ChampionshipConfig,
  options?: { expectedVersion?: number; forceOverwrite?: boolean },
): Promise<ChampionshipConfig> {
  const res = await adminAction<{ ok: boolean; config: ChampionshipConfig }>('save-config', {
    config: buildChampionshipConfigPayload(config),
    expectedVersion: options?.expectedVersion,
    forceOverwrite: options?.forceOverwrite ?? true,
  });
  return res.config;
}

export async function updateVotingFocusConfig(
  patch: Partial<ChampionshipConfig>,
): Promise<ChampionshipConfig> {
  const res = await adminAction<{ ok: boolean; config: ChampionshipConfig }>('update-voting-focus', {
    patch,
  });
  return res.config;
}

export async function upsertGroup(group: Group): Promise<void> {
  await adminAction('save-group', { group });
}

export async function deleteGroup(groupId: string): Promise<void> {
  await adminAction('delete-group', { groupId });
}

export async function ensureGroupExistsInFirestore(_groupId: string): Promise<void> {
  // No-op: PostgreSQL garante grupos padrão via ensureBaselineSeedIfEmpty()
}

export async function upsertParticipant(participant: Participant): Promise<void> {
  await adminAction('save-participant', { participant });
}

export async function deleteParticipant(participantId: string): Promise<void> {
  await adminAction('delete-participant', { participantId });
}

export async function resetParticipantsToExamples(_groups: Group[]): Promise<void> {
  await adminAction('reset-demo-participants', {});
}

export async function removeExampleParticipants(participants: Participant[]): Promise<number> {
  const count = participants.filter((p) => p.isDemo).length;
  await adminAction('clear-demo-participants', {});
  return count;
}

export async function applyGroupDrawAssignments(
  assignments: Array<{ participantId: string; groupId: string; slotOrder: number }>,
  _existingParticipants: Participant[] = [],
  removeIds: string[] = [],
): Promise<void> {
  if (assignments.length === 0 && removeIds.length === 0) return;
  await adminAction('apply-group-draw', { assignments, removeIds });
}

export async function batchUpdateParticipantAvatars(
  updates: Array<{
    id: string;
    avatarUrl: string;
    channelName?: string;
    channelUrl?: string;
  }>,
  _existingParticipants: Participant[] = [],
): Promise<number> {
  if (updates.length === 0) return 0;
  await adminAction('update-avatars-batch', { participantUpdates: updates });
  return updates.length;
}

export async function batchUpdateParticipantVideos(
  updates: Array<{
    id: string;
    youtubeUrl: string;
    editTitle: string;
    thumbnailUrl?: string;
    avatarUrl?: string;
    description?: string;
  }>,
  _existingParticipants: Participant[] = [],
): Promise<number> {
  if (updates.length === 0) return 0;
  await adminAction('update-videos-batch', { updates });
  return updates.length;
}

export async function fetchAllVotesForAdmin(): Promise<VoteRecord[]> {
  const dash = await fetchAdminDashboard();
  return dash.recentVotes || [];
}

export type ContestVotesSource =
  | VoteRecord[]
  | Record<string, Record<string, number>>
  | Record<string, number>;

function extractContestVoteMap(
  contestId: string,
  votesOrMap: ContestVotesSource,
): Map<string, number> {
  const counts = new Map<string, number>();
  if (Array.isArray(votesOrMap)) {
    for (const v of votesOrMap) {
      if (v.groupId === contestId) {
        counts.set(v.participantId, (counts.get(v.participantId) || 0) + 1);
      }
    }
    return counts;
  }

  const nested = votesOrMap[contestId];
  if (nested && typeof nested === 'object') {
    for (const [pid, count] of Object.entries(nested as Record<string, unknown>)) {
      const n = Number(count);
      if (Number.isFinite(n) && n > 0) counts.set(pid, n);
    }
    return counts;
  }

  for (const [key, val] of Object.entries(votesOrMap)) {
    if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
      counts.set(key, val);
    }
  }
  return counts;
}

export function computeGroupStandings(
  group: Group,
  participants: Participant[],
  votesOrMap: ContestVotesSource,
): { totalVotes: number; standings: StandingEntry[] } {
  const rawGroupParticipants = participants
    .filter((p) => p.groupId === group.id)
    .sort((a, b) => a.slotOrder - b.slotOrder);
  const realOnly = rawGroupParticipants.filter((p) => !p.isDemo);
  const groupParticipants = realOnly.length > 0 ? realOnly : rawGroupParticipants;

  const counts = extractContestVoteMap(group.id, votesOrMap);
  const totalVotes = groupParticipants.reduce((acc, p) => acc + (counts.get(p.id) || 0), 0);

  const unsorted = groupParticipants.map((p) => {
    const vCount = counts.get(p.id) || 0;
    const pct = totalVotes > 0 ? Math.round((vCount / totalVotes) * 1000) / 10 : 0;
    return {
      participantId: p.id,
      participantName: p.name,
      editTitle: p.editTitle,
      votes: vCount,
      percentage: pct,
      slotOrder: p.slotOrder,
    };
  });

  unsorted.sort((a, b) => b.votes - a.votes || a.slotOrder - b.slotOrder);

  const standings: StandingEntry[] = unsorted.slice(0, 16).map((entry, idx) => ({
    participantId: entry.participantId,
    participantName: entry.participantName,
    editTitle: entry.editTitle,
    votes: entry.votes,
    percentage: entry.percentage,
    rank: idx + 1,
    qualified: totalVotes > 0 && idx < group.qualifiedCount,
  }));

  return { totalVotes, standings };
}

export function computeMatchupStandings(
  matchup: Matchup,
  participants: Participant[],
  votesOrMap: ContestVotesSource,
): { totalVotes: number; standings: StandingEntry[] } {
  const contenders = [matchup.participantAId, matchup.participantBId]
    .filter(Boolean)
    .map((pid) => participants.find((p) => p.id === pid))
    .filter((p): p is Participant => Boolean(p));

  const counts = extractContestVoteMap(matchup.id, votesOrMap);
  const totalVotes = contenders.reduce((acc, p) => acc + (counts.get(p.id) || 0), 0);

  const unsorted = contenders.map((p, idx) => {
    const vCount = counts.get(p.id) || 0;
    const pct = totalVotes > 0 ? Math.round((vCount / totalVotes) * 1000) / 10 : 0;
    return {
      participantId: p.id,
      participantName: p.name,
      editTitle: p.editTitle,
      votes: vCount,
      percentage: pct,
      idx,
    };
  });

  unsorted.sort((a, b) => b.votes - a.votes || a.idx - b.idx);

  const standings: StandingEntry[] = unsorted.map((entry, idx) => ({
    participantId: entry.participantId,
    participantName: entry.participantName,
    editTitle: entry.editTitle,
    votes: entry.votes,
    percentage: entry.percentage,
    rank: idx + 1,
    qualified: matchup.winnerId
      ? entry.participantId === matchup.winnerId
      : totalVotes > 0 && idx === 0,
  }));

  return { totalVotes, standings };
}

export async function publishGroupResults(
  group: Group,
  participants: Participant[],
  votesOrMap: ContestVotesSource,
  publish: boolean,
  _existingMatchups: Matchup[] = [],
): Promise<PublishedResult> {
  if (publish) {
    const res = await adminAction<{ ok: boolean; standings?: StandingEntry[]; totalVotes?: number }>(
      'publish-result',
      { contestId: group.id },
    );
    const fallback = computeGroupStandings(group, participants, votesOrMap);
    return {
      id: group.id,
      groupId: group.id,
      published: true,
      totalVotes: res.totalVotes ?? fallback.totalVotes,
      standings: res.standings ?? fallback.standings,
      publishedAt: new Date().toISOString(),
    };
  }

  await adminAction('unpublish-result', { contestId: group.id });
  const fallback = computeGroupStandings(group, participants, votesOrMap);
  return {
    id: group.id,
    groupId: group.id,
    published: false,
    totalVotes: fallback.totalVotes,
    standings: fallback.standings,
    publishedAt: new Date().toISOString(),
  };
}

export async function publishAllGroupsAndSyncBracket(
  _groups: Group[],
  _participants: Participant[],
  _votesOrMap: ContestVotesSource,
  _existingMatchups: Matchup[],
): Promise<void> {
  await adminAction('publish-all-groups-sync-bracket', {});
}

export async function bulkUpdateGroupsVotingStatus(
  _groups: Group[],
  votingStatus: VotingStatus,
): Promise<void> {
  await adminAction('bulk-update-groups-status', { votingStatus });
}

export async function bulkUpdateAllGroupsSchedule(
  _groups: Group[],
  schedule: {
    votingStatus: VotingStatus;
    votingOpensAt: string;
    votingClosesAt: string;
    allowVoteChange: boolean;
  },
): Promise<void> {
  await adminAction('bulk-update-groups-schedule', schedule);
}

export async function unpublishAllGroupResults(
  _groups: Group[],
  _participants: Participant[],
): Promise<void> {
  await adminAction('unpublish-all-results', {});
}

export async function bulkUpdateMatchupsScheduleByStage(
  _existingMatchups: Matchup[],
  stage: KnockoutStage | 'all',
  schedule: {
    votingStatus: VotingStatus;
    votingOpensAt: string;
    votingClosesAt: string;
    allowVoteChange: boolean;
  },
): Promise<void> {
  await adminAction('bulk-update-matchups-schedule', { stage, ...schedule });
}

export async function clearVotesForContests(params: {
  contestIds: string[] | 'all';
  groups?: Group[];
  matchups?: Matchup[];
  participants?: Participant[];
}): Promise<{ deletedVotes: number }> {
  await adminAction('clear-contest-votes-scope', {
    contestIds: params.contestIds,
    confirmClearToken: 'CONFIRMAR_LIMPEZA',
  });
  return { deletedVotes: 1 };
}

export async function upsertMatchup(matchup: Matchup): Promise<void> {
  await adminAction('save-matchup', { matchup });
}

export async function createTiebreakerMatchup(params: {
  participantAId: string;
  participantBId: string;
  durationMinutes: number;
  label?: string;
  allowVoteChange?: boolean;
}): Promise<{ ok: true; matchup: Matchup }> {
  return adminAction<{ ok: true; matchup: Matchup }>('create-tiebreaker', params);
}

export async function deleteTiebreakerMatchup(matchupId: string): Promise<void> {
  await adminAction('delete-tiebreaker', { matchupId });
}

export async function publishAllMatchupResults(params: {
  stage: KnockoutStage | 'all';
  publish: boolean;
}): Promise<{ ok: true; affected: number }> {
  return adminAction<{ ok: true; affected: number }>('publish-all-matchups', params);
}

export async function autoAdvanceBracket(params?: { syncFocus?: boolean }): Promise<{
  ok: true;
  inferredCount: number;
  advancedCount: number;
  activePhase: string;
  activePhaseLabel: string;
  config: ChampionshipConfig;
}> {
  return adminAction('auto-advance-bracket', { syncFocus: Boolean(params?.syncFocus) });
}

export async function applyTiebreakerWinner(params: {
  tiebreakerId: string;
  sourceMatchupId: string;
  winnerId: string;
}): Promise<{ ok: true; advancedToId: string }> {
  return adminAction('apply-tiebreaker-winner', params);
}

export async function initializeMatchupsInFirestore(): Promise<void> {
  await adminAction('init-matchups', {});
}

export async function publishMatchupResults(
  matchup: Matchup,
  participants: Participant[],
  votesOrMap: ContestVotesSource,
  publish: boolean,
): Promise<PublishedResult> {
  if (publish) {
    const res = await adminAction<{ ok: boolean; standings?: StandingEntry[]; totalVotes?: number }>(
      'publish-result',
      { contestId: matchup.id },
    );
    const fallback = computeMatchupStandings(matchup, participants, votesOrMap);
    return {
      id: matchup.id,
      groupId: matchup.id,
      published: true,
      totalVotes: res.totalVotes ?? fallback.totalVotes,
      standings: res.standings ?? fallback.standings,
      publishedAt: new Date().toISOString(),
    };
  }

  await adminAction('unpublish-result', { contestId: matchup.id });
  const fallback = computeMatchupStandings(matchup, participants, votesOrMap);
  return {
    id: matchup.id,
    groupId: matchup.id,
    published: false,
    totalVotes: fallback.totalVotes,
    standings: fallback.standings,
    publishedAt: new Date().toISOString(),
  };
}

export async function populateRoundOf16FromGroups(
  _groups: Group[],
  _participants: Participant[],
  _votesOrMap: ContestVotesSource,
  _existingMatchups: Matchup[],
): Promise<void> {
  await adminAction('populate-round-of-16', {});
}

export async function populateRoundOf32FromGroups(): Promise<void> {
  await adminAction('populate-round-of-32', {});
}

export async function applyTournamentFormat(
  format: '32_8x4' | '64_8x8',
  options?: { fillEmptyDemoSlots?: boolean },
): Promise<ChampionshipConfig> {
  const res = await adminAction<{ ok: boolean; config: ChampionshipConfig }>(
    'apply-tournament-format',
    {
      format,
      fillEmptyDemoSlots: Boolean(options?.fillEmptyDemoSlots),
    },
  );
  return res.config;
}

export async function generateSecretNewYearToken(
  enabled = true,
  limit = 64,
): Promise<ChampionshipConfig> {
  const res = await adminAction<{ ok: boolean; config: ChampionshipConfig }>(
    'generate-secret-newyear-token',
    { enabled, limit },
  );
  return res.config;
}

export async function advanceWinnerToNextMatchup(
  matchup: Matchup,
  winnerId: string,
  _existingMatchups: Matchup[],
): Promise<void> {
  await adminAction('advance-winner', { matchupId: matchup.id, winnerId });
}

export async function ensureChampionshipInitialized(
  _includeDemoParticipants: boolean,
  _customConfig?: ChampionshipConfig,
): Promise<void> {
  await adminAction('bootstrap-championship', {});
}

export async function initializeChampionshipInFirestore(
  _includeDemoParticipants: boolean,
): Promise<void> {
  await adminAction('bootstrap-championship', {});
}

export async function fetchAdmins(): Promise<AdminUser[]> {
  const dash = await fetchAdminDashboard();
  return dash.admins;
}

export async function addAdminUser(
  uidOrEmail: string,
  email: string,
  role: 'admin' | 'super_admin',
): Promise<void> {
  const normalizedEmail = (email || uidOrEmail).trim().toLowerCase();
  if (!normalizedEmail || !normalizedEmail.includes('@')) {
    throw new Error('Informe um e-mail Google válido para conceder acesso administrativo.');
  }
  await adminAction('add-admin', { email: normalizedEmail, role });
}

export async function removeAdminUser(emailOrUid: string): Promise<void> {
  await adminAction('remove-admin', { email: emailOrUid });
}

export async function revokeAllSecondaryAdmins(): Promise<{ removedCount: number }> {
  const res = await adminAction<{ ok: boolean; removedCount?: number }>(
    'revoke-all-secondary-admins',
    {},
  );
  return { removedCount: Number(res.removedCount || 0) };
}

export async function triggerLiveStageCue(
  cue: Partial<LiveStageCue>,
): Promise<{ config?: ChampionshipConfig; liveStageCue?: LiveStageCue }> {
  return adminAction<{ ok: boolean; config?: ChampionshipConfig; liveStageCue?: LiveStageCue }>(
    'trigger-stage-cue',
    { cue },
  );
}

export async function clearLiveStageCue(): Promise<{ config?: ChampionshipConfig }> {
  return adminAction<{ ok: boolean; config?: ChampionshipConfig }>(
    'clear-stage-cue',
    {},
  );
}

