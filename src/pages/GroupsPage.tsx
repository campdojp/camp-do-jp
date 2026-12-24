import { ArrowRight, CheckCircle2, Lock, Search, Vote, X } from 'lucide-react';
import { motion } from 'motion/react';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { CountdownTimer, resolveActiveCountdown } from '../components/CountdownTimer';
import { FinalCountdownCelebration } from '../components/FinalCountdownCelebration';
import { ParticipantCard } from '../components/ParticipantCard';
import { SkeletonGrid } from '../components/SkeletonGrid';
import { VoteWatchGateBar, useVoteWatchTimer } from '../components/VoteWatchGate';
import { VotingConfirmationModal } from '../components/VotingConfirmationModal';
import { YouTubePlayer } from '../components/YouTubePlayer';
import { useRouter } from '../context/RouterContext';
import {
  getOrInitVoterSession,
  subscribeVoterReceipts,
  type VoterSession,
} from '../services/votingService';
import type { ChampionshipConfig, Group, Participant, VoterReceipt } from '../types/championship';
import { matchesParticipantSearch } from '../utils/tournamentInsights';
import { getGroupPublicState, getVotingStatusInfo, useNowTick } from '../utils/votingRules';

interface GroupsPageProps {
  config: ChampionshipConfig;
  groups: Group[];
  participants: Participant[];
  loading: boolean;
  isPreviewDemo: boolean;
}

type GroupFilter = 'all' | 'open' | 'scheduled' | 'closed';

