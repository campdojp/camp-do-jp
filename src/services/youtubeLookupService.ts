import { isSafeHttpUrl } from '../config/constants';
import { adminAuthFetch } from '../lib/firebase';
import type { YouTubeLookupResult } from '../types/championship';

export interface ResolvedChannelPreview {
  channelName: string | null;
  channelUrl: string | null;
  avatarUrl: string | null;
}

interface CachedChannelEntry extends ResolvedChannelPreview {
  cachedAt: number;
}

const AVATAR_CACHE_STORAGE_KEY = 'campjp_yt_avatar_cache_v1';
const CACHE_TTL_VALID_MS = 7 * 24 * 60 * 60 * 1000; // 7 days for resolved avatars
const CACHE_TTL_EMPTY_MS = 10 * 60 * 1000; // 10 minutes before retrying empty misses
const MAX_CACHE_ENTRIES = 320;

const memoryCache = new Map<string, CachedChannelEntry>();
const inFlightRequests = new Map<string, Promise<ResolvedChannelPreview>>();
let storageHydrated = false;

function extractVideoIdQuick(rawUrl: string): string | null {
  try {
    const u = new URL(rawUrl);
    const v = u.searchParams.get('v');
    if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
    if (u.hostname.includes('youtu.be')) {
      const seg = u.pathname.split('/').filter(Boolean)[0];
      if (seg && /^[a-zA-Z0-9_-]{11}$/.test(seg)) return seg;
    }
    const parts = u.pathname.split('/').filter(Boolean);
    if (parts.length >= 2 && (parts[0] === 'shorts' || parts[0] === 'live' || parts[0] === 'embed')) {
      if (/^[a-zA-Z0-9_-]{11}$/.test(parts[1])) return parts[1];
    }
  } catch {
    // ignore malformed URL
  }
  return null;
}

export function normalizeYouTubeCacheKey(channelUrl?: string, youtubeUrl?: string): string {
  const rawCh = (channelUrl || '').trim();
  if (rawCh) {
    const cleaned = rawCh.startsWith('@') ? `https://www.youtube.com/${rawCh}` : rawCh;
    try {
      const parsed = new URL(cleaned);
      const parts = parsed.pathname.split('/').filter(Boolean);
      if (parts[0]?.startsWith('@')) {
        return `ch:${parts[0].toLowerCase()}`;
      }
      if (parts[0] === 'channel' && parts[1]) {
        return `cid:${parts[1]}`;
      }
      if ((parts[0] === 'c' || parts[0] === 'user') && parts[1]) {
        return `custom:${parts[0].toLowerCase()}/${parts[1].toLowerCase()}`;
      }
      return `url:${parsed.hostname.toLowerCase()}${parsed.pathname.replace(/\/+$/, '').toLowerCase()}`;
    } catch {
      return `raw:${cleaned.toLowerCase()}`;
    }
  }

  const rawVid = (youtubeUrl || '').trim();
  if (rawVid) {
    const vid = extractVideoIdQuick(rawVid);
    if (vid) return `vid:${vid}`;
    return `vurl:${rawVid.toLowerCase()}`;
  }

  return '';
}

