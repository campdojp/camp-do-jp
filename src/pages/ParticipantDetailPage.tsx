import {
  ArrowLeft,
  ArrowRight,
  Camera,
  CheckCircle2,
  ExternalLink,
  Heart,
  Scale,
  Trophy,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useEffect, useMemo, useState } from 'react';
import { ArenaCompareModal } from '../components/ArenaCompareModal';
import { ParticipantAvatar } from '../components/ParticipantAvatar';
import { ParticipantCard } from '../components/ParticipantCard';
import { YouTubePlayer } from '../components/YouTubePlayer';
import { applyParticipantStageVideo, isSafeHttpUrl } from '../config/constants';
import { useRouter } from '../context/RouterContext';
import type {
  ChampionshipConfig,
  Group,
  KnockoutStage,
  Matchup,
  Participant,
  PublishedResult,
} from '../types/championship';
import {
  PASSPORT_UPDATED_EVENT,
  loadFavoriteParticipantIds,
  toggleFavoriteParticipant,
} from '../utils/fanPassport';
import {
  exportParticipantCardPng,
  formatJourneyOutcomeLabel,
  getParticipantJourney,
} from '../utils/tournamentInsights';
import { getKnockoutStageLabel, getVotingStatusInfo } from '../utils/votingRules';

interface ParticipantDetailPageProps {
  participantId: string;
  config?: ChampionshipConfig;
  groups: Group[];
  matchups?: Matchup[];
  participants: Participant[];
  publishedResults?: PublishedResult[];
}

