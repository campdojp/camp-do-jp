import { parseApiJson } from '../lib/apiResponse';
import { auth } from '../lib/firebase';
import { adminAction } from './adminApiClient';
import {
  getCachedVisitorUuidSync,
  getDeviceVoterIdSync,
  getVisitorIdentityHeaders,
  updateCachedVisitorTokens,
} from './votingService';
import type {
  BeatSyncLeaderboardEntry,
  ChampionshipConfig,
  ChatPunishment,
  ChatRoleBadge,
  ChatRolePermissions,
  LiveAnnouncement,
  LiveChatMessage,
} from '../types/championship';

const CHAT_CHANNEL_STORAGE_KEY = 'campjp_chat_channel_v1';
const CHAT_LAST_SENT_STORAGE_KEY = 'campjp_chat_last_sent_v1';
const LIKED_ANN_CACHE_KEY = 'campjp_liked_announcements_v1';

export interface LocalChatChannelProfile {
  channelName: string;
  channelUrl?: string;
}

export interface CommunityFeedSnapshot {
  announcements: LiveAnnouncement[];
  closedAnnouncements: LiveAnnouncement[];
  chatMessages: LiveChatMessage[];
  likedAnnouncementIds: string[];
  chatSettings: {
    liveChatEnabled: boolean;
    liveChatOpen: boolean;
    liveChatLocked: boolean;
    liveChatSlowModeSeconds: number;
  };
  userStatus: {
    userUuid: string;
    currentName: string;
    roles: ChatRoleBadge[];
    permissions: ChatRolePermissions;
    activeMute: ChatPunishment | null;
    activeBan: ChatPunishment | null;
  } | null;
  visitorUuid: string;
  dbConfigured: boolean;
  serverTimeMs: number;
}

export function getSavedChatChannelProfile(): LocalChatChannelProfile {
  try {
    const raw = window.localStorage.getItem(CHAT_CHANNEL_STORAGE_KEY);
    if (!raw) return { channelName: '', channelUrl: '' };
    const parsed = JSON.parse(raw) as Partial<LocalChatChannelProfile>;
    return {
      channelName: typeof parsed.channelName === 'string' ? parsed.channelName.slice(0, 50) : '',
      channelUrl: typeof parsed.channelUrl === 'string' ? parsed.channelUrl.slice(0, 500) : '',
    };
  } catch {
    return { channelName: '', channelUrl: '' };
  }
}

export function saveChatChannelProfile(profile: LocalChatChannelProfile): void {
  try {
    window.localStorage.setItem(
      CHAT_CHANNEL_STORAGE_KEY,
      JSON.stringify({
        channelName: profile.channelName.trim().slice(0, 50),
        channelUrl: (profile.channelUrl || '').trim().slice(0, 500),
      }),
    );
  } catch {
    // Ignore storage errors
  }
}

export function getChatSlowModeRemainingSec(slowModeSeconds: number): number {
  const limitSec = Math.max(0, Math.floor(slowModeSeconds || 0));
  if (limitSec <= 0) return 0;
  try {
    const raw = window.localStorage.getItem(CHAT_LAST_SENT_STORAGE_KEY);
    if (!raw) return 0;
    const lastMs = Number(raw);
    if (!Number.isFinite(lastMs) || lastMs <= 0) return 0;
    const elapsedSec = (Date.now() - lastMs) / 1000;
    const remaining = Math.ceil(limitSec - elapsedSec);
    return remaining > 0 ? remaining : 0;
  } catch {
    return 0;
  }
}

function recordChatSentTimestamp(): void {
  try {
    window.localStorage.setItem(CHAT_LAST_SENT_STORAGE_KEY, String(Date.now()));
  } catch {
    // Ignore storage errors
  }
}

export function getCachedLikedAnnouncementIds(): Set<string> {
  try {
    const raw = window.localStorage.getItem(LIKED_ANN_CACHE_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw) as unknown;
    if (!Array.isArray(arr)) return new Set();
    return new Set(arr.filter((v): v is string => typeof v === 'string'));
  } catch {
    return new Set();
  }
}

function saveCachedLikedSet(ids: Set<string>): void {
  try {
    window.localStorage.setItem(LIKED_ANN_CACHE_KEY, JSON.stringify(Array.from(ids).slice(-150)));
  } catch {
    // Ignore storage errors
  }
}

