import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ExternalLink,
  Heart,
  Lock,
  Maximize2,
  Play,
  Scale,
  Vote,
  X,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArenaCompareModal } from '../components/ArenaCompareModal';
import { CountdownTimer, resolveActiveCountdown } from '../components/CountdownTimer';
import { FinalCountdownCelebration } from '../components/FinalCountdownCelebration';
import { ParticipantAvatar } from '../components/ParticipantAvatar';
import { VideoThumbnail } from '../components/VideoThumbnail';
import { VoteWatchGateBar, useVoteWatchTimer } from '../components/VoteWatchGate';
import { VotingConfirmationModal } from '../components/VotingConfirmationModal';
import { YouTubePlayer } from '../components/YouTubePlayer';
import { isSafeHttpUrl } from '../config/constants';
import { useRouter } from '../context/RouterContext';
import {
  PASSPORT_UPDATED_EVENT,
  loadFavoriteParticipantIds,
  toggleFavoriteParticipant,
} from '../utils/fanPassport';
import {
  fetchVoterReceipt,
  getOrInitVoterSession,
  type VoterSession,
} from '../services/votingService';
import type {
  ChampionshipConfig,
  Group,
  Participant,
  PublishedResult,
  VoterReceipt,
} from '../types/championship';
import {
  formatDateTimeBR,
  getGroupPublicState,
  getVotingStatusInfo,
  useNowTick,
} from '../utils/votingRules';

interface GroupDetailPageProps {
  groupId: string;
  config: ChampionshipConfig;
  groups: Group[];
  participants: Participant[];
  publishedResults: PublishedResult[];
  isPreviewDemo: boolean;
  onRefreshData?: () => Promise<void>;
}

