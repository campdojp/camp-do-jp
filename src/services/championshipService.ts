import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  DEFAULT_CHAMPIONSHIP_CONFIG,
  ROUND_OF_16_SEEDS,
  buildDemoParticipants,
  buildInitialGroups,
  buildInitialMatchups,
  getYouTubeThumbnailUrl,
  isSafeHttpUrl,
} from '../config/constants';
import { OperationType, auth, db, handleFirestoreError } from '../lib/firebase';
import { BOOTSTRAPPED_ADMIN_EMAIL, ensureBootstrappedAdminRecord } from './authService';
import type {
  AdminUser,
  ChampionshipConfig,
  Group,
  KnockoutStage,
  Matchup,
  Participant,
  PublishedResult,
  RegistrationMode,
  StandingEntry,
  VoteRecord,
  VotingStatus,
} from '../types/championship';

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

export async function fetchChampionshipBundle(isAdmin: boolean): Promise<LoadedChampionshipBundle> {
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
      query(collection(db, 'participants'), orderBy('slotOrder', 'asc'), limit(128)),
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

function isPermissionError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const code = 'code' in error ? String((error as { code?: unknown }).code) : '';
  const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
  return code.includes('permission-denied') || msg.includes('permission') || msg.includes('insufficient');
}

async function assertAdminWriteSession(): Promise<void> {
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user) {
    throw new Error(
      'Sessão administrativa desconectada. Clique em "Sair" e entre novamente com sua conta Google.',
    );
  }
  // Refresh the Firebase user and ID token before every admin write.
  // A previously cached token can carry stale email_verified claims and be
  // rejected by Firestore rules even when the account is now verified.
  await user.reload().catch(() => undefined);
  await user.getIdToken(true).catch(() => undefined);
  if (!user.emailVerified) {
    throw new Error(
      `A conta ${user.email || user.uid} não está com e-mail verificado no Firebase Auth.`,
    );
  }
  if (user.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL) {
    await ensureBootstrappedAdminRecord(user, BOOTSTRAPPED_ADMIN_EMAIL).catch(() => undefined);
  }
}

export async function runWithAdminTokenRetry<T>(operation: () => Promise<T>): Promise<T> {
  await auth.authStateReady();
  try {
    return await operation();
  } catch (error) {
    if (isPermissionError(error) && auth.currentUser) {
      await auth.currentUser.getIdToken(true).catch(() => undefined);
      if (auth.currentUser.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL) {
        await ensureBootstrappedAdminRecord(auth.currentUser, BOOTSTRAPPED_ADMIN_EMAIL).catch(
          () => undefined,
        );
      }
      await new Promise((resolve) => window.setTimeout(resolve, 180));
      return await operation();
    }
    throw error;
  }
}

