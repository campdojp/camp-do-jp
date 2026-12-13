import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { isSafeHttpUrl } from '../config/constants';
import { OperationType, db, handleFirestoreError } from '../lib/firebase';
import type {
  ChampionshipConfig,
  LiveAnnouncement,
  LiveChatMessage,
} from '../types/championship';
import { ensureChampionshipInitialized, runWithAdminTokenRetry } from './championshipService';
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
  const likeId = `${cleanId}_${visitorId}`;
  const likeRef = doc(db, 'liveAnnouncementLikes', likeId);
  const annRef = doc(db, 'liveAnnouncements', cleanId);

  try {
    const existingLike = await getDoc(likeRef);
    if (existingLike.exists()) {
      cacheLikedAnnouncementId(cleanId);
      return 'already_liked';
    }

    const batch = writeBatch(db);
    batch.set(likeRef, {
      announcementId: cleanId,
      visitorId,
      likedAt: serverTimestamp(),
    });
    batch.update(annRef, {
      likesCount: increment(1),
      lastLikerId: visitorId,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    cacheLikedAnnouncementId(cleanId);
    return 'liked';
  } catch (error) {
    const msg = error instanceof Error ? error.message.toLowerCase() : '';
    if (msg.includes('already exists') || msg.includes('permission')) {
      const checkAfter = await getDoc(likeRef).catch(() => null);
      if (checkAfter?.exists()) {
        cacheLikedAnnouncementId(cleanId);
        return 'already_liked';
      }
    }
    handleFirestoreError(error, OperationType.WRITE, `liveAnnouncements/${cleanId}`);
  }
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
  const cleanTitle = input.title.trim().slice(0, 120);
  if (!cleanTitle) throw new Error('Informe o título do anúncio ao vivo.');
  const cleanBadge = input.badge.trim().slice(0, 40) || 'Ao Vivo';
  const cleanMessage = input.message.trim().slice(0, 600);
  const cleanCtaLabel = (input.ctaLabel || '').trim().slice(0, 40);
  const cleanCtaRoute = (input.ctaRoute || '').trim().slice(0, 80);
  const cleanAuthor = (input.authorName || 'JP Edits (@JPEdits00)').trim().slice(0, 80);
  const rand = Math.random().toString(36).slice(2, 7);
  const annId = `ann_${Date.now().toString(36)}_${rand}`;

  try {
    await runWithAdminTokenRetry(() =>
      setDoc(doc(db, 'liveAnnouncements', annId), {
        badge: cleanBadge,
        title: cleanTitle,
        message: cleanMessage,
        ctaLabel: cleanCtaLabel,
        ctaRoute: cleanCtaRoute,
        pinned: Boolean(input.pinned),
        likesCount: 0,
        authorName: cleanAuthor,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }),
    );
    return annId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `liveAnnouncements/${annId}`);
  }
}

