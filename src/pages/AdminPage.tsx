import {
  Activity,
  AlertCircle,
  BarChart2,
  CheckCircle2,
  ChevronRight,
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
  Menu,
  MessageSquare,
  MessageSquareOff,
  MessageSquarePlus,
  Palette,
  Radio,
  RefreshCw,
  Search,
  Shield,
  ShieldAlert,
  Sliders,
  Sparkles,
  Trash2,
  Unlock,
  Users,
  Vote,
  Wand2,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DramaticDrawStage,
  type DramaticDrawQueueItem,
} from '../components/DramaticDrawStage';
import { AdminAiAssistantTab } from '../components/admin/AdminAiAssistantTab';
import { KromaMark } from '../components/admin/KromaMark';
import { KromaProvider } from '../components/admin/KromaContext';
import {
  KromaFloatingAlert,
  KromaNavThinkingDot,
  KromaQuotaBannerStrip,
} from '../components/admin/KromaFloatingOverlay';
import { KromaHqView } from '../components/admin/KromaHqView';
import { AdminThemesTab } from '../components/admin/AdminThemesTab';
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
  adminAction,
  askAdminAiAssistant,
  fetchAdminAiStatus,
  fetchAdminDashboard,
  fetchAdminFeedback,
  normalizeAdminDashboardResponse,
} from '../services/adminApiClient';
import { clearAllLiveChatMessages } from '../services/communityService';
import {
  revalidateAdminSession,
  signInAdmin,
  signInAdminWithRedirect,
  signOutAdmin,
} from '../services/authService';
import {
  applyGroupDrawAssignments,
  autoAdvanceBracket,
  batchUpdateParticipantAvatars,
  deleteParticipant,
  ensureChampionshipInitialized,
  initializeChampionshipInFirestore,
  publishAllMatchupResults,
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
  AiSuggestedChatAction,
  AiSuggestedRole,
  AiSuggestedTournamentAction,
  AuthSessionState,
  ChampionshipConfig,
  CustomSiteTheme,
  Group,
  Matchup,
  Participant,
  YouTubeLookupResult,
} from '../types/championship';
import { buildAdminDiagnostics } from '../utils/adminDiagnostics';
import { analyzeTournamentState } from '../utils/smartTournament';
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
  onSyncBundle?: (bundle: {
    isPreviewDemo: boolean;
    matchupsPersisted: boolean;
    dbConfigured: boolean;
    serverTimeMs: number;
    config: ChampionshipConfig;
    groups: Group[];
    matchups: Matchup[];
    participants: Participant[];
    publishedResults: import('../types/championship').PublishedResult[];
  }) => void;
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
  onSyncBundle,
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
  const [smartActionBusy, setSmartActionBusy] = useState(false);
  const [smartConfirmClear, setSmartConfirmClear] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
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
  const pollCycleRef = useRef(0);

  const loadAdminRecords = useCallback(
    async (options?: { silent?: boolean; forceSecondary?: boolean }) => {
      if (!authSession.isAdmin) return;
      if (options?.silent && adminPollInFlightRef.current) return;
      adminPollInFlightRef.current = true;
      if (!options?.silent) {
        setLoadingAdmin(true);
      }
      const cycle = pollCycleRef.current;
      pollCycleRef.current += 1;
      const shouldFetchSecondary = !options?.silent || options?.forceSecondary || cycle % 3 === 0;

      try {
        const [dash, fbRes, aiRes] = await Promise.all([
          fetchAdminDashboard(),
          shouldFetchSecondary ? fetchAdminFeedback().catch(() => null) : Promise.resolve(null),
          shouldFetchSecondary ? fetchAdminAiStatus().catch(() => null) : Promise.resolve(null),
        ]);
        const normalized = normalizeAdminDashboardResponse(
          dash as unknown as Record<string, unknown>,
        );
        setDashboard(normalized);
        setActorRole(normalized.actorRole || null);
        setDbConfiguredState(normalized.state?.dbConfigured !== false);
        if (normalized.state) {
          onSyncBundle?.(normalized.state);
        }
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
    [authSession.isAdmin, onSyncBundle],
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
      await loadAdminRecords({ silent: true });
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
      'kroma-hq',
      'themes',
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
      setSmartConfirmClear(false);
    } catch (err) {
      setSmartAiError(formatAdminError(err));
    } finally {
      setSmartAiLoading(false);
    }
  };

  const handleSmartChatAction = async (act: AiSuggestedChatAction) => {
    if (smartActionBusy) return;
    if (act.action === 'clear' && !smartConfirmClear) {
      setSmartConfirmClear(true);
      return;
    }
    setSmartActionBusy(true);
    try {
      if (act.action === 'clear') {
        await clearAllLiveChatMessages();
        setFeedback({ type: 'success', text: 'Chat ao vivo limpo com sucesso!' });
        setSmartConfirmClear(false);
      } else {
        const patch: Partial<ChampionshipConfig> =
          act.action === 'close'
            ? { liveChatOpen: false }
            : act.action === 'open'
              ? { liveChatOpen: true, liveChatLocked: false }
              : act.action === 'lock'
                ? { liveChatLocked: true }
                : { liveChatLocked: false };
        await adminAction('save-config', { config: patch });
        setConfigDraft((prev) => ({ ...prev, ...patch }));
        setFeedback({
          type: 'success',
          text:
            act.action === 'close'
              ? 'Chat ao vivo fechado!'
              : act.action === 'open'
                ? 'Chat ao vivo reaberto!'
                : act.action === 'lock'
                  ? 'Chat travado (somente leitura)!'
                  : 'Chat destravado para todos!',
        });
      }
      await loadAdminRecords({ silent: true });
      setSmartAiResult(null);
      setCommandJumpOpen(false);
    } catch (err) {
      setSmartAiError(formatAdminError(err));
    } finally {
      setSmartActionBusy(false);
    }
  };

  const handleSmartTournamentAction = async (act: AiSuggestedTournamentAction) => {
    if (smartActionBusy) return;
    setSmartActionBusy(true);
    try {
      if (act.action === 'auto_advance' || act.action === 'sync_focus') {
        const res = await autoAdvanceBracket({ syncFocus: act.action === 'sync_focus' });
        applyConfirmedConfig(res.config);
        setFeedback({
          type: 'success',
          text:
            act.action === 'sync_focus'
              ? `Fases sincronizadas (${res.advancedCount} avanço(s)) e foco movido para ${res.activePhaseLabel}!`
              : `Auto-completado: ${res.inferredCount} vencedor(es) inferido(s) e ${res.advancedCount} vaga(s) preenchida(s)!`,
        });
      } else if (act.action === 'publish_knockout') {
        const res = await publishAllMatchupResults({ stage: act.stage || 'all', publish: true });
        setFeedback({
          type: 'success',
          text: `${res.affected} resultado(s) do mata-mata publicado(s) em porcentagem (%)!`,
        });
      }
      await Promise.allSettled([onRefreshData({ silent: true }), loadAdminRecords({ silent: true })]);
      setSmartAiResult(null);
      setCommandJumpOpen(false);
    } catch (err) {
      setSmartAiError(formatAdminError(err));
    } finally {
      setSmartActionBusy(false);
    }
  };

  const handleSmartCreateRole = async (role: AiSuggestedRole) => {
    if (smartActionBusy) return;
    setSmartActionBusy(true);
    try {
      await adminAction('save-chat-role', {
        role: {
          name: role.name,
          displayTag: role.displayTag,
          color: role.color,
          priority: role.priority,
          permissions: role.permissions,
        },
      });
      await loadAdminRecords({ silent: true });
      setFeedback({ type: 'success', text: `Cargo "${role.name}" criado pela Kroma!` });
      setSmartAiResult(null);
      setCommandJumpOpen(false);
    } catch (err) {
      setSmartAiError(formatAdminError(err));
    } finally {
      setSmartActionBusy(false);
    }
  };

  const handleSmartSaveTheme = async (theme: CustomSiteTheme) => {
    if (smartActionBusy) return;
    setSmartActionBusy(true);
    try {
      const existing = configDraft.customThemes || [];
      const nextThemes = [theme, ...existing.filter((t) => t.id !== theme.id)].slice(0, 24);
      await adminAction('save-config', { config: { customThemes: nextThemes } });
      setConfigDraft((prev) => ({ ...prev, customThemes: nextThemes }));
      setFeedback({ type: 'success', text: `Tema "${theme.name}" salvo no site!` });
      setSmartAiResult(null);
      setCommandJumpOpen(false);
    } catch (err) {
      setSmartAiError(formatAdminError(err));
    } finally {
      setSmartActionBusy(false);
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

  // All hooks MUST run before any conditional early return (fixes React Error #310 on /admin)
  const quickCommands: Array<{
    label: string;
    area: string;
    keywords?: string;
    tab?: AdminTab;
    sub?: string;
    run?: () => void;
  }> = [
    {
      label: 'Auto-completar fases e avançar vencedores',
      area: 'Automação',
      keywords: 'auto avancar completar fase proxima chave oitavas quartas semi final vencedor',
      run: () =>
        void handleSmartTournamentAction({
          action: 'auto_advance',
          reason: 'Atalho rápido da busca',
        }),
    },
    {
      label: 'Sincronizar foco da Home com a fase atual',
      area: 'Automação',
      keywords: 'foco home sincronizar fase ativa cronometro atualizar',
      run: () =>
        void handleSmartTournamentAction({
          action: 'sync_focus',
          reason: 'Atalho rápido da busca',
        }),
    },
    {
      label: 'Publicar todos os votos do mata-mata (%)',
      area: 'Automação',
      keywords: 'publicar votos mata-mata porcentagem todos resultados',
      run: () =>
        void handleSmartTournamentAction({
          action: 'publish_knockout',
          stage: 'all',
          reason: 'Atalho rápido da busca',
        }),
    },
    {
      label: 'Criar desempate relâmpago (2 participantes)',
      area: 'Votações',
      keywords: 'empate desempate relampago minutos votacao extra',
      tab: 'voting',
      sub: 'oitavas',
    },
    {
      label:
        configDraft.liveChatOpen === false ? 'Abrir chat ao vivo agora' : 'Fechar chat ao vivo agora',
      area: 'Ação rápida',
      keywords: 'chat fechar abrir encerrar desligar ligar live ao vivo',
      run: () =>
        void handleSmartChatAction({
          action: configDraft.liveChatOpen === false ? 'open' : 'close',
          reason: 'Atalho rápido da busca',
        }),
    },
    {
      label: configDraft.liveChatLocked
        ? 'Destravar chat (liberar mensagens)'
        : 'Travar chat (somente leitura)',
      area: 'Ação rápida',
      keywords: 'chat travar bloquear leitura slow destravar',
      run: () =>
        void handleSmartChatAction({
          action: configDraft.liveChatLocked ? 'unlock' : 'lock',
          reason: 'Atalho rápido da busca',
        }),
    },
    {
      label: 'Limpar todas as mensagens do chat',
      area: 'Ação rápida',
      keywords: 'limpar apagar deletar resetar zerar mensagens chat',
      tab: 'community',
      sub: 'chat',
    },
    {
      label: 'Criar & Editar Cargos do Chat',
      area: 'Comunidade',
      keywords: 'cargo role tag cor permissao vip mod moderador criar',
      tab: 'community',
      sub: 'roles',
    },
    {
      label: 'Estúdio de Temas (Criar/Excluir com Kroma)',
      area: 'Visual',
      keywords: 'tema cor paleta criar excluir custom design visual claro escuro',
      tab: 'themes',
    },
    {
      label: 'Explorar & Ver Votos ao Vivo',
      area: 'Votações',
      keywords: 'voto votos placar apuracao resultado ranking porcentagem live csv',
      tab: 'voting',
      sub: 'votes',
    },
    {
      label: 'Kroma IA & Fila de Retenção do Chat',
      area: 'Kroma',
      keywords: 'ia kroma assistente pergunta retencao filtro palavrao moderacao',
      tab: 'ai',
    },
    {
      label: 'Kroma HQ (Uso, Cota, Memórias e Permissões)',
      area: 'IA',
      keywords: 'hq cota limite gemini erro log memoria permissao auditoria api',
      tab: 'kroma-hq',
    },
    {
      label: 'Inscrições, Pré-Inscrição & Banco de Canais',
      area: 'Inscrições',
      keywords: 'inscricao inscricoes cadastro aprovar recusar pre ano novo 64 convite secreto',
      tab: 'participants',
      sub: 'registrations',
    },
    {
      label: 'Link Secreto 64 Vagas · Ano Novo',
      area: 'Inscrições',
      keywords: 'secreto link convite 64 ano novo pre inscricao',
      tab: 'participants',
      sub: 'registrations',
    },
    {
      label: 'Configurar & Agendar Oitavas',
      area: 'Votações',
      keywords: 'oitavas mata mata duelo confronto agendar abrir fechar',
      tab: 'voting',
      sub: 'oitavas',
    },
    {
      label: 'Executar Testes Gerais & Simulador 5s',
      area: 'Votações',
      keywords: 'teste testar simulador 5s cronometro email',
      tab: 'voting',
      sub: 'tools',
    },
    {
      label: 'Edits das Oitavas (Trocar ou Manter)',
      area: 'Elenco',
      keywords: 'video edit oitavas trocar manter youtube',
      tab: 'participants',
      sub: 'videos_oitavas',
    },
    {
      label: 'Edits da Grande Final',
      area: 'Elenco',
      keywords: 'video edit final youtube',
      tab: 'participants',
      sub: 'videos_final',
    },
    {
      label: 'Vídeos & Participantes Pendentes',
      area: 'Elenco',
      keywords: 'video pendente faltando link participante editor elenco',
      tab: 'participants',
      sub: 'videos',
    },
    {
      label: 'Sorteio ao Vivo dos Grupos',
      area: 'Chaveamento',
      keywords: 'sorteio sortear chaveamento grupo dramatico live',
      tab: 'bracket',
      sub: 'draw',
    },
    {
      label: 'Programar Anúncios com Contagem',
      area: 'Ao Vivo',
      keywords: 'telao anuncio popup contagem cronometro programar live',
      tab: 'broadcast',
    },
    {
      label: 'Ocultar Pré-Inscrição (Manter Banco)',
      area: 'Visão Geral',
      keywords: 'ocultar pre foco votacao esconder',
      tab: 'overview',
    },
    {
      label: 'Spoilers Misteriosos & Viagem (Ano Novo)',
      area: 'Configurações',
      keywords: 'spoiler easter egg misterio viagem ano novo segredo',
      tab: 'settings',
      sub: 'inscricoes',
    },
    {
      label: 'Foco de Votação & Rotação Automática',
      area: 'Configurações',
      keywords: 'foco votacao rotacao automatica banner home',
      tab: 'settings',
      sub: 'votacao',
    },
    {
      label: 'Alternar Formato 32 vs 64 Vagas (16-avos)',
      area: 'Configurações',
      keywords: 'formato 32 64 vagas 16-avos estrutura grupos',
      tab: 'settings',
      sub: 'estrutura',
    },
    {
      label: 'Chat ao Vivo, Avatar por @ & Modo Lento',
      area: 'Configurações',
      keywords: 'chat avatar foto arroba @ modo lento slow mode',
      tab: 'settings',
      sub: 'comunidade',
    },
    {
      label: 'Nome, Edição, Hero & Rodapé do Site',
      area: 'Configurações',
      keywords: 'nome logo edicao hero rodape identidade titulo',
      tab: 'settings',
      sub: 'identidade',
    },
    {
      label: 'Inscrições, Pré-Inscrição & Limites',
      area: 'Configurações',
      keywords: 'inscricao limite prazo data abertura fechamento',
      tab: 'settings',
      sub: 'inscricoes',
    },
    {
      label: 'Fases & Cronograma na Home',
      area: 'Configurações',
      keywords: 'fase cronograma timeline data calendario',
      tab: 'settings',
      sub: 'timeline',
    },
    {
      label: 'Regulamento Oficial (Capítulos 01–08)',
      area: 'Configurações',
      keywords: 'regulamento regra regras capitulo texto editar',
      tab: 'settings',
      sub: 'regulamento',
    },
    {
      label: 'Parceiros YouTube & Sincronizar Fotos',
      area: 'Configurações',
      keywords: 'parceiro parceiros youtube foto avatar sincronizar',
      tab: 'settings',
      sub: 'parceiros',
    },
    {
      label: 'Admins, Exportar JSON & Auditoria',
      area: 'Configurações',
      keywords: 'admin admins exportar backup json seguranca auditoria',
      tab: 'settings',
      sub: 'sistema',
    },
    {
      label: 'Caixa de Feedback da Galera',
      area: 'Comunidade',
      keywords: 'feedback sugestao reclamacao mensagem galera inbox',
      tab: 'community',
      sub: 'feedback',
    },
    {
      label: 'Anúncios Oficiais no Site',
      area: 'Comunidade',
      keywords: 'anuncio aviso comunicado banner oficial publicar',
      tab: 'community',
      sub: 'announcements',
    },
  ];

  const smartSearchResults = useMemo(() => {
    const q = commandJumpQuery
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
    const out: Array<{
      id: string;
      label: string;
      subtitle?: string;
      area: string;
      onSelect: () => void;
    }> = [];

    const norm = (s: string) =>
      s
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');

    for (const cmd of quickCommands) {
      const hay = norm(`${cmd.label} ${cmd.area} ${cmd.keywords || ''}`);
      if (!q || q.split(/\s+/).every((tok) => hay.includes(tok))) {
        out.push({
          id: `cmd-${cmd.tab || 'act'}-${cmd.sub || 'root'}-${cmd.label}`,
          label: cmd.label,
          area: cmd.area,
          onSelect: () => {
            if (cmd.run) {
              cmd.run();
            } else if (cmd.tab) {
              handleNavigate(cmd.tab, cmd.sub);
            }
          },
        });
      }
    }

    if (q.length >= 2) {
      for (const p of safeParticipants) {
        if (
          norm(p.name).includes(q) ||
          norm(p.channelName || '').includes(q) ||
          norm(p.editTitle || '').includes(q)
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
        if (norm(m.label).includes(q) || norm(m.id).includes(q)) {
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
        if (norm(g.name).includes(q)) {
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
        if (norm(r.name).includes(q) || norm(r.channelHandle || '').includes(q)) {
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
  }, [
    commandJumpQuery,
    configDraft.liveChatOpen,
    configDraft.liveChatLocked,
    safeParticipants,
    safeMatchups,
    safeGroups,
    safeRegistrations,
  ]);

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
      <div className="min-h-dvh w-full flex flex-col items-center justify-center bg-[#07080b] px-4 py-12">
        <div className="w-full max-w-sm space-y-6">
          <div className="flex flex-col items-center text-center space-y-3">
            <CampJpLogo size={48} />
            <div className="space-y-1">
              <h1 className="font-display text-2xl font-extrabold tracking-tight text-white">
                Central do Organizador
              </h1>
              <p className="text-xs text-zinc-400 leading-relaxed">
                Entre com sua conta Google autorizada para gerenciar o campeonato, votações, temas e a Kroma IA.
              </p>
            </div>
          </div>

          <div className="rounded-2xl border border-white/[0.08] bg-[#0c0e13] p-6 space-y-3">
            {displayedAuthError && (
              <div
                role="alert"
                className="border border-red-500/35 bg-red-950/25 px-3.5 py-2.5 rounded-lg text-xs text-red-200 leading-relaxed"
              >
                {displayedAuthError}
              </div>
            )}

            <button
              type="button"
              disabled={signingIn}
              onClick={() => void handleGoogleSignIn(false)}
              className="w-full min-h-[44px] py-2.5 px-4 text-sm font-bold bg-amber-400 hover:bg-amber-300 disabled:opacity-50 text-zinc-950 rounded-lg transition-colors"
            >
              {signingIn ? 'Conectando…' : 'Entrar com Google'}
            </button>
            <button
              type="button"
              disabled={signingIn}
              onClick={() => void handleGoogleSignIn(true)}
              className="w-full min-h-[40px] py-2 px-4 text-xs font-medium text-zinc-400 hover:text-zinc-200 border border-white/[0.08] hover:border-white/[0.16] rounded-lg transition-colors"
            >
              Entrar por redirecionamento
            </button>
          </div>

          <div className="flex items-center justify-center gap-3 text-xs text-zinc-500">
            <span className="inline-flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5" />
              Acesso restrito
            </span>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              onClick={() => navigate('/')}
              className="inline-flex items-center gap-1 text-zinc-400 hover:text-white transition-colors"
            >
              <span>Voltar ao site</span>
              <ExternalLink className="w-3 h-3" />
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!authSession.isAdmin) {
    return (
      <div className="min-h-dvh w-full flex flex-col items-center justify-center bg-[#07080b] px-4 py-12">
        <div className="w-full max-w-md rounded-2xl border border-white/[0.08] bg-[#0c0e13] p-7 space-y-5">
          <div className="flex items-center gap-2 text-xs text-amber-300 font-medium">
            <ShieldAlert className="w-4 h-4" />
            <span>Acesso não autorizado</span>
          </div>
          <div className="space-y-2">
            <h1 className="font-display text-xl font-bold text-white">
              Permissão administrativa necessária
            </h1>
            <p className="text-xs text-zinc-400 leading-relaxed">
              A conta{' '}
              <span className="text-zinc-200 font-medium">
                {authSession.user.email || authSession.user.uid}
              </span>{' '}
              não possui permissão administrativa registrada para o CAMP JP.
            </p>
          </div>
          {authSession.serverVerifyError && (
            <div
              role="alert"
              className="border border-red-500/35 bg-red-950/25 px-3.5 py-2.5 rounded-lg text-xs text-red-200 leading-relaxed"
            >
              Detalhe do servidor: {authSession.serverVerifyError}
            </div>
          )}
          <p className="text-[11px] text-zinc-500 font-mono-tabular">UID: {authSession.user.uid}</p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={signingIn}
              onClick={() => {
                setSigningIn(true);
                void revalidateAdminSession().finally(() => setSigningIn(false));
              }}
              className="min-h-[40px] inline-flex items-center gap-2 px-4 text-xs font-semibold bg-zinc-100 hover:bg-white disabled:opacity-50 text-zinc-950 rounded-lg transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${signingIn ? 'animate-spin' : ''}`} />
              <span>{signingIn ? 'Verificando…' : 'Verificar novamente'}</span>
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
              className="min-h-[40px] inline-flex items-center gap-2 px-4 text-xs font-bold bg-amber-400 hover:bg-amber-300 disabled:opacity-50 text-zinc-950 rounded-lg transition-colors"
            >
              <span>Trocar conta</span>
            </button>
            <button
              type="button"
              onClick={() => void signOutAdmin()}
              className="min-h-[40px] inline-flex items-center gap-2 px-3.5 text-xs font-medium text-zinc-300 border border-white/[0.1] hover:bg-white/[0.05] rounded-lg transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sair</span>
            </button>
            <button
              type="button"
              onClick={() => navigate('/')}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-3 text-xs font-medium text-zinc-400 hover:text-white transition-colors"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Ir para o site</span>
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

  const adminSmart = useMemo(
    () =>
      analyzeTournamentState({
        config: configDraft,
        groups: safeGroups,
        matchups: safeMatchups,
        participants: safeParticipants,
        votesByContest: dashboard?.votesByContest || {},
        pendingRegistrationsCount,
      }),
    [
      configDraft,
      safeGroups,
      safeMatchups,
      safeParticipants,
      dashboard?.votesByContest,
      pendingRegistrationsCount,
    ],
  );
  const coarseNowMs = Math.floor(nowMs / 30_000) * 30_000;
  const adminDiagnostics = useMemo(
    () =>
      buildAdminDiagnostics({
        config: configDraft,
        groups: safeGroups,
        matchups: safeMatchups,
        participants: safeParticipants,
        votesByContest: dashboard?.votesByContest || {},
        systemStatus: dashboard?.systemStatus,
        smart: adminSmart,
        nowMs: coarseNowMs,
        pendingRegistrationsCount,
      }),
    [
      configDraft,
      safeGroups,
      safeMatchups,
      safeParticipants,
      dashboard?.votesByContest,
      dashboard?.systemStatus,
      adminSmart,
      coarseNowMs,
      pendingRegistrationsCount,
    ],
  );
  const adminAlertsCount = adminDiagnostics.filter(
    (d) => d.severity === 'critical' || d.severity === 'warning',
  ).length;
  const adminCriticalCount = adminDiagnostics.filter((d) => d.severity === 'critical').length;
  const pendingAdvanceCount =
    adminSmart.pendingAutoAdvances.length + adminSmart.pendingWinnerInferences.length;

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
      section: 'Comando',
      items: [
        {
          id: 'overview',
          label: 'Visão Geral',
          hint: adminSmart.activePhaseLabel,
          icon: BarChart2,
          badge: 0,
        },
        {
          id: 'ai',
          label: 'Kroma IA',
          hint: 'Chat ao vivo · Retenções',
          icon: Sparkles,
          badge: aiPendingCount,
        },
        {
          id: 'kroma-hq',
          label: 'Kroma HQ',
          hint: 'Uso, cota, memórias e logs',
          icon: Activity,
          badge: 0,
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
          hint: 'Oitavas · Foco · Desempates',
          icon: Vote,
          badge: adminSmart.exactTies.length + adminSmart.resolvableTiebreakers.length,
        },
      ],
    },
    {
      section: 'Torneio',
      items: [
        {
          id: 'bracket',
          label: 'Chaveamento & Sorteio',
          hint: configDraft.tournamentFormat === '64_8x8' ? '64 vagas (16-avos)' : '32 vagas (Oitavas)',
          icon: GitBranch,
          badge: pendingAdvanceCount,
        },
        {
          id: 'participants',
          label: 'Elenco & Inscrições',
          hint: 'Editores · Vídeos · Convite',
          icon: Users,
          badge: pendingRegistrationsCount + missingVideosCount,
        },
        {
          id: 'community',
          label: 'Chat, Feedback & Cargos',
          hint: 'Avatar por @ · Moderação',
          icon: MessageSquare,
          badge: activePunishmentsCount + unreadFeedbackCount,
        },
      ],
    },
    {
      section: 'Sistema',
      items: [
        {
          id: 'themes',
          label: 'Estúdio de Temas',
          hint: 'Criar, excluir · Ajuda IA',
          icon: Palette,
          badge: (configDraft.customThemes || []).length,
        },
        {
          id: 'settings',
          label: 'Configurações',
          hint: 'Identidade · Regulamento',
          icon: Sliders,
          badge: 0,
        },
      ],
    },
  ];

  const flatNavItems = navGroups.flatMap((g) => g.items);

  const activeNavGroup = navGroups.find((g) => g.items.some((i) => i.id === activeTab));
  const activeNavItem = flatNavItems.find((i) => i.id === activeTab) || flatNavItems[0];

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

  const userInitial = (authSession.user.displayName || authSession.user.email || 'J')
    .trim()
    .charAt(0)
    .toUpperCase();

  const renderSidebarBody = (onSelectClose?: () => void) => (
    <div className="flex flex-col h-full bg-[#090b0f] text-zinc-200 select-none">
      {/* Brand Lockup */}
      <div className="h-16 px-4 flex items-center justify-between gap-2 border-b border-white/[0.06] shrink-0">
        <button
          type="button"
          onClick={() => {
            setActiveTab('overview');
            onSelectClose?.();
          }}
          className="flex items-center gap-2.5 min-w-0 text-left group"
        >
          <CampJpLogo size={32} className="shrink-0" />
          <div className="min-w-0">
            <span className="font-display text-sm font-extrabold tracking-tight text-white block truncate leading-tight">
              {configDraft?.title || 'CAMP JP'}
            </span>
            <span className="text-[11px] text-zinc-500 block truncate leading-tight">
              {actorRole === 'super_admin' ? 'Organizador' : 'Administrador'}
            </span>
          </div>
        </button>

        {onSelectClose ? (
          <button
            type="button"
            onClick={onSelectClose}
            aria-label="Fechar menu"
            className="w-9 h-9 inline-flex items-center justify-center rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.06] transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => navigate('/')}
            title="Ver site público"
            aria-label="Ver site público"
            className="w-8 h-8 inline-flex items-center justify-center rounded-lg text-zinc-500 hover:text-amber-300 hover:bg-white/[0.06] transition-colors shrink-0"
          >
            <ExternalLink className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* Categorized Navigation */}
      <nav
        aria-label="Seções do painel administrativo"
        className="flex-1 overflow-y-auto px-3 py-4 space-y-5 overscroll-contain"
      >
        {navGroups.map((group) => (
          <div key={group.section} className="space-y-1">
            <p className="px-2.5 pb-1 text-[11px] font-medium text-zinc-500">
              {group.section}
            </p>
            {group.items.map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(tab.id);
                    onSelectClose?.();
                  }}
                  className={`relative w-full min-h-[40px] flex items-center justify-between gap-2 px-2.5 py-2 text-[13px] rounded-lg transition-colors text-left ${
                    active
                      ? 'bg-white/[0.08] text-white font-semibold'
                      : 'text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.04] font-medium'
                  }`}
                >
                  {active && (
                    <span
                      aria-hidden="true"
                      className="w-0.5 h-4 rounded-full bg-amber-400 shrink-0 absolute left-0 top-1/2 -translate-y-1/2"
                    />
                  )}
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Icon
                      className={`w-4 h-4 shrink-0 ${
                        active ? 'text-amber-400' : 'text-zinc-500'
                      }`}
                    />
                    <span className="truncate">{tab.label}</span>
                  </span>
                  <span className="flex items-center gap-1.5 shrink-0">
                    {tab.id === 'ai' && <KromaNavThinkingDot active={active} />}
                    {tab.badge > 0 && (
                      <span
                        className={`font-mono-tabular text-[11px] font-semibold px-1.5 py-0.5 rounded-md ${
                          active
                            ? 'bg-amber-400/20 text-amber-300'
                            : 'bg-white/[0.06] text-zinc-300'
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
      </nav>

      {/* Bottom Rail: Save Status + Account + Actions */}
      <div className="p-3 border-t border-white/[0.06] space-y-2.5 shrink-0 bg-[#080a0d]">
        {/* Persistent Real Auto-Save Indicator */}
        {!dbConfiguredState ? (
          <div className="flex items-center gap-2 px-2.5 py-2 rounded-lg border border-amber-500/35 bg-amber-500/10 text-[11px] font-medium text-amber-300">
            <CloudOff className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Banco pendente</span>
          </div>
        ) : autoSave.status === 'saving' ? (
          <div className="flex items-center gap-2 px-2.5 py-2 rounded-lg bg-white/[0.04] text-[11px] font-medium text-amber-300">
            <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
            <span className="truncate">Salvando alterações…</span>
          </div>
        ) : autoSave.status === 'reconnecting' ? (
          <div className="flex items-center gap-2 px-2.5 py-2 rounded-lg border border-amber-500/30 bg-amber-500/10 text-[11px] font-medium text-amber-200">
            <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0" />
            <span className="truncate">Reconectando…</span>
          </div>
        ) : autoSave.status === 'error' ? (
          <div className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg border border-red-500/35 bg-red-950/30 text-[11px] font-medium text-red-200">
            <span className="flex items-center gap-1.5 min-w-0">
              <AlertCircle className="w-3.5 h-3.5 text-red-400 shrink-0" />
              <span className="truncate">Erro ao salvar</span>
            </span>
            <button
              type="button"
              onClick={() => void autoSave.flushNow(configDraft, true)}
              className="px-2 py-0.5 rounded bg-red-500 hover:bg-red-400 text-white font-semibold shrink-0"
            >
              Tentar
            </button>
          </div>
        ) : autoSave.hasUnsavedChanges ? (
          <div className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg border border-amber-500/40 bg-amber-500/10 text-[11px] font-medium text-amber-200">
            <span className="flex items-center gap-1.5 min-w-0">
              <Cloud className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span className="truncate">Não salvo</span>
            </span>
            <button
              type="button"
              onClick={() => void autoSave.flushNow(configDraft, true)}
              className="px-2 py-0.5 rounded bg-amber-400 hover:bg-amber-300 text-zinc-950 font-semibold shrink-0"
            >
              Salvar
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-2 px-2.5 py-1.5 text-[11px] text-zinc-400">
            <Cloud className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span className="truncate font-mono-tabular">
              {autoSave.status === 'saved' && savedTimeFormatted
                ? `Salvo às ${savedTimeFormatted}`
                : 'Tudo salvo'}
            </span>
          </div>
        )}

        {/* Organizer Account Row */}
        <div className="flex items-center justify-between gap-2 px-2 pt-1.5 border-t border-white/[0.05]">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-7 h-7 rounded-full bg-amber-400/15 border border-amber-400/30 text-amber-300 flex items-center justify-center text-xs font-bold shrink-0">
              {userInitial}
            </div>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-zinc-200 truncate">
                {authSession.user?.displayName || 'Organizador JP'}
              </p>
              <p className="text-[11px] text-zinc-500 truncate">
                {authSession.user?.email || authSession.user?.uid || ''}
              </p>
            </div>
          </div>
        </div>

        {/* Utility Buttons */}
        <div className="grid grid-cols-3 gap-1.5 pt-0.5">
          <button
            type="button"
            onClick={() => navigate('/')}
            title="Abrir site público"
            className="min-h-[36px] inline-flex items-center justify-center gap-1 rounded-lg border border-white/[0.08] bg-white/[0.02] hover:bg-white/[0.06] text-[11px] font-medium text-zinc-300 hover:text-white transition-colors"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>Site</span>
          </button>
          <button
            type="button"
            disabled={loadingAdmin || Boolean(busyAction)}
            onClick={() => {
              configDirtyRef.current = false;
              void Promise.allSettled([onRefreshData(), loadAdminRecords()]);
            }}
            title="Atualizar dados"
            className="min-h-[36px] inline-flex items-center justify-center gap-1 rounded-lg border border-white/[0.08] bg-white/[0.02] hover:bg-white/[0.06] text-[11px] font-medium text-zinc-300 hover:text-white disabled:opacity-45 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingAdmin ? 'animate-spin' : ''}`} />
            <span>Sync</span>
          </button>
          <button
            type="button"
            onClick={() => void signOutAdmin()}
            title="Sair do painel"
            className="min-h-[36px] inline-flex items-center justify-center gap-1 rounded-lg border border-white/[0.08] bg-white/[0.02] hover:border-red-500/40 hover:bg-red-950/30 text-[11px] font-medium text-zinc-400 hover:text-red-300 transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sair</span>
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <KromaProvider isAiTabVisible={activeTab === 'ai'} onPendingCountChange={setAiPendingCount}>
      <div className="min-h-dvh w-full flex bg-[#07080b] text-zinc-100">
        {/* Desktop Persistent Left Rail */}
        <aside className="hidden lg:flex lg:flex-col lg:w-[252px] xl:w-[264px] shrink-0 border-r border-white/[0.07] bg-[#090b0f] lg:sticky lg:top-0 lg:h-dvh">
          {renderSidebarBody()}
        </aside>

        {/* Mobile Slide-Over Navigation Drawer */}
        <AnimatePresence>
          {mobileNavOpen && (
            <>
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.16 }}
                onClick={() => setMobileNavOpen(false)}
                className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs lg:hidden"
              />
              <motion.aside
                initial={{ x: -280 }}
                animate={{ x: 0 }}
                exit={{ x: -280 }}
                transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                className="fixed inset-y-0 left-0 z-50 w-[272px] max-w-[85vw] border-r border-white/[0.08] shadow-2xl lg:hidden"
              >
                {renderSidebarBody(() => setMobileNavOpen(false))}
              </motion.aside>
            </>
          )}
        </AnimatePresence>

        {/* Right Main Console Area */}
        <div className="flex-1 min-w-0 flex flex-col min-h-dvh">
          {/* Single-Row Sticky Top Command Bar */}
          <header
            className={`sticky top-0 z-30 px-4 sm:px-6 lg:px-8 border-b border-white/[0.07] bg-[#08090c]/90 backdrop-blur-md items-center justify-between gap-3 ${
              activeTab === 'ai' ? 'hidden lg:flex h-14' : 'flex h-16'
            }`}
          >
            {/* Left: Mobile Drawer Toggle + Breadcrumb */}
            <div className="flex items-center gap-2.5 min-w-0 shrink-0">
              <button
                type="button"
                onClick={() => setMobileNavOpen(true)}
                aria-label="Abrir menu do painel"
                className="lg:hidden min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.03] text-zinc-200 hover:bg-white/[0.08] transition-colors shrink-0"
              >
                <Menu className="w-4 h-4" />
              </button>
              <div className="flex items-center gap-1.5 text-sm min-w-0">
                <span className="hidden sm:inline text-zinc-500 font-medium whitespace-nowrap">
                  {activeNavGroup?.section || 'Painel'}
                </span>
                <ChevronRight className="hidden sm:inline w-3.5 h-3.5 text-zinc-600 shrink-0" />
                <span className="font-display font-bold text-white truncate whitespace-nowrap">
                  {activeNavItem.label}
                </span>
              </div>
            </div>

            {/* Center: Unified Global Search + Kroma Smart Search */}
            <div ref={smartSearchBoxRef} className="relative flex-1 max-w-md hidden md:block">
              <div className="relative flex items-center">
                <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 pointer-events-none" />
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
                  placeholder="Buscar ou perguntar à Kroma…"
                  className="w-full h-9 pl-9 pr-14 text-xs bg-white/[0.04] hover:bg-white/[0.06] border border-white/[0.08] focus:border-amber-400/60 focus:bg-[#0c0e13] focus:outline-none rounded-lg text-white placeholder:text-zinc-500 transition-colors"
                />
                <kbd className="inline-flex items-center px-1.5 py-0.5 text-[10px] font-mono-tabular text-zinc-500 bg-white/[0.04] border border-white/[0.08] rounded absolute right-2 pointer-events-none">
                  Ctrl K
                </kbd>
              </div>

              {commandJumpOpen && (
                <div
                  data-preserve-dark="true"
                  className="absolute right-0 left-0 top-[44px] z-40 border border-white/[0.1] bg-[#0b0d12] rounded-xl shadow-2xl max-h-[min(28rem,70dvh)] overflow-y-auto overscroll-contain divide-y divide-white/[0.06]"
                >
                  {commandJumpQuery.trim().length >= 2 && (
                    <div className="p-2.5 bg-amber-400/[0.05] space-y-2.5">
                      <button
                        type="button"
                        disabled={smartAiLoading}
                        onClick={() => void handleSmartSearchAskAi()}
                        className="w-full min-h-[40px] px-3 py-2 rounded-lg border border-amber-400/40 bg-amber-400/10 hover:bg-amber-400/15 text-left flex items-center justify-between gap-2 text-xs transition-colors disabled:opacity-70"
                      >
                        <span className="inline-flex items-center gap-2 min-w-0">
                          {smartAiLoading ? (
                            <KromaMark size={16} spinning />
                          ) : (
                            <KromaMark size={16} />
                          )}
                          <span className="truncate font-semibold text-amber-100">
                            {smartAiLoading
                              ? 'Kroma consultando o campeonato…'
                              : `Perguntar à Kroma: "${commandJumpQuery.trim()}"`}
                          </span>
                        </span>
                        <span className="text-[10px] font-mono-tabular px-1.5 py-0.5 rounded bg-amber-400/20 text-amber-200 shrink-0">
                          Enter
                        </span>
                      </button>

                      {smartAiError && (
                        <p className="px-2.5 py-2 rounded-lg border border-red-500/35 bg-red-950/35 text-[11px] text-red-200">
                          {smartAiError}
                        </p>
                      )}

                      {smartAiResult && (
                        <motion.div
                          initial={{ opacity: 0, y: 4 }}
                          animate={{ opacity: 1, y: 0 }}
                          className="p-3 rounded-lg border border-amber-400/30 bg-[#101219] space-y-2 text-xs"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-amber-300">
                              <KromaMark size={14} />
                              Kroma IA
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                setCommandJumpOpen(false);
                                handleNavigate('ai');
                              }}
                              className="text-[11px] font-medium text-amber-300 hover:text-amber-200 underline underline-offset-2"
                            >
                              Abrir chat
                            </button>
                          </div>
                          <p className="text-zinc-200 leading-relaxed whitespace-pre-wrap">
                            {smartAiResult.reply}
                          </p>
                          <div className="flex flex-wrap gap-2 pt-0.5">
                            {smartAiResult.suggestedTournamentAction && (
                              <button
                                type="button"
                                disabled={smartActionBusy}
                                onClick={() =>
                                  void handleSmartTournamentAction(
                                    smartAiResult.suggestedTournamentAction!,
                                  )
                                }
                                className="min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-400 hover:bg-emerald-300 text-zinc-950 font-semibold text-[11px] transition-colors disabled:opacity-60"
                              >
                                <Wand2 className="w-3.5 h-3.5" />
                                <span>
                                  {smartAiResult.suggestedTournamentAction.action === 'auto_advance'
                                    ? 'Auto-completar fases'
                                    : smartAiResult.suggestedTournamentAction.action === 'sync_focus'
                                      ? 'Sincronizar foco'
                                      : 'Publicar mata-mata (%)'}
                                </span>
                              </button>
                            )}
                            {smartAiResult.suggestedChatAction && (
                              <button
                                type="button"
                                disabled={smartActionBusy}
                                onClick={() =>
                                  void handleSmartChatAction(smartAiResult.suggestedChatAction!)
                                }
                                className={`min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-semibold text-[11px] transition-colors disabled:opacity-60 ${
                                  smartAiResult.suggestedChatAction.action === 'clear'
                                    ? smartConfirmClear
                                      ? 'bg-red-500 hover:bg-red-400 text-white'
                                      : 'border border-red-500/50 bg-red-500/15 hover:bg-red-500/25 text-red-200'
                                    : 'bg-amber-400 hover:bg-amber-300 text-zinc-950'
                                }`}
                              >
                                {smartAiResult.suggestedChatAction.action === 'clear' ? (
                                  <Trash2 className="w-3.5 h-3.5" />
                                ) : smartAiResult.suggestedChatAction.action === 'close' ? (
                                  <MessageSquareOff className="w-3.5 h-3.5" />
                                ) : smartAiResult.suggestedChatAction.action === 'lock' ? (
                                  <Lock className="w-3.5 h-3.5" />
                                ) : (
                                  <Unlock className="w-3.5 h-3.5" />
                                )}
                                <span>
                                  {smartAiResult.suggestedChatAction.action === 'clear'
                                    ? smartConfirmClear
                                      ? 'Confirmar limpeza'
                                      : 'Limpar chat'
                                    : smartAiResult.suggestedChatAction.action === 'close'
                                      ? 'Fechar chat'
                                      : smartAiResult.suggestedChatAction.action === 'open'
                                        ? 'Abrir chat'
                                        : smartAiResult.suggestedChatAction.action === 'lock'
                                          ? 'Travar chat'
                                          : 'Destravar chat'}
                                </span>
                              </button>
                            )}
                            {smartAiResult.suggestedRole && (
                              <button
                                type="button"
                                disabled={smartActionBusy}
                                onClick={() =>
                                  void handleSmartCreateRole(smartAiResult.suggestedRole!)
                                }
                                className="min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-zinc-950 font-semibold text-[11px] transition-colors disabled:opacity-60"
                              >
                                <Shield className="w-3.5 h-3.5" />
                                <span>Criar cargo &ldquo;{smartAiResult.suggestedRole.name}&rdquo;</span>
                              </button>
                            )}
                            {smartAiResult.suggestedTheme && (
                              <button
                                type="button"
                                disabled={smartActionBusy}
                                onClick={() =>
                                  void handleSmartSaveTheme(smartAiResult.suggestedTheme!)
                                }
                                className="min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-zinc-950 font-semibold text-[11px] transition-colors disabled:opacity-60"
                              >
                                <Palette className="w-3.5 h-3.5" />
                                <span>Salvar tema &ldquo;{smartAiResult.suggestedTheme.name}&rdquo;</span>
                              </button>
                            )}
                            {smartAiResult.suggestedConfigPatch &&
                              Object.keys(smartAiResult.suggestedConfigPatch).length > 0 && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const { championshipName, regulation, ...rest } =
                                      smartAiResult.suggestedConfigPatch!;
                                    setConfigDraft((prev) => ({
                                      ...prev,
                                      ...rest,
                                      ...(typeof championshipName === 'string' &&
                                      championshipName.trim() &&
                                      !rest.title
                                        ? { title: championshipName.trim() }
                                        : {}),
                                      ...(regulation && typeof regulation === 'object'
                                        ? { regulation: { ...prev.regulation, ...regulation } }
                                        : {}),
                                    }));
                                    setFeedback({
                                      type: 'success',
                                      text: 'Ajuste sugerido pela Kroma aplicado no rascunho!',
                                    });
                                    setCommandJumpOpen(false);
                                  }}
                                  className="min-h-[34px] px-3 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-zinc-950 font-semibold text-[11px] transition-colors"
                                >
                                  Aplicar ajuste sugerido
                                </button>
                              )}
                            {smartAiResult.recommendedTab && (
                              <button
                                type="button"
                                onClick={() => {
                                  const tab =
                                    smartAiResult.recommendedTab === 'knockout'
                                      ? 'bracket'
                                      : smartAiResult.recommendedTab === 'feedback'
                                        ? 'community'
                                        : (smartAiResult.recommendedTab as AdminTab);
                                  const sub =
                                    smartAiResult.recommendedSub ||
                                    (smartAiResult.recommendedTab === 'feedback'
                                      ? 'feedback'
                                      : smartAiResult.recommendedTab === 'knockout'
                                        ? 'knockout'
                                        : undefined);
                                  handleNavigate(tab, sub);
                                  setCommandJumpOpen(false);
                                }}
                                className="min-h-[34px] px-3 py-1.5 rounded-lg border border-white/[0.12] bg-white/[0.04] hover:border-amber-400/50 text-zinc-100 font-medium text-[11px] transition-colors"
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
                      Nenhum atalho exato para &ldquo;{commandJumpQuery}&rdquo;. Use a Kroma acima.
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
                        className="w-full px-3.5 py-2.5 text-left hover:bg-white/[0.04] flex items-center justify-between gap-3 text-xs transition-colors"
                      >
                        <div className="min-w-0">
                          <span className="font-medium text-zinc-100 truncate block">
                            {item.label}
                          </span>
                          {item.subtitle && (
                            <span className="text-[11px] text-zinc-500 truncate block">
                              {item.subtitle}
                            </span>
                          )}
                        </div>
                        <span className="text-[11px] text-zinc-500 shrink-0">{item.area}</span>
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>

            {/* Right: Contextual Alert Counters + Primary Action */}
            <div className="flex items-center gap-2 shrink-0">
              {pendingAdvanceCount > 0 && (
                <button
                  type="button"
                  disabled={Boolean(busyAction)}
                  onClick={() =>
                    void runAction(
                      'header-auto-advance',
                      async () => {
                        const res = await autoAdvanceBracket({ syncFocus: true });
                        applyConfirmedConfig(res.config);
                      },
                      'Fases completadas e foco sincronizado!',
                    )
                  }
                  className="hidden sm:inline-flex min-h-[36px] items-center gap-1.5 px-3 rounded-lg border border-emerald-400/45 bg-emerald-400/12 hover:bg-emerald-400/22 text-xs font-semibold text-emerald-200 whitespace-nowrap transition-colors disabled:opacity-60"
                >
                  <Wand2 className="w-3.5 h-3.5 text-emerald-300" />
                  <span>Completar</span>
                  <span className="font-mono-tabular">{pendingAdvanceCount}</span>
                </button>
              )}
              {aiPendingCount > 0 && (
                <button
                  type="button"
                  onClick={() => handleNavigate('ai')}
                  className="hidden sm:inline-flex min-h-[36px] items-center gap-1.5 px-2.5 rounded-lg border border-amber-400/40 bg-amber-400/10 hover:bg-amber-400/20 text-xs font-semibold text-amber-200 whitespace-nowrap transition-colors"
                >
                  <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                  <span className="font-mono-tabular">{aiPendingCount}</span>
                </button>
              )}
              {unreadFeedbackCount > 0 && (
                <button
                  type="button"
                  onClick={() => handleNavigate('community', 'feedback')}
                  className="hidden sm:inline-flex min-h-[36px] items-center gap-1.5 px-2.5 rounded-lg border border-white/[0.1] bg-white/[0.04] hover:border-amber-400/40 text-xs font-semibold text-zinc-200 whitespace-nowrap transition-colors"
                >
                  <MessageSquarePlus className="w-3.5 h-3.5 text-amber-400" />
                  <span className="font-mono-tabular">{unreadFeedbackCount}</span>
                </button>
              )}
              {activeTab !== 'ai' && (
                <button
                  type="button"
                  onClick={() => handleNavigate('ai')}
                  className="min-h-[36px] inline-flex items-center gap-1.5 px-3 rounded-lg bg-amber-400 hover:bg-amber-300 text-zinc-950 text-xs font-bold whitespace-nowrap transition-colors"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Kroma IA</span>
                </button>
              )}
            </div>
          </header>

          {/* Main Workspace Canvas */}
          <div
            className={
              activeTab === 'ai'
                ? 'flex-1 w-full min-w-0 flex flex-col'
                : 'flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 pt-5 sm:py-6 pb-[calc(5.25rem+env(safe-area-inset-bottom))] lg:pb-6 space-y-5 min-w-0'
            }
          >
            {/* Mobile Search Trigger (shown only below md, hidden in Kroma full-screen mode) */}
            <div className={activeTab === 'ai' ? 'hidden' : 'md:hidden'}>
              <div className="relative flex items-center">
                <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 pointer-events-none" />
                <input
                  type="search"
                  value={commandJumpQuery}
                  onChange={(e) => {
                    setCommandJumpQuery(e.target.value);
                    setCommandJumpOpen(true);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && commandJumpQuery.trim().length >= 2) {
                      e.preventDefault();
                      void handleSmartSearchAskAi();
                    }
                  }}
                  placeholder="Buscar ou perguntar à Kroma…"
                  className="w-full min-h-[42px] pl-9 pr-3 text-xs bg-[#0c0e13] border border-white/[0.08] focus:border-amber-400/60 focus:outline-none rounded-xl text-white placeholder:text-zinc-500"
                />
              </div>
              {commandJumpOpen && commandJumpQuery.trim().length >= 1 && (
                <div className="mt-2 border border-white/[0.1] bg-[#0b0d12] rounded-xl divide-y divide-white/[0.06] max-h-72 overflow-y-auto">
                  {commandJumpQuery.trim().length >= 2 && (
                    <button
                      type="button"
                      disabled={smartAiLoading}
                      onClick={() => void handleSmartSearchAskAi()}
                      className="w-full min-h-[42px] px-3 py-2.5 bg-amber-400/[0.06] text-left flex items-center gap-2 text-xs font-semibold text-amber-200"
                    >
                      <KromaMark size={16} spinning={smartAiLoading} />
                      <span className="truncate">
                        {smartAiLoading
                          ? 'Kroma consultando…'
                          : `Perguntar à Kroma: "${commandJumpQuery.trim()}"`}
                      </span>
                    </button>
                  )}
                  {smartAiResult && (
                    <div className="p-3 bg-[#101219] text-xs text-zinc-200 space-y-2">
                      <p className="leading-relaxed whitespace-pre-wrap">{smartAiResult.reply}</p>
                      <div className="flex flex-wrap gap-2 pt-0.5">
                        {smartAiResult.suggestedTournamentAction && (
                          <button
                            type="button"
                            disabled={smartActionBusy}
                            onClick={() =>
                              void handleSmartTournamentAction(
                                smartAiResult.suggestedTournamentAction!,
                              )
                            }
                            className="min-h-[36px] px-3 py-1.5 rounded-lg bg-emerald-400 text-zinc-950 font-semibold text-[11px]"
                          >
                            {smartAiResult.suggestedTournamentAction.action === 'auto_advance'
                              ? 'Auto-completar fases'
                              : smartAiResult.suggestedTournamentAction.action === 'sync_focus'
                                ? 'Sincronizar foco'
                                : 'Publicar mata-mata (%)'}
                          </button>
                        )}
                        {smartAiResult.suggestedChatAction && (
                          <button
                            type="button"
                            disabled={smartActionBusy}
                            onClick={() =>
                              void handleSmartChatAction(smartAiResult.suggestedChatAction!)
                            }
                            className={`min-h-[36px] px-3 py-1.5 rounded-lg font-semibold text-[11px] ${
                              smartAiResult.suggestedChatAction.action === 'clear'
                                ? smartConfirmClear
                                  ? 'bg-red-500 text-white'
                                  : 'border border-red-500/50 bg-red-500/15 text-red-200'
                                : 'bg-amber-400 text-zinc-950'
                            }`}
                          >
                            {smartAiResult.suggestedChatAction.action === 'clear'
                              ? smartConfirmClear
                                ? 'Confirmar limpeza'
                                : 'Limpar chat'
                              : smartAiResult.suggestedChatAction.action === 'close'
                                ? 'Fechar chat'
                                : smartAiResult.suggestedChatAction.action === 'open'
                                  ? 'Abrir chat'
                                  : smartAiResult.suggestedChatAction.action === 'lock'
                                    ? 'Travar chat'
                                    : 'Destravar chat'}
                          </button>
                        )}
                        {smartAiResult.suggestedRole && (
                          <button
                            type="button"
                            disabled={smartActionBusy}
                            onClick={() =>
                              void handleSmartCreateRole(smartAiResult.suggestedRole!)
                            }
                            className="min-h-[36px] px-3 py-1.5 rounded-lg bg-amber-400 text-zinc-950 font-semibold text-[11px]"
                          >
                            Criar cargo &ldquo;{smartAiResult.suggestedRole.name}&rdquo;
                          </button>
                        )}
                        {smartAiResult.suggestedTheme && (
                          <button
                            type="button"
                            disabled={smartActionBusy}
                            onClick={() =>
                              void handleSmartSaveTheme(smartAiResult.suggestedTheme!)
                            }
                            className="min-h-[36px] px-3 py-1.5 rounded-lg bg-amber-400 text-zinc-950 font-semibold text-[11px]"
                          >
                            Salvar tema &ldquo;{smartAiResult.suggestedTheme.name}&rdquo;
                          </button>
                        )}
                        {smartAiResult.recommendedTab && (
                          <button
                            type="button"
                            onClick={() => {
                              const tab =
                                smartAiResult.recommendedTab === 'knockout'
                                  ? 'bracket'
                                  : smartAiResult.recommendedTab === 'feedback'
                                    ? 'community'
                                    : (smartAiResult.recommendedTab as AdminTab);
                              const sub =
                                smartAiResult.recommendedSub ||
                                (smartAiResult.recommendedTab === 'feedback'
                                  ? 'feedback'
                                  : smartAiResult.recommendedTab === 'knockout'
                                    ? 'knockout'
                                    : undefined);
                              handleNavigate(tab, sub);
                              setCommandJumpOpen(false);
                            }}
                            className="min-h-[36px] px-3 py-1.5 rounded-lg border border-white/[0.15] text-zinc-100 font-medium text-[11px]"
                          >
                            Ir para aba
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setCommandJumpOpen(false);
                            handleNavigate('ai');
                          }}
                          className="min-h-[36px] px-2 text-amber-300 font-semibold underline text-[11px]"
                        >
                          Abrir chat
                        </button>
                      </div>
                    </div>
                  )}
                  {smartSearchResults.slice(0, 6).map((item) => (
                    <button
                      key={`m-${item.id}`}
                      type="button"
                      onClick={() => {
                        item.onSelect();
                        setCommandJumpOpen(false);
                        setCommandJumpQuery('');
                      }}
                      className="w-full min-h-[42px] px-3 py-2 text-left flex items-center justify-between gap-2 text-xs text-zinc-200"
                    >
                      <span className="truncate">{item.label}</span>
                      <span className="text-[11px] text-zinc-500 shrink-0">{item.area}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Server Verify Diagnostic Banner */}
            {authSession.serverVerifyError && (
              <div
                role="alert"
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl border border-amber-500/40 bg-amber-950/25 text-xs text-amber-100"
              >
                <div className="flex items-center gap-2.5 min-w-0">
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
                  className="min-h-[34px] px-3 border border-amber-500/45 rounded-lg text-amber-200 hover:bg-amber-500/15 font-medium shrink-0 transition-colors"
                >
                  Revalidar
                </button>
              </div>
            )}

            {/* Feedback Banner */}
            {feedback && (
              <div
                role="status"
                className={`flex items-center justify-between gap-3 px-4 py-3 rounded-xl border text-xs ${
                  feedback.type === 'success'
                    ? 'border-emerald-500/35 bg-emerald-950/25 text-emerald-100'
                    : 'border-red-500/35 bg-red-950/25 text-red-200'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  {feedback.type === 'success' ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  ) : (
                    <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
                  )}
                  <span className="min-w-0">{feedback.text}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setFeedback(null)}
                  className="text-zinc-400 hover:text-white shrink-0 font-medium"
                >
                  Fechar
                </button>
              </div>
            )}

            {/* First-Run Initialization Prompt */}
            {isPreviewDemo && dbConfiguredState && (
              <div className="rounded-xl border border-amber-400/35 bg-amber-400/[0.06] p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-xs font-semibold text-amber-300">
                    <Database className="w-4 h-4" />
                    <span>1º Passo · Inicializar campeonato no PostgreSQL</span>
                  </div>
                  <p className="text-sm text-zinc-200">
                    Ative os 8 grupos oficiais no banco ou importe seus dados do Firestore na aba Visão Geral.
                  </p>
                </div>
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
                  className="min-h-[42px] px-5 py-2.5 text-xs font-bold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-lg transition-colors shrink-0"
                >
                  {busyAction === 'seed-demo'
                    ? 'Ativando…'
                    : 'Ativar Campeonato (8 Grupos)'}
                </button>
              </div>
            )}

            <KromaQuotaBannerStrip onOpenHq={() => setActiveTab('kroma-hq')} />

            <motion.div
              key={activeTab}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
              className="space-y-5 min-w-0"
            >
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
              votesByContest={dashboard?.votesByContest || {}}
              auditLogs={Array.isArray(dashboard?.auditLogs) ? dashboard.auditLogs : []}
              announcements={safeAnnouncements}
              registrations={safeRegistrations}
              stats={stats}
              registrationsCount={safeRegistrations.length}
              pendingRegistrationsCount={pendingRegistrationsCount}
              preRegistrationsCount={safePreRegistrations.length}
              secretNewYearCount={secretNewYearCount}
              nowMs={nowMs}
              busyAction={busyAction}
              runAction={runAction}
              onConfigConfirmed={applyConfirmedConfig}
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
              actorEmail={authSession.user?.email || 'JP'}
              onOpenAdminNav={() => setMobileNavOpen(true)}
              smartState={adminSmart}
              pendingRegistrationsCount={pendingRegistrationsCount}
              missingVideosCount={missingVideosCount}
              inconsistencyCount={adminAlertsCount}
            />
          )}

          {activeTab === 'kroma-hq' && (
            <KromaHqView
              configDraft={configDraft}
              setConfigDraft={setConfigDraft}
              busyAction={busyAction}
              runAction={runAction}
              onNavigate={handleNavigate}
            />
          )}

          {activeTab === 'themes' && (
            <AdminThemesTab
              configDraft={configDraft}
              setConfigDraft={setConfigDraft}
              busyAction={busyAction}
              runAction={runAction}
            />
          )}

          {activeTab === 'broadcast' && (
            <AdminStageCueControl
              configDraft={configDraft}
              setConfigDraft={setConfigDraft}
              busyAction={busyAction}
              runAction={runAction}
              nowMs={nowMs}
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
            <div className="space-y-5">
              <div className="border-b border-white/[0.08] flex items-center gap-1 overflow-x-auto text-xs">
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
                      className={`relative min-h-[42px] inline-flex items-center gap-2 px-3.5 py-2 font-medium whitespace-nowrap shrink-0 transition-colors ${
                        active ? 'text-white font-semibold' : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      <Icon className={`w-3.5 h-3.5 ${active ? 'text-amber-400' : 'text-zinc-500'}`} />
                      <span>{sub.label}</span>
                      {active && (
                        <span className="absolute bottom-0 left-2 right-2 h-0.5 rounded-full bg-amber-400" />
                      )}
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
            <div className="space-y-5">
              <div className="border-b border-white/[0.08] flex items-center gap-1 overflow-x-auto text-xs">
                {(
                  [
                    {
                      id: 'roster',
                      label: `Competidores (${safeParticipants.length})`,
                      icon: Users,
                    },
                    {
                      id: 'videos',
                      label: `Edits das Oitavas (${missingVideosCount} pend.)`,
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
                      className={`relative min-h-[42px] inline-flex items-center gap-2 px-3.5 py-2 font-medium whitespace-nowrap shrink-0 transition-colors ${
                        active ? 'text-white font-semibold' : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      <Icon className={`w-3.5 h-3.5 ${active ? 'text-amber-400' : 'text-zinc-500'}`} />
                      <span>{sub.label}</span>
                      {active && (
                        <span className="absolute bottom-0 left-2 right-2 h-0.5 rounded-full bg-amber-400" />
                      )}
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
                  matchups={safeMatchups}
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
                <div className="rounded-xl border border-white/[0.07] bg-[#0c0e13] overflow-hidden text-xs">
                  <div className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/[0.07]">
                    <div>
                      <h2 className="font-display text-base font-bold text-white">
                        Banco Permanente de Canais
                      </h2>
                      <p className="text-zinc-400 mt-0.5">
                        Histórico de canais já inscritos no CAMP JP para validação de veteranos e
                        prioridade.
                      </p>
                    </div>
                    <input
                      type="search"
                      value={registrySearch}
                      onChange={(e) => setRegistrySearch(e.target.value)}
                      placeholder="Buscar canal ou @…"
                      className="w-full sm:w-64 min-h-[38px] px-3 py-1.5 bg-white/[0.04] border border-white/[0.08] focus:border-amber-400/60 focus:outline-none rounded-lg text-white placeholder:text-zinc-500"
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
            <div className="space-y-5">
              <div className="border-b border-white/[0.08] flex items-center gap-1 overflow-x-auto text-xs">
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
                      className={`relative min-h-[42px] inline-flex items-center gap-2 px-3.5 py-2 font-medium whitespace-nowrap shrink-0 transition-colors ${
                        active ? 'text-white font-semibold' : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      <Icon className={`w-3.5 h-3.5 shrink-0 ${active ? 'text-amber-400' : 'text-zinc-500'}`} />
                      <span>{sub.label}</span>
                      {sub.badge > 0 && (
                        <span className="font-mono-tabular text-[11px] font-semibold px-1.5 py-0.5 rounded-md bg-amber-400/20 text-amber-300">
                          {sub.badge}
                        </span>
                      )}
                      {active && (
                        <span className="absolute bottom-0 left-2 right-2 h-0.5 rounded-full bg-amber-400" />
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
              groups={safeGroups}
              participants={safeParticipants}
              matchups={safeMatchups}
              registrations={safeRegistrations}
              preRegistrations={safePreRegistrations}
              isPreviewDemo={isPreviewDemo}
              busyAction={busyAction}
              runAction={runAction}
              onSyncAllAvatars={handleSyncAllAvatars}
              requestedSubSection={settingsSubRequest}
              onNavigateTab={handleNavigate}
            />
          )}
            </motion.div>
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

        {/* Thumb-Friendly Mobile Bottom Navigation Bar (hidden on desktop and inside Kroma full-screen) */}
        {activeTab !== 'ai' && (
          <nav
            aria-label="Navegação rápida mobile do admin"
            className="lg:hidden fixed bottom-0 inset-x-0 z-30 border-t border-white/[0.08] bg-[#090b0f]/95 backdrop-blur-md pb-[env(safe-area-inset-bottom)]"
          >
            <div className="grid grid-cols-5">
              {(
                [
                  {
                    id: 'overview',
                    label: 'Visão',
                    icon: BarChart2,
                    active: activeTab === 'overview',
                    dot: adminCriticalCount > 0 ? 'rose' : null,
                    onClick: () => handleNavigate('overview'),
                  },
                  {
                    id: 'voting',
                    label: 'Votos',
                    icon: Vote,
                    active: activeTab === 'voting',
                    dot:
                      adminSmart.exactTies.length + adminSmart.resolvableTiebreakers.length > 0
                        ? 'amber'
                        : null,
                    onClick: () => handleNavigate('voting'),
                  },
                  {
                    id: 'bracket',
                    label: 'Chave',
                    icon: GitBranch,
                    active: activeTab === 'bracket',
                    dot: pendingAdvanceCount > 0 ? 'amber' : null,
                    onClick: () => handleNavigate('bracket'),
                  },
                  {
                    id: 'ai',
                    label: 'Kroma',
                    icon: Sparkles,
                    active: false,
                    dot: aiPendingCount > 0 ? 'amber' : null,
                    onClick: () => handleNavigate('ai'),
                  },
                  {
                    id: 'more',
                    label: 'Mais',
                    icon: Menu,
                    active:
                      mobileNavOpen ||
                      ['participants', 'community', 'settings', 'broadcast', 'themes', 'kroma-hq'].includes(
                        activeTab,
                      ),
                    dot: pendingRegistrationsCount > 0 ? 'sky' : null,
                    onClick: () => setMobileNavOpen(true),
                  },
                ] as const
              ).map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={item.onClick}
                    className={`relative min-h-[54px] flex flex-col items-center justify-center gap-0.5 px-1 transition-colors ${
                      item.active ? 'text-amber-300' : 'text-zinc-400 active:text-zinc-100'
                    }`}
                  >
                    <span className="relative inline-flex">
                      <Icon className="w-[18px] h-[18px]" />
                      {item.dot && (
                        <span
                          aria-hidden="true"
                          className={`absolute -top-0.5 -right-1 w-1.5 h-1.5 rounded-full ${
                            item.dot === 'rose'
                              ? 'bg-rose-400'
                              : item.dot === 'sky'
                                ? 'bg-sky-400'
                                : 'bg-amber-400'
                          }`}
                        />
                      )}
                    </span>
                    <span className="text-[10.5px] font-medium leading-none">{item.label}</span>
                    {item.active && (
                      <span
                        aria-hidden="true"
                        className="absolute top-0 inset-x-3 h-0.5 rounded-b-full bg-amber-400"
                      />
                    )}
                  </button>
                );
              })}
            </div>
          </nav>
        )}

        {/* Persistent In-Site Notification when Kroma Replies in Background */}
        <KromaFloatingAlert onOpenThread={() => handleNavigate('ai')} />
      </div>
    </KromaProvider>
  );
}