// =====================================================================
// Shared Adaptive Poller (Vercel Serverless friendly, zero Firestore)
// =====================================================================

let latestSnapshot: CommunityFeedSnapshot = {
  announcements: [],
  closedAnnouncements: [],
  chatMessages: [],
  likedAnnouncementIds: Array.from(getCachedLikedAnnouncementIds()),
  chatSettings: {
    liveChatEnabled: true,
    liveChatOpen: true,
    liveChatLocked: false,
    liveChatSlowModeSeconds: 10,
  },
  userStatus: null,
  visitorUuid: getCachedVisitorUuidSync() || '',
  dbConfigured: true,
  serverTimeMs: Date.now(),
};

const feedListeners = new Set<(snap: CommunityFeedSnapshot) => void>();
const feedErrorListeners = new Set<(err: Error) => void>();
let pollTimer: number | null = null;
let inFlightFetch: Promise<void> | null = null;
let visibilityBound = false;
let lastMutationSeq = 0;
let pendingOptimisticMessages: LiveChatMessage[] = [];
const recentlyDeletedIds = new Set<string>();

function emitFeedSnapshot() {
  for (const listener of feedListeners) {
    listener(latestSnapshot);
  }
}

function mergeChatMessages(serverMsgs: LiveChatMessage[], fetchStartSeq: number): LiveChatMessage[] {
  const filteredServer = serverMsgs.filter((m) => !recentlyDeletedIds.has(m.id));
  const serverIds = new Set(filteredServer.map((m) => m.id));
  const merged = [...filteredServer];

  // If a send/delete completed while this GET request was in-flight, keep newly confirmed messages
  // until the next poll picks them up so the message never disappears briefly.
  if (fetchStartSeq !== lastMutationSeq) {
    for (const localMsg of latestSnapshot.chatMessages) {
      if (
        !localMsg.id.startsWith('opt_') &&
        !recentlyDeletedIds.has(localMsg.id) &&
        !serverIds.has(localMsg.id)
      ) {
        merged.push(localMsg);
        serverIds.add(localMsg.id);
      }
    }
  }

  for (const optMsg of pendingOptimisticMessages) {
    if (!serverIds.has(optMsg.id)) {
      merged.push(optMsg);
    }
  }

  return merged.slice(-80);
}

function scheduleNextPoll() {
  if (pollTimer !== null) {
    window.clearTimeout(pollTimer);
    pollTimer = null;
  }
  if (feedListeners.size === 0) return;
  const intervalMs =
    typeof document !== 'undefined' && document.visibilityState === 'hidden' ? 10000 : 1200;
  pollTimer = window.setTimeout(() => {
    void refreshCommunityFeedNow().finally(scheduleNextPoll);
  }, intervalMs);
}

function handleVisibilityChange() {
  if (feedListeners.size === 0) return;
  if (document.visibilityState === 'visible') {
    void refreshCommunityFeedNow().finally(scheduleNextPoll);
  } else {
    scheduleNextPoll();
  }
}

function ensurePollerActive() {
  if (typeof window === 'undefined') return;
  if (!visibilityBound && typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', handleVisibilityChange);
    visibilityBound = true;
  }
  if (pollTimer === null && !inFlightFetch) {
    void refreshCommunityFeedNow().finally(scheduleNextPoll);
  }
}

function cleanupPollerIfIdle() {
  if (feedListeners.size > 0) return;
  if (pollTimer !== null) {
    window.clearTimeout(pollTimer);
    pollTimer = null;
  }
}

export function getCommunitySnapshot(): CommunityFeedSnapshot {
  return latestSnapshot;
}