function hydrateCacheFromStorage() {
  if (storageHydrated || typeof window === 'undefined') return;
  storageHydrated = true;
  try {
    const raw = window.localStorage.getItem(AVATAR_CACHE_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, CachedChannelEntry>;
    if (!parsed || typeof parsed !== 'object') return;
    const now = Date.now();
    for (const [k, entry] of Object.entries(parsed)) {
      if (!entry || typeof entry !== 'object') continue;
      const ttl = entry.avatarUrl ? CACHE_TTL_VALID_MS : CACHE_TTL_EMPTY_MS;
      if (typeof entry.cachedAt === 'number' && now - entry.cachedAt < ttl) {
        if (!entry.avatarUrl || isSafeHttpUrl(entry.avatarUrl)) {
          memoryCache.set(k, entry);
        }
      }
    }
  } catch {
    // ignore storage errors
  }
}

function persistCacheToStorage() {
  if (typeof window === 'undefined') return;
  try {
    if (memoryCache.size > MAX_CACHE_ENTRIES) {
      const sorted = [...memoryCache.entries()].sort((a, b) => b[1].cachedAt - a[1].cachedAt);
      memoryCache.clear();
      for (const [k, v] of sorted.slice(0, MAX_CACHE_ENTRIES)) {
        memoryCache.set(k, v);
      }
    }
    const obj: Record<string, CachedChannelEntry> = {};
    for (const [k, v] of memoryCache.entries()) {
      obj[k] = v;
    }
    window.localStorage.setItem(AVATAR_CACHE_STORAGE_KEY, JSON.stringify(obj));
  } catch {
    // ignore quota / private mode errors
  }
}

function writeCacheEntry(key: string, data: ResolvedChannelPreview) {
  if (!key) return;
  hydrateCacheFromStorage();
  const safeAvatar = data.avatarUrl && isSafeHttpUrl(data.avatarUrl) ? data.avatarUrl : null;
  const entry: CachedChannelEntry = {
    channelName: data.channelName || null,
    channelUrl: data.channelUrl || null,
    avatarUrl: safeAvatar,
    cachedAt: Date.now(),
  };
  memoryCache.set(key, entry);
  if (data.channelUrl) {
    const canonicalKey = normalizeYouTubeCacheKey(data.channelUrl);
    if (canonicalKey && canonicalKey !== key) {
      memoryCache.set(canonicalKey, entry);
    }
  }
  persistCacheToStorage();
}

export function getCachedChannelPreview(
  channelUrl?: string,
  youtubeUrl?: string,
): ResolvedChannelPreview | null {
  hydrateCacheFromStorage();
  const now = Date.now();
  const keys = [
    normalizeYouTubeCacheKey(channelUrl, undefined),
    normalizeYouTubeCacheKey(undefined, youtubeUrl),
  ].filter(Boolean);

  for (const key of keys) {
    const entry = memoryCache.get(key);
    if (!entry) continue;
    const ttl = entry.avatarUrl ? CACHE_TTL_VALID_MS : CACHE_TTL_EMPTY_MS;
    if (now - entry.cachedAt < ttl) {
      return {
        channelName: entry.channelName,
        channelUrl: entry.channelUrl,
        avatarUrl: entry.avatarUrl,
      };
    }
    memoryCache.delete(key);
  }
  return null;
}

export function invalidateCachedChannelPreview(channelUrl?: string, youtubeUrl?: string) {
  hydrateCacheFromStorage();
  const key = normalizeYouTubeCacheKey(channelUrl, youtubeUrl);
  if (key) {
    memoryCache.delete(key);
    persistCacheToStorage();
  }
}

export async function lookupYouTubeMetadata(params: {
  channelUrl?: string;
  videoUrl?: string;
}): Promise<YouTubeLookupResult> {
  const res = await adminAuthFetch('/api/youtube/lookup', {
    method: 'POST',
    body: JSON.stringify({
      channelUrl: params.channelUrl || '',
      videoUrl: params.videoUrl || '',
    }),
  });

  const payload = await res.json();
  if (!res.ok) {
    throw new Error(payload.error || 'Não foi possível consultar os metadados do YouTube.');
  }

  const result = payload as YouTubeLookupResult;
  const cacheKey = normalizeYouTubeCacheKey(
    result.channelUrl || params.channelUrl,
    params.videoUrl,
  );
  if (cacheKey && result.avatarUrl) {
    writeCacheEntry(cacheKey, {
      channelName: result.channelName || null,
      channelUrl: result.channelUrl || params.channelUrl || null,
      avatarUrl: result.avatarUrl || null,
    });
  }

  return result;
}

export async function lookupPublicChannelPreview(
  channelUrl: string,
  videoUrl?: string,
  options?: { forceRefresh?: boolean },
): Promise<ResolvedChannelPreview> {
  const cleanChannel = (channelUrl || '').trim();
  const cleanVideo = (videoUrl || '').trim();
  const cacheKey = normalizeYouTubeCacheKey(cleanChannel, cleanVideo);

  if (!options?.forceRefresh) {
    const cached = getCachedChannelPreview(cleanChannel, cleanVideo);
    if (cached && cached.avatarUrl) {
      return cached;
    }
  } else if (cacheKey) {
    invalidateCachedChannelPreview(cleanChannel, cleanVideo);
  }

  if (cacheKey && inFlightRequests.has(cacheKey)) {
    return inFlightRequests.get(cacheKey)!;
  }

  const requestPromise = (async () => {
    const res = await fetch('/api/youtube/channel-preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        channelUrl: cleanChannel,
        videoUrl: cleanVideo,
      }),
    });

    const payload = await res.json();
    if (!res.ok) {
      throw new Error(payload.error || 'Não foi possível carregar o preview do canal.');
    }

    const result: ResolvedChannelPreview = {
      channelName: payload.channelName || null,
      channelUrl: payload.channelUrl || null,
      avatarUrl: payload.avatarUrl && isSafeHttpUrl(payload.avatarUrl) ? payload.avatarUrl : null,
    };

    if (cacheKey) {
      writeCacheEntry(cacheKey, result);
    }
    return result;
  })();

  if (cacheKey) {
    inFlightRequests.set(cacheKey, requestPromise);
  }

  try {
    return await requestPromise;
  } finally {
    if (cacheKey) {
      inFlightRequests.delete(cacheKey);
    }
  }
}

