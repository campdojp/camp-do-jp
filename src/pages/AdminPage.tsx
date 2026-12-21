import {
  AlertCircle,
  BarChart2,
  CheckCircle2,
  Cloud,
  CloudOff,
  Database,
  Dices,
  ExternalLink,
  Film,
  GitBranch,
  Layers,
  Loader2,
  Lock,
  LogOut,
  Megaphone,
  MessageSquare,
  MessageSquarePlus,
  Radio,
  RefreshCw,
  Search,
  ShieldAlert,
  Sliders,
  Sparkles,
  Users,
  Vote,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DramaticDrawStage,
  type DramaticDrawQueueItem,
} from '../components/DramaticDrawStage';
import { AdminAiAssistantTab, KromaMark } from '../components/admin/AdminAiAssistantTab';
import { KromaProvider } from '../components/admin/KromaContext';
import { KromaFloatingAlert, KromaNavThinkingDot } from '../components/admin/KromaFloatingOverlay';
import { AdminAnnouncementsTab } from '../components/admin/AdminAnnouncementsPartnersTabs';
import { AdminChatTab } from '../components/admin/AdminChatTab';
import { AdminDrawTab, AdminGroupsTab } from '../components/admin/AdminDrawGroupsTabs';
import { AdminKnockoutTab } from '../components/admin/AdminKnockoutTab';
import { GroupEditorModal, ParticipantEditorModal } from '../components/admin/AdminModals';
import { AdminModerationTab } from '../components/admin/AdminModerationTab';
import { AdminOverviewTab } from '../components/admin/AdminOverviewTab';
import { AdminParticipantsTab } from '../components/admin/AdminParticipantsTab';
import { AdminRegistrationsTab } from '../components/admin/AdminRegistrationsTab';
import { AdminRolesTab } from '../components/admin/AdminRolesTab';
import { AdminSettingsTab } from '../components/admin/AdminSettingsTab';
import { AdminStageCueControl } from '../components/admin/AdminStageCueControl';
import { AdminVideosTab } from '../components/admin/AdminVideosTab';
import { AdminVotingTab } from '../components/admin/AdminVotingTab';
import {
  type AdminTab,
  type AdminWorkspace,
  formatAdminError,
  formatTimestamp,
  looksLikeYouTubeInput,
  resolveAdminNavigation,
  secureShuffle,
} from '../components/admin/adminUtils';
import { CampJpLogo } from '../components/CampJpLogo';
import { FeedbackDrawerPanel } from '../components/chat/FeedbackDrawerPanel';
import { ParticipantAvatar } from '../components/ParticipantAvatar';
import { useRouter } from '../context/RouterContext';
import { useAutoSave } from '../hooks/useAutoSave';
import {
  AdminApiError,
  type AdminDashboardResponse,
  askAdminAiAssistant,
  fetchAdminAiStatus,
  fetchAdminDashboard,
  fetchAdminFeedback,
  normalizeAdminDashboardResponse,
} from '../services/adminApiClient';
import {
  revalidateAdminSession,
  signInAdmin,
  signInAdminWithRedirect,
  signOutAdmin,
} from '../services/authService';
import {
  applyGroupDrawAssignments,
  batchUpdateParticipantAvatars,
  deleteParticipant,
  ensureChampionshipInitialized,
  initializeChampionshipInFirestore,
  removeExampleParticipants,
  saveChampionshipConfig,
  updateVotingFocusConfig,
  upsertGroup,
  upsertParticipant,
} from '../services/championshipService';
import {
  batchAssignApprovedDrawToGroups,
  batchUpdatePreRegistrationAvatars,
  batchUpdateRegistrationAvatars,
  pickRandomAvailableGroupId,
} from '../services/registrationService';
import {
  clearAvatarCache,
  lookupYouTubeMetadata,
  resolveMissingChannelAvatarsBatch,
} from '../services/youtubeLookupService';
import type {
  AiAssistResponse,
  AuthSessionState,
  ChampionshipConfig,
  Group,
  Matchup,
  Participant,
  YouTubeLookupResult,
} from '../types/championship';
import { useNowTick } from '../utils/votingRules';

interface AdminPageProps {
  authSession: AuthSessionState;
  config: ChampionshipConfig;
  groups: Group[];
  matchups: Matchup[];
  matchupsPersisted: boolean;
  participants: Participant[];
  isPreviewDemo: boolean;
  dbConfigured?: boolean;
  onRefreshData: (options?: { silent?: boolean }) => Promise<void>;
}

const EMPTY_DASHBOARD: AdminDashboardResponse = {
  state: {
    config: {} as ChampionshipConfig,
    groups: [],
    matchups: [],
    participants: [],
    publishedResults: [],
    isPreviewDemo: false,
    matchupsPersisted: false,
    dbConfigured: false,
    serverTimeMs: 0,
  },
  votesByContest: {},
  totalVotesByContest: {},
  recentVotes: [],
  registrations: [],
  preRegistrations: [],
  channelRegistry: [],
  announcements: [],
  chatMessages: [],
  chatRoles: [],
  chatUsers: [],
  chatPunishments: [],
  admins: [],
  auditLogs: [],
};