export function GroupDetailPage({
  groupId,
  config,
  groups,
  participants,
  publishedResults,
  isPreviewDemo,
  onRefreshData,
}: GroupDetailPageProps) {
  const { navigate } = useRouter();
  const nowMs = useNowTick(1000);
  const group = groups.find((g) => g.id.toLowerCase() === groupId.toLowerCase());

  const [voterSession, setVoterSession] = useState<VoterSession | null>(null);
  const [receipt, setReceipt] = useState<VoterReceipt | null>(null);
  const [loadingVoteState, setLoadingVoteState] = useState(true);
  const [selectedParticipant, setSelectedParticipant] = useState<Participant | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [inlinePlayingIds, setInlinePlayingIds] = useState<Record<string, boolean>>({});
  const [theaterParticipant, setTheaterParticipant] = useState<Participant | null>(null);
  const [justVotedMessage, setJustVotedMessage] = useState<string | null>(null);
  const [favoriteIds, setFavoriteIds] = useState<string[]>(() => loadFavoriteParticipantIds());
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [compareOpen, setCompareOpen] = useState(false);

  useEffect(() => {
    const syncFavs = () => setFavoriteIds(loadFavoriteParticipantIds());
    window.addEventListener(PASSPORT_UPDATED_EVENT, syncFavs);
    return () => window.removeEventListener(PASSPORT_UPDATED_EVENT, syncFavs);
  }, []);

  useEffect(() => {
    setCompareIds([]);
    setCompareOpen(false);
  }, [groupId]);

  useEffect(() => {
    let active = true;
    async function loadSessionAndReceipt() {
      if (!group || isPreviewDemo) {
        setLoadingVoteState(false);
        return;
      }
      setLoadingVoteState(true);
      try {
        const session = await getOrInitVoterSession();
        if (!active) return;
        setVoterSession(session);
        const existing = await fetchVoterReceipt(group.id, session.voterId);
        if (!active) return;
        setReceipt(existing);
      } catch (err) {
        console.error('Erro ao verificar sessão de votação:', err);
      } finally {
        if (active) setLoadingVoteState(false);
      }
    }
    void loadSessionAndReceipt();
    return () => {
      active = false;
    };
  }, [group?.id, isPreviewDemo]);

  useEffect(() => {
    if (!theaterParticipant) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setTheaterParticipant(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [theaterParticipant]);

  const statusInfo = group ? getVotingStatusInfo(group, nowMs) : null;
  const votingOpen = Boolean(statusInfo && statusInfo.effectiveStatus === 'open' && !isPreviewDemo);
  const canVoteOrChange = Boolean(group && votingOpen && (!receipt || group.allowVoteChange));
  const watchTimer = useVoteWatchTimer(
    group ? `group:${group.id}` : 'group:pending',
    config.minWatchSecondsBeforeVote,
    Boolean(group) && canVoteOrChange && !loadingVoteState && !receipt,
  );
  const voteReady = canVoteOrChange && (Boolean(receipt) || watchTimer.unlocked);

  if (!group || !statusInfo) {
    return (
      <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-14">
        <div className="border border-zinc-800 bg-[#0b0b0e] p-10 rounded-sm text-center space-y-4">
          <h1 className="font-display text-2xl font-semibold text-white">
            Grupo não encontrado
          </h1>
          <p className="text-sm text-zinc-400">
            A chave solicitada não existe ou foi removida pela organização.
          </p>
          <button
            type="button"
            onClick={() => navigate('/grupos')}
            className="px-5 py-2.5 text-xs font-medium bg-zinc-100 text-zinc-950 rounded-sm hover:bg-white"
          >
            Voltar para Grupos
          </button>
        </div>
      </div>
    );
  }

  const groupParticipants = participants
    .filter((p) => p.groupId === group.id)
    .sort((a, b) => a.slotOrder - b.slotOrder);

  const pubState = getGroupPublicState(group, isPreviewDemo, nowMs);
  const rawPublishedResult = publishedResults.find((r) => r.groupId === group.id && r.published);
  const publishedResult = pubState.kind === 'published' ? rawPublishedResult : undefined;
  const currentGroupIndex = groups.findIndex((g) => g.id === group.id);
  const prevGroup = currentGroupIndex > 0 ? groups[currentGroupIndex - 1] : null;
  const nextGroup =
    currentGroupIndex >= 0 && currentGroupIndex < groups.length - 1
      ? groups[currentGroupIndex + 1]
      : null;

  const votedParticipant = receipt
    ? groupParticipants.find((p) => p.id === receipt.participantId)
    : null;

  const openVoteModal = (participant: Participant) => {
    if (!voteReady) return;
    setSelectedParticipant(participant);
    setModalOpen(true);
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
      className="max-w-6xl mx-auto px-4 sm:px-6 pt-8 space-y-10"
    >
      {/* Editorial Group Header */}
      <div className="space-y-5 border-b border-zinc-800/80 pb-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => navigate('/grupos')}
            className="min-h-[44px] inline-flex items-center gap-2 text-xs text-zinc-300 hover:text-white transition-colors self-start"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Todos os grupos</span>
          </button>

          <div className="flex flex-nowrap overflow-x-auto pb-1 sm:pb-0 sm:flex-wrap items-center gap-1.5 text-xs font-mono-tabular">
            {groups.map((g) => {
              const isCurrent = g.id === group.id;
              return (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => navigate(`/grupos/${g.id}`)}
                  className={`min-w-[44px] min-h-[44px] px-3 py-2 border rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                    isCurrent
                      ? 'border-amber-400 bg-amber-400 text-zinc-950 font-bold shadow-[0_6px_18px_-8px_rgba(251,191,36,0.75)]'
                      : 'border-zinc-800 bg-[#0b0b0e] text-zinc-400 hover:text-white hover:border-zinc-600'
                  }`}
                >
                  {g.letter}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400">
              <button
                type="button"
                onClick={() =>
                  window.dispatchEvent(
                    new CustomEvent('campjp:theme-secret', {
                      detail: { theme: 'escuro', source: 'group-detail-badge' },
                    }),
                  )
                }
                className="font-mono-tabular text-amber-400 font-semibold hover:text-amber-300 transition-colors"
              >
                Chave {group.letter}
              </button>
              <span aria-hidden="true">·</span>
              <span>{groupParticipants.length} competidores</span>
              <span aria-hidden="true">·</span>
              <span className={statusInfo.effectiveStatus === 'open' ? 'text-emerald-400 font-semibold' : ''}>
                {statusInfo.label}
              </span>
            </div>
            <h1 className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight text-white">
              {group.name}
            </h1>
            <p className="text-sm text-zinc-300 max-w-2xl">
              Assista às edições no player embutido e escolha 1 editor. Os votos são secretos até a apuração oficial.
            </p>
          </div>

          <div className="space-y-2.5 self-start lg:self-end">
            <div className="flex justify-start lg:justify-end">
              {(() => {
                const opensMs = group.votingOpensAt ? Date.parse(group.votingOpensAt) : 0;
                if (group.votingStatus !== 'closed' && !Number.isNaN(opensMs) && opensMs > nowMs) {
                  return (
                    <CountdownTimer
                      targetIso={group.votingOpensAt}
                      label={`Início · ${group.name}`}
                      phase="until_start"
                      variant="inline"
                    />
                  );
                }
                if (group.votingClosesAt) {
                  return (
                    <CountdownTimer
                      targetIso={group.votingClosesAt}
                      label={`Encerramento · ${group.name}`}
                      phase="until_end"
                      variant="inline"
                    />
                  );
                }
                const activeTimer = resolveActiveCountdown(config, groups, [], nowMs);
                return (
                  <CountdownTimer
                    targetIso={activeTimer.targetIso}
                    label={activeTimer.label}
                    phase={activeTimer.phase}
                    isDefaultCycle={activeTimer.isDefaultCycle}
                    variant="inline"
                  />
                );
              })()}
            </div>
            <div className="studio-panel px-4 py-3 rounded-xl text-xs space-y-1">
              <p className="text-zinc-400">
                Janela:{' '}
                <span className="text-zinc-200">
                  {group.votingOpensAt ? formatDateTimeBR(group.votingOpensAt) : 'Abertura manual'}
                </span>
                {' — '}
                <span className="text-zinc-200">
                  {group.votingClosesAt ? formatDateTimeBR(group.votingClosesAt) : 'Sem prazo fixado'}
                </span>
              </p>
              <p className="text-zinc-500">
                {group.allowVoteChange
                  ? '1 voto por dispositivo · Alteração liberada enquanto estiver aberto'
                  : 'Regra oficial: 1 voto por dispositivo neste grupo'}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Discrete Receipt Banner */}
      {(justVotedMessage || receipt) && (
        <div className="border border-zinc-700/80 bg-[#0b0b0e] px-5 py-4 rounded-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3 text-sm">
            <CheckCircle2 className="w-4 h-4 text-zinc-100 shrink-0" />
            <span className="text-zinc-200">
              {justVotedMessage ||
                `Voto registrado neste grupo para ${votedParticipant?.name || 'participante selecionado'}.`}
            </span>
          </div>
          <span className="text-xs text-zinc-500">
            {group.allowVoteChange && votingOpen
              ? 'Você pode alterar sua escolha enquanto a votação estiver aberta.'
              : 'Registro persistente confirmado.'}
          </span>
        </div>
      )}

      {isPreviewDemo && (
        <div className="border border-zinc-800/80 bg-[#0b0b0e] px-5 py-4 rounded-sm text-xs text-zinc-400">
          A votação é liberada após a inicialização oficial dos grupos no painel administrativo.
        </div>
      )}

      {canVoteOrChange && !loadingVoteState && !receipt && (
        <VoteWatchGateBar
          timer={watchTimer}
          label={`Assista às edits do ${group.name} antes de votar`}
        />
      )}

      {groupParticipants.length >= 2 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-800/85 bg-[#0b0b10] px-4 py-3 text-xs">
          <div className="flex items-center gap-2 text-zinc-300 min-w-0">
            <Scale className="w-4 h-4 text-amber-400 shrink-0" />
            <span className="truncate">
              {compareIds.length === 0
                ? 'Em dúvida? Clique em "Comparar" em 2 editores para abrir a Arena lado a lado.'
                : compareIds.length === 1
                  ? `${groupParticipants.find((p) => p.id === compareIds[0])?.name || 'Editor'} selecionado — escolha mais 1 para comparar.`
                  : 'Pronto! Abra a Arena lado a lado para avaliar os dois.'}
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {compareIds.length > 0 && (
              <button
                type="button"
                onClick={() => setCompareIds([])}
                className="min-h-[36px] px-3 rounded-lg border border-zinc-800 text-zinc-400 hover:text-white transition-colors"
              >
                Limpar
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                if (compareIds.length === 2) {
                  setCompareOpen(true);
                } else {
                  setCompareIds(groupParticipants.slice(0, 2).map((p) => p.id));
                  setCompareOpen(true);
                }
              }}
              className="min-h-[36px] px-3.5 rounded-lg border border-amber-400/50 bg-amber-400/12 hover:bg-amber-400/22 text-amber-200 font-semibold inline-flex items-center gap-1.5 transition-colors"
            >
              <Scale className="w-3.5 h-3.5" />
              <span>{compareIds.length === 2 ? 'Abrir Arena (2)' : 'Comparar 2 editores'}</span>
            </button>
          </div>
        </div>
      )}

      {/* 4 Competitors 2x2 Grid */}
      {groupParticipants.length === 0 ? (
        <div className="border border-zinc-800 bg-[#0b0b0e] p-12 rounded-sm text-center text-sm text-zinc-400">
          Nenhum participante foi cadastrado neste grupo ainda.
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
          {groupParticipants.map((participant) => {
            const isVotedFor = receipt?.participantId === participant.id;
            const isFav = favoriteIds.includes(participant.id);
            const isSelectedCompare = compareIds.includes(participant.id);
            const channelTitle = participant.channelName?.trim() || participant.name;
            const hasChannelUrl = Boolean(
              participant.channelUrl && isSafeHttpUrl(participant.channelUrl),
            );
            const isInlinePlaying = Boolean(inlinePlayingIds[participant.id]);

            return (
              <article
                key={participant.id}
                className={`border rounded-xl bg-[#0b0b0e] flex flex-col justify-between overflow-hidden transition-colors duration-150 ${
                  isVotedFor
                    ? 'border-emerald-400/60 shadow-[0_0_24px_-14px_rgba(52,211,153,0.45)]'
                    : 'border-zinc-800/80 hover:border-amber-400/45'
                }`}
              >
                <div>
                  {/* Video Area: Thumbnail first, swaps cleanly into official YouTube Player on click */}
                  {isInlinePlaying ? (
                    <div className="border-b border-zinc-800/80">
                      <YouTubePlayer
                        youtubeUrl={participant.youtubeUrl}
                        title={participant.editTitle}
                        participantName={participant.name}
                      />
                    </div>
                  ) : (
                    <VideoThumbnail
                      participant={participant}
                      onWatch={() =>
                        setInlinePlayingIds((prev) => ({ ...prev, [participant.id]: true }))
                      }
                    />
                  )}

                  {/* Channel & Editor Identity */}
                  <div className="p-5 space-y-4">
                    <div className="flex items-start justify-between gap-4">
                      <div className="flex items-center gap-3.5 min-w-0">
                        <ParticipantAvatar
                          name={participant.name}
                          channelName={channelTitle}
                          avatarUrl={participant.avatarUrl}
                          channelUrl={participant.channelUrl}
                          youtubeUrl={participant.youtubeUrl}
                          sizeClass="w-12 h-12"
                        />
                        <div className="min-w-0">
                          <p className="text-[11px] font-mono-tabular text-zinc-500">
                            {group.name} · #{participant.slotOrder}
                            {participant.isDemo ? ' · Espaço de exemplo' : ''}
                            {isVotedFor ? ' · Voto registrado' : ''}
                          </p>
                          <h2 className="font-display text-lg font-semibold text-white truncate">
                            {participant.name}
                          </h2>
                          <p className="text-xs text-zinc-400 truncate">{channelTitle}</p>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {!participant.isDemo && (
                          <button
                            type="button"
                            onClick={() => {
                              const res = toggleFavoriteParticipant(participant.id);
                              setFavoriteIds(res.ids);
                            }}
                            aria-pressed={isFav}
                            aria-label={
                              isFav
                                ? `Remover ${participant.name} dos favoritos`
                                : `Favoritar ${participant.name}`
                            }
                            className={`w-8 h-8 rounded-sm border inline-flex items-center justify-center transition-colors ${
                              isFav
                                ? 'border-rose-400/55 bg-rose-500/15 text-rose-300'
                                : 'border-zinc-800 text-zinc-400 hover:text-white hover:border-zinc-600'
                            }`}
                          >
                            <Heart className={`w-3.5 h-3.5 ${isFav ? 'fill-current' : ''}`} />
                          </button>
                        )}
                        {groupParticipants.length >= 2 && (
                          <button
                            type="button"
                            onClick={() => {
                              setCompareIds((prev) => {
                                if (prev.includes(participant.id)) {
                                  return prev.filter((id) => id !== participant.id);
                                }
                                if (prev.length >= 2) {
                                  return [prev[1], participant.id];
                                }
                                return [...prev, participant.id];
                              });
                            }}
                            aria-pressed={isSelectedCompare}
                            title="Selecionar para comparar lado a lado"
                            className={`px-2.5 py-1.5 min-h-[32px] text-[11px] font-semibold border rounded-sm inline-flex items-center gap-1 transition-colors ${
                              isSelectedCompare
                                ? 'border-amber-400 bg-amber-400/18 text-amber-200'
                                : 'border-zinc-800 text-zinc-400 hover:text-white hover:border-zinc-600'
                            }`}
                          >
                            <Scale className="w-3 h-3" />
                            <span className="hidden sm:inline">
                              {isSelectedCompare ? 'Sel.' : 'Comparar'}
                            </span>
                          </button>
                        )}
                        {hasChannelUrl && (
                          <a
                            href={participant.channelUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs text-zinc-300 hover:text-white border border-zinc-800 hover:border-zinc-600 rounded-sm transition-colors"
                          >
                            <span>Canal</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => navigate(`/participantes/${participant.id}`)}
                          className="px-3 py-1.5 text-xs text-zinc-400 hover:text-white border border-zinc-800/80 rounded-sm transition-colors"
                        >
                          Perfil
                        </button>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <h3 className="text-sm font-medium text-zinc-200">
                        {participant.editTitle}
                      </h3>
                      {participant.description && (
                        <p className="text-xs text-zinc-400 leading-relaxed line-clamp-2">
                          {participant.description}
                        </p>
                      )}
                    </div>
                  </div>
                </div>

                {/* Action Footer */}
                <div className="px-4 sm:px-5 py-3.5 border-t border-zinc-800/80 bg-[#08080a] flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() =>
                        setInlinePlayingIds((prev) => ({
                          ...prev,
                          [participant.id]: !prev[participant.id],
                        }))
                      }
                      className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-zinc-200 border border-zinc-800 bg-[#121216] hover:border-zinc-600 rounded-sm transition-colors"
                    >
                      <Play className="w-3.5 h-3.5 text-amber-400" />
                      <span>{isInlinePlaying ? 'Ver miniatura' : 'Assistir edição'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setTheaterParticipant(participant)}
                      title="Abrir em tela ampliada"
                      className="min-h-[44px] inline-flex items-center gap-1 px-2.5 text-xs text-zinc-400 hover:text-white transition-colors"
                    >
                      <Maximize2 className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">Expandir</span>
                    </button>
                  </div>

                  {isVotedFor ? (
                    <span className="min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-emerald-300 border border-emerald-500/40 bg-emerald-500/10 rounded-sm">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Voto confirmado</span>
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={!voteReady || loadingVoteState}
                      onClick={() => openVoteModal(participant)}
                      className={`min-h-[44px] inline-flex items-center gap-2 px-5 py-2 text-xs font-bold rounded-lg transition-colors whitespace-nowrap ${
                        voteReady
                          ? 'bg-amber-400 hover:bg-amber-300 text-zinc-950 shadow-[0_6px_18px_-10px_rgba(251,191,36,0.75)]'
                          : 'bg-zinc-900 text-zinc-400 border border-zinc-800 cursor-not-allowed'
                      }`}
                    >
                      <Vote className="w-3.5 h-3.5" />
                      <span className={canVoteOrChange && !receipt && !watchTimer.unlocked ? 'font-mono-tabular' : ''}>
                        {!votingOpen
                          ? statusInfo.label
                          : receipt && !group.allowVoteChange
                            ? 'Voto já utilizado'
                            : !receipt && !watchTimer.unlocked
                              ? `Aguarde ${watchTimer.remainingSec}s`
                              : receipt && group.allowVoteChange
                                ? 'Alterar voto'
                                : 'Votar'}
                      </span>
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Official Results Section */}
      <section className="studio-panel rounded-xl p-6 sm:p-8 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-zinc-800/80 pb-4">
          <div>
            <p className="text-xs text-zinc-500">Apuração Oficial</p>
            <h2 className="font-display text-xl font-semibold text-white">
              Resultado do {group.name}
            </h2>
          </div>
          {publishedResult ? (
            <span className="font-mono-tabular text-xs text-zinc-400">
              Apuração oficial (%)
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-xs text-zinc-500">
              <Lock className="w-3.5 h-3.5" />
              <span>Oculto até liberação oficial</span>
            </span>
          )}
        </div>

        {publishedResult ? (
          <div className="space-y-4">
            {publishedResult.standings.map((entry) => (
              <div
                key={entry.participantId}
                className="border border-zinc-800/80 bg-[#121216] p-4 rounded-sm space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <div className="flex items-center gap-3">
                    <span className="font-mono-tabular text-xs text-zinc-400">
                      #{entry.rank}
                    </span>
                    <span className="font-medium text-white">{entry.participantName}</span>
                    {entry.qualified && (
                      <span className="text-xs font-medium text-zinc-200">· Classificado</span>
                    )}
                  </div>
                  <div className="font-mono-tabular text-xs font-semibold text-white">
                    {entry.percentage.toFixed(1)}%
                  </div>
                </div>
                <div className="h-1.5 w-full bg-zinc-900 rounded-sm overflow-hidden">
                  <motion.div
                    initial={{ scaleX: 0 }}
                    animate={{ scaleX: Math.max(0.02, entry.percentage / 100) }}
                    transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
                    style={{ transformOrigin: 'left' }}
                    className={`h-full w-full ${entry.qualified ? 'bg-amber-400' : 'bg-zinc-600'}`}
                  />
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="py-6 text-center space-y-1.5">
            <p className="text-sm text-zinc-200 font-medium">
              {pubState.kind === 'open'
                ? 'Voto secreto em andamento — os números não aparecem ao vivo.'
                : pubState.kind === 'scheduled'
                  ? 'Votação ainda não iniciada neste grupo.'
                  : 'Votação encerrada — aguardando liberação do organizador.'}
            </p>
            <p className="text-xs text-zinc-500">
              A apuração fica visível apenas para o organizador até o momento da publicação oficial no painel administrativo.
            </p>
          </div>
        )}
      </section>

      {(prevGroup || nextGroup) && (
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          {prevGroup ? (
            <button
              type="button"
              onClick={() => navigate(`/grupos/${prevGroup.id}`)}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium text-zinc-300 hover:text-white border border-zinc-800 bg-[#0b0b0e] hover:border-zinc-600 rounded-sm transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>{prevGroup.name}</span>
            </button>
          ) : (
            <span />
          )}
          {nextGroup && (
            <button
              type="button"
              onClick={() => navigate(`/grupos/${nextGroup.id}`)}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium text-zinc-200 hover:text-white border border-zinc-800 bg-[#0b0b0e] hover:border-zinc-600 rounded-sm transition-colors"
            >
              <span>Próximo: {nextGroup.name}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      {/* Theater Modal */}
      {theaterParticipant &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            onClick={(e) => {
              if (e.target === e.currentTarget) setTheaterParticipant(null);
            }}
            className="fixed inset-0 z-[70] bg-black/88 sm:backdrop-blur-sm flex items-center justify-center p-3 sm:p-6 overflow-hidden"
          >
            <div
              data-preserve-dark="true"
              className="w-full max-w-4xl max-h-[calc(100dvh-1.5rem)] sm:max-h-[calc(100dvh-3rem)] flex flex-col border border-zinc-800 bg-[#0b0b0f] rounded-2xl overflow-hidden shadow-2xl"
            >
              <div className="flex items-center justify-between px-4 sm:px-5 py-4 border-b border-zinc-800">
                <div className="min-w-0">
                  <p className="text-xs text-zinc-400">
                    {group.name} · {theaterParticipant.name}
                    {theaterParticipant.channelName ? ` (${theaterParticipant.channelName})` : ''}
                  </p>
                  <h3 className="font-display text-base font-semibold text-white truncate">
                    {theaterParticipant.editTitle}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setTheaterParticipant(null)}
                  aria-label="Fechar reprodutor"
                  className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center text-zinc-400 hover:text-white rounded-sm"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="p-3 sm:p-6">
                <YouTubePlayer
                  youtubeUrl={theaterParticipant.youtubeUrl}
                  title={theaterParticipant.editTitle}
                  participantName={theaterParticipant.name}
                />
              </div>
            </div>
          </div>,
          document.body,
        )}

      <VotingConfirmationModal
        open={modalOpen}
        contest={group}
        participant={selectedParticipant}
        session={voterSession}
        existingReceipt={receipt}
        onClose={() => setModalOpen(false)}
        onSuccess={(newReceipt) => {
          setReceipt(newReceipt);
          setModalOpen(false);
          setJustVotedMessage(
            `Seu voto para ${selectedParticipant?.name || 'o editor'} foi registrado com sucesso.`,
          );
          void onRefreshData?.();
        }}
      />

      {compareOpen && compareIds.length === 2 && (() => {
        const partA = groupParticipants.find((p) => p.id === compareIds[0]);
        const partB = groupParticipants.find((p) => p.id === compareIds[1]);
        if (!partA || !partB) return null;
        return (
          <ArenaCompareModal
            open
            onClose={() => setCompareOpen(false)}
            title={`${group.name} · Comparação direta`}
            subtitle={`${partA.name} × ${partB.name}`}
            participantA={partA}
            participantB={partB}
            canVoteDirectly={voteReady && !loadingVoteState}
            voteDisabledLabel={
              !votingOpen
                ? statusInfo.label
                : receipt && !group.allowVoteChange
                  ? 'Voto já utilizado neste grupo'
                  : `Aguarde ${watchTimer.remainingSec}s para votar`
            }
            onVoteParticipant={(p) => openVoteModal(p)}
          />
        );
      })()}

      {(() => {
        const opensMs = group.votingOpensAt ? Date.parse(group.votingOpensAt) : 0;
        const isWaitingOpen =
          group.votingStatus !== 'closed' && !Number.isNaN(opensMs) && opensMs > nowMs;
        const activeTimer = resolveActiveCountdown(config, groups, [], nowMs);
        const targetIso = isWaitingOpen
          ? group.votingOpensAt
          : group.votingClosesAt || activeTimer.targetIso;
        const phase = isWaitingOpen
          ? 'until_start'
          : group.votingClosesAt
            ? 'until_end'
            : activeTimer.phase;
        const isDefault =
          !isWaitingOpen && !group.votingClosesAt && activeTimer.isDefaultCycle;
        return (
          <FinalCountdownCelebration
            targetIso={targetIso}
            phase={phase}
            isDefaultCycle={isDefault}
            contestLabel={group.votingClosesAt ? `Encerramento · ${group.name}` : activeTimer.label}
          />
        );
      })()}
    </motion.div>
  );
}
