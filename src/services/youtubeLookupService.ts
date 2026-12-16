import { isSafeHttpUrl } from '../config/constants';
import { parseApiJson, safeParseResponseJson } from '../lib/apiResponse';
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

export function clearAvatarCache() {
  memoryCache.clear();
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(AVATAR_CACHE_STORAGE_KEY);
    } catch {
      // ignore storage errors
    }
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

  const result = await parseApiJson<YouTubeLookupResult>(
    res,
    'Não foi possível consultar os metadados do YouTube.',
  );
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

export function extractYouTubeChannelSlug(channelUrl?: string): string | null {
  const raw = (channelUrl || '').trim();
  if (!raw) return null;
  const normalized = raw.startsWith('@') ? `https://www.youtube.com/${raw}` : raw;
  try {
    const parsed = new URL(normalized);
    const parts = parsed.pathname.split('/').filter(Boolean);
    if (parts[0]?.startsWith('@') && parts[0].length > 1) {
      return parts[0].slice(1);
    }
    if ((parts[0] === 'c' || parts[0] === 'user') && parts[1]) {
      return parts[1];
    }
    if (
      parts[0] &&
      /^[a-zA-Z0-9._-]{2,80}$/.test(parts[0]) &&
      !['channel', 'watch', 'shorts', 'live', 'embed', 'playlist', 'feed', 'results'].includes(
        parts[0].toLowerCase(),
      )
    ) {
      return parts[0];
    }
  } catch {
    if (/^@[a-zA-Z0-9._-]{2,60}$/.test(raw)) {
      return raw.slice(1);
    }
  }
  return null;
}

export function buildUnavatarYouTubeUrl(channelUrl?: string): string | null {
  const slug = extractYouTubeChannelSlug(channelUrl);
  if (!slug || !/^[a-zA-Z0-9._-]{2,80}$/.test(slug)) return null;
  return `https://unavatar.io/youtube/${encodeURIComponent(slug)}?fallback=false`;
}

async function clientFallbackResolveChannel(
  channelUrl: string,
  videoUrl: string,
): Promise<ResolvedChannelPreview> {
  let channelName: string | null = null;
  let resolvedChannelUrl: string | null = channelUrl || null;
  let avatarUrl: string | null = buildUnavatarYouTubeUrl(channelUrl);

  const vid = videoUrl ? extractVideoIdQuick(videoUrl) : null;
  if (vid && (!resolvedChannelUrl || !avatarUrl)) {
    try {
      const target = `https://www.youtube.com/watch?v=${vid}`;
      const res = await fetch(`https://noembed.com/embed?url=${encodeURIComponent(target)}`, {
        signal: AbortSignal.timeout(5500),
      });
      if (res.ok) {
        const data = (await res.json()) as { author_name?: string; author_url?: string };
        channelName = data.author_name || null;
        if (data.author_url && isSafeHttpUrl(data.author_url)) {
          resolvedChannelUrl = data.author_url;
          avatarUrl = avatarUrl || buildUnavatarYouTubeUrl(data.author_url);
        }
      }
    } catch {
      // Continue with handle-derived avatar if available
    }
  }

  return {
    channelName,
    channelUrl: resolvedChannelUrl,
    avatarUrl,
  };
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
    let result: ResolvedChannelPreview = {
      channelName: null,
      channelUrl: cleanChannel || null,
      avatarUrl: null,
    };

    try {
      const res = await fetch('/api/youtube/channel-preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          channelUrl: cleanChannel,
          videoUrl: cleanVideo,
        }),
      });

      if (res.ok) {
        const { data: payload } = await safeParseResponseJson<{
          channelName?: string | null;
          channelUrl?: string | null;
          avatarUrl?: string | null;
        }>(res);
        if (payload) {
          result = {
            channelName: payload.channelName || null,
            channelUrl: payload.channelUrl || cleanChannel || null,
            avatarUrl: payload.avatarUrl && isSafeHttpUrl(payload.avatarUrl) ? payload.avatarUrl : null,
          };
        }
      }
    } catch {
      // Fallback below handles static CDN / serverless unavailability independently
    }

    if (!result.avatarUrl) {
      const clientFallback = await clientFallbackResolveChannel(
        result.channelUrl || cleanChannel,
        cleanVideo,
      );
      result = {
        channelName: result.channelName || clientFallback.channelName,
        channelUrl: result.channelUrl || clientFallback.channelUrl,
        avatarUrl: clientFallback.avatarUrl,
      };
    }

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

  if (options?.forceRefresh) {
    clearAvatarCache();
  }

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
      if (res.ok) {
        const { data: payload } = await safeParseResponseJson<{
          results?: Record<
            string,
            { channelName?: string | null; channelUrl?: string | null; avatarUrl?: string | null }
          >;
        }>(res);
        const resolvedMap = payload?.results || {};
        for (const [cacheKey, group] of chunk) {
          const hit = resolvedMap[cacheKey];
          if (!hit) continue;
          const normalized: ResolvedChannelPreview = {
            channelName: hit.channelName || null,
            channelUrl: hit.channelUrl || null,
            avatarUrl: hit.avatarUrl && isSafeHttpUrl(hit.avatarUrl) ? hit.avatarUrl : null,
          };
          if (normalized.avatarUrl) {
            writeCacheEntry(cacheKey, normalized);
            for (const targetKey of group.keys) {
              results[targetKey] = normalized;
            }
          }
        }
      }
    } catch {
      // Independent client fallback fills unresolved items below
    }
  }

  // Independent client fallback for any unresolved items (works even if /api/* is unreachable)
  for (const [cacheKey, group] of misses) {
    if (group.keys.every((k) => Boolean(results[k]?.avatarUrl))) continue;
    const fallbackUrl = buildUnavatarYouTubeUrl(group.item.channelUrl);
    if (fallbackUrl) {
      const fallbackEntry: ResolvedChannelPreview = {
        channelName: null,
        channelUrl: group.item.channelUrl || null,
        avatarUrl: fallbackUrl,
      };
      writeCacheEntry(cacheKey, fallbackEntry);
      for (const targetKey of group.keys) {
        if (!results[targetKey]?.avatarUrl) {
          results[targetKey] = fallbackEntry;
        }
      }
    }
  }

  return results;
}
