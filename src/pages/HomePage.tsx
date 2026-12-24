import {
  ArrowRight,
  BellRing,
  CheckCircle2,
  Clock,
  Film,
  Loader2,
  Lock,
  MessageSquare,
  MessageSquarePlus,
  Play,
  RefreshCw,
  Scale,
  ShieldCheck,
  Sliders,
  Sparkles,
  Trophy,
  Vote,
  Wrench,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArenaCompareModal } from '../components/ArenaCompareModal';
import { CountdownTimer, resolveActiveCountdown } from '../components/CountdownTimer';
import { FinalCountdownCelebration } from '../components/FinalCountdownCelebration';
import { LiveCommunityDeck } from '../components/LiveCommunityDeck';
import { NewYearSpoilerBanner } from '../components/NewYearSpoilerBanner';
import { ParticipantAvatar } from '../components/ParticipantAvatar';
import { PartnerCornerWidget } from '../components/PartnerCornerWidget';
import { TiebreakerSpotlight } from '../components/TiebreakerSpotlight';
import { VideoThumbnail } from '../components/VideoThumbnail';
import { VotingConfirmationModal } from '../components/VotingConfirmationModal';
import { YouTubePlayer } from '../components/YouTubePlayer';
import { applyParticipantStageVideo, getMatchupSeedLabels } from '../config/constants';
import { useRouter } from '../context/RouterContext';
import { useTheme } from '../context/ThemeContext';
import { triggerFireworksBurst } from '../components/SeasonalAtmosphere';
import { resolveFocusCandidateIds, resolveFocusScope } from '../server/votingFocusRotation';
import { saveChampionshipConfig } from '../services/championshipService';
import {
  fetchAllVoterReceipts,
  getOrInitVoterSession,
  type VoterSession,
} from '../services/votingService';
import type {
  AuthSessionState,
  ChampionshipConfig,
  ContestTarget,
  Group,
  Matchup,
  Participant,
  PublishedResult,
  VoterReceipt,
} from '../types/championship';
import {
  getChampionshipStatusLabel,
  getGroupPublicState,
  getKnockoutStageLabel,
  getVotingStatusInfo,
  isKnockoutStageUnlocked,
  resolvePreRegistrationSlots,
  resolveRegistrationMode,
  useNowTick,
} from '../utils/votingRules';

interface HomePageProps {
  authSession: AuthSessionState;
  config: ChampionshipConfig;
  groups: Group[];
  matchups: Matchup[];
  participants: Participant[];
  publishedResults?: PublishedResult[];
  isPreviewDemo: boolean;
  serverClockOffsetMs?: number;
  onRefreshData?: () => Promise<void> | void;
  onSecretTrigger?: () => void;
}

