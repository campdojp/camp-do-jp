import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  where,
} from 'firebase/firestore';
import {
  DEFAULT_CHAMPIONSHIP_CONFIG,
  ROUND_OF_16_SEEDS,
  buildDemoParticipants,
  buildInitialGroups,
  buildInitialMatchups,
} from '../config/constants';
import { OperationType, auth, db, handleFirestoreError } from '../lib/firebase';
import type {
  AdminUser,
  ChampionshipConfig,
  Group,
  KnockoutStage,
  Matchup,
  Participant,
  PublishedResult,
  StandingEntry,
  VoteRecord,
  VotingStatus,
} from '../types/championship';
import { ApiClientError, apiFetchJson } from './apiClient';

function parseIsoMs(iso: string | undefined): number {
  if (!iso) return 0;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) && ms > 0 ? Math.floor(ms) : 0;
}

export interface LoadedChampionshipBundle {
  isPreviewDemo: boolean;
  matchupsPersisted: boolean;
  config: ChampionshipConfig;
  groups: Group[];
  matchups: Matchup[];
  participants: Participant[];
  publishedResults: PublishedResult[];
}

async function fetchChampionshipBundleFromClientFirestore(
  isAdmin: boolean,
): Promise<LoadedChampionshipBundle> {
  let configSnap;
  try {
    configSnap = await getDoc(doc(db, 'championshipConfig', 'main'));
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, 'championshipConfig/main');
  }

  let groupsSnap;
  try {
    groupsSnap = await getDocs(
      query(collection(db, 'groups'), orderBy('order', 'asc'), limit(32)),
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'groups');
  }

  if (!configSnap.exists() && groupsSnap.empty) {
    return {
      isPreviewDemo: true,
      matchupsPersisted: false,
      config: DEFAULT_CHAMPIONSHIP_CONFIG,
      groups: buildInitialGroups(),
      matchups: buildInitialMatchups(),
      participants: buildDemoParticipants(),
      publishedResults: [],
    };
  }

  let participantsSnap;
  try {
    participantsSnap = await getDocs(
      query(collection(db, 'participants'), orderBy('slotOrder', 'asc'), limit(256)),
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'participants');
  }

  let matchupsSnap;
  try {
    matchupsSnap = await getDocs(
      query(collection(db, 'matchups'), orderBy('matchOrder', 'asc'), limit(32)),
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'matchups');
  }

  let resultsSnap;
  try {
    const resultsQuery = isAdmin
      ? query(collection(db, 'publishedResults'), limit(64))
      : query(
          collection(db, 'publishedResults'),
          where('published', '==', true),
          limit(64),
        );
    resultsSnap = await getDocs(resultsQuery);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'publishedResults');
  }

  const config: ChampionshipConfig = configSnap.exists()
    ? ({ id: configSnap.id, ...configSnap.data() } as ChampionshipConfig)
    : DEFAULT_CHAMPIONSHIP_CONFIG;

  const groups: Group[] = groupsSnap.docs
    .map((d) => ({ id: d.id, ...d.data() }) as Group)
    .sort((a, b) => a.order - b.order);

  const matchupsPersisted = !matchupsSnap.empty;
  const matchups: Matchup[] = matchupsPersisted
    ? matchupsSnap.docs
        .map((d) => ({ id: d.id, ...d.data() }) as Matchup)
        .sort((a, b) => a.matchOrder - b.matchOrder)
    : buildInitialMatchups();

  const participants: Participant[] = participantsSnap.docs
    .map((d) => ({ id: d.id, ...d.data() }) as Participant)
    .sort((a, b) => a.slotOrder - b.slotOrder);

  const publishedResults: PublishedResult[] = resultsSnap.docs.map(
    (d) => ({ id: d.id, ...d.data() }) as PublishedResult,
  );

  return {
    isPreviewDemo: false,
    matchupsPersisted,
    config,
    groups,
    matchups,
    participants,
    publishedResults,
  };
}