export function buildChampionshipConfigPayload(config: ChampionshipConfig) {
  const reg = config.regulation || DEFAULT_CHAMPIONSHIP_CONFIG.regulation;
  const safeStr = (val: unknown, maxLen: number): string =>
    typeof val === 'string' ? val.slice(0, maxLen) : String(val ?? '').slice(0, maxLen);

  const registrationStatus: RegistrationMode =
    config.registrationStatus === 'open' ||
    config.registrationStatus === 'paused' ||
    config.registrationStatus === 'finished'
      ? config.registrationStatus
      : config.registrationOpen === false
        ? 'paused'
        : 'open';

  const rawOpensAt = safeStr(config.registrationOpensAt, 40).trim().slice(0, 40);
  const parsedOpensMs = parseIsoMs(rawOpensAt);
  // If admin explicitly set paused/finished and the scheduled timestamp is already in the past,
  // clear the stale schedule so finalizing/pausing always sticks immediately.
  const keepSchedule =
    parsedOpensMs > 0 && (registrationStatus === 'open' || parsedOpensMs > Date.now());
  const registrationOpensAt = keepSchedule ? rawOpensAt : '';
  const registrationOpensAtMs = keepSchedule ? parsedOpensMs : 0;

  const rawPreLimit = Number(config.preRegistrationLimit);
  const preRegistrationLimit = Math.max(
    0,
    Math.min(5000, Math.floor(Number.isFinite(rawPreLimit) ? rawPreLimit : 0)),
  );
  const rawPreCount = Number(config.preRegistrationCount);
  const preRegistrationCount = Math.max(
    0,
    Math.min(10000, Math.floor(Number.isFinite(rawPreCount) ? rawPreCount : 0)),
  );
  const preRegistrationOpen =
    preRegistrationLimit > 0 && preRegistrationCount >= preRegistrationLimit
      ? false
      : Boolean(config.preRegistrationOpen);

  const rawPreOpensAt = safeStr(config.preRegistrationOpensAt, 40).trim().slice(0, 40);
  const parsedPreOpensMs = parseIsoMs(rawPreOpensAt);
  const keepPreSchedule =
    parsedPreOpensMs > 0 && (preRegistrationOpen || parsedPreOpensMs > Date.now());
  const preRegistrationOpensAt = keepPreSchedule ? rawPreOpensAt : '';
  const preRegistrationOpensAtMs = keepPreSchedule ? parsedPreOpensMs : 0;

  const safeStatus =
    config.status === 'draft' ||
    config.status === 'open' ||
    config.status === 'evaluating' ||
    config.status === 'finished'
      ? config.status
      : 'open';

  const normalizedPartners = Array.isArray(config.partnerYoutubers)
    ? config.partnerYoutubers
        .slice(0, 16)
        .filter((p) => p && typeof p.name === 'string' && p.name.trim().length > 0)
        .map((p, idx) => ({
          id:
            safeStr(p.id || `partner_${idx + 1}`, 64)
              .replace(/[^a-zA-Z0-9_-]/g, '')
              .slice(0, 64) || `partner_${idx + 1}`,
          name: p.name.trim().slice(0, 100),
          channelUrl: cleanOptionalUrl(p.channelUrl),
          avatarUrl: cleanOptionalUrl(p.avatarUrl),
          role: safeStr(
            p.role || (p.isOrganizer ? 'Organizador do Camp' : 'YouTuber Parceiro'),
            80,
          )
            .trim()
            .slice(0, 80),
          isOrganizer: Boolean(p.isOrganizer),
          highlightNote: safeStr(p.highlightNote, 120).trim().slice(0, 120),
        }))
    : undefined;

  const rawGroups = Number(config.totalGroups);
  const rawParticipants = Number(config.totalParticipants);

  return {
    title: safeStr(config.title, 80).trim().slice(0, 80) || 'CAMP JP',
    organizer: safeStr(config.organizer, 80).trim().slice(0, 80) || 'JP Edits (@JPEdits00)',
    edition: safeStr(config.edition, 80).trim().slice(0, 80) || 'Temporada Oficial',
    description:
      safeStr(config.description, 1000).trim().slice(0, 1000) ||
      'Campeonato oficial de edição de vídeos CAMP JP.',
    status: safeStatus,
    totalGroups: Math.max(1, Math.min(32, Math.floor(Number.isFinite(rawGroups) ? rawGroups : 8) || 8)),
    totalParticipants: Math.max(
      0,
      Math.min(256, Math.floor(Number.isFinite(rawParticipants) ? rawParticipants : 32)),
    ),
    regulation: {
      generalRules: safeStr(reg.generalRules, 5000),
      participationRules: safeStr(reg.participationRules, 5000),
      evaluationCriteria: safeStr(reg.evaluationCriteria, 5000),
      groupFormat: safeStr(reg.groupFormat, 5000),
      votingFormat: safeStr(reg.votingFormat, 5000),
      tiebreakers: safeStr(reg.tiebreakers, 5000),
      schedule: safeStr(reg.schedule, 5000),
      disqualificationRules: safeStr(reg.disqualificationRules, 5000),
    },
    stageHistory: Array.isArray(config.stageHistory)
      ? config.stageHistory.slice(0, 20).map((s, idx) => ({
          id: safeStr(s?.id || `stage-${idx + 1}`, 40) || `stage-${idx + 1}`,
          name: safeStr(s?.name || `Etapa ${idx + 1}`, 80) || `Etapa ${idx + 1}`,
          dateLabel: safeStr(s?.dateLabel || `Etapa 0${idx + 1}`, 40),
          status:
            s?.status === 'completed' || s?.status === 'active' || s?.status === 'upcoming'
              ? s.status
              : 'upcoming',
          summary: safeStr(s?.summary, 400),
        }))
      : [],
    countdownEndsAt: safeStr(config.countdownEndsAt, 40).trim().slice(0, 40),
    countdownLabel: safeStr(config.countdownLabel, 80).trim().slice(0, 80),
    registrationStatus,
    registrationOpen: registrationStatus === 'open',
    registrationOpensAt,
    registrationOpensAtMs,
    preRegistrationOpen,
    preRegistrationLimit,
    preRegistrationCount,
    preRegistrationOpensAt,
    preRegistrationOpensAtMs,
    preRegistrationHidden: Boolean(config.preRegistrationHidden),
    votingFocusMode: Boolean(config.votingFocusMode ?? config.preRegistrationHidden),
    preRegistrationTitle:
      safeStr(config.preRegistrationTitle || 'Pré-Inscrição · Edição de Ano Novo', 100)
        .trim()
        .slice(0, 100) || 'Pré-Inscrição · Edição de Ano Novo',
    preRegistrationDescription: safeStr(
      config.preRegistrationDescription ??
        'Garanta sua vaga antecipada na Edição de Ano Novo do CAMP JP. Editores que ainda não competiram nesta edição recebem prioridade na lista!',
      400,
    )
      .trim()
      .slice(0, 400),
    knockoutUnlocked: Boolean(config.knockoutUnlocked),
    ...(config.announcement
      ? {
          announcement: {
            enabled: Boolean(config.announcement.enabled),
            badge:
              safeStr(config.announcement.badge || 'Novidade Oficial', 40)
                .trim()
                .slice(0, 40) || 'Novidade Oficial',
            title: safeStr(config.announcement.title, 120).trim().slice(0, 120),
            message: safeStr(config.announcement.message, 500).trim().slice(0, 500),
            ctaLabel: safeStr(config.announcement.ctaLabel, 40).trim().slice(0, 40),
            ctaRoute: safeStr(config.announcement.ctaRoute, 80).trim().slice(0, 80),
            updatedAtIso: safeStr(config.announcement.updatedAtIso, 40).trim().slice(0, 40),
          },
        }
      : {}),
    ...(normalizedPartners ? { partnerYoutubers: normalizedPartners } : {}),
    showPartnersCorner: config.showPartnersCorner !== false,
    liveChatEnabled: config.liveChatEnabled !== false,
    liveChatLocked: Boolean(config.liveChatLocked),
    liveChatSlowModeSeconds: Math.max(
      0,
      Math.min(300, Math.floor(Number(config.liveChatSlowModeSeconds) || 0)),
    ),
    updatedAt: serverTimestamp(),
  };
}

export async function saveChampionshipConfig(config: ChampionshipConfig): Promise<void> {
  await assertAdminWriteSession();
  const payload = buildChampionshipConfigPayload(config);

  try {
    await runWithAdminTokenRetry(() =>
      setDoc(doc(db, 'championshipConfig', 'main'), payload),
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'championshipConfig/main');
  }
}

function normalizeVotingStatus(status: unknown): VotingStatus {
  return status === 'scheduled' || status === 'open' || status === 'closed' ? status : 'open';
}

function buildNormalizedGroupPayload(group: Group, overrides: Partial<Group> = {}) {
  const merged = { ...group, ...overrides };
  const cleanId = (merged.id || '').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 32);
  const rawLetter = (merged.letter || cleanId || 'A')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 4);
  const cleanLetter = rawLetter || 'A';
  const votingOpensAt = (merged.votingOpensAt || '').slice(0, 40);
  const votingClosesAt = (merged.votingClosesAt || '').slice(0, 40);

  return {
    letter: cleanLetter,
    name: (merged.name || '').trim().slice(0, 60) || `Grupo ${cleanLetter}`,
    order: Math.max(1, Math.min(64, Math.floor(Number(merged.order) || 1))),
    votingStatus: normalizeVotingStatus(merged.votingStatus),
    votingOpensAt,
    votingClosesAt,
    votingOpensAtMs: parseIsoMs(votingOpensAt),
    votingClosesAtMs: parseIsoMs(votingClosesAt),
    allowVoteChange: Boolean(merged.allowVoteChange),
    resultsPublished: Boolean(merged.resultsPublished),
    qualifiedCount: Math.max(1, Math.min(16, Math.floor(Number(merged.qualifiedCount) || 2))),
    updatedAt: serverTimestamp(),
  };
}

function buildNormalizedParticipantPayload(p: Participant, overrides: Partial<Participant> = {}) {
  const merged = { ...p, ...overrides };
  const cleanName = (merged.name || '').trim().slice(0, 100) || 'Editor';
  const rawGroupId = (merged.groupId || 'a').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 32);
  const cleanGroupId = rawGroupId || 'a';
  const cleanTitle =
    (merged.editTitle || '').trim().slice(0, 140) || `Edição — ${cleanName}`.slice(0, 140);

  return {
    name: cleanName,
    channelName: (merged.channelName || '').trim().slice(0, 100),
    channelUrl: cleanOptionalUrl(merged.channelUrl),
    groupId: cleanGroupId,
    slotOrder: Math.max(1, Math.min(16, Math.floor(Number(merged.slotOrder) || 1))),
    avatarUrl: cleanOptionalUrl(merged.avatarUrl),
    bannerUrl: cleanOptionalUrl(merged.bannerUrl),
    youtubeUrl: cleanOptionalUrl(merged.youtubeUrl),
    thumbnailUrl: cleanOptionalUrl(merged.thumbnailUrl),
    editTitle: cleanTitle,
    description: (merged.description || '').trim().slice(0, 1200),
    isDemo: Boolean(merged.isDemo),
    qualified: Boolean(merged.qualified),
    updatedAt: serverTimestamp(),
  };
}