export async function refreshCommunityFeedNow(): Promise<CommunityFeedSnapshot> {
  if (inFlightFetch) {
    await inFlightFetch;
    return latestSnapshot;
  }

  inFlightFetch = (async () => {
    const fetchStartSeq = lastMutationSeq;
    try {
      const res = await fetch('/api/community?includeClosed=1', {
        method: 'GET',
        credentials: 'include',
        cache: 'no-store',
        headers: getVisitorIdentityHeaders(),
      });
      const raw = await parseApiJson<{
        announcements?: LiveAnnouncement[];
        chatMessages?: LiveChatMessage[];
        likedAnnouncementIds?: string[];
        chatSettings?: CommunityFeedSnapshot['chatSettings'];
        userStatus?: CommunityFeedSnapshot['userStatus'];
        visitorUuid?: string;
        uuidToken?: string;
        dbConfigured?: boolean;
        serverTimeMs?: number;
      }>(res, 'Falha ao atualizar comunidade ao vivo.');

      if (raw.visitorUuid || raw.uuidToken) {
        updateCachedVisitorTokens({
          userUuid: raw.visitorUuid,
          uuidToken: raw.uuidToken,
        });
      }

      const allAnns = Array.isArray(raw.announcements) ? raw.announcements : [];
      const activeAnns = allAnns.filter((a) => a.status !== 'closed');
      const closedAnns = allAnns.filter((a) => a.status === 'closed');

      const likedIds = Array.isArray(raw.likedAnnouncementIds)
        ? raw.likedAnnouncementIds
        : latestSnapshot.likedAnnouncementIds;
      saveCachedLikedSet(new Set(likedIds));

      const rawMessages = Array.isArray(raw.chatMessages) ? raw.chatMessages : [];

      latestSnapshot = {
        announcements: activeAnns,
        closedAnnouncements: closedAnns,
        chatMessages: mergeChatMessages(rawMessages, fetchStartSeq),
        likedAnnouncementIds: likedIds,
        chatSettings: raw.chatSettings || latestSnapshot.chatSettings,
        userStatus: raw.userStatus || null,
        visitorUuid: raw.visitorUuid || latestSnapshot.visitorUuid || getCachedVisitorUuidSync(),
        dbConfigured: raw.dbConfigured !== false,
        serverTimeMs: typeof raw.serverTimeMs === 'number' ? raw.serverTimeMs : Date.now(),
      };

      emitFeedSnapshot();
    } catch (err) {
      const error = err instanceof Error ? err : new Error('Erro de conexão com a comunidade ao vivo.');
      for (const errListener of feedErrorListeners) {
        errListener(error);
      }
    } finally {
      inFlightFetch = null;
    }
  })();

  await inFlightFetch;
  return latestSnapshot;
}

export function subscribeCommunityFeed(
  onData: (snapshot: CommunityFeedSnapshot) => void,
  onError?: (error: Error) => void,
): () => void {
  feedListeners.add(onData);
  if (onError) feedErrorListeners.add(onError);
  onData(latestSnapshot);
  ensurePollerActive();

  return () => {
    feedListeners.delete(onData);
    if (onError) feedErrorListeners.delete(onError);
    cleanupPollerIfIdle();
  };
}

export function subscribeLiveAnnouncements(
  onData: (items: LiveAnnouncement[]) => void,
  onError?: (error: Error) => void,
): () => void {
  return subscribeCommunityFeed(
    (snap) => onData([...snap.announcements, ...snap.closedAnnouncements]),
    onError,
  );
}

export function subscribeLiveChatMessages(
  onData: (messages: LiveChatMessage[]) => void,
  onError?: (error: Error) => void,
): () => void {
  return subscribeCommunityFeed((snap) => onData(snap.chatMessages), onError);
}

export async function verifyLikedAnnouncementIds(
  _announcementIds: string[],
): Promise<Set<string>> {
  const snap = await refreshCommunityFeedNow();
  return new Set(snap.likedAnnouncementIds);
}

export async function likeLiveAnnouncement(
  announcementId: string,
): Promise<{ liked: boolean; likesCount: number }> {
  const cleanId = announcementId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  if (!cleanId) throw new Error('Anúncio inválido.');

  const res = await fetch('/api/community', {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...getVisitorIdentityHeaders(),
    },
    body: JSON.stringify({
      action: 'toggle-like',
      announcementId: cleanId,
    }),
  });
  const data = await parseApiJson<{
    ok?: boolean;
    liked?: boolean;
    likesCount?: number;
    error?: string;
  }>(res, 'Não foi possível registrar sua curtida.');

  void refreshCommunityFeedNow();
  return {
    liked: Boolean(data.liked),
    likesCount: Number(data.likesCount ?? 0),
  };
}