export interface BatchAvatarLookupItem {
  key: string;
  channelUrl?: string;
  youtubeUrl?: string;
}

export async function resolveMissingChannelAvatarsBatch(
  items: BatchAvatarLookupItem[],
  options?: { forceRefresh?: boolean },
): Promise<Record<string, ResolvedChannelPreview>> {
  const results: Record<string, ResolvedChannelPreview> = {};
  if (!Array.isArray(items) || items.length === 0) return results;

  const uniqueByCacheKey = new Map<
    string,
    { item: BatchAvatarLookupItem; keys: string[] }
  >();

  for (const item of items) {
    const hasChannel = Boolean(item.channelUrl?.trim());
    const hasVideo = Boolean(item.youtubeUrl?.trim());
    if (!hasChannel && !hasVideo) continue;

    if (!options?.forceRefresh) {
      const cached = getCachedChannelPreview(item.channelUrl, item.youtubeUrl);
      if (cached && cached.avatarUrl) {
        results[item.key] = cached;
        continue;
      }
    }

    const cacheKey = normalizeYouTubeCacheKey(item.channelUrl, item.youtubeUrl) || item.key;
    const existing = uniqueByCacheKey.get(cacheKey);
    if (existing) {
      existing.keys.push(item.key);
    } else {
      uniqueByCacheKey.set(cacheKey, { item, keys: [item.key] });
    }
  }

  const misses = [...uniqueByCacheKey.entries()];
  if (misses.length === 0) return results;

  // Query server in chunks of up to 48 unique channels/videos
  for (let i = 0; i < misses.length; i += 48) {
    const chunk = misses.slice(i, i + 48);
    try {
      const res = await fetch('/api/youtube/avatars-batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: chunk.map(([cacheKey, group]) => ({
            key: cacheKey,
            channelUrl: group.item.channelUrl || '',
            youtubeUrl: group.item.youtubeUrl || '',
          })),
        }),
      });
      if (!res.ok) continue;
      const payload = (await res.json()) as {
        results?: Record<
          string,
          { channelName?: string | null; channelUrl?: string | null; avatarUrl?: string | null }
        >;
      };
      const resolvedMap = payload.results || {};
      for (const [cacheKey, group] of chunk) {
        const hit = resolvedMap[cacheKey];
        if (!hit) continue;
        const normalized: ResolvedChannelPreview = {
          channelName: hit.channelName || null,
          channelUrl: hit.channelUrl || null,
          avatarUrl: hit.avatarUrl && isSafeHttpUrl(hit.avatarUrl) ? hit.avatarUrl : null,
        };
        writeCacheEntry(cacheKey, normalized);
        if (normalized.avatarUrl) {
          for (const targetKey of group.keys) {
            results[targetKey] = normalized;
          }
        }
      }
    } catch {
      // Keep UI resilient even if network/batch lookup fails
    }
  }

  return results;
}
