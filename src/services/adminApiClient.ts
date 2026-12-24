import { DEFAULT_CHAMPIONSHIP_CONFIG } from '../config/constants';
import { extractErrorMessageFromResponse, safeParseResponseJson } from '../lib/apiResponse';
import { adminAuthFetch } from '../lib/firebase';
import { publishLiveSync } from '../utils/liveSyncBus';
import { parseSseFrame, splitSseFrames } from '../utils/sseParser';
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
  SandboxTestVote,
  SiteFeedbackItem,
  SystemSelfTestReport,
  VoteRecord,
} from '../types/championship';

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

export interface AdminSystemStatus {
  dbConfigured: boolean;
  firebaseProjectId: string;
  firebaseDatabaseId: string;
  firebaseServiceAccountConfigured: boolean;
  hmacSecretConfigured: boolean;
  adminEmailsConfigured: boolean;
  envAdminEmails?: string[];
  appUrlConfigured: boolean;
  youtubeApiConfigured: boolean;
  emailProviderConfigured?: boolean;
  emailProvider?: 'resend' | 'brevo' | 'gmail' | null;
  environment: string;
  vercelRegion: string;
}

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
  dbCounts?: AdminDbCounts;
  systemStatus?: AdminSystemStatus;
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
  const rawCounts =
    data['dbCounts'] && typeof data['dbCounts'] === 'object'
      ? (data['dbCounts'] as Partial<AdminDbCounts>)
      : undefined;
  const rawSys =
    data['systemStatus'] && typeof data['systemStatus'] === 'object'
      ? (data['systemStatus'] as Partial<AdminSystemStatus>)
      : undefined;
  const partialCfg = (rawState.config || {}) as Partial<ChampionshipConfig>;
  const mergedConfig: ChampionshipConfig = {
    ...DEFAULT_CHAMPIONSHIP_CONFIG,
    ...partialCfg,
    announcement:
      partialCfg.announcement || DEFAULT_CHAMPIONSHIP_CONFIG.announcement
        ? {
            enabled: false,
            badge: '',
            title: '',
            message: '',
            ctaLabel: '',
            ctaRoute: '',
            ...DEFAULT_CHAMPIONSHIP_CONFIG.announcement,
            ...(partialCfg.announcement || {}),
          }
        : undefined,
    regulation: {
      ...DEFAULT_CHAMPIONSHIP_CONFIG.regulation,
      ...(partialCfg.regulation || {}),
    },
    partnerYoutubers: Array.isArray(partialCfg.partnerYoutubers)
      ? partialCfg.partnerYoutubers
      : DEFAULT_CHAMPIONSHIP_CONFIG.partnerYoutubers,
  };
  return {
    state: {
      config: mergedConfig,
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
    dbCounts: rawCounts
      ? {
          groups: Number(rawCounts.groups || 0),
          participants: Number(rawCounts.participants || 0),
          matchups: Number(rawCounts.matchups || 0),
          votes: Number(rawCounts.votes || 0),
          voterReceipts: Number(rawCounts.voterReceipts || 0),
          publishedResults: Number(rawCounts.publishedResults || 0),
          registrations: Number(rawCounts.registrations || 0),
          preRegistrations: Number(rawCounts.preRegistrations || 0),
          channelRegistry: Number(rawCounts.channelRegistry || 0),
          announcements: Number(rawCounts.announcements || 0),
          announcementLikes: Number(rawCounts.announcementLikes || 0),
          chatMessages: Number(rawCounts.chatMessages || 0),
          chatUsers: Number(rawCounts.chatUsers || 0),
          chatRoles: Number(rawCounts.chatRoles || 0),
          chatPunishments: Number(rawCounts.chatPunishments || 0),
          chatNameHistory: Number(rawCounts.chatNameHistory || 0),
          admins: Number(rawCounts.admins || 0),
          auditLogs: Number(rawCounts.auditLogs || 0),
        }
      : undefined,
    systemStatus: rawSys
      ? {
          dbConfigured: Boolean(rawSys.dbConfigured),
          firebaseProjectId: String(rawSys.firebaseProjectId || ''),
          firebaseDatabaseId: String(rawSys.firebaseDatabaseId || ''),
          firebaseServiceAccountConfigured: Boolean(rawSys.firebaseServiceAccountConfigured),
          hmacSecretConfigured: Boolean(rawSys.hmacSecretConfigured),
          adminEmailsConfigured: Boolean(rawSys.adminEmailsConfigured),
          envAdminEmails: Array.isArray(rawSys.envAdminEmails)
            ? rawSys.envAdminEmails.filter((e): e is string => typeof e === 'string')
            : [],
          appUrlConfigured: Boolean(rawSys.appUrlConfigured),
          emailProviderConfigured:
            typeof rawSys.emailProviderConfigured === 'boolean'
              ? rawSys.emailProviderConfigured
              : undefined,
          emailProvider:
            typeof rawSys.emailProvider === 'string' ? rawSys.emailProvider : undefined,
          youtubeApiConfigured: Boolean(rawSys.youtubeApiConfigured),
          environment: String(rawSys.environment || 'local'),
          vercelRegion: String(rawSys.vercelRegion || 'local'),
        }
      : undefined,
    actorEmail: typeof data['actorEmail'] === 'string' ? data['actorEmail'] : undefined,
    actorRole:
      data['actorRole'] === 'super_admin' || data['actorRole'] === 'admin'
        ? data['actorRole']
        : null,
  };
}

