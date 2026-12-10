import {
  Award,
  CheckCircle2,
  ExternalLink,
  GitBranch,
  Play,
  Trophy,
  Vote,
  X,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useEffect, useState } from 'react';
import { CountdownTimer, resolveActiveCountdown } from '../components/CountdownTimer';
import { ParticipantAvatar } from '../components/ParticipantAvatar';
import { VideoThumbnail } from '../components/VideoThumbnail';
import { VotingConfirmationModal } from '../components/VotingConfirmationModal';
import { YouTubePlayer } from '../components/YouTubePlayer';
import {
  KNOCKOUT_LINEAGE,
  KNOCKOUT_STAGES,
  ROUND_OF_16_SEEDS,
  isSafeHttpUrl,
} from '../config/constants';
import { useRouter } from '../context/RouterContext';
import {
  fetchVoterReceipt,
  getOrInitVoterSession,
  type VoterSession,
} from '../services/votingService';
import type {
  ChampionshipConfig,
  ContestTarget,
  KnockoutStage,
  Matchup,
  Participant,
  PublishedResult,
  VoterReceipt,
} from '../types/championship';
import { getKnockoutStageLabel, getVotingStatusInfo } from '../utils/votingRules';

interface BracketPageProps {
  config: ChampionshipConfig;
  matchups: Matchup[];
  participants: Participant[];
  publishedResults: PublishedResult[];
  isPreviewDemo: boolean;
  matchupsPersisted: boolean;
}