export async function fetchChampionshipBundle(isAdmin: boolean): Promise<LoadedChampionshipBundle> {
  try {
    return await apiFetchJson<LoadedChampionshipBundle>(
      `/api/championship/state${isAdmin ? '?admin=1' : ''}`,
      { method: 'GET', includeAuthIfSignedIn: false },
    );
  } catch (err) {
    if (err instanceof ApiClientError && err.code === 'ADMIN_CREDENTIALS_MISSING') {
      return await fetchChampionshipBundleFromClientFirestore(isAdmin);
    }
    try {
      return await fetchChampionshipBundleFromClientFirestore(isAdmin);
    } catch {
      throw err;
    }
  }
}

export async function runWithAdminTokenRetry<T>(operation: () => Promise<T>): Promise<T> {
  await auth.authStateReady();
  return await operation();
}

async function postChampionshipAction<T = { ok: boolean }>(
  action: string,
  payload: Record<string, unknown> = {},
): Promise<T> {
  return await apiFetchJson<T>('/api/championship/state', {
    method: 'POST',
    requireAuth: true,
    body: { action, ...payload },
  });
}

export async function saveChampionshipConfig(config: ChampionshipConfig): Promise<void> {
  await postChampionshipAction('saveConfig', { config });
}

export async function upsertGroup(group: Group): Promise<void> {
  await postChampionshipAction('upsertGroup', { group });
}

export async function deleteGroup(groupId: string): Promise<void> {
  await postChampionshipAction('deleteGroup', { groupId });
}

export async function ensureGroupExistsInFirestore(groupId: string): Promise<void> {
  const cleanId = groupId.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 32) || 'a';
  const letter = cleanId.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4) || 'A';
  await upsertGroup({
    id: cleanId,
    letter,
    name: `Grupo ${letter}`,
    order: Math.max(1, letter.charCodeAt(0) - 64),
    votingStatus: 'open',
    votingOpensAt: '',
    votingClosesAt: '',
    allowVoteChange: false,
    resultsPublished: false,
    qualifiedCount: 2,
  });
}

export async function upsertParticipant(participant: Participant): Promise<void> {
  await postChampionshipAction('upsertParticipant', { participant });
}

export async function deleteParticipant(participantId: string): Promise<void> {
  await postChampionshipAction('deleteParticipant', { participantId });
}

export async function resetParticipantsToExamples(groups: Group[]): Promise<void> {
  const activeGroups = groups.length > 0 ? groups : buildInitialGroups();
  const demo = buildDemoParticipants();
  const validGroupIds = new Set(activeGroups.map((g) => g.id));
  const filtered = demo.filter((p) => validGroupIds.has(p.groupId));
  await postChampionshipAction('batchUpdateParticipants', { participants: filtered });
}

export async function removeExampleParticipants(participants: Participant[]): Promise<number> {
  const demoList = participants.filter((p) => p.isDemo);
  if (demoList.length === 0) return 0;
  await postChampionshipAction('batchUpdateParticipants', {
    deleteIds: demoList.map((p) => p.id),
  });
  return demoList.length;
}

export async function applyGroupDrawAssignments(
  assignments: Array<{ participantId: string; groupId: string; slotOrder: number }>,
  existingParticipants: Participant[],
): Promise<void> {
  if (assignments.length === 0) return;
  const byId = new Map(existingParticipants.map((p) => [p.id, p]));
  const participants: Participant[] = [];
  for (const item of assignments) {
    const base = byId.get(item.participantId);
    if (!base) continue;
    participants.push({
      ...base,
      groupId: item.groupId,
      slotOrder: item.slotOrder,
      isDemo: false,
    });
  }
  if (participants.length === 0) return;
  await postChampionshipAction('batchUpdateParticipants', { participants });
}