export async function fetchAdminDashboard(): Promise<AdminDashboardResponse> {
  const res = await adminAuthFetch('/api/admin');
  const { data, rawText } = await safeParseResponseJson<Record<string, unknown>>(res);
  if (!res.ok) {
    throw new AdminApiError(
      res.status,
      extractErrorMessageFromResponse(
        res.status,
        data,
        rawText,
        'Não foi possível carregar os dados administrativos.',
      ),
      data || undefined,
    );
  }
  return normalizeAdminDashboardResponse(data);
}

export async function inspectChatUser(userUuid: string): Promise<ChatUserInspectionResponse> {
  const res = await adminAuthFetch(
    `/api/admin?view=user-history&userUuid=${encodeURIComponent(userUuid)}`,
  );
  const { data, rawText } = await safeParseResponseJson<Record<string, unknown>>(res);
  if (!res.ok) {
    throw new AdminApiError(
      res.status,
      extractErrorMessageFromResponse(
        res.status,
        data,
        rawText,
        'Não foi possível consultar o histórico deste usuário.',
      ),
      data || undefined,
    );
  }
  return (data || {}) as unknown as ChatUserInspectionResponse;
}

export async function fetchVoteForensics(params?: {
  scope?: string;
  search?: string;
}): Promise<import('../types/championship').VoteForensicsReport> {
  const qs = new URLSearchParams({ view: 'vote-forensics' });
  if (params?.scope) qs.set('scope', params.scope);
  if (params?.search) qs.set('q', params.search);
  const res = await adminAuthFetch(`/api/admin?${qs.toString()}`);
  const { data, rawText } = await safeParseResponseJson<
    import('../types/championship').VoteForensicsReport
  >(res);
  if (!res.ok || !data) {
    throw new AdminApiError(
      res.status,
      extractErrorMessageFromResponse(
        res.status,
        data,
        rawText,
        'Não foi possível carregar a auditoria de IPs e correlações.',
      ),
    );
  }
  return data;
}

export async function adminAction<T = Record<string, unknown>>(
  action: string,
  payload: Record<string, unknown> = {},
): Promise<T> {
  const res = await adminAuthFetch('/api/admin', {
    method: 'POST',
    body: JSON.stringify({ action, ...payload }),
  });
  const { data, rawText } = await safeParseResponseJson<Record<string, unknown>>(res);
  if (!res.ok) {
    throw new AdminApiError(
      res.status,
      extractErrorMessageFromResponse(res.status, data, rawText, 'Falha ao executar ação'),
      data || undefined,
    );
  }
  const result = (data || {}) as T;
  const silentReadOnly =
    action === 'get-sandbox-votes' ||
    action === 'run-system-self-tests' ||
    action === 'kroma-ping' ||
    action === 'kroma-clear-errors' ||
    action === 'kroma-dq-evaluate' ||
    action === 'ai-assist';
  if (!silentReadOnly) {
    if (action === 'trigger-stage-cue' || action === 'clear-stage-cue') {
      const cue = (data as Record<string, unknown> | null)?.['liveStageCue'] as
        | import('../types/championship').LiveStageCue
        | undefined;
      if (cue) {
        publishLiveSync({ type: 'stage-cue', cue });
      }
      publishLiveSync({ type: 'state-changed', action });
    } else if (
      action.includes('chat') ||
      action.includes('announcement') ||
      action.includes('feedback') ||
      action === 'resolve-ai-queue'
    ) {
      publishLiveSync({ type: 'community-changed', action });
      if (action.includes('announcement')) {
        publishLiveSync({ type: 'state-changed', action });
      }
    } else {
      publishLiveSync({ type: 'state-changed', action });
    }
  }
  return result;
}

