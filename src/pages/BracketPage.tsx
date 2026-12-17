import {
  Award,
  Camera,
  CheckCircle2,
  Download,
  ExternalLink,
  GitBranch,
  Lock,
  Play,
  Trophy,
  Vote,
  X,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useEffect, useState } from 'react';
import { CountdownTimer, resolveActiveCountdown } from '../components/CountdownTimer';
import { FinalCountdownCelebration } from '../components/FinalCountdownCelebration';
import { ParticipantAvatar } from '../components/ParticipantAvatar';
import { VideoThumbnail } from '../components/VideoThumbnail';
import { VotingConfirmationModal } from '../components/VotingConfirmationModal';
import { YouTubePlayer } from '../components/YouTubePlayer';
import {
  ROUND_OF_16_SEEDS,
  ROUND_OF_32_SEEDS,
  getKnockoutStagesForFormat,
  getMatchupSeedLabels,
  isSafeHttpUrl,
} from '../config/constants';
import { useRouter } from '../context/RouterContext';
import {
  fetchAllVoterReceipts,
  getOrInitVoterSession,
  type VoterSession,
} from '../services/votingService';
import type {
  ChampionshipConfig,
  ContestTarget,
  Group,
  KnockoutStage,
  Matchup,
  Participant,
  PublishedResult,
  VoterReceipt,
} from '../types/championship';
import { exportFullBracketPng, exportMatchupCardPng } from '../utils/bracketImageExporter';
import {
  getGroupPublicState,
  getKnockoutStageLabel,
  getVotingStatusInfo,
  isKnockoutStageUnlocked,
  useNowTick,
} from '../utils/votingRules';

interface BracketPageProps {
  config: ChampionshipConfig;
  groups: Group[];
  matchups: Matchup[];
  participants: Participant[];
  publishedResults: PublishedResult[];
  isPreviewDemo: boolean;
  matchupsPersisted: boolean;
  onRefreshData?: () => Promise<void>;
}

const BRACKET_PATH_LINKS: Array<{ from: string; to: string }> = [
  { from: 'o1', to: 'q1' },
  { from: 'o2', to: 'q1' },
  { from: 'o3', to: 'q2' },
  { from: 'o4', to: 'q2' },
  { from: 'q1', to: 's1' },
  { from: 'q2', to: 's1' },
  { from: 's1', to: 'f1' },
  { from: 'o5', to: 'q3' },
  { from: 'o6', to: 'q3' },
  { from: 'o7', to: 'q4' },
  { from: 'o8', to: 'q4' },
  { from: 'q3', to: 's2' },
  { from: 'q4', to: 's2' },
  { from: 's2', to: 'f1' },
];

const ROUND_OF_32_PATH_LINKS: Array<{ from: string; to: string }> = Object.entries(
  ROUND_OF_32_SEEDS,
).map(([from, seed]) => ({ from, to: seed.nextId }));