export async function sendLiveChatMessage(params: {
  channelName: string;
  channelUrl?: string;
  avatarUrl?: string;
  message: string;
  isAdmin: boolean;
  config: ChampionshipConfig;
}): Promise<void> {
  const cleanChannel = params.channelName.trim().slice(0, 48);
  if (cleanChannel.length < 2) {
    throw new Error('Informe o nome do seu canal (mínimo 2 caracteres) para falar no chat.');
  }
  const cleanMessage = params.message.trim().slice(0, 280);
  if (!cleanMessage) {
    throw new Error('Escreva uma mensagem antes de enviar.');
  }

  saveChatChannelProfile({ channelName: cleanChannel, channelUrl: params.channelUrl });

  const tempId = `opt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const deviceId = getDeviceVoterIdSync();
  const optimisticMessage: LiveChatMessage = {
    id: tempId,
    userUuid: latestSnapshot.visitorUuid || getCachedVisitorUuidSync() || undefined,
    channelName: cleanChannel,
    channelUrl: params.channelUrl || '',
    avatarUrl: params.avatarUrl || '',
    message: cleanMessage,
    senderDeviceId: deviceId,
    isAdminBadge: params.isAdmin,
    roles: latestSnapshot.userStatus?.roles || [],
    createdAt: new Date().toISOString(),
  };

  lastMutationSeq += 1;
  pendingOptimisticMessages = [...pendingOptimisticMessages, optimisticMessage];
  latestSnapshot = {
    ...latestSnapshot,
    chatMessages: [...latestSnapshot.chatMessages, optimisticMessage].slice(-80),
  };
  emitFeedSnapshot();

  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...getVisitorIdentityHeaders(),
    };

    if (auth.currentUser) {
      const idToken = await auth.currentUser.getIdToken().catch(() => null);
      if (idToken) {
        headers['Authorization'] = `Bearer ${idToken}`;
      }
    }

    const res = await fetch('/api/community', {
      method: 'POST',
      credentials: 'include',
      headers,
      body: JSON.stringify({
        action: 'send-message',
        channelName: cleanChannel,
        channelUrl: params.channelUrl || '',
        avatarUrl: params.avatarUrl || '',
        message: cleanMessage,
        fallbackDeviceId: deviceId,
      }),
    });
    const data = await parseApiJson<{
      ok?: boolean;
      message?: LiveChatMessage;
      visitorUuid?: string;
      error?: string;
    }>(res, 'Não foi possível enviar a mensagem no chat.');

    if (data.visitorUuid) {
      updateCachedVisitorTokens({ userUuid: data.visitorUuid });
    }
    if (!params.isAdmin) {
      recordChatSentTimestamp();
    }

    pendingOptimisticMessages = pendingOptimisticMessages.filter((m) => m.id !== tempId);
    const confirmedMsg = data.message;
    lastMutationSeq += 1;

    if (confirmedMsg && confirmedMsg.id) {
      const alreadyHasConfirmed = latestSnapshot.chatMessages.some((m) => m.id === confirmedMsg.id);
      const nextMessages = alreadyHasConfirmed
        ? latestSnapshot.chatMessages.filter((m) => m.id !== tempId)
        : latestSnapshot.chatMessages.map((m) => (m.id === tempId ? confirmedMsg : m));
      if (!alreadyHasConfirmed && !nextMessages.some((m) => m.id === confirmedMsg.id)) {
        nextMessages.push(confirmedMsg);
      }
      latestSnapshot = {
        ...latestSnapshot,
        visitorUuid: data.visitorUuid || latestSnapshot.visitorUuid,
        chatMessages: nextMessages.slice(-80),
      };
    } else {
      latestSnapshot = {
        ...latestSnapshot,
        visitorUuid: data.visitorUuid || latestSnapshot.visitorUuid,
      };
    }
    emitFeedSnapshot();
    scheduleNextPoll();
  } catch (err) {
    pendingOptimisticMessages = pendingOptimisticMessages.filter((m) => m.id !== tempId);
    lastMutationSeq += 1;
    latestSnapshot = {
      ...latestSnapshot,
      chatMessages: latestSnapshot.chatMessages.filter((m) => m.id !== tempId),
    };
    emitFeedSnapshot();
    throw err;
  }
}

export async function createLiveAnnouncement(input: {
  badge: string;
  title: string;
  message: string;
  ctaLabel?: string;
  ctaRoute?: string;
  pinned?: boolean;
  expiresAt?: string;
  authorName?: string;
}): Promise<string> {
  const res = await adminAction<{ ok: boolean; id: string }>('create-announcement', input);
  void refreshCommunityFeedNow();
  return res.id;
}

export async function updateLiveAnnouncement(input: {
  announcementId: string;
  badge: string;
  title: string;
  message: string;
  ctaLabel?: string;
  ctaRoute?: string;
  pinned?: boolean;
  expiresAt?: string;
}): Promise<void> {
  await adminAction('update-announcement', input);
  void refreshCommunityFeedNow();
}

export async function closeLiveAnnouncement(announcementId: string): Promise<void> {
  await adminAction('close-announcement', { announcementId });
  void refreshCommunityFeedNow();
}

export async function reopenLiveAnnouncement(announcementId: string): Promise<void> {
  await adminAction('reopen-announcement', { announcementId });
  void refreshCommunityFeedNow();
}

export async function togglePinLiveAnnouncement(
  item: LiveAnnouncement,
  pinned: boolean,
): Promise<void> {
  await adminAction('toggle-pin-announcement', { announcementId: item.id, pinned });
  void refreshCommunityFeedNow();
}

export async function deleteLiveAnnouncement(announcementId: string): Promise<void> {
  await adminAction('delete-announcement', { announcementId });
  void refreshCommunityFeedNow();
}

export async function deleteLiveChatMessage(messageId: string, hardDelete = false): Promise<void> {
  recentlyDeletedIds.add(messageId);
  window.setTimeout(() => recentlyDeletedIds.delete(messageId), 15000);
  lastMutationSeq += 1;
  latestSnapshot = {
    ...latestSnapshot,
    chatMessages: latestSnapshot.chatMessages.filter((m) => m.id !== messageId),
  };
  emitFeedSnapshot();

  try {
    await adminAction('delete-chat-message', { messageId, hardDelete });
    scheduleNextPoll();
  } catch (err) {
    recentlyDeletedIds.delete(messageId);
    void refreshCommunityFeedNow();
    throw err;
  }
}

export async function clearAllLiveChatMessages(): Promise<number> {
  lastMutationSeq += 1;
  latestSnapshot = {
    ...latestSnapshot,
    chatMessages: [],
  };
  emitFeedSnapshot();
  const res = await adminAction<{ ok: boolean; count?: number }>('clear-all-chat-messages', {});
  void refreshCommunityFeedNow();
  return res.count || 0;
}

export async function fetchSyncLeaderboard(limit = 15): Promise<BeatSyncLeaderboardEntry[]> {
  const res = await fetch(`/api/community?view=sync-leaderboard&limit=${encodeURIComponent(limit)}`, {
    method: 'GET',
    credentials: 'include',
    cache: 'no-store',
    headers: getVisitorIdentityHeaders(),
  });
  const data = await parseApiJson<{ leaderboard?: BeatSyncLeaderboardEntry[] }>(
    res,
    'Não foi possível carregar o ranking do Beat-Sync.',
  );
  return Array.isArray(data.leaderboard) ? data.leaderboard : [];
}

export async function submitSyncScore(input: {
  playerName: string;
  score: number;
  maxCombo: number;
  accuracyPct: number;
  difficulty: 'normal' | 'pro' | 'insane';
}): Promise<{ entry: BeatSyncLeaderboardEntry; leaderboard: BeatSyncLeaderboardEntry[] }> {
  const res = await fetch('/api/community', {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...getVisitorIdentityHeaders(),
    },
    body: JSON.stringify({
      action: 'submit-sync-score',
      ...input,
    }),
  });
  const data = await parseApiJson<{
    entry: BeatSyncLeaderboardEntry;
    leaderboard: BeatSyncLeaderboardEntry[];
  }>(res, 'Não foi possível enviar sua pontuação.');
  return {
    entry: data.entry,
    leaderboard: Array.isArray(data.leaderboard) ? data.leaderboard : [],
  };
}