function buildNormalizedMatchupPayload(m: Matchup, overrides: Partial<Matchup> = {}) {
  const merged = { ...m, ...overrides };
  const cleanStage: KnockoutStage =
    merged.stage === 'round_of_16' ||
    merged.stage === 'quarterfinals' ||
    merged.stage === 'semifinals' ||
    merged.stage === 'final'
      ? merged.stage
      : 'round_of_16';
  const votingOpensAt = (merged.votingOpensAt || '').slice(0, 40);
  const votingClosesAt = (merged.votingClosesAt || '').slice(0, 40);

  return {
    stage: cleanStage,
    matchOrder: Math.max(1, Math.min(32, Math.floor(Number(merged.matchOrder) || 1))),
    label: (merged.label || '').trim().slice(0, 60) || merged.id || 'Confronto',
    participantAId: (merged.participantAId || '').trim().slice(0, 64),
    participantBId: (merged.participantBId || '').trim().slice(0, 64),
    votingStatus: normalizeVotingStatus(merged.votingStatus),
    votingOpensAt,
    votingClosesAt,
    votingOpensAtMs: parseIsoMs(votingOpensAt),
    votingClosesAtMs: parseIsoMs(votingClosesAt),
    allowVoteChange: Boolean(merged.allowVoteChange),
    resultsPublished: Boolean(merged.resultsPublished),
    winnerId: (merged.winnerId || '').trim().slice(0, 64),
    updatedAt: serverTimestamp(),
  };
}

export async function upsertGroup(group: Group): Promise<void> {
  const cleanId = group.id.toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 32);
  if (!cleanId) throw new Error('Identificador de grupo inválido.');
  const payload = buildNormalizedGroupPayload({ ...group, id: cleanId });

  try {
    await runWithAdminTokenRetry(() => setDoc(doc(db, 'groups', cleanId), payload));
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `groups/${cleanId}`);
  }
}

export async function deleteGroup(groupId: string): Promise<void> {
  try {
    await runWithAdminTokenRetry(() => deleteDoc(doc(db, 'groups', groupId)));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `groups/${groupId}`);
  }
}

export async function ensureGroupExistsInFirestore(groupId: string): Promise<void> {
  const cleanId = groupId.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 32);
  if (!cleanId) return;
  const groupRef = doc(db, 'groups', cleanId);
  const snap = await getDoc(groupRef).catch(() => null);
  if (snap?.exists()) return;
  const defaults = buildInitialGroups();
  const matched = defaults.find((g) => g.id === cleanId);
  const fallbackLetter = cleanId.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4) || 'A';
  await runWithAdminTokenRetry(() =>
    setDoc(groupRef, {
      letter: matched?.letter || fallbackLetter,
      name: matched?.name || `Grupo ${fallbackLetter}`,
      order: matched?.order || 1,
      votingStatus: matched?.votingStatus || 'open',
      votingOpensAt: '',
      votingClosesAt: '',
      votingOpensAtMs: 0,
      votingClosesAtMs: 0,
      allowVoteChange: false,
      resultsPublished: false,
      qualifiedCount: 2,
      updatedAt: serverTimestamp(),
    }),
  );
}

function cleanOptionalUrl(raw: string | undefined): string {
  const trimmed = (raw || '').trim().slice(0, 500);
  if (!trimmed) return '';
  return isSafeHttpUrl(trimmed) ? trimmed : '';
}

export async function upsertParticipant(participant: Participant): Promise<void> {
  const cleanId = participant.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  if (!cleanId) throw new Error('Identificador de participante inválido.');
  const cleanName = participant.name.trim().slice(0, 100);
  if (!cleanName) throw new Error('Informe o nome do participante.');
  const cleanGroupId = participant.groupId.trim().toLowerCase().slice(0, 32);
  const cleanTitle =
    participant.editTitle.trim().slice(0, 140) || `Edição — ${cleanName}`.slice(0, 140);

  const payload = {
    name: cleanName,
    channelName: (participant.channelName || '').trim().slice(0, 100),
    channelUrl: cleanOptionalUrl(participant.channelUrl),
    groupId: cleanGroupId,
    slotOrder: Math.max(1, Math.min(16, Number(participant.slotOrder) || 1)),
    avatarUrl: cleanOptionalUrl(participant.avatarUrl),
    bannerUrl: cleanOptionalUrl(participant.bannerUrl),
    youtubeUrl: cleanOptionalUrl(participant.youtubeUrl),
    thumbnailUrl: cleanOptionalUrl(participant.thumbnailUrl),
    editTitle: cleanTitle,
    description: (participant.description || '').trim().slice(0, 1200),
    isDemo: Boolean(participant.isDemo),
    qualified: Boolean(participant.qualified),
    updatedAt: serverTimestamp(),
  };

  try {
    await ensureGroupExistsInFirestore(cleanGroupId);
    await runWithAdminTokenRetry(() => setDoc(doc(db, 'participants', cleanId), payload));
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `participants/${cleanId}`);
  }
}

export async function deleteParticipant(participantId: string): Promise<void> {
  try {
    await runWithAdminTokenRetry(() => deleteDoc(doc(db, 'participants', participantId)));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `participants/${participantId}`);
  }
}

export async function resetParticipantsToExamples(groups: Group[]): Promise<void> {
  const activeGroups = groups.length > 0 ? groups : buildInitialGroups();
  try {
    await ensureChampionshipInitialized(false);
    const existingSnap = await getDocs(query(collection(db, 'participants'), limit(200)));
    const batch = writeBatch(db);
    for (const d of existingSnap.docs) {
      batch.delete(d.ref);
    }
    for (const g of activeGroups) {
      const letter = g.letter.toUpperCase();
      for (let slot = 1; slot <= 4; slot++) {
        const exampleId = `demo_${g.id}_${slot}`;
        batch.set(doc(db, 'participants', exampleId), {
          name: `Exemplo ${letter}${slot}`,
          channelName: `Vaga de exemplo · Grupo ${letter}`,
          channelUrl: '',
          groupId: g.id,
          slotOrder: slot,
          avatarUrl: '',
          bannerUrl: '',
          youtubeUrl: '',
          thumbnailUrl: '',
          editTitle: `Espaço de exemplo #${slot} (${g.name})`,
          description:
            'Participante de exemplo para grupos ainda sem competidores confirmados. Substituído automaticamente ao aprovar inscrições ou adicionar editores.',
          isDemo: true,
          qualified: false,
          updatedAt: serverTimestamp(),
        });
      }
    }
    await runWithAdminTokenRetry(() => batch.commit());
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'participants/*');
  }
}

