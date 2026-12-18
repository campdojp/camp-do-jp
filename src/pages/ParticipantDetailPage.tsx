import { ArrowLeft, ArrowRight, CheckCircle2, ExternalLink } from 'lucide-react';
import { motion } from 'motion/react';
import { useEffect, useState } from 'react';
import { ParticipantAvatar } from '../components/ParticipantAvatar';
import { ParticipantCard } from '../components/ParticipantCard';
import { YouTubePlayer } from '../components/YouTubePlayer';
import { isSafeHttpUrl } from '../config/constants';
import { useRouter } from '../context/RouterContext';
import type {
  ChampionshipConfig,
  Group,
  KnockoutStage,
  Participant,
} from '../types/championship';
import { getKnockoutStageLabel, getVotingStatusInfo } from '../utils/votingRules';

interface ParticipantDetailPageProps {
  participantId: string;
  config?: ChampionshipConfig;
  groups: Group[];
  participants: Participant[];
}

export function ParticipantDetailPage({
  participantId,
  config,
  groups,
  participants,
}: ParticipantDetailPageProps) {
  const { navigate } = useRouter();
  const [bannerError, setBannerError] = useState(false);
  const [selectedVideoStage, setSelectedVideoStage] = useState<'groups' | KnockoutStage>('groups');

  useEffect(() => {
    setBannerError(false);
    setSelectedVideoStage('groups');
  }, [participantId]);

  const participant = participants.find((p) => p.id === participantId);
  const group = participant ? groups.find((g) => g.id === participant.groupId) : undefined;

  if (!participant || !group) {
    return (
      <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-14">
        <div className="border border-zinc-800 bg-[#0b0b0e] p-10 rounded-sm text-center space-y-4">
          <h1 className="font-display text-2xl font-semibold text-white">
            Participante não encontrado
          </h1>
          <p className="text-sm text-zinc-400">
            Este perfil não está disponível ou foi movido pela administração.
          </p>
          <button
            type="button"
            onClick={() => navigate('/grupos')}
            className="px-5 py-2.5 text-xs font-medium bg-zinc-100 text-zinc-950 rounded-sm hover:bg-white"
          >
            Explorar grupos
          </button>
        </div>
      </div>
    );
  }

  const groupPeers = participants
    .filter((p) => p.groupId === group.id && p.id !== participant.id)
    .sort((a, b) => a.slotOrder - b.slotOrder);
  const statusInfo = getVotingStatusInfo(group);

  const stageOverrides = config?.participantStageVideos?.[participant.id] || {};
  const availableStages: Array<{
    id: 'groups' | KnockoutStage;
    label: string;
    youtubeUrl: string;
    editTitle: string;
  }> = [
    {
      id: 'groups',
      label: 'Fase de Grupos',
      youtubeUrl: participant.youtubeUrl,
      editTitle: participant.editTitle,
    },
    ...(
      ['round_of_32', 'round_of_16', 'quarterfinals', 'semifinals', 'final'] as KnockoutStage[]
    )
      .filter((st) => Boolean(stageOverrides[st]?.youtubeUrl?.trim()))
      .map((st) => ({
        id: st,
        label: getKnockoutStageLabel(st),
        youtubeUrl: stageOverrides[st]!.youtubeUrl,
        editTitle: stageOverrides[st]?.editTitle?.trim() || participant.editTitle,
      })),
  ];
  const activeStageVideo =
    availableStages.find((item) => item.id === selectedVideoStage) || availableStages[0];

  const channelTitle = participant.channelName?.trim() || participant.name;
  const hasChannelUrl = Boolean(
    participant.channelUrl && isSafeHttpUrl(participant.channelUrl),
  );
  const hasBanner = Boolean(
    participant.bannerUrl && isSafeHttpUrl(participant.bannerUrl) && !bannerError,
  );

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
      className="max-w-5xl mx-auto px-4 sm:px-6 pt-8 space-y-10"
    >
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-zinc-800/80 pb-5">
        <button
          type="button"
          onClick={() => navigate(`/grupos/${group.id}`)}
          className="inline-flex items-center gap-2 text-xs text-zinc-400 hover:text-white transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Voltar ao {group.name}</span>
        </button>

        <div className="text-xs text-zinc-400 flex items-center gap-2">
          <span>{group.name}</span>
          <span aria-hidden="true">·</span>
          <span>Edição #{participant.slotOrder}</span>
          <span aria-hidden="true">·</span>
          <span>{statusInfo.label}</span>
        </div>
      </div>

      {/* Optional Real Channel Banner */}
      {hasBanner && (
        <div className="h-36 sm:h-48 w-full rounded-sm overflow-hidden border border-zinc-800/80 bg-[#0b0b0e]">
          <img
            src={participant.bannerUrl}
            alt={`Banner do canal ${channelTitle}`}
            referrerPolicy="no-referrer"
            onError={() => setBannerError(true)}
            className="w-full h-full object-cover"
          />
        </div>
      )}

      <div className="space-y-6 studio-panel rounded-sm p-5 sm:p-7">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-6">
          <div className="flex items-center gap-4">
            <ParticipantAvatar
              name={participant.name}
              channelName={channelTitle}
              avatarUrl={participant.avatarUrl}
              channelUrl={participant.channelUrl}
              youtubeUrl={participant.youtubeUrl}
              sizeClass="w-16 h-16 sm:w-20 sm:h-20"
            />
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-white">
                  {participant.name}
                </h1>
                {participant.qualified && (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-400">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Classificado</span>
                  </span>
                )}
              </div>
              <p className="text-sm text-zinc-400">
                Canal: <span className="text-zinc-200">{channelTitle}</span>
                {participant.isDemo ? ' · Espaço de exemplo' : ''}
              </p>
              <p className="text-xs text-zinc-300">{activeStageVideo.editTitle}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 self-start sm:self-auto">
            {hasChannelUrl && (
              <a
                href={participant.channelUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] text-xs font-medium text-zinc-200 border border-zinc-800 bg-[#08080a] hover:border-zinc-500 rounded-sm transition-colors whitespace-nowrap"
              >
                <span>Visitar canal</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
            <button
              type="button"
              onClick={() => navigate(`/grupos/${group.id}`)}
              className="inline-flex items-center gap-2 px-5 py-2.5 min-h-[44px] text-xs font-bold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-sm transition-colors whitespace-nowrap"
            >
              <span>Ir para votação</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {availableStages.length > 1 && (
          <div className="flex flex-wrap items-center gap-2 border-t border-zinc-800/80 pt-4 text-xs">
            <span className="text-zinc-400 mr-1">Edits por fase:</span>
            {availableStages.map((st) => (
              <button
                key={st.id}
                type="button"
                onClick={() => setSelectedVideoStage(st.id)}
                className={`min-h-[36px] px-3 py-1.5 rounded-sm border font-medium transition-colors ${
                  activeStageVideo.id === st.id
                    ? 'border-amber-400 bg-amber-400/15 text-amber-300 font-semibold'
                    : 'border-zinc-800 bg-[#08080a] text-zinc-400 hover:text-white'
                }`}
              >
                {st.label}
              </button>
            ))}
          </div>
        )}

        <YouTubePlayer
          youtubeUrl={activeStageVideo.youtubeUrl}
          title={activeStageVideo.editTitle}
          participantName={participant.name}
        />

        {participant.description && (
          <div className="border border-zinc-800/80 bg-[#08080a] p-5 rounded-sm space-y-2">
            <p className="text-xs font-mono-tabular uppercase text-zinc-400">Sobre a edição</p>
            <p className="text-sm text-zinc-300 leading-relaxed">{participant.description}</p>
          </div>
        )}
      </div>

      {groupPeers.length > 0 && (
        <section className="space-y-5 pt-4 border-t border-zinc-800/80">
          <h2 className="font-display text-lg font-semibold text-white">
            Outros competidores do {group.name}
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
            {groupPeers.map((peer) => (
              <ParticipantCard
                key={peer.id}
                participant={peer}
                group={group}
                compact
              />
            ))}
          </div>
        </section>
      )}
    </motion.div>
  );
}
