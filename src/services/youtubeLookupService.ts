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