function formatFocusCountdown(ms: number): string {
  const safeSeconds = Math.max(0, Math.ceil(ms / 1000));
  const hours = Math.floor(safeSeconds / 3600);
  const mins = Math.floor((safeSeconds % 3600) / 60);
  const secs = safeSeconds % 60;
  const pad = (v: number) => String(v).padStart(2, '0');
  return hours > 0 ? `${hours}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}

export function HomePage({
  authSession,
  config,
  groups,
  matchups,
  participants,
  publishedResults = [],
  isPreviewDemo,
  serverClockOffsetMs = 0,
  onRefreshData,
  onSecretTrigger,
}: HomePageProps) {
  const { navigate } = useRouter();
  const { theme, setTheme, availableThemes } = useTheme();
  const [theaterParticipant, setTheaterParticipant] = useState<Participant | null>(null);
  const [votedGroupIds, setVotedGroupIds] = useState<Record<string, boolean>>({});
  const [tbReceipts, setTbReceipts] = useState<Record<string, VoterReceipt | null>>({});
  const [tbSession, setTbSession] = useState<VoterSession | null>(null);
  const [tbContest, setTbContest] = useState<ContestTarget | null>(null);
  const [tbParticipant, setTbParticipant] = useState<Participant | null>(null);
  const [tbModalOpen, setTbModalOpen] = useState(false);
  const [groupFilterTab, setGroupFilterTab] = useState<'all' | 'open' | 'pending'>('all');
  const [showAllVideos, setShowAllVideos] = useState(false);
  const [seasonalBannerDismissed, setSeasonalBannerDismissed] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('campjp_seasonal_themes_dismissed_v1') === '1';
    } catch {
      return false;
    }
  });
  const natalAvailable = availableThemes.some((t) => t.id === 'natal');
  const anoNovoAvailable = availableThemes.some((t) => t.id === 'anonovo');
  const [organizerMenuOpen, setOrganizerMenuOpen] = useState(false);
  const [organizerBusy, setOrganizerBusy] = useState<'chat' | 'maintenance' | 'refresh' | null>(null);
  const [organizerNotice, setOrganizerNotice] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);
  const isOrganizer = Boolean(authSession.isAdmin);
  const chronoClickCountRef = useRef(0);
  const chronoTimerRef = useRef<number | null>(null);
  const triggeredFocusSwitchRef = useRef<number>(0);
  const [homeCompareOpen, setHomeCompareOpen] = useState(false);

  const handleOrganizerToggle = async (field: 'liveChatLocked' | 'maintenanceMode') => {
    if (!isOrganizer || organizerBusy) return;
    const actionKey = field === 'liveChatLocked' ? 'chat' : 'maintenance';
    const nextValue = !Boolean(config[field]);
    setOrganizerBusy(actionKey);
    setOrganizerNotice(null);
    try {
      await saveChampionshipConfig({ ...config, [field]: nextValue });
      await onRefreshData?.();
      setOrganizerNotice({
        type: 'ok',
        text:
          field === 'liveChatLocked'
            ? nextValue
              ? 'Chat colocado em somente leitura.'
              : 'Chat liberado para todos!'
            : nextValue
              ? 'Modo manutenção ativado.'
              : 'Modo manutenção desativado!',
      });
    } catch (err) {
      setOrganizerNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Não foi possível salvar o ajuste.',
      });
    } finally {
      setOrganizerBusy(null);
    }
  };

  const handleOrganizerRefresh = async () => {
    if (!isOrganizer || organizerBusy) return;
    setOrganizerBusy('refresh');
    setOrganizerNotice(null);
    try {
      await onRefreshData?.();
      setOrganizerNotice({ type: 'ok', text: 'Dados da página inicial atualizados.' });
    } catch {
      setOrganizerNotice({ type: 'err', text: 'Erro ao atualizar dados.' });
    } finally {
      setOrganizerBusy(null);
    }
  };

  const handleChronoHeaderClick = () => {
    chronoClickCountRef.current += 1;
    if (chronoTimerRef.current) window.clearTimeout(chronoTimerRef.current);
    if (chronoClickCountRef.current >= 3) {
      chronoClickCountRef.current = 0;
      onSecretTrigger?.();
      return;
    }
    chronoTimerRef.current = window.setTimeout(() => {
      chronoClickCountRef.current = 0;
    }, 900);
  };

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
    let active = true;
    async function checkReceipts() {
      if (isPreviewDemo || groups.length === 0) return;
      const receiptsMap = await fetchAllVoterReceipts();
      if (!active) return;
      const next: Record<string, boolean> = {};
      for (const g of groups) {
        next[g.id] = Boolean(receiptsMap[g.id]);
      }
      setVotedGroupIds(next);
    }
    void checkReceipts();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void checkReceipts();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', onVisibility);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groupIdsKey, isPreviewDemo]);

  const tiebreakerIdsKey = matchups
    .filter((m) => m.stage === 'tiebreaker')
    .map((m) => m.id)
    .join(',');

  useEffect(() => {
    if (isPreviewDemo || !tiebreakerIdsKey) return;
    let active = true;
    const loadTbState = async () => {
      const [session, receiptsMap] = await Promise.all([
        getOrInitVoterSession().catch(() => null),
        fetchAllVoterReceipts(),
      ]);
      if (!active) return;
      if (session) setTbSession(session);
      const next: Record<string, VoterReceipt | null> = {};
      for (const id of tiebreakerIdsKey.split(',').filter(Boolean)) {
        next[id] = receiptsMap[id] || null;
      }
      setTbReceipts(next);
    };
    void loadTbState();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void loadTbState();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [tiebreakerIdsKey, isPreviewDemo]);

  const nowMs = useNowTick(1000);
  const syncedNowMs = nowMs + serverClockOffsetMs;

  const countdown = useMemo(
    () => resolveActiveCountdown(config, groups, matchups, syncedNowMs),
    [config, groups, matchups, syncedNowMs],
  );

  const registrationMode = resolveRegistrationMode(config, syncedNowMs);
  const preRegSlots = resolvePreRegistrationSlots(config, syncedNowMs);
  const votingFocusActive = Boolean(
    config.votingFocusEnabled || config.votingFocusMode || config.preRegistrationHidden,
  );
  const focusScope = resolveFocusScope(config);
  const isGroupFocus = focusScope === 'groups';
  const hasRoundOf32 =
    config.tournamentFormat === '64_8x8' || matchups.some((m) => m.stage === 'round_of_32');

  const focusGroup = useMemo(() => {
    if (!votingFocusActive || !isGroupFocus || groups.length === 0) return null;
    const targetId = (config.votingFocusGroupId || 'a').trim().toLowerCase();
    return groups.find((g) => g.id.toLowerCase() === targetId) || groups[0] || null;
  }, [votingFocusActive, isGroupFocus, config.votingFocusGroupId, groups]);

  const focusCandidateIds = useMemo(() => {
    if (!votingFocusActive || isGroupFocus) return [];
    return resolveFocusCandidateIds({
      scope: focusScope,
      orderedGroupIds: groups.map((g) => g.id),
      matchups,
    });
  }, [votingFocusActive, isGroupFocus, focusScope, groups, matchups]);

  const focusMatchup = useMemo(() => {
    if (!votingFocusActive || isGroupFocus || matchups.length === 0) return null;
    const targetId = (config.votingFocusGroupId || '').trim().toLowerCase();
    return (
      matchups.find((m) => m.id.toLowerCase() === targetId) ||
      matchups.find((m) => m.id.toLowerCase() === (focusCandidateIds[0] || '').toLowerCase()) ||
      matchups.find((m) => m.stage === focusScope) ||
      null
    );
  }, [votingFocusActive, isGroupFocus, config.votingFocusGroupId, focusCandidateIds, focusScope, matchups]);

  const focusAutoRotate = Boolean((focusGroup || focusMatchup) && config.votingFocusAutoRotate);
  const focusAutoPaused = Boolean(focusAutoRotate && config.votingFocusAutoPaused);
  const focusNextSwitchMs =
    focusAutoRotate &&
    !focusAutoPaused &&
    typeof config.votingFocusNextSwitchAtMs === 'number' &&
    config.votingFocusNextSwitchAtMs > 0
      ? config.votingFocusNextSwitchAtMs
      : 0;
  const focusRemainingMs =
    focusNextSwitchMs > 0 ? Math.max(0, focusNextSwitchMs - syncedNowMs) : 0;

  useEffect(() => {
    if (!focusNextSwitchMs || syncedNowMs < focusNextSwitchMs) return;
    if (triggeredFocusSwitchRef.current === focusNextSwitchMs) return;
    triggeredFocusSwitchRef.current = focusNextSwitchMs;
    void onRefreshData?.();
  }, [focusNextSwitchMs, syncedNowMs, onRefreshData]);
  const knockoutUnlocked = isKnockoutStageUnlocked(
    config,
    groups,
    matchups,
    isPreviewDemo,
    nowMs,
  );
  const openGroups = groups.filter(
    (g) => getVotingStatusInfo(g, nowMs).effectiveStatus === 'open',
  );
  const votedCount = Object.values(votedGroupIds).filter(Boolean).length;
  const confirmedEditorsCount = participants.filter((p) => !p.isDemo).length;
  const activeParticipantCount = participants.length || config.totalParticipants;

  const finalMatchup = matchups.find((m) => m.stage === 'final');
  const champion = finalMatchup?.winnerId
    ? participants.find((p) => p.id === finalMatchup.winnerId)
    : undefined;

  const featuredVideoParticipants = useMemo(() => {
    const withVideos = participants
      .filter((p) => !p.isDemo && Boolean(p.youtubeUrl?.trim()))
      .sort((a, b) => a.groupId.localeCompare(b.groupId) || a.slotOrder - b.slotOrder);
    if (config.shuffleHomeVideosShowcase === false || withVideos.length <= 1) {
      return withVideos;
    }
    const buckets = new Map<string, Participant[]>();
    for (const p of withVideos) {
      const key = p.groupId.toLowerCase();
      const arr = buckets.get(key) || [];
      arr.push(p);
      buckets.set(key, arr);
    }
    const keys = Array.from(buckets.keys()).sort();
    const balanced: Participant[] = [];
    let added = true;
    while (added) {
      added = false;
      for (const k of keys) {
        const bucket = buckets.get(k);
        if (bucket && bucket.length > 0) {
          balanced.push(bucket.shift()!);
          added = true;
        }
      }
    }
    return balanced;
  }, [participants, config.shuffleHomeVideosShowcase]);

  const showHomeVideosShowcase =
    config.hideHomeVideosShowcase === false && featuredVideoParticipants.length > 0;

  const visibleVideoParticipants = showAllVideos
    ? featuredVideoParticipants
    : featuredVideoParticipants.slice(0, 4);

  const nextUnvotedOpenGroup = useMemo(
    () =>
      groups.find(
        (g) => !votedGroupIds[g.id] && getGroupPublicState(g, isPreviewDemo, nowMs).kind === 'open',
      ),
    [groups, votedGroupIds, isPreviewDemo, nowMs],
  );

  const phaseHeadline = useMemo(() => {
    if (champion) {
      return {
        tag: 'Edição Concluída',
        summary: `${champion.name} conquistou o título oficial desta temporada.`,
      };
    }
    if (votingFocusActive && !isGroupFocus && focusMatchup) {
      const stageLabel = getKnockoutStageLabel(focusMatchup.stage);
      const isMatchOpen = getVotingStatusInfo(focusMatchup, syncedNowMs).effectiveStatus === 'open';
      return {
        tag: `${stageLabel} · Foco Oficial`,
        summary: isMatchOpen
          ? 'Duelo eliminatório com votação aberta. Assista às edições e registre seu voto secreto.'
          : `Preparação oficial para ${stageLabel.toLowerCase()}: acompanhe os cruzamentos e horários de abertura.`,
      };
    }
    if (knockoutUnlocked) {
      return {
        tag: 'Mata-Mata em Andamento',
        summary: 'Os classificados de cada grupo duelam no chaveamento eliminatório oficial.',
      };
    }
    if (openGroups.length > 0) {
      return {
        tag: `Votação Aberta · ${openGroups.length} ${openGroups.length === 1 ? 'grupo ativo' : 'grupos ativos'}`,
        summary: 'Assista às edições e registre seu voto secreto em cada grupo aberto.',
      };
    }
    if (registrationMode === 'open') {
      return {
        tag: 'Inscrições Abertas',
        summary: 'Envie o link do seu canal no YouTube para garantir vaga nesta edição.',
      };
    }
    return {
      tag: getChampionshipStatusLabel(config.status),
      summary: 'Acompanhe o cronômetro oficial e confira os competidores de cada grupo.',
    };
  }, [
    champion,
    votingFocusActive,
    isGroupFocus,
    focusMatchup,
    syncedNowMs,
    knockoutUnlocked,
    openGroups.length,
    registrationMode,
    config.status,
  ]);

  const displayedGroups = useMemo(() => {
    let list = groups;
    if (groupFilterTab === 'open') {
      list = groups.filter((g) => getGroupPublicState(g, isPreviewDemo, nowMs).kind === 'open');
    } else if (groupFilterTab === 'pending') {
      list = groups.filter(
        (g) =>
          !votedGroupIds[g.id] && getGroupPublicState(g, isPreviewDemo, nowMs).kind === 'open',
      );
    }

    if (theme === 'esmeralda' || config.autoSortOpenGroupsFirst) {
      return [...list].sort((a, b) => {
        const aOpen = getGroupPublicState(a, isPreviewDemo, nowMs).kind === 'open' ? 1 : 0;
        const bOpen = getGroupPublicState(b, isPreviewDemo, nowMs).kind === 'open' ? 1 : 0;
        return bOpen - aOpen || a.order - b.order;
      });
    }

    return list;
  }, [
    groups,
    groupFilterTab,
    isPreviewDemo,
    nowMs,
    votedGroupIds,
    theme,
    config.autoSortOpenGroupsFirst,
  ]);

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
      className="space-y-10 sm:space-y-14"
    >
      {isOrganizer && (
        <div
          data-preserve-dark="true"
          className="fixed left-3 sm:left-5 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] md:bottom-5 z-40"
        >
          <AnimatePresence>
            {organizerMenuOpen && (
              <motion.div
                initial={{ opacity: 0, y: 10, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 8, scale: 0.96 }}
                transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                className="mb-2.5 w-60 rounded-2xl border border-zinc-800 bg-[#0d0d13] shadow-[0_20px_50px_-14px_rgba(0,0,0,0.9)] overflow-hidden p-2 space-y-1 text-xs"
              >
                <div className="px-2.5 py-1.5 flex items-center justify-between border-b border-zinc-800/80 mb-1">
                  <span className="font-semibold text-amber-400">Atalhos do admin</span>
                  <button
                    type="button"
                    onClick={() => setOrganizerMenuOpen(false)}
                    aria-label="Fechar atalhos"
                    className="w-6 h-6 rounded-md hover:bg-zinc-800 text-zinc-400 hover:text-white inline-flex items-center justify-center"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                {organizerNotice && (
                  <p
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-medium ${
                      organizerNotice.type === 'ok'
                        ? 'bg-emerald-500/12 text-emerald-300'
                        : 'bg-red-500/12 text-red-200'
                    }`}
                  >
                    {organizerNotice.text}
                  </p>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setOrganizerMenuOpen(false);
                    navigate('/admin');
                  }}
                  className="w-full min-h-[38px] px-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 font-bold flex items-center gap-2 transition-colors"
                >
                  <Sliders className="w-3.5 h-3.5 shrink-0" />
                  <span>Abrir Painel Admin</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setOrganizerMenuOpen(false);
                    navigate('/admin?tab=ai');
                  }}
                  className="w-full min-h-[38px] px-2.5 rounded-xl hover:bg-zinc-800/80 text-amber-300 font-semibold flex items-center gap-2 transition-colors"
                >
                  <Sparkles className="w-3.5 h-3.5 shrink-0" />
                  <span>Conversar com Kroma IA</span>
                </button>

                <button
                  type="button"
                  disabled={Boolean(organizerBusy)}
                  onClick={() => void handleOrganizerToggle('liveChatLocked')}
                  className="w-full min-h-[38px] px-2.5 rounded-xl hover:bg-zinc-800/80 text-zinc-200 flex items-center justify-between gap-2 transition-colors disabled:opacity-60"
                >
                  <span className="inline-flex items-center gap-2">
                    {organizerBusy === 'chat' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                    ) : (
                      <MessageSquare className="w-3.5 h-3.5 shrink-0 text-zinc-400" />
                    )}
                    <span>{config.liveChatLocked ? 'Liberar chat' : 'Pausar chat'}</span>
                  </span>
                </button>

                <button
                  type="button"
                  disabled={Boolean(organizerBusy)}
                  onClick={() => void handleOrganizerToggle('maintenanceMode')}
                  className="w-full min-h-[38px] px-2.5 rounded-xl hover:bg-zinc-800/80 text-zinc-200 flex items-center justify-between gap-2 transition-colors disabled:opacity-60"
                >
                  <span className="inline-flex items-center gap-2">
                    {organizerBusy === 'maintenance' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                    ) : (
                      <Wrench className="w-3.5 h-3.5 shrink-0 text-zinc-400" />
                    )}
                    <span>{config.maintenanceMode ? 'Desativar manutenção' : 'Ativar manutenção'}</span>
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setOrganizerMenuOpen(false);
                    window.dispatchEvent(
                      new CustomEvent('campjp:open-quick-center', { detail: { tab: 'feedback' } }),
                    );
                  }}
                  className="w-full min-h-[38px] px-2.5 rounded-xl hover:bg-zinc-800/80 text-zinc-200 flex items-center gap-2 transition-colors"
                >
                  <MessageSquarePlus className="w-3.5 h-3.5 shrink-0 text-zinc-400" />
                  <span>Ler feedbacks</span>
                </button>

                <button
                  type="button"
                  disabled={Boolean(organizerBusy)}
                  onClick={() => void handleOrganizerRefresh()}
                  className="w-full min-h-[38px] px-2.5 rounded-xl hover:bg-zinc-800/80 text-zinc-300 flex items-center gap-2 transition-colors disabled:opacity-60"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 shrink-0 text-zinc-400 ${
                      organizerBusy === 'refresh' ? 'animate-spin' : ''
                    }`}
                  />
                  <span>Atualizar dados</span>
                </button>
              </motion.div>
            )}
          </AnimatePresence>

          <button
            type="button"
            onClick={() => setOrganizerMenuOpen((v) => !v)}
            aria-label="Abrir atalhos do organizador"
            aria-expanded={organizerMenuOpen}
            className="h-10 px-3 rounded-full border border-amber-400/40 bg-[#0d0d13]/92 hover:bg-[#16161f] text-amber-300 text-[11px] font-bold inline-flex items-center gap-1.5 shadow-[0_8px_22px_-8px_rgba(0,0,0,0.85)] transition-all active:scale-95"
          >
            <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
            <span>Admin</span>
          </button>
        </div>
      )}

      {isPreviewDemo && (
        <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-5">
          <div className="border border-zinc-700 bg-[#0b0b0e] px-4 py-3 rounded-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-zinc-300">
            <p>
              Modo demonstração: acesse o <span className="text-white font-semibold">Admin</span> para
              ativar os grupos reais.
            </p>
            <button
              type="button"
              onClick={() => navigate('/admin')}
              className="px-4 py-2 min-h-[40px] text-xs font-semibold bg-zinc-100 hover:bg-white text-zinc-950 rounded-sm whitespace-nowrap shrink-0 self-start sm:self-auto"
            >
              Ativar no Admin
            </button>
          </div>
        </div>
      )}

      {/* 1. Focused Broadcast Hero */}
      <section className="relative overflow-hidden border-b border-zinc-800/70 pb-8 sm:pb-12">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 studio-grid-hairline opacity-30"
        />
        <div className="relative max-w-6xl mx-auto px-4 sm:px-6 pt-5 sm:pt-10 space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-stretch">
            {/* Left Proposition + Clean Actions */}
            <div className="lg:col-span-7 flex flex-col justify-between space-y-5">
              <div className="space-y-3.5">
                <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400">
                  <span className="text-amber-400 font-semibold">{config.organizer}</span>
                  <span aria-hidden="true" className="text-zinc-700">
                    ·
                  </span>
                  <span>{config.heroBadgeLabel?.trim() || config.edition}</span>
                  <span aria-hidden="true" className="text-zinc-700">
                    ·
                  </span>
                  <span className="text-zinc-100 font-medium">{phaseHeadline.tag}</span>
                </div>

                <h1 className="font-display text-3xl sm:text-5xl font-extrabold tracking-tight text-white text-balance leading-[1.06]">
                  {config.title} — {config.heroTagline?.trim() || 'Campeonato Oficial de Edição'}
                </h1>

                <p className="text-sm sm:text-base text-zinc-300 leading-relaxed max-w-xl">
                  {config.publicVoteBannerText?.trim() || phaseHeadline.summary}
                </p>

                <p className="inline-flex items-center gap-2 text-xs text-zinc-400 pt-0.5">
                  <Lock className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  <span>
                    Voto 100% secreto (1 por dispositivo). Os totais só abrem após a apuração oficial.
                  </span>
                </p>
              </div>

              <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2.5 pt-1">
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.985 }}
                  onClick={() =>
                    navigate(nextUnvotedOpenGroup ? `/grupos/${nextUnvotedOpenGroup.id}` : '/grupos')
                  }
                  className="inline-flex items-center justify-center gap-2.5 px-6 py-3.5 min-h-[50px] text-sm font-bold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-xl transition-colors whitespace-nowrap shrink-0 shadow-[0_10px_28px_-10px_rgba(251,191,36,0.45)]"
                >
                  <Vote className="w-4 h-4 shrink-0" />
                  <span>
                    {nextUnvotedOpenGroup
                      ? `Votar no ${nextUnvotedOpenGroup.name}`
                      : 'Votar nos Grupos'}
                  </span>
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </motion.button>

                <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-2.5">
                  {openGroups.length > 0 ? (
                    <button
                      type="button"
                      onClick={() => navigate('/grupos')}
                      className="col-span-2 sm:col-span-1 px-4 py-3 min-h-[46px] text-xs sm:text-sm font-semibold text-zinc-950 bg-zinc-100 hover:bg-white rounded-xl transition-colors whitespace-nowrap shrink-0"
                    >
                      Todos os Grupos ({openGroups.length})
                    </button>
                  ) : registrationMode === 'open' ? (
                    <button
                      type="button"
                      onClick={() => navigate('/inscricao')}
                      className="col-span-2 sm:col-span-1 px-4 py-3 min-h-[46px] text-xs sm:text-sm font-semibold text-zinc-950 bg-zinc-100 hover:bg-white rounded-xl transition-colors whitespace-nowrap shrink-0"
                    >
                      Inscrever Canal
                    </button>
                  ) : null}

                  <button
                    type="button"
                    onClick={() => navigate('/chaveamento')}
                    className="px-4 py-3 min-h-[46px] text-xs sm:text-sm font-medium text-zinc-200 border border-zinc-800 bg-[#0b0b0e] hover:border-zinc-500 hover:text-white rounded-xl transition-colors whitespace-nowrap shrink-0"
                  >
                    {knockoutUnlocked ? 'Mata-Mata' : 'Chaveamento'}
                  </button>

                  <button
                    type="button"
                    onClick={() => navigate('/regulamento')}
                    className="px-4 py-3 min-h-[46px] text-xs sm:text-sm font-medium text-zinc-300 border border-zinc-800 bg-[#0b0b0e] hover:border-amber-400/50 hover:text-amber-300 rounded-xl transition-colors whitespace-nowrap shrink-0"
                  >
                    Regulamento
                  </button>
                </div>
              </div>
            </div>

            {/* Right Official Broadcast Clock & Compact Championship Counters */}
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.42, ease: [0.22, 1, 0.36, 1] }}
              className="lg:col-span-5"
            >
              <div
                className={`h-full rounded-2xl p-5 sm:p-6 flex flex-col justify-between gap-5 transition-transform duration-300 ${
                  theme === 'dourado' || theme === 'natal' || theme === 'anonovo'
                    ? 'studio-panel-accent'
                    : 'studio-panel'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-xs text-zinc-400">
                  <button
                    type="button"
                    onClick={handleChronoHeaderClick}
                    className="inline-flex items-center gap-2 text-zinc-200 font-semibold hover:text-amber-300 transition-colors cursor-default"
                  >
                    <Film className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    <span>Cronômetro Oficial</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      window.dispatchEvent(
                        new CustomEvent('campjp:theme-secret', {
                          detail: { theme: 'dourado', source: 'hero-chrono-handle' },
                        }),
                      )
                    }
                    className="font-mono-tabular text-[11px] text-zinc-400 hover:text-amber-300 transition-colors cursor-default shrink-0"
                  >
                    @JPEdits00
                  </button>
                </div>

                <CountdownTimer
                  targetIso={countdown.targetIso}
                  startsAtIso={countdown.startsAtIso}
                  label={countdown.label}
                  phase={countdown.phase}
                  isDefaultCycle={countdown.isDefaultCycle}
                  variant="hero"
                />

                <button
                  type="button"
                  onClick={() => window.dispatchEvent(new CustomEvent('campjp:open-reminder'))}
                  className="w-full min-h-[44px] px-3 py-2 text-center inline-flex items-center justify-center gap-2 rounded-xl border border-amber-400/45 bg-amber-400/10 hover:bg-amber-400/18 text-amber-200 text-xs font-semibold transition-colors"
                >
                  <BellRing className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                  <span>Me lembre na hora de votar (E-mail + Celular)</span>
                </button>

                <div className="grid grid-cols-3 border-t border-zinc-800/70 pt-4 text-xs gap-3">
                  <div>
                    <p className="text-zinc-500 text-[11px]">Grupos abertos</p>
                    <p className="font-mono-tabular text-lg font-bold text-white mt-0.5">
                      {openGroups.length}/{groups.length}
                    </p>
                  </div>
                  <div>
                    <p className="text-zinc-500 text-[11px]">Seus votos</p>
                    <p className="font-mono-tabular text-lg font-bold text-amber-400 mt-0.5">
                      {votedCount}/{groups.length}
                    </p>
                  </div>
                  <div>
                    <p className="text-zinc-500 text-[11px]">Editores</p>
                    <p className="font-mono-tabular text-lg font-bold text-white mt-0.5">
                      {confirmedEditorsCount}/{activeParticipantCount}
                    </p>
                  </div>
                </div>
              </div>
            </motion.div>
          </div>

          {champion && (
            <div
              className="studio-panel-accent px-5 py-3.5 rounded-sm flex flex-wrap items-center justify-between gap-3"
            >
              <div className="flex items-center gap-3">
                <Trophy className="w-5 h-5 text-amber-400 shrink-0" />
                <div>
                  <p className="text-[11px] font-mono-tabular text-amber-400 uppercase">
                    Campeão Oficial
                  </p>
                  <p className="font-display text-base sm:text-lg font-bold text-white">
                    {champion.name}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => navigate('/chaveamento')}
                className="px-4 py-2 min-h-[42px] text-xs font-semibold text-zinc-950 bg-amber-400 hover:bg-amber-300 rounded-sm whitespace-nowrap shrink-0"
              >
                Ver Chaveamento →
              </button>
            </div>
          )}

          {!votingFocusActive && (preRegSlots.open || preRegSlots.hasFutureSchedule) && (
            <div
              className="studio-panel-accent rounded-sm px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <Sparkles className="w-4 h-4 text-amber-300 shrink-0" />
                <p className="text-zinc-200 truncate">
                  <span className="font-semibold text-white">
                    {config.preRegistrationTitle || 'Pré-Inscrição · Edição de Ano Novo'}:
                  </span>{' '}
                  {preRegSlots.open && preRegSlots.limit > 0
                    ? `${preRegSlots.count}/${preRegSlots.limit} vagas preenchidas`
                    : 'Lista antecipada disponível'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => navigate('/inscricao?anonovo=1')}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[38px] font-bold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-sm whitespace-nowrap shrink-0 self-start sm:self-auto"
              >
                <span>Ver Pré-Inscrição</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
          <AnimatePresence initial={false}>
            {!seasonalBannerDismissed && (natalAvailable || anoNovoAvailable) && (
              <motion.div
                key="seasonal-strip"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                className="rounded-xl border border-zinc-800/80 bg-[#0b0b0e] px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
              >
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 min-w-0">
                  <span className="font-mono-tabular font-extrabold text-amber-400 shrink-0">
                    NOVO!
                  </span>
                  <span className="text-zinc-300">
                    Novos temas de fim de ano com neve e fogos de artifício.
                  </span>
                  <button
                    type="button"
                    onClick={() => navigate('/configuracoes')}
                    className="text-amber-400 hover:text-amber-300 font-semibold underline-offset-4 hover:underline whitespace-nowrap"
                  >
                    Ver todos
                  </button>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {natalAvailable && (
                    <button
                      type="button"
                      onClick={() => setTheme(theme === 'natal' ? 'dourado' : 'natal')}
                      className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap inline-flex items-center gap-2 ${
                        theme === 'natal'
                          ? 'bg-amber-400 text-zinc-950'
                          : 'border border-zinc-700/90 text-zinc-200 hover:border-amber-400/60 hover:text-white'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        style={{ backgroundColor: theme === 'natal' ? '#fff1f2' : '#e11d48' }}
                        className="w-2 h-2 rounded-full shrink-0"
                      />
                      <span>{theme === 'natal' ? 'Natal ativo' : 'Ativar Natal'}</span>
                    </button>
                  )}
                  {anoNovoAvailable && (
                    <button
                      type="button"
                      onClick={() => {
                        if (theme === 'anonovo') {
                          triggerFireworksBurst(3);
                        } else {
                          setTheme('anonovo');
                          window.setTimeout(() => triggerFireworksBurst(3), 180);
                        }
                      }}
                      className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap inline-flex items-center gap-1.5 ${
                        theme === 'anonovo'
                          ? 'bg-amber-400 text-zinc-950'
                          : 'border border-zinc-700/90 text-zinc-200 hover:border-amber-400/60 hover:text-white'
                      }`}
                    >
                      <Sparkles className="w-3.5 h-3.5 shrink-0" />
                      <span>{theme === 'anonovo' ? 'Soltar fogos' : 'Ativar Ano Novo'}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setSeasonalBannerDismissed(true);
                      try {
                        window.localStorage.setItem('campjp_seasonal_themes_dismissed_v1', '1');
                      } catch {
                        // ignore storage failures
                      }
                    }}
                    aria-label="Dispensar aviso de novos temas"
                    className="w-8 h-8 rounded-lg text-zinc-500 hover:text-white hover:bg-white/[0.06] inline-flex items-center justify-center transition-colors"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </section>

      {/* 1.25 Active / Published Tiebreaker Spotlight */}
      {matchups.some((m) => m.stage === 'tiebreaker') && (
        <section className="max-w-6xl mx-auto px-4 sm:px-6">
          <TiebreakerSpotlight
            matchups={matchups}
            participants={participants}
            publishedResults={publishedResults}
            receiptsByContest={tbReceipts}
            votedContestIds={votedGroupIds}
            nowMs={syncedNowMs}
            onWatch={(p) => setTheaterParticipant(p)}
            onVote={(matchup, participant) => {
              setTbContest({
                id: matchup.id,
                name: matchup.label,
                votingStatus: matchup.votingStatus,
                votingOpensAt: matchup.votingOpensAt,
                votingClosesAt: matchup.votingClosesAt,
                votingOpensAtMs: matchup.votingOpensAtMs,
                votingClosesAtMs: matchup.votingClosesAtMs,
                allowVoteChange: matchup.allowVoteChange,
              });
              setTbParticipant(participant);
              setTbModalOpen(true);
              void getOrInitVoterSession()
                .then((s) => setTbSession(s))
                .catch(() => {});
            }}
          />
        </section>
      )}

      {/* 1.5 Independent Foco da Votação Spotlight (Groups OR Knockout Matchup / Oitavas) */}
      {focusGroup && (
        <section className="max-w-6xl mx-auto px-4 sm:px-6 space-y-4">
          {(() => {
            const focusPubState = getGroupPublicState(focusGroup, isPreviewDemo, nowMs);
            const focusVoted = Boolean(votedGroupIds[focusGroup.id]);
            const focusAllMembers = participants
              .filter((p) => p.groupId === focusGroup.id)
              .sort((a, b) => a.slotOrder - b.slotOrder);
            const focusReal = focusAllMembers.filter((p) => !p.isDemo);
            const focusMembers = focusReal.length > 0 ? focusReal : focusAllMembers;
            const otherOpenGroups = openGroups.filter((g) => g.id !== focusGroup.id);

            return (
              <div className="studio-panel-accent rounded-sm p-5 sm:p-6 space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-amber-400/20 pb-4">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs font-mono-tabular">
                      <span className="text-amber-400 font-bold">Foco da Votação</span>
                      <span aria-hidden="true" className="text-zinc-600">·</span>
                      <span className="text-zinc-200 font-semibold">Chave {focusGroup.letter}</span>
                      <span aria-hidden="true" className="text-zinc-600">·</span>
                      <span
                        className={
                          focusPubState.kind === 'open'
                            ? 'text-emerald-400 font-semibold'
                            : 'text-zinc-300'
                        }
                      >
                        {focusPubState.label}
                      </span>
                      {focusAutoRotate && (
                        <>
                          <span aria-hidden="true" className="text-zinc-600">·</span>
                          <span className="inline-flex items-center gap-1 text-zinc-300">
                            <Clock className="w-3 h-3 text-amber-400 shrink-0" />
                            <span>
                              {focusAutoPaused
                                ? 'Alternância pausada'
                                : focusNextSwitchMs > 0
                                  ? `Próxima chave em ${formatFocusCountdown(focusRemainingMs)}`
                                  : `Alternância ${config.votingFocusIntervalMinutes || 10}m`}
                            </span>
                          </span>
                        </>
                      )}
                    </div>
                    <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-white">
                      {focusGroup.name} em Destaque
                    </h2>
                    <p className="text-xs text-zinc-300">
                      Assista às edições desta chave selecionada pela organização e registre seu voto secreto.
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => navigate(`/grupos/${focusGroup.id}`)}
                    className="inline-flex items-center justify-center gap-2 px-5 py-3 min-h-[46px] text-xs sm:text-sm font-bold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-sm transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
                  >
                    <Vote className="w-4 h-4 shrink-0" />
                    <span>
                      {focusVoted
                        ? `Ver meu voto no ${focusGroup.name}`
                        : focusPubState.kind === 'open'
                          ? `Votar no ${focusGroup.name}`
                          : `Abrir ${focusGroup.name}`}
                    </span>
                    <ArrowRight className="w-4 h-4 shrink-0" />
                  </button>
                </div>

                {focusMembers.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                    {focusMembers.map((member) => (
                      <article
                        key={member.id}
                        className="border border-zinc-800/90 bg-[#0b0b0e] hover:border-amber-400/50 rounded-sm overflow-hidden flex flex-col justify-between transition-colors"
                      >
                        <div>
                          <VideoThumbnail
                            participant={member}
                            onWatch={() => setTheaterParticipant(member)}
                          />
                          <div className="p-3 space-y-1.5">
                            <div className="flex items-center gap-2 min-w-0">
                              <ParticipantAvatar
                                name={member.name}
                                channelName={member.channelName?.trim() || member.name}
                                avatarUrl={member.avatarUrl}
                                channelUrl={member.channelUrl}
                                youtubeUrl={member.youtubeUrl}
                                sizeClass="w-7 h-7"
                              />
                              <p className="font-display text-sm font-bold text-white truncate">
                                {member.name}
                              </p>
                            </div>
                            <p className="text-xs text-zinc-300 line-clamp-1">{member.editTitle}</p>
                          </div>
                        </div>

                        <div className="px-3 pb-3 pt-2 border-t border-zinc-800/70 flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => setTheaterParticipant(member)}
                            className="min-h-[36px] inline-flex items-center gap-1.5 text-xs text-zinc-300 hover:text-white"
                          >
                            <Play className="w-3.5 h-3.5 text-amber-400" />
                            <span>Assistir</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => navigate(`/grupos/${focusGroup.id}`)}
                            className="min-h-[36px] inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold bg-zinc-100 hover:bg-white text-zinc-950 rounded-sm"
                          >
                            <Vote className="w-3.5 h-3.5" />
                            <span>Votar</span>
                          </button>
                        </div>
                      </article>
                    ))}
                  </div>
                )}

                {otherOpenGroups.length > 0 && (
                  <div className="pt-2 border-t border-zinc-800/80 flex flex-wrap items-center gap-2 text-xs">
                    <span className="text-zinc-400 font-medium mr-1">
                      Outros grupos abertos agora:
                    </span>
                    {otherOpenGroups.map((og) => (
                      <button
                        key={og.id}
                        type="button"
                        onClick={() => navigate(`/grupos/${og.id}`)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] border border-zinc-700 bg-[#08080a] hover:border-amber-400/60 hover:text-amber-300 text-zinc-200 rounded-sm transition-colors whitespace-nowrap"
                      >
                        <span className="font-mono-tabular font-semibold">{og.name}</span>
                        {votedGroupIds[og.id] && (
                          <CheckCircle2 className="w-3 h-3 text-amber-400" />
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })()}
        </section>
      )}

      {!isGroupFocus && focusMatchup && (
        <section className="max-w-6xl mx-auto px-4 sm:px-6 space-y-4">
          {(() => {
            const statusInfo = getVotingStatusInfo(focusMatchup, syncedNowMs);
            const isMatchOpen = statusInfo.effectiveStatus === 'open' && !isPreviewDemo;
            const { seedA, seedB } = getMatchupSeedLabels(focusMatchup.id, hasRoundOf32);
            const rawPartA = focusMatchup.participantAId
              ? participants.find((p) => p.id === focusMatchup.participantAId)
              : undefined;
            const rawPartB = focusMatchup.participantBId
              ? participants.find((p) => p.id === focusMatchup.participantBId)
              : undefined;
            const partA = rawPartA
              ? applyParticipantStageVideo(rawPartA, focusMatchup.stage, config)
              : undefined;
            const partB = rawPartB
              ? applyParticipantStageVideo(rawPartB, focusMatchup.stage, config)
              : undefined;
            const stageLabel = getKnockoutStageLabel(focusMatchup.stage);

            return (
              <div className="studio-panel-accent rounded-sm p-5 sm:p-6 space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-amber-400/20 pb-4">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs font-mono-tabular">
                      <span className="text-amber-400 font-bold">Foco da Votação</span>
                      <span aria-hidden="true" className="text-zinc-600">·</span>
                      <span className="text-zinc-200 font-semibold">{stageLabel}</span>
                      <span aria-hidden="true" className="text-zinc-600">·</span>
                      <span className={isMatchOpen ? 'text-emerald-400 font-semibold' : 'text-zinc-300'}>
                        {statusInfo.label}
                      </span>
                      {focusAutoRotate && (
                        <>
                          <span aria-hidden="true" className="text-zinc-600">·</span>
                          <span className="inline-flex items-center gap-1 text-zinc-300">
                            <Clock className="w-3 h-3 text-amber-400 shrink-0" />
                            <span>
                              {focusAutoPaused
                                ? 'Alternância pausada'
                                : focusNextSwitchMs > 0
                                  ? `Próximo duelo em ${formatFocusCountdown(focusRemainingMs)}`
                                  : `Alternância ${config.votingFocusIntervalMinutes || 10}m`}
                            </span>
                          </span>
                        </>
                      )}
                    </div>
                    <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-white">
                      {focusMatchup.label} em Destaque
                    </h2>
                    <p className="text-xs text-zinc-300">
                      {partA || partB
                        ? 'Assista às duas edições deste confronto eliminatório e vote direto no chaveamento.'
                        : 'Confronto em preparação: as vagas são preenchidas automaticamente com os classificados ao encerrar a etapa anterior.'}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-auto shrink-0">
                    {partA && partB && (
                      <button
                        type="button"
                        onClick={() => setHomeCompareOpen(true)}
                        className="inline-flex items-center justify-center gap-2 px-4 py-3 min-h-[46px] text-xs font-semibold border border-amber-400/50 bg-amber-400/10 hover:bg-amber-400/20 text-amber-200 rounded-sm transition-colors whitespace-nowrap"
                      >
                        <Scale className="w-4 h-4 shrink-0" />
                        <span>Comparar</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => navigate(`/chaveamento?duelo=${focusMatchup.id}`)}
                      className="inline-flex items-center justify-center gap-2 px-5 py-3 min-h-[46px] text-xs sm:text-sm font-bold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-sm transition-colors whitespace-nowrap"
                    >
                      <Vote className="w-4 h-4 shrink-0" />
                      <span>{isMatchOpen ? 'Votar neste Confronto' : 'Abrir Duelo no Chaveamento'}</span>
                      <ArrowRight className="w-4 h-4 shrink-0" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-stretch">
                  {[
                    { participant: partA, seed: seedA, side: 'Lado A' },
                    { participant: partB, seed: seedB, side: 'Lado B' },
                  ].map(({ participant: member, seed, side }) =>
                    member ? (
                      <article
                        key={member.id}
                        className="border border-zinc-800/90 bg-[#0b0b0e] hover:border-amber-400/50 rounded-sm overflow-hidden flex flex-col justify-between transition-colors"
                      >
                        <div>
                          <VideoThumbnail
                            participant={member}
                            onWatch={() => setTheaterParticipant(member)}
                          />
                          <div className="p-3.5 space-y-1.5">
                            <p className="text-[11px] font-mono-tabular text-amber-400">{seed}</p>
                            <div className="flex items-center gap-2.5 min-w-0">
                              <ParticipantAvatar
                                name={member.name}
                                channelName={member.channelName?.trim() || member.name}
                                avatarUrl={member.avatarUrl}
                                channelUrl={member.channelUrl}
                                youtubeUrl={member.youtubeUrl}
                                sizeClass="w-8 h-8"
                              />
                              <p className="font-display text-sm font-bold text-white truncate">
                                {member.name}
                              </p>
                            </div>
                            <p className="text-xs text-zinc-300 line-clamp-1">{member.editTitle}</p>
                          </div>
                        </div>

                        <div className="px-3.5 pb-3.5 pt-2 border-t border-zinc-800/70 flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => setTheaterParticipant(member)}
                            className="min-h-[36px] inline-flex items-center gap-1.5 text-xs text-zinc-300 hover:text-white"
                          >
                            <Play className="w-3.5 h-3.5 text-amber-400" />
                            <span>Assistir</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => navigate(`/chaveamento?duelo=${focusMatchup.id}`)}
                            className="min-h-[36px] inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold bg-zinc-100 hover:bg-white text-zinc-950 rounded-sm"
                          >
                            <Vote className="w-3.5 h-3.5" />
                            <span>{isMatchOpen ? 'Votar no Duelo' : 'Ver no Chaveamento'}</span>
                          </button>
                        </div>
                      </article>
                    ) : (
                      <div
                        key={side}
                        className="border border-zinc-800/80 bg-[#08080a] rounded-sm p-5 flex flex-col justify-center items-center text-center min-h-[180px] space-y-2"
                      >
                        <span className="font-mono-tabular text-xs font-semibold text-amber-400">
                          {seed}
                        </span>
                        <p className="text-sm font-medium text-zinc-200">
                          Vaga aguardando definição
                        </p>
                        <p className="text-xs text-zinc-500 max-w-xs">
                          Confronto programado para {stageLabel.toLowerCase()} ({statusInfo.label}).
                        </p>
                      </div>
                    ),
                  )}
                </div>

                {focusCandidateIds.length > 1 && (
                  <div className="pt-2 border-t border-zinc-800/80 flex flex-wrap items-center gap-2 text-xs">
                    <span className="text-zinc-400 font-medium mr-1">
                      Confrontos de {stageLabel}:
                    </span>
                    {focusCandidateIds.map((cid) => {
                      const isCurrent = cid.toLowerCase() === focusMatchup.id.toLowerCase();
                      return (
                        <button
                          key={cid}
                          type="button"
                          onClick={() => navigate(`/chaveamento?duelo=${cid}`)}
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] border rounded-sm transition-colors whitespace-nowrap font-mono-tabular font-semibold ${
                            isCurrent
                              ? 'border-amber-400 bg-amber-400/15 text-amber-300'
                              : 'border-zinc-700 bg-[#08080a] hover:border-amber-400/60 hover:text-amber-300 text-zinc-200'
                          }`}
                        >
                          <span>{cid.toUpperCase()}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })()}
        </section>
      )}

      {/* 2. Live Announcements & Chat (shown near top only when NOT in Voting Focus mode) */}
      {!votingFocusActive && (
        <div className="max-w-6xl mx-auto px-4 sm:px-6">
          <LiveCommunityDeck config={config} authSession={authSession} />
        </div>
      )}

      {/* 3. Featured Participant Edit Videos Showcase (hidden by default so Group A is never favored) */}
      {showHomeVideosShowcase && (
        <section className="max-w-6xl mx-auto px-4 sm:px-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800/80 pb-3">
            <div>
              <h2 className="font-display text-xl sm:text-2xl font-bold text-white">
                Edits dos Participantes ({featuredVideoParticipants.length})
              </h2>
            </div>
            <div className="flex items-center gap-3 text-xs">
              {featuredVideoParticipants.length > 4 && (
                <button
                  type="button"
                  onClick={() => setShowAllVideos((prev) => !prev)}
                  className="font-medium text-zinc-300 hover:text-white border border-zinc-800 px-3 py-1.5 rounded-sm"
                >
                  {showAllVideos
                    ? 'Mostrar 4 destaques'
                    : `Ver todos (${featuredVideoParticipants.length})`}
                </button>
              )}
              <button
                type="button"
                onClick={() => navigate('/grupos')}
                className="inline-flex items-center gap-1 font-semibold text-amber-400 hover:text-amber-300 whitespace-nowrap"
              >
                <span>Ir para votação</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {visibleVideoParticipants.map((p) => {
              const g = groups.find((grp) => grp.id === p.groupId);
              const channelTitle = p.channelName?.trim() || p.name;
              return (
                <article
                  key={p.id}
                  className="studio-panel hover:border-amber-400/50 rounded-sm overflow-hidden flex flex-col justify-between transition-colors"
                >
                  <div>
                    <div className="relative">
                      <VideoThumbnail
                        participant={p}
                        onWatch={() => setTheaterParticipant(p)}
                      />
                      <span
                        data-preserve-dark="true"
                        className="pointer-events-none absolute top-2 left-2 px-2 py-0.5 bg-black/80 border border-zinc-700 text-[10px] font-mono-tabular uppercase text-amber-300 rounded-sm"
                      >
                        {g ? g.name : `Grupo ${p.groupId.toUpperCase()}`}
                      </span>
                    </div>

                    <div className="p-3.5 space-y-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <ParticipantAvatar
                          name={p.name}
                          channelName={channelTitle}
                          avatarUrl={p.avatarUrl}
                          channelUrl={p.channelUrl}
                          youtubeUrl={p.youtubeUrl}
                          sizeClass="w-7 h-7"
                        />
                        <p className="font-display text-sm font-bold text-white truncate">
                          {p.name}
                        </p>
                      </div>
                      <h3 className="text-xs text-zinc-300 line-clamp-1">{p.editTitle}</h3>
                    </div>
                  </div>

                  <div className="px-3.5 pb-3.5 pt-2 border-t border-zinc-800/70 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setTheaterParticipant(p)}
                      className="min-h-[36px] inline-flex items-center gap-1.5 text-xs font-medium text-zinc-300 hover:text-white"
                    >
                      <Play className="w-3.5 h-3.5 text-amber-400" />
                      <span>Assistir</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => navigate(`/grupos/${p.groupId}`)}
                      className="min-h-[36px] inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-sm whitespace-nowrap"
                    >
                      <Vote className="w-3.5 h-3.5" />
                      <span>Votar</span>
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}

      {/* 4. Streamlined Group Selection Hub (A–H) */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 border-b border-zinc-800/80 pb-3.5">
          <div>
            <p className="text-xs font-mono-tabular text-zinc-400 mb-0.5">
              {openGroups.length}/{groups.length} abertos · {confirmedEditorsCount} competidores
            </p>
            <h2 className="font-display text-xl sm:text-2xl font-bold text-white">
              Grupos da Temporada (A–H)
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center p-1 border border-zinc-800 bg-[#0b0b0e] rounded-xl">
              {[
                { id: 'all', label: `Todos (${groups.length})` },
                { id: 'open', label: `Abertos (${openGroups.length})` },
                {
                  id: 'pending',
                  label: `Faltam (${openGroups.filter((g) => !votedGroupIds[g.id]).length})`,
                },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setGroupFilterTab(tab.id as 'all' | 'open' | 'pending')}
                  className={`px-3 py-1.5 min-h-[36px] text-xs font-medium rounded-lg whitespace-nowrap transition-colors ${
                    groupFilterTab === tab.id
                      ? 'bg-zinc-100 text-zinc-950 font-semibold'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => navigate('/grupos')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] text-xs font-semibold text-amber-400 hover:text-amber-300 border border-amber-400/40 bg-amber-400/[0.06] rounded-xl transition-colors whitespace-nowrap"
            >
              <span>Ver Todos</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {displayedGroups.length === 0 ? (
          <div className="studio-panel p-6 rounded-sm text-center space-y-3">
            <p className="text-sm text-zinc-300">
              {groupFilterTab === 'pending'
                ? 'Você já votou em todos os grupos abertos neste dispositivo!'
                : 'Nenhum grupo disponível neste filtro.'}
            </p>
            <button
              type="button"
              onClick={() => setGroupFilterTab('all')}
              className="px-4 py-2 min-h-[40px] text-xs font-semibold bg-zinc-100 text-zinc-950 rounded-sm"
            >
              Mostrar todos os grupos
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            {displayedGroups.map((group, idx) => {
              const pubState = getGroupPublicState(group, isPreviewDemo, nowMs);
              const isOpen = pubState.kind === 'open';
              const isPublished = pubState.kind === 'published';
              const hasVoted = Boolean(votedGroupIds[group.id]);
              const groupMembers = participants
                .filter((p) => p.groupId === group.id)
                .sort((a, b) => a.slotOrder - b.slotOrder);
              const realMembers = groupMembers.filter((m) => !m.isDemo);
              const slotsLimit = Math.max(4, config.slotsPerGroup || 4);
              const previewMembers = (realMembers.length > 0 ? realMembers : groupMembers).slice(
                0,
                slotsLimit,
              );

              return (
                <motion.div
                  key={group.id}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.16, delay: Math.min(idx * 0.02, 0.14) }}
                  className={`studio-panel rounded-xl overflow-hidden flex flex-col justify-between transition-colors ${
                    hasVoted
                      ? 'border-amber-500/50 hover:border-amber-400/80'
                      : isOpen
                        ? 'border-emerald-500/35 hover:border-emerald-400/70'
                        : 'hover:border-zinc-600'
                  }`}
                >
                  <div className="p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-display text-base font-bold text-white">{group.name}</h3>
                      {hasVoted ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-400 shrink-0">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Votado</span>
                        </span>
                      ) : (
                        <span
                          className={`text-[11px] font-mono-tabular shrink-0 ${
                            isPublished
                              ? 'text-amber-400 font-semibold'
                              : isOpen
                                ? 'text-emerald-400 font-semibold'
                                : 'text-zinc-400'
                          }`}
                        >
                          {pubState.label}
                        </span>
                      )}
                    </div>

                    {previewMembers.length > 0 ? (
                      <div className="grid grid-cols-2 gap-2">
                        {previewMembers.map((member) => (
                          <div
                            key={member.id}
                            className={`flex items-center gap-2 min-w-0 text-xs ${
                              member.isDemo ? 'opacity-55' : ''
                            }`}
                          >
                            <ParticipantAvatar
                              name={member.name}
                              channelName={member.channelName?.trim() || member.name}
                              avatarUrl={member.avatarUrl}
                              channelUrl={member.channelUrl}
                              youtubeUrl={member.youtubeUrl}
                              sizeClass="w-6 h-6"
                            />
                            <span className="text-zinc-200 font-medium truncate">
                              {member.name}
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-xs text-zinc-500 py-1">Sem participantes ainda.</p>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => navigate(`/grupos/${group.id}`)}
                    className={`w-full px-4 py-2.5 min-h-[44px] border-t border-zinc-800/80 text-xs font-semibold flex items-center justify-between transition-colors ${
                      isOpen && !hasVoted
                        ? 'bg-emerald-500/[0.08] hover:bg-emerald-500/[0.15] text-emerald-200'
                        : 'bg-[#08080a] hover:bg-[#14141a] text-zinc-100'
                    }`}
                  >
                    <span>
                      {hasVoted
                        ? `Ver ${group.name}`
                        : isOpen
                          ? `Votar no ${group.name}`
                          : `Abrir ${group.name}`}
                    </span>
                    <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                  </button>
                </motion.div>
              );
            })}
          </div>
        )}
      </section>

      {/* Live Announcements & Chat placed below Groups/Edits when Foco na Votação is active */}
      {votingFocusActive && (
        <div className="max-w-6xl mx-auto px-4 sm:px-6">
          <LiveCommunityDeck config={config} authSession={authSession} />
        </div>
      )}

      {/* 4.5 Mysterious Non-Spoiling Next-Season Teaser */}
      <NewYearSpoilerBanner config={config} />

      {/* 5. Organizer Spotlight & Partner Creators */}
      <PartnerCornerWidget
        partners={config.partnerYoutubers}
        visible={config.showPartnersCorner !== false}
        embedded
      />

      {/* Theater Video Player Modal */}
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
                  className="p-2 min-w-[44px] min-h-[44px] inline-flex items-center justify-center text-zinc-400 hover:text-white rounded-sm"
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

      {tbContest && (
        <VotingConfirmationModal
          open={tbModalOpen}
          contest={tbContest}
          participant={tbParticipant}
          session={tbSession}
          existingReceipt={tbReceipts[tbContest.id] || null}
          onClose={() => setTbModalOpen(false)}
          onSuccess={(receipt) => {
            setTbModalOpen(false);
            setTbReceipts((prev) => ({ ...prev, [tbContest.id]: receipt }));
            setVotedGroupIds((prev) => ({ ...prev, [tbContest.id]: true }));
            void onRefreshData?.();
          }}
        />
      )}

      {homeCompareOpen && focusMatchup && (() => {
        const rawA = participants.find((p) => p.id === focusMatchup.participantAId);
        const rawB = participants.find((p) => p.id === focusMatchup.participantBId);
        if (!rawA || !rawB) return null;
        return (
          <ArenaCompareModal
            open
            onClose={() => setHomeCompareOpen(false)}
            title={focusMatchup.label}
            subtitle={getKnockoutStageLabel(focusMatchup.stage)}
            participantA={applyParticipantStageVideo(rawA, focusMatchup.stage, config)}
            participantB={applyParticipantStageVideo(rawB, focusMatchup.stage, config)}
            voteHref={`/chaveamento?duelo=${encodeURIComponent(focusMatchup.id)}`}
          />
        );
      })()}

      <FinalCountdownCelebration
        targetIso={countdown.targetIso}
        phase={countdown.phase}
        isDefaultCycle={countdown.isDefaultCycle}
        contestLabel={countdown.label}
      />
    </motion.div>
  );
}