export function GroupsPage({
  config,
  groups,
  participants,
  loading,
  isPreviewDemo,
}: GroupsPageProps) {
  const { navigate } = useRouter();
  const [selectedGroupId, setSelectedGroupId] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<GroupFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [theaterParticipant, setTheaterParticipant] = useState<Participant | null>(null);

  const [voterSession, setVoterSession] = useState<VoterSession | null>(null);
  const [receiptsByGroup, setReceiptsByGroup] = useState<Record<string, VoterReceipt | null>>({});
  const [loadingReceipts, setLoadingReceipts] = useState(false);

  const [votingGroup, setVotingGroup] = useState<Group | null>(null);
  const [votingParticipant, setVotingParticipant] = useState<Participant | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [justVotedBanner, setJustVotedBanner] = useState<string | null>(null);

  useEffect(() => {
    if (!theaterParticipant) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setTheaterParticipant(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [theaterParticipant]);

  const groupIdsKey = groups.map((g) => g.id).join(',');

  useEffect(() => {
    if (isPreviewDemo || !groupIdsKey) {
      setLoadingReceipts(false);
      return;
    }
    const ids = groupIdsKey.split(',').filter(Boolean);
    const unsubscribe = subscribeVoterReceipts((snap) => {
      if (snap.session) setVoterSession(snap.session);
      const map: Record<string, VoterReceipt | null> = {};
      for (const id of ids) {
        map[id] = snap.receipts[id] || null;
      }
      setReceiptsByGroup(map);
      if (snap.synced) {
        setLoadingReceipts(false);
      }
    });

    setLoadingReceipts(true);
    void getOrInitVoterSession()
      .catch((err) => {
        console.error('Erro ao carregar sessão de votação:', err);
      })
      .finally(() => {
        setLoadingReceipts(false);
      });

    return unsubscribe;
  }, [groupIdsKey, isPreviewDemo]);

  const nowMs = useNowTick(1000);

  const countByStatus = {
    all: groups.length,
    open: groups.filter((g) => getVotingStatusInfo(g, nowMs).effectiveStatus === 'open').length,
    scheduled: groups.filter((g) => getVotingStatusInfo(g, nowMs).effectiveStatus === 'scheduled')
      .length,
    closed: groups.filter((g) => getVotingStatusInfo(g, nowMs).effectiveStatus === 'closed').length,
  };

  const nextUnvotedOpenGroup = groups.find(
    (g) => !receiptsByGroup[g.id] && getVotingStatusInfo(g, nowMs).effectiveStatus === 'open',
  );

  const trimmedQuery = searchQuery.trim();
  const jumpToGroup = (groupId: string) => {
    setStatusFilter('all');
    setSearchQuery('');
    setSelectedGroupId(groupId);
    window.setTimeout(() => {
      document.getElementById(`grupo-${groupId}`)?.scrollIntoView({
        behavior: 'smooth',
        block: 'start',
      });
    }, 80);
  };

  const filteredGroups = groups
    .filter((g) => {
      if (selectedGroupId !== 'all' && g.id !== selectedGroupId) return false;
      const status = getVotingStatusInfo(g, nowMs).effectiveStatus;
      if (statusFilter !== 'all' && status !== statusFilter) return false;
      if (trimmedQuery) {
        const groupMatches = g.name.toLowerCase().includes(trimmedQuery.toLowerCase());
        if (groupMatches) return true;
        return participants.some(
          (p) => p.groupId === g.id && matchesParticipantSearch(p, trimmedQuery),
        );
      }
      return true;
    })
    .sort((a, b) => {
      if (!config.autoSortOpenGroupsFirst) return a.order - b.order;
      const aOpen = getVotingStatusInfo(a, nowMs).effectiveStatus === 'open' ? 1 : 0;
      const bOpen = getVotingStatusInfo(b, nowMs).effectiveStatus === 'open' ? 1 : 0;
      return bOpen - aOpen || a.order - b.order;
    });

  const hasOpenUnvotedGroup = !isPreviewDemo && Boolean(nextUnvotedOpenGroup);
  const watchTimer = useVoteWatchTimer(
    'groups-overview',
    config.minWatchSecondsBeforeVote,
    hasOpenUnvotedGroup && !loadingReceipts,
  );

  const openVoteModal = (group: Group, participant: Participant) => {
    const existing = receiptsByGroup[group.id] || null;
    if (!existing && !watchTimer.unlocked) return;
    setVotingGroup(group);
    setVotingParticipant(participant);
    setModalOpen(true);
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
      className="max-w-6xl mx-auto px-4 sm:px-6 pt-8 sm:pt-10 space-y-8 sm:space-y-10"
    >
      {/* Header & Group Selector */}
      <div className="space-y-6 border-b border-zinc-800/80 pb-6">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-5">
          <div className="space-y-2.5">
            <p className="text-xs font-mono-tabular text-amber-400">
              {groups.length} chaves · 1 voto secreto por dispositivo em cada grupo
            </p>
            <h1 className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight text-white">
              Votação nos Grupos
            </h1>
            <p className="text-sm text-zinc-300 max-w-2xl leading-relaxed">
              {config.publicVoteBannerText?.trim() || (
                <>
                  1. Assista às edições direto pelo player · 2. Clique em{' '}
                  <span className="text-white font-semibold">Votar</span> no seu favorito · 3. Os
                  totais ficam em sigilo até a apuração oficial.
                </>
              )}
            </p>
            <div className="pt-1">
              {(() => {
                const selectedGroupObj =
                  selectedGroupId !== 'all'
                    ? groups.find((g) => g.id === selectedGroupId)
                    : undefined;
                if (selectedGroupObj) {
                  const opensMs = selectedGroupObj.votingOpensAt
                    ? Date.parse(selectedGroupObj.votingOpensAt)
                    : 0;
                  if (
                    selectedGroupObj.votingStatus !== 'closed' &&
                    !Number.isNaN(opensMs) &&
                    opensMs > nowMs
                  ) {
                    return (
                      <CountdownTimer
                        targetIso={selectedGroupObj.votingOpensAt}
                        label={`Início · ${selectedGroupObj.name}`}
                        phase="until_start"
                        variant="inline"
                      />
                    );
                  }
                  if (selectedGroupObj.votingClosesAt) {
                    return (
                      <CountdownTimer
                        targetIso={selectedGroupObj.votingClosesAt}
                        label={`Encerramento · ${selectedGroupObj.name}`}
                        phase="until_end"
                        variant="inline"
                      />
                    );
                  }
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
          </div>

          <div
            role="tablist"
            aria-label="Filtrar grupos por status"
            className="grid grid-cols-2 sm:inline-flex items-center gap-1 p-1 border border-zinc-800 bg-[#0b0b0e] rounded-xl w-full sm:w-auto self-start lg:self-auto"
          >
            {[
              { id: 'all', label: `Todos (${countByStatus.all})` },
              { id: 'open', label: `Abertos (${countByStatus.open})` },
              { id: 'scheduled', label: `Agendados (${countByStatus.scheduled})` },
              { id: 'closed', label: `Encerrados (${countByStatus.closed})` },
            ].map((tab) => {
              const active = statusFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  role="tab"
                  aria-selected={active}
                  type="button"
                  onClick={() => setStatusFilter(tab.id as GroupFilter)}
                  className={`px-3 py-2 min-h-[40px] text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                    active ? 'bg-zinc-100 text-zinc-950 font-semibold' : 'text-zinc-400 hover:text-zinc-100'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Interactive Group Picker + Device Progress Tracker */}
        {!loading && groups.length > 0 && (() => {
          const votedTotal = Object.values(receiptsByGroup).filter(Boolean).length;
          const pct = Math.round((votedTotal / Math.max(1, groups.length)) * 100);
          return (
            <div className="studio-panel p-4 sm:p-5 rounded-xl space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-zinc-200 font-medium">
                  Seu progresso neste dispositivo:{' '}
                  <strong className="font-mono-tabular text-amber-400">
                    {votedTotal}/{groups.length} grupos votados ({pct}%)
                  </strong>
                </span>
                <span className="inline-flex items-center gap-1.5 text-zinc-400">
                  <Lock className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  <span>Voto secreto · Resultados só após liberação oficial</span>
                </span>
              </div>
              {nextUnvotedOpenGroup && !loadingReceipts && (
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs bg-[#08080a] border border-amber-400/35 px-3.5 py-2.5 rounded-lg shadow-[0_0_20px_-14px_rgba(251,191,36,0.5)]">
                  <span className="text-zinc-300">
                    Próxima chave pendente:{' '}
                    <strong className="text-white">{nextUnvotedOpenGroup.name}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => jumpToGroup(nextUnvotedOpenGroup.id)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[38px] text-xs font-semibold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-lg transition-colors whitespace-nowrap shrink-0 shadow-[0_6px_18px_-10px_rgba(251,191,36,0.75)]"
                  >
                    <span>Ir para {nextUnvotedOpenGroup.name}</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
              <div className="relative">
                <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    if (e.target.value.trim() && selectedGroupId !== 'all') {
                      setSelectedGroupId('all');
                    }
                  }}
                  placeholder="Buscar editor, canal ou título da edit..."
                  aria-label="Buscar editor, canal ou título da edit"
                  className="w-full min-h-[42px] pl-10 pr-10 rounded-lg border border-zinc-800 bg-[#08080c] text-xs sm:text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-amber-400/70 focus:ring-2 focus:ring-amber-400/15 transition-colors"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Limpar busca"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 w-7 h-7 rounded-md text-zinc-400 hover:text-white hover:bg-zinc-800 inline-flex items-center justify-center transition-colors"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              <div className="h-2 w-full bg-zinc-900 rounded-full overflow-hidden">
                <div
                  style={{ width: `${pct}%` }}
                  className="h-full bg-gradient-to-r from-amber-500 to-amber-300 rounded-full transition-all duration-300 shadow-[0_0_12px_rgba(251,191,36,0.55)]"
                />
              </div>
              <div className="flex flex-nowrap overflow-x-auto pb-1 sm:flex-wrap sm:overflow-visible items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => setSelectedGroupId('all')}
                  className={`px-3.5 py-2.5 min-h-[44px] border rounded-lg font-medium transition-colors whitespace-nowrap shrink-0 ${
                    selectedGroupId === 'all'
                      ? 'border-zinc-100 bg-zinc-100 text-zinc-950'
                      : 'border-zinc-800/80 bg-[#050506] text-zinc-300 hover:text-white hover:border-zinc-600'
                  }`}
                >
                  Todos (A–H)
                </button>

                {groups.map((g) => {
                  const active = selectedGroupId === g.id;
                  const hasVoted = Boolean(receiptsByGroup[g.id]);
                  const gStatus = getVotingStatusInfo(g, nowMs);
                  const realCount = participants.filter((p) => p.groupId === g.id && !p.isDemo).length;
                  const totalCount = participants.filter((p) => p.groupId === g.id).length;
                  return (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => setSelectedGroupId(g.id)}
                      className={`px-3.5 py-2.5 min-h-[44px] border rounded-lg font-mono-tabular transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                        active
                          ? 'border-zinc-100 bg-zinc-100 text-zinc-950 font-semibold'
                          : hasVoted
                            ? 'border-amber-500/45 bg-[#121216] text-amber-300 hover:border-amber-400/70'
                            : gStatus.effectiveStatus === 'open'
                              ? 'border-zinc-700 bg-[#050506] text-zinc-200 hover:border-zinc-500'
                              : 'border-zinc-800/80 bg-[#050506] text-zinc-500 hover:text-zinc-300'
                      }`}
                    >
                      <span>Grupo {g.letter}</span>
                      <span className={active ? 'text-zinc-700' : 'text-zinc-500'}>
                        ({realCount > 0 ? realCount : totalCount})
                      </span>
                      {hasVoted && (
                        <CheckCircle2
                          className={`w-3.5 h-3.5 shrink-0 ${active ? 'text-zinc-900' : 'text-amber-400'}`}
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })()}
      </div>

      {isPreviewDemo && (
        <div className="border border-zinc-700 bg-[#0b0b0e] px-5 py-4 rounded-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          <p className="text-zinc-300">
            A votação ainda não foi ativada no banco de dados. Se você é o organizador, entre no{' '}
            <span className="text-white font-medium">Admin</span> e clique em{' '}
            <span className="text-white font-medium">Ativar Campeonato Agora</span>.
          </p>
          <button
            type="button"
            onClick={() => navigate('/admin')}
            className="px-4 py-2 text-xs font-semibold bg-zinc-100 hover:bg-white text-zinc-950 rounded-sm whitespace-nowrap shrink-0 self-start sm:self-auto"
          >
            Ir para Admin
          </button>
        </div>
      )}

      {justVotedBanner && (() => {
        const nextPendingGroup = groups.find(
          (g) => !receiptsByGroup[g.id] && getVotingStatusInfo(g, nowMs).effectiveStatus === 'open',
        );
        return (
          <div className="border border-amber-500/50 bg-[#0b0b0e] px-5 py-4 rounded-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-zinc-100">
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-amber-400 shrink-0" />
              <span>{justVotedBanner}</span>
            </div>
            <div className="flex flex-wrap items-center gap-3 shrink-0">
              {nextPendingGroup && (
                <button
                  type="button"
                  onClick={() => {
                    jumpToGroup(nextPendingGroup.id);
                    setJustVotedBanner(null);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-amber-400 hover:bg-amber-300 text-zinc-950 font-semibold rounded-sm transition-colors"
                >
                  <span>Votar no próximo aberto ({nextPendingGroup.name})</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={() => setJustVotedBanner(null)}
                className="text-zinc-400 hover:text-white"
              >
                Fechar
              </button>
            </div>
          </div>
        );
      })()}

      {hasOpenUnvotedGroup && !loading && (
        <VoteWatchGateBar
          timer={watchTimer}
          label="Assista às edits antes de registrar seu voto nos grupos"
        />
      )}

      {loading ? (
        <div className="space-y-12">
          <SkeletonGrid count={4} />
          <SkeletonGrid count={4} />
        </div>
      ) : filteredGroups.length === 0 ? (
        <div className="border border-zinc-800 bg-[#0b0b0e] rounded-sm p-12 text-center space-y-3">
          <p className="font-display text-lg font-medium text-white">
            {trimmedQuery
              ? `Nenhum editor encontrado para "${trimmedQuery}"`
              : 'Nenhum grupo encontrado para este filtro'}
          </p>
          <button
            type="button"
            onClick={() => {
              setSelectedGroupId('all');
              setStatusFilter('all');
              setSearchQuery('');
            }}
            className="px-4 py-2 text-xs font-medium text-zinc-200 border border-zinc-700 rounded-sm hover:border-zinc-500"
          >
            Limpar filtros e mostrar todos
          </button>
        </div>
      ) : (
        <div className="space-y-14">
          {filteredGroups.map((group) => {
            const pubState = getGroupPublicState(group, isPreviewDemo, nowMs);
            const votingOpen = pubState.kind === 'open';
            const receipt = receiptsByGroup[group.id] || null;
            const allGroupParticipants = participants
              .filter((p) => p.groupId === group.id)
              .sort((a, b) => a.slotOrder - b.slotOrder);
            const groupParticipants =
              trimmedQuery && !group.name.toLowerCase().includes(trimmedQuery.toLowerCase())
                ? allGroupParticipants.filter((p) => matchesParticipantSearch(p, trimmedQuery))
                : allGroupParticipants;
            const votedEditor = receipt
              ? groupParticipants.find((p) => p.id === receipt.participantId)
              : null;

            return (
              <motion.section
                key={group.id}
                id={`grupo-${group.id}`}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.18 }}
                className="space-y-5 scroll-mt-24"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-zinc-800/80 pb-4">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <h2 className="font-display text-2xl font-semibold text-white">
                        {group.name}
                      </h2>
                      <span aria-hidden="true" className="text-zinc-600">
                        ·
                      </span>
                      <span
                        className={`text-xs ${
                          votingOpen
                            ? 'text-emerald-400 font-medium'
                            : pubState.kind === 'published'
                              ? 'text-amber-400 font-medium'
                              : pubState.kind === 'scheduled'
                                ? 'text-zinc-300'
                                : 'text-zinc-500'
                        }`}
                      >
                        {pubState.label}
                      </span>
                    </div>
                    <p className="text-xs text-zinc-400">
                      {votedEditor
                        ? `Seu voto secreto neste grupo foi registrado para ${votedEditor.name}.`
                        : votingOpen
                          ? 'Assista às edições e escolha 1 participante para votar · Contagem oculta até liberação.'
                          : pubState.kind === 'scheduled'
                            ? `${pubState.detail} · Você já pode assistir às edições`
                            : `${groupParticipants.length} participantes · ${pubState.detail}`}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => navigate(`/grupos/${group.id}`)}
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-zinc-200 border border-zinc-800 bg-[#0b0b0e] hover:border-amber-400/50 hover:text-white rounded-lg transition-colors self-start sm:self-auto whitespace-nowrap"
                  >
                    <span>Abrir página do {group.name}</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>

                {groupParticipants.length > 0 ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                    {groupParticipants.map((participant) => {
                      const isVotedFor = receipt?.participantId === participant.id;
                      const canVote =
                        votingOpen && (!receipt || group.allowVoteChange) && !loadingReceipts;
                      const voteReady = canVote && (Boolean(receipt) || watchTimer.unlocked);

                      return (
                        <ParticipantCard
                          key={participant.id}
                          participant={participant}
                          group={group}
                          onWatch={(p) => setTheaterParticipant(p)}
                          footerSlot={
                            isVotedFor ? (
                              <span className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-emerald-300 border border-emerald-500/40 bg-emerald-500/10 rounded-sm whitespace-nowrap">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>Seu voto</span>
                              </span>
                            ) : (
                              <button
                                type="button"
                                disabled={!voteReady}
                                onClick={() => openVoteModal(group, participant)}
                                className={`min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold rounded-lg transition-colors whitespace-nowrap ${
                                  voteReady
                                    ? 'bg-amber-400 hover:bg-amber-300 text-zinc-950 shadow-[0_6px_18px_-10px_rgba(251,191,36,0.75)]'
                                    : 'bg-zinc-900 text-zinc-400 border border-zinc-800 cursor-not-allowed'
                                }`}
                              >
                                <Vote className="w-3.5 h-3.5" />
                                <span
                                  className={
                                    canVote && !receipt && !watchTimer.unlocked
                                      ? 'font-mono-tabular'
                                      : ''
                                  }
                                >
                                  {isPreviewDemo
                                    ? 'Ativar no Admin'
                                    : !votingOpen
                                      ? pubState.kind === 'scheduled'
                                        ? 'Abre em breve'
                                        : 'Encerrado'
                                      : receipt && !group.allowVoteChange
                                        ? 'Já votou'
                                        : !receipt && !watchTimer.unlocked
                                          ? `Aguarde ${watchTimer.remainingSec}s`
                                          : receipt && group.allowVoteChange
                                            ? 'Trocar voto'
                                            : 'Votar'}
                                </span>
                              </button>
                            )
                          }
                        />
                      );
                    })}
                  </div>
                ) : (
                  <div className="border border-zinc-800/80 bg-[#0b0b0e] rounded-sm p-8 text-center text-xs text-zinc-500">
                    Nenhum participante cadastrado neste grupo ainda.
                  </div>
                )}
              </motion.section>
            );
          })}
        </div>
      )}

      {/* Theater Video Player Modal */}
      {theaterParticipant &&
        typeof document !== 'undefined' &&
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
                    {theaterParticipant.name}
                    {theaterParticipant.channelName ? ` · ${theaterParticipant.channelName}` : ''}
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

      {votingGroup && (
        <VotingConfirmationModal
          open={modalOpen}
          contest={votingGroup}
          participant={votingParticipant}
          session={voterSession}
          existingReceipt={receiptsByGroup[votingGroup.id] || null}
          onClose={() => setModalOpen(false)}
          onSuccess={(newReceipt) => {
            setReceiptsByGroup((prev) => ({
              ...prev,
              [votingGroup.id]: newReceipt,
            }));
            setModalOpen(false);
            setJustVotedBanner(
              `Voto confirmado no ${votingGroup.name} para ${votingParticipant?.name || 'o editor'}. Você também pode votar nos demais grupos abertos.`,
            );
          }}
        />
      )}

      {(() => {
        const activeTimer = resolveActiveCountdown(config, groups, [], nowMs);
        return (
          <FinalCountdownCelebration
            targetIso={activeTimer.targetIso}
            phase={activeTimer.phase}
            isDefaultCycle={activeTimer.isDefaultCycle}
            contestLabel={activeTimer.label}
          />
        );
      })()}
    </motion.div>
  );
}