export async function removeExampleParticipants(participants: Participant[]): Promise<number> {
  const examples = participants.filter((p) => p.isDemo);
  if (examples.length === 0) return 0;
  try {
    const batch = writeBatch(db);
    for (const ex of examples) {
      batch.delete(doc(db, 'participants', ex.id));
    }
    await runWithAdminTokenRetry(() => batch.commit());
    return examples.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, 'participants/*');
  }
}

export async function applyGroupDrawAssignments(
  assignments: Array<{ participantId: string; groupId: string; slotOrder: number }>,
  existingParticipants: Participant[] = [],
): Promise<void> {
  if (assignments.length === 0) return;
  try {
    await ensureChampionshipInitialized(false);
    const uniqueGroupIds = Array.from(
      new Set(assignments.map((a) => a.groupId.trim().toLowerCase()).filter(Boolean)),
    );
    await Promise.all(uniqueGroupIds.map((gid) => ensureGroupExistsInFirestore(gid)));

    const existingMap = new Map(existingParticipants.map((p) => [p.id, p]));
    const missingIds = assignments
      .map((a) => a.participantId)
      .filter((id) => id && !existingMap.has(id));
    if (missingIds.length > 0) {
      await Promise.all(
        missingIds.map(async (id) => {
          const snap = await getDoc(doc(db, 'participants', id)).catch(() => null);
          if (snap?.exists()) {
            existingMap.set(id, { id: snap.id, ...(snap.data() as Omit<Participant, 'id'>) });
          }
        }),
      );
    }

    const batch = writeBatch(db);
    let ops = 0;
    for (const item of assignments) {
      const current = existingMap.get(item.participantId);
      if (!current) continue;
      batch.set(
        doc(db, 'participants', item.participantId),
        buildNormalizedParticipantPayload(current, {
          groupId: item.groupId,
          slotOrder: Math.max(1, Math.min(16, item.slotOrder)),
        }),
      );
      ops += 1;
    }
    if (ops > 0) {
      await runWithAdminTokenRetry(() => batch.commit());
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'participants/*');
  }
}

export async function batchUpdateParticipantAvatars(
  updates: Array<{
    id: string;
    avatarUrl: string;
    channelName?: string;
    channelUrl?: string;
  }>,
  existingParticipants: Participant[] = [],
): Promise<number> {
  const cleanUpdates = updates.filter((u) => u.id && cleanOptionalUrl(u.avatarUrl));
  if (cleanUpdates.length === 0) return 0;

  const existingById = new Map(existingParticipants.map((p) => [p.id, p]));
  let applied = 0;

  for (let i = 0; i < cleanUpdates.length; i += 8) {
    const chunk = cleanUpdates.slice(i, i + 8);
    await Promise.all(
      chunk.map(async (u) => {
        const cleanAvatar = cleanOptionalUrl(u.avatarUrl);
        if (!cleanAvatar) return;
        let current = existingById.get(u.id);
        try {
          if (!current) {
            const snap = await getDoc(doc(db, 'participants', u.id)).catch(() => null);
            if (!snap?.exists()) return;
            current = { id: snap.id, ...(snap.data() as Omit<Participant, 'id'>) };
          }
          const cleanName = (current.name || u.channelName || 'Editor').trim().slice(0, 100);
          const fullPayload = buildNormalizedParticipantPayload(current, {
            name: cleanName,
            channelName: (u.channelName?.trim() || current.channelName || cleanName).slice(0, 100),
            channelUrl: cleanOptionalUrl(u.channelUrl || current.channelUrl),
            avatarUrl: cleanAvatar,
          });
          await runWithAdminTokenRetry(() => setDoc(doc(db, 'participants', u.id), fullPayload));
          applied += 1;
        } catch (err) {
          console.warn(`Falha pontual ao atualizar avatar de ${u.id}:`, err);
        }
      }),
    );
  }

  return applied;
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
  existingParticipants: Participant[],
): Promise<number> {
  if (updates.length === 0) return 0;
  const existingById = new Map(existingParticipants.map((p) => [p.id, p]));
  const touchedGroups = new Set<string>();
  for (const u of updates) {
    const p = existingById.get(u.id);
    if (p?.groupId) touchedGroups.add(p.groupId.trim().toLowerCase());
  }
  await Promise.all(Array.from(touchedGroups).map((gid) => ensureGroupExistsInFirestore(gid)));

  let updatedCount = 0;
  for (let i = 0; i < updates.length; i += 8) {
    const chunk = updates.slice(i, i + 8);
    await Promise.all(
      chunk.map(async (u) => {
        const current = existingById.get(u.id);
        if (!current) return;
        const cleanVideo = cleanOptionalUrl(u.youtubeUrl);
        const derivedThumb = cleanVideo ? getYouTubeThumbnailUrl(cleanVideo) || '' : '';
        const cleanThumb = cleanOptionalUrl(u.thumbnailUrl) || derivedThumb || cleanOptionalUrl(current.thumbnailUrl);
        const cleanName = (current.name || 'Editor').trim().slice(0, 100);
        const cleanTitle =
          (u.editTitle || current.editTitle || '').trim().slice(0, 140) ||
          `Edição — ${cleanName}`.slice(0, 140);

        const payload = {
          name: cleanName,
          channelName: (current.channelName || cleanName).trim().slice(0, 100),
          channelUrl: cleanOptionalUrl(current.channelUrl),
          groupId: (current.groupId || 'a').trim().toLowerCase().slice(0, 32),
          slotOrder: Math.max(1, Math.min(16, Number(current.slotOrder) || 1)),
          avatarUrl: cleanOptionalUrl(u.avatarUrl) || cleanOptionalUrl(current.avatarUrl),
          bannerUrl: cleanOptionalUrl(current.bannerUrl),
          youtubeUrl: cleanVideo,
          thumbnailUrl: cleanVideo ? cleanThumb : cleanOptionalUrl(u.thumbnailUrl),
          editTitle: cleanTitle,
          description: (u.description ?? current.description ?? '').trim().slice(0, 1200),
          isDemo: cleanVideo ? false : Boolean(current.isDemo),
          qualified: Boolean(current.qualified),
          updatedAt: serverTimestamp(),
        };

        await runWithAdminTokenRetry(() => setDoc(doc(db, 'participants', current.id), payload));
        updatedCount += 1;
      }),
    );
  }
  return updatedCount;
}