export async function runAdminSelfTests(): Promise<SystemSelfTestReport> {
  const res = await adminAction<{ ok: boolean; report: SystemSelfTestReport }>(
    'run-system-self-tests',
    {},
  );
  return res.report;
}

export async function fetchSandboxVotes(contestId?: string): Promise<SandboxTestVote[]> {
  const res = await adminAction<{ ok: boolean; votes: SandboxTestVote[] }>('get-sandbox-votes', {
    contestId: contestId || '',
  });
  return Array.isArray(res.votes) ? res.votes : [];
}

export async function castSandboxVote(params: {
  contestId: string;
  participantId: string;
  voterLabel?: string;
  ttlSeconds?: number;
}): Promise<{ vote: SandboxTestVote; votes: SandboxTestVote[] }> {
  const res = await adminAction<{
    ok: boolean;
    vote: SandboxTestVote;
    votes: SandboxTestVote[];
  }>('cast-sandbox-vote', {
    contestId: params.contestId,
    participantId: params.participantId,
    voterLabel: params.voterLabel || 'Admin Simulador',
    ttlSeconds: params.ttlSeconds ?? 5,
  });
  return {
    vote: res.vote,
    votes: Array.isArray(res.votes) ? res.votes : [],
  };
}

export async function deleteSandboxVote(
  voteId: string,
  contestId?: string,
): Promise<SandboxTestVote[]> {
  const res = await adminAction<{ ok: boolean; votes: SandboxTestVote[] }>(
    'delete-sandbox-vote',
    { voteId, contestId: contestId || '' },
  );
  return Array.isArray(res.votes) ? res.votes : [];
}

export async function fetchAdminFeedback(): Promise<{
  items: SiteFeedbackItem[];
  unreadCount: number;
}> {
  const res = await adminAuthFetch('/api/admin?view=feedback');
  const { data, rawText } = await safeParseResponseJson<{
    items?: SiteFeedbackItem[];
    unreadCount?: number;
  }>(res);
  if (!res.ok) {
    throw new AdminApiError(
      res.status,
      extractErrorMessageFromResponse(res.status, data, rawText, 'Falha ao carregar feedbacks.'),
    );
  }
  const items = Array.isArray(data?.items) ? data.items : [];
  return {
    items,
    unreadCount: typeof data?.unreadCount === 'number' ? data.unreadCount : items.filter((i) => !i.isRead).length,
  };
}

export async function markAdminFeedbackRead(feedbackId: string, isRead = true): Promise<void> {
  await adminAction('mark-feedback-read', { feedbackId, isRead });
}

export async function deleteAdminFeedback(feedbackId: string): Promise<void> {
  await adminAction('delete-feedback', { feedbackId });
}

export async function fetchAdminChatRoles(): Promise<ChatRole[]> {
  const res = await adminAuthFetch('/api/admin?view=chat-roles');
  const { data, rawText } = await safeParseResponseJson<{ roles?: ChatRole[] }>(res);
  if (!res.ok) {
    throw new AdminApiError(
      res.status,
      extractErrorMessageFromResponse(res.status, data, rawText, 'Falha ao carregar tags do chat.'),
    );
  }
  return Array.isArray(data?.roles) ? data.roles : [];
}