export async function batchUpdateParticipantAvatars(
  updates: Array<{ id: string; avatarUrl: string; channelName?: string; channelUrl?: string }>,
  existingParticipants: Participant[],
): Promise<number> {
  if (updates.length === 0) return 0;
  const existingById = new Map(existingParticipants.map((p) => [p.id, p]));
  const toSave: Participant[] = [];
  for (const u of updates) {
    const current = existingById.get(u.id);
    if (!current || !u.avatarUrl) continue;
    toSave.push({
      ...current,
      avatarUrl: u.avatarUrl,
      channelName: u.channelName?.trim() || current.channelName || current.name,
      channelUrl: u.channelUrl || current.channelUrl,
    });
  }
  if (toSave.length === 0) return 0;
  await postChampionshipAction('batchUpdateParticipants', { participants: toSave });
  return toSave.length;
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
  _existingParticipants: Participant[],
): Promise<number> {
  if (updates.length === 0) return 0;
  const res = await postChampionshipAction<{ ok: boolean; updatedCount: number }>(
    'batchUpdateVideos',
    { updates },
  );
  return res.updatedCount || 0;
}

export async function fetchAllVotesForAdmin(): Promise<VoteRecord[]> {
  try {
    const res = await postChampionshipAction<{ ok: boolean; votes: VoteRecord[] }>('listVotes');
    return res.votes || [];
  } catch (err) {
    if (err instanceof ApiClientError && err.code === 'ADMIN_CREDENTIALS_MISSING') {
      const snap = await getDocs(query(collection(db, 'votes'), limit(5000)));
      return snap.docs.map((d) => ({ id: d.id, ...d.data() }) as VoteRecord);
    }
    throw err;
  }
}

