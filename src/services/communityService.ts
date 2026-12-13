import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  type Unsubscribe,
} from 'firebase/firestore';
import { isSafeHttpUrl } from '../config/constants';
import { db } from '../lib/firebase';
import type {
  ChampionshipConfig,
  ChatBanRecord,
  ChatMuteRecord,
  ChatRole,
  ChatUserRoleAssignment,
  LiveAnnouncement,
  LiveChatMessage,
  ModerationStatusSummary,
} from '../types/championship';
import { ApiClientError, apiFetchJson } from './apiClient';
import { getDeviceVoterIdSync } from './votingService';

const CHAT_CHANNEL_STORAGE_KEY = 'campjp_chat_channel_v1';
const CHAT_LAST_SENT_STORAGE_KEY = 'campjp_chat_last_sent_v1';
const LIKED_ANN_CACHE_KEY = 'campjp_liked_announcements_v1';

export interface LocalChatChannelProfile {
  channelName: string;
  channelUrl?: string;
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

function cacheLikedAnnouncementId(announcementId: string): void {
  try {
    const current = getCachedLikedAnnouncementIds();
    current.add(announcementId);
    window.localStorage.setItem(LIKED_ANN_CACHE_KEY, JSON.stringify(Array.from(current).slice(-100)));
  } catch {
    // Ignore storage errors
  }
}

export function subscribeLiveAnnouncements(
  onData: (items: LiveAnnouncement[]) => void,
  onError?: (error: Error) => void,
): Unsubscribe {
  const q = query(
    collection(db, 'liveAnnouncements'),
    orderBy('createdAt', 'desc'),
    limit(25),
  );
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<LiveAnnouncement, 'id'>) }))
        .sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)));
      onData(items);
    },
    (err) => {
      if (onError) onError(err);
    },
  );
}

export async function verifyLikedAnnouncementIds(
  announcementIds: string[],
): Promise<Set<string>> {
  const visitorId = getDeviceVoterIdSync();
  const liked = getCachedLikedAnnouncementIds();
  const unchecked = announcementIds.filter((id) => id && !liked.has(id)).slice(0, 15);
  await Promise.all(
    unchecked.map(async (annId) => {
      try {
        const snap = await getDoc(doc(db, 'liveAnnouncementLikes', `${annId}_${visitorId}`));
        if (snap.exists()) {
          liked.add(annId);
          cacheLikedAnnouncementId(annId);
        }
      } catch {
        // Ignore single lookup miss
      }
    }),
  );
  return liked;
}

export async function likeLiveAnnouncement(announcementId: string): Promise<'liked' | 'already_liked'> {
  const cleanId = announcementId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  if (!cleanId) throw new Error('Anúncio inválido.');

  const visitorId = getDeviceVoterIdSync();
  const res = await apiFetchJson<{ ok: boolean; status: 'liked' | 'already_liked' }>(
    '/api/community/moderation',
    {
      method: 'POST',
      body: {
        action: 'likeAnnouncement',
        announcementId: cleanId,
        visitorId,
      },
    },
  );
  cacheLikedAnnouncementId(cleanId);
  return res.status;
}

export async function createLiveAnnouncement(input: {
  badge: string;
  title: string;
  message: string;
  ctaLabel?: string;
  ctaRoute?: string;
  pinned?: boolean;
  authorName?: string;
}): Promise<string> {
  const res = await apiFetchJson<{ ok: boolean; id: string }>('/api/community/moderation', {
    method: 'POST',
    requireAuth: true,
    body: {
      action: 'createAnnouncement',
      ...input,
    },
  });
  return res.id;
}

export async function togglePinLiveAnnouncement(
  item: LiveAnnouncement,
  pinned: boolean,
): Promise<void> {
  await apiFetchJson('/api/community/moderation', {
    method: 'POST',
    requireAuth: true,
    body: {
      action: 'togglePinAnnouncement',
      announcementId: item.id,
      pinned,
    },
  });
}

export async function deleteLiveAnnouncement(announcementId: string): Promise<void> {
  await apiFetchJson('/api/community/moderation', {
    method: 'POST',
    requireAuth: true,
    body: {
      action: 'deleteAnnouncement',
      announcementId,
    },
  });
}

export function subscribeLiveChatMessages(
  onData: (messages: LiveChatMessage[]) => void,
  onError?: (error: Error) => void,
): Unsubscribe {
  const q = query(
    collection(db, 'liveChatMessages'),
    orderBy('createdAt', 'desc'),
    limit(80),
  );
  return onSnapshot(
    q,
    (snap) => {
      const msgs = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<LiveChatMessage, 'id'>) }))
        .reverse();
      onData(msgs);
    },
    (err) => {
      if (onError) onError(err);
    },
  );
}

export interface ChatCommunityStateResponse {
  messages: LiveChatMessage[];
  chatConfig: {
    liveChatEnabled: boolean;
    liveChatLocked: boolean;
    liveChatSlowModeSeconds: number;
  };
  roles: ChatRole[];
  userRoles: ChatUserRoleAssignment[];
  moderation: ModerationStatusSummary;
}

export async function fetchChatCommunityState(
  channelName?: string,
): Promise<ChatCommunityStateResponse> {
  const deviceId = getDeviceVoterIdSync();
  const params = new URLSearchParams();
  if (deviceId) params.set('deviceId', deviceId);
  if (channelName?.trim()) params.set('channelName', channelName.trim());
  return await apiFetchJson<ChatCommunityStateResponse>(
    `/api/community/chat?${params.toString()}`,
    { method: 'GET', includeAuthIfSignedIn: true },
  );
}