export async function fetchAdminAiStatus(): Promise<{
  configured: boolean;
  localFilterActive: boolean;
  model: string;
  fallbackModel?: string;
  pendingCount: number;
  status: 'online' | 'degraded' | 'quota_limited' | 'unconfigured';
  quotaPctDay: number;
  quotaExhausted: boolean;
  quotaWarning: boolean;
  callsToday: number;
  softDailyLimit: number;
  callsLastMinute: number;
  softMinuteLimit: number;
}> {
  const res = await adminAuthFetch('/api/admin?view=ai-status');
  const { data, rawText } = await safeParseResponseJson<{
    configured?: boolean;
    localFilterActive?: boolean;
    model?: string;
    fallbackModel?: string;
    pendingCount?: number;
    status?: 'online' | 'degraded' | 'quota_limited' | 'unconfigured';
    quotaPctDay?: number;
    quotaExhausted?: boolean;
    quotaWarning?: boolean;
    callsToday?: number;
    softDailyLimit?: number;
    callsLastMinute?: number;
    softMinuteLimit?: number;
  }>(res);
  if (!res.ok) {
    throw new AdminApiError(
      res.status,
      extractErrorMessageFromResponse(res.status, data, rawText, 'Falha ao consultar status da IA.'),
    );
  }
  return {
    configured: Boolean(data?.configured),
    localFilterActive: data?.localFilterActive !== false,
    model: data?.model || 'gemini-helium',
    fallbackModel: data?.fallbackModel || 'gemini-3.5-flash-lite',
    pendingCount: typeof data?.pendingCount === 'number' ? data.pendingCount : 0,
    status: data?.status || (data?.configured ? 'online' : 'unconfigured'),
    quotaPctDay: typeof data?.quotaPctDay === 'number' ? data.quotaPctDay : 0,
    quotaExhausted: Boolean(data?.quotaExhausted),
    quotaWarning: Boolean(data?.quotaWarning),
    callsToday: typeof data?.callsToday === 'number' ? data.callsToday : 0,
    softDailyLimit: typeof data?.softDailyLimit === 'number' ? data.softDailyLimit : 1500,
    callsLastMinute: typeof data?.callsLastMinute === 'number' ? data.callsLastMinute : 0,
    softMinuteLimit: typeof data?.softMinuteLimit === 'number' ? data.softMinuteLimit : 15,
  };
}

export async function fetchKromaHqSnapshot(): Promise<import('../types/championship').KromaHqSnapshot> {
  const res = await adminAuthFetch('/api/admin?view=kroma-hq');
  const { data, rawText } = await safeParseResponseJson<
    import('../types/championship').KromaHqSnapshot
  >(res);
  if (!res.ok) {
    throw new AdminApiError(
      res.status,
      extractErrorMessageFromResponse(res.status, data, rawText, 'Falha ao carregar o Kroma HQ.'),
    );
  }
  return data as import('../types/championship').KromaHqSnapshot;
}

export async function pingKroma(): Promise<{
  ok: boolean;
  model: string;
  elapsedMs: number;
  message: string;
}> {
  return adminAction<{ ok: boolean; model: string; elapsedMs: number; message: string }>(
    'kroma-ping',
    {},
  );
}

export async function clearKromaErrors(): Promise<{ ok: true }> {
  return adminAction<{ ok: true }>('kroma-clear-errors', {});
}

export async function fetchAdminAiQueue(): Promise<{
  items: import('../types/championship').ChatModerationQueueItem[];
  pendingCount: number;
}> {
  const res = await adminAuthFetch('/api/admin?view=ai-queue');
  const { data, rawText } = await safeParseResponseJson<{
    items?: import('../types/championship').ChatModerationQueueItem[];
    pendingCount?: number;
  }>(res);
  if (!res.ok) {
    throw new AdminApiError(
      res.status,
      extractErrorMessageFromResponse(res.status, data, rawText, 'Falha ao carregar fila de retenção IA.'),
    );
  }
  const items = Array.isArray(data?.items) ? data.items : [];
  return {
    items,
    pendingCount:
      typeof data?.pendingCount === 'number'
        ? data.pendingCount
        : items.filter((i) => i.status === 'pending').length,
  };
}