export async function fetchAllVotesForAdmin(): Promise<VoteRecord[]> {
  try {
    const snap = await getDocs(query(collection(db, 'votes'), limit(5000)));
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }) as VoteRecord);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'votes');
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

  const batch = writeBatch(db);
  const resultRef = doc(db, 'publishedResults', group.id);
  const resultPayload = {
    groupId: group.id,
    published: publish,
    totalVotes,
    standings,
    publishedAt: serverTimestamp(),
  };

  batch.set(resultRef, resultPayload);
  batch.set(
    doc(db, 'groups', group.id),
    buildNormalizedGroupPayload(group, { resultsPublished: publish }),
  );

  // Update participant qualification flags for existing participants in this group
  const existingById = new Map(participants.map((p) => [p.id, p]));
  for (const standing of standings) {
    const existingP = existingById.get(standing.participantId);
    if (existingP) {
      batch.set(
        doc(db, 'participants', standing.participantId),
        buildNormalizedParticipantPayload(existingP, {
          qualified: publish ? standing.qualified : false,
        }),
      );
    }
  }

  // Automatically sync this group's 1st & 2nd place into the Knockout Round of 16 matchups
  const letter = group.letter.toUpperCase();
  const firstId = publish ? standings[0]?.participantId || '' : '';
  const secondId = publish ? standings[1]?.participantId || '' : '';
  const matchupPool =
    existingMatchups.length >= 15 ? existingMatchups : buildInitialMatchups();

  for (const m of matchupPool) {
    const seed = ROUND_OF_16_SEEDS[m.id];
    if (!seed) continue;
    const matchesA = seed.groupA === letter;
    const matchesB = seed.groupB === letter;
    if (!matchesA && !matchesB) continue;

    batch.set(
      doc(db, 'matchups', m.id),
      buildNormalizedMatchupPayload(m, {
        participantAId: matchesA ? firstId : m.participantAId,
        participantBId: matchesB ? secondId : m.participantBId,
      }),
    );
  }

  try {
    await ensureChampionshipInitialized(false);
    await ensureGroupExistsInFirestore(group.id);
    await runWithAdminTokenRetry(() => batch.commit());
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `publishedResults/${group.id}`);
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

  const batch = writeBatch(db);
  const existingById = new Map(participants.map((p) => [p.id, p]));
  const topByLetter = new Map<string, [string, string]>();

  for (const group of groups) {
    const { totalVotes, standings } = computeGroupStandings(group, participants, votes);
    const firstId = standings[0]?.participantId || '';
    const secondId = standings[1]?.participantId || '';
    topByLetter.set(group.letter.toUpperCase(), [firstId, secondId]);

    batch.set(doc(db, 'publishedResults', group.id), {
      groupId: group.id,
      published: true,
      totalVotes,
      standings,
      publishedAt: serverTimestamp(),
    });
    batch.set(
      doc(db, 'groups', group.id),
      buildNormalizedGroupPayload(group, { resultsPublished: true }),
    );

    for (const standing of standings) {
      const existingP = existingById.get(standing.participantId);
      if (existingP) {
        batch.set(
          doc(db, 'participants', standing.participantId),
          buildNormalizedParticipantPayload(existingP, {
            qualified: standing.qualified,
          }),
        );
      }
    }
  }

  const baseMatchups =
    existingMatchups.length >= 15 ? existingMatchups : buildInitialMatchups();
  for (const m of baseMatchups) {
    const seed = ROUND_OF_16_SEEDS[m.id];
    if (seed) {
      const pA = topByLetter.get(seed.groupA)?.[seed.rankA] || '';
      const pB = topByLetter.get(seed.groupB)?.[seed.rankB] || '';
      batch.set(
        doc(db, 'matchups', m.id),
        buildNormalizedMatchupPayload(m, {
          participantAId: pA,
          participantBId: pB,
        }),
      );
    } else {
      batch.set(doc(db, 'matchups', m.id), buildNormalizedMatchupPayload(m));
    }
  }

  try {
    await ensureChampionshipInitialized(false);
    await runWithAdminTokenRetry(() => batch.commit());
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'publishedResults/*');
  }
}

export async function bulkUpdateGroupsVotingStatus(
  groups: Group[],
  votingStatus: VotingStatus,
): Promise<void> {
  if (groups.length === 0) return;
  const now = Date.now();
  const batch = writeBatch(db);
  for (const g of groups) {
    if (votingStatus === 'open') {
      const existingClosesMs = parseIsoMs(g.votingClosesAt);
      const existingOpensMs = parseIsoMs(g.votingOpensAt);
      // Clear stale past-end or future-start bounds so "Abrir Todos Agora" opens immediately
      const nextOpensAt = existingOpensMs > now ? '' : g.votingOpensAt || '';
      const nextClosesAt = existingClosesMs > 0 && existingClosesMs < now ? '' : g.votingClosesAt || '';
      batch.set(
        doc(db, 'groups', g.id),
        buildNormalizedGroupPayload(g, {
          votingStatus: 'open',
          votingOpensAt: nextOpensAt.slice(0, 40),
          votingClosesAt: nextClosesAt.slice(0, 40),
          resultsPublished: false,
        }),
      );
    } else if (votingStatus === 'scheduled') {
      batch.set(
        doc(db, 'groups', g.id),
        buildNormalizedGroupPayload(g, {
          votingStatus: 'scheduled',
          resultsPublished: false,
        }),
      );
    } else {
      batch.set(
        doc(db, 'groups', g.id),
        buildNormalizedGroupPayload(g, { votingStatus }),
      );
    }
  }
  try {
    await ensureChampionshipInitialized(false);
    await runWithAdminTokenRetry(() => batch.commit());
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'groups/*');
  }
}

export async function bulkUpdateAllGroupsSchedule(
  groups: Group[],
  schedule: {
    votingStatus: VotingStatus;
    votingOpensAt: string;
    votingClosesAt: string;
    allowVoteChange: boolean;
  },
): Promise<void> {
  if (groups.length === 0) return;
  const batch = writeBatch(db);
  const cleanOpensAt = (schedule.votingOpensAt || '').slice(0, 40);
  const cleanClosesAt = (schedule.votingClosesAt || '').slice(0, 40);
  const clearPublished = schedule.votingStatus === 'open' || schedule.votingStatus === 'scheduled';
  for (const g of groups) {
    batch.set(
      doc(db, 'groups', g.id),
      buildNormalizedGroupPayload(g, {
        votingStatus: schedule.votingStatus,
        votingOpensAt: cleanOpensAt,
        votingClosesAt: cleanClosesAt,
        allowVoteChange: Boolean(schedule.allowVoteChange),
        ...(clearPublished ? { resultsPublished: false } : {}),
      }),
    );
  }
  try {
    await ensureChampionshipInitialized(false);
    await runWithAdminTokenRetry(() => batch.commit());
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'groups/*');
  }
}

