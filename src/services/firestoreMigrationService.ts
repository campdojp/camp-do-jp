import { extractErrorMessageFromResponse, safeParseResponseJson } from '../lib/apiResponse';
import { adminAuthFetch, auth, getMigrationFirestoreDb } from '../lib/firebase';
import type { MigrationReport } from '../types/championship';
import { adminAction } from './adminApiClient';

enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: Array<{
      providerId?: string | null;
      email?: string | null;
    }>;
  };
}

function buildFirestoreErrorInfo(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): FirestoreErrorInfo {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  return errInfo;
}

export interface FirestoreParticipantPreview {
  id: string;
  name: string;
  channelName: string;
  channelUrl: string;
  groupId: string;
  slotOrder: number;
  editTitle: string;
  youtubeUrl: string;
  avatarUrl: string;
  isDemo: boolean;
  votes: number;
}

export interface FirestoreRegistrationPreview {
  id: string;
  name: string;
  channelUrl: string;
  channelHandle: string;
  status: string;
  assignedGroupId: string;
  createdAt: string;
}

export interface FirestoreSnapshotSummary {
  exportedAt: string;
  counts: {
    hasConfig: boolean;
    groups: number;
    matchups: number;
    participants: number;
    votes: number;
    voterReceipts: number;
    publishedResults: number;
    registrations: number;
    preRegistrations: number;
    channelRegistry: number;
    liveAnnouncements: number;
    liveAnnouncementLikes: number;
    liveChatMessages: number;
    chatRoles: number;
    chatUsers: number;
    chatPunishments: number;
    chatBans: number;
    chatMutes: number;
    chatNameHistory: number;
    chatUserRoles: number;
    admins: number;
  };
  collectionErrors: Array<{ collection: string; message: string }>;
  groupVoteTotals: Array<{ groupId: string; votes: number }>;
  participantsPreview: FirestoreParticipantPreview[];
  registrationsPreview: FirestoreRegistrationPreview[];
  snapshot: Record<string, unknown>;
}

function serializeFirestoreValue(val: unknown): unknown {
  if (val === null || val === undefined) return val;
  if (typeof val === 'object') {
    if ('toDate' in val && typeof (val as { toDate: () => Date }).toDate === 'function') {
      try {
        return (val as { toDate: () => Date }).toDate().toISOString();
      } catch {
        return new Date().toISOString();
      }
    }
    if (Array.isArray(val)) {
      return val.map(serializeFirestoreValue);
    }
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      out[k] = serializeFirestoreValue(v);
    }
    return out;
  }
  return val;
}