export function BracketPage({
  config,
  groups,
  matchups,
  participants,
  publishedResults,
  isPreviewDemo,
  matchupsPersisted,
  onRefreshData,
}: BracketPageProps) {
  const { search, navigate } = useRouter();
  const nowMs = useNowTick(1000);
  const knockoutUnlocked = isKnockoutStageUnlocked(
    config,
    groups,
    matchups,
    isPreviewDemo,
    nowMs,
  );
  const stages = getKnockoutStagesForFormat(config.tournamentFormat, matchups);
  const hasRoundOf32 = stages.some((st) => st.id === 'round_of_32');

  const dueloQueryId = (() => {
    const raw = new URLSearchParams(search || '').get('duelo');
    return raw ? raw.trim().toLowerCase() : '';
  })();

  const defaultStage: KnockoutStage = (() => {
    if (dueloQueryId) {
      const target = matchups.find((m) => m.id.toLowerCase() === dueloQueryId);
      if (target) return target.stage;
    }
    const openKnockout = matchups.find(
      (m) => getVotingStatusInfo(m).effectiveStatus === 'open' && (m.participantAId || m.participantBId),
    );
    if (openKnockout) return openKnockout.stage;
    const populatedStage = matchups.find((m) => m.participantAId || m.participantBId);
    if (populatedStage) return populatedStage.stage;
    return hasRoundOf32 ? 'round_of_32' : 'round_of_16';
  })();

  const [selectedStage, setSelectedStage] = useState<KnockoutStage>(defaultStage);
  const [focusedMatchId, setFocusedMatchId] = useState<string | null>(dueloQueryId || null);
  const [hoveredMatchId, setHoveredMatchId] = useState<string | null>(null);
  const [exportingImage, setExportingImage] = useState<string | null>(null);
  const [voterSession, setVoterSession] = useState<VoterSession | null>(null);
  const [receiptsByContest, setReceiptsByContest] = useState<Record<string, VoterReceipt | null>>({});
  const [loadingReceipts, setLoadingReceipts] = useState(false);

  const [activeContest, setActiveContest] = useState<ContestTarget | null>(null);
  const [activeParticipant, setActiveParticipant] = useState<Participant | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [theaterParticipant, setTheaterParticipant] = useState<Participant | null>(null);
  const [justVotedBanner, setJustVotedBanner] = useState<string | null>(null);

  useEffect(() => {
    if (!dueloQueryId || matchups.length === 0) return;
    const target = matchups.find((m) => m.id.toLowerCase() === dueloQueryId);
    if (!target) return;
    setSelectedStage(target.stage);
    setFocusedMatchId(target.id);
    const timer = window.setTimeout(() => {
      document.getElementById(`match-${target.id}`)?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    }, 90);
    return () => window.clearTimeout(timer);
  }, [dueloQueryId, matchups]);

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
      if (!knockoutUnlocked || isPreviewDemo || !matchupsPersisted || stageMatchups.length === 0) {
        return;
      }
      setLoadingReceipts(true);
      try {
        const [session, allReceipts] = await Promise.all([
          getOrInitVoterSession(),
          fetchAllVoterReceipts(),
        ]);
        if (!active) return;
        setVoterSession(session);
        setReceiptsByContest((prev) => {
          const next = { ...prev };
          for (const m of stageMatchups) {
            next[m.id] = allReceipts[m.id] || null;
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
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [knockoutUnlocked, selectedStage, isPreviewDemo, matchupsPersisted, matchups.length]);

  const getMatchById = (id: string) => matchups.find((m) => m.id === id);

  const getSeedLabels = (matchup: Matchup): { a: string; b: string } => {
    const { seedA, seedB } = getMatchupSeedLabels(matchup.id, hasRoundOf32);
    return { a: seedA, b: seedB };
  };

  const activeTraceId = hoveredMatchId || focusedMatchId;
  const activePathLinks = hasRoundOf32
    ? [...ROUND_OF_32_PATH_LINKS, ...BRACKET_PATH_LINKS]
    : BRACKET_PATH_LINKS;

  const highlightedMatchIds = (() => {
    const set = new Set<string>();
    if (!activeTraceId) return set;
    set.add(activeTraceId);
    // Trace downstream (toward Final)
    let curDown: string | undefined = activeTraceId;
    while (curDown) {
      const next = activePathLinks.find((l) => l.from === curDown)?.to;
      if (next && !set.has(next)) {
        set.add(next);
        curDown = next;
      } else {
        curDown = undefined;
      }
    }
    // Trace upstream (feeders)
    const queue = [activeTraceId];
    while (queue.length > 0) {
      const target = queue.shift()!;
      for (const link of activePathLinks) {
        if (link.to === target && !set.has(link.from)) {
          set.add(link.from);
          queue.push(link.from);
        }
      }
    }
    return set;
  })();

  const handleDownloadFullBracket = async () => {
    setExportingImage('full');
    try {
      await exportFullBracketPng({ config, matchups, participants, publishedResults });
    } catch (err) {
      console.error('Erro ao exportar imagem do chaveamento:', err);
    } finally {
      setExportingImage(null);
    }
  };

  const handleDownloadMatchupCard = async (matchup: Matchup) => {
    setExportingImage(matchup.id);
    try {
      const seeds = getSeedLabels(matchup);
      const participantA = matchup.participantAId
        ? participants.find((p) => p.id === matchup.participantAId)
        : undefined;
      const participantB = matchup.participantBId
        ? participants.find((p) => p.id === matchup.participantBId)
        : undefined;
      await exportMatchupCardPng({
        config,
        matchup,
        participantA,
        participantB,
        seedA: seeds.a,
        seedB: seeds.b,
      });
    } catch (err) {
      console.error('Erro ao exportar foto do confronto:', err);
    } finally {
      setExportingImage(null);
    }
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
    const info = getVotingStatusInfo(m, nowMs);
    const isOpen = info.effectiveStatus === 'open' && !isPreviewDemo && matchupsPersisted;
    const isFocused = focusedMatchId === m.id;
    const isInPath = highlightedMatchIds.has(m.id);

    return (
      <button
        key={m.id}
        type="button"
        onMouseEnter={() => setHoveredMatchId(m.id)}
        onMouseLeave={() => setHoveredMatchId(null)}
        onClick={() => jumpToMatch(m)}
        className={`relative z-10 w-full text-left border rounded-sm bg-[#08080a] hover:border-amber-400/70 transition-all overflow-hidden ${
          isFocused
            ? 'border-amber-400 shadow-[0_0_24px_-10px_rgba(251,191,36,0.65)]'
            : isInPath
              ? 'border-amber-400/75 shadow-[0_0_18px_-10px_rgba(251,191,36,0.45)]'
              : isOpen
                ? 'border-amber-500/45'
                : m.stage === 'final'
                  ? 'border-amber-500/40'
                  : 'border-zinc-800/80'
        }`}
      >
        <div className="px-2.5 py-1.5 border-b border-zinc-800/80 bg-[#0b0b0e] flex items-center justify-between gap-2 text-[10px] font-mono-tabular">
          <span className="text-zinc-400 uppercase">{m.label}</span>
          <span className={isOpen ? 'text-amber-400 font-semibold' : m.winnerId ? 'text-zinc-200' : 'text-zinc-500'}>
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
                      channelUrl={row.part.channelUrl}
                      youtubeUrl={row.part.youtubeUrl}
                      sizeClass="w-5 h-5"
                    />
                  ) : (
                    <span className="w-5 h-5 rounded-full border border-dashed border-zinc-800 bg-[#0b0b0e] shrink-0" />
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
                  {won
                    ? 'Venc.'
                    : ROUND_OF_32_SEEDS[m.id] || (!hasRoundOf32 && ROUND_OF_16_SEEDS[m.id])
                      ? row.seed.replace(' Grupo ', '')
                      : ''}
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
            {matchup.stage === 'round_of_32' || (matchup.stage === 'round_of_16' && !hasRoundOf32)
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
            ? 'border-amber-400/70'
            : isVotedFor
              ? 'border-zinc-300'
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
                  channelUrl={participant.channelUrl}
                  youtubeUrl={participant.youtubeUrl}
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

  const LOCKED_MATCH_LABELS: Record<string, string> = {
    t1: '16-avos 01',
    t2: '16-avos 02',
    t3: '16-avos 03',
    t4: '16-avos 04',
    t5: '16-avos 05',
    t6: '16-avos 06',
    t7: '16-avos 07',
    t8: '16-avos 08',
    t9: '16-avos 09',
    t10: '16-avos 10',
    t11: '16-avos 11',
    t12: '16-avos 12',
    t13: '16-avos 13',
    t14: '16-avos 14',
    t15: '16-avos 15',
    t16: '16-avos 16',
    o1: 'Oitavas 01',
    o2: 'Oitavas 02',
    o3: 'Oitavas 03',
    o4: 'Oitavas 04',
    o5: 'Oitavas 05',
    o6: 'Oitavas 06',
    o7: 'Oitavas 07',
    o8: 'Oitavas 08',
    q1: 'Quartas 01',
    q2: 'Quartas 02',
    q3: 'Quartas 03',
    q4: 'Quartas 04',
    s1: 'Semifinal 01',
    s2: 'Semifinal 02',
    f1: 'Grande Final',
  };

  const renderLockedSeedNode = (matchId: string, compact = false) => {
    const r32 = ROUND_OF_32_SEEDS[matchId];
    const r16 = !hasRoundOf32 ? ROUND_OF_16_SEEDS[matchId] : undefined;
    const { seedA, seedB } = getMatchupSeedLabels(matchId, hasRoundOf32);
    const label = LOCKED_MATCH_LABELS[matchId] || matchId.toUpperCase();
    const isFinal = matchId === 'f1';
    const isInPath = highlightedMatchIds.has(matchId);

    return (
      <div
        key={matchId}
        onMouseEnter={() => setHoveredMatchId(matchId)}
        onMouseLeave={() => setHoveredMatchId(null)}
        onClick={() => setFocusedMatchId((prev) => (prev === matchId ? null : matchId))}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            setFocusedMatchId((prev) => (prev === matchId ? null : matchId));
          }
        }}
        className={`relative z-10 w-full text-left border rounded-sm bg-[#08080a] cursor-pointer transition-all overflow-hidden ${
          isInPath
            ? 'border-amber-400/80 shadow-[0_0_20px_-10px_rgba(251,191,36,0.55)]'
            : isFinal
              ? 'border-amber-500/45'
              : 'border-zinc-800/85 hover:border-zinc-600'
        }`}
      >
        <div className="px-2.5 py-1.5 border-b border-zinc-800/80 bg-[#0b0b0e] flex items-center justify-between gap-2 text-[10px] font-mono-tabular">
          <span className="text-zinc-400 uppercase">{label}</span>
          <span className="inline-flex items-center gap-1 text-zinc-500">
            <Lock className="w-2.5 h-2.5" />
            <span>{r32 || r16 ? 'Grupos' : 'Chave'}</span>
          </span>
        </div>

        <div
          className={
            compact ? 'divide-y divide-zinc-800/60 text-[11px]' : 'divide-y divide-zinc-800/60 text-xs'
          }
        >
          {[seedA, seedB].map((seedText, idx) => (
            <div key={idx} className="px-2.5 py-2 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-5 h-5 rounded-full border border-dashed border-zinc-700/90 bg-[#0b0b0e] shrink-0 flex items-center justify-center text-[9px] font-mono-tabular text-zinc-500">
                  {r32
                    ? `${idx === 0 ? r32.rankA + 1 : r32.rankB + 1}º`
                    : r16
                      ? `${idx === 0 ? '1º' : '2º'}`
                      : '•'}
                </span>
                <span className="truncate text-zinc-300 font-mono-tabular">{seedText}</span>
              </div>
              {r32 ? (
                <span className="font-mono-tabular text-[10px] text-amber-400/80 shrink-0">
                  {idx === 0 ? `${r32.rankA + 1}${r32.groupA}` : `${r32.rankB + 1}${r32.groupB}`}
                </span>
              ) : r16 ? (
                <span className="font-mono-tabular text-[10px] text-amber-400/80 shrink-0">
                  {idx === 0 ? `1${r16.groupA}` : `2${r16.groupB}`}
                </span>
              ) : null}
            </div>
          ))}
        </div>
      </div>
    );
  };

  if (!knockoutUnlocked) {
    const publishedGroupsCount = groups.filter(
      (g) => getGroupPublicState(g, isPreviewDemo, nowMs).kind === 'published',
    ).length;
    const totalGroupsCount = Math.max(1, groups.length || 8);
    const pctDone = Math.round((publishedGroupsCount / totalGroupsCount) * 100);
    const groupCountdown = resolveActiveCountdown(config, groups, [], nowMs);

    return (
      <motion.div
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
        className="max-w-7xl mx-auto px-4 sm:px-6 pt-10 space-y-8"
      >
        {/* Header with Group Stage Status + Countdown */}
        <div className="space-y-5 border-b border-zinc-800/80 pb-6">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
            <div className="space-y-2.5">
              <div className="inline-flex items-center gap-2 text-xs font-mono-tabular text-amber-400">
                <Lock className="w-3.5 h-3.5 shrink-0" />
                <span>Chaves Bloqueadas · Aguardando Fim da Fase de Grupos</span>
              </div>
              <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-white">
                Chaveamento Eliminatório (1º × 2º)
              </h1>
              <p className="text-sm text-zinc-400 max-w-2xl leading-relaxed">
                As vagas dos competidores só são preenchidas após a apuração oficial de todos os{' '}
                {totalGroupsCount} grupos. Abaixo você acompanha o desenho completo das chaves no
                cruzamento olímpico padrão (1º colocado enfrenta o 2º do grupo par).
              </p>
              <div className="pt-1">
                <CountdownTimer
                  targetIso={groupCountdown.targetIso}
                  label={groupCountdown.label}
                  phase={groupCountdown.phase}
                  isDefaultCycle={groupCountdown.isDefaultCycle}
                  variant="inline"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={() => navigate('/grupos')}
                className="px-5 py-2.5 text-xs font-semibold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-sm whitespace-nowrap shrink-0 transition-colors"
              >
                Votar nos Grupos (A–H) →
              </button>
              <button
                type="button"
                onClick={() => navigate('/resultados')}
                className="px-4 py-2.5 text-xs font-medium text-zinc-200 hover:text-white border border-zinc-800 bg-[#0b0b0e] hover:border-zinc-600 rounded-sm whitespace-nowrap shrink-0 transition-colors"
              >
                Ver Resultados
              </button>
            </div>
          </div>

          <div className="space-y-2 max-w-xl">
            <div className="flex items-center justify-between text-xs">
              <span className="text-zinc-300 font-medium">
                Apuração da Fase de Grupos para liberar confrontos
              </span>
              <span className="font-mono-tabular text-amber-400 font-semibold">
                {publishedGroupsCount}/{totalGroupsCount} grupos apurados ({pctDone}%)
              </span>
            </div>
            <div className="h-1.5 w-full bg-zinc-900 rounded-sm overflow-hidden">
              <div
                style={{ width: `${Math.max(3, pctDone)}%` }}
                className="h-full bg-amber-400 transition-all duration-300"
              />
            </div>
          </div>
        </div>

        {/* Mobile Vertical Crossover Guide (zero awkward horizontal pinching on phones) */}
        <section className="md:hidden space-y-4">
          <div className="studio-panel p-4 rounded-sm space-y-1.5">
            <p className="font-mono-tabular text-[11px] text-amber-400 uppercase font-semibold">
              {hasRoundOf32
                ? '16-avos → Oitavas · 4 classificados por grupo'
                : 'Oitavas · Cruzamento 1º × 2º'}
            </p>
            <p className="text-xs text-zinc-300 leading-relaxed">
              Veja quem enfrenta quem assim que os grupos forem apurados.
            </p>
          </div>
          {hasRoundOf32 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {Array.from({ length: 16 }, (_, i) => `t${i + 1}`).map((id) =>
                renderLockedSeedNode(id, false),
              )}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {['o1', 'o2', 'o3', 'o4', 'o5', 'o6', 'o7', 'o8'].map((id) =>
              renderLockedSeedNode(id, false),
            )}
          </div>
          <div className="grid grid-cols-1 gap-3 pt-1">
            {['q1', 'q2', 'q3', 'q4', 's1', 's2', 'f1'].map((id) =>
              renderLockedSeedNode(id, false),
            )}
          </div>
        </section>

        {/* Desktop Full Balanced 16-Slot Tournament Bracket Tree (Structural Seed Slots Only) */}
        <section className="hidden md:block studio-panel rounded-sm p-5 sm:p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-zinc-800/80 pb-4">
            <div className="flex items-center gap-2.5">
              <GitBranch className="w-4 h-4 text-amber-400 shrink-0" />
              <div>
                <h2 className="font-display text-base font-semibold text-white">
                  Mapa Completo da Chave (Oitavas → Grande Final)
                </h2>
                <p className="text-[11px] text-zinc-400">
                  Passe o mouse em qualquer confronto para iluminar o caminho até a Grande Final · 1º
                  e 2º do mesmo grupo só se reencontram na decisão.
                </p>
              </div>
            </div>
            <span className="font-mono-tabular text-[11px] text-zinc-400 shrink-0">
              Cruzamento Olímpico · Sem prévia de editores
            </span>
          </div>

          <div className="overflow-x-auto pb-2">
            <div className="relative min-w-[1040px]">
              {/* Visual Bracket Connector Paths SVG */}
              <svg
                aria-hidden="true"
                viewBox="0 0 1000 440"
                preserveAspectRatio="none"
                className="pointer-events-none absolute inset-0 w-full h-full z-0"
              >
                {(() => {
                  const centers: Record<string, { x: number; y: number }> = {
                    o1: { x: 132, y: 76 },
                    o2: { x: 132, y: 170 },
                    o3: { x: 132, y: 274 },
                    o4: { x: 132, y: 368 },
                    q1: { x: 245, y: 123 },
                    q2: { x: 245, y: 321 },
                    s1: { x: 386, y: 222 },
                    f1: { x: 500, y: 222 },
                    s2: { x: 614, y: 222 },
                    q3: { x: 755, y: 123 },
                    q4: { x: 755, y: 321 },
                    o5: { x: 868, y: 76 },
                    o6: { x: 868, y: 170 },
                    o7: { x: 868, y: 274 },
                    o8: { x: 868, y: 368 },
                  };
                  return BRACKET_PATH_LINKS.map((link) => {
                    const a = centers[link.from];
                    const b = centers[link.to];
                    if (!a || !b) return null;
                    const isPathHot =
                      highlightedMatchIds.has(link.from) && highlightedMatchIds.has(link.to);
                    const midX = (a.x + b.x) / 2;
                    const d = `M ${a.x} ${a.y} H ${midX} V ${b.y} H ${b.x}`;
                    return (
                      <path
                        key={`${link.from}-${link.to}`}
                        d={d}
                        fill="none"
                        stroke={isPathHot ? '#fbbf24' : '#27272a'}
                        strokeWidth={isPathHot ? 2.4 : 1.2}
                        strokeOpacity={isPathHot ? 0.95 : 0.9}
                      />
                    );
                  });
                })()}
              </svg>

              <div className="relative z-10 grid grid-cols-7 gap-4 items-center">
                {/* Col 1: Left Round of 16 */}
                <div className="space-y-3">
                  <p className="text-[11px] font-mono-tabular text-zinc-400 text-center">
                    Oitavas (A/C/E/G)
                  </p>
                  {['o1', 'o2', 'o3', 'o4'].map((id) => renderLockedSeedNode(id, true))}
                </div>

                {/* Col 2: Left Quarterfinals */}
                <div className="space-y-20 pl-1">
                  <p className="text-[11px] font-mono-tabular text-zinc-400 text-center">Quartas</p>
                  {['q1', 'q2'].map((id) => renderLockedSeedNode(id, true))}
                </div>

                {/* Col 3: Left Semifinal */}
                <div className="space-y-4 pl-1">
                  <p className="text-[11px] font-mono-tabular text-zinc-400 text-center">
                    Semifinal 1
                  </p>
                  {renderLockedSeedNode('s1')}
                </div>

                {/* Col 4: Grand Final */}
                <div className="space-y-4 border border-amber-500/45 bg-[#101014] p-3 rounded-sm shadow-[0_0_32px_-16px_rgba(251,191,36,0.45)]">
                  <div className="text-center space-y-1">
                    <Trophy className="w-5 h-5 text-amber-400 mx-auto" />
                    <p className="text-[11px] font-mono-tabular text-amber-400 font-semibold">
                      Grande Final
                    </p>
                  </div>
                  {renderLockedSeedNode('f1')}
                </div>

                {/* Col 5: Right Semifinal */}
                <div className="space-y-4 pr-1">
                  <p className="text-[11px] font-mono-tabular text-zinc-400 text-center">
                    Semifinal 2
                  </p>
                  {renderLockedSeedNode('s2')}
                </div>

                {/* Col 6: Right Quarterfinals */}
                <div className="space-y-20 pr-1">
                  <p className="text-[11px] font-mono-tabular text-zinc-400 text-center">Quartas</p>
                  {['q3', 'q4'].map((id) => renderLockedSeedNode(id, true))}
                </div>

                {/* Col 7: Right Round of 16 */}
                <div className="space-y-3">
                  <p className="text-[11px] font-mono-tabular text-zinc-400 text-center">
                    Oitavas (B/D/F/H)
                  </p>
                  {['o5', 'o6', 'o7', 'o8'].map((id) => renderLockedSeedNode(id, true))}
                </div>
              </div>
            </div>
          </div>
        </section>

        {hasRoundOf32 && (
          <section className="hidden md:block studio-panel rounded-sm p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-3 border-b border-zinc-800/80 pb-3">
              <div>
                <h2 className="font-display text-base font-semibold text-white">
                  16-avos de Final (32 Classificados · 4 por Grupo)
                </h2>
                <p className="text-[11px] text-zinc-400">
                  Os vencedores avançam diretamente para as Oitavas de Final (O1–O8).
                </p>
              </div>
              <span className="font-mono-tabular text-[11px] text-amber-400">16 Confrontos</span>
            </div>
            <div className="grid grid-cols-4 gap-3">
              {Array.from({ length: 16 }, (_, i) => `t${i + 1}`).map((id) =>
                renderLockedSeedNode(id, true),
              )}
            </div>
          </section>
        )}

        <FinalCountdownCelebration
          targetIso={groupCountdown.targetIso}
          phase={groupCountdown.phase}
          isDefaultCycle={groupCountdown.isDefaultCycle}
          contestLabel={groupCountdown.label}
        />
      </motion.div>
    );
  }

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
                const activeTimer = resolveActiveCountdown(config, [], matchups, nowMs);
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
              disabled={exportingImage === 'full'}
              onClick={() => void handleDownloadFullBracket()}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold bg-amber-400 hover:bg-amber-300 disabled:opacity-50 text-zinc-950 rounded-sm whitespace-nowrap shrink-0 transition-colors"
            >
              <Camera className="w-3.5 h-3.5" />
              <span>
                {exportingImage === 'full' ? 'Gerando imagem...' : 'Baixar Foto do Chaveamento'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => navigate('/grupos')}
              className="px-4 py-2.5 text-xs font-medium text-zinc-200 hover:text-white border border-zinc-800 bg-[#0b0b0e] hover:border-zinc-600 rounded-sm whitespace-nowrap shrink-0"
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

      {/* Mobile Quick Tree List (tap any card to jump to vote panel) */}
      <section className="md:hidden studio-panel rounded-sm p-4 space-y-3">
        <div className="flex items-center justify-between gap-2 border-b border-zinc-800/80 pb-3">
          <div className="flex items-center gap-2">
            <GitBranch className="w-4 h-4 text-amber-400 shrink-0" />
            <span className="text-xs font-semibold text-white">Resumo rápido das chaves</span>
          </div>
          <button
            type="button"
            disabled={exportingImage === 'full'}
            onClick={() => void handleDownloadFullBracket()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[38px] text-[11px] font-semibold border border-amber-400/50 bg-amber-400/10 text-amber-300 rounded-sm whitespace-nowrap"
          >
            <Download className="w-3 h-3" />
            <span>{exportingImage === 'full' ? 'Gerando...' : 'PNG'}</span>
          </button>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {stageMatchups.map((m) => renderTreeMatchNode(m.id, false))}
        </div>
      </section>

      {/* Desktop Full Balanced 16-Team Tournament Bracket Tree */}
      <section className="hidden md:block studio-panel rounded-sm p-5 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-zinc-800/80 pb-4">
          <div className="flex items-center gap-2.5">
            <GitBranch className="w-4 h-4 text-amber-400 shrink-0" />
            <div>
              <h2 className="font-display text-base font-semibold text-white">
                Mapa Completo da Chave (Oitavas → Grande Final)
              </h2>
              <p className="text-[11px] text-zinc-400">
                Passe o mouse em um confronto para iluminar o caminho até a Final ou baixe a foto
                completa para anunciar no canal.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              disabled={exportingImage === 'full'}
              onClick={() => void handleDownloadFullBracket()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold border border-amber-400/50 bg-amber-400/10 hover:bg-amber-400/20 text-amber-300 rounded-sm whitespace-nowrap transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{exportingImage === 'full' ? 'Gerando PNG...' : 'Foto do Chaveamento (PNG)'}</span>
            </button>
          </div>
        </div>

        <div className="overflow-x-auto pb-2">
          <div className="relative min-w-[1040px]">
            {/* Visual Bracket Connector Paths SVG */}
            <svg
              aria-hidden="true"
              viewBox="0 0 1000 440"
              preserveAspectRatio="none"
              className="pointer-events-none absolute inset-0 w-full h-full z-0"
            >
              {(() => {
                const centers: Record<string, { x: number; y: number }> = {
                  o1: { x: 132, y: 76 },
                  o2: { x: 132, y: 170 },
                  o3: { x: 132, y: 274 },
                  o4: { x: 132, y: 368 },
                  q1: { x: 245, y: 123 },
                  q2: { x: 245, y: 321 },
                  s1: { x: 386, y: 222 },
                  f1: { x: 500, y: 222 },
                  s2: { x: 614, y: 222 },
                  q3: { x: 755, y: 123 },
                  q4: { x: 755, y: 321 },
                  o5: { x: 868, y: 76 },
                  o6: { x: 868, y: 170 },
                  o7: { x: 868, y: 274 },
                  o8: { x: 868, y: 368 },
                };
                return BRACKET_PATH_LINKS.map((link) => {
                  const a = centers[link.from];
                  const b = centers[link.to];
                  if (!a || !b) return null;
                  const fromMatch = getMatchById(link.from);
                  const isPathHot =
                    highlightedMatchIds.has(link.from) && highlightedMatchIds.has(link.to);
                  const hasWinner = Boolean(fromMatch?.winnerId);
                  const midX = (a.x + b.x) / 2;
                  const d = `M ${a.x} ${a.y} H ${midX} V ${b.y} H ${b.x}`;
                  return (
                    <path
                      key={`${link.from}-${link.to}`}
                      d={d}
                      fill="none"
                      stroke={isPathHot ? '#fbbf24' : hasWinner ? '#d97706' : '#27272a'}
                      strokeWidth={isPathHot ? 2.4 : hasWinner ? 1.8 : 1.2}
                      strokeOpacity={isPathHot ? 0.95 : hasWinner ? 0.85 : 0.9}
                    />
                  );
                });
              })()}
            </svg>

            <div className="relative z-10 grid grid-cols-7 gap-4 items-center">
              {/* Col 1: Left Round of 16 */}
              <div className="space-y-3">
                <p className="text-[11px] font-mono-tabular text-zinc-400 text-center">
                  Oitavas (A/C/E/G)
                </p>
                {['o1', 'o2', 'o3', 'o4'].map((id) => renderTreeMatchNode(id, true))}
              </div>

              {/* Col 2: Left Quarterfinals */}
              <div className="space-y-20 pl-1">
                <p className="text-[11px] font-mono-tabular text-zinc-400 text-center">Quartas</p>
                {['q1', 'q2'].map((id) => renderTreeMatchNode(id, true))}
              </div>

              {/* Col 3: Left Semifinal */}
              <div className="space-y-4 pl-1">
                <p className="text-[11px] font-mono-tabular text-zinc-400 text-center">Semifinal 1</p>
                {renderTreeMatchNode('s1')}
              </div>

              {/* Col 4: Grand Final */}
              <div className="space-y-4 border border-amber-500/45 bg-[#101014] p-3 rounded-sm shadow-[0_0_32px_-16px_rgba(251,191,36,0.45)]">
                <div className="text-center space-y-1">
                  <Trophy className="w-5 h-5 text-amber-400 mx-auto" />
                  <p className="text-[11px] font-mono-tabular text-amber-400 font-semibold">
                    Grande Final
                  </p>
                </div>
                {renderTreeMatchNode('f1')}
              </div>

              {/* Col 5: Right Semifinal */}
              <div className="space-y-4 pr-1">
                <p className="text-[11px] font-mono-tabular text-zinc-400 text-center">Semifinal 2</p>
                {renderTreeMatchNode('s2')}
              </div>

              {/* Col 6: Right Quarterfinals */}
              <div className="space-y-20 pr-1">
                <p className="text-[11px] font-mono-tabular text-zinc-400 text-center">Quartas</p>
                {['q3', 'q4'].map((id) => renderTreeMatchNode(id, true))}
              </div>

              {/* Col 7: Right Round of 16 */}
              <div className="space-y-3">
                <p className="text-[11px] font-mono-tabular text-zinc-400 text-center">
                  Oitavas (B/D/F/H)
                </p>
                {['o5', 'o6', 'o7', 'o8'].map((id) => renderTreeMatchNode(id, true))}
              </div>
            </div>
          </div>
        </div>
      </section>

      {hasRoundOf32 && (
        <section className="hidden md:block studio-panel rounded-sm p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between gap-3 border-b border-zinc-800/80 pb-3">
            <div>
              <h2 className="font-display text-base font-semibold text-white">
                16-avos de Final (T1–T16)
              </h2>
              <p className="text-[11px] text-zinc-400">
                Clique em qualquer confronto para abrir o duelo correspondente ou trace o caminho até a Final.
              </p>
            </div>
            <span className="font-mono-tabular text-[11px] text-amber-400">
              {matchups.filter((m) => m.stage === 'round_of_32').length} confrontos
            </span>
          </div>
          <div className="grid grid-cols-4 gap-3">
            {Array.from({ length: 16 }, (_, i) => `t${i + 1}`).map((id) =>
              renderTreeMatchNode(id, true),
            )}
          </div>
        </section>
      )}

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
          className={`grid gap-2 ${
            stages.length >= 5 ? 'grid-cols-2 sm:grid-cols-5' : 'grid-cols-2 sm:grid-cols-4'
          }`}
        >
          {stages.map((st, idx) => {
            const active = selectedStage === st.id;
            const stageOpenCount = matchups.filter(
              (m) => m.stage === st.id && getVotingStatusInfo(m, nowMs).effectiveStatus === 'open',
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
                  <span className="opacity-70">Fase 0{idx + 1}</span>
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
            const info = getVotingStatusInfo(matchup, nowMs);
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

                  <div className="flex flex-wrap items-center gap-3">
                    <span className="font-mono-tabular text-xs text-zinc-500">
                      {receipt ? 'Voto registrado neste confronto' : '1 voto disponível'}
                    </span>
                    <button
                      type="button"
                      disabled={exportingImage === matchup.id}
                      onClick={() => void handleDownloadMatchupCard(matchup)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-medium border border-zinc-700 hover:border-amber-400/60 bg-[#121216] text-zinc-200 hover:text-white rounded-sm whitespace-nowrap transition-colors"
                    >
                      <Camera className="w-3 h-3 text-amber-400" />
                      <span>
                        {exportingImage === matchup.id ? 'Gerando...' : 'Foto do Confronto (PNG)'}
                      </span>
                    </button>
                  </div>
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
                    <span className="font-mono-tabular text-xs font-semibold text-zinc-400 px-3 py-1 border border-zinc-800 bg-[#08080a] rounded-sm">
                      VS
                    </span>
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

                {published && matchup.resultsPublished ? (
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
                              className={`h-full ${row.qualified ? 'bg-amber-400' : 'bg-zinc-600'}`}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="border-t border-zinc-800/70 pt-3 flex items-center gap-2 text-[11px] text-zinc-500">
                    <Lock className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      Voto secreto — os votos do confronto ficam ocultos até a liberação oficial do organizador.
                    </span>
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
            void onRefreshData?.();
          }}
        />
      )}

      {(() => {
        const activeTimer = resolveActiveCountdown(config, [], matchups, nowMs);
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
