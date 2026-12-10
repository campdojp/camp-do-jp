import { Film } from 'lucide-react';
import { getYouTubeEmbedUrl } from '../config/constants';

interface YouTubePlayerProps {
  youtubeUrl: string;
  title: string;
  participantName: string;
}

export function YouTubePlayer({ youtubeUrl, title, participantName }: YouTubePlayerProps) {
  const embedUrl = getYouTubeEmbedUrl(youtubeUrl);

  if (!embedUrl) {
    return (
      <div className="aspect-video w-full rounded-sm border border-zinc-800 bg-[#0b0b0e] flex flex-col items-center justify-center px-6 text-center">
        <Film className="w-7 h-7 text-zinc-600 mb-3" />
        <p className="text-sm font-medium text-zinc-300 mb-1">
          Edição em vídeo indisponível no momento
        </p>
        <p className="text-xs text-zinc-500 max-w-sm leading-relaxed">
          O link oficial do YouTube para {participantName} ainda não foi publicado ou aguarda
          configuração administrativa.
        </p>
      </div>
    );
  }

  return (
    <div className="aspect-video w-full overflow-hidden rounded-sm border border-zinc-800 bg-black">
      <iframe
        src={embedUrl}
        title={`${title} — ${participantName}`}
        className="w-full h-full"
        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
        allowFullScreen
        loading="lazy"
        referrerPolicy="strict-origin-when-cross-origin"
      />
    </div>
  );
}
