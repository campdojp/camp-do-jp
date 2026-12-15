import { adminAuthFetch } from '../lib/firebase';
import type {
  AdminAuditLog,
  AdminUser,
  ChampionshipConfig,
  ChannelRegistryRecord,
  ChatNameHistoryEntry,
  ChatPunishment,
  ChatRole,
  ChatUserRecord,
  Group,
  LiveAnnouncement,
  LiveChatMessage,
  Matchup,
  Participant,
  PreRegistrationRecord,
  PublishedResult,
  RegistrationRecord,
  VoteRecord,
} from '../types/championship';

export interface AdminDashboardResponse {
  state: {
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
  actorEmail?: string;
  actorRole?: 'super_admin' | 'admin' | null;
}

export interface ChatUserInspectionResponse {
  user: ChatUserRecord | null;
  nameHistory: ChatNameHistoryEntry[];
  messages: LiveChatMessage[];
  punishments: ChatPunishment[];
}

export class AdminApiError extends Error {
  status: number;
  details?: Record<string, unknown>;

  constructor(status: number, message: string, details?: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export function normalizeAdminDashboardResponse(
  raw: Record<string, unknown> | null | undefined,
): AdminDashboardResponse {
  const data = raw && typeof raw === 'object' ? raw : {};
  const rawState =
    data['state'] && typeof data['state'] === 'object'
      ? (data['state'] as Partial<AdminDashboardResponse['state']>)
      : {};
  return {
    state: {
      config: (rawState.config || {}) as ChampionshipConfig,
      groups: Array.isArray(rawState.groups) ? rawState.groups : [],
      matchups: Array.isArray(rawState.matchups) ? rawState.matchups : [],
      participants: Array.isArray(rawState.participants) ? rawState.participants : [],
      publishedResults: Array.isArray(rawState.publishedResults) ? rawState.publishedResults : [],
      isPreviewDemo: Boolean(rawState.isPreviewDemo),
      matchupsPersisted: Boolean(rawState.matchupsPersisted),
      dbConfigured: rawState.dbConfigured !== false,
      serverTimeMs: typeof rawState.serverTimeMs === 'number' ? rawState.serverTimeMs : 0,
    },
    votesByContest:
      data['votesByContest'] && typeof data['votesByContest'] === 'object'
        ? (data['votesByContest'] as Record<string, Record<string, number>>)
        : {},
    totalVotesByContest:
      data['totalVotesByContest'] && typeof data['totalVotesByContest'] === 'object'
        ? (data['totalVotesByContest'] as Record<string, number>)
        : {},
    recentVotes: Array.isArray(data['recentVotes']) ? (data['recentVotes'] as VoteRecord[]) : [],
    registrations: Array.isArray(data['registrations'])
      ? (data['registrations'] as RegistrationRecord[])
      : [],
    preRegistrations: Array.isArray(data['preRegistrations'])
      ? (data['preRegistrations'] as PreRegistrationRecord[])
      : [],
    channelRegistry: Array.isArray(data['channelRegistry'])
      ? (data['channelRegistry'] as ChannelRegistryRecord[])
      : [],
    announcements: Array.isArray(data['announcements'])
      ? (data['announcements'] as LiveAnnouncement[])
      : [],
    chatMessages: Array.isArray(data['chatMessages'])
      ? (data['chatMessages'] as LiveChatMessage[])
      : [],
    chatRoles: Array.isArray(data['chatRoles']) ? (data['chatRoles'] as ChatRole[]) : [],
    chatUsers: Array.isArray(data['chatUsers']) ? (data['chatUsers'] as ChatUserRecord[]) : [],
    chatPunishments: Array.isArray(data['chatPunishments'])
      ? (data['chatPunishments'] as ChatPunishment[])
      : [],
    admins: Array.isArray(data['admins']) ? (data['admins'] as AdminUser[]) : [],
    auditLogs: Array.isArray(data['auditLogs']) ? (data['auditLogs'] as AdminAuditLog[]) : [],
    actorEmail: typeof data['actorEmail'] === 'string' ? data['actorEmail'] : undefined,
    actorRole:
      data['actorRole'] === 'super_admin' || data['actorRole'] === 'admin'
        ? data['actorRole']
        : null,
  };
}

export async function fetchAdminDashboard(): Promise<AdminDashboardResponse> {
  const res = await adminAuthFetch('/api/admin');
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new AdminApiError(
      res.status,
      String(data['error'] || 'Não foi possível carregar os dados administrativos.'),
      data,
    );
  }
  return normalizeAdminDashboardResponse(data);
}

export async function inspectChatUser(userUuid: string): Promise<ChatUserInspectionResponse> {
  const res = await adminAuthFetch(
    `/api/admin?view=user-history&userUuid=${encodeURIComponent(userUuid)}`,
  );
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new AdminApiError(
      res.status,
      String(data['error'] || 'Não foi possível consultar o histórico deste usuário.'),
      data,
    );
  }
  return data as unknown as ChatUserInspectionResponse;
}

export async function adminAction<T = Record<string, unknown>>(
  action: string,
  payload: Record<string, unknown> = {},
): Promise<T> {
  const res = await adminAuthFetch('/api/admin', {
    method: 'POST',
    body: JSON.stringify({ action, ...payload }),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new AdminApiError(
      res.status,
      String(data['error'] || `Falha ao executar ação (${res.status}).`),
      data,
    );
  }
  return data as T;
}