export async function sendLiveChatMessage(params: {
  channelName: string;
  channelUrl?: string;
  avatarUrl?: string;
  message: string;
  isAdmin: boolean;
  config: ChampionshipConfig;
}): Promise<{ id: string }> {
  const cleanChannel = params.channelName.trim().slice(0, 50);
  if (cleanChannel.length < 2) {
    throw new Error('Informe o nome do seu canal (mínimo 2 caracteres) para falar no chat.');
  }
  const cleanMessage = params.message.trim().slice(0, 280);
  if (!cleanMessage) {
    throw new Error('Escreva uma mensagem antes de enviar.');
  }

  saveChatChannelProfile({ channelName: cleanChannel, channelUrl: params.channelUrl });

  const senderDeviceId = getDeviceVoterIdSync();
  const clientMessageId = `msg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  const cleanChannelUrl =
    params.channelUrl && isSafeHttpUrl(params.channelUrl)
      ? params.channelUrl.trim().slice(0, 500)
      : '';
  const cleanAvatarUrl =
    params.avatarUrl && isSafeHttpUrl(params.avatarUrl)
      ? params.avatarUrl.trim().slice(0, 500)
      : '';

  const res = await apiFetchJson<{ ok: boolean; id: string }>('/api/community/chat', {
    method: 'POST',
    includeAuthIfSignedIn: true,
    body: {
      channelName: cleanChannel,
      channelUrl: cleanChannelUrl,
      avatarUrl: cleanAvatarUrl,
      message: cleanMessage,
      senderDeviceId,
      clientMessageId,
    },
  });

  if (!params.isAdmin) {
    recordChatSentTimestamp();
  }
  return { id: res.id };
}

export async function deleteLiveChatMessage(messageId: string): Promise<void> {
  await apiFetchJson('/api/community/chat', {
    method: 'DELETE',
    requireAuth: true,
    body: { messageId },
  });
}

export async function clearAllLiveChatMessages(): Promise<number> {
  const res = await apiFetchJson<{ ok: boolean; deletedCount: number }>('/api/community/chat', {
    method: 'DELETE',
    requireAuth: true,
    body: { action: 'clearAll' },
  });
  return res.deletedCount || 0;
}

export interface KnownChatUserSummary {
  targetKey: string;
  label: string;
  source: string;
  deviceId?: string;
  uid?: string;
  channelName?: string;
}

export interface ModerationDashboardData {
  roles: ChatRole[];
  userRoles: ChatUserRoleAssignment[];
  mutes: ChatMuteRecord[];
  bans: ChatBanRecord[];
  knownUsers: KnownChatUserSummary[];
}

export async function fetchModerationDashboard(): Promise<ModerationDashboardData> {
  try {
    return await apiFetchJson<ModerationDashboardData>('/api/community/moderation', {
      method: 'GET',
      requireAuth: true,
    });
  } catch (err) {
    if (err instanceof ApiClientError && err.code === 'ADMIN_CREDENTIALS_MISSING') {
      throw err;
    }
    throw err;
  }
}

export async function fetchPublicChatRoles(): Promise<{
  roles: ChatRole[];
  userRoles: ChatUserRoleAssignment[];
}> {
  return await apiFetchJson<{ roles: ChatRole[]; userRoles: ChatUserRoleAssignment[] }>(
    '/api/community/moderation',
    { method: 'GET', includeAuthIfSignedIn: false },
  );
}

export async function muteChatUser(params: {
  targetKey: string;
  targetLabel: string;
  reason: string;
  permanent: boolean;
  durationMinutes: number;
}): Promise<ChatMuteRecord> {
  const res = await apiFetchJson<{ ok: boolean; mute: ChatMuteRecord }>('/api/community/moderation', {
    method: 'POST',
    requireAuth: true,
    body: { action: 'muteUser', ...params },
  });
  return res.mute;
}

export async function unmuteChatUser(params: { id?: string; targetKey?: string }): Promise<void> {
  await apiFetchJson('/api/community/moderation', {
    method: 'POST',
    requireAuth: true,
    body: { action: 'unmuteUser', ...params },
  });
}

export async function banChatUser(params: {
  targetKey: string;
  targetLabel: string;
  reason: string;
  permanent: boolean;
  durationMinutes: number;
}): Promise<ChatBanRecord> {
  const res = await apiFetchJson<{ ok: boolean; ban: ChatBanRecord }>('/api/community/moderation', {
    method: 'POST',
    requireAuth: true,
    body: { action: 'banUser', ...params },
  });
  return res.ban;
}

export async function unbanChatUser(params: { id?: string; targetKey?: string }): Promise<void> {
  await apiFetchJson('/api/community/moderation', {
    method: 'POST',
    requireAuth: true,
    body: { action: 'unbanUser', ...params },
  });
}

export async function upsertChatRole(params: {
  id?: string;
  name: string;
  color: string;
  displayOrder: number;
}): Promise<ChatRole> {
  const res = await apiFetchJson<{ ok: boolean; role: ChatRole }>('/api/community/moderation', {
    method: 'POST',
    requireAuth: true,
    body: { action: 'upsertRole', ...params },
  });
  return res.role;
}

export async function deleteChatRole(roleId: string): Promise<void> {
  await apiFetchJson('/api/community/moderation', {
    method: 'POST',
    requireAuth: true,
    body: { action: 'deleteRole', roleId },
  });
}

export async function setUserChatRoles(params: {
  targetKey: string;
  targetLabel: string;
  roleIds: string[];
}): Promise<ChatUserRoleAssignment> {
  const res = await apiFetchJson<{ ok: boolean; assignment: ChatUserRoleAssignment }>(
    '/api/community/moderation',
    {
      method: 'POST',
      requireAuth: true,
      body: { action: 'setUserRoles', ...params },
    },
  );
  return res.assignment;
}