export async function unpublishAllGroupResults(
  groups: Group[],
  participants: Participant[],
): Promise<void> {
  if (groups.length === 0) return;
  try {
    await ensureChampionshipInitialized(false);
    const batch = writeBatch(db);
    for (const g of groups) {
      if (g.resultsPublished) {
        batch.set(
          doc(db, 'groups', g.id),
          buildNormalizedGroupPayload(g, { resultsPublished: false }),
        );
      }
      batch.delete(doc(db, 'publishedResults', g.id));
    }
    for (const p of participants) {
      if (p.qualified) {
        batch.set(
          doc(db, 'participants', p.id),
          buildNormalizedParticipantPayload(p, { qualified: false }),
        );
      }
    }
    await runWithAdminTokenRetry(() => batch.commit());
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'publishedResults/*');
  }
}

export async function bulkUpdateMatchupsScheduleByStage(
  existingMatchups: Matchup[],
  stage: KnockoutStage | 'all',
  schedule: {
    votingStatus: VotingStatus;
    votingOpensAt: string;
    votingClosesAt: string;
    allowVoteChange: boolean;
  },
): Promise<void> {
  const pool = existingMatchups.length >= 15 ? existingMatchups : buildInitialMatchups();
  const targets = stage === 'all' ? pool : pool.filter((m) => m.stage === stage);
  if (targets.length === 0) return;

  const cleanOpensAt = (schedule.votingOpensAt || '').slice(0, 40);
  const cleanClosesAt = (schedule.votingClosesAt || '').slice(0, 40);
  const opensAtMs = parseIsoMs(cleanOpensAt);
  const closesAtMs = parseIsoMs(cleanClosesAt);

  const batch = writeBatch(db);
  for (const m of pool) {
    const isTarget = stage === 'all' || m.stage === stage;
    batch.set(doc(db, 'matchups', m.id), {
      stage: m.stage,
      matchOrder: m.matchOrder,
      label: m.label,
      participantAId: m.participantAId,
      participantBId: m.participantBId,
      votingStatus: isTarget ? schedule.votingStatus : m.votingStatus,
      votingOpensAt: isTarget ? cleanOpensAt : (m.votingOpensAt || '').slice(0, 40),
      votingClosesAt: isTarget ? cleanClosesAt : (m.votingClosesAt || '').slice(0, 40),
      votingOpensAtMs: isTarget ? opensAtMs : parseIsoMs(m.votingOpensAt),
      votingClosesAtMs: isTarget ? closesAtMs : parseIsoMs(m.votingClosesAt),
      allowVoteChange: isTarget ? Boolean(schedule.allowVoteChange) : Boolean(m.allowVoteChange),
      resultsPublished: Boolean(m.resultsPublished),
      winnerId: (m.winnerId || '').slice(0, 64),
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await runWithAdminTokenRetry(() => batch.commit());
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'matchups/*');
  }
}

export async function clearVotesForContests(params: {
  contestIds: string[] | 'all';
  groups: Group[];
  matchups: Matchup[];
  participants: Participant[];
}): Promise<{ deletedVotes: number }> {
  const { contestIds, groups, matchups, participants } = params;
  const targetSet = contestIds === 'all' ? null : new Set(contestIds);

  try {
    const [votesSnap, receiptsSnap] = await Promise.all([
      getDocs(query(collection(db, 'votes'), limit(5000))),
      getDocs(query(collection(db, 'voterReceipts'), limit(5000))),
    ]);

    const deleteRefs: Array<ReturnType<typeof doc>> = [];
    let deletedVotes = 0;

    for (const d of votesSnap.docs) {
      const data = d.data() as { groupId?: string };
      if (!targetSet || (data.groupId && targetSet.has(data.groupId))) {
        deleteRefs.push(d.ref);
        deletedVotes += 1;
      }
    }

    for (const d of receiptsSnap.docs) {
      const data = d.data() as { groupId?: string };
      if (!targetSet || (data.groupId && targetSet.has(data.groupId))) {
        deleteRefs.push(d.ref);
      }
    }

    // Commit deletes in batches of 400 (safely below Firestore's 500 write limit)
    for (let i = 0; i < deleteRefs.length; i += 400) {
      const batch = writeBatch(db);
      for (const ref of deleteRefs.slice(i, i + 400)) {
        batch.delete(ref);
      }
      await runWithAdminTokenRetry(() => batch.commit());
    }

    // Reset published results / flags for cleared contests (never altering participants/registrations)
    const metaBatch = writeBatch(db);
    let metaOps = 0;

    for (const g of groups) {
      if (!targetSet || targetSet.has(g.id)) {
        if (g.resultsPublished) {
          metaBatch.set(
            doc(db, 'groups', g.id),
            buildNormalizedGroupPayload(g, { resultsPublished: false }),
          );
          metaBatch.delete(doc(db, 'publishedResults', g.id));
          metaOps += 2;
        }
        for (const p of participants) {
          if (p.groupId === g.id && p.qualified) {
            metaBatch.set(
              doc(db, 'participants', p.id),
              buildNormalizedParticipantPayload(p, { qualified: false }),
            );
            metaOps += 1;
          }
        }
      }
    }

    for (const m of matchups) {
      if (!targetSet || targetSet.has(m.id)) {
        if (m.resultsPublished || m.winnerId) {
          metaBatch.set(
            doc(db, 'matchups', m.id),
            buildNormalizedMatchupPayload(m, {
              resultsPublished: false,
              winnerId: '',
            }),
          );
          metaBatch.delete(doc(db, 'publishedResults', m.id));
          metaOps += 2;
        }
      }
    }

    if (metaOps > 0) {
      await runWithAdminTokenRetry(() => metaBatch.commit());
    }

    return { deletedVotes };
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, 'votes/*');
  }
}

export async function upsertMatchup(matchup: Matchup): Promise<void> {
  const cleanId = matchup.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32);
  if (!cleanId) throw new Error('Identificador de confronto inválido.');
  const votingOpensAt = (matchup.votingOpensAt || '').slice(0, 40);
  const votingClosesAt = (matchup.votingClosesAt || '').slice(0, 40);

  const payload = {
    stage: matchup.stage,
    matchOrder: Math.max(1, Math.min(32, Number(matchup.matchOrder) || 1)),
    label: matchup.label.trim().slice(0, 60) || cleanId,
    participantAId: (matchup.participantAId || '').trim().slice(0, 64),
    participantBId: (matchup.participantBId || '').trim().slice(0, 64),
    votingStatus: matchup.votingStatus,
    votingOpensAt,
    votingClosesAt,
    votingOpensAtMs: parseIsoMs(votingOpensAt),
    votingClosesAtMs: parseIsoMs(votingClosesAt),
    allowVoteChange: Boolean(matchup.allowVoteChange),
    resultsPublished: Boolean(matchup.resultsPublished),
    winnerId: (matchup.winnerId || '').trim().slice(0, 64),
    updatedAt: serverTimestamp(),
  };

  try {
    await runWithAdminTokenRetry(() => setDoc(doc(db, 'matchups', cleanId), payload));
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `matchups/${cleanId}`);
  }
}

