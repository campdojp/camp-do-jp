import { useEffect, useRef, useState } from 'react';
import { isSafeHttpUrl } from '../config/constants';
import {
  buildUnavatarYouTubeUrl,
  getCachedChannelPreview,
  invalidateCachedChannelPreview,
  lookupPublicChannelPreview,
  normalizeYouTubeCacheKey,
} from '../services/youtubeLookupService';

interface ParticipantAvatarProps {
  name: string;
  channelName?: string;
  avatarUrl?: string;
  channelUrl?: string;
  youtubeUrl?: string;
  sizeClass?: string;
}

function getInitials(label: string): string {
  const parts = label.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'JP';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function ParticipantAvatar({
  name,
  channelName,
  avatarUrl = '',
  channelUrl = '',
  youtubeUrl = '',
  sizeClass = 'w-11 h-11',
}: ParticipantAvatarProps) {
  const sourceKey = normalizeYouTubeCacheKey(channelUrl, youtubeUrl);
  const directUnavatarUrl = buildUnavatarYouTubeUrl(channelUrl);

  const [failedPrimary, setFailedPrimary] = useState(false);
  const [failedResolved, setFailedResolved] = useState(false);
  const [failedUnavatar, setFailedUnavatar] = useState(false);
  const [resolvedUrl, setResolvedUrl] = useState<string>(() => {
    if (avatarUrl && isSafeHttpUrl(avatarUrl)) return '';
    return getCachedChannelPreview(channelUrl, youtubeUrl)?.avatarUrl || '';
  });

  const attemptedKeyRef = useRef<string>('');

  useEffect(() => {
    setFailedPrimary(false);
  }, [avatarUrl]);

  useEffect(() => {
    setFailedResolved(false);
    setFailedUnavatar(false);
    const cached = getCachedChannelPreview(channelUrl, youtubeUrl);
    setResolvedUrl(cached?.avatarUrl || '');
    attemptedKeyRef.current = '';
  }, [sourceKey, channelUrl, youtubeUrl]);

  const validPrimary = avatarUrl && isSafeHttpUrl(avatarUrl) && !failedPrimary ? avatarUrl : '';
  const validResolved =
    resolvedUrl && isSafeHttpUrl(resolvedUrl) && !failedResolved ? resolvedUrl : '';
  const validUnavatar =
    directUnavatarUrl &&
    isSafeHttpUrl(directUnavatarUrl) &&
    !failedUnavatar &&
    directUnavatarUrl !== validPrimary &&
    directUnavatarUrl !== validResolved
      ? directUnavatarUrl
      : '';

  const activeSrc = validPrimary || validResolved || validUnavatar;

  useEffect(() => {
    if (validPrimary || validResolved) return;
    if (!channelUrl.trim() && !youtubeUrl.trim()) return;

    const cached = getCachedChannelPreview(channelUrl, youtubeUrl);
    if (cached?.avatarUrl && cached.avatarUrl !== avatarUrl && !failedResolved) {
      setResolvedUrl(cached.avatarUrl);
      return;
    }

    const attemptSignature = `${sourceKey}|${failedPrimary ? 'retry' : 'init'}`;
    if (attemptedKeyRef.current === attemptSignature) return;

    let cancelled = false;
    const delayMs = failedPrimary ? 30 : 200;

    const timer = window.setTimeout(() => {
      if (cancelled) return;
      attemptedKeyRef.current = attemptSignature;
      void lookupPublicChannelPreview(channelUrl, youtubeUrl, {
        forceRefresh: failedPrimary,
      })
        .then((res) => {
          if (cancelled || !res.avatarUrl) return;
          if (res.avatarUrl !== avatarUrl) {
            setFailedResolved(false);
            setResolvedUrl(res.avatarUrl);
          }
        })
        .catch(() => {
          // Independent directUnavatarUrl or initials remain active cleanly
        });
    }, delayMs);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    validPrimary,
    validResolved,
    avatarUrl,
    channelUrl,
    youtubeUrl,
    sourceKey,
    failedPrimary,
    failedResolved,
  ]);

  const displayLabel = channelName?.trim() || name;

  const handleImageError = () => {
    if (validPrimary) {
      setFailedPrimary(true);
      if (channelUrl || youtubeUrl) {
        invalidateCachedChannelPreview(channelUrl, youtubeUrl);
      }
    } else if (validResolved) {
      setFailedResolved(true);
      if (channelUrl || youtubeUrl) {
        invalidateCachedChannelPreview(channelUrl, youtubeUrl);
      }
    } else if (validUnavatar) {
      setFailedUnavatar(true);
    }
  };

  if (activeSrc) {
    return (
      <div
        className={`${sizeClass} shrink-0 overflow-hidden rounded-full border border-zinc-700/80 bg-[#121216]`}
      >
        <img
          src={activeSrc}
          alt={`Foto do canal ${displayLabel}`}
          referrerPolicy="no-referrer"
          loading="lazy"
          onError={handleImageError}
          className="w-full h-full object-cover"
        />
      </div>
    );
  }

  return (
    <div
      aria-label={`Iniciais de ${displayLabel}`}
      className={`${sizeClass} shrink-0 flex items-center justify-center rounded-full border border-zinc-800 bg-[#121216] text-zinc-300 font-display font-semibold text-xs tracking-wide`}
    >
      {getInitials(displayLabel)}
    </div>
  );
}