export function computeGroupStandings(
  group: Group,
  participants: Participant[],
  votes: VoteRecord[],
): { totalVotes: number; standings: StandingEntry[] } {
  const groupParticipants = participants
    .filter((p) => p.groupId === group.id)
    .sort((a, b) => a.slotOrder - b.slotOrder);

  const groupVotes = votes.filter((v) => v.groupId === group.id);
  const counts = new Map<string, number>();
  for (const vote of groupVotes) {
    counts.set(vote.participantId, (counts.get(vote.participantId) || 0) + 1);
  }

  const totalVotes = groupVotes.length;

  const unsorted = groupParticipants.map((p) => {
    const vCount = counts.get(p.id) || 0;
    const pct = totalVotes > 0 ? Math.round((vCount / totalVotes) * 1000) / 10 : 0;
    return {
      participantId: p.id,
      participantName: p.name,
      editTitle: p.editTitle,
      votes: vCount,
      percentage: pct,
      qualified: false,
      rank: 0,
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

export async function publishGroupResults(
  group: Group,
  participants: Participant[],
  votes: VoteRecord[],
  publish: boolean,
  existingMatchups: Matchup[] = [],
): Promise<PublishedResult> {
  const { totalVotes, standings } = computeGroupStandings(group, participants, votes);

  await postChampionshipAction('publishResult', {
    result: {
      groupId: group.id,
      published: publish,
      totalVotes,
      standings,
    },
  });

  const existingById = new Map(participants.map((p) => [p.id, p]));
  const updatedParticipants: Participant[] = [];
  for (const standing of standings) {
    const existingP = existingById.get(standing.participantId);
    if (existingP) {
      updatedParticipants.push({
        ...existingP,
        qualified: publish ? standing.qualified : false,
      });
    }
  }
  if (updatedParticipants.length > 0) {
    await postChampionshipAction('batchUpdateParticipants', { participants: updatedParticipants });
  }

  const letter = group.letter.toUpperCase();
  const firstId = publish ? standings[0]?.participantId || '' : '';
  const secondId = publish ? standings[1]?.participantId || '' : '';
  const matchupPool = existingMatchups.length >= 15 ? existingMatchups : buildInitialMatchups();
  const matchupsToSave: Matchup[] = [];

  for (const m of matchupPool) {
    const seed = ROUND_OF_16_SEEDS[m.id];
    if (!seed) continue;
    const matchesA = seed.groupA === letter;
    const matchesB = seed.groupB === letter;
    if (!matchesA && !matchesB) continue;
    matchupsToSave.push({
      ...m,
      participantAId: matchesA ? firstId : m.participantAId,
      participantBId: matchesB ? secondId : m.participantBId,
    });
  }
  if (matchupsToSave.length > 0) {
    await postChampionshipAction('batchSaveMatchups', { matchups: matchupsToSave });
  }

  return {
    id: group.id,
    groupId: group.id,
    published: publish,
    totalVotes,
    standings,
    publishedAt: new Date().toISOString(),
  };
}

export async function publishAllGroupsAndSyncBracket(
  groups: Group[],
  participants: Participant[],
  votes: VoteRecord[],
  existingMatchups: Matchup[],
): Promise<void> {
  if (groups.length === 0) return;

  const existingById = new Map(participants.map((p) => [p.id, p]));
  const topByLetter = new Map<string, [string, string]>();
  const updatedParticipants: Participant[] = [];

  for (const group of groups) {
    const { totalVotes, standings } = computeGroupStandings(group, participants, votes);
    topByLetter.set(group.letter.toUpperCase(), [
      standings[0]?.participantId || '',
      standings[1]?.participantId || '',
    ]);
    await postChampionshipAction('publishResult', {
      result: { groupId: group.id, published: true, totalVotes, standings },
    });
    for (const standing of standings) {
      const existingP = existingById.get(standing.participantId);
      if (existingP) {
        updatedParticipants.push({ ...existingP, qualified: standing.qualified });
      }
    }
  }

  if (updatedParticipants.length > 0) {
    await postChampionshipAction('batchUpdateParticipants', { participants: updatedParticipants });
  }

  const baseMatchups = existingMatchups.length >= 15 ? existingMatchups : buildInitialMatchups();
  const nextMatchups = baseMatchups.map((m) => {
    const seed = ROUND_OF_16_SEEDS[m.id];
    if (!seed) return m;
    return {
      ...m,
      participantAId: topByLetter.get(seed.groupA)?.[seed.rankA] || '',
      participantBId: topByLetter.get(seed.groupB)?.[seed.rankB] || '',
    };
  });
  await postChampionshipAction('batchSaveMatchups', { matchups: nextMatchups });
}

export async function bulkUpdateGroupsVotingStatus(
  groups: Group[],
  votingStatus: VotingStatus,
): Promise<void> {
  if (groups.length === 0) return;
  const nowMs = Date.now();
  const nextGroups = groups.map((g) => {
    const opensMs = parseIsoMs(g.votingOpensAt);
    const closesMs = parseIsoMs(g.votingClosesAt);
    const clearOpens = votingStatus === 'open' && opensMs > nowMs;
    const clearCloses = votingStatus === 'open' && closesMs > 0 && closesMs <= nowMs;
    return {
      ...g,
      votingStatus,
      votingOpensAt: clearOpens ? '' : g.votingOpensAt,
      votingClosesAt: clearCloses ? '' : g.votingClosesAt,
    };
  });
  await postChampionshipAction('batchUpdateGroups', { groups: nextGroups });
}

export async function bulkUpdateAllGroupsSchedule(
  groups: Group[],
  params: {
    votingStatus: VotingStatus;
    votingOpensAt: string;
    votingClosesAt: string;
    allowVoteChange?: boolean;
  },
): Promise<void> {
  if (groups.length === 0) return;
  const nextGroups = groups.map((g) => ({
    ...g,
    votingStatus: params.votingStatus,
    votingOpensAt: params.votingOpensAt,
    votingClosesAt: params.votingClosesAt,
    allowVoteChange:
      params.allowVoteChange !== undefined ? params.allowVoteChange : g.allowVoteChange,
  }));
  await postChampionshipAction('batchUpdateGroups', { groups: nextGroups });
}

export async function unpublishAllGroupResults(
  groups: Group[],
  participants?: Participant[],
): Promise<void> {
  if (groups.length === 0) return;
  await postChampionshipAction('unpublishAllResults', {
    groupIds: groups.map((g) => g.id),
  });
  if (participants && participants.some((p) => p.qualified)) {
    const resetList = participants
      .filter((p) => p.qualified)
      .map((p) => ({ ...p, qualified: false }));
    await postChampionshipAction('batchUpdateParticipants', { participants: resetList });
  }
}

export async function bulkUpdateMatchupsScheduleByStage(
  matchups: Matchup[],
  stage: KnockoutStage | 'all',
  params: {
    votingStatus: VotingStatus;
    votingOpensAt: string;
    votingClosesAt: string;
    allowVoteChange?: boolean;
  },
): Promise<number> {
  const targets =
    stage === 'all' ? matchups : matchups.filter((m) => m.stage === stage);
  if (targets.length === 0) return 0;

  const nextMatchups = targets.map((m) => ({
    ...m,
    votingStatus: params.votingStatus,
    votingOpensAt: params.votingOpensAt,
    votingClosesAt: params.votingClosesAt,
    allowVoteChange:
      params.allowVoteChange !== undefined ? params.allowVoteChange : m.allowVoteChange,
  }));
  await postChampionshipAction('batchSaveMatchups', { matchups: nextMatchups });
  return targets.length;
}

export async function clearVotesForContests(params: {
  contestIds: 'all' | string[];
  groups?: Group[];
  matchups?: Matchup[];
  participants?: Participant[];
  groupsToUnpublish?: Group[];
  matchupsToReset?: Matchup[];
}): Promise<{ deletedVotes: number; deletedReceipts: number }> {
  const res = await postChampionshipAction<{
    ok: boolean;
    deletedVotes: number;
    deletedReceipts: number;
  }>('clearVotes', { contestIds: params.contestIds });

  const groupsToUnpublish =
    params.groupsToUnpublish ||
    (params.contestIds === 'all'
      ? params.groups
      : params.groups?.filter((g) => params.contestIds.includes(g.id)));
  if (groupsToUnpublish && groupsToUnpublish.length > 0) {
    await unpublishAllGroupResults(groupsToUnpublish, params.participants);
  }

  const matchupsToReset =
    params.matchupsToReset ||
    (params.contestIds === 'all'
      ? params.matchups
      : params.matchups?.filter((m) => params.contestIds.includes(m.id)));
  if (matchupsToReset && matchupsToReset.length > 0) {
    await postChampionshipAction('batchSaveMatchups', {
      matchups: matchupsToReset.map((m) => ({
        ...m,
        resultsPublished: false,
        winnerId: '',
      })),
    });
  }
  return {
    deletedVotes: res.deletedVotes || 0,
    deletedReceipts: res.deletedReceipts || 0,
  };
}

export async function upsertMatchup(matchup: Matchup): Promise<void> {
  await postChampionshipAction('upsertMatchup', { matchup });
}

export async function initializeMatchupsInFirestore(): Promise<void> {
  await postChampionshipAction('batchSaveMatchups', { matchups: buildInitialMatchups() });
}

export function computeMatchupStandings(
  matchup: Matchup,
  participants: Participant[],
  votes: VoteRecord[],
): { totalVotes: number; standings: StandingEntry[] } {
  const contenders = [matchup.participantAId, matchup.participantBId]
    .filter(Boolean)
    .map((pid) => participants.find((p) => p.id === pid))
    .filter((p): p is Participant => Boolean(p));

  const matchupVotes = votes.filter((v) => v.groupId === matchup.id);
  const counts = new Map<string, number>();
  for (const v of matchupVotes) {
    counts.set(v.participantId, (counts.get(v.participantId) || 0) + 1);
  }

  const totalVotes = matchupVotes.length;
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

export async function publishMatchupResults(
  matchup: Matchup,
  participants: Participant[],
  votes: VoteRecord[],
  publish: boolean,
): Promise<PublishedResult> {
  const { totalVotes, standings } = computeMatchupStandings(matchup, participants, votes);
  await postChampionshipAction('publishResult', {
    result: {
      groupId: matchup.id,
      published: publish,
      totalVotes,
      standings,
    },
  });
  await upsertMatchup({ ...matchup, resultsPublished: publish });

  return {
    id: matchup.id,
    groupId: matchup.id,
    published: publish,
    totalVotes,
    standings,
    publishedAt: new Date().toISOString(),
  };
}

export async function populateRoundOf16FromGroups(
  groups: Group[],
  participants: Participant[],
  votes: VoteRecord[],
  existingMatchups: Matchup[],
): Promise<void> {
  const topByLetter = new Map<string, [string, string]>();
  for (const g of groups) {
    const { standings } = computeGroupStandings(g, participants, votes);
    topByLetter.set(g.letter.toUpperCase(), [
      standings[0]?.participantId || '',
      standings[1]?.participantId || '',
    ]);
  }

  const pairings: Array<[string, [string, 0 | 1], [string, 0 | 1]]> = [
    ['o1', ['A', 0], ['B', 1]],
    ['o2', ['C', 0], ['D', 1]],
    ['o3', ['E', 0], ['F', 1]],
    ['o4', ['G', 0], ['H', 1]],
    ['o5', ['B', 0], ['A', 1]],
    ['o6', ['D', 0], ['C', 1]],
    ['o7', ['F', 0], ['E', 1]],
    ['o8', ['H', 0], ['G', 1]],
  ];

  const baseMatchups = existingMatchups.length >= 15 ? existingMatchups : buildInitialMatchups();
  const nextMatchups = baseMatchups.map((m) => {
    const pairing = pairings.find(([id]) => id === m.id);
    if (!pairing) return m;
    const [, [lA, idxA], [lB, idxB]] = pairing;
    return {
      ...m,
      participantAId: topByLetter.get(lA)?.[idxA] || '',
      participantBId: topByLetter.get(lB)?.[idxB] || '',
    };
  });

  await postChampionshipAction('batchSaveMatchups', { matchups: nextMatchups });
}

const NEXT_MATCHUP_MAP: Record<string, { targetId: string; slot: 'A' | 'B' }> = {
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

export async function advanceWinnerToNextMatchup(
  matchup: Matchup,
  winnerId: string,
  existingMatchups: Matchup[],
): Promise<void> {
  const toSave: Matchup[] = [{ ...matchup, winnerId }];
  const next = NEXT_MATCHUP_MAP[matchup.id];
  if (next) {
    const fallbackPool = existingMatchups.length >= 15 ? existingMatchups : buildInitialMatchups();
    const target = fallbackPool.find((m) => m.id === next.targetId);
    if (target) {
      toSave.push({
        ...target,
        participantAId: next.slot === 'A' ? winnerId : target.participantAId,
        participantBId: next.slot === 'B' ? winnerId : target.participantBId,
      });
    }
  }
  await postChampionshipAction('batchSaveMatchups', { matchups: toSave });
}

export async function ensureChampionshipInitialized(
  includeDemoParticipants: boolean,
  customConfig?: ChampionshipConfig,
): Promise<void> {
  await postChampionshipAction('initChampionship', {
    withDemo: includeDemoParticipants,
    config: customConfig,
    overwriteExisting: false,
  });
}

export async function initializeChampionshipInFirestore(
  includeDemoParticipants: boolean,
): Promise<void> {
  await postChampionshipAction('initChampionship', {
    withDemo: includeDemoParticipants,
    overwriteExisting: false,
  });
}

export async function fetchAdmins(): Promise<AdminUser[]> {
  try {
    const res = await postChampionshipAction<{ ok: boolean; admins: AdminUser[] }>('listAdmins');
    return res.admins || [];
  } catch (err) {
    if (err instanceof ApiClientError && err.code === 'ADMIN_CREDENTIALS_MISSING') {
      const snap = await getDocs(collection(db, 'admins'));
      return snap.docs.map((d) => ({ uid: d.id, ...(d.data() as Omit<AdminUser, 'uid'>) }));
    }
    throw err;
  }
}

export async function addAdminUser(
  uid: string,
  email: string,
  role: 'admin' | 'super_admin',
): Promise<void> {
  await postChampionshipAction('addAdmin', { uid, email, role });
}

export async function removeAdminUser(uid: string): Promise<void> {
  await postChampionshipAction('removeAdmin', { uid });
}