export function BracketPage({
  config,
  matchups,
  participants,
  publishedResults,
  isPreviewDemo,
  matchupsPersisted,
}: BracketPageProps) {
  const { navigate } = useRouter();

  const defaultStage: KnockoutStage = (() => {
    const openKnockout = matchups.find(
      (m) => getVotingStatusInfo(m).effectiveStatus === 'open' && (m.participantAId || m.participantBId),
    );
    if (openKnockout) return openKnockout.stage;
    const populatedStage = matchups.find((m) => m.participantAId || m.participantBId);
    if (populatedStage) return populatedStage.stage;
    return 'round_of_16';
  })();

  const [selectedStage, setSelectedStage] = useState<KnockoutStage>(defaultStage);
  const [focusedMatchId, setFocusedMatchId] = useState<string | null>(null);
  const [voterSession, setVoterSession] = useState<VoterSession | null>(null);
  const [receiptsByContest, setReceiptsByContest] = useState<Record<string, VoterReceipt | null>>({});
  const [loadingReceipts, setLoadingReceipts] = useState(false);

  const [activeContest, setActiveContest] = useState<ContestTarget | null>(null);
  const [activeParticipant, setActiveParticipant] = useState<Participant | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [theaterParticipant, setTheaterParticipant] = useState<Participant | null>(null);
  const [justVotedBanner, setJustVotedBanner] = useState<string | null>(null);
  const [vsClickMap, setVsClickMap] = useState<Record<string, number>>({});
  const [vsQuoteToast, setVsQuoteToast] = useState<string | null>(null);

  useEffect(() => {
    if (!theaterParticipant) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setTheaterParticipant(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [theaterParticipant]);

  const stageMatchups = matchups.filter((m) => m.stage === selectedStage);

  useEffect(() => {
    let active = true;
    async function loadReceipts() {
      if (isPreviewDemo || !matchupsPersisted || stageMatchups.length === 0) {
        return;
      }
      setLoadingReceipts(true);
      try {
        const session = await getOrInitVoterSession();
        if (!active) return;
        setVoterSession(session);
        const results = await Promise.all(
          stageMatchups.map(async (m) => ({
            id: m.id,
            receipt: await fetchVoterReceipt(m.id, session.voterId),
          })),
        );
        if (!active) return;
        setReceiptsByContest((prev) => {
          const next = { ...prev };
          for (const item of results) {
            next[item.id] = item.receipt;
          }
          return next;
        });
      } catch (err) {
        console.error('Erro ao carregar recibos do chaveamento:', err);
      } finally {
        if (active) setLoadingReceipts(false);
      }
    }
    void loadReceipts();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedStage, isPreviewDemo, matchupsPersisted, matchups.length]);

  const getMatchById = (id: string) => matchups.find((m) => m.id === id);

  const getSeedLabels = (matchup: Matchup): { a: string; b: string } => {
    const r16 = ROUND_OF_16_SEEDS[matchup.id];
    if (r16) return { a: r16.seedA, b: r16.seedB };
    const lin = KNOCKOUT_LINEAGE[matchup.id];
    if (lin) return { a: lin.labelA, b: lin.labelB };
    return { a: 'Lado A', b: 'Lado B' };
  };

  const jumpToMatch = (matchup: Matchup) => {
    setSelectedStage(matchup.stage);
    setFocusedMatchId(matchup.id);
    window.setTimeout(() => {
      document.getElementById(`match-${matchup.id}`)?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    }, 60);
  };

  const openVoteForMatchup = (matchup: Matchup, participant: Participant) => {
    setActiveContest({
      id: matchup.id,
      name: matchup.label,
      votingStatus: matchup.votingStatus,
      votingOpensAt: matchup.votingOpensAt,
      votingClosesAt: matchup.votingClosesAt,
      allowVoteChange: matchup.allowVoteChange,
    });
    setActiveParticipant(participant);
    setModalOpen(true);
  };

  const renderTreeMatchNode = (matchId: string, compact = false) => {
    const m = getMatchById(matchId);
    if (!m) return null;
    const seeds = getSeedLabels(m);
    const partA = m.participantAId ? participants.find((p) => p.id === m.participantAId) : undefined;
    const partB = m.participantBId ? participants.find((p) => p.id === m.participantBId) : undefined;
    const info = getVotingStatusInfo(m);
    const isOpen = info.effectiveStatus === 'open' && !isPreviewDemo && matchupsPersisted;
    const isFocused = focusedMatchId === m.id;

    return (
      <button
        key={m.id}
        type="button"
        onClick={() => jumpToMatch(m)}
        className={`w-full text-left border rounded-sm bg-[#08080a] hover:border-zinc-500 transition-colors overflow-hidden ${
          isFocused
            ? 'border-amber-400/80'
            : isOpen
              ? 'border-amber-500/45'
              : m.stage === 'final'
                ? 'border-zinc-700'
                : 'border-zinc-800/80'
        }`}
      >
        <div className="px-2.5 py-1 border-b border-zinc-800/80 bg-[#0b0b0e] flex items-center justify-between gap-2 text-[10px] font-mono-tabular">
          <span className="text-zinc-500 uppercase">{m.id}</span>
          <span className={isOpen ? 'text-amber-400 font-medium' : 'text-zinc-500'}>
            {isOpen ? 'Aberta' : m.winnerId ? 'Definido' : 'Em breve'}
          </span>
        </div>

        <div className={compact ? 'divide-y divide-zinc-800/60 text-[11px]' : 'divide-y divide-zinc-800/60 text-xs'}>
          {[
            { part: partA, seed: seeds.a },
            { part: partB, seed: seeds.b },
          ].map((row, idx) => {
            const won = Boolean(m.winnerId && row.part && m.winnerId === row.part.id);
            return (
              <div
                key={idx}
                className={`px-2.5 py-2 flex items-center justify-between gap-2 ${
                  won ? 'bg-amber-400/10 text-amber-200 font-semibold' : ''
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  {row.part ? (
                    <ParticipantAvatar
                      name={row.part.name}
                      channelName={row.part.channelName}
                      avatarUrl={row.part.avatarUrl}
                      sizeClass="w-5 h-5"
                    />
                  ) : (
                    <span className="w-5 h-5 rounded-full border border-zinc-800 bg-[#0b0b0e] shrink-0" />
                  )}
                  <span
                    className={`truncate ${
                      row.part ? (won ? 'text-amber-200' : 'text-zinc-100') : 'text-zinc-500 font-mono-tabular'
                    }`}
                  >
                    {row.part ? row.part.name : row.seed}
                  </span>
                </div>
                <span className={`font-mono-tabular text-[10px] shrink-0 ${won ? 'text-amber-400' : 'text-zinc-500'}`}>
                  {won ? 'Venc.' : ROUND_OF_16_SEEDS[m.id] ? row.seed.replace(' Grupo ', '') : ''}
                </span>
              </div>
            );
          })}
        </div>
      </button>
    );
  };

  const renderCompetitorSide = (
    matchup: Matchup,
    participantId: string,
    seedLabel: string,
    receipt: VoterReceipt | null | undefined,
    votingOpen: boolean,
    statusLabel: string,
  ) => {
    const participant = participantId ? participants.find((p) => p.id === participantId) : undefined;
    const isWinner = Boolean(matchup.winnerId && participant && matchup.winnerId === participant.id);
    const isVotedFor = Boolean(receipt && participant && receipt.participantId === participant.id);
    const canVote =
      votingOpen && matchupsPersisted && !isPreviewDemo && (!receipt || matchup.allowVoteChange);

    if (!participant) {
      return (
        <div className="p-5 bg-[#08080a] border border-zinc-800/70 rounded-sm flex flex-col justify-center items-center text-center min-h-[210px] space-y-2">
          <span className="font-mono-tabular text-[11px] text-zinc-400">{seedLabel}</span>
          <p className="text-sm font-medium text-zinc-300">Aguardando definição</p>
          <p className="text-xs text-zinc-500 max-w-xs">
            {matchup.stage === 'round_of_16'
              ? `Vaga destinada ao ${seedLabel} na Fase de Grupos.`
              : `Aguardando resultado de ${seedLabel}.`}
          </p>
        </div>
      );
    }

    const channelTitle = participant.channelName?.trim() || participant.name;
    const hasChannelUrl = Boolean(participant.channelUrl && isSafeHttpUrl(participant.channelUrl));

    return (
      <div
        className={`border rounded-sm bg-[#08080a] flex flex-col justify-between overflow-hidden transition-colors ${
          isWinner
            ? 'border-zinc-200'
            : isVotedFor
              ? 'border-zinc-400'
              : 'border-zinc-800/80 hover:border-zinc-700'
        }`}
      >
        <div>
          <VideoThumbnail participant={participant} onWatch={() => setTheaterParticipant(participant)} />

          <div className="p-4 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <ParticipantAvatar
                  name={participant.name}
                  channelName={channelTitle}
                  avatarUrl={participant.avatarUrl}
                  sizeClass="w-10 h-10"
                />
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-mono-tabular text-[10px] text-zinc-500 shrink-0">
                      {seedLabel}
                    </span>
                    {isWinner && (
                      <span className="inline-flex items-center gap-1 text-[10px] font-medium text-zinc-100 shrink-0">
                        <Award className="w-2.5 h-2.5" />
                        <span>Venceu</span>
                      </span>
                    )}
                  </div>
                  <p className="font-display text-sm font-semibold text-white truncate">
                    {participant.name}
                  </p>
                  <p className="text-xs text-zinc-400 truncate">{channelTitle}</p>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {hasChannelUrl && (
                  <a
                    href={participant.channelUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`Canal de ${participant.name}`}
                    className="p-1.5 text-zinc-400 hover:text-white border border-zinc-800 rounded-sm transition-colors"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => navigate(`/participantes/${participant.id}`)}
                  className="px-2.5 py-1 text-[11px] text-zinc-300 hover:text-white border border-zinc-800 rounded-sm"
                >
                  Perfil
                </button>
              </div>
            </div>

            <p className="text-xs text-zinc-300 line-clamp-1">{participant.editTitle}</p>
          </div>
        </div>

        <div className="px-4 py-3 border-t border-zinc-800/80 bg-[#050506] flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setTheaterParticipant(participant)}
            className="inline-flex items-center gap-1.5 text-xs text-zinc-300 hover:text-white transition-colors"
          >
            <Play className="w-3.5 h-3.5" />
            <span>Assistir</span>
          </button>

          {isVotedFor ? (
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-zinc-100 border border-zinc-700 bg-[#121216] rounded-sm">
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>Seu voto</span>
            </span>
          ) : (
            <button
              type="button"
              disabled={!canVote || loadingReceipts}
              onClick={() => openVoteForMatchup(matchup, participant)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-sm transition-colors whitespace-nowrap ${
                canVote
                  ? 'bg-zinc-100 hover:bg-white text-zinc-950'
                  : 'bg-zinc-900 text-zinc-500 border border-zinc-800 cursor-not-allowed'
              }`}
            >
              <Vote className="w-3.5 h-3.5" />
              <span>
                {!matchupsPersisted || isPreviewDemo
                  ? 'Aguardando abertura'
                  : !votingOpen
                    ? statusLabel
                    : receipt && !matchup.allowVoteChange
                      ? 'Voto utilizado'
                      : receipt && matchup.allowVoteChange
                        ? 'Trocar voto'
                        : 'Votar neste confronto'}
              </span>
            </button>
          )}
        </div>
      </div>
    );
  };

  const finalMatchup = matchups.find((m) => m.stage === 'final');
  const champion = finalMatchup?.winnerId
    ? participants.find((p) => p.id === finalMatchup.winnerId)
    : undefined;

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
      className="max-w-7xl mx-auto px-4 sm:px-6 pt-10 space-y-10"
    >
      {/* Header */}
      <div className="space-y-4 border-b border-zinc-800/80 pb-6">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
          <div className="space-y-2">
            <p className="text-xs text-zinc-500">
              Mata-Mata · Cruzamento 1º vs 2º dos Grupos · 1 voto por dispositivo em cada confronto
            </p>
            <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-white">
              Chaveamento Eliminatório
            </h1>
            <p className="text-sm text-zinc-400 max-w-2xl leading-relaxed">
              Os dois primeiros colocados de cada grupo avançam para o chaveamento cruzado (1º de
              um grupo enfrenta o 2º de outro). Clique em qualquer duelo da árvore para assistir às
              edições e votar.
            </p>
            <div className="pt-1">
              {(() => {
                const activeTimer = resolveActiveCountdown(config, [], matchups);
                return (
                  <CountdownTimer
                    targetIso={activeTimer.targetIso}
                    label={activeTimer.label}
                    phase={activeTimer.phase}
                    variant="inline"
                  />
                );
              })()}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            {champion && (
              <div className="border border-amber-400/50 bg-[#0b0b0e] px-5 py-3 rounded-sm flex items-center gap-3">
                <Trophy className="w-5 h-5 text-amber-400 shrink-0" />
                <div>
                  <p className="text-[11px] font-mono-tabular text-amber-400">Campeão Oficial</p>
                  <p className="font-display text-sm font-bold text-white">{champion.name}</p>
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={() => navigate('/grupos')}
              className="px-4 py-2.5 text-xs font-medium text-zinc-200 hover:text-white border border-zinc-800 bg-[#0b0b0e] hover:border-zinc-600 rounded-sm whitespace-nowrap"
            >
              ← Ver Fase de Grupos (A–H)
            </button>
          </div>
        </div>
      </div>

      {(isPreviewDemo || !matchupsPersisted) && (
        <div className="border border-zinc-700 bg-[#0b0b0e] px-5 py-4 rounded-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-zinc-300">
          <p>
            O chaveamento já está estruturado no formato 1º vs 2º. As votações do mata-mata serão
            liberadas após ativar o campeonato e definir os classificados no Painel Admin.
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

      {/* Full Balanced 16-Team Tournament Bracket Tree */}
      <section className="border border-zinc-800/80 bg-[#0b0b0e] rounded-sm p-5 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-zinc-800/80 pb-4">
          <div className="flex items-center gap-2.5">
            <GitBranch className="w-4 h-4 text-zinc-300" />
            <h2 className="font-display text-base font-semibold text-white">
              Mapa Completo da Chave (Oitavas → Grande Final)
            </h2>
          </div>
          <p className="text-xs text-zinc-500">
            Clique em qualquer confronto da chave para ir direto ao duelo
          </p>
        </div>

        <div className="overflow-x-auto pb-2">
          <div className="min-w-[980px] grid grid-cols-7 gap-3 items-center">
            {/* Col 1: Left Round of 16 */}
            <div className="space-y-3">
              <p className="text-[11px] font-mono-tabular text-zinc-500 text-center">Oitavas (A–H)</p>
              {['o1', 'o2', 'o3', 'o4'].map((id) => renderTreeMatchNode(id, true))}
            </div>

            {/* Col 2: Left Quarterfinals */}
            <div className="space-y-16">
              <p className="text-[11px] font-mono-tabular text-zinc-500 text-center">Quartas</p>
              {['q1', 'q2'].map((id) => renderTreeMatchNode(id, true))}
            </div>

            {/* Col 3: Left Semifinal */}
            <div className="space-y-4">
              <p className="text-[11px] font-mono-tabular text-zinc-500 text-center">Semifinal 1</p>
              {renderTreeMatchNode('s1')}
            </div>

            {/* Col 4: Grand Final */}
            <div className="space-y-4">
              <div className="text-center space-y-1">
                <Trophy className="w-5 h-5 text-amber-400 mx-auto" />
                <p className="text-[11px] font-mono-tabular text-amber-400 font-semibold">
                  Grande Final
                </p>
              </div>
              {renderTreeMatchNode('f1')}
            </div>

            {/* Col 5: Right Semifinal */}
            <div className="space-y-4">
              <p className="text-[11px] font-mono-tabular text-zinc-500 text-center">Semifinal 2</p>
              {renderTreeMatchNode('s2')}
            </div>

            {/* Col 6: Right Quarterfinals */}
            <div className="space-y-16">
              <p className="text-[11px] font-mono-tabular text-zinc-500 text-center">Quartas</p>
              {['q3', 'q4'].map((id) => renderTreeMatchNode(id, true))}
            </div>

            {/* Col 7: Right Round of 16 */}
            <div className="space-y-3">
              <p className="text-[11px] font-mono-tabular text-zinc-500 text-center">Oitavas (B–G)</p>
              {['o5', 'o6', 'o7', 'o8'].map((id) => renderTreeMatchNode(id, true))}
            </div>
          </div>
        </div>
      </section>

      {justVotedBanner && (
        <div className="border border-zinc-700/80 bg-[#0b0b0e] px-5 py-3.5 rounded-sm flex items-center justify-between gap-3 text-xs text-zinc-200">
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="w-4 h-4 text-zinc-100 shrink-0" />
            <span>{justVotedBanner}</span>
          </div>
          <button
            type="button"
            onClick={() => setJustVotedBanner(null)}
            className="text-zinc-400 hover:text-white"
          >
            Fechar
          </button>
        </div>
      )}

      {/* Stage Filter Tabs + Detailed Confrontations */}
      <div className="space-y-6">
        <div
          role="tablist"
          aria-label="Fases do mata-mata"
          className="grid grid-cols-2 sm:grid-cols-4 gap-2"
        >
          {KNOCKOUT_STAGES.map((st, idx) => {
            const active = selectedStage === st.id;
            const stageOpenCount = matchups.filter(
              (m) => m.stage === st.id && getVotingStatusInfo(m).effectiveStatus === 'open',
            ).length;
            return (
              <button
                key={st.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSelectedStage(st.id)}
                className={`px-4 py-3 text-left rounded-sm border transition-colors ${
                  active
                    ? 'bg-zinc-100 border-zinc-100 text-zinc-950'
                    : 'bg-[#0b0b0e] border-zinc-800/80 text-zinc-300 hover:border-zinc-600'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-[11px] font-mono-tabular">
                  <span className="opacity-70">Fase 0{idx + 2}</span>
                  {stageOpenCount > 0 && (
                    <span className={active ? 'text-zinc-900 font-semibold' : 'text-zinc-200'}>
                      {stageOpenCount} aberta{stageOpenCount > 1 ? 's' : ''}
                    </span>
                  )}
                </div>
                <p className="text-xs font-semibold truncate mt-0.5">{st.label}</p>
              </button>
            );
          })}
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-xl font-semibold text-white">
              {getKnockoutStageLabel(selectedStage)}
            </h2>
            <p className="text-xs text-zinc-400 mt-1">
              {stageMatchups.length}{' '}
              {stageMatchups.length === 1 ? 'confronto decisivo' : 'confrontos diretos'} · 1 voto
              por dispositivo em cada confronto.
            </p>
          </div>
        </div>

        <div className="space-y-6">
          {stageMatchups.map((matchup) => {
            const info = getVotingStatusInfo(matchup);
            const votingOpen = info.effectiveStatus === 'open';
            const receipt = receiptsByContest[matchup.id];
            const published = publishedResults.find(
              (r) => r.groupId === matchup.id && r.published,
            );
            const seeds = getSeedLabels(matchup);

            return (
              <section
                id={`match-${matchup.id}`}
                key={matchup.id}
                className={`border rounded-sm p-5 sm:p-6 space-y-5 bg-[#0b0b0e] transition-colors ${
                  focusedMatchId === matchup.id ? 'border-zinc-400' : 'border-zinc-800/80'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800/80 pb-4">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <h3 className="font-display text-lg font-semibold text-white">
                      {matchup.label}
                    </h3>
                    <span aria-hidden="true" className="text-zinc-600">
                      ·
                    </span>
                    <span
                      className={`text-xs ${
                        votingOpen ? 'text-zinc-100 font-medium' : 'text-zinc-500'
                      }`}
                    >
                      {info.label}
                    </span>
                  </div>

                  <span className="font-mono-tabular text-xs text-zinc-500">
                    {receipt ? 'Voto registrado neste confronto' : '1 voto disponível'}
                  </span>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-11 gap-4 items-stretch">
                  <div className="lg:col-span-5">
                    {renderCompetitorSide(
                      matchup,
                      matchup.participantAId,
                      seeds.a,
                      receipt,
                      votingOpen,
                      info.label,
                    )}
                  </div>

                  <div className="lg:col-span-1 flex items-center justify-center py-1">
                    <button
                      type="button"
                      onClick={() => {
                        const nextClicks = (vsClickMap[matchup.id] || 0) + 1;
                        setVsClickMap((prev) => ({ ...prev, [matchup.id]: nextClicks }));
                        if (nextClicks >= 3) {
                          setVsQuoteToast(
                            `"No mata-mata cada corte na batida decide quem sobe no pódio." — @JPEdits00 (${matchup.label})`,
                          );
                          setVsClickMap((prev) => ({ ...prev, [matchup.id]: 0 }));
                        }
                      }}
                      title="Duelo eliminatório"
                      className="font-mono-tabular text-xs font-semibold text-zinc-400 hover:text-amber-400 px-3 py-1 border border-zinc-800 hover:border-amber-400/50 bg-[#08080a] rounded-sm transition-colors"
                    >
                      VS
                    </button>
                  </div>

                  <div className="lg:col-span-5">
                    {renderCompetitorSide(
                      matchup,
                      matchup.participantBId,
                      seeds.b,
                      receipt,
                      votingOpen,
                      info.label,
                    )}
                  </div>
                </div>

                {published && matchup.resultsPublished && (
                  <div className="border-t border-zinc-800/80 pt-4 space-y-2">
                    <div className="flex items-center justify-between text-xs text-zinc-400">
                      <span>Apuração oficial do confronto</span>
                      <span className="font-mono-tabular">
                        {published.totalVotes} votos contabilizados
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {published.standings.map((row) => (
                        <div
                          key={row.participantId}
                          className="border border-zinc-800/80 bg-[#08080a] p-3 rounded-sm space-y-1.5 text-xs"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-medium text-zinc-100 truncate">
                              {row.participantName}
                            </span>
                            <span className="font-mono-tabular text-zinc-300 shrink-0">
                              {row.votes} ({row.percentage.toFixed(1)}%)
                            </span>
                          </div>
                          <div className="h-1.5 w-full bg-zinc-900 rounded-sm overflow-hidden">
                            <div
                              style={{ width: `${Math.max(2, row.percentage)}%` }}
                              className={`h-full ${row.qualified ? 'bg-zinc-100' : 'bg-zinc-600'}`}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </section>
            );
          })}
        </div>
      </div>

      {/* Theater Modal */}
      {theaterParticipant && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/90 backdrop-blur-sm flex items-center justify-center p-4 sm:p-8"
        >
          <div className="w-full max-w-4xl border border-zinc-800 bg-[#0b0b0e] rounded-sm overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-800">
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
                className="p-2 text-zinc-400 hover:text-white rounded-sm"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-4 sm:p-6">
              <YouTubePlayer
                youtubeUrl={theaterParticipant.youtubeUrl}
                title={theaterParticipant.editTitle}
                participantName={theaterParticipant.name}
              />
            </div>
          </div>
        </div>
      )}

      {activeContest && (
        <VotingConfirmationModal
          open={modalOpen}
          contest={activeContest}
          participant={activeParticipant}
          session={voterSession}
          existingReceipt={receiptsByContest[activeContest.id] || null}
          onClose={() => setModalOpen(false)}
          onSuccess={(newReceipt) => {
            setReceiptsByContest((prev) => ({
              ...prev,
              [activeContest.id]: newReceipt,
            }));
            setModalOpen(false);
            setJustVotedBanner(
              `Voto confirmado em "${activeContest.name}" para ${activeParticipant?.name || 'participante selecionado'}.`,
            );
          }}
        />
      )}
      {vsQuoteToast && (
        <div className="fixed bottom-4 left-4 z-40 max-w-sm border border-amber-400/50 bg-[#0b0b0e]/95 backdrop-blur-sm px-4 py-3 rounded-sm text-xs text-zinc-100 shadow-xl flex items-start justify-between gap-3">
          <span>{vsQuoteToast}</span>
          <button
            type="button"
            onClick={() => setVsQuoteToast(null)}
            className="text-zinc-400 hover:text-white shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </motion.div>
  );
}