export async function resolveAdminAiQueue(params: {
  itemId: string;
  decision: 'approve' | 'reject' | 'mute';
  durationMinutes?: number;
  reason?: string;
}): Promise<{ ok: true; status: string }> {
  return adminAction<{ ok: true; status: string }>('resolve-ai-queue', params);
}

export async function askAdminAiAssistant(
  prompt: string,
  options?: {
    history?: import('../types/championship').AiConversationTurn[];
    mode?: 'fast' | 'deep';
    profile?: import('../types/championship').KromaOperatorProfile;
    signal?: AbortSignal;
  },
): Promise<import('../types/championship').AiAssistResponse> {
  const controller = new AbortController();
  const clientTimeoutMs = 28_000;
  let timedOut = false;
  const timeoutId = window.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, clientTimeoutMs);
  const onExternalAbort = () => controller.abort();
  if (options?.signal) {
    if (options.signal.aborted) {
      window.clearTimeout(timeoutId);
      throw new AdminApiError(499, 'Pergunta cancelada.');
    }
    options.signal.addEventListener('abort', onExternalAbort, { once: true });
  }

  try {
    const res = await adminAuthFetch('/api/admin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        action: 'ai-assist',
        prompt,
        history: options?.history,
        mode: options?.mode || 'fast',
        ...(options?.profile ? { profile: options.profile } : {}),
      }),
    });
    const { data, rawText } = await safeParseResponseJson<
      import('../types/championship').AiAssistResponse & { quotaExhausted?: boolean }
    >(res);
    if (!res.ok) {
      throw new AdminApiError(
        res.status,
        extractErrorMessageFromResponse(
          res.status,
          data,
          rawText,
          res.status === 429
            ? 'O limite da Kroma foi atingido agora. Confira o Kroma HQ e tente em alguns minutos.'
            : res.status === 504
              ? 'A Kroma demorou demais para responder. Tente novamente no modo Rápida.'
              : 'Falha ao consultar a Kroma.',
        ),
        data ? { quotaExhausted: Boolean(data.quotaExhausted) } : undefined,
      );
    }
    return data as import('../types/championship').AiAssistResponse;
  } catch (err) {
    if (err instanceof AdminApiError) throw err;
    if (
      options?.signal?.aborted ||
      timedOut ||
      controller.signal.aborted ||
      (err instanceof DOMException && err.name === 'AbortError')
    ) {
      if (options?.signal?.aborted) {
        throw new AdminApiError(499, 'Pergunta cancelada.');
      }
      throw new AdminApiError(
        504,
        'A Kroma atingiu o tempo limite seguro (28s). Tente novamente no modo Rápida.',
      );
    }
    throw new AdminApiError(
      0,
      err instanceof Error ? err.message : 'Sem conexão com a Kroma agora.',
    );
  } finally {
    window.clearTimeout(timeoutId);
    if (options?.signal) {
      options.signal.removeEventListener('abort', onExternalAbort);
    }
  }
}

export interface KromaClientStageEvent {
  phase: 'context' | 'thinking' | 'streaming' | 'fallback' | 'parsing';
  label: string;
  elapsedMs?: number;
}

