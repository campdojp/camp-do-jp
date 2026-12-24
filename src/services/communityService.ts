import { parseApiJson } from '../lib/apiResponse';
import { auth } from '../lib/firebase';
import { adminAction } from './adminApiClient';
import { subscribeLiveSync } from '../utils/liveSyncBus';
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
  hasFullSync: boolean;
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
  hasFullSync: false,
};

const feedListeners = new Set<(snap: CommunityFeedSnapshot) => void>();
const feedErrorListeners = new Set<(err: Error) => void>();
let pollTimer: number | null = null;
let inFlightFetch: Promise<void> | null = null;
let visibilityBound = false;
let lastMutationSeq = 0;
let pendingOptimisticMessages: LiveChatMessage[] = [];
const recentlyDeletedIds = new Set<string>();
const pendingLikeOverrides = new Map<string, { liked: boolean; likesCount: number; expiresAt: number }>();
const inFlightLikeIds = new Set<string>();
let pollTickCounter = 0;
let cachedTokenInfo: { uid: string; token: string; fetchedAt: number } | null = null;
let broadcastChannel: BroadcastChannel | null = null;

function ensureBroadcastChannel(): BroadcastChannel | null {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') return null;
  if (broadcastChannel) return broadcastChannel;
  try {
    broadcastChannel = new BroadcastChannel('campjp_live_chat_v1');
    broadcastChannel.onmessage = (event) => {
      const data = event.data as
        | { type?: string; message?: LiveChatMessage; deletedId?: string }
        | undefined;
      if (!data || !data.type) return;
      if (data.type === 'new_message' && data.message?.id) {
        const msg = data.message;
        if (recentlyDeletedIds.has(msg.id)) return;
        if (latestSnapshot.chatMessages.some((m) => m.id === msg.id)) return;
        lastMutationSeq += 1;
        latestSnapshot = {
          ...latestSnapshot,
          chatMessages: [...latestSnapshot.chatMessages, msg].slice(-80),
        };
        emitFeedSnapshot();
      } else if (data.type === 'delete_message' && data.deletedId) {
        recentlyDeletedIds.add(data.deletedId);
        lastMutationSeq += 1;
        latestSnapshot = {
          ...latestSnapshot,
          chatMessages: latestSnapshot.chatMessages.filter((m) => m.id !== data.deletedId),
        };
        emitFeedSnapshot();
      } else if (data.type === 'clear_all') {
        lastMutationSeq += 1;
        latestSnapshot = { ...latestSnapshot, chatMessages: [] };
        emitFeedSnapshot();
      }
    };
  } catch {
    broadcastChannel = null;
  }
  return broadcastChannel;
}