export function ParticipantDetailPage({
  participantId,
  config,
  groups,
  matchups = [],
  participants,
  publishedResults = [],
}: ParticipantDetailPageProps) {
  const { navigate } = useRouter();
  const [bannerError, setBannerError] = useState(false);
  const [selectedVideoStage, setSelectedVideoStage] = useState<'groups' | KnockoutStage>('groups');
  const [favoriteIds, setFavoriteIds] = useState<string[]>(() => loadFavoriteParticipantIds());
  const [exportingCard, setExportingCard] = useState(false);
  const [compareOpen, setCompareOpen] = useState(false);

  useEffect(() => {
    setBannerError(false);
    setSelectedVideoStage('groups');
    setCompareOpen(false);
  }, [participantId]);

  useEffect(() => {
    const syncFavs = () => setFavoriteIds(loadFavoriteParticipantIds());
    window.addEventListener(PASSPORT_UPDATED_EVENT, syncFavs);
    return () => window.removeEventListener(PASSPORT_UPDATED_EVENT, syncFavs);
  }, []);

  const participant = participants.find((p) => p.id === participantId);
  const group = participant ? groups.find((g) => g.id === participant.groupId) : undefined;

  const journey = useMemo(
    () =>
      participant
        ? getParticipantJourney({
            participantId: participant.id,
            groups,
            matchups,
            participants,
            publishedResults,
          })
        : null,
    [participant, groups, matchups, participants, publishedResults],
  );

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

  const isFavorite = favoriteIds.includes(participant.id);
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

  const activeDuelHref = journey?.activeOpenMatchup
    ? `/chaveamento?duelo=${encodeURIComponent(journey.activeOpenMatchup.id)}`
    : `/grupos/${group.id}`;

  const handleExportCard = async () => {
    if (!journey) return;
    setExportingCard(true);
    try {
      await exportParticipantCardPng({
        title: config?.title || 'CAMP JP',
        participant,
        groupName: group.name,
        journey,
      });
    } catch (err) {
      console.error('Erro ao gerar card do editor:', err);
    } finally {
      setExportingCard(false);
    }
  };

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
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="flex items-center gap-4">
            <ParticipantAvatar
              name={participant.name}
              channelName={channelTitle}
              avatarUrl={participant.avatarUrl}
              channelUrl={participant.channelUrl}
              youtubeUrl={participant.youtubeUrl}
              sizeClass="w-16 h-16 sm:w-20 sm:h-20"
            />
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-white truncate">
                  {participant.name}
                </h1>
                {journey?.isChampion ? (
                  <span className="inline-flex items-center gap-1 text-xs font-bold text-amber-300">
                    <Trophy className="w-3.5 h-3.5" />
                    <span>Campeão</span>
                  </span>
                ) : (
                  participant.qualified && (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-400">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Classificado</span>
                    </span>
                  )
                )}
              </div>
              <p className="text-sm text-zinc-400">
                Canal: <span className="text-zinc-200">{channelTitle}</span>
                {participant.isDemo ? ' · Espaço de exemplo' : ''}
              </p>
              <p className="text-xs text-zinc-300">{activeStageVideo.editTitle}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 self-start lg:self-auto">
            <button
              type="button"
              onClick={() => {
                const res = toggleFavoriteParticipant(participant.id);
                setFavoriteIds(res.ids);
              }}
              aria-pressed={isFavorite}
              className={`inline-flex items-center gap-2 px-3.5 py-2.5 min-h-[44px] text-xs font-semibold border rounded-sm transition-colors whitespace-nowrap ${
                isFavorite
                  ? 'border-rose-400/60 bg-rose-500/15 text-rose-200'
                  : 'border-zinc-800 bg-[#08080a] text-zinc-200 hover:border-zinc-500'
              }`}
            >
              <Heart className={`w-3.5 h-3.5 ${isFavorite ? 'fill-current text-rose-400' : ''}`} />
              <span>{isFavorite ? 'Favorito' : 'Favoritar'}</span>
            </button>

            <button
              type="button"
              disabled={exportingCard}
              onClick={() => void handleExportCard()}
              className="inline-flex items-center gap-2 px-3.5 py-2.5 min-h-[44px] text-xs font-medium text-zinc-200 border border-zinc-800 bg-[#08080a] hover:border-amber-400/50 rounded-sm transition-colors whitespace-nowrap disabled:opacity-60"
            >
              <Camera className="w-3.5 h-3.5 text-amber-400" />
              <span>{exportingCard ? 'Gerando...' : 'Card PNG'}</span>
            </button>

            {journey?.activeOpenMatchup && journey.activeOpponent && (
              <button
                type="button"
                onClick={() => setCompareOpen(true)}
                className="inline-flex items-center gap-2 px-3.5 py-2.5 min-h-[44px] text-xs font-semibold text-amber-200 border border-amber-400/45 bg-amber-400/10 hover:bg-amber-400/20 rounded-sm transition-colors whitespace-nowrap"
              >
                <Scale className="w-3.5 h-3.5" />
                <span>Comparar duelo</span>
              </button>
            )}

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
              onClick={() => navigate(activeDuelHref)}
              className="inline-flex items-center gap-2 px-5 py-2.5 min-h-[44px] text-xs font-bold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-sm transition-colors whitespace-nowrap"
            >
              <span>{journey?.activeOpenMatchup ? 'Votar no duelo' : 'Ir para votação'}</span>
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

      {/* Connected Tournament Journey Timeline (%-only when officially published) */}
      {journey && journey.steps.length > 0 && (
        <section className="space-y-4 pt-2 border-t border-zinc-800/80">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <p className="text-xs font-mono-tabular text-amber-400">Trajetória Oficial</p>
              <h2 className="font-display text-xl font-bold text-white">
                Jornada no Campeonato
              </h2>
            </div>
            {journey.winsCount > 0 && (
              <span className="text-xs font-mono-tabular text-zinc-300">
                {journey.winsCount}{' '}
                {journey.winsCount === 1 ? 'vitória no mata-mata' : 'vitórias no mata-mata'}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {journey.steps.map((step) => {
              const isPositive = step.outcome === 'won' || step.outcome === 'qualified';
              const isOpen = step.outcome === 'open';
              return (
                <button
                  key={step.id}
                  type="button"
                  onClick={() => navigate(step.deepLink)}
                  className={`text-left rounded-xl border p-4 space-y-2.5 transition-colors ${
                    isOpen
                      ? 'border-amber-400/60 bg-amber-400/6 hover:border-amber-400'
                      : isPositive
                        ? 'border-emerald-500/35 bg-[#0a0f0c] hover:border-emerald-400/60'
                        : 'border-zinc-800/85 bg-[#0b0b0e] hover:border-zinc-600'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-[11px] font-mono-tabular">
                    <span className="text-amber-400 truncate">{step.stageLabel}</span>
                    <span
                      className={
                        isOpen
                          ? 'text-amber-300 font-bold'
                          : isPositive
                            ? 'text-emerald-300 font-semibold'
                            : 'text-zinc-500'
                      }
                    >
                      {formatJourneyOutcomeLabel(step.outcome)}
                    </span>
                  </div>

                  <div>
                    <p className="font-display text-sm font-bold text-white truncate">
                      {step.title}
                    </p>
                    {step.opponentNames.length > 0 && (
                      <p className="text-xs text-zinc-400 truncate mt-0.5">
                        {step.kind === 'group'
                          ? `Com ${step.opponentNames.slice(0, 2).join(', ')}${step.opponentNames.length > 2 ? '…' : ''}`
                          : `Contra ${step.opponentNames[0]}`}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center justify-between pt-1 border-t border-zinc-800/70 text-[11px]">
                    <span className="font-mono-tabular text-zinc-300">
                      {step.percentage !== null
                        ? `${step.percentage.toFixed(1)}% oficial${step.rank ? ` · ${step.rank}º` : ''}`
                        : 'Percentual em sigilo'}
                    </span>
                    <ArrowRight className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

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

      {journey?.activeOpenMatchup && journey.activeOpponent && (
        <ArenaCompareModal
          open={compareOpen}
          onClose={() => setCompareOpen(false)}
          title={journey.activeOpenMatchup.label}
          subtitle={getKnockoutStageLabel(journey.activeOpenMatchup.stage)}
          participantA={applyParticipantStageVideo(
            participant,
            journey.activeOpenMatchup.stage,
            config,
          )}
          participantB={applyParticipantStageVideo(
            journey.activeOpponent,
            journey.activeOpenMatchup.stage,
            config,
          )}
          voteHref={activeDuelHref}
        />
      )}
    </motion.div>
  );
}