export async function togglePinLiveAnnouncement(
  item: LiveAnnouncement,
  pinned: boolean,
): Promise<void> {
  try {
    await runWithAdminTokenRetry(async () => {
      const snap = await getDoc(doc(db, 'liveAnnouncements', item.id));
      const prev = snap.exists() ? (snap.data() as Record<string, unknown>) : {};
      await setDoc(doc(db, 'liveAnnouncements', item.id), {
        badge: String(prev.badge ?? item.badge ?? 'Ao Vivo').slice(0, 40),
        title: String(prev.title ?? item.title).slice(0, 120),
        message: String(prev.message ?? item.message ?? '').slice(0, 600),
        ctaLabel: String(prev.ctaLabel ?? item.ctaLabel ?? '').slice(0, 40),
        ctaRoute: String(prev.ctaRoute ?? item.ctaRoute ?? '').slice(0, 80),
        pinned,
        likesCount: Math.max(0, Number(prev.likesCount ?? item.likesCount ?? 0)),
        ...(typeof prev.lastLikerId === 'string' && prev.lastLikerId
          ? { lastLikerId: prev.lastLikerId.slice(0, 64) }
          : {}),
        authorName: String(prev.authorName ?? item.authorName ?? 'JP Edits').slice(0, 80),
        createdAt: prev.createdAt || serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `liveAnnouncements/${item.id}`);
  }
}

export async function deleteLiveAnnouncement(announcementId: string): Promise<void> {
  try {
    await runWithAdminTokenRetry(() => deleteDoc(doc(db, 'liveAnnouncements', announcementId)));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `liveAnnouncements/${announcementId}`);
  }
}

export function subscribeLiveChatMessages(
  onData: (messages: LiveChatMessage[]) => void,
  onError?: (error: Error) => void,
): Unsubscribe {
  const q = query(
    collection(db, 'liveChatMessages'),
    orderBy('createdAt', 'desc'),
    limit(60),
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

export async function sendLiveChatMessage(params: {
  channelName: string;
  channelUrl?: string;
  avatarUrl?: string;
  message: string;
  isAdmin: boolean;
  config: ChampionshipConfig;
}): Promise<void> {
  const cleanChannel = params.channelName.trim().slice(0, 50);
  if (cleanChannel.length < 2) {
    throw new Error('Informe o nome do seu canal (mínimo 2 caracteres) para falar no chat.');
  }
  const cleanMessage = params.message.trim().slice(0, 280);
  if (!cleanMessage) {
    throw new Error('Escreva uma mensagem antes de enviar.');
  }

  if (!params.isAdmin) {
    if (params.config.liveChatEnabled === false) {
      throw new Error('O chat ao vivo está desativado no momento pela organização.');
    }
    if (params.config.liveChatLocked) {
      throw new Error('O chat está pausado em modo somente leitura pelo organizador.');
    }
    const waitSec = getChatSlowModeRemainingSec(params.config.liveChatSlowModeSeconds ?? 10);
    if (waitSec > 0) {
      throw new Error(`Modo lento ativo: aguarde ${waitSec}s para enviar outra mensagem.`);
    }
  }

  saveChatChannelProfile({ channelName: cleanChannel, channelUrl: params.channelUrl });

  const senderDeviceId = getDeviceVoterIdSync();
  const rand = Math.random().toString(36).slice(2, 7);
  const msgId = `msg_${Date.now().toString(36)}_${rand}`;
  const cleanChannelUrl =
    params.channelUrl && isSafeHttpUrl(params.channelUrl)
      ? params.channelUrl.trim().slice(0, 500)
      : '';
  const cleanAvatarUrl =
    params.avatarUrl && isSafeHttpUrl(params.avatarUrl)
      ? params.avatarUrl.trim().slice(0, 500)
      : '';

  const payload = {
    channelName: cleanChannel,
    ...(cleanChannelUrl ? { channelUrl: cleanChannelUrl } : {}),
    ...(cleanAvatarUrl ? { avatarUrl: cleanAvatarUrl } : {}),
    message: cleanMessage,
    senderDeviceId,
    isAdminBadge: Boolean(params.isAdmin),
    createdAt: serverTimestamp(),
  };

  try {
    if (params.isAdmin) {
      await ensureChampionshipInitialized(false);
      await runWithAdminTokenRetry(() => setDoc(doc(db, 'liveChatMessages', msgId), payload));
    } else {
      await setDoc(doc(db, 'liveChatMessages', msgId), payload);
      recordChatSentTimestamp();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `liveChatMessages/${msgId}`);
  }
}

export async function deleteLiveChatMessage(messageId: string): Promise<void> {
  try {
    await runWithAdminTokenRetry(() => deleteDoc(doc(db, 'liveChatMessages', messageId)));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `liveChatMessages/${messageId}`);
  }
}

export async function clearAllLiveChatMessages(): Promise<number> {
  try {
    const snap = await getDocs(query(collection(db, 'liveChatMessages'), limit(400)));
    if (snap.empty) return 0;
    const batch = writeBatch(db);
    for (const d of snap.docs) {
      batch.delete(d.ref);
    }
    await runWithAdminTokenRetry(() => batch.commit());
    return snap.size;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, 'liveChatMessages/*');
  }
}