async function resolveFastAdminToken(): Promise<string | null> {
  const user = auth.currentUser;
  if (!user) return null;
  const now = Date.now();
  if (cachedTokenInfo && cachedTokenInfo.uid === user.uid && now - cachedTokenInfo.fetchedAt < 240_000) {
    return cachedTokenInfo.token;
  }
  const token = await user.getIdToken(false).catch(() => null);
  if (token) {
    cachedTokenInfo = { uid: user.uid, token, fetchedAt: now };
  }
  return token;
}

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
  const isHidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
  const intervalMs = isHidden ? 15000 : 2800;
  pollTimer = window.setTimeout(() => {
    pollTickCounter += 1;
    // Alternate lightweight chat-fast ticks (every 2.8s) with full announcement sync every 4th tick (~11s)
    const run =
      pollTickCounter % 4 === 0
        ? refreshCommunityFeedNow()
        : refreshChatFastNow();
    void run.finally(scheduleNextPoll);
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

let syncBusBound = false;

function ensurePollerActive() {
  if (typeof window === 'undefined') return;
  ensureBroadcastChannel();
  if (!syncBusBound) {
    syncBusBound = true;
    subscribeLiveSync((event) => {
      if (event.type === 'community-changed' && feedListeners.size > 0) {
        void refreshCommunityFeedNow().finally(scheduleNextPoll);
      }
    });
  }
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

export async function refreshChatFastNow(): Promise<CommunityFeedSnapshot> {
  if (inFlightFetch) {
    await inFlightFetch;
    return latestSnapshot;
  }

  inFlightFetch = (async () => {
    const fetchStartSeq = lastMutationSeq;
    try {
      const res = await fetch('/api/community?view=chat-fast', {
        method: 'GET',
        credentials: 'include',
        cache: 'no-store',
        headers: getVisitorIdentityHeaders(),
      });
      const raw = await parseApiJson<{
        chatMessages?: LiveChatMessage[];
        chatSettings?: CommunityFeedSnapshot['chatSettings'];
        liveStageCue?: ChampionshipConfig['liveStageCue'];
        userStatus?: CommunityFeedSnapshot['userStatus'];
        visitorUuid?: string;
        uuidToken?: string;
        dbConfigured?: boolean;
        serverTimeMs?: number;
      }>(res, 'Falha ao sincronizar chat ao vivo.');

      if (raw.visitorUuid || raw.uuidToken) {
        updateCachedVisitorTokens({
          userUuid: raw.visitorUuid,
          uuidToken: raw.uuidToken,
        });
      }

      if (raw.liveStageCue && typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('campjp:stage-cue-sync', { detail: raw.liveStageCue }),
        );
      }

      const rawMessages = Array.isArray(raw.chatMessages) ? raw.chatMessages : [];

      latestSnapshot = {
        ...latestSnapshot,
        chatMessages: mergeChatMessages(rawMessages, fetchStartSeq),
        chatSettings: raw.chatSettings || latestSnapshot.chatSettings,
        userStatus: raw.userStatus || latestSnapshot.userStatus,
        visitorUuid: raw.visitorUuid || latestSnapshot.visitorUuid || getCachedVisitorUuidSync(),
        dbConfigured: raw.dbConfigured !== false,
        serverTimeMs: typeof raw.serverTimeMs === 'number' ? raw.serverTimeMs : Date.now(),
      };

      emitFeedSnapshot();
    } catch {
      // Non-fatal fast poll tick; next full sync recovers automatically
    } finally {
      inFlightFetch = null;
    }
  })();

  await inFlightFetch;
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
        liveStageCue?: ChampionshipConfig['liveStageCue'];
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

      if (raw.liveStageCue && typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('campjp:stage-cue-sync', { detail: raw.liveStageCue }),
        );
      }

      const now = Date.now();
      for (const [key, override] of pendingLikeOverrides.entries()) {
        if (override.expiresAt <= now) {
          pendingLikeOverrides.delete(key);
        }
      }

      const allAnns = Array.isArray(raw.announcements) ? raw.announcements : [];
      const rawActiveAnns = allAnns.filter((a) => a.status !== 'closed');
      const rawClosedAnns = allAnns.filter((a) => a.status === 'closed');
      const likedIdsSet = new Set(
        Array.isArray(raw.likedAnnouncementIds)
          ? raw.likedAnnouncementIds
          : latestSnapshot.likedAnnouncementIds,
      );

      const applyOverride = (ann: LiveAnnouncement): LiveAnnouncement => {
        const ov = pendingLikeOverrides.get(ann.id);
        if (!ov) return ann;
        if (ov.liked) likedIdsSet.add(ann.id);
        else likedIdsSet.delete(ann.id);
        return { ...ann, likesCount: ov.likesCount };
      };

      const activeAnns = rawActiveAnns.map(applyOverride);
      const closedAnns = rawClosedAnns.map(applyOverride);
      const likedIds = Array.from(likedIdsSet);
      saveCachedLikedSet(likedIdsSet);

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
        hasFullSync: true,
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

function patchAnnouncementLikeInSnapshot(
  announcementId: string,
  liked: boolean,
  likesCount: number,
) {
  const likedSet = new Set(latestSnapshot.likedAnnouncementIds);
  if (liked) likedSet.add(announcementId);
  else likedSet.delete(announcementId);
  saveCachedLikedSet(likedSet);

  const safeCount = Math.max(0, Math.round(likesCount));
  const mapAnn = (a: LiveAnnouncement) =>
    a.id === announcementId ? { ...a, likesCount: safeCount } : a;

  latestSnapshot = {
    ...latestSnapshot,
    announcements: latestSnapshot.announcements.map(mapAnn),
    closedAnnouncements: latestSnapshot.closedAnnouncements.map(mapAnn),
    likedAnnouncementIds: Array.from(likedSet),
  };
  emitFeedSnapshot();
}

export async function likeLiveAnnouncement(
  announcementId: string,
): Promise<{ liked: boolean; likesCount: number }> {
  const cleanId = announcementId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  if (!cleanId) throw new Error('Anúncio inválido.');

  const currentAnn =
    latestSnapshot.announcements.find((a) => a.id === cleanId) ||
    latestSnapshot.closedAnnouncements.find((a) => a.id === cleanId);
  const prevLiked = latestSnapshot.likedAnnouncementIds.includes(cleanId);
  const prevCount = Number(currentAnn?.likesCount ?? 0);

  if (inFlightLikeIds.has(cleanId)) {
    return { liked: prevLiked, likesCount: prevCount };
  }

  const optimisticLiked = !prevLiked;
  const optimisticCount = Math.max(0, prevCount + (optimisticLiked ? 1 : -1));

  // Instant visual feedback before any network round-trip
  inFlightLikeIds.add(cleanId);
  pendingLikeOverrides.set(cleanId, {
    liked: optimisticLiked,
    likesCount: optimisticCount,
    expiresAt: Date.now() + 5000,
  });
  patchAnnouncementLikeInSnapshot(cleanId, optimisticLiked, optimisticCount);

  try {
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

    const confirmedLiked = Boolean(data.liked);
    const confirmedCount = Number(data.likesCount ?? optimisticCount);
    pendingLikeOverrides.set(cleanId, {
      liked: confirmedLiked,
      likesCount: confirmedCount,
      expiresAt: Date.now() + 2500,
    });
    patchAnnouncementLikeInSnapshot(cleanId, confirmedLiked, confirmedCount);

    return {
      liked: confirmedLiked,
      likesCount: confirmedCount,
    };
  } catch (err) {
    // Roll back only if the server rejected the toggle
    pendingLikeOverrides.delete(cleanId);
    patchAnnouncementLikeInSnapshot(cleanId, prevLiked, prevCount);
    throw err;
  } finally {
    inFlightLikeIds.delete(cleanId);
  }
}

export async function sendLiveChatMessage(params: {
  channelName: string;
  channelUrl?: string;
  avatarUrl?: string;
  message: string;
  isAdmin: boolean;
  config: ChampionshipConfig;
}): Promise<{ heldForReview?: boolean; reason?: string }> {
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

    const idToken = await resolveFastAdminToken();
    if (idToken) {
      headers['Authorization'] = `Bearer ${idToken}`;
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
      heldForReview?: boolean;
      reason?: string;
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

    if (data.heldForReview) {
      latestSnapshot = {
        ...latestSnapshot,
        visitorUuid: data.visitorUuid || latestSnapshot.visitorUuid,
        chatMessages: latestSnapshot.chatMessages.filter((m) => m.id !== tempId),
      };
      emitFeedSnapshot();
      return {
        heldForReview: true,
        reason:
          data.reason ||
          'Sua mensagem foi enviada para revisão da moderação antes de aparecer no chat.',
      };
    }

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
      ensureBroadcastChannel()?.postMessage({ type: 'new_message', message: confirmedMsg });
    } else {
      latestSnapshot = {
        ...latestSnapshot,
        visitorUuid: data.visitorUuid || latestSnapshot.visitorUuid,
      };
    }
    emitFeedSnapshot();
    scheduleNextPoll();
    return {};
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
    ensureBroadcastChannel()?.postMessage({ type: 'delete_message', deletedId: messageId });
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
  ensureBroadcastChannel()?.postMessage({ type: 'clear_all' });
  const res = await adminAction<{ ok: boolean; count?: number }>('clear-all-chat-messages', {});
  void refreshCommunityFeedNow();
  return res.count || 0;
}

export async function fetchSyncLeaderboard(
  limit = 15,
  difficulty: 'normal' | 'pro' | 'insane' | 'all' = 'all',
): Promise<BeatSyncLeaderboardEntry[]> {
  const params = new URLSearchParams({
    view: 'sync-leaderboard',
    limit: String(limit),
    difficulty,
  });
  const res = await fetch(`/api/community?${params.toString()}`, {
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

export async function submitSiteFeedback(input: {
  authorName?: string;
  category: 'ideia' | 'bug' | 'elogio' | 'outro';
  message: string;
  pagePath?: string;
}): Promise<{ ok: boolean; id?: string }> {
  const res = await fetch('/api/community', {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...getVisitorIdentityHeaders(),
    },
    body: JSON.stringify({
      action: 'submit-feedback',
      authorName: (input.authorName || '').trim().slice(0, 60),
      category: input.category,
      message: input.message.trim().slice(0, 800),
      pagePath: input.pagePath || (typeof window !== 'undefined' ? window.location.pathname : '/'),
    }),
  });
  return parseApiJson<{ ok: boolean; id?: string }>(res, 'Não foi possível enviar seu feedback.');
}