export function AdminPage({
  authSession,
  config,
  groups,
  matchups,
  matchupsPersisted,
  participants,
  isPreviewDemo,
  dbConfigured = true,
  onRefreshData,
}: AdminPageProps) {
  const { navigate, search } = useRouter();
  const [activeTab, setActiveTab] = useState<AdminWorkspace>('overview');
  const [votingSubRequest, setVotingSubRequest] = useState<
    'votes' | 'oitavas' | 'groups' | 'tools' | null
  >(null);
  const [participantsSubTab, setParticipantsSubTab] = useState<
    'roster' | 'videos' | 'registrations' | 'registry'
  >('roster');
  const [videosStageRequest, setVideosStageRequest] = useState<
    'groups' | 'round_of_32' | 'round_of_16' | 'quarterfinals' | 'semifinals' | 'final' | null
  >(null);
  const [bracketSubTab, setBracketSubTab] = useState<'knockout' | 'groups' | 'draw'>('knockout');
  const [communitySubTab, setCommunitySubTab] = useState<
    'chat' | 'announcements' | 'roles' | 'moderation' | 'feedback'
  >('chat');
  const [unreadFeedbackCount, setUnreadFeedbackCount] = useState(0);
  const [aiPendingCount, setAiPendingCount] = useState(0);
  const [settingsSubRequest, setSettingsSubRequest] = useState<string | null>(null);
  const [commandJumpQuery, setCommandJumpQuery] = useState('');
  const [commandJumpOpen, setCommandJumpOpen] = useState(false);
  const [smartAiLoading, setSmartAiLoading] = useState(false);
  const [smartAiResult, setSmartAiResult] = useState<AiAssistResponse | null>(null);
  const [smartAiError, setSmartAiError] = useState<string | null>(null);
  const smartSearchRef = useRef<HTMLInputElement | null>(null);
  const smartSearchBoxRef = useRef<HTMLDivElement | null>(null);
  const [inspectedUserUuid, setInspectedUserUuid] = useState<string>('');
  const [registrySearch, setRegistrySearch] = useState('');

  const [dashboard, setDashboard] = useState<AdminDashboardResponse>(EMPTY_DASHBOARD);
  const safeRegistrations = Array.isArray(dashboard?.registrations) ? dashboard.registrations : [];
  const safePreRegistrations = Array.isArray(dashboard?.preRegistrations) ? dashboard.preRegistrations : [];
  const safeChannelRegistry = Array.isArray(dashboard?.channelRegistry) ? dashboard.channelRegistry : [];
  const safeChatPunishments = Array.isArray(dashboard?.chatPunishments) ? dashboard.chatPunishments : [];
  const safeChatMessages = Array.isArray(dashboard?.chatMessages) ? dashboard.chatMessages : [];
  const safeChatRoles = Array.isArray(dashboard?.chatRoles) ? dashboard.chatRoles : [];
  const safeAnnouncements = Array.isArray(dashboard?.announcements) ? dashboard.announcements : [];
  const safeParticipants = Array.isArray(participants) ? participants : [];
  const safeGroups = Array.isArray(groups) ? groups : [];
  const safeMatchups = Array.isArray(matchups) ? matchups : [];
  const [actorRole, setActorRole] = useState<'super_admin' | 'admin' | null>(null);
  const [dbConfiguredState, setDbConfiguredState] = useState<boolean>(dbConfigured);
  const [loadingAdmin, setLoadingAdmin] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );

  // Participant Editor State
  const [editingParticipant, setEditingParticipant] = useState<Participant | null>(null);
  const [isParticipantModalOpen, setIsParticipantModalOpen] = useState(false);
  const [lookupPreview, setLookupPreview] = useState<YouTubeLookupResult | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [lookupLoading, setLookupLoading] = useState(false);
  const lastLookedUpKeyRef = useRef<string>('');

  // Group Editor State
  const [editingGroup, setEditingGroup] = useState<Group | null>(null);
  const [isGroupModalOpen, setIsGroupModalOpen] = useState(false);

  // Config Draft State synced with PostgreSQL + Real Auto-Save
  const [serverConfig, setServerConfig] = useState<ChampionshipConfig>(config);
  const [configDraft, setConfigDraftState] = useState<ChampionshipConfig>(config);
  const configDirtyRef = useRef(false);

  const setConfigDraft: React.Dispatch<React.SetStateAction<ChampionshipConfig>> = useCallback(
    (updater) => {
      configDirtyRef.current = true;
      setConfigDraftState(updater);
    },
    [],
  );

  const applyConfirmedConfig = useCallback((confirmed: ChampionshipConfig) => {
    configDirtyRef.current = false;
    setServerConfig(confirmed);
    setConfigDraftState(confirmed);
  }, []);

  useEffect(() => {
    setServerConfig(config);
    if (!configDirtyRef.current && !busyAction) {
      setConfigDraftState(config);
    }
  }, [config, busyAction]);

  useEffect(() => {
    setDbConfiguredState(dbConfigured);
  }, [dbConfigured]);

  const nowMs = useNowTick(1000);

  // Registrations verification maps
  const [regVerifyMap, setRegVerifyMap] = useState<Record<string, YouTubeLookupResult>>({});
  const [regCustomAvatarMap, setRegCustomAvatarMap] = useState<Record<string, string>>({});

  // Fair & Dramatic Group Draw State
  const [drawMode, setDrawMode] = useState<'real_only' | 'all'>('real_only');
  const [drawSource, setDrawSource] = useState<'participants' | 'approved_waiting'>(
    'participants',
  );
  const [drawDraft, setDrawDraft] = useState<Array<{ group: Group; members: Participant[] }> | null>(
    null,
  );
  const [drawRemovedIds, setDrawRemovedIds] = useState<string[]>([]);
  const [drawSeed, setDrawSeed] = useState<string>('');
  const [isDrawing, setIsDrawing] = useState(false);

  // Dramatic Broadcast Draw Stage State
  const [dramaticDrawOpen, setDramaticDrawOpen] = useState(false);
  const [dramaticQueue, setDramaticQueue] = useState<DramaticDrawQueueItem[]>([]);
  const [dramaticStaticBuckets, setDramaticStaticBuckets] = useState<
    Record<string, Array<{ id: string; name: string; avatarUrl?: string; isDemo?: boolean }>>
  >({});
  const [dramaticSeed, setDramaticSeed] = useState('');
  const [dramaticSourceUsed, setDramaticSourceUsed] = useState<'participants' | 'approved_waiting'>(
    'participants',
  );
  const [dramaticReplaceDemoIds, setDramaticReplaceDemoIds] = useState<string[]>([]);

  const autoSaveBusyRef = useRef(false);
  const adminPollInFlightRef = useRef(false);

  const loadAdminRecords = useCallback(
    async (options?: { silent?: boolean }) => {
      if (!authSession.isAdmin) return;
      if (options?.silent && adminPollInFlightRef.current) return;
      adminPollInFlightRef.current = true;
      if (!options?.silent) {
        setLoadingAdmin(true);
      }
      try {
        const [dash, fbRes, aiRes] = await Promise.all([
          fetchAdminDashboard(),
          fetchAdminFeedback().catch(() => null),
          fetchAdminAiStatus().catch(() => null),
        ]);
        const normalized = normalizeAdminDashboardResponse(
          dash as unknown as Record<string, unknown>,
        );
        setDashboard(normalized);
        setActorRole(normalized.actorRole || null);
        setDbConfiguredState(normalized.state?.dbConfigured !== false);
        if (fbRes && Array.isArray(fbRes.items)) {
          setUnreadFeedbackCount(
            typeof fbRes.unreadCount === 'number'
              ? fbRes.unreadCount
              : fbRes.items.filter((item) => !item.isRead).length,
          );
        }
        if (aiRes) {
          setAiPendingCount(aiRes.pendingCount);
        }
        if (normalized.state?.config?.title) {
          setServerConfig(normalized.state.config);
          if (!configDirtyRef.current && !autoSaveBusyRef.current) {
            setConfigDraftState(normalized.state.config);
          }
        }
      } catch (err) {
        if (err instanceof AdminApiError && err.status === 503) {
          setDbConfiguredState(false);
        } else if (!options?.silent) {
          setFeedback({
            type: 'error',
            text: err instanceof Error ? err.message : 'Erro ao carregar dados administrativos.',
          });
        }
      } finally {
        adminPollInFlightRef.current = false;
        if (!options?.silent) {
          setLoadingAdmin(false);
        }
      }
    },
    [authSession.isAdmin],
  );

  useEffect(() => {
    if (authSession.ready && authSession.isAdmin) {
      void loadAdminRecords();
    }
  }, [authSession.ready, authSession.isAdmin, isPreviewDemo, loadAdminRecords]);

  // Real Backend-Confirmed Auto-Save Hook (calm 5s idle interval so typing never glitches)
  const autoSave = useAutoSave({
    enabled: authSession.isAdmin && dbConfiguredState && !isPreviewDemo,
    draft: configDraft,
    serverConfig,
    debounceMs: 5000,
    onSaved: (confirmed, hasNewerLocalEdits) => {
      setServerConfig(confirmed);
      if (!hasNewerLocalEdits) {
        configDirtyRef.current = false;
        setConfigDraftState(confirmed);
        void onRefreshData({ silent: true });
      }
    },
    onConflict: (latestServerConfig) => {
      setServerConfig(latestServerConfig);
      if (!configDirtyRef.current) {
        setConfigDraftState(latestServerConfig);
        return;
      }
      setFeedback({
        type: 'error',
        text: 'As configurações mudaram em outro acesso. Clique em "Salvar agora" na barra superior ou atualize os dados.',
      });
    },
  });

  useEffect(() => {
    autoSaveBusyRef.current = autoSave.hasUnsavedChanges || autoSave.status === 'saving';
  }, [autoSave.hasUnsavedChanges, autoSave.status]);

  // Adaptive live polling for real-time vote tallies, registrations, chat, and audit logs
  useEffect(() => {
    if (!authSession.ready || !authSession.isAdmin) return;
    let disposed = false;
    let timerId: number | null = null;

    const runSilentSync = async () => {
      const activeTag = document.activeElement?.tagName;
      const isTyping =
        activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT';
      if (disposed || busyAction || autoSaveBusyRef.current || isTyping) return;
      await Promise.allSettled([
        onRefreshData({ silent: true }),
        loadAdminRecords({ silent: true }),
      ]);
    };

    const scheduleNext = () => {
      if (disposed) return;
      const delayMs = document.visibilityState === 'visible' ? 4000 : 20000;
      timerId = window.setTimeout(async () => {
        await runSilentSync();
        scheduleNext();
      }, delayMs);
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        if (timerId !== null) window.clearTimeout(timerId);
        void runSilentSync().finally(() => scheduleNext());
      }
    };

    scheduleNext();
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      disposed = true;
      if (timerId !== null) window.clearTimeout(timerId);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [authSession.ready, authSession.isAdmin, busyAction, loadAdminRecords, onRefreshData]);

  // Global Ctrl+K / Cmd+K / '/' shortcut for Smart Global Search
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isField =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT' ||
        target?.isContentEditable;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        smartSearchRef.current?.focus();
        setCommandJumpOpen(true);
        return;
      }
      if (!isField && e.key === '/') {
        e.preventDefault();
        smartSearchRef.current?.focus();
        setCommandJumpOpen(true);
        return;
      }
      if (e.key === 'Escape') {
        setCommandJumpOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (!commandJumpOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      const box = smartSearchBoxRef.current;
      if (box && !box.contains(e.target as Node)) {
        setCommandJumpOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [commandJumpOpen]);

  useEffect(() => {
    if (!search) return;
    const params = new URLSearchParams(search);
    const tabParam = (params.get('tab') || '').trim().toLowerCase();
    const subParam = (params.get('sub') || '').trim().toLowerCase() || undefined;
    const validTabs: AdminTab[] = [
      'overview',
      'ai',
      'broadcast',
      'voting',
      'bracket',
      'participants',
      'community',
      'settings',
      'videos',
      'chat',
      'roles',
      'moderation',
      'announcements',
      'audit',
    ];
    if (validTabs.includes(tabParam as AdminTab)) {
      const resolved = resolveAdminNavigation(tabParam as AdminTab, subParam);
      setActiveTab(resolved.workspace);
      if (resolved.votingSub) setVotingSubRequest(resolved.votingSub);
      if (resolved.participantsSub) setParticipantsSubTab(resolved.participantsSub);
      if (resolved.videosStage) setVideosStageRequest(resolved.videosStage);
      if (resolved.bracketSub) setBracketSubTab(resolved.bracketSub);
      if (resolved.communitySub) setCommunitySubTab(resolved.communitySub);
      if (resolved.settingsSub) setSettingsSubRequest(resolved.settingsSub);
    }
  }, [search]);

  const handleSmartSearchAskAi = async () => {
    const prompt = commandJumpQuery.trim();
    if (prompt.length < 2 || smartAiLoading) return;
    setCommandJumpOpen(true);
    setSmartAiLoading(true);
    setSmartAiError(null);
    setSmartAiResult(null);
    try {
      const res = await askAdminAiAssistant(prompt, { mode: 'fast' });
      setSmartAiResult(res);
    } catch (err) {
      setSmartAiError(formatAdminError(err));
    } finally {
      setSmartAiLoading(false);
    }
  };

  const handleNavigate = (tab: AdminTab, subTab?: string) => {
    const resolved = resolveAdminNavigation(tab, subTab);
    setActiveTab(resolved.workspace);
    if (resolved.votingSub) {
      setVotingSubRequest(resolved.votingSub);
    }
    if (resolved.participantsSub) {
      setParticipantsSubTab(resolved.participantsSub);
    }
    if (resolved.videosStage) {
      setVideosStageRequest(resolved.videosStage);
    }
    if (resolved.bracketSub) {
      setBracketSubTab(resolved.bracketSub);
    }
    if (resolved.communitySub) {
      setCommunitySubTab(resolved.communitySub);
    }
    if (resolved.settingsSub) {
      setSettingsSubRequest(resolved.settingsSub);
    }
  };

  // Exact server vote stats across ALL votes (not limited to recentVotes)
  const stats = useMemo(() => {
    const votesByGroup = new Map<string, number>();
    const votesByParticipant = new Map<string, number>();
    let totalVotes = 0;

    for (const [contestId, contestTotal] of Object.entries(dashboard.totalVotesByContest || {})) {
      const count = Number(contestTotal) || 0;
      totalVotes += count;
      votesByGroup.set(contestId, count);
    }

    for (const contestCounts of Object.values(dashboard.votesByContest || {})) {
      for (const [participantId, count] of Object.entries(contestCounts)) {
        votesByParticipant.set(
          participantId,
          (votesByParticipant.get(participantId) || 0) + (Number(count) || 0),
        );
      }
    }

    let topParticipant: { participant: Participant; votes: number } | null = null;
    for (const p of safeParticipants) {
      const c = votesByParticipant.get(p.id) || 0;
      if (!topParticipant || c > topParticipant.votes) {
        topParticipant = { participant: p, votes: c };
      }
    }

    let topGroup: { group: Group; votes: number } | null = null;
    for (const g of safeGroups) {
      const c = votesByGroup.get(g.id) || 0;
      if (!topGroup || c > topGroup.votes) {
        topGroup = { group: g, votes: c };
      }
    }

    const maxGroupVotes = Math.max(1, ...safeGroups.map((g) => votesByGroup.get(g.id) || 0));

    return {
      totalVotes,
      votesByGroup,
      votesByParticipant,
      topParticipant,
      topGroup,
      maxGroupVotes,
    };
  }, [dashboard.totalVotesByContest, dashboard.votesByContest, safeGroups, safeParticipants]);

  // Automatic debounced recognition whenever a YouTube channel or video URL is pasted in Participant modal
  useEffect(() => {
    if (!isParticipantModalOpen || !editingParticipant) return;
    const ch = (editingParticipant.channelUrl || '').trim();
    const vid = editingParticipant.youtubeUrl.trim();
    const key = `${ch}|${vid}`;

    if (!looksLikeYouTubeInput(ch) && !looksLikeYouTubeInput(vid)) return;
    if (key === lastLookedUpKeyRef.current) return;

    const timer = window.setTimeout(() => {
      void runYouTubeLookup(ch, vid, true);
    }, 650);

    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isParticipantModalOpen, editingParticipant?.channelUrl, editingParticipant?.youtubeUrl]);

  if (!authSession.ready) {
    return (
      <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-16 text-center text-sm text-zinc-400">
        Verificando sessão administrativa...
      </div>
    );
  }

  const handleGoogleSignIn = async (useRedirect = false) => {
    setSigningIn(true);
    setAuthError(null);
    try {
      if (useRedirect) {
        await signInAdminWithRedirect();
      } else {
        await signInAdmin();
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('popup-blocked')) {
        setAuthError(
          'O navegador bloqueou o pop-up de login. Clique em "Entrar por redirecionamento" abaixo.',
        );
      } else if (msg.includes('unauthorized-domain')) {
        setAuthError(
          'Este domínio ainda não está autorizado no Firebase Auth (Authentication → Settings → Authorized domains).',
        );
      } else if (msg.includes('popup-closed-by-user')) {
        setAuthError('Login cancelado antes da conclusão.');
      } else {
        setAuthError(`Não foi possível entrar: ${msg}`);
      }
    } finally {
      setSigningIn(false);
    }
  };

  const displayedAuthError = authError || authSession.authError || null;

  if (!authSession.user) {
    return (
      <div className="max-w-md mx-auto px-4 pt-20">
        <div className="studio-panel p-8 rounded-sm space-y-6">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 text-xs text-zinc-400">
              <Lock className="w-3.5 h-3.5 text-amber-400" />
              <span>Área restrita · CAMP JP</span>
            </div>
            <h1 className="font-display text-2xl font-bold text-white">Painel Administrativo</h1>
            <p className="text-xs text-zinc-400 leading-relaxed">
              Acesse com sua conta Google autorizada para gerenciar participantes, canais, vídeos,
              janelas de votação, chat ao vivo e publicação de resultados.
            </p>
          </div>

          {displayedAuthError && (
            <div
              role="alert"
              className="border border-red-900/50 bg-red-950/20 px-3.5 py-2.5 rounded-sm text-xs text-red-200 leading-relaxed"
            >
              {displayedAuthError}
            </div>
          )}

          <div className="space-y-2.5">
            <button
              type="button"
              disabled={signingIn}
              onClick={() => void handleGoogleSignIn(false)}
              className="w-full min-h-[44px] py-3 px-4 text-sm font-semibold bg-zinc-100 hover:bg-white disabled:opacity-50 text-zinc-950 rounded-sm transition-colors"
            >
              {signingIn ? 'Conectando...' : 'Entrar com Google'}
            </button>
            <button
              type="button"
              disabled={signingIn}
              onClick={() => void handleGoogleSignIn(true)}
              className="w-full min-h-[42px] py-2.5 px-4 text-xs font-medium text-zinc-400 hover:text-zinc-200 border border-zinc-800 hover:border-zinc-700 rounded-sm transition-colors"
            >
              Entrar por redirecionamento (alternativo)
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!authSession.isAdmin) {
    return (
      <div className="max-w-lg mx-auto px-4 pt-20">
        <div className="studio-panel p-8 rounded-sm space-y-5">
          <div className="flex items-center gap-2 text-xs text-zinc-300">
            <ShieldAlert className="w-4 h-4 text-amber-400" />
            <span>Acesso não autorizado</span>
          </div>
          <h1 className="font-display text-2xl font-bold text-white">
            Permissão administrativa necessária
          </h1>
          <p className="text-sm text-zinc-400 leading-relaxed">
            A conta conectada (
            <span className="text-zinc-200">
              {authSession.user.email || authSession.user.uid}
            </span>
            ) não possui permissão administrativa registrada para o CAMP JP.
          </p>
          {authSession.serverVerifyError && (
            <div
              role="alert"
              className="border border-red-900/60 bg-red-950/30 px-3.5 py-2.5 rounded-sm text-xs text-red-200 leading-relaxed"
            >
              Detalhe do servidor: {authSession.serverVerifyError}
            </div>
          )}
          <p className="text-xs text-zinc-500 font-mono-tabular">UID: {authSession.user.uid}</p>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={signingIn}
              onClick={() => {
                setSigningIn(true);
                void revalidateAdminSession().finally(() => setSigningIn(false));
              }}
              className="min-h-[42px] inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold bg-zinc-100 hover:bg-white disabled:opacity-50 text-zinc-950 rounded-sm"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${signingIn ? 'animate-spin' : ''}`} />
              <span>{signingIn ? 'Verificando...' : 'Verificar acesso novamente'}</span>
            </button>
            <button
              type="button"
              disabled={signingIn}
              onClick={() => {
                setSigningIn(true);
                void signOutAdmin()
                  .then(() => handleGoogleSignIn(false))
                  .finally(() => setSigningIn(false));
              }}
              className="min-h-[42px] inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold bg-amber-400 hover:bg-amber-300 disabled:opacity-50 text-zinc-950 rounded-sm"
            >
              <span>Trocar conta Google</span>
            </button>
            <button
              type="button"
              onClick={() => void signOutAdmin()}
              className="min-h-[42px] inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium text-zinc-200 border border-zinc-700 hover:border-zinc-500 rounded-sm"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sair da conta</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  const runAction = async (
    key: string,
    fn: () => Promise<void>,
    successMessage: string | (() => string),
  ): Promise<boolean> => {
    setBusyAction(key);
    setFeedback(null);
    try {
      await fn();
      configDirtyRef.current = false;
      await Promise.allSettled([onRefreshData(), loadAdminRecords()]);
      const resolvedText =
        typeof successMessage === 'function' ? successMessage() : successMessage;
      setFeedback({ type: 'success', text: resolvedText });
      return true;
    } catch (err) {
      setFeedback({
        type: 'error',
        text: formatAdminError(err),
      });
      return false;
    } finally {
      setBusyAction(null);
    }
  };

  const handleSyncAllAvatars = async (scope: 'all' | 'partners' = 'all') => {
    const partnerList = Array.isArray(configDraft.partnerYoutubers) ? configDraft.partnerYoutubers : [];
    const targetParticipants =
      scope === 'partners'
        ? []
        : safeParticipants.filter(
            (p) => !p.isDemo && (Boolean(p.channelUrl?.trim()) || Boolean(p.youtubeUrl?.trim())),
          );
    const targetPartners = partnerList.filter((partner) => Boolean(partner.channelUrl?.trim()));
    const targetRegistrations =
      scope === 'partners'
        ? []
        : safeRegistrations.filter((r) => Boolean(r.channelUrl?.trim()));
    const targetPreRegistrations =
      scope === 'partners'
        ? []
        : safePreRegistrations.filter((pre) => Boolean(pre.channelUrl?.trim()));

    const batchItems = [
      ...targetParticipants.map((p) => ({
        key: `p:${p.id}`,
        channelUrl: p.channelUrl,
        youtubeUrl: p.youtubeUrl,
      })),
      ...targetPartners.map((partner) => ({
        key: `partner:${partner.id}`,
        channelUrl: partner.channelUrl,
      })),
      ...targetRegistrations.map((reg) => ({
        key: `reg:${reg.id}`,
        channelUrl: reg.channelUrl,
      })),
      ...targetPreRegistrations.map((pre) => ({
        key: `pre:${pre.id}`,
        channelUrl: pre.channelUrl,
      })),
    ];

    if (batchItems.length === 0) {
      setFeedback({
        type: 'error',
        text: 'Nenhum competidor real, inscrito ou parceiro possui link/@ de canal configurado para buscar foto.',
      });
      return;
    }

    let updatedParticipantsCount = 0;
    let updatedPartnersCount = 0;
    let updatedRegistrationsCount = 0;

    await runAction(
      `sync-avatars-${scope}`,
      async () => {
        if (isPreviewDemo) {
          await ensureChampionshipInitialized(false);
        }
        clearAvatarCache();
        const resolvedMap = await resolveMissingChannelAvatarsBatch(batchItems, {
          forceRefresh: true,
        });

        const participantUpdates: Array<{
          id: string;
          avatarUrl: string;
          channelName?: string;
          channelUrl?: string;
        }> = [];
        for (const p of targetParticipants) {
          const hit = resolvedMap[`p:${p.id}`];
          if (!hit?.avatarUrl) continue;
          const nextName =
            !p.channelName?.trim() && hit.channelName ? hit.channelName : undefined;
          const nextUrl = !p.channelUrl?.trim() && hit.channelUrl ? hit.channelUrl : undefined;
          if (hit.avatarUrl !== p.avatarUrl || nextName || nextUrl) {
            participantUpdates.push({
              id: p.id,
              avatarUrl: hit.avatarUrl,
              channelName: nextName,
              channelUrl: nextUrl,
            });
          }
        }
        if (participantUpdates.length > 0) {
          updatedParticipantsCount = await batchUpdateParticipantAvatars(
            participantUpdates,
            safeParticipants,
          );
        }

        const regUpdates: Array<{
          id: string;
          avatarUrl: string;
          channelHandle?: string;
          channelUrl?: string;
        }> = [];
        for (const r of targetRegistrations) {
          const hit = resolvedMap[`reg:${r.id}`];
          if (!hit?.avatarUrl || hit.avatarUrl === r.avatarUrl) continue;
          regUpdates.push({
            id: r.id,
            avatarUrl: hit.avatarUrl,
            channelHandle: !r.channelHandle?.trim() ? hit.channelName || undefined : undefined,
            channelUrl: !r.channelUrl?.trim() ? hit.channelUrl || undefined : undefined,
          });
        }

        const preRegUpdates: Array<{
          id: string;
          avatarUrl: string;
          channelHandle?: string;
          channelUrl?: string;
        }> = [];
        for (const pre of targetPreRegistrations) {
          const hit = resolvedMap[`pre:${pre.id}`];
          if (!hit?.avatarUrl || hit.avatarUrl === pre.avatarUrl) continue;
          preRegUpdates.push({
            id: pre.id,
            avatarUrl: hit.avatarUrl,
            channelHandle: !pre.channelHandle?.trim() ? hit.channelName || undefined : undefined,
            channelUrl: !pre.channelUrl?.trim() ? hit.channelUrl || undefined : undefined,
          });
        }

        const [savedRegs, savedPreRegs] = await Promise.all([
          regUpdates.length > 0 ? batchUpdateRegistrationAvatars(regUpdates) : Promise.resolve(0),
          preRegUpdates.length > 0
            ? batchUpdatePreRegistrationAvatars(preRegUpdates)
            : Promise.resolve(0),
        ]);
        updatedRegistrationsCount = savedRegs + savedPreRegs;

        let partnerChanged = false;
        const nextPartners = partnerList.map((partner) => {
          const hit = resolvedMap[`partner:${partner.id}`];
          if (!hit?.avatarUrl || hit.avatarUrl === partner.avatarUrl) return partner;
          partnerChanged = true;
          updatedPartnersCount += 1;
          return {
            ...partner,
            avatarUrl: hit.avatarUrl,
          };
        });
        if (partnerChanged) {
          const nextConfig: ChampionshipConfig = {
            ...configDraft,
            partnerYoutubers: nextPartners,
          };
          setConfigDraft(nextConfig);
          if (isPreviewDemo) {
            await ensureChampionshipInitialized(false, nextConfig);
          } else {
            await saveChampionshipConfig(nextConfig);
          }
        }
      },
      () =>
        updatedParticipantsCount + updatedPartnersCount + updatedRegistrationsCount > 0
          ? `Sincronização concluída: ${updatedParticipantsCount} competidor(es), ${updatedPartnersCount} parceiro(s) e ${updatedRegistrationsCount} inscrição(ões) atualizados com foto oficial.`
          : 'Fotos verificadas — todos os canais consultados já estavam com a foto oficial atualizada.',
    );
  };

  const createEmptyParticipant = (groupId: string, slotOrder: number): Participant => ({
    id: `part_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name: '',
    channelName: '',
    channelUrl: '',
    groupId,
    slotOrder,
    avatarUrl: '',
    bannerUrl: '',
    youtubeUrl: '',
    thumbnailUrl: '',
    editTitle: '',
    description: '',
    isDemo: false,
    qualified: false,
  });

  const openParticipantEditor = (p: Participant) => {
    const prepared: Participant = {
      ...p,
      channelName: p.channelName || '',
      channelUrl: p.channelUrl || '',
      bannerUrl: p.bannerUrl || '',
      thumbnailUrl: p.thumbnailUrl || '',
    };
    setEditingParticipant(prepared);
    lastLookedUpKeyRef.current = `${(prepared.channelUrl || '').trim()}|${prepared.youtubeUrl.trim()}`;
    setLookupPreview(null);
    setLookupError(null);
    setIsParticipantModalOpen(true);
  };

  const openNewParticipantForGroup = (groupId: string) => {
    const existingInGroup = safeParticipants.filter((p) => p.groupId === groupId);
    const usedSlots = new Set(existingInGroup.map((p) => p.slotOrder));
    let nextSlot = 1;
    while (usedSlots.has(nextSlot) && nextSlot <= 16) nextSlot += 1;
    openParticipantEditor(createEmptyParticipant(groupId, nextSlot));
  };

  async function runYouTubeLookup(
    targetChannelUrl: string,
    targetVideoUrl: string,
    silent = false,
  ): Promise<YouTubeLookupResult | null> {
    const cleanChannel = targetChannelUrl.trim();
    const cleanVideo = targetVideoUrl.trim();
    if (!cleanChannel && !cleanVideo) return null;

    setLookupLoading(true);
    if (!silent) setLookupError(null);
    try {
      const res = await lookupYouTubeMetadata({
        channelUrl: cleanChannel,
        videoUrl: cleanVideo,
      });
      lastLookedUpKeyRef.current = `${cleanChannel}|${cleanVideo}`;
      setLookupPreview(res);
      setLookupError(null);
      setEditingParticipant((prev) =>
        prev
          ? {
              ...prev,
              name: prev.name.trim() || res.channelName || '',
              channelName: res.channelName || prev.channelName || '',
              channelUrl: res.channelUrl || prev.channelUrl || '',
              avatarUrl: res.avatarUrl || prev.avatarUrl || '',
              bannerUrl: res.bannerUrl || prev.bannerUrl || '',
              editTitle: prev.editTitle.trim() || res.videoTitle || '',
              thumbnailUrl: res.thumbnailUrl || prev.thumbnailUrl || '',
              isDemo: false,
            }
          : null,
      );
      return res;
    } catch (err) {
      if (!silent) {
        setLookupError(
          err instanceof Error
            ? err.message
            : 'Não foi possível reconhecer os dados do canal no YouTube.',
        );
      }
      return null;
    } finally {
      setLookupLoading(false);
    }
  }

  const triggerFairDrawPreview = (modeOverride?: 'real_only' | 'all', switchToDrawTab = false) => {
    if (safeGroups.length === 0 || safeParticipants.length === 0) return;
    const mode = modeOverride || drawMode;
    setDrawMode(mode);
    setIsDrawing(true);

    if (switchToDrawTab) {
      setActiveTab('bracket');
      setBracketSubTab('draw');
    }

    const randBytes = new Uint32Array(2);
    crypto.getRandomValues(randBytes);
    const seedLabel = `CAMPJP-${randBytes[0].toString(16).slice(0, 4).toUpperCase()}-${randBytes[1].toString(16).slice(0, 4).toUpperCase()}`;

    window.setTimeout(() => {
      const orderedGroups = [...safeGroups].sort((a, b) => a.order - b.order);
      const realEditors = safeParticipants.filter((p) => !p.isDemo);
      const exampleSlots = safeParticipants.filter((p) => p.isDemo);
      const buckets = new Map<string, Participant[]>();
      for (const g of orderedGroups) buckets.set(g.id, []);
      const unusedExamples: string[] = [];

      if (mode === 'real_only' && realEditors.length > 0) {
        const shuffledReal = secureShuffle(realEditors);
        const shuffledExamples = secureShuffle(exampleSlots);

        shuffledReal.forEach((editor, idx) => {
          const target = orderedGroups[idx % orderedGroups.length];
          buckets.get(target.id)?.push(editor);
        });

        const targetSlots = Math.max(4, configDraft.slotsPerGroup || 4);
        let exIdx = 0;
        for (const g of orderedGroups) {
          const list = buckets.get(g.id)!;
          if (list.length === 0) {
            while (list.length < targetSlots && exIdx < shuffledExamples.length) {
              list.push(shuffledExamples[exIdx++]);
            }
          }
        }
        while (exIdx < shuffledExamples.length) {
          unusedExamples.push(shuffledExamples[exIdx++].id);
        }
      } else {
        const shuffledAll = secureShuffle(safeParticipants);
        shuffledAll.forEach((p, idx) => {
          const target = orderedGroups[idx % orderedGroups.length];
          buckets.get(target.id)?.push(p);
        });
      }

      const result = orderedGroups.map((g) => ({
        group: g,
        members: buckets.get(g.id) || [],
      }));

      setDrawSeed(seedLabel);
      setDrawRemovedIds(unusedExamples);
      setDrawDraft(result);
      setIsDrawing(false);
    }, 450);
  };

  const openDramaticDrawStage = (sourceOverride?: 'participants' | 'approved_waiting') => {
    const approvedWaiting = safeRegistrations.filter(
      (r) => r.status === 'approved' && !r.assignedGroupId,
    );
    const chosenSource =
      sourceOverride ||
      (drawSource === 'approved_waiting' && approvedWaiting.length > 0
        ? 'approved_waiting'
        : drawSource === 'participants'
          ? 'participants'
          : approvedWaiting.length > 0
            ? 'approved_waiting'
            : 'participants');

    const orderedGroups = [...safeGroups].sort((a, b) => a.order - b.order);
    if (orderedGroups.length === 0) return;

    const randBytes = new Uint32Array(2);
    crypto.getRandomValues(randBytes);
    const seedLabel = `CAMPJP-${randBytes[0].toString(16).slice(0, 4).toUpperCase()}-${randBytes[1].toString(16).slice(0, 4).toUpperCase()}`;

    const staticBuckets: Record<
      string,
      Array<{ id: string; name: string; avatarUrl?: string; isDemo?: boolean }>
    > = {};
    for (const g of orderedGroups) staticBuckets[g.id] = [];

    const queue: DramaticDrawQueueItem[] = [];
    const replaceDemoIds: string[] = [];

    if (chosenSource === 'approved_waiting' && approvedWaiting.length > 0) {
      const shuffledWaiting = secureShuffle(approvedWaiting);
      const groupRealCounts = new Map<string, number>();
      const availableDemosByGroup = new Map<string, Participant[]>();

      for (const g of orderedGroups) {
        const reals = safeParticipants.filter((p) => p.groupId === g.id && !p.isDemo);
        const demos = safeParticipants
          .filter((p) => p.groupId === g.id && p.isDemo)
          .sort((a, b) => a.slotOrder - b.slotOrder);
        groupRealCounts.set(g.id, reals.length);
        availableDemosByGroup.set(g.id, [...demos]);
        staticBuckets[g.id] = reals.map((r) => ({
          id: r.id,
          name: r.name,
          avatarUrl: r.avatarUrl,
          isDemo: false,
        }));
      }

      const rotatedGroups = secureShuffle(orderedGroups);
      shuffledWaiting.forEach((reg) => {
        const sortedTargets = [...rotatedGroups].sort(
          (a, b) => (groupRealCounts.get(a.id) || 0) - (groupRealCounts.get(b.id) || 0),
        );
        const target = sortedTargets[0];
        const nextCount = (groupRealCounts.get(target.id) || 0) + 1;
        groupRealCounts.set(target.id, nextCount);

        const demos = availableDemosByGroup.get(target.id) || [];
        const demoToReplace = demos.shift();
        if (demoToReplace) replaceDemoIds.push(demoToReplace.id);

        const verified = regVerifyMap[reg.id];
        const chosenAvatar =
          (regCustomAvatarMap[reg.id] || '').trim() || verified?.avatarUrl || reg.avatarUrl || '';

        queue.push({
          itemId: reg.id,
          name: reg.name,
          avatarUrl: chosenAvatar,
          channelHandle: verified?.channelName || reg.channelHandle || reg.name,
          groupId: target.id,
          slotOrder: demoToReplace?.slotOrder || nextCount,
          reg,
        });
      });

      for (const g of orderedGroups) {
        if ((groupRealCounts.get(g.id) || 0) === 0) {
          const remainingDemos = availableDemosByGroup.get(g.id) || [];
          staticBuckets[g.id].push(
            ...remainingDemos.map((d) => ({
              id: d.id,
              name: d.name,
              avatarUrl: d.avatarUrl,
              isDemo: true,
            })),
          );
        } else {
          const unused = availableDemosByGroup.get(g.id) || [];
          unused.forEach((d) => replaceDemoIds.push(d.id));
        }
      }
    } else {
      const realEditors = safeParticipants.filter((p) => !p.isDemo);
      const exampleSlots = safeParticipants.filter((p) => p.isDemo);
      const pool = drawMode === 'real_only' && realEditors.length > 0 ? realEditors : safeParticipants;
      const shuffled = secureShuffle(pool);
      const groupSlotCounters = new Map<string, number>();

      shuffled.forEach((p, idx) => {
        const target = orderedGroups[idx % orderedGroups.length];
        const nextSlot = (groupSlotCounters.get(target.id) || 0) + 1;
        groupSlotCounters.set(target.id, nextSlot);
        queue.push({
          itemId: p.id,
          name: p.name,
          avatarUrl: p.avatarUrl,
          channelHandle: p.channelName || p.name,
          groupId: target.id,
          slotOrder: nextSlot,
          participant: p,
        });
      });

      if (drawMode === 'real_only' && realEditors.length > 0) {
        const targetSlots = Math.max(4, configDraft.slotsPerGroup || 4);
        let exIdx = 0;
        const shuffledExamples = secureShuffle(exampleSlots);
        for (const g of orderedGroups) {
          if ((groupSlotCounters.get(g.id) || 0) === 0) {
            while (staticBuckets[g.id].length < targetSlots && exIdx < shuffledExamples.length) {
              const ex = shuffledExamples[exIdx++];
              staticBuckets[g.id].push({
                id: ex.id,
                name: ex.name,
                avatarUrl: ex.avatarUrl,
                isDemo: true,
              });
            }
          }
        }
        while (exIdx < shuffledExamples.length) {
          replaceDemoIds.push(shuffledExamples[exIdx++].id);
        }
      }
    }

    setDramaticSourceUsed(chosenSource);
    setDramaticSeed(seedLabel);
    setDramaticStaticBuckets(staticBuckets);
    setDramaticQueue(queue);
    setDramaticReplaceDemoIds(replaceDemoIds);
    setDramaticDrawOpen(true);
  };

  const handleConfirmDramaticSave = async () => {
    await runAction(
      'save-dramatic-draw',
      async () => {
        if (isPreviewDemo) {
          await ensureChampionshipInitialized(dramaticSourceUsed !== 'approved_waiting');
        }
        if (dramaticSourceUsed === 'approved_waiting') {
          await batchAssignApprovedDrawToGroups({
            assignments: dramaticQueue
              .filter((item) => item.reg)
              .map((item) => ({
                reg: item.reg!,
                groupId: item.groupId,
                slotOrder: item.slotOrder,
                avatarUrl: item.avatarUrl,
                channelName: item.channelHandle,
              })),
            replaceDemoParticipantIds: dramaticReplaceDemoIds,
            adminEmail: authSession.user?.email || 'admin',
          });
        } else {
          await applyGroupDrawAssignments(
            dramaticQueue.map((item) => ({
              participantId: item.itemId,
              groupId: item.groupId,
              slotOrder: item.slotOrder,
            })),
            safeParticipants,
          );
          if (dramaticReplaceDemoIds.length > 0) {
            const toRemove = safeParticipants.filter((p) => dramaticReplaceDemoIds.includes(p.id));
            if (toRemove.length > 0) {
              await removeExampleParticipants(toRemove);
            }
          }
        }
        setDramaticDrawOpen(false);
      },
      `Sorteio (${dramaticSeed}) salvo e anunciado oficialmente nos 8 grupos!`,
    );
  };

  const saveParticipantInternal = async (
    participantToSave: Participant,
    addNextAfterSave: boolean,
  ) => {
    let working = { ...participantToSave };
    const ch = (working.channelUrl || '').trim();
    const vid = working.youtubeUrl.trim();
    const lookupKey = `${ch}|${vid}`;
    const needsAutoRecognition =
      (looksLikeYouTubeInput(ch) || looksLikeYouTubeInput(vid)) &&
      (lookupKey !== lastLookedUpKeyRef.current || !working.avatarUrl || !working.name.trim());

    if (needsAutoRecognition) {
      const resolved = await runYouTubeLookup(ch, vid, true);
      if (resolved) {
        working = {
          ...working,
          name: working.name.trim() || resolved.channelName || '',
          channelName: resolved.channelName || working.channelName || '',
          channelUrl: resolved.channelUrl || working.channelUrl || '',
          avatarUrl: resolved.avatarUrl || working.avatarUrl || '',
          bannerUrl: resolved.bannerUrl || working.bannerUrl || '',
          editTitle: working.editTitle.trim() || resolved.videoTitle || '',
          thumbnailUrl: resolved.thumbnailUrl || working.thumbnailUrl || '',
          isDemo: false,
        };
      }
    }

    const fallbackHandle = ch.startsWith('@')
      ? ch.slice(1)
      : working.channelName?.trim() || 'Editor';
    const cleanName = working.name.trim() || (ch || vid ? fallbackHandle : '');
    if (!cleanName) return;

    const resolvedGroupId =
      working.groupId === '__random__'
        ? pickRandomAvailableGroupId(safeGroups, safeParticipants)
        : working.groupId;

    const isExistingParticipant = safeParticipants.some((p) => p.id === working.id);
    const exampleToReplace = !isExistingParticipant
      ? safeParticipants
          .filter((p) => p.groupId === resolvedGroupId && p.isDemo)
          .sort((a, b) => a.slotOrder - b.slotOrder)[0]
      : undefined;

    const resolvedSlotOrder =
      working.groupId === '__random__'
        ? (exampleToReplace?.slotOrder ??
          safeParticipants.filter((p) => p.groupId === resolvedGroupId && !p.isDemo).length + 1)
        : working.slotOrder;

    const normalized: Participant = {
      ...working,
      groupId: resolvedGroupId,
      slotOrder: resolvedSlotOrder,
      name: cleanName,
      channelName: working.channelName?.trim() || cleanName,
      editTitle: working.editTitle.trim() || `Edição — ${cleanName}`,
      isDemo: working.isDemo && !working.youtubeUrl && !working.channelUrl,
    };

    const resolvedGroupName =
      safeGroups.find((g) => g.id === resolvedGroupId)?.name || resolvedGroupId;

    const ok = await runAction(
      'save-participant',
      async () => {
        if (isPreviewDemo) {
          await ensureChampionshipInitialized(normalized.id.startsWith('demo_'));
        }
        await upsertParticipant(normalized);
        if (exampleToReplace && exampleToReplace.id !== normalized.id && !normalized.isDemo) {
          await deleteParticipant(exampleToReplace.id);
        }
      },
      `"${normalized.name}" salvo no ${resolvedGroupName} e publicado ao vivo no site.`,
    );

    if (!ok) return;

    const configuredSlotsPerGroup = Math.max(4, configDraft.slotsPerGroup || 4);
    if (addNextAfterSave) {
      let nextGroupId =
        participantToSave.groupId === '__random__' ? '__random__' : normalized.groupId;
      let nextSlot = normalized.slotOrder + 1;
      if (nextGroupId !== '__random__' && nextSlot > configuredSlotsPerGroup) {
        const currentIdx = safeGroups.findIndex((g) => g.id === normalized.groupId);
        if (currentIdx >= 0 && currentIdx + 1 < safeGroups.length) {
          nextGroupId = safeGroups[currentIdx + 1].id;
          nextSlot = 1;
        }
      }
      openParticipantEditor(createEmptyParticipant(nextGroupId, nextSlot));
    } else {
      setIsParticipantModalOpen(false);
      setEditingParticipant(null);
    }
  };

  const handleSaveGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingGroup) return;
    const ok = await runAction(
      'save-group',
      async () => {
        if (isPreviewDemo) {
          await ensureChampionshipInitialized(false);
        }
        await upsertGroup(editingGroup);
      },
      `${editingGroup.name} salvo e publicado no site.`,
    );
    if (!ok) return;
    setIsGroupModalOpen(false);
    setEditingGroup(null);
  };

  const pendingRegistrationsCount = safeRegistrations.filter(
    (r) => r.status === 'pending',
  ).length;
  const realParticipantsList = safeParticipants.filter((p) => !p.isDemo);
  const missingVideosCount = realParticipantsList.filter((p) => !p.youtubeUrl?.trim()).length;
  const activePunishmentsCount = safeChatPunishments.filter((p) => p.active).length;
  const secretNewYearCount = Math.max(
    safePreRegistrations.filter(
      (p) => p.editionTag === 'Ano Novo · 64 Vagas (Geral Secreta)',
    ).length,
    Number(configDraft.secretNewYearRegCount) || 0,
  );
  const configuredSlotsPerGroup = Math.max(4, configDraft.slotsPerGroup || 4);

  // 3 Clear Sections for Studio Sidebar + Quick Command Shortcuts
  const navGroups: Array<{
    section: string;
    items: Array<{
      id: AdminWorkspace;
      label: string;
      hint?: string;
      icon: typeof BarChart2;
      badge: number;
    }>;
  }> = [
    {
      section: 'Comando & Ao Vivo',
      items: [
        { id: 'overview', label: 'Visão Geral', hint: 'Pré-Oitavas & KPIs', icon: BarChart2, badge: 0 },
        {
          id: 'ai',
          label: 'Kroma IA',
          hint: 'Chat ao vivo · Retenções',
          icon: Sparkles,
          badge: aiPendingCount,
        },
        {
          id: 'broadcast',
          label: 'Telão & Anúncios',
          hint: 'Programar · Contagem',
          icon: Radio,
          badge: (configDraft.scheduledStageCues || []).filter((c) => c.enabled).length,
        },
        {
          id: 'voting',
          label: 'Votações & Ver Votos',
          hint: 'Oitavas · Foco · Ao Vivo',
          icon: Vote,
          badge: 0,
        },
      ],
    },
    {
      section: 'Torneio & Comunidade',
      items: [
        {
          id: 'bracket',
          label: 'Chaveamento & Sorteio',
          hint: configDraft.tournamentFormat === '64_8x8' ? '64 vagas (16-avos)' : '32 vagas (Oitavas)',
          icon: GitBranch,
          badge: 0,
        },
        {
          id: 'participants',
          label: 'Elenco & 64 Vagas',
          hint: 'Editores · Vídeos · Convite',
          icon: Users,
          badge: pendingRegistrationsCount + missingVideosCount,
        },
        {
          id: 'community',
          label: 'Chat, Feedback & Cargos',
          hint: 'Estúdio ao vivo · Moderação',
          icon: MessageSquare,
          badge: activePunishmentsCount + unreadFeedbackCount,
        },
      ],
    },
    {
      section: 'Central de Configurações',
      items: [
        {
          id: 'settings',
          label: 'Todas as Configurações',
          hint: '9 categorias do sistema',
          icon: Sliders,
          badge: 0,
        },
      ],
    },
  ];

  const flatNavItems = navGroups.flatMap((g) => g.items);

  const quickCommands: Array<{
    label: string;
    area: string;
    tab: AdminTab;
    sub?: string;
  }> = [
    { label: 'Edits das Oitavas (Trocar ou Manter)', area: 'Elenco', tab: 'participants', sub: 'videos_oitavas' },
    { label: 'Edits da Grande Final', area: 'Elenco', tab: 'participants', sub: 'videos_final' },
    { label: 'Programar Anúncios com Contagem', area: 'Ao Vivo', tab: 'broadcast' },
    { label: 'Ocultar Pré-Inscrição (Manter Banco)', area: 'Visão Geral', tab: 'overview' },
    { label: 'Spoilers Misteriosos & Viagem (Ano Novo)', area: 'Configurações', tab: 'settings', sub: 'inscricoes' },
    { label: 'Explorar & Ver Votos ao Vivo', area: 'Votações', tab: 'voting', sub: 'votes' },
    { label: 'Configurar & Agendar Oitavas', area: 'Votações', tab: 'voting', sub: 'oitavas' },
    { label: 'Executar Testes Gerais & Simulador 5s', area: 'Votações', tab: 'voting', sub: 'tools' },
    { label: 'Foco de Votação & Rotação Automática', area: 'Configurações', tab: 'settings', sub: 'votacao' },
    { label: 'Alternar Formato 32 vs 64 Vagas (16-avos)', area: 'Configurações', tab: 'settings', sub: 'estrutura' },
    { label: 'Link Secreto 64 Vagas · Ano Novo', area: 'Inscrições', tab: 'participants', sub: 'registrations' },
    { label: 'Criar & Editar Cargos do Chat', area: 'Comunidade', tab: 'community', sub: 'roles' },
    { label: 'Chat ao Vivo & Modo Lento (Slow Mode)', area: 'Configurações', tab: 'settings', sub: 'comunidade' },
    { label: 'Nome, Edição, Hero & Rodapé do Site', area: 'Configurações', tab: 'settings', sub: 'identidade' },
    { label: 'Inscrições, Pré-Inscrição & Limites', area: 'Configurações', tab: 'settings', sub: 'inscricoes' },
    { label: 'Fases & Cronograma na Home', area: 'Configurações', tab: 'settings', sub: 'timeline' },
    { label: 'Regulamento Oficial (Capítulos 01–08)', area: 'Configurações', tab: 'settings', sub: 'regulamento' },
    { label: 'Parceiros YouTube & Sincronizar Fotos', area: 'Configurações', tab: 'settings', sub: 'parceiros' },
    { label: 'Admins, Exportar JSON & Auditoria', area: 'Configurações', tab: 'settings', sub: 'sistema' },
    { label: 'Guia Privado: Todos os Easter Eggs & Segredos', area: 'Sistema', tab: 'settings', sub: 'sistema' },
    { label: 'Sorteio ao Vivo dos Grupos', area: 'Chaveamento', tab: 'bracket', sub: 'draw' },
    { label: 'Vídeos & Participantes Pendentes', area: 'Elenco', tab: 'participants', sub: 'videos' },
    { label: 'Kroma IA & Fila de Retenção do Chat', area: 'Kroma', tab: 'ai' },
    { label: 'Caixa de Feedback da Galera', area: 'Comunidade', tab: 'community', sub: 'feedback' },
    { label: 'Anúncios Oficiais no Site', area: 'Comunidade', tab: 'community', sub: 'announcements' },
  ];

  const smartSearchResults = useMemo(() => {
    const q = commandJumpQuery.trim().toLowerCase();
    const out: Array<{
      id: string;
      label: string;
      subtitle?: string;
      area: string;
      onSelect: () => void;
    }> = [];

    for (const cmd of quickCommands) {
      if (!q || cmd.label.toLowerCase().includes(q) || cmd.area.toLowerCase().includes(q)) {
        out.push({
          id: `cmd-${cmd.tab}-${cmd.sub || 'root'}-${cmd.label}`,
          label: cmd.label,
          area: cmd.area,
          onSelect: () => handleNavigate(cmd.tab, cmd.sub),
        });
      }
    }

    if (q.length >= 2) {
      for (const p of safeParticipants) {
        if (
          p.name.toLowerCase().includes(q) ||
          (p.channelName || '').toLowerCase().includes(q) ||
          (p.editTitle || '').toLowerCase().includes(q)
        ) {
          out.push({
            id: `part-${p.id}`,
            label: p.name,
            subtitle: p.channelName || p.editTitle || 'Participante',
            area: 'Elenco',
            onSelect: () => handleNavigate('participants', 'roster'),
          });
        }
      }
      for (const m of safeMatchups) {
        if (m.label.toLowerCase().includes(q) || m.id.toLowerCase().includes(q)) {
          out.push({
            id: `match-${m.id}`,
            label: m.label,
            subtitle: `Status: ${m.votingStatus}`,
            area: 'Mata-Mata',
            onSelect: () => handleNavigate('bracket', 'knockout'),
          });
        }
      }
      for (const g of safeGroups) {
        if (g.name.toLowerCase().includes(q)) {
          out.push({
            id: `grp-${g.id}`,
            label: g.name,
            subtitle: `Status: ${g.votingStatus}`,
            area: 'Grupos',
            onSelect: () => handleNavigate('bracket', 'groups'),
          });
        }
      }
      for (const r of safeRegistrations) {
        if (
          r.name.toLowerCase().includes(q) ||
          (r.channelHandle || '').toLowerCase().includes(q)
        ) {
          out.push({
            id: `reg-${r.id}`,
            label: r.name,
            subtitle: `Inscrição · ${r.status}`,
            area: 'Inscrições',
            onSelect: () => handleNavigate('participants', 'registrations'),
          });
        }
      }
    }

    return out.slice(0, 14);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [commandJumpQuery, safeParticipants, safeMatchups, safeGroups, safeRegistrations]);

  const totalVotesCount = useMemo(() => {
    const dbTotal = dashboard?.dbCounts?.votes;
    if (typeof dbTotal === 'number') return dbTotal;
    const map = dashboard?.totalVotesByContest || {};
    return Object.values(map).reduce<number>((sum, n) => sum + (typeof n === 'number' ? n : 0), 0);
  }, [dashboard?.dbCounts?.votes, dashboard?.totalVotesByContest]);

  const openMatchupsCount = safeMatchups.filter((m) => m.votingStatus === 'open').length;

  const filteredChannelRegistry = safeChannelRegistry.filter((c) => {
    const q = registrySearch.trim().toLowerCase();
    if (!q) return true;
    return (
      c.editorName.toLowerCase().includes(q) ||
      c.channelHandle.toLowerCase().includes(q) ||
      c.channelUrl.toLowerCase().includes(q)
    );
  });

  const savedTimeFormatted = autoSave.lastSavedAt
    ? new Date(autoSave.lastSavedAt).toLocaleTimeString('pt-BR', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      })
    : null;

  return (
    <KromaProvider isAiTabVisible={activeTab === 'ai'} onPendingCountChange={setAiPendingCount}>
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
      className="max-w-7xl mx-auto px-4 sm:px-6 pt-8 space-y-6"
    >
      {/* Top Admin Studio Header — Mobile & Desktop */}
      <div className="studio-panel-accent p-4 sm:p-6 rounded-2xl space-y-4">
        {/* Row 1: Brand + Title + Compact Action Buttons */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="shrink-0">
              <CampJpLogo size={42} />
            </div>
            <div className="min-w-0 space-y-0.5">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-zinc-400">
                <span className="font-mono-tabular text-amber-400 font-semibold tracking-[0.12em] uppercase text-[10px]">
                  Painel do organizador
                </span>
                <span className="text-zinc-600">·</span>
                <span className="truncate">{configDraft?.edition || 'Edição Oficial'}</span>
                {actorRole && (
                  <span className="px-1.5 py-0.5 text-[10px] font-mono-tabular border border-amber-400/40 bg-amber-400/10 text-amber-300 rounded-md uppercase">
                    {actorRole === 'super_admin' ? 'Organizador' : 'Admin'}
                  </span>
                )}
              </div>
              <h1 className="font-display text-xl sm:text-2xl font-extrabold text-white truncate">
                {configDraft?.title || 'CAMP JP'}
              </h1>
              <p className="text-[11px] text-zinc-500 truncate">
                {authSession.user.email || authSession.user.uid}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => navigate('/')}
              title="Ver site público"
              className="min-h-[42px] flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-zinc-200 border border-zinc-800 bg-[#0b0b0e] hover:border-amber-400/45 rounded-xl transition-colors whitespace-nowrap"
            >
              <ExternalLink className="w-3.5 h-3.5 text-amber-400" />
              <span>Ver Site</span>
            </button>

            <button
              type="button"
              disabled={loadingAdmin || Boolean(busyAction)}
              onClick={() => {
                configDirtyRef.current = false;
                void Promise.allSettled([onRefreshData(), loadAdminRecords()]);
              }}
              title="Atualizar dados"
              className="min-h-[42px] flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-zinc-300 border border-zinc-800 bg-[#0b0b0e] hover:border-zinc-600 rounded-xl transition-colors whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingAdmin ? 'animate-spin' : ''}`} />
              <span>Atualizar</span>
            </button>

            <button
              type="button"
              onClick={() => void signOutAdmin()}
              title="Sair do painel"
              className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-zinc-400 border border-zinc-800 bg-[#0b0b0e] hover:border-red-500/40 hover:text-red-300 rounded-xl transition-colors whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Sair</span>
            </button>
          </div>
        </div>

        {/* Row 2: Smart Global Search (Ctrl+K) + Auto-Save Status + Quick Shortcuts */}
        <div className="pt-3 border-t border-zinc-800/70 flex flex-col md:flex-row md:items-center justify-between gap-2.5">
          <div ref={smartSearchBoxRef} className="relative flex-1 max-w-lg">
            <div className="relative flex items-center">
              <Search className="w-3.5 h-3.5 text-amber-400/80 absolute left-3.5 pointer-events-none" />
              <input
                ref={smartSearchRef}
                type="search"
                value={commandJumpQuery}
                onFocus={() => setCommandJumpOpen(true)}
                onChange={(e) => {
                  setCommandJumpQuery(e.target.value);
                  setCommandJumpOpen(true);
                  if (smartAiResult || smartAiError) {
                    setSmartAiResult(null);
                    setSmartAiError(null);
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && commandJumpQuery.trim().length >= 2) {
                    e.preventDefault();
                    void handleSmartSearchAskAi();
                  }
                }}
                placeholder="Buscar no painel ou perguntar à Kroma..."
                className="w-full min-h-[42px] pl-9 pr-16 py-2 text-xs bg-[#0b0b0e] border border-zinc-800 focus:border-amber-400/70 focus:outline-none rounded-xl text-white placeholder:text-zinc-500"
              />
              <kbd className="hidden sm:inline-flex items-center px-1.5 py-0.5 text-[10px] font-mono-tabular text-zinc-400 bg-zinc-900 border border-zinc-700 rounded absolute right-2.5 pointer-events-none">
                Ctrl K
              </kbd>
            </div>

            {commandJumpOpen && (
              <div
                data-preserve-dark="true"
                className="absolute right-0 left-0 top-[48px] z-40 border border-zinc-700/90 bg-[#0b0b0f] rounded-2xl shadow-2xl max-h-[min(28rem,70dvh)] overflow-y-auto overscroll-contain divide-y divide-zinc-800/70"
              >
                {commandJumpQuery.trim().length >= 2 && (
                  <div className="p-2.5 bg-amber-400/[0.06] space-y-2.5">
                    <button
                      type="button"
                      disabled={smartAiLoading}
                      onClick={() => void handleSmartSearchAskAi()}
                      className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-amber-400/45 bg-amber-400/12 hover:bg-amber-400/20 text-left flex items-center justify-between gap-2 text-xs transition-colors disabled:opacity-70"
                    >
                      <span className="inline-flex items-center gap-2 min-w-0">
                        {smartAiLoading ? (
                          <KromaMark size={18} spinning />
                        ) : (
                          <KromaMark size={18} />
                        )}
                        <span className="truncate font-semibold text-amber-100">
                          {smartAiLoading
                            ? 'Kroma consultando o campeonato...'
                            : `Perguntar à Kroma: "${commandJumpQuery.trim()}"`}
                        </span>
                      </span>
                      <span className="text-[10px] font-mono-tabular px-2 py-0.5 rounded-md bg-amber-400/20 text-amber-200 shrink-0">
                        Enter
                      </span>
                    </button>

                    {smartAiError && (
                      <p className="px-2.5 py-2 rounded-xl border border-red-500/40 bg-red-950/40 text-[11px] text-red-200">
                        {smartAiError}
                      </p>
                    )}

                    {smartAiResult && (
                      <motion.div
                        initial={{ opacity: 0, y: 4 }}
                        animate={{ opacity: 1, y: 0 }}
                        className="p-3 rounded-xl border border-amber-400/35 bg-[#101018] space-y-2.5 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-[10px] font-mono-tabular uppercase tracking-wide text-amber-300">
                            <KromaMark size={14} />
                            Kroma · IA
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setCommandJumpOpen(false);
                              handleNavigate('ai');
                            }}
                            className="text-[10px] font-semibold text-amber-300 hover:text-amber-200 underline underline-offset-2"
                          >
                            Abrir chat completo
                          </button>
                        </div>
                        <p className="text-zinc-100 leading-relaxed whitespace-pre-wrap">
                          {smartAiResult.reply}
                        </p>
                        <div className="flex flex-wrap gap-2 pt-0.5">
                          {smartAiResult.suggestedConfigPatch &&
                            Object.keys(smartAiResult.suggestedConfigPatch).length > 0 && (
                              <button
                                type="button"
                                onClick={() => {
                                  const patch = smartAiResult.suggestedConfigPatch!;
                                  setConfigDraft((prev) => ({ ...prev, ...patch }));
                                  setFeedback({
                                    type: 'success',
                                    text: 'Ajuste sugerido pela Kroma aplicado no rascunho!',
                                  });
                                  setCommandJumpOpen(false);
                                }}
                                className="min-h-[34px] px-3 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-zinc-950 font-bold text-[11px] transition-colors"
                              >
                                Aplicar ajuste sugerido
                              </button>
                            )}
                          {smartAiResult.recommendedTab && (
                            <button
                              type="button"
                              onClick={() => {
                                handleNavigate(smartAiResult.recommendedTab as AdminTab);
                                setCommandJumpOpen(false);
                              }}
                              className="min-h-[34px] px-3 py-1.5 rounded-lg border border-zinc-700 bg-zinc-900 hover:border-amber-400/50 text-zinc-100 font-semibold text-[11px] transition-colors"
                            >
                              Ir para aba recomendada
                            </button>
                          )}
                        </div>
                      </motion.div>
                    )}
                  </div>
                )}

                {smartSearchResults.length === 0 ? (
                  <p className="px-3.5 py-4 text-xs text-zinc-500 text-center">
                    Nenhum atalho exato para &ldquo;{commandJumpQuery}&rdquo;. Use a IA acima.
                  </p>
                ) : (
                  smartSearchResults.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        item.onSelect();
                        setCommandJumpOpen(false);
                        setCommandJumpQuery('');
                      }}
                      className="w-full px-3.5 py-2.5 text-left hover:bg-[#14141b] flex items-center justify-between gap-3 text-xs transition-colors"
                    >
                      <div className="min-w-0">
                        <span className="font-semibold text-zinc-100 truncate block">
                          {item.label}
                        </span>
                        {item.subtitle && (
                          <span className="text-[10px] text-zinc-500 truncate block">
                            {item.subtitle}
                          </span>
                        )}
                      </div>
                      <span className="font-mono-tabular text-[10px] px-2 py-0.5 rounded-md bg-amber-400/10 text-amber-300 border border-amber-400/25 shrink-0">
                        {item.area}
                      </span>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {aiPendingCount > 0 && (
              <button
                type="button"
                onClick={() => handleNavigate('ai')}
                className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-xl border border-amber-400/60 bg-amber-400/15 text-amber-200 hover:bg-amber-400/25 transition-colors whitespace-nowrap"
              >
                <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                <span>
                  {aiPendingCount} retida{aiPendingCount === 1 ? '' : 's'} (IA)
                </span>
              </button>
            )}
            {unreadFeedbackCount > 0 && (
              <button
                type="button"
                onClick={() => handleNavigate('community', 'feedback')}
                className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl border border-amber-400/50 bg-amber-400/12 text-amber-200 hover:bg-amber-400/20 transition-colors whitespace-nowrap"
              >
                <MessageSquarePlus className="w-3.5 h-3.5 text-amber-400" />
                <span>
                  {unreadFeedbackCount}{' '}
                  {unreadFeedbackCount === 1 ? 'feedback novo' : 'feedbacks novos'}
                </span>
              </button>
            )}

            {/* Persistent Real Auto-Save Visual Indicator */}
            {!dbConfiguredState ? (
              <div className="min-h-[40px] inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium border border-amber-500/60 bg-amber-500/10 text-amber-300 rounded-xl">
                <CloudOff className="w-3.5 h-3.5 shrink-0" />
                <span>Banco Pendente</span>
              </div>
            ) : autoSave.status === 'saving' ? (
              <div className="min-h-[40px] inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium border border-zinc-700 bg-[#121216] text-amber-300 rounded-xl">
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                <span>Salvando...</span>
              </div>
            ) : autoSave.status === 'reconnecting' ? (
              <div className="min-h-[40px] inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium border border-amber-500/60 bg-amber-500/10 text-amber-200 rounded-xl">
                <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0" />
                <span>Reconectando...</span>
              </div>
            ) : autoSave.status === 'error' ? (
              <div className="min-h-[40px] inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium border border-red-800/70 bg-red-950/30 text-red-200 rounded-xl">
                <AlertCircle className="w-3.5 h-3.5 text-red-400 shrink-0" />
                <span>Erro ao salvar</span>
                <button
                  type="button"
                  onClick={() => void autoSave.flushNow(configDraft, true)}
                  className="px-2 py-0.5 bg-red-500 hover:bg-red-400 text-white font-semibold rounded-md"
                >
                  Tentar
                </button>
              </div>
            ) : (
              <div
                className={`min-h-[40px] inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium border rounded-xl ${
                  autoSave.hasUnsavedChanges
                    ? 'border-amber-500/55 bg-amber-500/10 text-amber-200'
                    : 'border-emerald-800/60 bg-emerald-950/20 text-emerald-200'
                }`}
              >
                <Cloud
                  className={`w-3.5 h-3.5 shrink-0 ${
                    autoSave.hasUnsavedChanges ? 'text-amber-400' : 'text-emerald-400'
                  }`}
                />
                <span className="whitespace-nowrap">
                  {autoSave.hasUnsavedChanges
                    ? 'Alterações pendentes'
                    : autoSave.status === 'saved' && savedTimeFormatted
                      ? `Salvo ${savedTimeFormatted}`
                      : 'Tudo salvo'}
                </span>
                {autoSave.hasUnsavedChanges && (
                  <button
                    type="button"
                    onClick={() => void autoSave.flushNow(configDraft, true)}
                    className="px-2.5 py-0.5 bg-amber-400 hover:bg-amber-300 text-zinc-950 font-semibold rounded-md whitespace-nowrap"
                  >
                    Salvar
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 4-KPI Studio Glance Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          {
            label: 'Total de Votos',
            value: totalVotesCount.toLocaleString('pt-BR'),
            accent: 'text-amber-300',
            onClick: () => handleNavigate('voting', 'votes'),
          },
          {
            label: 'Duelos Abertos',
            value: String(openMatchupsCount),
            accent: 'text-emerald-300',
            onClick: () => handleNavigate('bracket', 'knockout'),
          },
          {
            label: 'Retidas (IA)',
            value: String(aiPendingCount),
            accent: aiPendingCount > 0 ? 'text-amber-300' : 'text-zinc-200',
            onClick: () => handleNavigate('ai'),
          },
          {
            label: 'Feedbacks Novos',
            value: String(unreadFeedbackCount),
            accent: unreadFeedbackCount > 0 ? 'text-amber-300' : 'text-zinc-200',
            onClick: () => handleNavigate('community', 'feedback'),
          },
        ].map((kpi) => (
          <button
            key={kpi.label}
            type="button"
            onClick={kpi.onClick}
            className="studio-panel hover:border-amber-400/45 rounded-2xl p-4 text-left transition-colors space-y-1"
          >
            <p className="text-[11px] font-medium text-zinc-400 truncate">{kpi.label}</p>
            <p className={`font-mono-tabular text-2xl font-extrabold tracking-tight ${kpi.accent}`}>
              {kpi.value}
            </p>
          </button>
        ))}
      </div>

      {/* Server Verify Diagnostic Banner */}
      {authSession.serverVerifyError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 px-4 py-3 rounded-sm border border-amber-600/60 bg-amber-950/30 text-xs text-amber-100"
        >
          <div className="flex items-center gap-2.5">
            <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0" />
            <span>
              Aviso na verificação da sessão no servidor: {authSession.serverVerifyError}
            </span>
          </div>
          <button
            type="button"
            onClick={() =>
              void Promise.allSettled([
                revalidateAdminSession(),
                onRefreshData(),
                loadAdminRecords(),
              ])
            }
            className="px-2.5 py-1 border border-amber-500/50 rounded-sm text-amber-200 hover:bg-amber-500/20 shrink-0"
          >
            Revalidar
          </button>
        </div>
      )}

      {/* Feedback Banner */}
      {feedback && (
        <div
          role="status"
          className={`flex items-center justify-between gap-3 px-4 py-3 rounded-sm border text-xs ${
            feedback.type === 'success'
              ? 'border-emerald-700/60 bg-emerald-950/25 text-emerald-100'
              : 'border-red-900/50 bg-red-950/20 text-red-200'
          }`}
        >
          <div className="flex items-center gap-2.5">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-zinc-400 hover:text-white shrink-0"
          >
            Fechar
          </button>
        </div>
      )}

      {/* First-Run Initialization Prompt */}
      {isPreviewDemo && dbConfiguredState && (
        <div className="studio-panel-accent p-6 rounded-sm flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-medium text-amber-300">
              <Database className="w-4 h-4" />
              <span>1º Passo · Inicializar Campeonato no PostgreSQL</span>
            </div>
            <p className="text-sm text-zinc-100 font-medium">
              Ative os 8 grupos oficiais no banco ou importe seus dados do Firestore na aba Visão
              Geral.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              type="button"
              disabled={Boolean(busyAction)}
              onClick={() =>
                void runAction(
                  'seed-demo',
                  () => initializeChampionshipInFirestore(true),
                  'Campeonato ativado no PostgreSQL!',
                )
              }
              className="min-h-[44px] px-5 py-3 text-xs font-semibold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-sm transition-colors"
            >
              {busyAction === 'seed-demo'
                ? 'Ativando...'
                : 'Ativar Campeonato (8 Grupos)'}
            </button>
          </div>
        </div>
      )}

      {/* Main Categorized Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start">
        {/* Mobile Horizontal Category Bar */}
        <nav
          aria-label="Seções do painel administrativo"
          className="flex lg:hidden items-center gap-1.5 overflow-x-auto snap-x snap-mandatory studio-panel p-1.5 rounded-2xl -mx-1 px-2"
        >
          {flatNavItems.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`snap-start min-h-[44px] inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-xl transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-amber-400 text-zinc-950 font-bold shadow-sm'
                    : 'text-zinc-300 hover:text-white hover:bg-[#14141b]'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{tab.label}</span>
                {tab.id === 'ai' && <KromaNavThinkingDot active={active} />}
                {tab.badge > 0 && (
                  <span
                    className={`font-mono-tabular text-[11px] px-1.5 py-0.5 rounded-md ${
                      active ? 'bg-zinc-950 text-amber-400' : 'bg-amber-400/15 text-amber-300'
                    }`}
                  >
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Desktop Categorized Studio Sidebar */}
        <aside className="hidden lg:block lg:col-span-3 studio-panel rounded-sm p-3 space-y-5">
          {navGroups.map((group) => (
            <div key={group.section} className="space-y-1">
              <p className="px-3 pb-1 text-[10px] font-mono-tabular uppercase tracking-wider text-zinc-500">
                {group.section}
              </p>
              {group.items.map((tab) => {
                const Icon = tab.icon;
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`w-full min-h-[44px] flex items-center justify-between gap-2 px-3 py-2 text-xs font-medium rounded-sm transition-colors text-left ${
                      active
                        ? 'bg-zinc-100 text-zinc-950 font-semibold'
                        : 'text-zinc-300 hover:text-white hover:bg-[#121216]'
                    }`}
                  >
                    <span className="flex items-start gap-2.5 min-w-0">
                      <Icon
                        className={`w-4 h-4 shrink-0 mt-0.5 ${
                          active ? 'text-zinc-950' : 'text-amber-400'
                        }`}
                      />
                      <span className="min-w-0">
                        <span className="block truncate">{tab.label}</span>
                        {tab.hint && (
                          <span
                            className={`block text-[10px] truncate ${
                              active ? 'text-zinc-700' : 'text-zinc-500'
                            }`}
                          >
                            {tab.hint}
                          </span>
                        )}
                      </span>
                    </span>
                    <span className="flex items-center gap-1.5 shrink-0">
                      {tab.id === 'ai' && <KromaNavThinkingDot active={active} />}
                      {tab.badge > 0 && (
                        <span
                          className={`font-mono-tabular text-[11px] px-1.5 py-0.5 rounded-sm shrink-0 ${
                            active ? 'bg-zinc-950 text-amber-400' : 'bg-amber-400/15 text-amber-400'
                          }`}
                        >
                          {tab.badge}
                        </span>
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          ))}
        </aside>

        {/* Active Tab Workspace */}
        <div className="lg:col-span-9 space-y-6 min-w-0">
          {activeTab === 'overview' && (
            <AdminOverviewTab
              dbConfigured={dbConfiguredState}
              dbCounts={dashboard?.dbCounts}
              systemStatus={dashboard?.systemStatus}
              config={configDraft}
              setConfigDraft={setConfigDraft}
              groups={safeGroups}
              matchups={safeMatchups}
              participants={safeParticipants}
              votes={Array.isArray(dashboard?.recentVotes) ? dashboard.recentVotes : []}
              stats={stats}
              registrationsCount={safeRegistrations.length}
              pendingRegistrationsCount={pendingRegistrationsCount}
              preRegistrationsCount={safePreRegistrations.length}
              secretNewYearCount={secretNewYearCount}
              busyAction={busyAction}
              runAction={runAction}
              onFocusOitavas={() =>
                void runAction(
                  'overview-focus-oitavas',
                  async () => {
                    if (isPreviewDemo) await ensureChampionshipInitialized(false);
                    const saved = await updateVotingFocusConfig({
                      votingFocusEnabled: true,
                      votingFocusMode: true,
                      votingFocusScope: 'round_of_16',
                      votingFocusGroupId: 'o1',
                    });
                    applyConfirmedConfig(saved);
                  },
                  'Foco da Home atualizado para as Oitavas de Final!',
                )
              }
              onNavigateTab={handleNavigate}
              onDataMigrated={async () => {
                await Promise.allSettled([onRefreshData(), loadAdminRecords()]);
              }}
            />
          )}

          {activeTab === 'ai' && (
            <AdminAiAssistantTab
              configDraft={configDraft}
              setConfigDraft={setConfigDraft}
              busyAction={busyAction}
              runAction={runAction}
              onNavigate={handleNavigate}
              onPendingCountChange={setAiPendingCount}
            />
          )}

          {activeTab === 'broadcast' && (
            <AdminStageCueControl
              configDraft={configDraft}
              setConfigDraft={setConfigDraft}
              busyAction={busyAction}
              runAction={runAction}
            />
          )}

          {activeTab === 'voting' && (
            <AdminVotingTab
              configDraft={configDraft}
              setConfigDraft={setConfigDraft}
              onConfigConfirmed={applyConfirmedConfig}
              onRefreshDue={() => {
                void Promise.allSettled([
                  onRefreshData({ silent: true }),
                  loadAdminRecords({ silent: true }),
                ]);
              }}
              requestedSubSection={votingSubRequest}
              groups={safeGroups}
              matchups={safeMatchups}
              matchupsPersisted={matchupsPersisted}
              participants={safeParticipants}
              votes={Array.isArray(dashboard?.recentVotes) ? dashboard.recentVotes : []}
              votesByContest={dashboard?.votesByContest || {}}
              totalVotesByContest={dashboard?.totalVotesByContest || {}}
              isPreviewDemo={isPreviewDemo}
              busyAction={busyAction}
              nowMs={nowMs}
              runAction={runAction}
            />
          )}

          {activeTab === 'bracket' && (
            <div className="space-y-6">
              <div className="studio-panel p-2 rounded-sm flex flex-wrap items-center gap-1.5 text-xs">
                {(
                  [
                    {
                      id: 'knockout',
                      label:
                        configDraft.tournamentFormat === '64_8x8'
                          ? 'Mata-Mata (16-avos → Final)'
                          : 'Mata-Mata (Oitavas → Final)',
                      icon: GitBranch,
                    },
                    { id: 'groups', label: `Grupos (${safeGroups.length})`, icon: Layers },
                    { id: 'draw', label: 'Sorteio ao Vivo', icon: Dices },
                  ] as const
                ).map((sub) => {
                  const Icon = sub.icon;
                  const active = bracketSubTab === sub.id;
                  return (
                    <button
                      key={sub.id}
                      type="button"
                      onClick={() => setBracketSubTab(sub.id)}
                      className={`min-h-[40px] inline-flex items-center gap-2 px-3.5 py-2 rounded-sm font-semibold transition-colors ${
                        active
                          ? 'bg-zinc-100 text-zinc-950'
                          : 'text-zinc-400 hover:text-white hover:bg-[#121216]'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{sub.label}</span>
                    </button>
                  );
                })}
              </div>

              {bracketSubTab === 'knockout' && (
                <AdminKnockoutTab
                  config={config}
                  configDraft={configDraft}
                  setConfigDraft={setConfigDraft}
                  groups={safeGroups}
                  matchups={safeMatchups}
                  matchupsPersisted={matchupsPersisted}
                  participants={safeParticipants}
                  votes={Array.isArray(dashboard?.recentVotes) ? dashboard.recentVotes : []}
                  votesByContest={dashboard?.votesByContest || {}}
                  isPreviewDemo={isPreviewDemo}
                  busyAction={busyAction}
                  nowMs={nowMs}
                  runAction={runAction}
                />
              )}

              {bracketSubTab === 'groups' && (
                <AdminGroupsTab
                  groups={safeGroups}
                  participants={safeParticipants}
                  isPreviewDemo={isPreviewDemo}
                  slotsPerGroup={configuredSlotsPerGroup}
                  busyAction={busyAction}
                  isDrawing={isDrawing}
                  runAction={runAction}
                  onTriggerFairDrawPreview={triggerFairDrawPreview}
                  onOpenParticipantEditor={openParticipantEditor}
                  onOpenGroupModal={(g) => {
                    setEditingGroup(g);
                    setIsGroupModalOpen(true);
                  }}
                />
              )}

              {bracketSubTab === 'draw' && (
                <AdminDrawTab
                  groups={safeGroups}
                  participants={safeParticipants}
                  registrations={safeRegistrations}
                  isPreviewDemo={isPreviewDemo}
                  slotsPerGroup={configuredSlotsPerGroup}
                  busyAction={busyAction}
                  runAction={runAction}
                  drawMode={drawMode}
                  setDrawMode={setDrawMode}
                  drawSource={drawSource}
                  setDrawSource={setDrawSource}
                  drawDraft={drawDraft}
                  drawRemovedIds={drawRemovedIds}
                  drawSeed={drawSeed}
                  isDrawing={isDrawing}
                  onTriggerFairDrawPreview={triggerFairDrawPreview}
                  onOpenDramaticDrawStage={openDramaticDrawStage}
                />
              )}
            </div>
          )}

          {activeTab === 'participants' && (
            <div className="space-y-6">
              <div className="studio-panel p-2 rounded-sm flex flex-wrap items-center gap-1.5 text-xs">
                {(
                  [
                    {
                      id: 'roster',
                      label: `Competidores (${safeParticipants.length})`,
                      icon: Users,
                    },
                    {
                      id: 'videos',
                      label: `Edits das Oitavas & Vídeos (${missingVideosCount} pend.)`,
                      icon: Film,
                    },
                    {
                      id: 'registrations',
                      label: `Inscrições & 64 Vagas (${safeRegistrations.length})`,
                      icon: Layers,
                    },
                    {
                      id: 'registry',
                      label: `Banco de Canais (${safeChannelRegistry.length})`,
                      icon: Database,
                    },
                  ] as const
                ).map((sub) => {
                  const Icon = sub.icon;
                  const active = participantsSubTab === sub.id;
                  return (
                    <button
                      key={sub.id}
                      type="button"
                      onClick={() => setParticipantsSubTab(sub.id)}
                      className={`min-h-[40px] inline-flex items-center gap-2 px-3.5 py-2 rounded-sm font-semibold transition-colors ${
                        active
                          ? 'bg-zinc-100 text-zinc-950'
                          : 'text-zinc-400 hover:text-white hover:bg-[#121216]'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{sub.label}</span>
                    </button>
                  );
                })}
              </div>

              {participantsSubTab === 'roster' && (
                <AdminParticipantsTab
                  groups={safeGroups}
                  participants={safeParticipants}
                  stats={stats}
                  isPreviewDemo={isPreviewDemo}
                  busyAction={busyAction}
                  isDrawing={isDrawing}
                  runAction={runAction}
                  onSyncAllAvatars={handleSyncAllAvatars}
                  onTriggerFairDrawPreview={triggerFairDrawPreview}
                  onOpenParticipantEditor={openParticipantEditor}
                  onOpenNewParticipantForGroup={openNewParticipantForGroup}
                />
              )}

              {participantsSubTab === 'videos' && (
                <AdminVideosTab
                  groups={safeGroups}
                  participants={safeParticipants}
                  matchups={safeMatchups}
                  configDraft={configDraft}
                  setConfigDraft={setConfigDraft}
                  requestedStage={videosStageRequest}
                  isPreviewDemo={isPreviewDemo}
                  busyAction={busyAction}
                  runAction={runAction}
                />
              )}

              {participantsSubTab === 'registrations' && (
                <AdminRegistrationsTab
                  authSession={authSession}
                  config={config}
                  configDraft={configDraft}
                  setConfigDraft={setConfigDraft}
                  groups={safeGroups}
                  participants={safeParticipants}
                  registrations={safeRegistrations}
                  preRegistrations={safePreRegistrations}
                  channelRegistry={safeChannelRegistry}
                  isPreviewDemo={isPreviewDemo}
                  busyAction={busyAction}
                  nowMs={nowMs}
                  runAction={runAction}
                  onNotify={setFeedback}
                  onOpenDramaticDrawStage={openDramaticDrawStage}
                  onOpenParticipantEditor={openParticipantEditor}
                  regVerifyMap={regVerifyMap}
                  setRegVerifyMap={setRegVerifyMap}
                  regCustomAvatarMap={regCustomAvatarMap}
                  setRegCustomAvatarMap={setRegCustomAvatarMap}
                />
              )}

              {participantsSubTab === 'registry' && (
                <div className="studio-panel p-6 rounded-sm space-y-4 text-xs">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-zinc-800/80 pb-4">
                    <div>
                      <h2 className="font-display text-lg font-bold text-white">
                        Banco Permanente de Canais
                      </h2>
                      <p className="text-zinc-400">
                        Histórico de canais já inscritos no CAMP JP para validação de veteranos e
                        prioridade.
                      </p>
                    </div>
                    <input
                      type="search"
                      value={registrySearch}
                      onChange={(e) => setRegistrySearch(e.target.value)}
                      placeholder="Buscar canal ou @..."
                      className="w-full sm:w-64 min-h-[40px] px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                    />
                  </div>

                  {filteredChannelRegistry.length === 0 ? (
                    <p className="text-zinc-500 py-6 text-center">
                      Nenhum canal registrado no banco permanente ainda.
                    </p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left">
                        <thead className="border-b border-zinc-800 text-zinc-500 bg-[#08080a]">
                          <tr>
                            <th className="px-4 py-2.5 font-medium">Canal / Editor</th>
                            <th className="px-4 py-2.5 font-medium">Edições</th>
                            <th className="px-4 py-2.5 font-medium">Status</th>
                            <th className="px-4 py-2.5 font-medium text-right">Atualizado</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-zinc-800/70">
                          {filteredChannelRegistry.map((rec) => (
                            <tr key={rec.id} className="hover:bg-[#121216]">
                              <td className="px-4 py-3">
                                <div className="flex items-center gap-2.5">
                                  <ParticipantAvatar
                                    name={rec.editorName}
                                    channelName={rec.channelHandle}
                                    avatarUrl={rec.avatarUrl}
                                    channelUrl={rec.channelUrl}
                                    sizeClass="w-8 h-8"
                                  />
                                  <div className="min-w-0">
                                    <p className="font-semibold text-white truncate">
                                      {rec.editorName}
                                    </p>
                                    <p className="text-[11px] text-zinc-400 truncate">
                                      {rec.channelHandle || rec.channelUrl}
                                    </p>
                                  </div>
                                </div>
                              </td>
                              <td className="px-4 py-3 font-mono-tabular text-zinc-300">
                                {rec.editions?.join(', ') || '—'} ({rec.registeredCount}x)
                              </td>
                              <td className="px-4 py-3">
                                {rec.hasCompeted ? (
                                  <span className="text-amber-300 font-medium">Veterano</span>
                                ) : (
                                  <span className="text-emerald-400 font-medium">Cadastrado</span>
                                )}
                              </td>
                              <td className="px-4 py-3 font-mono-tabular text-zinc-400 text-right">
                                {formatTimestamp(rec.updatedAt || rec.firstRegisteredAt)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {activeTab === 'community' && (
            <div className="space-y-6">
              <div className="studio-panel p-2 rounded-2xl flex items-center gap-1.5 overflow-x-auto text-xs">
                {(
                  [
                    {
                      id: 'chat',
                      label: `Chat (${safeChatMessages.filter((m) => !m.deletedAt).length})`,
                      icon: MessageSquare,
                      badge: 0,
                    },
                    {
                      id: 'feedback',
                      label: 'Feedback',
                      icon: MessageSquarePlus,
                      badge: unreadFeedbackCount,
                    },
                    {
                      id: 'announcements',
                      label: `Anúncios (${safeAnnouncements.filter((a) => a.status !== 'closed').length})`,
                      icon: Megaphone,
                      badge: 0,
                    },
                    {
                      id: 'roles',
                      label: `Cargos (${safeChatRoles.length})`,
                      icon: Users,
                      badge: 0,
                    },
                    {
                      id: 'moderation',
                      label: `Moderação (${activePunishmentsCount})`,
                      icon: ShieldAlert,
                      badge: 0,
                    },
                  ] as const
                ).map((sub) => {
                  const Icon = sub.icon;
                  const active = communitySubTab === sub.id;
                  return (
                    <button
                      key={sub.id}
                      type="button"
                      onClick={() => setCommunitySubTab(sub.id)}
                      className={`min-h-[42px] inline-flex items-center gap-2 px-3.5 py-2 rounded-xl font-semibold transition-colors whitespace-nowrap shrink-0 ${
                        active
                          ? 'bg-amber-400 text-zinc-950'
                          : 'text-zinc-300 hover:text-white hover:bg-[#14141b]'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5 shrink-0" />
                      <span>{sub.label}</span>
                      {sub.badge > 0 && (
                        <span
                          className={`font-mono-tabular text-[11px] px-1.5 py-0.5 rounded-md ${
                            active
                              ? 'bg-zinc-950 text-amber-400'
                              : 'bg-amber-400/20 text-amber-300'
                          }`}
                        >
                          {sub.badge}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              {communitySubTab === 'chat' && (
                <AdminChatTab
                  configDraft={configDraft}
                  setConfigDraft={setConfigDraft}
                  chatMessages={safeChatMessages}
                  chatRoles={safeChatRoles}
                  busyAction={busyAction}
                  runAction={runAction}
                  onInspectUser={(uuid) => {
                    setInspectedUserUuid(uuid);
                    setCommunitySubTab('moderation');
                  }}
                />
              )}

              {communitySubTab === 'announcements' && (
                <AdminAnnouncementsTab
                  configDraft={configDraft}
                  setConfigDraft={setConfigDraft}
                  isPreviewDemo={isPreviewDemo}
                  busyAction={busyAction}
                  runAction={runAction}
                  onNavigateTab={handleNavigate}
                />
              )}

              {communitySubTab === 'roles' && (
                <AdminRolesTab
                  chatRoles={safeChatRoles}
                  chatUsers={Array.isArray(dashboard?.chatUsers) ? dashboard.chatUsers : []}
                  busyAction={busyAction}
                  runAction={runAction}
                />
              )}

              {communitySubTab === 'feedback' && (
                <div className="studio-panel rounded-2xl overflow-hidden">
                  <FeedbackDrawerPanel
                    isAdmin
                    embedded
                    defaultAuthor={authSession.user?.displayName || 'Organizador JP'}
                    onUnreadChange={setUnreadFeedbackCount}
                  />
                </div>
              )}

              {communitySubTab === 'moderation' && (
                <AdminModerationTab
                  chatUsers={Array.isArray(dashboard?.chatUsers) ? dashboard.chatUsers : []}
                  chatPunishments={safeChatPunishments}
                  inspectedUuid={inspectedUserUuid}
                  setInspectedUuid={setInspectedUserUuid}
                  busyAction={busyAction}
                  runAction={runAction}
                />
              )}
            </div>
          )}

          {activeTab === 'settings' && (
            <AdminSettingsTab
              authSession={authSession}
              actorRole={actorRole}
              configDraft={configDraft}
              setConfigDraft={setConfigDraft}
              admins={Array.isArray(dashboard?.admins) ? dashboard.admins : []}
              auditLogs={Array.isArray(dashboard?.auditLogs) ? dashboard.auditLogs : []}
              systemStatus={dashboard?.systemStatus}
              isPreviewDemo={isPreviewDemo}
              busyAction={busyAction}
              runAction={runAction}
              onSyncAllAvatars={handleSyncAllAvatars}
              requestedSubSection={settingsSubRequest}
              onNavigateTab={handleNavigate}
            />
          )}
        </div>
      </div>

      {/* Live Broadcast Dramatic Draw Stage */}
      <DramaticDrawStage
        open={dramaticDrawOpen}
        onClose={() => setDramaticDrawOpen(false)}
        seedLabel={dramaticSeed}
        sourceLabel={
          dramaticSourceUsed === 'approved_waiting'
            ? 'Aprovados Aguardando Grupo'
            : 'Participantes dos Grupos'
        }
        groups={safeGroups}
        queue={dramaticQueue}
        staticBuckets={dramaticStaticBuckets}
        saving={busyAction === 'save-dramatic-draw'}
        onConfirmSave={handleConfirmDramaticSave}
        onReshuffle={() => openDramaticDrawStage(dramaticSourceUsed)}
      />

      {/* Participant & Group Modals */}
      <ParticipantEditorModal
        open={isParticipantModalOpen}
        editingParticipant={editingParticipant}
        setEditingParticipant={setEditingParticipant}
        groups={safeGroups}
        participants={safeParticipants}
        busyAction={busyAction}
        slotsPerGroup={configuredSlotsPerGroup}
        lookupLoading={lookupLoading}
        lookupError={lookupError}
        lookupPreview={lookupPreview}
        onClose={() => setIsParticipantModalOpen(false)}
        onRunYouTubeLookup={runYouTubeLookup}
        onSaveParticipant={saveParticipantInternal}
      />

      <GroupEditorModal
        open={isGroupModalOpen}
        editingGroup={editingGroup}
        setEditingGroup={setEditingGroup}
        busyAction={busyAction}
        onClose={() => setIsGroupModalOpen(false)}
        onSaveGroup={handleSaveGroup}
      />

      {/* Persistent In-Site Notification when Kroma Replies in Background */}
      <KromaFloatingAlert onOpenThread={() => handleNavigate('ai')} />
    </motion.div>
    </KromaProvider>
  );
}
