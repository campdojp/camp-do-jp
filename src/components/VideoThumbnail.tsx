import { Play } from 'lucide-react';
import { useEffect, useState } from 'react';
import { resolveVideoThumbnailUrl } from '../config/constants';
import type { Participant } from '../types/championship';

interface VideoThumbnailProps {
  participant: Participant;
  onWatch?: () => void;
  compact?: boolean;
}

export function VideoThumbnail({ participant, onWatch, compact = false }: VideoThumbnailProps) {
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [participant.thumbnailUrl, participant.youtubeUrl]);

  const thumbUrl = !imgError ? resolveVideoThumbnailUrl(participant) : null;
  const hasVideo = Boolean(participant.youtubeUrl?.trim());

  const content = thumbUrl ? (
    <div className="relative aspect-video w-full overflow-hidden bg-[#0b0b0e] border-b border-zinc-800/80">
      <img
        src={thumbUrl}
        alt={`Miniatura da edição: ${participant.editTitle}`}
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => setImgError(true)}
        className="w-full h-full object-cover transition-transform duration-150 group-hover:scale-[1.02]"
      />
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-transparent opacity-80"
      />
      {onWatch && (
        <span className="absolute inset-0 flex items-center justify-center">
          <span className="inline-flex items-center justify-center w-11 h-11 rounded-full bg-black/75 border border-zinc-600/80 text-white backdrop-blur-sm transition-transform duration-150 group-hover:scale-105">
            <Play className="w-4 h-4 fill-current ml-0.5" />
          </span>
        </span>
      )}
    </div>
  ) : (
    <div className="relative aspect-video w-full bg-[#0b0b0e] border-b border-zinc-800/80 flex flex-col items-center justify-center px-4 text-center">
      <span className="font-mono-tabular text-[11px] text-zinc-600">16:9</span>
      <p className={`${compact ? 'text-[11px]' : 'text-xs'} text-zinc-500 mt-1 line-clamp-1`}>
        {hasVideo ? participant.editTitle : 'Vídeo ainda não vinculado'}
      </p>
    </div>
  );

  if (onWatch) {
    return (
      <button
        type="button"
        onClick={onWatch}
        aria-label={`Assistir edição de ${participant.name}: ${participant.editTitle}`}
        className="group block w-full text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400"
      >
        {content}
      </button>
    );
  }

  return content;
}
