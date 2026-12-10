import { useEffect, useState } from 'react';
import { isSafeHttpUrl } from '../config/constants';

interface ParticipantAvatarProps {
  name: string;
  channelName?: string;
  avatarUrl?: string;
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
  sizeClass = 'w-11 h-11',
}: ParticipantAvatarProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [avatarUrl]);

  const validSrc = avatarUrl && isSafeHttpUrl(avatarUrl) && !failed ? avatarUrl : '';
  const displayLabel = channelName?.trim() || name;

  if (validSrc) {
    return (
      <div
        className={`${sizeClass} shrink-0 overflow-hidden rounded-full border border-zinc-700/80 bg-[#121216]`}
      >
        <img
          src={validSrc}
          alt={`Foto do canal ${displayLabel}`}
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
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