export async function askAdminAiAssistantStream(
  prompt: string,
  options?: {
    history?: import('../types/championship').AiConversationTurn[];
    mode?: 'fast' | 'deep';
    profile?: import('../types/championship').KromaOperatorProfile;
    signal?: AbortSignal;
    onStage?: (stage: KromaClientStageEvent) => void;
    onDelta?: (deltaText: string) => void;
    onReset?: () => void;
  },
): Promise<import('../types/championship').AiAssistResponse> {
  const controller = new AbortController();
  const clientTimeoutMs = 28_500;
  let timedOut = false;
  const timeoutId = window.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, clientTimeoutMs);
  const onExternalAbort = () => controller.abort();
  if (options?.signal) {
    if (options.signal.aborted) {
      window.clearTimeout(timeoutId);
      throw new AdminApiError(499, 'Pergunta cancelada.');
    }
    options.signal.addEventListener('abort', onExternalAbort, { once: true });
  }

  try {
    const res = await adminAuthFetch('/api/admin', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream, application/json',
      },
      signal: controller.signal,
      body: JSON.stringify({
        action: 'ai-assist',
        stream: true,
        prompt,
        history: options?.history,
        mode: options?.mode || 'fast',
        ...(options?.profile ? { profile: options.profile } : {}),
      }),
    });

    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (!res.ok) {
      const { data, rawText } = await safeParseResponseJson<{ quotaExhausted?: boolean }>(res);
      throw new AdminApiError(
        res.status,
        extractErrorMessageFromResponse(
          res.status,
          data,
          rawText,
          res.status === 409
            ? 'Já existe uma pergunta em processamento. Aguarde ou interrompa antes.'
            : res.status === 429
              ? 'O limite da Kroma foi atingido agora. Confira o Kroma HQ e tente em alguns minutos.'
              : res.status === 504
                ? 'A Kroma demorou demais para responder. Tente novamente no modo Rápida.'
                : 'Falha ao consultar a Kroma.',
        ),
        data ? { quotaExhausted: Boolean(data.quotaExhausted) } : undefined,
      );
    }

    // Proxy or older runtime returned standard JSON instead of SSE
    if (!contentType.includes('text/event-stream') || !res.body) {
      const { data, rawText } =
        await safeParseResponseJson<import('../types/championship').AiAssistResponse>(res);
      if (!data) {
        throw new AdminApiError(
          res.status || 500,
          extractErrorMessageFromResponse(res.status, null, rawText, 'Resposta inválida da Kroma.'),
        );
      }
      return data;
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let finalResponse: import('../types/championship').AiAssistResponse | null = null;

    const processFrame = (rawFrame: string) => {
      const parsedFrame = parseSseFrame(rawFrame);
      if (!parsedFrame) return;
      const { event: eventName, data: joined } = parsedFrame;
      let payload: unknown;
      try {
        payload = JSON.parse(joined);
      } catch {
        console.warn('[KromaSSE] Ignored malformed event frame:', eventName);
        return;
      }

      if (eventName === 'stage' && payload && typeof payload === 'object') {
        const p = payload as KromaClientStageEvent;
        if (typeof p.label === 'string') {
          options?.onStage?.(p);
        }
      } else if (eventName === 'delta' && payload && typeof payload === 'object') {
        const p = payload as { text?: string };
        if (typeof p.text === 'string' && p.text) {
          options?.onDelta?.(p.text);
        }
      } else if (eventName === 'reset') {
        options?.onReset?.();
      } else if (eventName === 'complete' && payload && typeof payload === 'object') {
        finalResponse = payload as import('../types/championship').AiAssistResponse;
      } else if (eventName === 'error' && payload && typeof payload === 'object') {
        const p = payload as { error?: string; status?: number; quotaExhausted?: boolean };
        throw new AdminApiError(
          typeof p.status === 'number' ? p.status : 500,
          typeof p.error === 'string' && p.error
            ? p.error
            : 'Falha ao consultar a Kroma.',
          p.quotaExhausted ? { quotaExhausted: true } : undefined,
        );
      }
    };

    while (true) {
      const { value, done } = await reader.read();
      if (done) {
        buffer += decoder.decode();
        break;
      }
      buffer += decoder.decode(value, { stream: true });
      const { frames, rest } = splitSseFrames(buffer);
      buffer = rest;
      for (const frame of frames) {
        processFrame(frame);
      }
    }

    if (buffer.trim()) {
      const { frames, rest } = splitSseFrames(`${buffer}\n\n`);
      for (const frame of frames) {
        processFrame(frame);
      }
      if (rest.trim()) {
        processFrame(rest);
      }
    }

    if (!finalResponse) {
      throw new AdminApiError(
        502,
        'A conexão com a Kroma foi encerrada antes de finalizar a resposta. Tente novamente.',
      );
    }
    return finalResponse;
  } catch (err) {
    if (err instanceof AdminApiError) throw err;
    if (
      options?.signal?.aborted ||
      timedOut ||
      controller.signal.aborted ||
      (err instanceof DOMException && err.name === 'AbortError')
    ) {
      if (options?.signal?.aborted) {
        throw new AdminApiError(499, 'Pergunta cancelada.');
      }
      throw new AdminApiError(
        504,
        'A Kroma atingiu o tempo limite seguro (28s). Tente novamente no modo Rápida.',
      );
    }
    throw new AdminApiError(
      0,
      err instanceof Error ? err.message : 'Sem conexão com a Kroma agora.',
    );
  } finally {
    window.clearTimeout(timeoutId);
    if (options?.signal) {
      options.signal.removeEventListener('abort', onExternalAbort);
    }
  }
}