export async function initializeMatchupsInFirestore(): Promise<void> {
  const initial = buildInitialMatchups();
  const batch = writeBatch(db);
  for (const m of initial) {
    batch.set(doc(db, 'matchups', m.id), {
      stage: m.stage,
      matchOrder: m.matchOrder,
      label: m.label,
      participantAId: m.participantAId,
      participantBId: m.participantBId,
      votingStatus: m.votingStatus,
      votingOpensAt: m.votingOpensAt,
      votingClosesAt: m.votingClosesAt,
      votingOpensAtMs: parseIsoMs(m.votingOpensAt),
      votingClosesAtMs: parseIsoMs(m.votingClosesAt),
      allowVoteChange: m.allowVoteChange,
      resultsPublished: m.resultsPublished,
      winnerId: m.winnerId,
      updatedAt: serverTimestamp(),
    });
  }
  try {
    await runWithAdminTokenRetry(() => batch.commit());
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'matchups/*');
  }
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
  const batch = writeBatch(db);
  const resultRef = doc(db, 'publishedResults', matchup.id);
  batch.set(resultRef, {
    groupId: matchup.id,
    published: publish,
    totalVotes,
    standings,
    publishedAt: serverTimestamp(),
  });
  batch.set(
    doc(db, 'matchups', matchup.id),
    {
      stage: matchup.stage,
      matchOrder: matchup.matchOrder,
      label: matchup.label,
      participantAId: matchup.participantAId,
      participantBId: matchup.participantBId,
      votingStatus: matchup.votingStatus,
      votingOpensAt: matchup.votingOpensAt,
      votingClosesAt: matchup.votingClosesAt,
      votingOpensAtMs: parseIsoMs(matchup.votingOpensAt),
      votingClosesAtMs: parseIsoMs(matchup.votingClosesAt),
      allowVoteChange: matchup.allowVoteChange,
      resultsPublished: publish,
      winnerId: matchup.winnerId,
      updatedAt: serverTimestamp(),
    },
  );

  try {
    await runWithAdminTokenRetry(() => batch.commit());
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `publishedResults/${matchup.id}`);
  }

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
    const first = standings[0]?.participantId || '';
    const second = standings[1]?.participantId || '';
    topByLetter.set(g.letter.toUpperCase(), [first, second]);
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
  const batch = writeBatch(db);

  for (const m of baseMatchups) {
    const pairing = pairings.find(([id]) => id === m.id);
    if (pairing) {
      const [, [lA, idxA], [lB, idxB]] = pairing;
      const pA = topByLetter.get(lA)?.[idxA] || '';
      const pB = topByLetter.get(lB)?.[idxB] || '';
      batch.set(doc(db, 'matchups', m.id), {
        stage: m.stage,
        matchOrder: m.matchOrder,
        label: m.label,
        participantAId: pA,
        participantBId: pB,
        votingStatus: m.votingStatus,
        votingOpensAt: m.votingOpensAt,
        votingClosesAt: m.votingClosesAt,
        votingOpensAtMs: parseIsoMs(m.votingOpensAt),
        votingClosesAtMs: parseIsoMs(m.votingClosesAt),
        allowVoteChange: m.allowVoteChange,
        resultsPublished: m.resultsPublished,
        winnerId: m.winnerId,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(doc(db, 'matchups', m.id), {
        stage: m.stage,
        matchOrder: m.matchOrder,
        label: m.label,
        participantAId: m.participantAId,
        participantBId: m.participantBId,
        votingStatus: m.votingStatus,
        votingOpensAt: m.votingOpensAt,
        votingClosesAt: m.votingClosesAt,
        votingOpensAtMs: parseIsoMs(m.votingOpensAt),
        votingClosesAtMs: parseIsoMs(m.votingClosesAt),
        allowVoteChange: m.allowVoteChange,
        resultsPublished: m.resultsPublished,
        winnerId: m.winnerId,
        updatedAt: serverTimestamp(),
      });
    }
  }

  try {
    await runWithAdminTokenRetry(() => batch.commit());
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'matchups/*');
  }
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
  const batch = writeBatch(db);
  batch.set(doc(db, 'matchups', matchup.id), {
    stage: matchup.stage,
    matchOrder: matchup.matchOrder,
    label: matchup.label,
    participantAId: matchup.participantAId,
    participantBId: matchup.participantBId,
    votingStatus: matchup.votingStatus,
    votingOpensAt: matchup.votingOpensAt,
    votingClosesAt: matchup.votingClosesAt,
    votingOpensAtMs: parseIsoMs(matchup.votingOpensAt),
    votingClosesAtMs: parseIsoMs(matchup.votingClosesAt),
    allowVoteChange: matchup.allowVoteChange,
    resultsPublished: matchup.resultsPublished,
    winnerId,
    updatedAt: serverTimestamp(),
  });

  const next = NEXT_MATCHUP_MAP[matchup.id];
  if (next) {
    const fallbackPool = existingMatchups.length >= 15 ? existingMatchups : buildInitialMatchups();
    const target = fallbackPool.find((m) => m.id === next.targetId);
    if (target) {
      batch.set(doc(db, 'matchups', target.id), {
        stage: target.stage,
        matchOrder: target.matchOrder,
        label: target.label,
        participantAId: next.slot === 'A' ? winnerId : target.participantAId,
        participantBId: next.slot === 'B' ? winnerId : target.participantBId,
        votingStatus: target.votingStatus,
        votingOpensAt: target.votingOpensAt,
        votingClosesAt: target.votingClosesAt,
        votingOpensAtMs: parseIsoMs(target.votingOpensAt),
        votingClosesAtMs: parseIsoMs(target.votingClosesAt),
        allowVoteChange: target.allowVoteChange,
        resultsPublished: target.resultsPublished,
        winnerId: target.winnerId,
        updatedAt: serverTimestamp(),
      });
    }
  }

  try {
    await runWithAdminTokenRetry(() => batch.commit());
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `matchups/${matchup.id}`);
  }
}

