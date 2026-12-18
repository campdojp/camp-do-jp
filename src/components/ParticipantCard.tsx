import { ExternalLink, Play } from 'lucide-react';
import { motion } from 'motion/react';
import { isSafeHttpUrl } from '../config/constants';
import { useRouter } from '../context/RouterContext';
import type { Group, Participant } from '../types/championship';
import { ParticipantAvatar } from './ParticipantAvatar';
import { VideoThumbnail } from './VideoThumbnail';

interface ParticipantCardProps {
  participant: Participant;
  group?: Group;
  onWatch?: (participant: Participant) => void;
  footerSlot?: React.ReactNode;
  compact?: boolean;
}

export function ParticipantCard({
  participant,
  group,
  onWatch,
  footerSlot,
  compact = false,
}: ParticipantCardProps) {
  const { navigate } = useRouter();
  const isExample = participant.isDemo;
  const channelTitle = participant.channelName?.trim() || participant.name;
  const hasChannelUrl = Boolean(participant.channelUrl && isSafeHttpUrl(participant.channelUrl));
  const groupLabel = group ? group.name : `Grupo ${participant.groupId.toUpperCase()}`;

  const handleOpenVideo = () => {
    if (onWatch) {
      onWatch(participant);
    } else {
      navigate(`/participantes/${participant.id}`);
    }
  };

  return (
    <motion.article
      whileHover={{ y: isExample ? 0 : -2 }}
      transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
      className={`rounded-sm overflow-hidden flex flex-col justify-between transition-colors duration-150 ${
        isExample
          ? 'border border-dashed border-zinc-800/80 bg-[#08080a] hover:border-zinc-700'
          : participant.qualified
            ? 'studio-panel-accent hover:border-amber-400/80'
            : 'studio-panel hover:border-zinc-500'
      }`}
    >
      <div>
        {/* 1. Dedicated Video Thumbnail Zone */}
        <VideoThumbnail participant={participant} onWatch={handleOpenVideo} compact={compact} />

        {/* 2. Separated Channel & Editor Identity Zone */}
        <div className={compact ? 'p-4 space-y-3' : 'p-5 space-y-3.5'}>
          <div className="flex items-start gap-3">
            <ParticipantAvatar
              name={participant.name}
              channelName={channelTitle}
              avatarUrl={participant.avatarUrl}
              channelUrl={participant.channelUrl}
              youtubeUrl={participant.youtubeUrl}
              sizeClass={compact ? 'w-10 h-10' : 'w-11 h-11'}
            />
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] font-mono-tabular text-zinc-400 truncate">
                  {groupLabel} · #{participant.slotOrder}
                </p>
                {isExample ? (
                  <span className="text-[10px] font-mono-tabular text-zinc-500 shrink-0">
                    Vaga de exemplo
                  </span>
                ) : participant.qualified ? (
                  <span className="text-[10px] font-mono-tabular text-amber-400 font-semibold shrink-0">
                    Classificado
                  </span>
                ) : null}
              </div>
              <h3
                className={`font-display text-sm sm:text-base font-bold truncate mt-0.5 ${
                  isExample ? 'text-zinc-400' : 'text-white'
                }`}
              >
                {participant.name}
              </h3>
              <p className="text-xs text-zinc-400 truncate">{channelTitle}</p>
            </div>
          </div>

          <div className="space-y-1">
            <p
              className={`text-xs font-medium line-clamp-1 ${
                isExample ? 'text-zinc-500' : 'text-zinc-200'
              }`}
            >
              {participant.editTitle}
            </p>
            {!compact && participant.description && (
              <p className="text-xs text-zinc-400 leading-relaxed line-clamp-2">
                {participant.description}
              </p>
            )}
          </div>
        </div>
      </div>

      {/* 3. Clean Touch-Friendly Action Row */}
      <div className="px-4 py-3 border-t border-zinc-800/80 bg-[#070709] flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-3">
          {isExample ? (
            <button
              type="button"
              onClick={() => navigate('/inscricao')}
              className="min-h-[44px] inline-flex items-center text-xs text-amber-400 hover:text-amber-300 font-medium transition-colors whitespace-nowrap"
            >
              Inscrever-se nesta vaga →
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={handleOpenVideo}
                className="min-h-[44px] inline-flex items-center gap-1.5 px-1 text-xs font-medium text-zinc-200 hover:text-white transition-colors whitespace-nowrap"
              >
                <Play className="w-3.5 h-3.5 text-amber-400" />
                <span>Assistir</span>
              </button>

              {hasChannelUrl ? (
                <a
                  href={participant.channelUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[44px] inline-flex items-center gap-1 px-1 text-xs text-zinc-400 hover:text-zinc-100 transition-colors whitespace-nowrap"
                >
                  <span>Canal</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              ) : (
                <button
                  type="button"
                  onClick={() => navigate(`/participantes/${participant.id}`)}
                  className="min-h-[44px] inline-flex items-center px-1 text-xs text-zinc-400 hover:text-zinc-100 transition-colors whitespace-nowrap"
                >
                  Detalhes
                </button>
              )}
            </>
          )}
        </div>

        {footerSlot}
      </div>
    </motion.article>
  );
}
