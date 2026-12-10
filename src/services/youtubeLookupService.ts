import { adminAuthFetch } from '../lib/firebase';
import type { YouTubeLookupResult } from '../types/championship';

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

  return payload as YouTubeLookupResult;
}

export async function lookupPublicChannelPreview(channelUrl: string): Promise<{
  channelName: string | null;
  channelUrl: string | null;
  avatarUrl: string | null;
}> {
  const res = await fetch('/api/youtube/channel-preview', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ channelUrl }),
  });

  const payload = await res.json();
  if (!res.ok) {
    throw new Error(payload.error || 'Não foi possível carregar o preview do canal.');
  }

  return {
    channelName: payload.channelName || null,
    channelUrl: payload.channelUrl || null,
    avatarUrl: payload.avatarUrl || null,
  };
}