export async function ensureChampionshipInitialized(
  includeDemoParticipants: boolean,
  customConfig?: ChampionshipConfig,
): Promise<void> {
  await assertAdminWriteSession();
  const [configSnap, groupsSnap, matchupsSnap, participantsSnap] = await Promise.all([
    getDoc(doc(db, 'championshipConfig', 'main')).catch(() => null),
    getDocs(query(collection(db, 'groups'), limit(1))).catch(() => null),
    getDocs(query(collection(db, 'matchups'), limit(1))).catch(() => null),
    includeDemoParticipants
      ? getDocs(query(collection(db, 'participants'), limit(1))).catch(() => null)
      : Promise.resolve(null),
  ]);

  if (!configSnap?.exists()) {
    const configPayload = buildChampionshipConfigPayload(customConfig || DEFAULT_CHAMPIONSHIP_CONFIG);
    try {
      await runWithAdminTokenRetry(() =>
        setDoc(doc(db, 'championshipConfig', 'main'), configPayload),
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'championshipConfig/main');
    }
  }

  if (!groupsSnap || groupsSnap.empty) {
    const groups = buildInitialGroups();
    const groupsBatch = writeBatch(db);
    for (const g of groups) {
      groupsBatch.set(doc(db, 'groups', g.id), {
        letter: g.letter,
        name: g.name,
        order: g.order,
        votingStatus: g.votingStatus,
        votingOpensAt: g.votingOpensAt,
        votingClosesAt: g.votingClosesAt,
        votingOpensAtMs: parseIsoMs(g.votingOpensAt),
        votingClosesAtMs: parseIsoMs(g.votingClosesAt),
        allowVoteChange: g.allowVoteChange,
        resultsPublished: g.resultsPublished,
        qualifiedCount: g.qualifiedCount,
        updatedAt: serverTimestamp(),
      });
    }
    await runWithAdminTokenRetry(() => groupsBatch.commit());
  }

  if (!matchupsSnap || matchupsSnap.empty) {
    const matchups = buildInitialMatchups();
    const matchupsBatch = writeBatch(db);
    for (const m of matchups) {
      matchupsBatch.set(doc(db, 'matchups', m.id), {
        stage: m.stage,
        matchOrder: m.matchOrder,
        label: m.label,
        participantAId: m.participantAId,
        participantBId: m.participantBId,
        votingStatus: m.votingStatus,
        votingOpensAt: m.votingOpensAt,
        votingClosesAt: m.votingClosesAt,
        votingOpensAtMs: parseIsoMs(m.votingOpensAt),
        votingClosesAtMs: parseIsoMs(m.votingClosesAt),
        allowVoteChange: m.allowVoteChange,
        resultsPublished: m.resultsPublished,
        winnerId: m.winnerId,
        updatedAt: serverTimestamp(),
      });
    }
    await runWithAdminTokenRetry(() => matchupsBatch.commit());
  }

  if (includeDemoParticipants && (!participantsSnap || participantsSnap.empty)) {
    const participants = buildDemoParticipants();
    const participantsBatch = writeBatch(db);
    for (const p of participants) {
      participantsBatch.set(doc(db, 'participants', p.id), {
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
        isDemo: p.isDemo,
        qualified: p.qualified,
        updatedAt: serverTimestamp(),
      });
    }
    await runWithAdminTokenRetry(() => participantsBatch.commit());
  }
}

export async function initializeChampionshipInFirestore(includeDemoParticipants: boolean): Promise<void> {
  const groups = buildInitialGroups();
  const matchups = buildInitialMatchups();
  const participants = includeDemoParticipants ? buildDemoParticipants() : [];
  const configPayload = buildChampionshipConfigPayload(DEFAULT_CHAMPIONSHIP_CONFIG);

  try {
    await runWithAdminTokenRetry(() =>
      setDoc(doc(db, 'championshipConfig', 'main'), configPayload),
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'championshipConfig/main');
  }

  try {
    const groupsBatch = writeBatch(db);
    for (const g of groups) {
      groupsBatch.set(doc(db, 'groups', g.id), {
        letter: g.letter,
        name: g.name,
        order: g.order,
        votingStatus: g.votingStatus,
        votingOpensAt: g.votingOpensAt,
        votingClosesAt: g.votingClosesAt,
        votingOpensAtMs: parseIsoMs(g.votingOpensAt),
        votingClosesAtMs: parseIsoMs(g.votingClosesAt),
        allowVoteChange: g.allowVoteChange,
        resultsPublished: g.resultsPublished,
        qualifiedCount: g.qualifiedCount,
        updatedAt: serverTimestamp(),
      });
    }
    await runWithAdminTokenRetry(() => groupsBatch.commit());
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'groups/*');
  }

  try {
    const matchupsBatch = writeBatch(db);
    for (const m of matchups) {
      matchupsBatch.set(doc(db, 'matchups', m.id), {
        stage: m.stage,
        matchOrder: m.matchOrder,
        label: m.label,
        participantAId: m.participantAId,
        participantBId: m.participantBId,
        votingStatus: m.votingStatus,
        votingOpensAt: m.votingOpensAt,
        votingClosesAt: m.votingClosesAt,
        votingOpensAtMs: parseIsoMs(m.votingOpensAt),
        votingClosesAtMs: parseIsoMs(m.votingClosesAt),
        allowVoteChange: m.allowVoteChange,
        resultsPublished: m.resultsPublished,
        winnerId: m.winnerId,
        updatedAt: serverTimestamp(),
      });
    }
    await runWithAdminTokenRetry(() => matchupsBatch.commit());
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'matchups/*');
  }

  if (participants.length > 0) {
    try {
      const participantsBatch = writeBatch(db);
      for (const p of participants) {
        participantsBatch.set(doc(db, 'participants', p.id), {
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
          isDemo: p.isDemo,
          qualified: p.qualified,
          updatedAt: serverTimestamp(),
        });
      }
      await runWithAdminTokenRetry(() => participantsBatch.commit());
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'participants/*');
    }
  }
}

export async function fetchAdmins(): Promise<AdminUser[]> {
  try {
    const snap = await getDocs(query(collection(db, 'admins'), limit(50)));
    return snap.docs.map((d) => ({ uid: d.id, ...(d.data() as Omit<AdminUser, 'uid'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'admins');
  }
}

export async function addAdminUser(uid: string, email: string, role: 'admin' | 'super_admin'): Promise<void> {
  const cleanUid = uid.trim().replace(/[^a-zA-Z0-9_-]/g, '');
  if (!cleanUid) throw new Error('UID inválido.');
  try {
    await runWithAdminTokenRetry(() =>
      setDoc(doc(db, 'admins', cleanUid), {
        email: email.trim().toLowerCase().slice(0, 200),
        role,
        createdAt: serverTimestamp(),
      }),
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `admins/${cleanUid}`);
  }
}

export async function removeAdminUser(uid: string): Promise<void> {
  try {
    await runWithAdminTokenRetry(() => deleteDoc(doc(db, 'admins', uid)));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `admins/${uid}`);
  }
}