export async function fetchKromaDqDossier(params?: {
  scope?: string;
  participantId?: string;
}): Promise<import('../types/championship').DqDossierReport> {
  const qs = new URLSearchParams({ view: 'dq-dossier' });
  if (params?.scope) qs.set('scope', params.scope);
  if (params?.participantId) qs.set('participantId', params.participantId);
  const res = await adminAuthFetch(`/api/admin?${qs.toString()}`);
  const { data, rawText } = await safeParseResponseJson<
    import('../types/championship').DqDossierReport
  >(res);
  if (!res.ok) {
    throw new AdminApiError(
      res.status,
      extractErrorMessageFromResponse(
        res.status,
        data,
        rawText,
        'Falha ao carregar dossiê de desclassificação.',
      ),
    );
  }
  return data as import('../types/championship').DqDossierReport;
}

export async function evaluateKromaDisqualification(params: {
  scope?: string;
  participantId?: string;
  focusLabel?: string;
  notes?: string;
  profile?: import('../types/championship').KromaOperatorProfile;
  signal?: AbortSignal;
}): Promise<{
  ok: true;
  dossier: import('../types/championship').DqDossierReport;
  verdict: import('../types/championship').KromaDqVerdict;
}> {
  const controller = new AbortController();
  let timedOut = false;
  const timeoutId = window.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, 29_000);
  const onExternalAbort = () => controller.abort();
  if (params.signal) {
    if (params.signal.aborted) {
      window.clearTimeout(timeoutId);
      throw new AdminApiError(499, 'Avaliação cancelada.');
    }
    params.signal.addEventListener('abort', onExternalAbort, { once: true });
  }
  try {
    const res = await adminAuthFetch('/api/admin', {
      method: 'POST',
      signal: controller.signal,
      body: JSON.stringify({
        action: 'kroma-dq-evaluate',
        scope: params.scope || 'all',
        participantId: params.participantId || '',
        focusLabel: params.focusLabel || '',
        notes: params.notes || '',
        ...(params.profile ? { profile: params.profile } : {}),
      }),
    });
    const { data, rawText } = await safeParseResponseJson<{
      ok?: boolean;
      dossier?: import('../types/championship').DqDossierReport;
      verdict?: import('../types/championship').KromaDqVerdict;
      quotaExhausted?: boolean;
    }>(res);
    if (!res.ok) {
      throw new AdminApiError(
        res.status,
        extractErrorMessageFromResponse(
          res.status,
          data,
          rawText,
          'Falha ao consultar a Kroma para avaliar desclassificação.',
        ),
        data ? { quotaExhausted: Boolean(data.quotaExhausted) } : undefined,
      );
    }
    if (!data?.dossier || !data?.verdict) {
      throw new AdminApiError(500, 'Resposta incompleta do parecer de desclassificação.');
    }
    return {
      ok: true,
      dossier: data.dossier,
      verdict: data.verdict,
    };
  } catch (err) {
    if (err instanceof AdminApiError) throw err;
    if (
      params.signal?.aborted ||
      timedOut ||
      controller.signal.aborted ||
      (err instanceof DOMException && err.name === 'AbortError')
    ) {
      if (params.signal?.aborted) {
        throw new AdminApiError(499, 'Avaliação cancelada.');
      }
      throw new AdminApiError(
        504,
        'A análise de desclassificação atingiu o tempo limite seguro. Tente filtrar por fase ou editor.',
      );
    }
    throw new AdminApiError(
      0,
      err instanceof Error ? err.message : 'Sem conexão com a Kroma agora.',
    );
  } finally {
    window.clearTimeout(timeoutId);
    if (params.signal) {
      params.signal.removeEventListener('abort', onExternalAbort);
    }
  }
}