export async function exportFirestoreSnapshot(): Promise<FirestoreSnapshotSummary> {
  // Ensure fresh admin Firebase Auth token and validate admin session server-side first
  const firestoreDb = await getMigrationFirestoreDb();
  const verifyRes = await adminAuthFetch('/api/admin/verify');
  const { data: verifyData, rawText: verifyRaw } = await safeParseResponseJson<{
    authorized?: boolean;
    error?: string;
  }>(verifyRes);
  if (!verifyRes.ok || !verifyData?.authorized) {
    throw new Error(
      extractErrorMessageFromResponse(
        verifyRes.status,
        verifyData,
        verifyRaw,
        'Sua sessão administrativa não está autorizada para ler dados protegidos do Firestore.',
      ),
    );
  }

  const { collection, doc, getDoc, getDocs } = await import('firebase/firestore');

  const collectionErrors: Array<{ collection: string; message: string }> = [];

  const readCollection = async (name: string): Promise<Array<Record<string, unknown>>> => {
    try {
      const snap = await getDocs(collection(firestoreDb, name));
      return snap.docs.map((d) => ({
        id: d.id,
        ...(serializeFirestoreValue(d.data()) as Record<string, unknown>),
      }));
    } catch (err) {
      const info = buildFirestoreErrorInfo(err, OperationType.LIST, name);
      collectionErrors.push({
        collection: name,
        message: info.error || 'Erro ao ler coleção.',
      });
      return [];
    }
  };

  let configObj: Record<string, unknown> | null = null;
  try {
    const configSnap = await getDoc(doc(firestoreDb, 'championshipConfig', 'main'));
    configObj = configSnap.exists()
      ? (serializeFirestoreValue({ id: configSnap.id, ...configSnap.data() }) as Record<string, unknown>)
      : null;
  } catch (err) {
    const info = buildFirestoreErrorInfo(err, OperationType.GET, 'championshipConfig/main');
    collectionErrors.push({
      collection: 'championshipConfig',
      message: info.error || 'Erro ao ler configurações.',
    });
  }

  const [
    groups,
    matchups,
    participants,
    votes,
    voterReceipts,
    publishedResults,
    registrations,
    preRegistrations,
    channelRegistry,
    liveAnnouncements,
    liveAnnouncementLikes,
    liveChatMessages,
    chatRoles,
    chatUserRoles,
    chatMutes,
    chatBans,
    chatPunishments,
    chatUsers,
    chatNameHistory,
    admins,
  ] = await Promise.all([
    readCollection('groups'),
    readCollection('matchups'),
    readCollection('participants'),
    readCollection('votes'),
    readCollection('voterReceipts'),
    readCollection('publishedResults'),
    readCollection('registrations'),
    readCollection('preRegistrations'),
    readCollection('channelRegistry'),
    readCollection('liveAnnouncements'),
    readCollection('liveAnnouncementLikes'),
    readCollection('liveChatMessages'),
    readCollection('chatRoles'),
    readCollection('chatUserRoles'),
    readCollection('chatMutes'),
    readCollection('chatBans'),
    readCollection('chatPunishments'),
    readCollection('chatUsers'),
    readCollection('chatNameHistory'),
    readCollection('admins'),
  ]);

  const groupVoteCount = new Map<string, number>();
  const participantVoteCount = new Map<string, number>();
  for (const v of votes) {
    const gid = String(v['groupId'] || '').trim();
    const pid = String(v['participantId'] || '').trim();
    if (gid) {
      groupVoteCount.set(gid, (groupVoteCount.get(gid) || 0) + 1);
    }
    if (pid) {
      participantVoteCount.set(pid, (participantVoteCount.get(pid) || 0) + 1);
    }
  }

  const groupVoteTotals = Array.from(groupVoteCount.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([groupId, count]) => ({ groupId, votes: count }));

  const participantsPreview: FirestoreParticipantPreview[] = participants
    .map((p) => {
      const id = String(p['id'] || '');
      return {
        id,
        name: String(p['name'] || 'Sem nome'),
        channelName: String(p['channelName'] || p['name'] || ''),
        channelUrl: String(p['channelUrl'] || ''),
        groupId: String(p['groupId'] || ''),
        slotOrder: Number(p['slotOrder'] || 0),
        editTitle: String(p['editTitle'] || ''),
        youtubeUrl: String(p['youtubeUrl'] || ''),
        avatarUrl: String(p['avatarUrl'] || ''),
        isDemo: Boolean(p['isDemo']),
        votes: participantVoteCount.get(id) || 0,
      };
    })
    .sort(
      (a, b) =>
        a.groupId.localeCompare(b.groupId) ||
        a.slotOrder - b.slotOrder ||
        b.votes - a.votes,
    );

  const registrationsPreview: FirestoreRegistrationPreview[] = registrations
    .map((r) => ({
      id: String(r['id'] || ''),
      name: String(r['name'] || 'Sem nome'),
      channelUrl: String(r['channelUrl'] || ''),
      channelHandle: String(r['channelHandle'] || ''),
      status: String(r['status'] || 'pending'),
      assignedGroupId: String(r['assignedGroupId'] || ''),
      createdAt: String(r['createdAt'] || ''),
    }))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const snapshot: Record<string, unknown> = {
    config: configObj,
    groups,
    matchups,
    participants,
    votes,
    voterReceipts,
    publishedResults,
    registrations,
    preRegistrations,
    channelRegistry,
    liveAnnouncements,
    liveAnnouncementLikes,
    liveChatMessages,
    chatRoles,
    chatUserRoles,
    chatMutes,
    chatBans,
    chatPunishments,
    chatUsers,
    chatNameHistory,
    admins,
    collectionErrors,
  };

  return {
    exportedAt: new Date().toISOString(),
    counts: {
      hasConfig: Boolean(configObj),
      groups: groups.length,
      matchups: matchups.length,
      participants: participants.length,
      votes: votes.length,
      voterReceipts: voterReceipts.length,
      publishedResults: publishedResults.length,
      registrations: registrations.length,
      preRegistrations: preRegistrations.length,
      channelRegistry: channelRegistry.length,
      liveAnnouncements: liveAnnouncements.length,
      liveAnnouncementLikes: liveAnnouncementLikes.length,
      liveChatMessages: liveChatMessages.length,
      chatRoles: chatRoles.length,
      chatUsers: chatUsers.length,
      chatPunishments: chatPunishments.length,
      chatBans: chatBans.length,
      chatMutes: chatMutes.length,
      chatNameHistory: chatNameHistory.length,
      chatUserRoles: chatUserRoles.length,
      admins: admins.length,
    },
    collectionErrors,
    groupVoteTotals,
    participantsPreview,
    registrationsPreview,
    snapshot,
  };
}

export function downloadJsonBackup(filenamePrefix: string, data: unknown): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${filenamePrefix}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export async function runFirestoreMigrationToPostgres(
  snapshot: Record<string, unknown>,
): Promise<MigrationReport> {
  const res = await adminAction<{ ok: boolean; report: MigrationReport }>('migrate-firestore', {
    snapshot,
  });
  return res.report;
}

export async function exportPostgresBackup(): Promise<Record<string, unknown>> {
  const res = await adminAction<{ ok: boolean; backup: Record<string, unknown> }>('export-backup');
  return res.backup;
}
