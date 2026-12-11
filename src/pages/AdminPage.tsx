import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  BarChart2,
  Camera,
  CheckCircle2,
  Clock,
  Database,
  Dices,
  Download,
  Edit2,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  GitBranch,
  Layers,
  Lock,
  LogOut,
  Megaphone,
  Plus,
  RefreshCw,
  RotateCcw,
  Shield,
  Shuffle,
  Sliders,
  Sparkles,
  Trash2,
  Trophy,
  UserPlus,
  Users,
  Youtube,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AnnouncementBanner } from '../components/AnnouncementBanner';
import { CountdownTimer, resolveActiveCountdown } from '../components/CountdownTimer';
import {
  DramaticDrawStage,
  type DramaticDrawQueueItem,
} from '../components/DramaticDrawStage';
import { ParticipantAvatar } from '../components/ParticipantAvatar';
import {
  KNOCKOUT_STAGES,
  ROUND_OF_16_SEEDS,
  resolveVideoThumbnailUrl,
} from '../config/constants';
import { useRouter } from '../context/RouterContext';
import { signInAdmin, signInAdminWithRedirect, signOutAdmin } from '../services/authService';
import {
  addAdminUser,
  advanceWinnerToNextMatchup,
  applyGroupDrawAssignments,
  batchUpdateParticipantAvatars,
  bulkUpdateAllGroupsSchedule,
  bulkUpdateGroupsVotingStatus,
  bulkUpdateMatchupsScheduleByStage,
  clearVotesForContests,
  computeGroupStandings,
  computeMatchupStandings,
  deleteGroup,
  deleteParticipant,
  ensureChampionshipInitialized,
  fetchAdmins,
  fetchAllVotesForAdmin,
  initializeChampionshipInFirestore,
  initializeMatchupsInFirestore,
  populateRoundOf16FromGroups,
  publishAllGroupsAndSyncBracket,
  publishGroupResults,
  publishMatchupResults,
  removeAdminUser,
  removeExampleParticipants,
  resetParticipantsToExamples,
  saveChampionshipConfig,
  unpublishAllGroupResults,
  upsertGroup,
  upsertMatchup,
  upsertParticipant,
} from '../services/championshipService';
import {
  approveRegistrationOnly,
  approveRegistrationToGroup,
  archiveClosedRegistrationsToRegistry,
  batchAssignApprovedDrawToGroups,
  deletePreRegistration,
  deleteRegistration,
  fetchChannelRegistryForAdmin,
  fetchPreRegistrationsForAdmin,
  fetchRegistrationsForAdmin,
  pickRandomAvailableGroupId,
  rejectRegistration,
  reopenRegistrationAsPending,
  syncChannelRegistryFromCurrentData,
  toChannelRegistryKey,
  updatePreRegistrationStatus,
  updateRegistrationDetails,
} from '../services/registrationService';
import {
  lookupYouTubeMetadata,
  resolveMissingChannelAvatarsBatch,
} from '../services/youtubeLookupService';
import type {
  AdminUser,
  AuthSessionState,
  ChampionshipConfig,
  ChampionshipStatus,
  ChannelRegistryRecord,
  Group,
  KnockoutStage,
  Matchup,
  Participant,
  PartnerYouTuber,
  PreRegistrationRecord,
  PreRegistrationStatus,
  RegistrationMode,
  RegistrationRecord,
  RegistrationStatus,
  VoteRecord,
  VotingStatus,
  YouTubeLookupResult,
} from '../types/championship';
import { exportFullBracketPng, exportMatchupCardPng } from '../utils/bracketImageExporter';
import {
  formatDateTimeBR,
  isKnockoutStageUnlocked,
  resolvePreRegistrationSlots,
  resolveRegistrationMode,
  useNowTick,
} from '../utils/votingRules';

interface AdminPageProps {
  authSession: AuthSessionState;
  config: ChampionshipConfig;
  groups: Group[];
  matchups: Matchup[];
  matchupsPersisted: boolean;
  participants: Participant[];
  isPreviewDemo: boolean;
  onRefreshData: () => Promise<void>;
}

type AdminTab =
  | 'overview'
  | 'participants'
  | 'registrations'
  | 'partners'
  | 'announcements'
  | 'draw'
  | 'groups'
  | 'knockout'
  | 'voting'
  | 'settings';

function formatTimestamp(ts: unknown): string {
  if (!ts) return '—';
  if (typeof ts === 'string') {
    const ms = Date.parse(ts);
    return Number.isNaN(ms)
      ? ts
      : new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(
          new Date(ms),
        );
  }
  if (
    typeof ts === 'object' &&
    ts !== null &&
    'toDate' in ts &&
    typeof (ts as { toDate: () => Date }).toDate === 'function'
  ) {
    return new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(
      (ts as { toDate: () => Date }).toDate(),
    );
  }
  return '—';
}

function toDatetimeLocalValue(iso: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function formatAdminError(err: unknown): string {
  if (!(err instanceof Error)) return 'Falha ao executar operação administrativa.';
  const raw = err.message;
  try {
    const parsed = JSON.parse(raw) as { error?: string; path?: string };
    if (parsed?.error) {
      const msg = parsed.error.toLowerCase();
      if (msg.includes('permission') || msg.includes('insufficient')) {
        return `Permissão recusada ou campo obrigatório inválido ao gravar (${parsed.path || 'banco'}). Verifique se o grupo existe e se sua conta é administradora.`;
      }
      return `${parsed.error}${parsed.path ? ` (${parsed.path})` : ''}`;
    }
  } catch {
    // Plain error message
  }
  return raw;
}

export function AdminPage({
  authSession,
  config,
  groups,
  matchups,
  matchupsPersisted,
  participants,
  isPreviewDemo,
  onRefreshData,
}: AdminPageProps) {
  const { navigate } = useRouter();
  const [activeTab, setActiveTab] = useState<AdminTab>('participants');
  const [knockoutStageFilter, setKnockoutStageFilter] = useState<KnockoutStage>('round_of_16');
  const [votes, setVotes] = useState<VoteRecord[]>([]);
  const [admins, setAdmins] = useState<AdminUser[]>([]);
  const [loadingVotes, setLoadingVotes] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );

  // Participant Editor State
  const [searchTerm, setSearchTerm] = useState('');
  const [groupFilter, setGroupFilter] = useState<string>('all');
  const [participantViewMode, setParticipantViewMode] = useState<'grouped' | 'table'>('grouped');
  const [editingParticipant, setEditingParticipant] = useState<Participant | null>(null);
  const [isParticipantModalOpen, setIsParticipantModalOpen] = useState(false);
  const [lookupPreview, setLookupPreview] = useState<YouTubeLookupResult | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [lookupLoading, setLookupLoading] = useState(false);
  const lastLookedUpKeyRef = useRef<string>('');

  // Group Editor State
  const [editingGroup, setEditingGroup] = useState<Group | null>(null);
  const [isGroupModalOpen, setIsGroupModalOpen] = useState(false);

  // Config & Regulation Draft State
  const [configDraft, setConfigDraft] = useState<ChampionshipConfig>(config);
  useEffect(() => {
    setConfigDraft(config);
  }, [config]);

  // Batch Schedule Form for All 8 Groups
  const [batchOpensAt, setBatchOpensAt] = useState<string>(() => groups[0]?.votingOpensAt || '');
  const [batchClosesAt, setBatchClosesAt] = useState<string>(() => groups[0]?.votingClosesAt || '');
  const [batchAllowChange, setBatchAllowChange] = useState<boolean>(false);
  const [batchSyncCountdown, setBatchSyncCountdown] = useState<boolean>(true);

  useEffect(() => {
    if (groups.length > 0 && !batchOpensAt && !batchClosesAt) {
      setBatchOpensAt(groups[0].votingOpensAt || '');
      setBatchClosesAt(groups[0].votingClosesAt || '');
      setBatchAllowChange(Boolean(groups[0].allowVoteChange));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groups]);

  // Batch Schedule Form for Knockout Stages (Oitavas -> Final)
  const [koBatchStage, setKoBatchStage] = useState<KnockoutStage | 'all'>('round_of_16');
  const [koBatchOpensAt, setKoBatchOpensAt] = useState<string>('');
  const [koBatchClosesAt, setKoBatchClosesAt] = useState<string>('');
  const [koBatchAllowChange, setKoBatchAllowChange] = useState<boolean>(false);
  const [koBatchSyncCountdown, setKoBatchSyncCountdown] = useState<boolean>(true);

  useEffect(() => {
    const sample =
      koBatchStage === 'all'
        ? matchups[0]
        : matchups.find((m) => m.stage === koBatchStage);
    if (sample) {
      setKoBatchOpensAt(sample.votingOpensAt || '');
      setKoBatchClosesAt(sample.votingClosesAt || '');
      setKoBatchAllowChange(Boolean(sample.allowVoteChange));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [koBatchStage, matchups.length]);

  // 2-step confirmation for Vote Cleanup & Announcement Delete
  const nowMs = useNowTick(1000);
  const [confirmVoteResetScope, setConfirmVoteResetScope] = useState<string | null>(null);
  const [confirmDeleteAnnouncement, setConfirmDeleteAnnouncement] = useState(false);

  // Registrations Queue + New Year Pre-Registrations + Persistent Channel Registry State
  const [registrations, setRegistrations] = useState<RegistrationRecord[]>([]);
  const [preRegistrations, setPreRegistrations] = useState<PreRegistrationRecord[]>([]);
  const [channelRegistry, setChannelRegistry] = useState<ChannelRegistryRecord[]>([]);
  const [confirmArchiveOldRegs, setConfirmArchiveOldRegs] = useState(false);
  const [regSubView, setRegSubView] = useState<'current' | 'new_year'>('current');
  const [regFilter, setRegFilter] = useState<RegistrationStatus | 'approved_waiting' | 'all'>('pending');
  const [preRegPriorityFilter, setPreRegPriorityFilter] = useState<'all' | 'priority_only'>('all');
  const [regSearchTerm, setRegSearchTerm] = useState('');
  const [regBulkVerifying, setRegBulkVerifying] = useState(false);
  const [regVerifyMap, setRegVerifyMap] = useState<Record<string, YouTubeLookupResult>>({});
  const [regVerifyBusy, setRegVerifyBusy] = useState<Record<string, boolean>>({});
  const [regVerifyErr, setRegVerifyErr] = useState<Record<string, string>>({});
  const [regTargetGroupMap, setRegTargetGroupMap] = useState<Record<string, string>>({});
  const [regCustomAvatarMap, setRegCustomAvatarMap] = useState<Record<string, string>>({});
  const [editingRegId, setEditingRegId] = useState<string | null>(null);
  const [editingRegName, setEditingRegName] = useState('');
  const [editingRegChannel, setEditingRegChannel] = useState('');
  const [editingRegNotes, setEditingRegNotes] = useState('');

  // Reset to Example Placeholders Confirmation & Fair / Dramatic Group Draw State
  const [confirmResetExamples, setConfirmResetExamples] = useState(false);
  const [drawMode, setDrawMode] = useState<'real_only' | 'all'>('real_only');
  const [drawSource, setDrawSource] = useState<'participants' | 'approved_waiting'>('participants');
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
  const [exportingBracketId, setExportingBracketId] = useState<string | null>(null);

  // Partner YouTubers Form State
  const [editingPartnerId, setEditingPartnerId] = useState<string | null>(null);
  const [partnerChannelInput, setPartnerChannelInput] = useState('');
  const [partnerNameInput, setPartnerNameInput] = useState('');
  const [partnerAvatarInput, setPartnerAvatarInput] = useState('');
  const [partnerRoleInput, setPartnerRoleInput] = useState('Parceiro Oficial');
  const [partnerLookupBusy, setPartnerLookupBusy] = useState(false);
  const [partnerLookupError, setPartnerLookupError] = useState<string | null>(null);
  const partnerLastLookedUpRef = useRef<string>('');

  // Additional Admin Form State
  const [newAdminUid, setNewAdminUid] = useState('');
  const [newAdminEmail, setNewAdminEmail] = useState('');

  const loadAdminRecords = async () => {
    if (!authSession.isAdmin) return;
    setLoadingVotes(true);
    try {
      const [vList, aList, rList, preList, regDbList] = await Promise.all([
        fetchAllVotesForAdmin(),
        fetchAdmins().catch(() => []),
        fetchRegistrationsForAdmin().catch(() => []),
        fetchPreRegistrationsForAdmin().catch(() => []),
        fetchChannelRegistryForAdmin().catch(() => []),
      ]);
      setVotes(vList);
      setAdmins(aList);
      setRegistrations(rList);
      setPreRegistrations(preList);
      setChannelRegistry(regDbList);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao carregar votos e administradores.',
      });
    } finally {
      setLoadingVotes(false);
    }
  };

  useEffect(() => {
    if (authSession.ready && authSession.isAdmin) {
      void loadAdminRecords();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authSession.ready, authSession.isAdmin, isPreviewDemo]);

  const stats = useMemo(() => {
    const totalVotes = votes.length;
    const votesByGroup = new Map<string, number>();
    const votesByParticipant = new Map<string, number>();

    for (const v of votes) {
      votesByGroup.set(v.groupId, (votesByGroup.get(v.groupId) || 0) + 1);
      votesByParticipant.set(v.participantId, (votesByParticipant.get(v.participantId) || 0) + 1);
    }

    let topParticipant: { participant: Participant; votes: number } | null = null;
    for (const p of participants) {
      const c = votesByParticipant.get(p.id) || 0;
      if (!topParticipant || c > topParticipant.votes) {
        topParticipant = { participant: p, votes: c };
      }
    }

    let topGroup: { group: Group; votes: number } | null = null;
    for (const g of groups) {
      const c = votesByGroup.get(g.id) || 0;
      if (!topGroup || c > topGroup.votes) {
        topGroup = { group: g, votes: c };
      }
    }

    const maxGroupVotes = Math.max(1, ...groups.map((g) => votesByGroup.get(g.id) || 0));

    return {
      totalVotes,
      votesByGroup,
      votesByParticipant,
      topParticipant,
      topGroup,
      maxGroupVotes,
    };
  }, [votes, groups, participants]);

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

  if (!authSession.user) {
    return (
      <div className="max-w-md mx-auto px-4 pt-20">
        <div className="border border-zinc-800/80 bg-[#0b0b0e] p-8 rounded-sm space-y-6">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 text-xs text-zinc-400">
              <Lock className="w-3.5 h-3.5 text-zinc-300" />
              <span>Área restrita · CAMP JP</span>
            </div>
            <h1 className="font-display text-2xl font-bold text-white">
              Painel Administrativo
            </h1>
            <p className="text-xs text-zinc-400 leading-relaxed">
              Acesse com sua conta Google autorizada para gerenciar participantes, canais, vídeos,
              janelas de votação e publicação de resultados.
            </p>
          </div>

          {authError && (
            <div
              role="alert"
              className="border border-red-900/50 bg-red-950/20 px-3.5 py-2.5 rounded-sm text-xs text-red-200 leading-relaxed"
            >
              {authError}
            </div>
          )}

          <div className="space-y-2.5">
            <button
              type="button"
              disabled={signingIn}
              onClick={() => void handleGoogleSignIn(false)}
              className="w-full py-3 px-4 text-sm font-semibold bg-zinc-100 hover:bg-white disabled:opacity-50 text-zinc-950 rounded-sm transition-colors"
            >
              {signingIn ? 'Conectando...' : 'Entrar com Google'}
            </button>
            <button
              type="button"
              disabled={signingIn}
              onClick={() => void handleGoogleSignIn(true)}
              className="w-full py-2.5 px-4 text-xs font-medium text-zinc-400 hover:text-zinc-200 border border-zinc-800 hover:border-zinc-700 rounded-sm transition-colors"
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
        <div className="border border-zinc-800/80 bg-[#0b0b0e] p-8 rounded-sm space-y-5">
          <div className="flex items-center gap-2 text-xs text-zinc-300">
            <Shield className="w-4 h-4" />
            <span>Acesso não autorizado</span>
          </div>
          <h1 className="font-display text-2xl font-bold text-white">
            Permissão administrativa necessária
          </h1>
          <p className="text-sm text-zinc-400 leading-relaxed">
            A conta conectada (<span className="text-zinc-200">{authSession.user.email}</span>) não
            possui permissão administrativa registrada para o CAMP JP.
          </p>
          <p className="text-xs text-zinc-500 font-mono-tabular">UID: {authSession.user.uid}</p>
          <button
            type="button"
            onClick={() => void signOutAdmin()}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium text-zinc-200 border border-zinc-700 hover:border-zinc-500 rounded-sm"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sair da conta</span>
          </button>
        </div>
      </div>
    );
  }

  const runAction = async (
    key: string,
    fn: () => Promise<void>,
    successMessage: string | (() => string),
  ) => {
    setBusyAction(key);
    setFeedback(null);
    try {
      await fn();
      await onRefreshData();
      await loadAdminRecords();
      const resolvedText =
        typeof successMessage === 'function' ? successMessage() : successMessage;
      setFeedback({ type: 'success', text: resolvedText });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: formatAdminError(err),
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleSyncAllAvatars = async (scope: 'all' | 'partners' = 'all') => {
    const partnerList = configDraft.partnerYoutubers || [];
    const targetParticipants =
      scope === 'partners'
        ? []
        : participants.filter(
            (p) => !p.isDemo && (Boolean(p.channelUrl?.trim()) || Boolean(p.youtubeUrl?.trim())),
          );
    const targetPartners = partnerList.filter((partner) => Boolean(partner.channelUrl?.trim()));

    const missingCount =
      targetParticipants.filter((p) => !p.avatarUrl?.trim()).length +
      targetPartners.filter((partner) => !partner.avatarUrl?.trim()).length;
    const forceRefresh = missingCount === 0;

    const batchItems = [
      ...targetParticipants
        .filter((p) => forceRefresh || !p.avatarUrl?.trim())
        .map((p) => ({
          key: `p:${p.id}`,
          channelUrl: p.channelUrl,
          youtubeUrl: p.youtubeUrl,
        })),
      ...targetPartners
        .filter((partner) => forceRefresh || !partner.avatarUrl?.trim())
        .map((partner) => ({
          key: `partner:${partner.id}`,
          channelUrl: partner.channelUrl,
        })),
    ];

    if (batchItems.length === 0) {
      setFeedback({
        type: 'error',
        text: 'Nenhum competidor real ou parceiro possui link/arroba de canal configurado para buscar foto.',
      });
      return;
    }

    let updatedParticipantsCount = 0;
    let updatedPartnersCount = 0;

    await runAction(
      `sync-avatars-${scope}`,
      async () => {
        if (isPreviewDemo) {
          await ensureChampionshipInitialized(false);
        }
        const resolvedMap = await resolveMissingChannelAvatarsBatch(batchItems, {
          forceRefresh,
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
          if (hit.avatarUrl !== p.avatarUrl) {
            participantUpdates.push({
              id: p.id,
              avatarUrl: hit.avatarUrl,
              channelName: !p.channelName?.trim() ? hit.channelName || undefined : undefined,
              channelUrl: !p.channelUrl?.trim() ? hit.channelUrl || undefined : undefined,
            });
          }
        }
        if (participantUpdates.length > 0) {
          updatedParticipantsCount = await batchUpdateParticipantAvatars(participantUpdates);
        }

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
          await saveChampionshipConfig(nextConfig);
        }
      },
      () =>
        updatedParticipantsCount + updatedPartnersCount > 0
          ? `Sincronização concluída: ${updatedParticipantsCount} competidor(es) e ${updatedPartnersCount} parceiro(s) atualizados com foto real do YouTube.`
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
    const existingInGroup = participants.filter((p) => p.groupId === groupId);
    const usedSlots = new Set(existingInGroup.map((p) => p.slotOrder));
    let nextSlot = 1;
    while (usedSlots.has(nextSlot) && nextSlot <= 16) nextSlot += 1;
    openParticipantEditor(createEmptyParticipant(groupId, nextSlot));
  };

  const looksLikeYouTubeInput = (raw: string): boolean => {
    const val = raw.trim();
    if (!val) return false;
    if (val.startsWith('@') && val.length >= 3) return true;
    return /(?:youtube\.com|youtu\.be)\//i.test(val);
  };

  const runYouTubeLookup = async (
    targetChannelUrl: string,
    targetVideoUrl: string,
    silent = false,
  ): Promise<YouTubeLookupResult | null> => {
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
  };

  // Automatic debounced recognition whenever a YouTube channel or video URL is pasted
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

  // Automatic debounced recognition for Partner YouTuber channel links / @handles
  useEffect(() => {
    if (activeTab !== 'partners') return;
    const raw = partnerChannelInput.trim();
    if (!looksLikeYouTubeInput(raw)) return;
    if (raw === partnerLastLookedUpRef.current) return;

    const timer = window.setTimeout(() => {
      void (async () => {
        setPartnerLookupBusy(true);
        setPartnerLookupError(null);
        try {
          const normalized = raw.startsWith('@') ? `https://www.youtube.com/${raw}` : raw;
          const res = await lookupYouTubeMetadata({ channelUrl: normalized });
          partnerLastLookedUpRef.current = res.channelUrl || raw;
          if (res.channelName) {
            setPartnerNameInput((prev) => prev.trim() || res.channelName || '');
          }
          if (res.avatarUrl) {
            setPartnerAvatarInput((prev) => prev.trim() || res.avatarUrl || '');
          }
          if (res.channelUrl) {
            setPartnerChannelInput(res.channelUrl);
          }
        } catch {
          // Silent auto-lookup; admin can click "Puxar Foto e Nome" or paste URL manually
        } finally {
          setPartnerLookupBusy(false);
        }
      })();
    }, 650);

    return () => window.clearTimeout(timer);
  }, [activeTab, partnerChannelInput]);

  const secureShuffle = <T,>(items: T[]): T[] => {
    const copy = [...items];
    const buf = new Uint32Array(1);
    for (let i = copy.length - 1; i > 0; i--) {
      crypto.getRandomValues(buf);
      const j = buf[0] % (i + 1);
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  };

  const triggerFairDrawPreview = (modeOverride?: 'real_only' | 'all', switchToDrawTab = false) => {
    if (groups.length === 0 || participants.length === 0) return;
    const mode = modeOverride || drawMode;
    setDrawMode(mode);
    setIsDrawing(true);

    if (switchToDrawTab) {
      setActiveTab('draw');
    }

    const randBytes = new Uint32Array(2);
    crypto.getRandomValues(randBytes);
    const seedLabel = `CAMPJP-${randBytes[0].toString(16).slice(0, 4).toUpperCase()}-${randBytes[1].toString(16).slice(0, 4).toUpperCase()}`;

    window.setTimeout(() => {
      const orderedGroups = [...groups].sort((a, b) => a.order - b.order);
      const realEditors = participants.filter((p) => !p.isDemo);
      const exampleSlots = participants.filter((p) => p.isDemo);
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

        let exIdx = 0;
        for (const g of orderedGroups) {
          const list = buckets.get(g.id)!;
          // Example slots are reserved solely for empty groups with no real competitors yet
          if (list.length === 0) {
            while (list.length < 4 && exIdx < shuffledExamples.length) {
              list.push(shuffledExamples[exIdx++]);
            }
          }
        }
        while (exIdx < shuffledExamples.length) {
          unusedExamples.push(shuffledExamples[exIdx++].id);
        }
      } else {
        const shuffledAll = secureShuffle(participants);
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
    const approvedWaiting = registrations.filter(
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

    const orderedGroups = [...groups].sort((a, b) => a.order - b.order);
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
        const reals = participants.filter((p) => p.groupId === g.id && !p.isDemo);
        const demos = participants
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

      // Remaining example slots stay only in completely empty groups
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
      const realEditors = participants.filter((p) => !p.isDemo);
      const exampleSlots = participants.filter((p) => p.isDemo);
      const pool = drawMode === 'real_only' && realEditors.length > 0 ? realEditors : participants;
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
        let exIdx = 0;
        const shuffledExamples = secureShuffle(exampleSlots);
        for (const g of orderedGroups) {
          if ((groupSlotCounters.get(g.id) || 0) === 0) {
            while (staticBuckets[g.id].length < 4 && exIdx < shuffledExamples.length) {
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
          );
          if (dramaticReplaceDemoIds.length > 0) {
            const toRemove = participants.filter((p) => dramaticReplaceDemoIds.includes(p.id));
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
        ? pickRandomAvailableGroupId(groups, participants)
        : working.groupId;

    const isExistingParticipant = participants.some((p) => p.id === working.id);
    const exampleToReplace = !isExistingParticipant
      ? participants
          .filter((p) => p.groupId === resolvedGroupId && p.isDemo)
          .sort((a, b) => a.slotOrder - b.slotOrder)[0]
      : undefined;

    const resolvedSlotOrder =
      working.groupId === '__random__'
        ? exampleToReplace?.slotOrder ??
          participants.filter((p) => p.groupId === resolvedGroupId && !p.isDemo).length + 1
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
      groups.find((g) => g.id === resolvedGroupId)?.name || resolvedGroupId;

    await runAction(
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

    if (addNextAfterSave) {
      let nextGroupId =
        participantToSave.groupId === '__random__' ? '__random__' : normalized.groupId;
      let nextSlot = normalized.slotOrder + 1;
      if (nextGroupId !== '__random__' && nextSlot > 4) {
        const currentIdx = groups.findIndex((g) => g.id === normalized.groupId);
        if (currentIdx >= 0 && currentIdx + 1 < groups.length) {
          nextGroupId = groups[currentIdx + 1].id;
          nextSlot = 1;
        }
      }
      openParticipantEditor(createEmptyParticipant(nextGroupId, nextSlot));
    } else {
      setIsParticipantModalOpen(false);
      setEditingParticipant(null);
    }
  };

  const handleSaveParticipant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingParticipant) return;
    await saveParticipantInternal(editingParticipant, false);
  };

  const handleSaveGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingGroup) return;
    await runAction(
      'save-group',
      async () => {
        if (isPreviewDemo) {
          await ensureChampionshipInitialized(false);
        }
        await upsertGroup(editingGroup);
      },
      `${editingGroup.name} salvo e publicado no site.`,
    );
    setIsGroupModalOpen(false);
    setEditingGroup(null);
  };

  const filteredParticipants = participants.filter((p) => {
    const matchesGroup = groupFilter === 'all' || p.groupId === groupFilter;
    const term = searchTerm.trim().toLowerCase();
    const matchesSearch =
      !term ||
      p.name.toLowerCase().includes(term) ||
      (p.channelName || '').toLowerCase().includes(term) ||
      p.editTitle.toLowerCase().includes(term);
    return matchesGroup && matchesSearch;
  });

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
      className="max-w-7xl mx-auto px-4 sm:px-6 pt-8 space-y-8"
    >
      {/* Top Admin Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-zinc-800/80 pb-6">
        <div className="space-y-1">
          <p className="text-xs text-zinc-500">Administração · {authSession.user.email}</p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-white">
            Painel Administrativo — CAMP JP
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={loadingVotes || Boolean(busyAction)}
            onClick={() => void Promise.all([onRefreshData(), loadAdminRecords()])}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-zinc-300 border border-zinc-800 bg-[#0b0b0e] hover:border-zinc-600 rounded-sm"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingVotes ? 'animate-spin' : ''}`} />
            <span>Atualizar dados</span>
          </button>

          <button
            type="button"
            onClick={() => void signOutAdmin()}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-zinc-300 border border-zinc-800 bg-[#0b0b0e] hover:border-zinc-600 hover:text-white rounded-sm"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Encerrar sessão</span>
          </button>
        </div>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          role="status"
          className={`flex items-center justify-between gap-3 px-4 py-3 rounded-sm border text-xs ${
            feedback.type === 'success'
              ? 'border-zinc-700 bg-[#121216] text-zinc-100'
              : 'border-red-900/50 bg-red-950/20 text-red-200'
          }`}
        >
          <div className="flex items-center gap-2.5">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-zinc-100 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-zinc-400 hover:text-white"
          >
            Fechar
          </button>
        </div>
      )}

      {/* First-Run Firestore Initialization Prompt */}
      {isPreviewDemo && (
        <div className="border border-zinc-600 bg-[#0b0b0e] p-6 rounded-sm flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-medium text-zinc-200">
              <Database className="w-4 h-4" />
              <span>1º Passo · Ativar Campeonato no Banco de Dados</span>
            </div>
            <p className="text-sm text-zinc-100 font-medium">
              Clique no botão ao lado para ativar os 8 grupos (já abertos para votação) e liberar
              os votos públicos imediatamente.
            </p>
            <p className="text-xs text-zinc-400">
              Depois é só clicar em &quot;Editar&quot; em cada participante para trocar pelo canal e
              vídeo real do YouTube.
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
                  'Campeonato ativado! Os 8 grupos já estão abertos para votação.',
                )
              }
              className="px-5 py-3 text-xs font-semibold bg-zinc-100 hover:bg-white text-zinc-950 rounded-sm transition-colors"
            >
              {busyAction === 'seed-demo'
                ? 'Ativando...'
                : 'Ativar Campeonato Agora (8 Grupos + 32 Vagas)'}
            </button>
            <button
              type="button"
              disabled={Boolean(busyAction)}
              onClick={() =>
                void runAction(
                  'seed-empty',
                  () => initializeChampionshipInFirestore(false),
                  'Campeonato ativado com os 8 grupos vazios.',
                )
              }
              className="px-3.5 py-2.5 text-xs font-medium text-zinc-400 hover:text-white border border-zinc-800 hover:border-zinc-600 rounded-sm transition-colors"
            >
              Criar grupos vazios
            </button>
          </div>
        </div>
      )}

      {/* Always-visible Compact Live KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 border border-zinc-800/80 bg-[#0b0b0e] rounded-sm divide-y sm:divide-y-0 sm:divide-x divide-zinc-800/80 text-xs">
        <div className="p-4">
          <p className="text-zinc-500">Votos registrados</p>
          <p className="font-mono-tabular text-2xl font-semibold text-white mt-1">
            {stats.totalVotes}
          </p>
        </div>
        <div className="p-4">
          <p className="text-zinc-500">Participantes</p>
          <p className="font-mono-tabular text-2xl font-semibold text-white mt-1">
            {participants.length}
          </p>
        </div>
        <div className="p-4">
          <p className="text-zinc-500">Mais votado</p>
          <p className="text-sm font-semibold text-white mt-1 truncate">
            {stats.topParticipant && stats.topParticipant.votes > 0
              ? `${stats.topParticipant.participant.name} (${stats.topParticipant.votes})`
              : 'Sem votos ainda'}
          </p>
        </div>
        <div className="p-4">
          <p className="text-zinc-500">Grupo líder</p>
          <p className="text-sm font-semibold text-white mt-1 truncate">
            {stats.topGroup && stats.topGroup.votes > 0
              ? `${stats.topGroup.group.name} (${stats.topGroup.votes})`
              : 'Sem votos ainda'}
          </p>
        </div>
      </div>

      {/* Workspace Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <aside className="lg:col-span-3 border border-zinc-800/80 bg-[#0b0b0e] rounded-sm p-2 space-y-1">
          {[
            { id: 'participants', label: 'Participantes', icon: Users, badge: 0 },
            {
              id: 'registrations',
              label: 'Inscrições',
              icon: UserPlus,
              badge: registrations.filter((r) => r.status === 'pending').length,
            },
            {
              id: 'partners',
              label: 'Parceiros',
              icon: Youtube,
              badge: configDraft.partnerYoutubers?.length || 0,
            },
            { id: 'draw', label: 'Sorteio de Grupos', icon: Dices, badge: 0 },
            {
              id: 'announcements',
              label: 'Anúncios',
              icon: Megaphone,
              badge: config.announcement?.enabled ? 1 : 0,
            },
            { id: 'voting', label: 'Votação & Horários', icon: Shield, badge: 0 },
            { id: 'knockout', label: 'Chaveamento', icon: GitBranch, badge: 0 },
            { id: 'groups', label: 'Grupos', icon: Layers, badge: 0 },
            { id: 'overview', label: 'Relatório', icon: BarChart2, badge: 0 },
            { id: 'settings', label: 'Site, Regras & Admins', icon: Sliders, badge: 0 },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id as AdminTab)}
                className={`w-full flex items-center justify-between gap-2 px-3.5 py-2.5 text-xs font-medium rounded-sm transition-colors text-left ${
                  active
                    ? 'bg-zinc-100 text-zinc-950'
                    : 'text-zinc-400 hover:text-zinc-100 hover:bg-[#121216]'
                }`}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{tab.label}</span>
                </span>
                {tab.badge > 0 && (
                  <span
                    className={`font-mono-tabular text-[11px] px-1.5 py-0.5 rounded-sm ${
                      active ? 'bg-zinc-950 text-amber-400' : 'bg-amber-400/15 text-amber-400'
                    }`}
                  >
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </aside>

        <div className="lg:col-span-9 space-y-8 min-w-0">
          {/* TAB 1: OVERVIEW & ANALYTICS */}
          {activeTab === 'overview' && (
            <div className="space-y-8">
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 border border-zinc-800/80 bg-[#0b0b0e] rounded-sm divide-y sm:divide-y-0 sm:divide-x divide-zinc-800/80">
                <div className="p-5">
                  <p className="text-xs text-zinc-500">Total de Votos</p>
                  <p className="font-mono-tabular text-3xl font-semibold text-white mt-2">
                    {stats.totalVotes}
                  </p>
                </div>
                <div className="p-5">
                  <p className="text-xs text-zinc-500">Participantes</p>
                  <p className="font-mono-tabular text-3xl font-semibold text-white mt-2">
                    {participants.length}
                  </p>
                </div>
                <div className="p-5">
                  <p className="text-xs text-zinc-500">Participante Mais Votado</p>
                  <p className="text-sm font-semibold text-white mt-2 truncate">
                    {stats.topParticipant && stats.topParticipant.votes > 0
                      ? stats.topParticipant.participant.name
                      : 'Sem votos ainda'}
                  </p>
                  <p className="font-mono-tabular text-xs text-zinc-500 mt-0.5">
                    {stats.topParticipant ? `${stats.topParticipant.votes} votos` : '0 votos'}
                  </p>
                </div>
                <div className="p-5">
                  <p className="text-xs text-zinc-500">Grupo Líder</p>
                  <p className="text-sm font-semibold text-white mt-2 truncate">
                    {stats.topGroup && stats.topGroup.votes > 0
                      ? stats.topGroup.group.name
                      : 'Sem votos ainda'}
                  </p>
                  <p className="font-mono-tabular text-xs text-zinc-500 mt-0.5">
                    {stats.topGroup ? `${stats.topGroup.votes} votos` : '0 votos'}
                  </p>
                </div>
              </div>

              <div className="border border-zinc-800/80 bg-[#0b0b0e] rounded-sm p-6 space-y-5">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="font-display text-lg font-semibold text-white">
                      Participação por Grupo
                    </h2>
                    <p className="text-xs text-zinc-500">
                      Contagem real apurada diretamente da coleção de votos
                    </p>
                  </div>
                  <span className="font-mono-tabular text-xs text-zinc-400">
                    {groups.length} chaves
                  </span>
                </div>

                <div className="space-y-3">
                  {groups.map((g) => {
                    const count = stats.votesByGroup.get(g.id) || 0;
                    const ratio = count / stats.maxGroupVotes;
                    return (
                      <div key={g.id} className="grid grid-cols-12 items-center gap-3 text-xs">
                        <span className="col-span-3 sm:col-span-2 font-medium text-zinc-300 truncate">
                          {g.name}
                        </span>
                        <div className="col-span-7 sm:col-span-8 h-2 bg-zinc-900 rounded-sm overflow-hidden">
                          <div
                            style={{
                              transform: `scaleX(${Math.max(0.01, ratio)})`,
                              transformOrigin: 'left',
                            }}
                            className="h-full w-full bg-zinc-200 transition-transform duration-300"
                          />
                        </div>
                        <span className="col-span-2 text-right font-mono-tabular text-zinc-300">
                          {count}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="border border-zinc-800/80 bg-[#0b0b0e] rounded-sm overflow-hidden">
                <div className="px-6 py-4 border-b border-zinc-800/80 flex items-center justify-between">
                  <h2 className="font-display text-base font-semibold text-white">
                    Registro Recente de Votações
                  </h2>
                  <span className="font-mono-tabular text-xs text-zinc-500">
                    Últimos {Math.min(15, votes.length)} registros
                  </span>
                </div>
                {votes.length === 0 ? (
                  <div className="p-8 text-center text-xs text-zinc-500">
                    Nenhum voto registrado no banco até o momento.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-zinc-800/80 text-zinc-500 bg-[#08080a]">
                        <tr>
                          <th className="px-5 py-3 font-medium">Grupo</th>
                          <th className="px-5 py-3 font-medium">Participante</th>
                          <th className="px-5 py-3 font-medium">Identificador</th>
                          <th className="px-5 py-3 font-medium text-right">Data / Hora</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-800/70">
                        {votes.slice(0, 15).map((v) => {
                          const part = participants.find((p) => p.id === v.participantId);
                          const grp = groups.find((g) => g.id === v.groupId);
                          return (
                            <tr key={v.id} className="hover:bg-[#121216]">
                              <td className="px-5 py-3 text-zinc-200">{grp?.name || v.groupId}</td>
                              <td className="px-5 py-3 text-zinc-200">
                                {part?.name || v.participantId}
                              </td>
                              <td className="px-5 py-3 font-mono-tabular text-zinc-500">
                                {v.voterId.slice(0, 12)}…
                              </td>
                              <td className="px-5 py-3 font-mono-tabular text-zinc-400 text-right">
                                {formatTimestamp(v.updatedAt || v.createdAt)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 2: PARTICIPANTS & CHANNELS CRUD (FAST GROUP-BY-GROUP + TABLE VIEW) */}
          {activeTab === 'participants' && (
            <div className="space-y-6">
              <div className="border border-zinc-800/80 bg-[#0b0b0e] px-4 py-3 rounded-sm flex flex-wrap items-center justify-between gap-3 text-xs text-zinc-400">
                <span>
                  Toda edição salva aqui atualiza o banco oficial e fica publicada ao vivo para todos
                  os visitantes.
                </span>
                <button
                  type="button"
                  onClick={() => navigate('/grupos')}
                  className="inline-flex items-center gap-1.5 text-zinc-200 hover:text-white"
                >
                  <span>Ver página pública de grupos</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="flex flex-wrap items-center gap-3 flex-1">
                  <input
                    type="search"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="Buscar editor, canal ou título..."
                    className="w-full sm:w-64 px-3.5 py-2 text-xs bg-[#0b0b0e] border border-zinc-800 rounded-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-zinc-600"
                  />
                  <select
                    value={groupFilter}
                    onChange={(e) => setGroupFilter(e.target.value)}
                    aria-label="Filtrar por grupo"
                    className="px-3.5 py-2 text-xs bg-[#0b0b0e] border border-zinc-800 rounded-sm text-zinc-200 focus:outline-none focus:border-zinc-600"
                  >
                    <option value="all">Todos os grupos</option>
                    {groups.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name}
                      </option>
                    ))}
                  </select>

                  <div className="inline-flex items-center p-0.5 border border-zinc-800 bg-[#0b0b0e] rounded-sm text-xs">
                    <button
                      type="button"
                      onClick={() => setParticipantViewMode('grouped')}
                      className={`px-3 py-1.5 rounded-sm transition-colors ${
                        participantViewMode === 'grouped'
                          ? 'bg-zinc-100 text-zinc-950 font-medium'
                          : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      Por Grupo
                    </button>
                    <button
                      type="button"
                      onClick={() => setParticipantViewMode('table')}
                      className={`px-3 py-1.5 rounded-sm transition-colors ${
                        participantViewMode === 'table'
                          ? 'bg-zinc-100 text-zinc-950 font-medium'
                          : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      Lista Geral
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                  <button
                    type="button"
                    disabled={isDrawing || Boolean(busyAction)}
                    onClick={() => void handleSyncAllAvatars('all')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-zinc-700 hover:border-amber-400/60 bg-[#121216] text-zinc-100 rounded-sm whitespace-nowrap transition-colors disabled:opacity-45"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${busyAction === 'sync-avatars-all' ? 'animate-spin text-amber-400' : 'text-amber-400'}`}
                    />
                    <span>
                      {busyAction === 'sync-avatars-all'
                        ? 'Buscando fotos...'
                        : 'Atualizar Fotos Reais'}
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={isDrawing || Boolean(busyAction) || participants.length === 0}
                    onClick={() => triggerFairDrawPreview('real_only', true)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-amber-400 hover:bg-amber-300 disabled:opacity-45 text-zinc-950 rounded-sm whitespace-nowrap transition-colors"
                  >
                    <Shuffle className="w-3.5 h-3.5" />
                    <span>Sortear Todos (A–H)</span>
                  </button>

                  {participants.some((p) => p.isDemo) && participants.some((p) => !p.isDemo) && (
                    <button
                      type="button"
                      disabled={Boolean(busyAction)}
                      onClick={() =>
                        void runAction(
                          'clear-examples',
                          async () => {
                            if (isPreviewDemo) {
                              await ensureChampionshipInitialized(false);
                            }
                            await removeExampleParticipants(participants);
                          },
                          'Espaços de exemplo removidos. Apenas competidores reais permaneceram nos grupos.',
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-zinc-300 border border-zinc-800 hover:border-zinc-600 hover:text-white rounded-sm whitespace-nowrap transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Limpar Exemplos ({participants.filter((p) => p.isDemo).length})</span>
                    </button>
                  )}

                  {confirmResetExamples ? (
                    <div className="inline-flex items-center gap-1.5 border border-red-900/60 bg-red-950/20 px-2.5 py-1 rounded-sm">
                      <button
                        type="button"
                        disabled={Boolean(busyAction)}
                        onClick={() => {
                          setConfirmResetExamples(false);
                          void runAction(
                            'reset-examples',
                            async () => {
                              if (isPreviewDemo) {
                                await ensureChampionshipInitialized(false);
                              }
                              await resetParticipantsToExamples(groups);
                            },
                            'Todos os grupos foram restaurados com os espaços de exemplo (Exemplo A1–H4) para grupos vazios.',
                          );
                        }}
                        className="px-2.5 py-1 text-xs font-semibold bg-red-500 hover:bg-red-400 text-white rounded-sm disabled:opacity-40"
                      >
                        {busyAction === 'reset-examples'
                          ? 'Restaurando...'
                          : 'Confirmar Reset (Exemplos)'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmResetExamples(false)}
                        className="px-2 py-1 text-xs text-zinc-400 hover:text-white"
                      >
                        Cancelar
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={Boolean(busyAction)}
                      onClick={() => setConfirmResetExamples(true)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-zinc-300 border border-zinc-800 hover:border-red-800/70 hover:text-red-300 rounded-sm whitespace-nowrap transition-colors"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Restaurar Exemplos</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() =>
                      openNewParticipantForGroup(groupFilter !== 'all' ? groupFilter : groups[0]?.id || 'a')
                    }
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-zinc-100 hover:bg-white text-zinc-950 rounded-sm whitespace-nowrap shrink-0"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Adicionar Participante</span>
                  </button>
                </div>
              </div>

              {searchTerm.toLowerCase().includes('jpedits') && (
                <div className="border border-zinc-700/80 bg-[#121216] px-4 py-2.5 rounded-sm text-xs text-zinc-300 font-mono-tabular">
                  @JPEdits00 · Sequência master ativa — boa curadoria nesta edição do CAMP JP.
                </div>
              )}

              {participantViewMode === 'grouped' ? (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                  {groups
                    .filter((g) => groupFilter === 'all' || g.id === groupFilter)
                    .map((g) => {
                      const groupMembers = filteredParticipants
                        .filter((p) => p.groupId === g.id)
                        .sort((a, b) => a.slotOrder - b.slotOrder);
                      return (
                        <div
                          key={g.id}
                          className="border border-zinc-800/80 bg-[#0b0b0e] rounded-sm p-5 space-y-4"
                        >
                          <div className="flex items-center justify-between gap-3 border-b border-zinc-800/80 pb-3">
                            <div>
                              <h3 className="font-display text-base font-semibold text-white">
                                {g.name}
                              </h3>
                              <p className="text-[11px] font-mono-tabular text-zinc-500">
                                {groupMembers.length} participante{groupMembers.length === 1 ? '' : 's'}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => openNewParticipantForGroup(g.id)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-zinc-200 border border-zinc-700 hover:border-zinc-500 rounded-sm transition-colors"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              <span>Adicionar no {g.letter}</span>
                            </button>
                          </div>

                          <div className="space-y-2">
                            {groupMembers.map((p) => {
                              const vCount = stats.votesByParticipant.get(p.id) || 0;
                              return (
                                <div
                                  key={p.id}
                                  className="flex items-center justify-between gap-3 px-3 py-2.5 bg-[#121216] border border-zinc-800/70 rounded-sm text-xs"
                                >
                                  <div className="flex items-center gap-2.5 min-w-0">
                                    <ParticipantAvatar
                                      name={p.name}
                                      channelName={p.channelName}
                                      avatarUrl={p.avatarUrl}
                                      channelUrl={p.channelUrl}
                                      youtubeUrl={p.youtubeUrl}
                                      sizeClass="w-8 h-8"
                                    />
                                    <div className="min-w-0">
                                      <p className="font-medium text-zinc-100 truncate">
                                        #{p.slotOrder} · {p.name}
                                        {p.isDemo && (
                                          <span className="ml-2 text-[10px] font-mono-tabular text-zinc-500 border border-zinc-800 px-1.5 py-0.5 rounded-sm">
                                            Exemplo
                                          </span>
                                        )}
                                      </p>
                                      <p className="text-[11px] text-zinc-500 truncate">
                                        {p.channelName || 'Canal não informado'} ·{' '}
                                        {p.isDemo
                                          ? 'Espaço de exemplo'
                                          : p.youtubeUrl
                                            ? 'Com vídeo'
                                            : 'Canal confirmado'}{' '}
                                        · {vCount} votos
                                      </p>
                                    </div>
                                  </div>

                                  <div className="flex items-center gap-1.5 shrink-0">
                                    <button
                                      type="button"
                                      onClick={() => openParticipantEditor(p)}
                                      className="px-2.5 py-1 text-xs font-medium bg-zinc-100 hover:bg-white text-zinc-950 rounded-sm"
                                    >
                                      Editar
                                    </button>
                                    <button
                                      type="button"
                                      disabled={isPreviewDemo || Boolean(busyAction)}
                                      onClick={() =>
                                        void runAction(
                                          `del-${p.id}`,
                                          () => deleteParticipant(p.id),
                                          `Participante "${p.name}" removido.`,
                                        )
                                      }
                                      aria-label={`Remover ${p.name}`}
                                      className="p-1.5 text-zinc-400 hover:text-red-400 border border-zinc-800 rounded-sm disabled:opacity-40"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                </div>
                              );
                            })}
                            {groupMembers.length === 0 && (
                              <p className="text-xs text-zinc-500 py-4 text-center">
                                Nenhum participante listado neste grupo.
                              </p>
                            )}
                          </div>
                        </div>
                      );
                    })}
                </div>
              ) : (
                <div className="border border-zinc-800/80 bg-[#0b0b0e] rounded-sm overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-zinc-800/80 text-zinc-500 bg-[#08080a]">
                        <tr>
                          <th className="px-5 py-3 font-medium">Editor & Canal</th>
                          <th className="px-5 py-3 font-medium">Grupo</th>
                          <th className="px-5 py-3 font-medium">Edição</th>
                          <th className="px-5 py-3 font-medium">Mídia</th>
                          <th className="px-5 py-3 font-medium text-right">Votos</th>
                          <th className="px-5 py-3 font-medium text-right">Ações</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-800/70">
                        {filteredParticipants.map((p) => {
                          const grp = groups.find((g) => g.id === p.groupId);
                          const vCount = stats.votesByParticipant.get(p.id) || 0;
                          const hasThumb = Boolean(resolveVideoThumbnailUrl(p));
                          return (
                            <tr key={p.id} className="hover:bg-[#121216]">
                              <td className="px-5 py-3">
                                <div className="flex items-center gap-3">
                                  <ParticipantAvatar
                                    name={p.name}
                                    channelName={p.channelName}
                                    avatarUrl={p.avatarUrl}
                                    channelUrl={p.channelUrl}
                                    youtubeUrl={p.youtubeUrl}
                                    sizeClass="w-8 h-8"
                                  />
                                  <div className="min-w-0">
                                    <p className="font-medium text-zinc-100 truncate">{p.name}</p>
                                    <p className="text-[11px] text-zinc-500 truncate">
                                      {p.channelName || 'Sem canal'} · #{p.slotOrder}
                                      {p.isDemo ? ' · Exemplo (grupo vazio)' : ''}
                                    </p>
                                  </div>
                                </div>
                              </td>
                              <td className="px-5 py-3 text-zinc-300">{grp?.name || p.groupId}</td>
                              <td className="px-5 py-3 text-zinc-300 max-w-[180px] truncate">
                                {p.editTitle}
                              </td>
                              <td className="px-5 py-3 text-zinc-400 whitespace-nowrap">
                                {p.youtubeUrl ? (hasThumb ? 'Vídeo + Thumb' : 'Vídeo') : 'Pendente'}
                              </td>
                              <td className="px-5 py-3 font-mono-tabular text-zinc-200 text-right">
                                {vCount}
                              </td>
                              <td className="px-5 py-3 text-right">
                                <div className="inline-flex items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => openParticipantEditor(p)}
                                    className="px-2.5 py-1 text-xs text-zinc-200 border border-zinc-700 hover:border-zinc-500 rounded-sm"
                                  >
                                    Editar
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isPreviewDemo || Boolean(busyAction)}
                                    onClick={() => {
                                      void runAction(
                                        `del-${p.id}`,
                                        () => deleteParticipant(p.id),
                                        `Participante "${p.name}" removido.`,
                                      );
                                    }}
                                    aria-label={`Remover ${p.name}`}
                                    className="p-1.5 text-zinc-400 hover:text-red-400 border border-zinc-800 rounded-sm disabled:opacity-40"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                        {filteredParticipants.length === 0 && (
                          <tr>
                            <td colSpan={6} className="px-5 py-10 text-center text-zinc-500">
                              Nenhum participante encontrado com esses filtros.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 2B: PUBLIC REGISTRATIONS, SPLIT APPROVAL & NEW YEAR PRE-REGISTRATION */}
          {activeTab === 'registrations' && (() => {
            const approvedWaitingCount = registrations.filter(
              (r) => r.status === 'approved' && !r.assignedGroupId,
            ).length;
            const pendingCount = registrations.filter((r) => r.status === 'pending').length;
            const effectiveRegMode = resolveRegistrationMode(configDraft, nowMs);
            const preRegSlots = resolvePreRegistrationSlots(configDraft);

            // Cross-check pre-registrations against persisted channelRegistry + current participants + approved editors
            const existingKeys = new Set<string>();
            const existingHandles = new Set<string>();
            const existingNames = new Set<string>();

            channelRegistry.forEach((rec) => {
              if (rec.hasCompeted) {
                existingKeys.add(rec.channelKey);
                if (rec.channelHandle) existingHandles.add(rec.channelHandle.trim().toLowerCase());
                if (rec.channelUrl) existingHandles.add(rec.channelUrl.trim().toLowerCase());
              }
            });

            participants
              .filter((p) => !p.isDemo)
              .forEach((p) => {
                if (p.name) existingNames.add(p.name.trim().toLowerCase());
                if (p.channelName) existingNames.add(p.channelName.trim().toLowerCase());
                if (p.channelUrl) {
                  existingHandles.add(p.channelUrl.trim().toLowerCase());
                  existingKeys.add(toChannelRegistryKey(p.channelUrl));
                }
              });
            registrations
              .filter((r) => r.status === 'approved')
              .forEach((r) => {
                if (r.name) existingNames.add(r.name.trim().toLowerCase());
                if (r.channelHandle) existingHandles.add(r.channelHandle.trim().toLowerCase());
                if (r.channelUrl) {
                  existingHandles.add(r.channelUrl.trim().toLowerCase());
                  existingKeys.add(toChannelRegistryKey(r.channelUrl));
                }
              });

            const checkAlreadyParticipated = (pre: PreRegistrationRecord): boolean => {
              const nm = pre.name.trim().toLowerCase();
              const hd = pre.channelHandle.trim().toLowerCase();
              const ur = pre.channelUrl.trim().toLowerCase();
              const key = toChannelRegistryKey(pre.channelUrl || pre.channelHandle);
              return (
                existingKeys.has(key) ||
                existingNames.has(nm) ||
                existingHandles.has(hd) ||
                existingHandles.has(ur)
              );
            };

            const setPresetReopenNewYear = () => {
              const now = new Date();
              const year = now.getMonth() === 11 && now.getDate() > 28 ? now.getFullYear() + 1 : now.getFullYear();
              const target = new Date(year, 11, 28, 19, 0, 0);
              const targetIso = target.getTime() > Date.now() ? target.toISOString() : new Date(Date.now() + 7 * 86400000).toISOString();
              setConfigDraft({ ...configDraft, registrationOpensAt: targetIso });
            };

            return (
              <div className="space-y-6">
                {/* Header & Toggles Bar */}
                <div className="border border-zinc-800/90 bg-[#0b0b0e] p-5 rounded-sm space-y-5">
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    <div className="space-y-1">
                      <h2 className="font-display text-lg font-semibold text-white">
                        Inscrições & Pré-Inscrição de Ano Novo
                      </h2>
                      <p className="text-xs text-zinc-400">
                        Finalize ou agende a reabertura da edição atual, controle o limite de vagas
                        da pré-inscrição e mantenha o histórico de canais salvo no banco.
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                      <div
                        role="group"
                        aria-label="Status das inscrições atuais"
                        className="inline-flex items-center p-0.5 border border-zinc-800 bg-[#050506] rounded-sm"
                      >
                        {(
                          [
                            { id: 'open', label: 'Abertas' },
                            { id: 'paused', label: 'Pausadas' },
                            { id: 'finished', label: 'Finalizadas' },
                          ] as Array<{ id: RegistrationMode; label: string }>
                        ).map((opt) => {
                          const active = effectiveRegMode === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              disabled={Boolean(busyAction)}
                              onClick={() => {
                                const shouldClearPastSchedule =
                                  opt.id !== 'open' &&
                                  Boolean(configDraft.registrationOpensAt) &&
                                  Date.parse(configDraft.registrationOpensAt || '') <= Date.now();
                                const nextOpensAt =
                                  opt.id === 'open' || shouldClearPastSchedule
                                    ? ''
                                    : configDraft.registrationOpensAt || '';
                                const nextConfig: ChampionshipConfig = {
                                  ...configDraft,
                                  registrationStatus: opt.id,
                                  registrationOpen: opt.id === 'open',
                                  registrationOpensAt: nextOpensAt,
                                  registrationOpensAtMs: nextOpensAt ? Date.parse(nextOpensAt) || 0 : 0,
                                };
                                setConfigDraft(nextConfig);
                                void runAction(
                                  `set-reg-mode-${opt.id}`,
                                  async () => {
                                    if (isPreviewDemo) await ensureChampionshipInitialized(false);
                                    await saveChampionshipConfig(nextConfig);
                                  },
                                  opt.id === 'open'
                                    ? 'Inscrições da edição atual ABERTAS no site.'
                                    : opt.id === 'paused'
                                      ? 'Inscrições da edição atual PAUSADAS temporariamente.'
                                      : 'Inscrições da edição atual FINALIZADAS com sucesso!',
                                );
                              }}
                              className={`px-3 py-1.5 text-xs font-semibold rounded-sm transition-colors whitespace-nowrap ${
                                active
                                  ? opt.id === 'open'
                                    ? 'bg-emerald-400 text-zinc-950'
                                    : opt.id === 'paused'
                                      ? 'bg-amber-400 text-zinc-950'
                                      : 'bg-zinc-200 text-zinc-950'
                                  : 'text-zinc-400 hover:text-white'
                              }`}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>

                      <button
                        type="button"
                        disabled={Boolean(busyAction)}
                        onClick={() => {
                          const nextPreOpen = !configDraft.preRegistrationOpen;
                          const nextLimit =
                            nextPreOpen && preRegSlots.isFull && preRegSlots.limit > 0
                              ? preRegSlots.count + 5
                              : Number(configDraft.preRegistrationLimit) || 0;
                          const nextConfig: ChampionshipConfig = {
                            ...configDraft,
                            preRegistrationOpen: nextPreOpen,
                            preRegistrationLimit: nextLimit,
                          };
                          setConfigDraft(nextConfig);
                          void runAction(
                            'toggle-prereg-open',
                            async () => {
                              if (isPreviewDemo) await ensureChampionshipInitialized(false);
                              await saveChampionshipConfig(nextConfig);
                            },
                            nextPreOpen
                              ? preRegSlots.isFull && preRegSlots.limit > 0
                                ? `Pré-Inscrição REABERTA com +5 vagas (novo limite: ${nextLimit}).`
                                : 'Pré-Inscrição de Ano Novo ABERTA para o público!'
                              : 'Pré-Inscrição de Ano Novo fechada/pausada.',
                          );
                        }}
                        className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-sm border transition-colors whitespace-nowrap ${
                          preRegSlots.open
                            ? 'bg-amber-400/20 border-amber-400 text-amber-300 hover:bg-amber-400/30'
                            : preRegSlots.isFull
                              ? 'bg-red-950/30 border-red-800 text-red-300 hover:border-amber-400'
                              : 'bg-zinc-900 border-zinc-700 text-zinc-300 hover:border-amber-400/50'
                        }`}
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>
                          {preRegSlots.open
                            ? 'Pré-Inscrição: Aberta'
                            : preRegSlots.isFull
                              ? 'Pré-Inscrição: Lotada (Reabrir)'
                              : 'Pré-Inscrição: Fechada'}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => navigate('/inscricao')}
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs text-zinc-300 border border-zinc-800 hover:border-zinc-600 rounded-sm whitespace-nowrap"
                      >
                        <span>Ver /inscricao</span>
                        <ExternalLink className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Scheduled Reopen & Channel Registry Database Row */}
                  <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 pt-3 border-t border-zinc-800/80 text-xs">
                    <div className="xl:col-span-7 border border-zinc-800/80 bg-[#08080a] p-3.5 rounded-sm space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-medium text-zinc-200 flex items-center gap-1.5">
                          <Clock className="w-3.5 h-3.5 text-amber-400" />
                          <span>Agendar Reabertura Automática (Nova Edição / Ano Novo)</span>
                        </span>
                        {configDraft.registrationOpensAt && (
                          <span className="font-mono-tabular text-[11px] text-amber-300">
                            Programada: {formatDateTimeBR(configDraft.registrationOpensAt)}
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="datetime-local"
                          aria-label="Data de reabertura automática das inscrições"
                          value={toDatetimeLocalValue(configDraft.registrationOpensAt || '')}
                          onChange={(e) =>
                            setConfigDraft({
                              ...configDraft,
                              registrationOpensAt: e.target.value
                                ? new Date(e.target.value).toISOString()
                                : '',
                            })
                          }
                          className="px-3 py-1.5 bg-[#121216] border border-zinc-800 rounded-sm text-white text-xs"
                        />

                        <button
                          type="button"
                          onClick={setPresetReopenNewYear}
                          className="px-2.5 py-1.5 border border-zinc-800 hover:border-zinc-600 text-zinc-300 rounded-sm"
                        >
                          Sugerir Fim de Ano
                        </button>

                        {configDraft.registrationOpensAt && (
                          <button
                            type="button"
                            onClick={() =>
                              setConfigDraft({
                                ...configDraft,
                                registrationOpensAt: '',
                                registrationOpensAtMs: 0,
                              })
                            }
                            className="px-2.5 py-1.5 text-zinc-400 hover:text-white border border-zinc-800 rounded-sm"
                          >
                            Limpar
                          </button>
                        )}

                        <button
                          type="button"
                          disabled={Boolean(busyAction)}
                          onClick={() =>
                            void runAction(
                              'save-reg-schedule',
                              async () => {
                                if (isPreviewDemo) await ensureChampionshipInitialized(false);
                                await saveChampionshipConfig(configDraft);
                              },
                              configDraft.registrationOpensAt
                                ? `Reabertura programada para ${formatDateTimeBR(configDraft.registrationOpensAt)}!`
                                : 'Agendamento de reabertura limpo e salvo.',
                            )
                          }
                          className="px-3.5 py-1.5 font-semibold bg-zinc-100 hover:bg-white text-zinc-950 rounded-sm"
                        >
                          Salvar Agendamento
                        </button>
                      </div>
                    </div>

                    <div className="xl:col-span-5 border border-zinc-800/80 bg-[#08080a] p-3.5 rounded-sm flex flex-col justify-between gap-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-zinc-200 flex items-center gap-1.5">
                          <Database className="w-3.5 h-3.5 text-emerald-400" />
                          <span>Banco Permanente de Canais</span>
                        </span>
                        <span className="font-mono-tabular text-[11px] text-emerald-300">
                          {channelRegistry.length} canais salvos
                        </span>
                      </div>
                      <p className="text-[11px] text-zinc-500 leading-relaxed">
                        Guarda todo canal que já se inscreveu ou competiu, garantindo detecção de
                        prioridade mesmo após limpar a fila de edições anteriores.
                      </p>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={Boolean(busyAction)}
                          onClick={() =>
                            void runAction(
                              'sync-channel-registry',
                              async () => {
                                if (isPreviewDemo) await ensureChampionshipInitialized(false);
                                await syncChannelRegistryFromCurrentData({
                                  participants,
                                  registrations,
                                  preRegistrations,
                                  edition: config.edition,
                                });
                              },
                              'Todos os participantes, inscritos e pré-inscritos atuais foram gravados no Banco Permanente de Canais!',
                            )
                          }
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 font-semibold bg-emerald-400/15 hover:bg-emerald-400/25 text-emerald-200 border border-emerald-500/40 rounded-sm"
                        >
                          <Database className="w-3.5 h-3.5" />
                          <span>Sincronizar Canais no Banco</span>
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Inline feedback inside Registrations tab so admin sees save confirmation immediately */}
                  {feedback && (
                    <div
                      role="status"
                      className={`flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-sm border text-xs ${
                        feedback.type === 'success'
                          ? 'border-emerald-700/60 bg-emerald-950/20 text-emerald-200'
                          : 'border-red-900/50 bg-red-950/20 text-red-200'
                      }`}
                    >
                      <span>{feedback.text}</span>
                      <button
                        type="button"
                        onClick={() => setFeedback(null)}
                        className="text-zinc-400 hover:text-white shrink-0"
                      >
                        OK
                      </button>
                    </div>
                  )}

                  {/* Sub-Switcher: Current Edition vs New Year Pre-Registration */}
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-zinc-800/80">
                    <div className="inline-flex flex-wrap items-center gap-1.5 p-1 border border-zinc-800 bg-[#08080a] rounded-sm text-xs">
                      <button
                        type="button"
                        onClick={() => setRegSubView('current')}
                        className={`px-3.5 py-1.5 rounded-sm font-semibold transition-colors whitespace-nowrap ${
                          regSubView === 'current'
                            ? 'bg-zinc-100 text-zinc-950'
                            : 'text-zinc-400 hover:text-white'
                        }`}
                      >
                        Edição Atual ({registrations.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setRegSubView('new_year')}
                        className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-sm font-semibold transition-colors whitespace-nowrap ${
                          regSubView === 'new_year'
                            ? 'bg-amber-400 text-zinc-950'
                            : 'text-amber-300/80 hover:text-amber-200'
                        }`}
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>
                          Pré-Inscrição · Ano Novo (
                          {preRegSlots.limit > 0
                            ? `${preRegSlots.count}/${preRegSlots.limit}`
                            : preRegistrations.length}
                          )
                        </span>
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {approvedWaitingCount > 0 && regSubView === 'current' && (
                        <button
                          type="button"
                          onClick={() => openDramaticDrawStage('approved_waiting')}
                          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-sm whitespace-nowrap"
                        >
                          <Dices className="w-3.5 h-3.5" />
                          <span>
                            Sortear {approvedWaitingCount} Aprovado
                            {approvedWaitingCount > 1 ? 's' : ''} no Palco ao Vivo →
                          </span>
                        </button>
                      )}

                      {registrations.length > 0 &&
                        regSubView === 'current' &&
                        (confirmArchiveOldRegs ? (
                          <div className="inline-flex items-center gap-1.5 border border-amber-500/60 bg-amber-950/20 px-2.5 py-1 rounded-sm text-xs">
                            <button
                              type="button"
                              disabled={Boolean(busyAction)}
                              onClick={() => {
                                setConfirmArchiveOldRegs(false);
                                void runAction(
                                  'archive-old-regs',
                                  async () => {
                                    await archiveClosedRegistrationsToRegistry({
                                      registrations,
                                      edition: config.edition,
                                    });
                                  },
                                  'Fila da edição antiga limpa! Todos os canais ficaram salvos no Banco Permanente.',
                                );
                              }}
                              className="px-2.5 py-1 font-semibold bg-amber-400 text-zinc-950 rounded-sm"
                            >
                              Confirmar Limpeza ({registrations.length})
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmArchiveOldRegs(false)}
                              className="px-2 py-1 text-zinc-400 hover:text-white"
                            >
                              Cancelar
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={Boolean(busyAction)}
                            onClick={() => setConfirmArchiveOldRegs(true)}
                            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs text-zinc-300 border border-zinc-800 hover:border-amber-400/50 rounded-sm whitespace-nowrap"
                          >
                            <Database className="w-3.5 h-3.5 text-zinc-400" />
                            <span>Arquivar & Limpar Fila Passada</span>
                          </button>
                        ))}
                    </div>
                  </div>
                </div>

                {regSubView === 'current' ? (
                  <>
                    {/* Filter Strip + Search + Bulk Verify */}
                    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                      <div className="inline-flex flex-wrap items-center gap-1 p-1 border border-zinc-800 bg-[#0b0b0e] rounded-sm text-xs">
                        {(
                          [
                            ['pending', `Pendentes (${pendingCount})`],
                            ['approved_waiting', `Aprovados s/ Grupo (${approvedWaitingCount})`],
                            [
                              'approved',
                              `Aprovados (${registrations.filter((r) => r.status === 'approved').length})`,
                            ],
                            [
                              'rejected',
                              `Recusados (${registrations.filter((r) => r.status === 'rejected').length})`,
                            ],
                            ['all', `Todos (${registrations.length})`],
                          ] as const
                        ).map(([st, lbl]) => (
                          <button
                            key={st}
                            type="button"
                            onClick={() => setRegFilter(st)}
                            className={`px-3.5 py-1.5 rounded-sm font-medium transition-colors whitespace-nowrap ${
                              regFilter === st
                                ? 'bg-zinc-100 text-zinc-950'
                                : 'text-zinc-400 hover:text-white'
                            }`}
                          >
                            {lbl}
                          </button>
                        ))}
                      </div>

                      <div className="flex flex-wrap items-center gap-2.5 text-xs">
                        <input
                          type="search"
                          value={regSearchTerm}
                          onChange={(e) => setRegSearchTerm(e.target.value)}
                          placeholder="Buscar inscrito por nome, @ ou estilo..."
                          className="w-full sm:w-64 px-3.5 py-2 bg-[#0b0b0e] border border-zinc-800 rounded-sm text-white focus:border-zinc-500"
                        />

                        {registrations.some((r) => r.status === 'pending') && (
                          <button
                            type="button"
                            disabled={regBulkVerifying}
                            onClick={() => {
                              const pendingList = registrations.filter(
                                (r) => r.status === 'pending' && !regVerifyMap[r.id],
                              );
                              if (pendingList.length === 0) {
                                setFeedback({
                                  type: 'success',
                                  text: 'Todos os canais pendentes já foram verificados nesta sessão.',
                                });
                                return;
                              }
                              void (async () => {
                                setRegBulkVerifying(true);
                                let okCount = 0;
                                for (const r of pendingList) {
                                  setRegVerifyBusy((prev) => ({ ...prev, [r.id]: true }));
                                  try {
                                    const meta = await lookupYouTubeMetadata({
                                      channelUrl: r.channelUrl,
                                    });
                                    setRegVerifyMap((prev) => ({ ...prev, [r.id]: meta }));
                                    const verifiedAvatar = meta.avatarUrl;
                                    if (verifiedAvatar) {
                                      setRegCustomAvatarMap((prev) =>
                                        prev[r.id] ? prev : { ...prev, [r.id]: verifiedAvatar },
                                      );
                                    }
                                    okCount += 1;
                                  } catch (err) {
                                    setRegVerifyErr((prev) => ({
                                      ...prev,
                                      [r.id]:
                                        err instanceof Error
                                          ? err.message
                                          : 'Não foi possível validar este canal.',
                                    }));
                                  } finally {
                                    setRegVerifyBusy((prev) => ({ ...prev, [r.id]: false }));
                                  }
                                }
                                setRegBulkVerifying(false);
                                setFeedback({
                                  type: 'success',
                                  text: `Verificação em lote concluída: ${okCount}/${pendingList.length} canais reconhecidos no YouTube.`,
                                });
                              })();
                            }}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-zinc-700 hover:border-amber-400/60 bg-[#121216] text-zinc-100 rounded-sm disabled:opacity-45 whitespace-nowrap"
                          >
                            <RefreshCw
                              className={`w-3.5 h-3.5 ${regBulkVerifying ? 'animate-spin' : ''}`}
                            />
                            <span>
                              {regBulkVerifying
                                ? 'Verificando pendentes...'
                                : 'Verificar Todos Pendentes'}
                            </span>
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Current Registrations List */}
                    {(() => {
                      const q = regSearchTerm.trim().toLowerCase();
                      const visibleRegs = registrations.filter((r) => {
                        if (regFilter === 'approved_waiting') {
                          if (!(r.status === 'approved' && !r.assignedGroupId)) return false;
                        } else if (regFilter !== 'all' && r.status !== regFilter) {
                          return false;
                        }
                        if (!q) return true;
                        return (
                          r.name.toLowerCase().includes(q) ||
                          r.channelUrl.toLowerCase().includes(q) ||
                          r.channelHandle.toLowerCase().includes(q) ||
                          (r.notes || '').toLowerCase().includes(q)
                        );
                      });

                      if (visibleRegs.length === 0) {
                        return (
                          <div className="border border-zinc-800/80 bg-[#0b0b0e] rounded-sm p-10 text-center text-xs text-zinc-500">
                            Nenhum inscrito encontrado com esse filtro.
                          </div>
                        );
                      }

                      const fewestGroup =
                        [...groups].sort((a, b) => {
                          const countA = participants.filter(
                            (p) => p.groupId === a.id && !p.isDemo,
                          ).length;
                          const countB = participants.filter(
                            (p) => p.groupId === b.id && !p.isDemo,
                          ).length;
                          return countA - countB || a.order - b.order;
                        })[0]?.id || 'a';

                      return (
                        <div className="space-y-4">
                          {visibleRegs.map((reg) => {
                            const verified = regVerifyMap[reg.id];
                            const verifyErr = regVerifyErr[reg.id];
                            const verifying = Boolean(regVerifyBusy[reg.id]);
                            const selectedGroupId = regTargetGroupMap[reg.id] || '__random__';
                            const assignedGroup = groups.find(
                              (g) => g.id === reg.assignedGroupId,
                            );
                            const linkedParticipant = reg.assignedParticipantId
                              ? participants.find((p) => p.id === reg.assignedParticipantId)
                              : undefined;
                            const customAvatar = regCustomAvatarMap[reg.id];
                            const effectiveAvatar =
                              (customAvatar !== undefined ? customAvatar : verified?.avatarUrl) ||
                              linkedParticipant?.avatarUrl ||
                              reg.avatarUrl ||
                              '';
                            const isEditingThis = editingRegId === reg.id;
                            const isWaitingGroupAnnouncement =
                              reg.status === 'approved' && !reg.assignedGroupId;

                            const handleVerifyRegChannel = async () => {
                              setRegVerifyBusy((prev) => ({ ...prev, [reg.id]: true }));
                              setRegVerifyErr((prev) => {
                                const next = { ...prev };
                                delete next[reg.id];
                                return next;
                              });
                              try {
                                const meta = await lookupYouTubeMetadata({
                                  channelUrl: reg.channelUrl,
                                });
                                setRegVerifyMap((prev) => ({ ...prev, [reg.id]: meta }));
                                const verifiedAvatar = meta.avatarUrl;
                                if (verifiedAvatar && !regCustomAvatarMap[reg.id]) {
                                  setRegCustomAvatarMap((prev) => ({
                                    ...prev,
                                    [reg.id]: verifiedAvatar,
                                  }));
                                }
                              } catch (err) {
                                setRegVerifyErr((prev) => ({
                                  ...prev,
                                  [reg.id]:
                                    err instanceof Error
                                      ? err.message
                                      : 'Não foi possível validar este canal no YouTube.',
                                }));
                              } finally {
                                setRegVerifyBusy((prev) => ({ ...prev, [reg.id]: false }));
                              }
                            };

                            const startEditReg = () => {
                              setEditingRegId(reg.id);
                              setEditingRegName(reg.name);
                              setEditingRegChannel(reg.channelUrl);
                              setEditingRegNotes(reg.notes || '');
                            };

                            return (
                              <div
                                key={reg.id}
                                className={`border bg-[#0b0b0e] rounded-sm p-5 space-y-4 ${
                                  isWaitingGroupAnnouncement
                                    ? 'border-amber-400/50'
                                    : 'border-zinc-800/90'
                                }`}
                              >
                                <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4 border-b border-zinc-800/80 pb-4">
                                  <div className="flex items-start gap-3.5 min-w-0">
                                    <ParticipantAvatar
                                      name={reg.name}
                                      channelName={verified?.channelName || reg.channelHandle}
                                      avatarUrl={effectiveAvatar}
                                      channelUrl={reg.channelUrl}
                                      sizeClass="w-12 h-12"
                                    />
                                    <div className="min-w-0 space-y-1">
                                      <div className="flex flex-wrap items-center gap-2">
                                        <h3 className="font-display text-base font-bold text-white">
                                          {reg.name}
                                        </h3>
                                        <span
                                          className={`text-[11px] font-mono-tabular ${
                                            isWaitingGroupAnnouncement
                                              ? 'text-amber-300'
                                              : reg.status === 'approved'
                                                ? 'text-emerald-400'
                                                : reg.status === 'rejected'
                                                  ? 'text-red-400'
                                                  : 'text-amber-400'
                                          }`}
                                        >
                                          {isWaitingGroupAnnouncement
                                            ? 'Aprovado · Aguardando Anúncio / Sorteio'
                                            : reg.status === 'approved'
                                              ? `Aprovado (${assignedGroup?.name || reg.assignedGroupId.toUpperCase()})`
                                              : reg.status === 'rejected'
                                                ? 'Recusado'
                                                : 'Aguardando verificação'}
                                        </span>
                                      </div>

                                      <div className="flex flex-wrap items-center gap-3 text-xs text-zinc-400">
                                        <a
                                          href={reg.channelUrl}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="inline-flex items-center gap-1.5 text-zinc-200 hover:text-amber-400 underline underline-offset-4"
                                        >
                                          <Youtube className="w-3.5 h-3.5 text-red-400 shrink-0" />
                                          <span className="truncate max-w-xs">{reg.channelUrl}</span>
                                          <ExternalLink className="w-3 h-3 shrink-0" />
                                        </a>
                                        <span className="font-mono-tabular text-[11px] text-zinc-500">
                                          {formatTimestamp(reg.createdAt)}
                                        </span>
                                      </div>

                                      {reg.notes && (
                                        <p className="text-xs text-zinc-400 pt-1 leading-relaxed">
                                          &ldquo;{reg.notes}&rdquo;
                                        </p>
                                      )}
                                    </div>
                                  </div>

                                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                                    <button
                                      type="button"
                                      disabled={verifying}
                                      onClick={() => void handleVerifyRegChannel()}
                                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-zinc-700 hover:border-zinc-500 bg-[#121216] text-zinc-100 rounded-sm disabled:opacity-45"
                                    >
                                      <Download className="w-3.5 h-3.5" />
                                      <span>
                                        {verifying ? 'Verificando...' : 'Verificar Canal (YouTube)'}
                                      </span>
                                    </button>

                                    <button
                                      type="button"
                                      onClick={() =>
                                        isEditingThis ? setEditingRegId(null) : startEditReg()
                                      }
                                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-zinc-800 hover:border-zinc-600 text-zinc-200 rounded-sm"
                                    >
                                      <Edit2 className="w-3.5 h-3.5" />
                                      <span>{isEditingThis ? 'Fechar' : 'Editar'}</span>
                                    </button>

                                    {reg.status !== 'pending' && (
                                      <button
                                        type="button"
                                        disabled={Boolean(busyAction)}
                                        onClick={() =>
                                          void runAction(
                                            `del-reg-${reg.id}`,
                                            () => deleteRegistration(reg.id),
                                            `Registro de inscrição de "${reg.name}" apagado.`,
                                          )
                                        }
                                        aria-label={`Apagar inscrição de ${reg.name}`}
                                        className="p-2 text-zinc-400 hover:text-red-400 border border-zinc-800 rounded-sm"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    )}
                                  </div>
                                </div>

                                {/* Inline Registration Edit Form */}
                                {isEditingThis && (
                                  <form
                                    onSubmit={(e) => {
                                      e.preventDefault();
                                      void runAction(
                                        `edit-reg-${reg.id}`,
                                        async () => {
                                          await updateRegistrationDetails({
                                            regId: reg.id,
                                            name: editingRegName,
                                            channelInput: editingRegChannel,
                                            notes: editingRegNotes,
                                            avatarUrl: effectiveAvatar,
                                            linkedParticipant,
                                          });
                                          setEditingRegId(null);
                                        },
                                        `Dados da inscrição de "${editingRegName}" atualizados.`,
                                      );
                                    }}
                                    className="border border-zinc-800 bg-[#121216] p-4 rounded-sm space-y-3 text-xs"
                                  >
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                      <div>
                                        <label className="block text-zinc-400 mb-1">
                                          Nome / Vulgo do Editor *
                                        </label>
                                        <input
                                          type="text"
                                          required
                                          maxLength={80}
                                          value={editingRegName}
                                          onChange={(e) => setEditingRegName(e.target.value)}
                                          className="w-full px-3 py-2 bg-[#08080a] border border-zinc-800 rounded-sm text-white"
                                        />
                                      </div>
                                      <div>
                                        <label className="block text-zinc-400 mb-1">
                                          Canal do YouTube *
                                        </label>
                                        <input
                                          type="text"
                                          required
                                          value={editingRegChannel}
                                          onChange={(e) => setEditingRegChannel(e.target.value)}
                                          className="w-full px-3 py-2 bg-[#08080a] border border-zinc-800 rounded-sm text-white"
                                        />
                                      </div>
                                    </div>
                                    <div>
                                      <label className="block text-zinc-400 mb-1">
                                        Observação / Estilo
                                      </label>
                                      <input
                                        type="text"
                                        maxLength={300}
                                        value={editingRegNotes}
                                        onChange={(e) => setEditingRegNotes(e.target.value)}
                                        className="w-full px-3 py-2 bg-[#08080a] border border-zinc-800 rounded-sm text-white"
                                      />
                                    </div>
                                    <div className="flex flex-wrap items-center justify-end gap-2">
                                      <button
                                        type="button"
                                        onClick={() => setEditingRegId(null)}
                                        className="px-3 py-1.5 text-zinc-400 hover:text-white border border-zinc-800 rounded-sm"
                                      >
                                        Cancelar
                                      </button>
                                      <button
                                        type="submit"
                                        disabled={Boolean(busyAction)}
                                        className="px-4 py-1.5 font-semibold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-sm"
                                      >
                                        Salvar Alterações
                                      </button>
                                    </div>
                                  </form>
                                )}

                                {verified && (
                                  <div className="border border-emerald-900/50 bg-emerald-950/15 px-3.5 py-2.5 rounded-sm text-xs flex flex-wrap items-center justify-between gap-3">
                                    <span className="text-emerald-300">
                                      Canal real encontrado:{' '}
                                      <strong className="text-white">
                                        {verified.channelName || reg.channelHandle}
                                      </strong>
                                      {verified.avatarUrl ? ' · Foto oficial carregada ✓' : ''}
                                    </span>
                                    {verified.channelUrl && (
                                      <a
                                        href={verified.channelUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="text-emerald-200 underline underline-offset-4 hover:text-white"
                                      >
                                        Conferir canal no YouTube
                                      </a>
                                    )}
                                  </div>
                                )}

                                {verifyErr && (
                                  <p className="text-xs text-red-300 border border-red-900/50 bg-red-950/20 px-3 py-2 rounded-sm">
                                    {verifyErr}
                                  </p>
                                )}

                                {reg.status === 'pending' && (
                                  <div className="space-y-3 pt-1 text-xs">
                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                      <div>
                                        <label
                                          className="block text-zinc-400 mb-1"
                                          htmlFor={`grp-${reg.id}`}
                                        >
                                          Grupo (caso queira já alocar agora):
                                        </label>
                                        <select
                                          id={`grp-${reg.id}`}
                                          value={selectedGroupId}
                                          onChange={(e) =>
                                            setRegTargetGroupMap((prev) => ({
                                              ...prev,
                                              [reg.id]: e.target.value,
                                            }))
                                          }
                                          className="w-full px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                                        >
                                          <option value="__random__">
                                            Aleatório (sortear grupo disponível) · Sugerido:{' '}
                                            {groups.find((g) => g.id === fewestGroup)?.name ||
                                              fewestGroup.toUpperCase()}
                                          </option>
                                          {groups.map((g) => {
                                            const exampleCount = participants.filter(
                                              (p) => p.groupId === g.id && p.isDemo,
                                            ).length;
                                            const realCount = participants.filter(
                                              (p) => p.groupId === g.id && !p.isDemo,
                                            ).length;
                                            return (
                                              <option key={g.id} value={g.id}>
                                                {g.name} (
                                                {exampleCount > 0
                                                  ? `${exampleCount} exemplo${exampleCount > 1 ? 's' : ''}`
                                                  : `${realCount} reais`}
                                                )
                                              </option>
                                            );
                                          })}
                                        </select>
                                      </div>

                                      <div>
                                        <label
                                          className="block text-zinc-400 mb-1"
                                          htmlFor={`avatar-${reg.id}`}
                                        >
                                          URL da Foto / Rosto (puxa do YouTube ou cole outra URL):
                                        </label>
                                        <input
                                          id={`avatar-${reg.id}`}
                                          type="url"
                                          value={effectiveAvatar}
                                          onChange={(e) =>
                                            setRegCustomAvatarMap((prev) => ({
                                              ...prev,
                                              [reg.id]: e.target.value,
                                            }))
                                          }
                                          placeholder="https://... (opcional)"
                                          className="w-full px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                                        />
                                      </div>
                                    </div>

                                    <div className="flex flex-wrap items-center justify-end gap-2">
                                      <button
                                        type="button"
                                        disabled={Boolean(busyAction)}
                                        onClick={() =>
                                          void runAction(
                                            `reject-${reg.id}`,
                                            () =>
                                              rejectRegistration(
                                                reg.id,
                                                authSession.user?.email || 'admin',
                                              ),
                                            `Inscrição de "${reg.name}" recusada.`,
                                          )
                                        }
                                        className="px-3.5 py-2 text-xs font-medium text-red-300 border border-red-900/50 hover:border-red-700 rounded-sm disabled:opacity-40"
                                      >
                                        Recusar
                                      </button>

                                      <button
                                        type="button"
                                        disabled={Boolean(busyAction)}
                                        onClick={() =>
                                          void runAction(
                                            `approve-wait-${reg.id}`,
                                            async () => {
                                              if (isPreviewDemo) {
                                                await ensureChampionshipInitialized(false);
                                              }
                                              let lookup = regVerifyMap[reg.id];
                                              if (!lookup) {
                                                lookup = await lookupYouTubeMetadata({
                                                  channelUrl: reg.channelUrl,
                                                }).catch(
                                                  () => undefined as unknown as YouTubeLookupResult,
                                                );
                                              }
                                              const chosenAvatar =
                                                (regCustomAvatarMap[reg.id] || '').trim() ||
                                                lookup?.avatarUrl ||
                                                reg.avatarUrl;
                                              await approveRegistrationOnly({
                                                reg,
                                                adminEmail: authSession.user?.email || 'admin',
                                                verifiedChannelName: lookup?.channelName,
                                                verifiedAvatarUrl: chosenAvatar,
                                                verifiedChannelUrl: lookup?.channelUrl,
                                              });
                                            },
                                            `"${reg.name}" aprovado! Ficou na lista de Aprovados s/ Grupo para você anunciar e sortear no dia.`,
                                          )
                                        }
                                        className="px-4 py-2 text-xs font-semibold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-sm disabled:opacity-40"
                                      >
                                        Aprovar (Aguardar Sorteio/Anúncio)
                                      </button>

                                      <button
                                        type="button"
                                        disabled={Boolean(busyAction)}
                                        onClick={() => {
                                          const resolvedGroupId =
                                            selectedGroupId === '__random__'
                                              ? pickRandomAvailableGroupId(groups, participants)
                                              : selectedGroupId;
                                          const resolvedGroupName =
                                            groups.find((g) => g.id === resolvedGroupId)?.name ||
                                            resolvedGroupId;
                                          void runAction(
                                            `approve-${reg.id}`,
                                            async () => {
                                              if (isPreviewDemo) {
                                                await ensureChampionshipInitialized(false);
                                              }
                                              let lookup = regVerifyMap[reg.id];
                                              if (!lookup) {
                                                lookup = await lookupYouTubeMetadata({
                                                  channelUrl: reg.channelUrl,
                                                }).catch(
                                                  () => undefined as unknown as YouTubeLookupResult,
                                                );
                                              }
                                              const chosenAvatar =
                                                (regCustomAvatarMap[reg.id] || '').trim() ||
                                                lookup?.avatarUrl ||
                                                reg.avatarUrl;
                                              await approveRegistrationToGroup({
                                                reg,
                                                groupId: resolvedGroupId,
                                                participants,
                                                adminEmail: authSession.user?.email || 'admin',
                                                verifiedChannelName: lookup?.channelName,
                                                verifiedAvatarUrl: chosenAvatar,
                                                verifiedChannelUrl: lookup?.channelUrl,
                                              });
                                            },
                                            `"${reg.name}" aprovado e colocado imediatamente no ${resolvedGroupName}!`,
                                          );
                                        }}
                                        className="px-4 py-2 text-xs font-semibold bg-zinc-100 hover:bg-white text-zinc-950 rounded-sm disabled:opacity-40"
                                      >
                                        Aprovar + Colocar no Grupo
                                      </button>
                                    </div>
                                  </div>
                                )}

                                {reg.status === 'approved' && isWaitingGroupAnnouncement && (
                                  <div className="border-t border-zinc-800/80 pt-3 flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs">
                                    <div className="flex flex-wrap items-center gap-2 flex-1">
                                      <select
                                        value={selectedGroupId}
                                        onChange={(e) =>
                                          setRegTargetGroupMap((prev) => ({
                                            ...prev,
                                            [reg.id]: e.target.value,
                                          }))
                                        }
                                        className="px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                                      >
                                        <option value="__random__">
                                          Aleatório (Sugerido:{' '}
                                          {groups.find((g) => g.id === fewestGroup)?.name ||
                                            fewestGroup.toUpperCase()}
                                          )
                                        </option>
                                        {groups.map((g) => (
                                          <option key={g.id} value={g.id}>
                                            {g.name}
                                          </option>
                                        ))}
                                      </select>

                                      <button
                                        type="button"
                                        disabled={Boolean(busyAction)}
                                        onClick={() => {
                                          const resolvedGroupId =
                                            selectedGroupId === '__random__'
                                              ? pickRandomAvailableGroupId(groups, participants)
                                              : selectedGroupId;
                                          const resolvedGroupName =
                                            groups.find((g) => g.id === resolvedGroupId)?.name ||
                                            resolvedGroupId;
                                          void runAction(
                                            `assign-wait-${reg.id}`,
                                            async () => {
                                              if (isPreviewDemo) {
                                                await ensureChampionshipInitialized(false);
                                              }
                                              await approveRegistrationToGroup({
                                                reg,
                                                groupId: resolvedGroupId,
                                                participants,
                                                adminEmail: authSession.user?.email || 'admin',
                                                verifiedChannelName: verified?.channelName,
                                                verifiedAvatarUrl: effectiveAvatar,
                                                verifiedChannelUrl: verified?.channelUrl,
                                              });
                                            },
                                            `"${reg.name}" colocado oficialmente no ${resolvedGroupName}!`,
                                          );
                                        }}
                                        className="px-3.5 py-2 font-semibold bg-zinc-100 hover:bg-white text-zinc-950 rounded-sm"
                                      >
                                        Colocar no Grupo Agora
                                      </button>
                                    </div>

                                    <button
                                      type="button"
                                      onClick={() => openDramaticDrawStage('approved_waiting')}
                                      className="inline-flex items-center gap-1.5 px-3.5 py-2 font-semibold text-amber-300 border border-amber-400/50 bg-amber-400/10 hover:bg-amber-400/20 rounded-sm whitespace-nowrap"
                                    >
                                      <Dices className="w-3.5 h-3.5" />
                                      <span>Sortear no Palco ao Vivo →</span>
                                    </button>
                                  </div>
                                )}

                                {reg.status === 'approved' && !isWaitingGroupAnnouncement && (
                                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-xs">
                                    <span className="text-zinc-400">
                                      {linkedParticipant
                                        ? linkedParticipant.youtubeUrl
                                          ? `Edit anexada: ${linkedParticipant.editTitle || 'Vídeo configurado ✓'}`
                                          : 'Sem vídeo da edit anexado ainda.'
                                        : 'Participante alocado no grupo.'}
                                    </span>
                                    <div className="flex flex-wrap items-center gap-2">
                                      {linkedParticipant && (
                                        <button
                                          type="button"
                                          onClick={() => openParticipantEditor(linkedParticipant)}
                                          className="inline-flex items-center gap-1.5 px-3.5 py-2 font-semibold bg-zinc-100 hover:bg-white text-zinc-950 rounded-sm"
                                        >
                                          <Edit2 className="w-3.5 h-3.5" />
                                          <span>Editar Participante / Vídeo & Foto</span>
                                        </button>
                                      )}
                                      {reg.assignedGroupId && (
                                        <button
                                          type="button"
                                          onClick={() => navigate(`/grupos/${reg.assignedGroupId}`)}
                                          className="inline-flex items-center gap-1.5 px-3.5 py-2 font-medium text-zinc-200 border border-zinc-700 hover:border-zinc-500 rounded-sm"
                                        >
                                          <span>Ver no {assignedGroup?.name || 'Grupo'}</span>
                                          <ExternalLink className="w-3 h-3" />
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                )}

                                {reg.status === 'rejected' && (
                                  <div className="flex justify-end pt-1 text-xs">
                                    <button
                                      type="button"
                                      disabled={Boolean(busyAction)}
                                      onClick={() =>
                                        void runAction(
                                          `reopen-reg-${reg.id}`,
                                          () => reopenRegistrationAsPending(reg.id),
                                          `"${reg.name}" movido de volta para Pendentes.`,
                                        )
                                      }
                                      className="inline-flex items-center gap-1.5 px-3.5 py-2 font-medium text-zinc-200 border border-zinc-700 hover:border-zinc-500 rounded-sm"
                                    >
                                      <RotateCcw className="w-3.5 h-3.5" />
                                      <span>Mover p/ Pendentes</span>
                                    </button>
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      );
                    })()}
                  </>
                ) : (
                  /* NEW YEAR PRE-REGISTRATION TAB VIEW */
                  <div className="space-y-5">
                    <div className="border border-zinc-800/90 bg-[#0b0b0e] p-5 rounded-sm space-y-4 text-xs">
                      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                        <div className="space-y-1">
                          <h3 className="font-display text-base font-semibold text-white">
                            Vagas, Limite Automático e Textos (Ano Novo)
                          </h3>
                          <p className="text-zinc-400">
                            Defina quantas vagas abrem na pré-inscrição. Ao atingir o limite, a
                            pré-inscrição fecha automaticamente — e você pode reabrir ou aumentar as
                            vagas a qualquer momento.
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={Boolean(busyAction)}
                          onClick={() =>
                            void runAction(
                              'save-prereg-copy',
                              async () => {
                                if (isPreviewDemo) await ensureChampionshipInitialized(false);
                                await saveChampionshipConfig(configDraft);
                              },
                              'Configurações e limite de vagas da Pré-Inscrição salvos!',
                            )
                          }
                          className="px-4 py-2 font-semibold bg-zinc-100 hover:bg-white text-zinc-950 rounded-sm shrink-0"
                        >
                          Salvar Configurações da Pré-Inscrição
                        </button>
                      </div>

                      {/* Slot Capacity Controls */}
                      <div className="border border-zinc-800 bg-[#08080a] p-4 rounded-sm space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-medium text-zinc-200">
                            Controle de Vagas ({preRegSlots.count} preenchidas
                            {preRegSlots.limit > 0 ? ` de ${preRegSlots.limit}` : ' · Ilimitado'})
                          </span>
                          <span
                            className={`font-mono-tabular text-[11px] font-semibold ${
                              preRegSlots.isFull
                                ? 'text-red-400'
                                : preRegSlots.open
                                  ? 'text-emerald-400'
                                  : 'text-zinc-400'
                            }`}
                          >
                            {preRegSlots.isFull
                              ? 'Vagas esgotadas (Fechada automaticamente)'
                              : preRegSlots.open
                                ? preRegSlots.remaining !== null
                                  ? `${preRegSlots.remaining} vagas restantes`
                                  : 'Recebendo pré-inscrições'
                                : 'Fechada pelo organizador'}
                          </span>
                        </div>

                        {preRegSlots.limit > 0 && (
                          <div className="h-2 w-full bg-zinc-900 rounded-sm overflow-hidden">
                            <div
                              style={{ width: `${preRegSlots.percentUsed}%` }}
                              className={`h-full transition-all duration-300 ${
                                preRegSlots.isFull ? 'bg-red-400' : 'bg-amber-400'
                              }`}
                            />
                          </div>
                        )}

                        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
                          <div className="md:col-span-3">
                            <label className="block text-zinc-400 mb-1">
                              Limite de Vagas (0 = ilimitado)
                            </label>
                            <input
                              type="number"
                              min={0}
                              max={5000}
                              value={configDraft.preRegistrationLimit ?? 32}
                              onChange={(e) =>
                                setConfigDraft({
                                  ...configDraft,
                                  preRegistrationLimit: Math.max(0, Number(e.target.value) || 0),
                                })
                              }
                              className="w-full px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white font-mono-tabular"
                            />
                          </div>

                          <div className="md:col-span-3">
                            <label className="block text-zinc-400 mb-1">
                              Contador Atual de Vagas
                            </label>
                            <input
                              type="number"
                              min={0}
                              max={10000}
                              value={configDraft.preRegistrationCount ?? 0}
                              onChange={(e) =>
                                setConfigDraft({
                                  ...configDraft,
                                  preRegistrationCount: Math.max(0, Number(e.target.value) || 0),
                                })
                              }
                              className="w-full px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white font-mono-tabular"
                            />
                          </div>

                          <div className="md:col-span-6 flex flex-wrap items-center gap-2">
                            {[16, 24, 32, 0].map((preset) => (
                              <button
                                key={preset}
                                type="button"
                                onClick={() =>
                                  setConfigDraft({ ...configDraft, preRegistrationLimit: preset })
                                }
                                className="px-2.5 py-2 border border-zinc-800 hover:border-zinc-600 text-zinc-300 rounded-sm"
                              >
                                {preset === 0 ? 'Ilimitado' : `${preset} vagas`}
                              </button>
                            ))}

                            <button
                              type="button"
                              disabled={Boolean(busyAction)}
                              onClick={() => {
                                const realActiveCount = preRegistrations.filter(
                                  (p) => p.status !== 'archived',
                                ).length;
                                const nextConfig: ChampionshipConfig = {
                                  ...configDraft,
                                  preRegistrationCount: realActiveCount,
                                };
                                setConfigDraft(nextConfig);
                                void runAction(
                                  'sync-prereg-count',
                                  async () => {
                                    if (isPreviewDemo) await ensureChampionshipInitialized(false);
                                    await saveChampionshipConfig(nextConfig);
                                  },
                                  `Contador sincronizado com a lista atual: ${realActiveCount} vaga(s) preenchida(s).`,
                                );
                              }}
                              className="px-2.5 py-2 border border-zinc-700 hover:border-zinc-500 text-zinc-200 rounded-sm"
                            >
                              Sincronizar Contador ({preRegistrations.filter((p) => p.status !== 'archived').length})
                            </button>

                            <button
                              type="button"
                              disabled={Boolean(busyAction)}
                              onClick={() => {
                                const currentCount = Math.max(
                                  0,
                                  Number(configDraft.preRegistrationCount) || 0,
                                );
                                const currentLim = Math.max(
                                  0,
                                  Number(configDraft.preRegistrationLimit) || 0,
                                );
                                const nextLimit =
                                  currentLim > 0 && currentCount >= currentLim
                                    ? currentCount + 5
                                    : currentLim;
                                const nextConfig: ChampionshipConfig = {
                                  ...configDraft,
                                  preRegistrationOpen: true,
                                  preRegistrationLimit: nextLimit,
                                };
                                setConfigDraft(nextConfig);
                                void runAction(
                                  'reopen-prereg-slots',
                                  async () => {
                                    if (isPreviewDemo) await ensureChampionshipInitialized(false);
                                    await saveChampionshipConfig(nextConfig);
                                  },
                                  nextLimit > currentLim
                                    ? `Pré-inscrição reaberta com +5 vagas (limite ajustado para ${nextLimit}).`
                                    : 'Pré-inscrição reaberta manualmente para novas entradas!',
                                );
                              }}
                              className="px-3 py-2 font-semibold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-sm"
                            >
                              {preRegSlots.isFull ? 'Reabrir +5 Vagas Agora' : 'Reabrir Lista'}
                            </button>
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-zinc-400 mb-1">Título da Pré-Inscrição</label>
                          <input
                            type="text"
                            value={configDraft.preRegistrationTitle || ''}
                            onChange={(e) =>
                              setConfigDraft({
                                ...configDraft,
                                preRegistrationTitle: e.target.value,
                              })
                            }
                            placeholder="Pré-Inscrição · Edição de Ano Novo"
                            className="w-full px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                          />
                        </div>
                        <div>
                          <label className="block text-zinc-400 mb-1">Descrição / Aviso de Prioridade</label>
                          <input
                            type="text"
                            value={configDraft.preRegistrationDescription || ''}
                            onChange={(e) =>
                              setConfigDraft({
                                ...configDraft,
                                preRegistrationDescription: e.target.value,
                              })
                            }
                            placeholder="Prioridade garantida para quem não participou desta edição!"
                            className="w-full px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                          />
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
                      <div className="inline-flex items-center gap-1 p-1 border border-zinc-800 bg-[#0b0b0e] rounded-sm">
                        <button
                          type="button"
                          onClick={() => setPreRegPriorityFilter('all')}
                          className={`px-3 py-1.5 rounded-sm font-medium ${
                            preRegPriorityFilter === 'all'
                              ? 'bg-zinc-100 text-zinc-950'
                              : 'text-zinc-400 hover:text-white'
                          }`}
                        >
                          Todos ({preRegistrations.length})
                        </button>
                        <button
                          type="button"
                          onClick={() => setPreRegPriorityFilter('priority_only')}
                          className={`px-3 py-1.5 rounded-sm font-medium ${
                            preRegPriorityFilter === 'priority_only'
                              ? 'bg-amber-400 text-zinc-950 font-semibold'
                              : 'text-zinc-400 hover:text-white'
                          }`}
                        >
                          Somente Prioridade (Não foram nesta edição)
                        </button>
                      </div>

                      <input
                        type="search"
                        value={regSearchTerm}
                        onChange={(e) => setRegSearchTerm(e.target.value)}
                        placeholder="Buscar pré-inscrito..."
                        className="w-full sm:w-64 px-3.5 py-2 bg-[#0b0b0e] border border-zinc-800 rounded-sm text-white"
                      />
                    </div>

                    {(() => {
                      const q = regSearchTerm.trim().toLowerCase();
                      const enriched = preRegistrations
                        .map((pre) => {
                          const alreadyParticipated = checkAlreadyParticipated(pre);
                          const effectivePriority = pre.firstTimePriority && !alreadyParticipated;
                          return { pre, alreadyParticipated, effectivePriority };
                        })
                        .filter(({ pre, effectivePriority }) => {
                          if (preRegPriorityFilter === 'priority_only' && !effectivePriority) {
                            return false;
                          }
                          if (!q) return true;
                          return (
                            pre.name.toLowerCase().includes(q) ||
                            pre.channelHandle.toLowerCase().includes(q) ||
                            pre.channelUrl.toLowerCase().includes(q)
                          );
                        })
                        .sort((a, b) => Number(b.effectivePriority) - Number(a.effectivePriority));

                      if (enriched.length === 0) {
                        return (
                          <div className="border border-zinc-800/80 bg-[#0b0b0e] rounded-sm p-10 text-center text-xs text-zinc-500">
                            Nenhuma pré-inscrição recebida para a Edição de Ano Novo ainda.
                          </div>
                        );
                      }

                      return (
                        <div className="space-y-3">
                          {enriched.map(({ pre, alreadyParticipated, effectivePriority }) => (
                            <div
                              key={pre.id}
                              className={`border rounded-sm p-4 bg-[#0b0b0e] flex flex-col lg:flex-row lg:items-center justify-between gap-4 ${
                                effectivePriority ? 'border-emerald-500/45' : 'border-zinc-800/80'
                              }`}
                            >
                              <div className="flex items-start gap-3.5 min-w-0">
                                <ParticipantAvatar
                                  name={pre.name}
                                  channelName={pre.channelHandle}
                                  avatarUrl={pre.avatarUrl}
                                  channelUrl={pre.channelUrl}
                                  sizeClass="w-11 h-11"
                                />
                                <div className="min-w-0 space-y-1">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <h4 className="font-display text-sm font-bold text-white">
                                      {pre.name}
                                    </h4>
                                    {effectivePriority ? (
                                      <span className="px-2 py-0.5 text-[10px] font-mono-tabular font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/40 rounded-sm">
                                        PRIORIDADE · Não participou desta edição
                                      </span>
                                    ) : (
                                      <span className="px-2 py-0.5 text-[10px] font-mono-tabular text-zinc-400 border border-zinc-800 rounded-sm">
                                        {alreadyParticipated
                                          ? 'Já participou desta edição'
                                          : 'Lista geral'}
                                      </span>
                                    )}
                                  </div>
                                  <div className="flex flex-wrap items-center gap-3 text-xs text-zinc-400">
                                    <a
                                      href={pre.channelUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center gap-1 text-zinc-200 hover:text-amber-400 underline underline-offset-4"
                                    >
                                      <Youtube className="w-3.5 h-3.5 text-red-400" />
                                      <span>{pre.channelHandle}</span>
                                    </a>
                                    <span className="font-mono-tabular text-[11px] text-zinc-500">
                                      {formatTimestamp(pre.createdAt)}
                                    </span>
                                  </div>
                                  {pre.notes && (
                                    <p className="text-xs text-zinc-400">&ldquo;{pre.notes}&rdquo;</p>
                                  )}
                                </div>
                              </div>

                              <div className="flex flex-wrap items-center gap-1.5 text-xs shrink-0">
                                {(
                                  [
                                    ['waiting', 'Aguardando'],
                                    ['prioritized', 'Priorizado'],
                                    ['invited', 'Convidado'],
                                    ['archived', 'Arquivar'],
                                  ] as [PreRegistrationStatus, string][]
                                ).map(([st, lbl]) => (
                                  <button
                                    key={st}
                                    type="button"
                                    disabled={Boolean(busyAction)}
                                    onClick={() =>
                                      void runAction(
                                        `prereg-st-${pre.id}-${st}`,
                                        () => updatePreRegistrationStatus(pre.id, st),
                                        `Status de "${pre.name}" atualizado para ${lbl}.`,
                                      )
                                    }
                                    className={`px-2.5 py-1.5 rounded-sm border transition-colors ${
                                      pre.status === st
                                        ? 'bg-zinc-100 border-zinc-100 text-zinc-950 font-semibold'
                                        : 'border-zinc-800 bg-[#121216] text-zinc-400 hover:text-white'
                                    }`}
                                  >
                                    {lbl}
                                  </button>
                                ))}
                                <button
                                  type="button"
                                  disabled={Boolean(busyAction)}
                                  onClick={() =>
                                    void runAction(
                                      `del-prereg-${pre.id}`,
                                      () => deletePreRegistration(pre.id),
                                      `Pré-inscrição de "${pre.name}" removida.`,
                                    )
                                  }
                                  aria-label={`Excluir pré-inscrição de ${pre.name}`}
                                  className="p-1.5 text-zinc-400 hover:text-red-400 border border-zinc-800 rounded-sm"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      );
                    })()}
                  </div>
                )}
              </div>
            );
          })()}

          {/* TAB 2B-2: DEDICATED PARTNER YOUTUBERS MANAGER */}
          {activeTab === 'partners' && (() => {
            const partners = configDraft.partnerYoutubers || [];

            const resolvePartnerChannelInput = async (
              rawInput: string,
              overwriteExisting = false,
            ) => {
              const trimmed = rawInput.trim();
              if (!trimmed) return null;
              setPartnerLookupBusy(true);
              setPartnerLookupError(null);
              try {
                const normalizedInput = trimmed.startsWith('@')
                  ? `https://www.youtube.com/${trimmed}`
                  : trimmed;
                const res = await lookupYouTubeMetadata({ channelUrl: normalizedInput });
                if (res.channelName && (overwriteExisting || !partnerNameInput.trim())) {
                  setPartnerNameInput(res.channelName);
                }
                if (res.avatarUrl && (overwriteExisting || !partnerAvatarInput.trim())) {
                  setPartnerAvatarInput(res.avatarUrl);
                }
                if (res.channelUrl) {
                  setPartnerChannelInput(res.channelUrl);
                  partnerLastLookedUpRef.current = res.channelUrl;
                }
                return res;
              } catch (err) {
                setPartnerLookupError(
                  err instanceof Error
                    ? err.message
                    : 'Não foi possível reconhecer o canal automaticamente.',
                );
                return null;
              } finally {
                setPartnerLookupBusy(false);
              }
            };

            const resetPartnerForm = () => {
              setEditingPartnerId(null);
              setPartnerChannelInput('');
              setPartnerNameInput('');
              setPartnerAvatarInput('');
              setPartnerRoleInput('Parceiro Oficial');
              setPartnerLookupError(null);
              partnerLastLookedUpRef.current = '';
            };

            const startEditPartner = (p: PartnerYouTuber) => {
              setEditingPartnerId(p.id);
              setPartnerNameInput(p.name || '');
              setPartnerChannelInput(p.channelUrl || '');
              setPartnerAvatarInput(p.avatarUrl || '');
              setPartnerRoleInput(p.role || 'Parceiro Oficial');
              setPartnerLookupError(null);
              partnerLastLookedUpRef.current = p.channelUrl || '';
            };

            const handleSavePartner = async (e: React.FormEvent) => {
              e.preventDefault();
              if (!partnerChannelInput.trim() && !partnerNameInput.trim()) return;

              let finalUrl = partnerChannelInput.trim();
              if (finalUrl.startsWith('@')) {
                finalUrl = `https://www.youtube.com/${finalUrl}`;
              }
              let finalName = partnerNameInput.trim();
              let finalAvatar = partnerAvatarInput.trim();

              if (finalUrl && (!finalName || !finalAvatar)) {
                const looked = await resolvePartnerChannelInput(finalUrl, false);
                if (looked) {
                  finalName = finalName || looked.channelName || '';
                  finalAvatar = finalAvatar || looked.avatarUrl || '';
                  finalUrl = looked.channelUrl || finalUrl;
                }
              }

              const fallbackHandle = partnerChannelInput.trim().replace(/^@/, '');
              const resolvedName = finalName || fallbackHandle || 'YouTuber Parceiro';

              const partnerPayload: PartnerYouTuber = {
                id: editingPartnerId || `partner_${Date.now()}`,
                name: resolvedName,
                channelUrl: finalUrl,
                avatarUrl: finalAvatar,
                role: partnerRoleInput.trim() || 'Parceiro Oficial',
              };

              const isEditing = Boolean(editingPartnerId);
              const nextList = isEditing
                ? partners.map((item) => (item.id === editingPartnerId ? partnerPayload : item))
                : [...partners, partnerPayload].slice(0, 16);

              const nextConfig: ChampionshipConfig = {
                ...configDraft,
                partnerYoutubers: nextList,
              };
              setConfigDraft(nextConfig);

              await runAction(
                isEditing ? `edit-partner-${partnerPayload.id}` : 'add-partner-youtuber',
                async () => {
                  if (isPreviewDemo) {
                    await ensureChampionshipInitialized(false);
                  }
                  await saveChampionshipConfig(nextConfig);
                },
                isEditing
                  ? `Parceiro "${partnerPayload.name}" atualizado com sucesso!`
                  : `YouTuber parceiro "${partnerPayload.name}" adicionado na página inicial e no canto da tela!`,
              );

              resetPartnerForm();
            };

            const handleMovePartner = async (index: number, direction: -1 | 1) => {
              const target = index + direction;
              if (target < 0 || target >= partners.length) return;
              const nextList = [...partners];
              const [moved] = nextList.splice(index, 1);
              nextList.splice(target, 0, moved);
              const nextConfig: ChampionshipConfig = {
                ...configDraft,
                partnerYoutubers: nextList,
              };
              setConfigDraft(nextConfig);
              await runAction(
                'reorder-partners',
                async () => {
                  if (isPreviewDemo) await ensureChampionshipInitialized(false);
                  await saveChampionshipConfig(nextConfig);
                },
                'Ordem dos YouTubers Parceiros atualizada.',
              );
            };

            const handleRemovePartner = async (partnerId: string, partnerName: string) => {
              const nextList = partners.filter((p) => p.id !== partnerId);
              const nextConfig: ChampionshipConfig = {
                ...configDraft,
                partnerYoutubers: nextList,
              };
              setConfigDraft(nextConfig);
              if (editingPartnerId === partnerId) resetPartnerForm();
              await runAction(
                `del-partner-${partnerId}`,
                async () => {
                  if (isPreviewDemo) {
                    await ensureChampionshipInitialized(false);
                  }
                  await saveChampionshipConfig(nextConfig);
                },
                `Parceiro "${partnerName}" removido da vitrine.`,
              );
            };

            return (
              <div className="space-y-6">
                <div className="border border-zinc-800/90 bg-[#0b0b0e] p-6 rounded-sm space-y-6">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-zinc-800/80 pb-4">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 text-xs font-medium text-amber-400">
                        <Youtube className="w-4 h-4" />
                        <span>Vitrine Integrada na Home & Faixa de Rodapé · Até 16 canais</span>
                      </div>
                      <h2 className="font-display text-xl font-bold text-white">
                        YouTubers Parceiros do Camp
                      </h2>
                      <p className="text-xs text-zinc-400 max-w-2xl">
                        Adicione ou edite canais parceiros que divulgaram o campeonato, definindo o
                        rosto/foto (automático pelo YouTube ou URL personalizada) e a ordem de
                        exibição sem tampar conteúdo da tela.
                      </p>
                    </div>

                    <div className="flex flex-col sm:items-end gap-2 shrink-0">
                      <div className="flex flex-wrap items-center gap-3 text-xs">
                        {partners.some((partner) => Boolean(partner.channelUrl?.trim())) && (
                          <button
                            type="button"
                            disabled={Boolean(busyAction)}
                            onClick={() => void handleSyncAllAvatars('partners')}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-zinc-700 hover:border-amber-400/60 bg-[#121216] text-zinc-100 rounded-sm whitespace-nowrap disabled:opacity-45"
                          >
                            <RefreshCw
                              className={`w-3 h-3 text-amber-400 ${busyAction === 'sync-avatars-partners' ? 'animate-spin' : ''}`}
                            />
                            <span>
                              {busyAction === 'sync-avatars-partners'
                                ? 'Atualizando fotos...'
                                : 'Atualizar Fotos dos Parceiros'}
                            </span>
                          </button>
                        )}
                        <span className="font-mono-tabular text-zinc-400">
                          {partners.length}/16 parceiros
                        </span>
                        <button
                          type="button"
                          onClick={() => navigate('/')}
                          className="inline-flex items-center gap-1 text-amber-400 hover:text-amber-300 underline underline-offset-4"
                        >
                          <span>Ver na Página Inicial</span>
                          <ExternalLink className="w-3 h-3" />
                        </button>
                      </div>

                      <label className="inline-flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
                        <input
                          type="checkbox"
                          disabled={Boolean(busyAction)}
                          checked={configDraft.showPartnersCorner !== false}
                          onChange={(e) => {
                            const nextConfig: ChampionshipConfig = {
                              ...configDraft,
                              showPartnersCorner: e.target.checked,
                            };
                            setConfigDraft(nextConfig);
                            void runAction(
                              'toggle-partners-corner',
                              async () => {
                                if (isPreviewDemo) await ensureChampionshipInitialized(false);
                                await saveChampionshipConfig(nextConfig);
                              },
                              e.target.checked
                                ? 'Faixa de parceiros ativada no rodapé das páginas.'
                                : 'Faixa de parceiros no rodapé ocultada (vitrine da Home mantida).',
                            );
                          }}
                          className="accent-amber-400 w-3.5 h-3.5"
                        />
                        <span>Exibir faixa de parceiros nas páginas</span>
                      </label>
                    </div>
                  </div>

                  {/* Add / Edit Partner Form with Live Face Preview */}
                  <form
                    onSubmit={(e) => void handleSavePartner(e)}
                    className={`border rounded-sm p-5 space-y-5 ${
                      editingPartnerId
                        ? 'border-amber-500/50 bg-[#121216]'
                        : 'border-zinc-800/80 bg-[#08080a]'
                    }`}
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-zinc-800/70 pb-4">
                      <div className="flex items-center gap-4 min-w-0">
                        <ParticipantAvatar
                          name={partnerNameInput || partnerChannelInput || 'Parceiro'}
                          channelName={partnerNameInput || partnerChannelInput || 'Parceiro'}
                          avatarUrl={partnerAvatarInput}
                          channelUrl={partnerChannelInput}
                          sizeClass="w-16 h-16"
                        />
                        <div className="min-w-0 space-y-1">
                          <p className="text-[11px] font-mono-tabular text-amber-400 uppercase">
                            {editingPartnerId
                              ? 'Editando Parceiro'
                              : partnerRoleInput.trim() || 'Novo Parceiro'}
                          </p>
                          <p className="font-display text-base font-bold text-white truncate">
                            {partnerNameInput.trim() || 'Prévia do Rosto / Nome do Parceiro'}
                          </p>
                          <p className="text-[11px] text-zinc-400">
                            {partnerAvatarInput.trim()
                              ? 'Foto/rosto configurada ✓'
                              : 'Cole o @ do canal ou uma URL da foto abaixo'}
                          </p>
                        </div>
                      </div>

                      {editingPartnerId && (
                        <button
                          type="button"
                          onClick={resetPartnerForm}
                          className="px-3 py-1.5 text-xs text-zinc-300 hover:text-white border border-zinc-700 rounded-sm self-start sm:self-center shrink-0"
                        >
                          Cancelar Edição
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                      <div>
                        <label className="block text-zinc-400 mb-1.5">
                          Link ou @ do canal do YouTube
                        </label>
                        <div className="flex gap-2">
                          <input
                            type="text"
                            value={partnerChannelInput}
                            onChange={(e) => setPartnerChannelInput(e.target.value)}
                            placeholder="Ex: https://www.youtube.com/@NomeDoCanal ou @Canal"
                            className="flex-1 min-w-0 px-3.5 py-2.5 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                          />
                          <button
                            type="button"
                            disabled={partnerLookupBusy || !partnerChannelInput.trim()}
                            onClick={() => void resolvePartnerChannelInput(partnerChannelInput, true)}
                            className="px-3.5 py-2.5 text-xs font-medium border border-zinc-700 hover:border-amber-400/60 bg-[#16161c] text-zinc-100 rounded-sm disabled:opacity-45 shrink-0 whitespace-nowrap"
                          >
                            {partnerLookupBusy ? 'Buscando...' : 'Puxar Foto e Nome'}
                          </button>
                        </div>
                      </div>

                      <div>
                        <label className="block text-zinc-400 mb-1.5">
                          URL da Foto / Rosto (Cara do Parceiro)
                        </label>
                        <div className="flex gap-2">
                          <input
                            type="url"
                            value={partnerAvatarInput}
                            onChange={(e) => setPartnerAvatarInput(e.target.value)}
                            placeholder="Puxada do YouTube ou cole a URL da foto aqui"
                            className="flex-1 min-w-0 px-3.5 py-2.5 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                          />
                          {partnerAvatarInput && (
                            <button
                              type="button"
                              onClick={() => setPartnerAvatarInput('')}
                              className="px-3 py-2.5 text-xs text-zinc-400 hover:text-white border border-zinc-800 rounded-sm shrink-0"
                            >
                              Limpar
                            </button>
                          )}
                        </div>
                      </div>

                      <div>
                        <label className="block text-zinc-400 mb-1.5">Nome do Parceiro *</label>
                        <input
                          type="text"
                          maxLength={100}
                          value={partnerNameInput}
                          onChange={(e) => setPartnerNameInput(e.target.value)}
                          placeholder="Ex: JP Edits"
                          className="w-full px-3.5 py-2.5 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                        />
                      </div>

                      <div>
                        <label className="block text-zinc-400 mb-1.5">Cargo / Etiqueta</label>
                        <input
                          type="text"
                          maxLength={80}
                          value={partnerRoleInput}
                          onChange={(e) => setPartnerRoleInput(e.target.value)}
                          placeholder="Parceiro Oficial"
                          className="w-full px-3.5 py-2.5 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                        />
                        <div className="flex flex-wrap gap-1.5 mt-2">
                          {['Parceiro Oficial', 'Divulgação', 'Streamer', 'Apoio'].map((preset) => (
                            <button
                              key={preset}
                              type="button"
                              onClick={() => setPartnerRoleInput(preset)}
                              className={`px-2 py-1 text-[11px] rounded-sm border transition-colors ${
                                partnerRoleInput === preset
                                  ? 'border-amber-400/60 bg-amber-400/15 text-amber-300'
                                  : 'border-zinc-800 bg-[#121216] text-zinc-400 hover:text-zinc-200'
                              }`}
                            >
                              {preset}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    {partnerLookupError && (
                      <p className="text-xs text-amber-300">{partnerLookupError}</p>
                    )}

                    <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                      <button
                        type="submit"
                        disabled={
                          Boolean(busyAction) ||
                          partnerLookupBusy ||
                          (!editingPartnerId && partners.length >= 16) ||
                          (!partnerChannelInput.trim() && !partnerNameInput.trim())
                        }
                        className="px-5 py-2.5 text-xs font-semibold bg-amber-400 hover:bg-amber-300 disabled:opacity-45 text-zinc-950 rounded-sm whitespace-nowrap transition-colors"
                      >
                        {editingPartnerId ? 'Salvar Alterações do Parceiro' : 'Adicionar Parceiro'}
                      </button>
                    </div>
                  </form>

                  {/* Saved Partners Cards */}
                  {partners.length > 0 ? (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2">
                      {partners.map((p, idx) => (
                        <div
                          key={p.id}
                          className={`flex items-center justify-between gap-3 p-4 border rounded-sm text-xs transition-colors ${
                            editingPartnerId === p.id
                              ? 'border-amber-400/60 bg-[#141418]'
                              : 'border-zinc-800/80 bg-[#121216]'
                          }`}
                        >
                          <div className="flex items-center gap-3.5 min-w-0">
                            <ParticipantAvatar
                              name={p.name}
                              channelName={p.name}
                              avatarUrl={p.avatarUrl}
                              channelUrl={p.channelUrl}
                              sizeClass="w-14 h-14"
                            />
                            <div className="min-w-0 space-y-0.5">
                              <p className="text-[10px] font-mono-tabular text-amber-400 uppercase truncate">
                                #{idx + 1} · {p.role || 'Parceiro Oficial'}
                              </p>
                              <p className="font-display text-sm font-semibold text-white truncate">
                                {p.name}
                              </p>
                              {p.channelUrl ? (
                                <a
                                  href={p.channelUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 text-[11px] text-zinc-400 hover:text-white underline underline-offset-2 truncate max-w-[200px]"
                                >
                                  <span className="truncate">{p.channelUrl}</span>
                                  <ExternalLink className="w-3 h-3 shrink-0" />
                                </a>
                              ) : (
                                <p className="text-[11px] text-zinc-500">Sem link de canal</p>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              disabled={Boolean(busyAction) || idx === 0}
                              onClick={() => void handleMovePartner(idx, -1)}
                              aria-label={`Subir ${p.name}`}
                              title="Subir na lista"
                              className="p-2 text-zinc-400 hover:text-white border border-zinc-800 rounded-sm disabled:opacity-30"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={Boolean(busyAction) || idx === partners.length - 1}
                              onClick={() => void handleMovePartner(idx, 1)}
                              aria-label={`Descer ${p.name}`}
                              title="Descer na lista"
                              className="p-2 text-zinc-400 hover:text-white border border-zinc-800 rounded-sm disabled:opacity-30"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={Boolean(busyAction)}
                              onClick={() => startEditPartner(p)}
                              aria-label={`Editar parceiro ${p.name}`}
                              title="Editar nome, foto ou canal"
                              className="inline-flex items-center gap-1 px-2.5 py-2 text-zinc-200 hover:text-white border border-zinc-700 hover:border-zinc-500 rounded-sm"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                              <span>Editar</span>
                            </button>
                            <button
                              type="button"
                              disabled={Boolean(busyAction)}
                              onClick={() => void handleRemovePartner(p.id, p.name)}
                              aria-label={`Remover parceiro ${p.name}`}
                              className="p-2 text-zinc-400 hover:text-red-400 border border-zinc-800 rounded-sm disabled:opacity-40"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="border border-dashed border-zinc-800 bg-[#08080a] p-8 rounded-sm text-center text-xs text-zinc-500">
                      Nenhum YouTuber parceiro adicionado ainda. Preencha acima para divulgar o
                      rosto e o canal dos parceiros no topo da Página Inicial e no canto do site.
                    </div>
                  )}
                </div>
              </div>
            );
          })()}

          {/* TAB 2B-ALT: ANNOUNCEMENTS MANAGER */}
          {activeTab === 'announcements' && (() => {
            const ann = configDraft.announcement || {
              enabled: false,
              badge: 'Novidade Oficial',
              title: '',
              message: '',
              ctaLabel: '',
              ctaRoute: '/grupos',
              updatedAtIso: '',
            };

            const updateAnn = (patch: Partial<typeof ann>) => {
              setConfigDraft((prev) => ({
                ...prev,
                announcement: {
                  enabled: prev.announcement?.enabled ?? false,
                  badge: prev.announcement?.badge ?? 'Novidade Oficial',
                  title: prev.announcement?.title ?? '',
                  message: prev.announcement?.message ?? '',
                  ctaLabel: prev.announcement?.ctaLabel ?? '',
                  ctaRoute: prev.announcement?.ctaRoute ?? '/grupos',
                  updatedAtIso: prev.announcement?.updatedAtIso ?? '',
                  ...patch,
                },
              }));
            };

            const applyPreset = (preset: {
              badge: string;
              title: string;
              message: string;
              ctaLabel: string;
              ctaRoute: string;
            }) => {
              updateAnn({
                ...preset,
                enabled: true,
              });
            };

            const saveAnnouncement = async (forceEnabled?: boolean) => {
              const nextAnn = {
                ...ann,
                enabled: typeof forceEnabled === 'boolean' ? forceEnabled : ann.enabled,
                updatedAtIso: new Date().toISOString(),
              };
              const nextConfig: ChampionshipConfig = {
                ...configDraft,
                announcement: nextAnn,
              };
              setConfigDraft(nextConfig);
              await runAction(
                'save-announcement',
                async () => {
                  if (isPreviewDemo) {
                    await ensureChampionshipInitialized(false);
                  }
                  await saveChampionshipConfig(nextConfig);
                },
                nextAnn.enabled
                  ? 'Anúncio publicado em destaque no topo do site! Nenhuma inscrição ou participante foi alterado.'
                  : 'Anúncio ocultado do site público.',
              );
            };

            const deleteAnnouncement = async () => {
              const emptyAnn = {
                enabled: false,
                badge: 'Novidade Oficial',
                title: '',
                message: '',
                ctaLabel: '',
                ctaRoute: '/grupos',
                updatedAtIso: '',
              };
              const nextConfig: ChampionshipConfig = {
                ...configDraft,
                announcement: emptyAnn,
              };
              setConfigDraft(nextConfig);
              setConfirmDeleteAnnouncement(false);
              await runAction(
                'delete-announcement',
                async () => {
                  if (isPreviewDemo) {
                    await ensureChampionshipInitialized(false);
                  }
                  await saveChampionshipConfig(nextConfig);
                },
                'Anúncio excluído e removido do site público.',
              );
            };

            const hasAnnouncementContent = Boolean(
              ann.enabled || ann.title.trim() || ann.message.trim() || ann.ctaLabel.trim(),
            );

            return (
              <div className="space-y-6">
                <div className="border border-zinc-800/90 bg-[#0b0b0e] p-6 rounded-sm space-y-6">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-zinc-800/80 pb-4">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 text-xs font-medium text-amber-400">
                        <Megaphone className="w-4 h-4" />
                        <span>Comunicados em Destaque no Topo do Site</span>
                      </div>
                      <h2 className="font-display text-xl font-bold text-white">
                        Central de Anúncios
                      </h2>
                      <p className="text-xs text-zinc-400 max-w-2xl">
                        Publique, oculte ou exclua avisos em destaque para todos os visitantes (ex:
                        sorteio dos grupos, abertura de votação ou novidades). Totalmente seguro: não
                        altera inscrições nem participantes.
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {ann.enabled && (
                        <button
                          type="button"
                          disabled={Boolean(busyAction)}
                          onClick={() => void saveAnnouncement(false)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-zinc-300 border border-zinc-700 hover:border-zinc-500 rounded-sm disabled:opacity-45"
                        >
                          <EyeOff className="w-3.5 h-3.5" />
                          <span>Ocultar do Site</span>
                        </button>
                      )}
                      {hasAnnouncementContent &&
                        (confirmDeleteAnnouncement ? (
                          <div className="inline-flex items-center gap-1.5 border border-red-800/70 bg-red-950/30 px-2.5 py-1.5 rounded-sm text-xs">
                            <button
                              type="button"
                              disabled={Boolean(busyAction)}
                              onClick={() => void deleteAnnouncement()}
                              className="px-2.5 py-1 font-semibold bg-red-500 hover:bg-red-400 text-white rounded-sm"
                            >
                              Confirmar Exclusão
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteAnnouncement(false)}
                              className="px-2 py-1 text-zinc-300 hover:text-white"
                            >
                              Cancelar
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={Boolean(busyAction)}
                            onClick={() => setConfirmDeleteAnnouncement(true)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-red-300 border border-red-900/50 hover:border-red-700 rounded-sm disabled:opacity-45"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Excluir Anúncio</span>
                          </button>
                        ))}
                      <button
                        type="button"
                        disabled={
                          Boolean(busyAction) || (!ann.title.trim() && !ann.message.trim())
                        }
                        onClick={() => void saveAnnouncement(true)}
                        className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold bg-amber-400 hover:bg-amber-300 disabled:opacity-45 text-zinc-950 rounded-sm transition-colors"
                      >
                        <Megaphone className="w-3.5 h-3.5" />
                        <span>
                          {busyAction === 'save-announcement'
                            ? 'Publicando...'
                            : 'Publicar Anúncio em Destaque'}
                        </span>
                      </button>
                    </div>
                  </div>

                  {/* Quick 1-click announcement templates */}
                  <div className="space-y-2 text-xs">
                    <p className="text-zinc-400">Modelos rápidos (clique para preencher):</p>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          applyPreset({
                            badge: 'Sorteio dos Grupos',
                            title: 'Sorteio oficial dos grupos realizado!',
                            message:
                              'As chaves A–H foram definidas! Confira em qual grupo cada editor caiu e prepare-se para a votação.',
                            ctaLabel: 'Ver Grupos Sorteados',
                            ctaRoute: '/grupos',
                          })
                        }
                        className="px-3 py-1.5 border border-zinc-800 bg-[#121216] hover:border-amber-400/60 text-zinc-200 rounded-sm transition-colors"
                      >
                        Sorteio dos Grupos Realizado
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          applyPreset({
                            badge: 'Aviso ao Vivo',
                            title: 'Sorteio dos grupos hoje!',
                            message:
                              'Em breve vamos realizar o sorteio oficial das chaves A–H. Garanta sua inscrição antes do encerramento.',
                            ctaLabel: 'Ir para Inscrição',
                            ctaRoute: '/inscricao',
                          })
                        }
                        className="px-3 py-1.5 border border-zinc-800 bg-[#121216] hover:border-amber-400/60 text-zinc-200 rounded-sm transition-colors"
                      >
                        Aviso de Sorteio em Breve
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          applyPreset({
                            badge: 'Votação Aberta',
                            title: 'Votação oficial liberada em todos os grupos!',
                            message:
                              'Assista às edições e registre seu voto em cada grupo aberto (1 voto por dispositivo).',
                            ctaLabel: 'Votar Agora',
                            ctaRoute: '/grupos',
                          })
                        }
                        className="px-3 py-1.5 border border-zinc-800 bg-[#121216] hover:border-amber-400/60 text-zinc-200 rounded-sm transition-colors"
                      >
                        Votação Aberta
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          applyPreset({
                            badge: 'Mata-Mata',
                            title: 'Chaveamento das Oitavas atualizado!',
                            message:
                              'Os classificados da Fase de Grupos já estão no mata-mata (1º × 2º). Confira os duelos e vote!',
                            ctaLabel: 'Abrir Chaveamento',
                            ctaRoute: '/chaveamento',
                          })
                        }
                        className="px-3 py-1.5 border border-zinc-800 bg-[#121216] hover:border-amber-400/60 text-zinc-200 rounded-sm transition-colors"
                      >
                        Chaveamento Atualizado
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          applyPreset({
                            badge: 'Edição Ano Novo',
                            title: 'Pré-inscrição da Edição de Ano Novo aberta!',
                            message:
                              'Quem ainda não participou desta temporada recebe prioridade na fila da próxima edição. Garanta seu lugar!',
                            ctaLabel: 'Fazer Pré-Inscrição',
                            ctaRoute: '/inscricao',
                          })
                        }
                        className="px-3 py-1.5 border border-zinc-800 bg-[#121216] hover:border-amber-400/60 text-zinc-200 rounded-sm transition-colors"
                      >
                        Pré-Inscrição Ano Novo
                      </button>
                    </div>
                  </div>

                  {/* Form Fields */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                    <div>
                      <label className="block text-zinc-400 mb-1.5">Etiqueta de destaque</label>
                      <input
                        type="text"
                        maxLength={40}
                        value={ann.badge}
                        onChange={(e) => updateAnn({ badge: e.target.value })}
                        placeholder="Ex: Sorteio dos Grupos, Novidade Oficial..."
                        className="w-full px-3.5 py-2.5 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-zinc-400 mb-1.5">
                        Título principal do anúncio *
                      </label>
                      <input
                        type="text"
                        maxLength={120}
                        value={ann.title}
                        onChange={(e) => updateAnn({ title: e.target.value })}
                        placeholder="Ex: Sorteio dos grupos acontece hoje às 20h!"
                        className="w-full px-3.5 py-2.5 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                      />
                    </div>
                  </div>

                  <div className="text-xs">
                    <label className="block text-zinc-400 mb-1.5">Mensagem / Detalhes</label>
                    <textarea
                      rows={3}
                      maxLength={500}
                      value={ann.message}
                      onChange={(e) => updateAnn({ message: e.target.value })}
                      placeholder="Escreva a novidade que aparecerá em destaque para quem abrir o site..."
                      className="w-full px-3.5 py-2.5 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                    <div>
                      <label className="block text-zinc-400 mb-1.5">
                        Texto do botão (opcional)
                      </label>
                      <input
                        type="text"
                        maxLength={40}
                        value={ann.ctaLabel}
                        onChange={(e) => updateAnn({ ctaLabel: e.target.value })}
                        placeholder="Ex: Ver Grupos Sorteados (deixe vazio p/ sem botão)"
                        className="w-full px-3.5 py-2.5 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-zinc-400 mb-1.5">
                        Página de destino do botão
                      </label>
                      <select
                        value={ann.ctaRoute}
                        onChange={(e) => updateAnn({ ctaRoute: e.target.value })}
                        className="w-full px-3.5 py-2.5 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                      >
                        <option value="/grupos">Grupos e Votação (/grupos)</option>
                        <option value="/chaveamento">Chaveamento Mata-Mata (/chaveamento)</option>
                        <option value="/inscricao">Inscrição (/inscricao)</option>
                        <option value="/resultados">Resultados (/resultados)</option>
                        <option value="/regulamento">Regulamento (/regulamento)</option>
                        <option value="">Sem link</option>
                      </select>
                    </div>
                  </div>

                  <label className="inline-flex items-center gap-2.5 text-xs text-zinc-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={ann.enabled}
                      onChange={(e) => updateAnn({ enabled: e.target.checked })}
                      className="accent-amber-400 w-4 h-4"
                    />
                    <span>Exibir este anúncio em destaque no topo do site público</span>
                  </label>
                </div>

                {/* Live Preview */}
                <div className="space-y-2.5">
                  <p className="text-xs text-zinc-400 font-medium">
                    Prévia de como aparecerá em destaque na tela:
                  </p>
                  {ann.title.trim() || ann.message.trim() ? (
                    <AnnouncementBanner announcement={ann} previewMode />
                  ) : (
                    <div className="border border-dashed border-zinc-800 bg-[#08080a] p-6 rounded-sm text-center text-xs text-zinc-500">
                      Preencha um título ou clique em um dos modelos acima para visualizar o destaque.
                    </div>
                  )}
                </div>

                {/* Shortcut to Dedicated Parceiros Tab */}
                <div className="border border-zinc-800/90 bg-[#0b0b0e] p-5 rounded-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 text-xs font-medium text-amber-400">
                      <Youtube className="w-4 h-4" />
                      <span>
                        {(configDraft.partnerYoutubers || []).length}/16 parceiros cadastrados
                      </span>
                    </div>
                    <p className="text-sm font-semibold text-white">
                      YouTubers Parceiros agora têm uma aba dedicada no menu
                    </p>
                    <p className="text-xs text-zinc-400">
                      Edite nomes, troque ou puxe a foto/rosto do canal e reordene a lista de
                      parceiros em um só lugar.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('partners')}
                    className="px-4 py-2.5 text-xs font-semibold bg-zinc-100 hover:bg-white text-zinc-950 rounded-sm whitespace-nowrap shrink-0"
                  >
                    Abrir Aba Parceiros →
                  </button>
                </div>
              </div>
            );
          })()}

          {/* TAB 2C: FAIR & DRAMATIC GROUP DRAW (SORTEIO DE GRUPOS) */}
          {activeTab === 'draw' && (() => {
            const realEditors = participants.filter((p) => !p.isDemo);
            const exampleSlots = participants.filter((p) => p.isDemo);
            const approvedWaiting = registrations.filter(
              (r) => r.status === 'approved' && !r.assignedGroupId,
            );

            return (
              <div className="space-y-6">
                <div className="border border-zinc-800/90 bg-[#0b0b0e] p-6 rounded-sm space-y-5">
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-zinc-800/80 pb-5">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 text-xs font-medium text-amber-400">
                        <Dices className="w-4 h-4" />
                        <span>Sorteio Aleatório & Justo · Palco ao Vivo p/ Anúncio no Canal</span>
                      </div>
                      <h2 className="font-display text-xl font-bold text-white">
                        Sorteio Oficial dos Grupos (A–H)
                      </h2>
                      <p className="text-xs text-zinc-400 max-w-2xl leading-relaxed">
                        Use o <span className="text-amber-300 font-medium">Palco Dramático</span> para
                        revelar 1 por 1 com roleta e som para anunciar no canal @JPEdits00, ou gere o
                        sorteio instantâneo usando <span className="text-zinc-200">crypto.getRandomValues()</span>.
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                      <button
                        type="button"
                        disabled={
                          Boolean(busyAction) ||
                          (drawSource === 'approved_waiting'
                            ? approvedWaiting.length === 0
                            : participants.length === 0)
                        }
                        onClick={() => openDramaticDrawStage(drawSource)}
                        className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold bg-amber-400 hover:bg-amber-300 disabled:opacity-45 text-zinc-950 rounded-sm transition-colors"
                      >
                        <Sparkles className="w-4 h-4" />
                        <span>Abrir Palco de Sorteio Dramático (Live)</span>
                      </button>

                      {drawSource === 'participants' && (
                        <button
                          type="button"
                          disabled={isDrawing || Boolean(busyAction) || participants.length === 0}
                          onClick={() => triggerFairDrawPreview()}
                          className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold border border-zinc-700 hover:border-zinc-500 bg-[#121216] disabled:opacity-45 text-zinc-100 rounded-sm transition-colors"
                        >
                          <Shuffle className={`w-4 h-4 ${isDrawing ? 'animate-spin' : ''}`} />
                          <span>
                            {isDrawing
                              ? 'Sorteando...'
                              : drawDraft
                                ? 'Prévia Instantânea Novamente'
                                : 'Prévia Instantânea'}
                          </span>
                        </button>
                      )}

                      {drawDraft && drawSource === 'participants' && (
                        <button
                          type="button"
                          disabled={isDrawing || Boolean(busyAction)}
                          onClick={() => {
                            const assignments: Array<{
                              participantId: string;
                              groupId: string;
                              slotOrder: number;
                            }> = [];
                            for (const bucket of drawDraft) {
                              bucket.members.forEach((member, idx) => {
                                assignments.push({
                                  participantId: member.id,
                                  groupId: bucket.group.id,
                                  slotOrder: idx + 1,
                                });
                              });
                            }
                            void runAction(
                              'save-group-draw',
                              async () => {
                                if (isPreviewDemo) {
                                  await ensureChampionshipInitialized(true);
                                }
                                await applyGroupDrawAssignments(assignments);
                                if (drawRemovedIds.length > 0) {
                                  const toRemove = participants.filter((p) =>
                                    drawRemovedIds.includes(p.id),
                                  );
                                  if (toRemove.length > 0) {
                                    await removeExampleParticipants(toRemove);
                                  }
                                }
                              },
                              `Sorteio (${drawSeed}) salvo e publicado ao vivo nos 8 grupos!`,
                            );
                          }}
                          className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold bg-zinc-100 hover:bg-white disabled:opacity-45 text-zinc-950 rounded-sm transition-colors"
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          <span>
                            {busyAction === 'save-group-draw'
                              ? 'Salvando sorteio...'
                              : 'Salvar Sorteio no Banco'}
                          </span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Draw Source Selector (Approved Waiting Announcement vs Existing Participants) */}
                  <div className="space-y-3 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-zinc-400">Quem será sorteado:</span>
                      <button
                        type="button"
                        onClick={() => setDrawSource('approved_waiting')}
                        className={`px-3 py-1.5 rounded-sm border transition-colors ${
                          drawSource === 'approved_waiting'
                            ? 'bg-amber-400 border-amber-400 text-zinc-950 font-semibold'
                            : 'border-zinc-800 bg-[#121216] text-zinc-300 hover:text-white'
                        }`}
                      >
                        Aprovados s/ Grupo (Anúncio) · {approvedWaiting.length}
                      </button>
                      <button
                        type="button"
                        onClick={() => setDrawSource('participants')}
                        className={`px-3 py-1.5 rounded-sm border transition-colors ${
                          drawSource === 'participants'
                            ? 'bg-zinc-100 border-zinc-100 text-zinc-950 font-semibold'
                            : 'border-zinc-800 bg-[#121216] text-zinc-400 hover:text-white'
                        }`}
                      >
                        Participantes Atuais dos Grupos ({realEditors.length} reais)
                      </button>
                    </div>

                    {drawSource === 'participants' && (
                      <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-zinc-400">Modo:</span>
                          <button
                            type="button"
                            onClick={() => setDrawMode('real_only')}
                            className={`px-3 py-1.5 rounded-sm border transition-colors ${
                              drawMode === 'real_only'
                                ? 'bg-zinc-100 border-zinc-100 text-zinc-950 font-semibold'
                                : 'border-zinc-800 bg-[#121216] text-zinc-400 hover:text-white'
                            }`}
                          >
                            Sortear editores reais ({realEditors.length}) · Exemplos só nos vazios ({exampleSlots.length})
                          </button>
                          <button
                            type="button"
                            onClick={() => setDrawMode('all')}
                            className={`px-3 py-1.5 rounded-sm border transition-colors ${
                              drawMode === 'all'
                                ? 'bg-zinc-100 border-zinc-100 text-zinc-950 font-semibold'
                                : 'border-zinc-800 bg-[#121216] text-zinc-400 hover:text-white'
                            }`}
                          >
                            Embaralhar tudo ({participants.length})
                          </button>
                        </div>

                        {drawSeed && (
                          <div className="font-mono-tabular text-[11px] text-amber-400 border border-amber-500/40 bg-[#121216] px-3 py-1.5 rounded-sm">
                            Semente de auditoria: {drawSeed}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {/* Preview Board of Draw Result (or Current Groups if not rolled yet) */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  {(drawDraft
                    ? drawDraft
                    : groups.map((g) => ({
                        group: g,
                        members: participants
                          .filter((p) => p.groupId === g.id)
                          .sort((a, b) => a.slotOrder - b.slotOrder),
                      }))
                  ).map(({ group, members }) => (
                    <div
                      key={group.id}
                      className={`border rounded-sm p-4 space-y-3 bg-[#0b0b0e] transition-colors ${
                        drawDraft ? 'border-amber-500/40' : 'border-zinc-800/80'
                      }`}
                    >
                      <div className="flex items-center justify-between border-b border-zinc-800/80 pb-2.5">
                        <h3 className="font-display text-sm font-bold text-white">{group.name}</h3>
                        <span className="font-mono-tabular text-[11px] text-zinc-500">
                          {members.filter((m) => !m.isDemo).length} reais · {members.length} total
                        </span>
                      </div>

                      <div className="space-y-2">
                        {members.map((m, idx) => (
                          <div
                            key={m.id}
                            className={`flex items-center gap-2 px-2.5 py-2 rounded-sm border text-xs ${
                              m.isDemo
                                ? 'border-dashed border-zinc-800/80 bg-[#08080a] text-zinc-500'
                                : 'border-zinc-800 bg-[#121216] text-zinc-100'
                            }`}
                          >
                            <span className="font-mono-tabular text-[10px] text-zinc-500 w-4 shrink-0">
                              #{idx + 1}
                            </span>
                            <ParticipantAvatar
                              name={m.name}
                              channelName={m.channelName}
                              avatarUrl={m.avatarUrl}
                              channelUrl={m.channelUrl}
                              youtubeUrl={m.youtubeUrl}
                              sizeClass="w-6 h-6"
                            />
                            <span className="truncate flex-1">{m.name}</span>
                            {m.isDemo && (
                              <span className="text-[10px] font-mono-tabular text-zinc-600 shrink-0">
                                Exemplo
                              </span>
                            )}
                          </div>
                        ))}
                        {members.length === 0 && (
                          <p className="text-xs text-zinc-600 py-2 text-center">Grupo vazio</p>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })()}

          {/* TAB 3: GROUPS MANAGEMENT */}
          {activeTab === 'groups' && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-zinc-400">
                  Organize as chaves, sorteie os editores e gerencie os grupos do torneio.
                </p>
                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    disabled={isDrawing || Boolean(busyAction) || participants.length === 0}
                    onClick={() => triggerFairDrawPreview('real_only', true)}
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-amber-400 hover:bg-amber-300 disabled:opacity-45 text-zinc-950 rounded-sm"
                  >
                    <Shuffle className="w-3.5 h-3.5" />
                    <span>Sortear Todos nos Grupos</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const nextOrder = groups.length + 1;
                      setEditingGroup({
                        id: `g_${Date.now()}`,
                        letter: String.fromCharCode(64 + Math.min(26, nextOrder)),
                        name: `Grupo ${String.fromCharCode(64 + Math.min(26, nextOrder))}`,
                        order: nextOrder,
                        votingStatus: 'scheduled',
                        votingOpensAt: '',
                        votingClosesAt: '',
                        allowVoteChange: false,
                        resultsPublished: false,
                        qualifiedCount: 2,
                      });
                      setIsGroupModalOpen(true);
                    }}
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-zinc-100 hover:bg-white text-zinc-950 rounded-sm"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Novo Grupo</span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                {groups.map((g) => {
                  const members = participants
                    .filter((p) => p.groupId === g.id)
                    .sort((a, b) => a.slotOrder - b.slotOrder);
                  return (
                    <div
                      key={g.id}
                      className="border border-zinc-800/80 bg-[#0b0b0e] rounded-sm p-5 space-y-4"
                    >
                      <div className="flex items-center justify-between border-b border-zinc-800/80 pb-3">
                        <div>
                          <p className="text-[11px] font-mono-tabular text-zinc-500">
                            Ordem #{g.order} · Chave {g.letter} · Classifica {g.qualifiedCount}
                          </p>
                          <h3 className="font-display text-lg font-semibold text-white">
                            {g.name}
                          </h3>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingGroup(g);
                              setIsGroupModalOpen(true);
                            }}
                            className="px-3 py-1.5 text-xs text-zinc-200 border border-zinc-700 hover:border-zinc-500 rounded-sm"
                          >
                            Editar
                          </button>
                          <button
                            type="button"
                            disabled={isPreviewDemo || Boolean(busyAction)}
                            onClick={() =>
                              void runAction(
                                `del-grp-${g.id}`,
                                () => deleteGroup(g.id),
                                `${g.name} removido.`,
                              )
                            }
                            aria-label={`Excluir ${g.name}`}
                            className="p-1.5 text-zinc-400 hover:text-red-400 border border-zinc-800 rounded-sm disabled:opacity-40"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="space-y-2">
                        {members.map((m) => (
                          <div
                            key={m.id}
                            className="flex items-center justify-between gap-3 px-3 py-2 bg-[#121216] border border-zinc-800/70 rounded-sm text-xs"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <ParticipantAvatar
                                name={m.name}
                                channelName={m.channelName}
                                avatarUrl={m.avatarUrl}
                                channelUrl={m.channelUrl}
                                youtubeUrl={m.youtubeUrl}
                                sizeClass="w-6 h-6"
                              />
                              <span className="font-mono-tabular text-zinc-500">
                                #{m.slotOrder}
                              </span>
                              <span className="text-zinc-100 truncate">{m.name}</span>
                            </div>
                            <button
                              type="button"
                              onClick={() => openParticipantEditor(m)}
                              className="text-zinc-400 hover:text-white shrink-0"
                            >
                              Editar
                            </button>
                          </div>
                        ))}
                        {members.length === 0 && (
                          <p className="text-xs text-zinc-500 py-3">
                            Nenhum participante neste grupo.
                          </p>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* TAB 4: KNOCKOUT BRACKET (OITAVAS -> QUARTAS -> SEMIS -> FINAL) */}
          {activeTab === 'knockout' && (
            <div className="space-y-6">
              <div className="border border-zinc-800/80 bg-[#0b0b0e] p-5 rounded-sm flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="space-y-1">
                  <h2 className="font-display text-lg font-semibold text-white">
                    Chaveamento Eliminatório (Oitavas → Final)
                  </h2>
                  <p className="text-xs text-zinc-400">
                    Cruzamento olímpico 1º vs 2º de grupos distintos (1 voto por dispositivo em cada
                    confronto). Puxe os 16 classificados ou avance os vencedores até a Final.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                  <button
                    type="button"
                    disabled={Boolean(busyAction)}
                    onClick={() => {
                      const nextUnlocked = !configDraft.knockoutUnlocked;
                      const nextConfig: ChampionshipConfig = {
                        ...configDraft,
                        knockoutUnlocked: nextUnlocked,
                      };
                      setConfigDraft(nextConfig);
                      void runAction(
                        'toggle-ko-unlock',
                        async () => {
                          if (isPreviewDemo) await ensureChampionshipInitialized(false);
                          await saveChampionshipConfig(nextConfig);
                        },
                        nextUnlocked
                          ? 'Página pública /chaveamento LIBERADA manualmente para os visitantes!'
                          : 'Página pública /chaveamento voltará a abrir somente após todos os 8 grupos finalizarem.',
                      );
                    }}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-sm border transition-colors whitespace-nowrap ${
                      isKnockoutStageUnlocked(configDraft, groups, matchups, isPreviewDemo, nowMs)
                        ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-300'
                        : 'bg-zinc-900 border-zinc-700 text-zinc-300 hover:border-amber-400/60'
                    }`}
                  >
                    <Lock className="w-3.5 h-3.5" />
                    <span>
                      {configDraft.knockoutUnlocked
                        ? 'Mata-Mata Liberado (Manual)'
                        : isKnockoutStageUnlocked(
                              configDraft,
                              groups,
                              matchups,
                              isPreviewDemo,
                              nowMs,
                            )
                          ? 'Mata-Mata Liberado (Automático)'
                          : 'Liberar Mata-Mata ao Público'}
                    </span>
                  </button>

                  {!matchupsPersisted && !isPreviewDemo && (
                    <button
                      type="button"
                      disabled={Boolean(busyAction)}
                      onClick={() =>
                        void runAction(
                          'init-matchups',
                          () => initializeMatchupsInFirestore(),
                          '15 confrontos eliminatórios criados no banco.',
                        )
                      }
                      className="px-3.5 py-2 text-xs font-medium text-zinc-200 border border-zinc-700 hover:border-zinc-500 rounded-sm"
                    >
                      Gerar 15 Confrontos
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={Boolean(busyAction) || participants.length === 0}
                    onClick={() =>
                      void runAction(
                        'populate-r16',
                        async () => {
                          if (isPreviewDemo) {
                            await ensureChampionshipInitialized(true);
                          } else if (!matchupsPersisted) {
                            await initializeMatchupsInFirestore();
                          }
                          await populateRoundOf16FromGroups(groups, participants, votes, matchups);
                        },
                        '16 classificados dos grupos (1º e 2º de A–H) preenchidos nas Oitavas de Final.',
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-zinc-100 hover:bg-white text-zinc-950 rounded-sm disabled:opacity-40"
                  >
                    <Trophy className="w-3.5 h-3.5" />
                    <span>Puxar 16 Classificados para Oitavas</span>
                  </button>

                  <button
                    type="button"
                    disabled={exportingBracketId === 'full'}
                    onClick={() => {
                      setExportingBracketId('full');
                      void exportFullBracketPng({ config, matchups, participants }).finally(() =>
                        setExportingBracketId(null),
                      );
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-amber-400 hover:bg-amber-300 disabled:opacity-45 text-zinc-950 rounded-sm whitespace-nowrap"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    <span>
                      {exportingBracketId === 'full' ? 'Gerando PNG...' : 'Baixar Foto (PNG)'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => navigate('/chaveamento')}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs text-zinc-300 border border-zinc-800 hover:border-zinc-600 rounded-sm"
                  >
                    <span>Ver Chaveamento</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Knockout Stage Filter */}
              <div className="inline-flex flex-wrap items-center gap-1 p-1 border border-zinc-800 bg-[#0b0b0e] rounded-sm">
                {KNOCKOUT_STAGES.map((st) => {
                  const active = knockoutStageFilter === st.id;
                  return (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => setKnockoutStageFilter(st.id)}
                      className={`px-3.5 py-1.5 text-xs font-medium rounded-sm transition-colors ${
                        active ? 'bg-zinc-100 text-zinc-950' : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      {st.label} ({st.count})
                    </button>
                  );
                })}
              </div>

              <div className="space-y-4">
                {matchups
                  .filter((m) => m.stage === knockoutStageFilter)
                  .map((m) => {
                    const { totalVotes, standings } = computeMatchupStandings(
                      m,
                      participants,
                      votes,
                    );
                    const partA = participants.find((p) => p.id === m.participantAId);
                    const partB = participants.find((p) => p.id === m.participantBId);

                    const ensureMatchupsReady = async () => {
                      if (isPreviewDemo) {
                        await ensureChampionshipInitialized(true);
                      } else if (!matchupsPersisted) {
                        await initializeMatchupsInFirestore();
                      }
                    };

                    return (
                      <div
                        key={m.id}
                        className="border border-zinc-800/80 bg-[#0b0b0e] rounded-sm p-5 space-y-4"
                      >
                        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-zinc-800/80 pb-3">
                          <div>
                            <div className="flex items-center gap-2 text-xs text-zinc-500">
                              <span className="font-mono-tabular uppercase">{m.id}</span>
                              <span>·</span>
                              <span className="font-mono-tabular text-zinc-300">
                                {totalVotes} votos
                              </span>
                              <span>·</span>
                              <span>
                                {m.resultsPublished ? 'Publicado' : 'Oculto'}
                              </span>
                            </div>
                            <h3 className="font-display text-lg font-semibold text-white">
                              {m.label}
                              {ROUND_OF_16_SEEDS[m.id] ? (
                                <span className="ml-2 text-xs font-normal text-zinc-400">
                                  ({ROUND_OF_16_SEEDS[m.id].seedA} × {ROUND_OF_16_SEEDS[m.id].seedB})
                                </span>
                              ) : null}
                            </h3>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            {(['scheduled', 'open', 'closed'] as VotingStatus[]).map((st) => (
                              <button
                                key={st}
                                type="button"
                                disabled={Boolean(busyAction)}
                                onClick={() =>
                                  void runAction(
                                    `m-status-${m.id}`,
                                    async () => {
                                      await ensureMatchupsReady();
                                      await upsertMatchup({ ...m, votingStatus: st });
                                    },
                                    `${m.label} atualizado.`,
                                  )
                                }
                                className={`px-3 py-1.5 text-xs font-medium rounded-sm border transition-colors ${
                                  m.votingStatus === st
                                    ? 'bg-zinc-100 border-zinc-100 text-zinc-950'
                                    : 'bg-[#121216] border-zinc-800 text-zinc-400 hover:text-white'
                                }`}
                              >
                                {st === 'open'
                                  ? 'Abrir Votação'
                                  : st === 'closed'
                                    ? 'Encerrar'
                                    : 'Agendar'}
                              </button>
                            ))}

                            <button
                              type="button"
                              disabled={Boolean(busyAction)}
                              onClick={() =>
                                void runAction(
                                  `m-pub-${m.id}`,
                                  async () => {
                                    await ensureMatchupsReady();
                                    await publishMatchupResults(
                                      m,
                                      participants,
                                      votes,
                                      !m.resultsPublished,
                                    );
                                  },
                                  m.resultsPublished
                                    ? `Resultado de ${m.label} ocultado.`
                                    : `Resultado de ${m.label} publicado oficialmente.`,
                                )
                              }
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-sm border border-zinc-700 bg-[#121216] text-zinc-200 hover:border-zinc-500"
                            >
                              {m.resultsPublished ? (
                                <>
                                  <EyeOff className="w-3.5 h-3.5" />
                                  <span>Ocultar</span>
                                </>
                              ) : (
                                <>
                                  <Eye className="w-3.5 h-3.5" />
                                  <span>Publicar</span>
                                </>
                              )}
                            </button>

                            <button
                              type="button"
                              disabled={exportingBracketId === m.id}
                              onClick={() => {
                                setExportingBracketId(m.id);
                                const seeds = ROUND_OF_16_SEEDS[m.id] || {
                                  seedA: 'Lado A',
                                  seedB: 'Lado B',
                                };
                                void exportMatchupCardPng({
                                  config,
                                  matchup: m,
                                  participantA: partA,
                                  participantB: partB,
                                  seedA: seeds.seedA,
                                  seedB: seeds.seedB,
                                }).finally(() => setExportingBracketId(null));
                              }}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-sm border border-zinc-700 bg-[#121216] text-amber-300 hover:border-amber-400/60"
                            >
                              <Camera className="w-3.5 h-3.5" />
                              <span>{exportingBracketId === m.id ? 'Gerando...' : 'Foto (PNG)'}</span>
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                          <div>
                            <label className="block text-zinc-400 mb-1.5">Participante A</label>
                            <select
                              disabled={Boolean(busyAction)}
                              value={m.participantAId}
                              onChange={(e) =>
                                void runAction(
                                  `m-pa-${m.id}`,
                                  async () => {
                                    await ensureMatchupsReady();
                                    await upsertMatchup({
                                      ...m,
                                      participantAId: e.target.value,
                                    });
                                  },
                                  `Participante A de ${m.label} atualizado.`,
                                )
                              }
                              className="w-full px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                            >
                              <option value="">A definir</option>
                              {participants.map((p) => (
                                <option key={p.id} value={p.id}>
                                  {p.name} ({p.groupId.toUpperCase()})
                                </option>
                              ))}
                            </select>
                          </div>

                          <div>
                            <label className="block text-zinc-400 mb-1.5">Participante B</label>
                            <select
                              disabled={Boolean(busyAction)}
                              value={m.participantBId}
                              onChange={(e) =>
                                void runAction(
                                  `m-pb-${m.id}`,
                                  async () => {
                                    await ensureMatchupsReady();
                                    await upsertMatchup({
                                      ...m,
                                      participantBId: e.target.value,
                                    });
                                  },
                                  `Participante B de ${m.label} atualizado.`,
                                )
                              }
                              className="w-full px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                            >
                              <option value="">A definir</option>
                              {participants.map((p) => (
                                <option key={p.id} value={p.id}>
                                  {p.name} ({p.groupId.toUpperCase()})
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>

                        {standings.length > 0 && (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                            {standings.map((s) => (
                              <div
                                key={s.participantId}
                                className="px-3.5 py-2 border border-zinc-800/80 bg-[#08080a] rounded-sm flex items-center justify-between gap-2"
                              >
                                <span className="truncate text-zinc-200">{s.participantName}</span>
                                <span className="font-mono-tabular text-zinc-400 shrink-0">
                                  {s.votes} ({s.percentage.toFixed(0)}%)
                                </span>
                              </div>
                            ))}
                          </div>
                        )}

                        {(partA || partB) && (
                          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-zinc-800/70 text-xs">
                            <span className="text-zinc-500">
                              {m.winnerId
                                ? `Vencedor definido: ${participants.find((p) => p.id === m.winnerId)?.name || m.winnerId}`
                                : 'Defina o vencedor para avançar na chave:'}
                            </span>

                            <div className="flex flex-wrap items-center gap-2">
                              {partA && (
                                <button
                                  type="button"
                                  disabled={Boolean(busyAction)}
                                  onClick={() =>
                                    void runAction(
                                      `m-win-a-${m.id}`,
                                      async () => {
                                        await ensureMatchupsReady();
                                        await advanceWinnerToNextMatchup(m, partA.id, matchups);
                                      },
                                      m.stage === 'final'
                                        ? `${partA.name} definido como Campeão do CAMP JP.`
                                        : `${partA.name} avançou para a próxima fase.`,
                                    )
                                  }
                                  className={`px-3 py-1.5 rounded-sm border transition-colors ${
                                    m.winnerId === partA.id
                                      ? 'bg-zinc-100 border-zinc-100 text-zinc-950 font-semibold'
                                      : 'border-zinc-700 text-zinc-200 hover:border-zinc-500'
                                  }`}
                                >
                                  {m.stage === 'final'
                                    ? `Campeão: ${partA.name}`
                                    : `Avançar ${partA.name}`}
                                </button>
                              )}

                              {partB && (
                                <button
                                  type="button"
                                  disabled={Boolean(busyAction)}
                                  onClick={() =>
                                    void runAction(
                                      `m-win-b-${m.id}`,
                                      async () => {
                                        await ensureMatchupsReady();
                                        await advanceWinnerToNextMatchup(m, partB.id, matchups);
                                      },
                                      m.stage === 'final'
                                        ? `${partB.name} definido como Campeão do CAMP JP.`
                                        : `${partB.name} avançou para a próxima fase.`,
                                    )
                                  }
                                  className={`px-3 py-1.5 rounded-sm border transition-colors ${
                                    m.winnerId === partB.id
                                      ? 'bg-zinc-100 border-zinc-100 text-zinc-950 font-semibold'
                                      : 'border-zinc-700 text-zinc-200 hover:border-zinc-500'
                                  }`}
                                >
                                  {m.stage === 'final'
                                    ? `Campeão: ${partB.name}`
                                    : `Avançar ${partB.name}`}
                                </button>
                              )}
                            </div>
                          </div>
                        )}

                        {/* Per-matchup Schedule & Vote Reset */}
                        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 pt-2 border-t border-zinc-800/70 text-xs items-end">
                          <div className="md:col-span-4">
                            <label className="block text-zinc-500 mb-1">Abertura do confronto</label>
                            <input
                              type="datetime-local"
                              disabled={Boolean(busyAction)}
                              value={toDatetimeLocalValue(m.votingOpensAt)}
                              onChange={(e) => {
                                const iso = e.target.value
                                  ? new Date(e.target.value).toISOString()
                                  : '';
                                void runAction(
                                  `m-open-at-${m.id}`,
                                  async () => {
                                    await ensureMatchupsReady();
                                    await upsertMatchup({ ...m, votingOpensAt: iso });
                                  },
                                  `Abertura de ${m.label} atualizada.`,
                                );
                              }}
                              className="w-full px-3 py-1.5 bg-[#121216] border border-zinc-800 rounded-sm text-zinc-200 font-mono-tabular"
                            />
                          </div>
                          <div className="md:col-span-4">
                            <label className="block text-zinc-500 mb-1">Encerramento do confronto</label>
                            <input
                              type="datetime-local"
                              disabled={Boolean(busyAction)}
                              value={toDatetimeLocalValue(m.votingClosesAt)}
                              onChange={(e) => {
                                const iso = e.target.value
                                  ? new Date(e.target.value).toISOString()
                                  : '';
                                void runAction(
                                  `m-close-at-${m.id}`,
                                  async () => {
                                    await ensureMatchupsReady();
                                    await upsertMatchup({ ...m, votingClosesAt: iso });
                                  },
                                  `Encerramento de ${m.label} atualizado.`,
                                );
                              }}
                              className="w-full px-3 py-1.5 bg-[#121216] border border-zinc-800 rounded-sm text-zinc-200 font-mono-tabular"
                            />
                          </div>
                          <div className="md:col-span-2">
                            <label className="w-full flex items-center justify-between px-3 py-1.5 border border-zinc-800 bg-[#121216] rounded-sm cursor-pointer">
                              <span className="text-zinc-300">Trocar voto</span>
                              <input
                                type="checkbox"
                                disabled={Boolean(busyAction)}
                                checked={m.allowVoteChange}
                                onChange={(e) =>
                                  void runAction(
                                    `m-chg-${m.id}`,
                                    async () => {
                                      await ensureMatchupsReady();
                                      await upsertMatchup({ ...m, allowVoteChange: e.target.checked });
                                    },
                                    `Troca de voto ${e.target.checked ? 'habilitada' : 'desabilitada'} em ${m.label}.`,
                                  )
                                }
                                className="accent-zinc-200 w-3.5 h-3.5"
                              />
                            </label>
                          </div>
                          <div className="md:col-span-2 flex justify-end">
                            {confirmVoteResetScope === `m:${m.id}` ? (
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={Boolean(busyAction)}
                                  onClick={() => {
                                    setConfirmVoteResetScope(null);
                                    void runAction(
                                      `clear-v-${m.id}`,
                                      async () => {
                                        await clearVotesForContests({
                                          contestIds: [m.id],
                                          groups,
                                          matchups,
                                          participants,
                                        });
                                      },
                                      `Votos de ${m.label} limpos com sucesso.`,
                                    );
                                  }}
                                  className="px-2.5 py-1.5 text-xs font-semibold bg-red-500 hover:bg-red-400 text-white rounded-sm"
                                >
                                  Confirmar
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmVoteResetScope(null)}
                                  className="px-2 py-1.5 text-xs text-zinc-400 hover:text-white"
                                >
                                  Não
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                disabled={Boolean(busyAction) || totalVotes === 0}
                                onClick={() => setConfirmVoteResetScope(`m:${m.id}`)}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs text-red-300 border border-red-900/50 hover:border-red-700 rounded-sm disabled:opacity-35"
                              >
                                <Trash2 className="w-3 h-3" />
                                <span>Limpar votos</span>
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
              </div>
            </div>
          )}

          {/* TAB 5: VOTING & PUBLICATION CONTROLS */}
          {activeTab === 'voting' && (
            <div className="space-y-6">
              {/* UNIFIED 8-GROUP SCHEDULE & BATCH CONTROLS */}
              <div className="border border-zinc-800/90 bg-[#0b0b0e] p-5 rounded-sm space-y-5">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-zinc-800/80 pb-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 text-xs font-medium text-amber-400">
                      <Clock className="w-3.5 h-3.5" />
                      <span>Início, Fim e Cronômetro de Todos os 8 Grupos (A–H)</span>
                    </div>
                    <p className="text-xs text-zinc-400">
                      Defina em um só lugar quando os 8 grupos abrem e fecham. Se a data de início
                      for futura, o site mostra o cronômetro até o início e abre automaticamente na
                      hora marcada.
                    </p>
                  </div>

                  {(() => {
                    const activeTimer = resolveActiveCountdown(configDraft, groups, matchups, nowMs);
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

                {/* Alert if any group still has resultsPublished=true */}
                {groups.some((g) => g.resultsPublished) && (
                  <div className="border border-amber-500/45 bg-amber-500/10 px-4 py-3 rounded-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                    <div className="space-y-0.5">
                      <p className="text-amber-300 font-semibold">
                        Há grupos marcados com resultados publicados no banco ({groups.filter((g) => g.resultsPublished).length}/{groups.length})
                      </p>
                      <p className="text-zinc-300">
                        Para ocultar resultados antigos/de teste na página Resultados e preparar a nova votação, clique ao lado (seus votos no Admin continuam salvos).
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={Boolean(busyAction)}
                      onClick={() =>
                        void runAction(
                          'unpublish-all-groups',
                          async () => {
                            await unpublishAllGroupResults(groups, participants);
                          },
                          'Resultados publicados foram ocultados do site público. Voto secreto ativo novamente!',
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 font-semibold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-sm whitespace-nowrap shrink-0 disabled:opacity-45"
                    >
                      <EyeOff className="w-3.5 h-3.5" />
                      <span>Ocultar Todos os Resultados</span>
                    </button>
                  </div>
                )}

                {/* Single Batch Schedule for All 8 Groups */}
                <div className="grid grid-cols-1 md:grid-cols-12 gap-3 text-xs items-end">
                  <div className="md:col-span-4">
                    <label className="block text-zinc-300 mb-1.5 font-medium">
                      Início de todos os grupos
                    </label>
                    <input
                      type="datetime-local"
                      value={toDatetimeLocalValue(batchOpensAt)}
                      onChange={(e) => {
                        const iso = e.target.value ? new Date(e.target.value).toISOString() : '';
                        setBatchOpensAt(iso);
                      }}
                      className="w-full px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-zinc-200 font-mono-tabular"
                    />
                  </div>

                  <div className="md:col-span-4">
                    <label className="block text-zinc-300 mb-1.5 font-medium">
                      Fim de todos os grupos
                    </label>
                    <input
                      type="datetime-local"
                      value={toDatetimeLocalValue(batchClosesAt)}
                      onChange={(e) => {
                        const iso = e.target.value ? new Date(e.target.value).toISOString() : '';
                        setBatchClosesAt(iso);
                      }}
                      className="w-full px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-zinc-200 font-mono-tabular"
                    />
                  </div>

                  <div className="md:col-span-4 flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={Boolean(busyAction) || groups.length === 0}
                      onClick={() =>
                        void runAction(
                          'bulk-schedule-all-scheduled',
                          async () => {
                            if (isPreviewDemo) await ensureChampionshipInitialized(true);
                            await bulkUpdateAllGroupsSchedule(groups, {
                              votingStatus: 'scheduled',
                              votingOpensAt: batchOpensAt,
                              votingClosesAt: batchClosesAt,
                              allowVoteChange: batchAllowChange,
                            });
                            if (batchSyncCountdown) {
                              const opensMs = batchOpensAt ? Date.parse(batchOpensAt) : 0;
                              const isFutureStart = !Number.isNaN(opensMs) && opensMs > Date.now();
                              const targetIso = isFutureStart ? batchOpensAt : batchClosesAt;
                              const targetLabel = isFutureStart
                                ? 'Início da Votação · Todos os Grupos'
                                : batchClosesAt
                                  ? 'Encerramento · Fase de Grupos'
                                  : '';
                              const nextConfig = {
                                ...configDraft,
                                countdownEndsAt: targetIso || '',
                                countdownLabel: targetLabel,
                              };
                              setConfigDraft(nextConfig);
                              await saveChampionshipConfig(nextConfig);
                            }
                          },
                          'Todos os 8 grupos foram agendados em sincronia e abrirão automaticamente no horário marcado!',
                        )
                      }
                      className="flex-1 px-3.5 py-2 text-xs font-semibold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-sm disabled:opacity-40 whitespace-nowrap"
                    >
                      {busyAction === 'bulk-schedule-all-scheduled'
                        ? 'Agendando...'
                        : 'Fechar e Abrir no Dia (Sincronizado)'}
                    </button>

                    <button
                      type="button"
                      disabled={Boolean(busyAction) || groups.length === 0}
                      onClick={() =>
                        void runAction(
                          'bulk-schedule-all',
                          async () => {
                            if (isPreviewDemo) await ensureChampionshipInitialized(true);
                            await bulkUpdateAllGroupsSchedule(groups, {
                              votingStatus: 'open',
                              votingOpensAt: batchOpensAt,
                              votingClosesAt: batchClosesAt,
                              allowVoteChange: batchAllowChange,
                            });
                            if (batchSyncCountdown) {
                              const opensMs = batchOpensAt ? Date.parse(batchOpensAt) : 0;
                              const isFutureStart = !Number.isNaN(opensMs) && opensMs > Date.now();
                              const targetIso = isFutureStart ? batchOpensAt : batchClosesAt;
                              const targetLabel = isFutureStart
                                ? 'Início da Votação · Todos os Grupos'
                                : batchClosesAt
                                  ? 'Encerramento · Fase de Grupos'
                                  : '';
                              const nextConfig = {
                                ...configDraft,
                                countdownEndsAt: targetIso || '',
                                countdownLabel: targetLabel,
                              };
                              setConfigDraft(nextConfig);
                              await saveChampionshipConfig(nextConfig);
                            }
                          },
                          'Horários aplicados nos 8 grupos (A–H)!',
                        )
                      }
                      className="px-3.5 py-2 text-xs font-semibold bg-zinc-100 hover:bg-white text-zinc-950 rounded-sm disabled:opacity-40 whitespace-nowrap"
                    >
                      Aplicar & Abrir Agora
                    </button>
                  </div>
                </div>

                {/* Live Schedule Interpretation Summary */}
                {(batchOpensAt || batchClosesAt) && (() => {
                  const opensMs = batchOpensAt ? Date.parse(batchOpensAt) : NaN;
                  const closesMs = batchClosesAt ? Date.parse(batchClosesAt) : NaN;
                  const invalidRange =
                    !Number.isNaN(opensMs) && !Number.isNaN(closesMs) && closesMs <= opensMs;
                  const startsInFuture = !Number.isNaN(opensMs) && opensMs > nowMs;
                  return (
                    <div
                      className={`px-3.5 py-2.5 rounded-sm border text-xs flex flex-wrap items-center justify-between gap-2 ${
                        invalidRange
                          ? 'border-red-900/60 bg-red-950/20 text-red-200'
                          : 'border-zinc-800 bg-[#08080a] text-zinc-300'
                      }`}
                    >
                      <span>
                        {invalidRange
                          ? 'Atenção: o horário de fim precisa ser depois do horário de início.'
                          : startsInFuture
                            ? `Agendado para abrir automaticamente em ${formatDateTimeBR(batchOpensAt)}${
                                batchClosesAt ? ` e encerrar em ${formatDateTimeBR(batchClosesAt)}` : ''
                              }.`
                            : `Janela ativa imediata${
                                batchClosesAt ? ` com encerramento em ${formatDateTimeBR(batchClosesAt)}` : ' (sem prazo final definido)'
                              }.`}
                      </span>
                      <span className="text-[11px] text-zinc-500">
                        Clique em “Fechar e Abrir no Dia” ou “Aplicar & Abrir Agora” para salvar
                      </span>
                    </div>
                  );
                })()}

                <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="flex flex-wrap items-center gap-4">
                    <label className="inline-flex items-center gap-2 text-zinc-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={batchAllowChange}
                        onChange={(e) => setBatchAllowChange(e.target.checked)}
                        className="accent-amber-400 w-3.5 h-3.5"
                      />
                      <span>Permitir trocar voto em todos</span>
                    </label>
                    <label className="inline-flex items-center gap-2 text-zinc-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={batchSyncCountdown}
                        onChange={(e) => setBatchSyncCountdown(e.target.checked)}
                        className="accent-amber-400 w-3.5 h-3.5"
                      />
                      <span>Atualizar cronômetro principal automaticamente</span>
                    </label>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-zinc-500">Começa jaja:</span>
                    {[
                      { label: '+5 min', mins: 5 },
                      { label: '+15 min', mins: 15 },
                      { label: '+30 min', mins: 30 },
                    ].map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => {
                          const startMs = Date.now() + preset.mins * 60 * 1000;
                          setBatchOpensAt(new Date(startMs).toISOString());
                          setBatchClosesAt(new Date(startMs + 48 * 3600 * 1000).toISOString());
                        }}
                        className="px-2.5 py-1 border border-amber-500/40 bg-amber-400/10 hover:border-amber-400 text-amber-300 rounded-sm font-mono-tabular"
                      >
                        {preset.label}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => {
                        const nowIso = new Date().toISOString();
                        const endIso = new Date(Date.now() + 48 * 3600 * 1000).toISOString();
                        setBatchOpensAt(nowIso);
                        setBatchClosesAt(endIso);
                      }}
                      className="px-2.5 py-1 border border-zinc-800 bg-[#121216] hover:border-zinc-500 text-zinc-300 rounded-sm font-mono-tabular"
                    >
                      Agora → +48h
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const startMs = Date.now() + 2 * 3600 * 1000;
                        setBatchOpensAt(new Date(startMs).toISOString());
                        setBatchClosesAt(new Date(startMs + 48 * 3600 * 1000).toISOString());
                      }}
                      className="px-2.5 py-1 border border-zinc-800 bg-[#121216] hover:border-zinc-500 text-zinc-300 rounded-sm font-mono-tabular"
                    >
                      Começa +2h
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const tomorrow = new Date();
                        tomorrow.setDate(tomorrow.getDate() + 1);
                        tomorrow.setHours(18, 0, 0, 0);
                        const end = new Date(tomorrow.getTime() + 72 * 3600 * 1000);
                        setBatchOpensAt(tomorrow.toISOString());
                        setBatchClosesAt(end.toISOString());
                      }}
                      className="px-2.5 py-1 border border-zinc-800 bg-[#121216] hover:border-zinc-500 text-zinc-300 rounded-sm font-mono-tabular"
                    >
                      Amanhã 18h
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setBatchOpensAt('');
                        setBatchClosesAt('');
                      }}
                      className="px-2.5 py-1 text-zinc-500 hover:text-zinc-200 border border-zinc-800 rounded-sm"
                    >
                      Limpar datas
                    </button>
                  </div>
                </div>

                {/* Custom Global Countdown Override & Quick Open/Close */}
                <div className="border-t border-zinc-800/80 pt-4 flex flex-col xl:flex-row xl:items-center justify-between gap-4">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="text-zinc-500">Atalhos sincronizados (8 grupos):</span>
                    <button
                      type="button"
                      disabled={Boolean(busyAction) || groups.length === 0}
                      onClick={() =>
                        void runAction(
                          'bulk-open-groups',
                          async () => {
                            if (isPreviewDemo) await ensureChampionshipInitialized(true);
                            await bulkUpdateGroupsVotingStatus(groups, 'open');
                          },
                          'Todos os 8 grupos foram abertos agora para votação.',
                        )
                      }
                      className="px-3 py-1.5 font-semibold bg-zinc-100 hover:bg-white text-zinc-950 rounded-sm disabled:opacity-40"
                    >
                      Abrir Todos Agora
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(busyAction) || groups.length === 0}
                      onClick={() =>
                        void runAction(
                          'bulk-scheduled-groups',
                          async () => {
                            if (isPreviewDemo) await ensureChampionshipInitialized(true);
                            await bulkUpdateGroupsVotingStatus(groups, 'scheduled');
                          },
                          'Todos os 8 grupos foram colocados em modo Agendado (fechados juntos até a data de início).',
                        )
                      }
                      className="px-3 py-1.5 font-medium text-amber-300 border border-amber-500/40 hover:border-amber-400 rounded-sm disabled:opacity-40"
                    >
                      Fechar até o Dia (Agendado)
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(busyAction) || groups.length === 0}
                      onClick={() =>
                        void runAction(
                          'bulk-close-groups',
                          async () => {
                            if (isPreviewDemo) await ensureChampionshipInitialized(true);
                            await bulkUpdateGroupsVotingStatus(groups, 'closed');
                          },
                          'Todos os 8 grupos foram encerrados.',
                        )
                      }
                      className="px-3 py-1.5 font-medium text-zinc-200 border border-zinc-700 hover:border-zinc-500 rounded-sm disabled:opacity-40"
                    >
                      Fechar Todos Agora
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(busyAction) || groups.length === 0}
                      onClick={() =>
                        void runAction(
                          'publish-all-sync-bracket',
                          async () => {
                            if (isPreviewDemo) await ensureChampionshipInitialized(true);
                            await publishAllGroupsAndSyncBracket(
                              groups,
                              participants,
                              votes,
                              matchups,
                            );
                          },
                          'Resultados finais publicados em todos os grupos e chaveamento das Oitavas atualizado automaticamente!',
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 font-semibold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-sm disabled:opacity-40"
                    >
                      <GitBranch className="w-3.5 h-3.5" />
                      <span>Finalizar & Atualizar Chaveamento</span>
                    </button>
                    {configDraft.countdownEndsAt && (
                      <button
                        type="button"
                        disabled={Boolean(busyAction)}
                        onClick={() => {
                          const nextConfig = {
                            ...configDraft,
                            countdownEndsAt: '',
                            countdownLabel: '',
                          };
                          setConfigDraft(nextConfig);
                          void runAction(
                            'timer-clear',
                            async () => {
                              if (isPreviewDemo) await ensureChampionshipInitialized(true);
                              await saveChampionshipConfig(nextConfig);
                            },
                            'Cronômetro manual limpo (agora acompanha automaticamente as datas dos grupos).',
                          );
                        }}
                        className="px-3 py-1.5 text-zinc-400 hover:text-white border border-zinc-800 rounded-sm"
                      >
                        Usar cronômetro automático
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <input
                      type="text"
                      value={configDraft.countdownLabel || ''}
                      onChange={(e) =>
                        setConfigDraft({ ...configDraft, countdownLabel: e.target.value })
                      }
                      placeholder="Título do cronômetro (ex: Início da Votação)"
                      className="px-3 py-1.5 bg-[#121216] border border-zinc-800 rounded-sm text-white w-56"
                    />
                    <input
                      type="datetime-local"
                      value={toDatetimeLocalValue(configDraft.countdownEndsAt || '')}
                      onChange={(e) => {
                        const iso = e.target.value ? new Date(e.target.value).toISOString() : '';
                        setConfigDraft({ ...configDraft, countdownEndsAt: iso });
                      }}
                      className="px-2.5 py-1.5 bg-[#121216] border border-zinc-800 rounded-sm text-zinc-200 font-mono-tabular"
                    />
                    <button
                      type="button"
                      disabled={Boolean(busyAction)}
                      onClick={() =>
                        void runAction(
                          'save-timer',
                          async () => {
                            if (isPreviewDemo) await ensureChampionshipInitialized(true);
                            await saveChampionshipConfig(configDraft);
                          },
                          'Cronômetro personalizado salvo.',
                        )
                      }
                      className="px-3 py-1.5 font-medium bg-[#121216] border border-zinc-700 hover:border-zinc-500 text-zinc-100 rounded-sm"
                    >
                      Salvar Cronômetro
                    </button>
                  </div>
                </div>
              </div>

              {/* UNIFIED KNOCKOUT SCHEDULE (OITAVAS / QUARTAS / SEMIS / FINAL) */}
              <div className="border border-zinc-800/90 bg-[#0b0b0e] p-5 rounded-sm space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-zinc-800/80 pb-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 text-xs font-medium text-amber-400">
                      <GitBranch className="w-3.5 h-3.5" />
                      <span>Horários & Abertura do Mata-Mata</span>
                    </div>
                    <p className="text-xs text-zinc-400">
                      Configure em bloco as datas de início e fim de cada fase do mata-mata (Oitavas,
                      Quartas, Semifinais, Final ou todas juntas).
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-12 gap-3 text-xs items-end">
                  <div className="md:col-span-3">
                    <label className="block text-zinc-300 mb-1.5 font-medium">Fase do Mata-Mata</label>
                    <select
                      value={koBatchStage}
                      onChange={(e) => setKoBatchStage(e.target.value as KnockoutStage | 'all')}
                      className="w-full px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                    >
                      <option value="round_of_16">Oitavas de Final (8 duelos)</option>
                      <option value="quarterfinals">Quartas de Final (4 duelos)</option>
                      <option value="semifinals">Semifinais (2 duelos)</option>
                      <option value="final">Grande Final (1 duelo)</option>
                      <option value="all">Todo o Mata-Mata (15 duelos)</option>
                    </select>
                  </div>

                  <div className="md:col-span-3">
                    <label className="block text-zinc-300 mb-1.5 font-medium">Início da fase</label>
                    <input
                      type="datetime-local"
                      value={toDatetimeLocalValue(koBatchOpensAt)}
                      onChange={(e) =>
                        setKoBatchOpensAt(e.target.value ? new Date(e.target.value).toISOString() : '')
                      }
                      className="w-full px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-zinc-200 font-mono-tabular"
                    />
                  </div>

                  <div className="md:col-span-3">
                    <label className="block text-zinc-300 mb-1.5 font-medium">Fim da fase</label>
                    <input
                      type="datetime-local"
                      value={toDatetimeLocalValue(koBatchClosesAt)}
                      onChange={(e) =>
                        setKoBatchClosesAt(e.target.value ? new Date(e.target.value).toISOString() : '')
                      }
                      className="w-full px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-zinc-200 font-mono-tabular"
                    />
                  </div>

                  <div className="md:col-span-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={Boolean(busyAction)}
                      onClick={() =>
                        void runAction(
                          'ko-batch-scheduled',
                          async () => {
                            if (isPreviewDemo) await ensureChampionshipInitialized(true);
                            else if (!matchupsPersisted) await initializeMatchupsInFirestore();
                            await bulkUpdateMatchupsScheduleByStage(matchups, koBatchStage, {
                              votingStatus: 'scheduled',
                              votingOpensAt: koBatchOpensAt,
                              votingClosesAt: koBatchClosesAt,
                              allowVoteChange: koBatchAllowChange,
                            });
                            if (koBatchSyncCountdown) {
                              const nowMs = Date.now();
                              const opensMs = koBatchOpensAt ? Date.parse(koBatchOpensAt) : 0;
                              const isFuture = !Number.isNaN(opensMs) && opensMs > nowMs;
                              const stageName =
                                koBatchStage === 'all'
                                  ? 'Mata-Mata'
                                  : KNOCKOUT_STAGES.find((s) => s.id === koBatchStage)?.label || 'Mata-Mata';
                              const nextConfig = {
                                ...configDraft,
                                countdownEndsAt: (isFuture ? koBatchOpensAt : koBatchClosesAt) || '',
                                countdownLabel: isFuture
                                  ? `Início · ${stageName}`
                                  : koBatchClosesAt
                                    ? `Encerramento · ${stageName}`
                                    : '',
                              };
                              setConfigDraft(nextConfig);
                              await saveChampionshipConfig(nextConfig);
                            }
                          },
                          'Horários aplicados e confrontos fechados até o dia/hora marcados!',
                        )
                      }
                      className="flex-1 px-3 py-2 text-xs font-semibold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-sm whitespace-nowrap disabled:opacity-40"
                    >
                      Agendar (Abre no Dia)
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(busyAction)}
                      onClick={() =>
                        void runAction(
                          'ko-batch-open',
                          async () => {
                            if (isPreviewDemo) await ensureChampionshipInitialized(true);
                            else if (!matchupsPersisted) await initializeMatchupsInFirestore();
                            await bulkUpdateMatchupsScheduleByStage(matchups, koBatchStage, {
                              votingStatus: 'open',
                              votingOpensAt: koBatchOpensAt,
                              votingClosesAt: koBatchClosesAt,
                              allowVoteChange: koBatchAllowChange,
                            });
                          },
                          'Confrontos selecionados do Mata-Mata abertos para votação!',
                        )
                      }
                      className="px-3 py-2 text-xs font-semibold bg-zinc-100 hover:bg-white text-zinc-950 rounded-sm whitespace-nowrap disabled:opacity-40"
                    >
                      Abrir Fase
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(busyAction)}
                      onClick={() =>
                        void runAction(
                          'ko-batch-close',
                          async () => {
                            if (isPreviewDemo) await ensureChampionshipInitialized(true);
                            else if (!matchupsPersisted) await initializeMatchupsInFirestore();
                            await bulkUpdateMatchupsScheduleByStage(matchups, koBatchStage, {
                              votingStatus: 'closed',
                              votingOpensAt: koBatchOpensAt,
                              votingClosesAt: koBatchClosesAt,
                              allowVoteChange: koBatchAllowChange,
                            });
                          },
                          'Confrontos selecionados do Mata-Mata encerrados.',
                        )
                      }
                      className="px-3 py-2 text-xs font-medium text-zinc-200 border border-zinc-700 hover:border-zinc-500 rounded-sm whitespace-nowrap disabled:opacity-40"
                    >
                      Encerrar
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 text-xs pt-1">
                  <div className="flex flex-wrap items-center gap-4">
                    <label className="inline-flex items-center gap-2 text-zinc-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={koBatchAllowChange}
                        onChange={(e) => setKoBatchAllowChange(e.target.checked)}
                        className="accent-amber-400 w-3.5 h-3.5"
                      />
                      <span>Permitir trocar voto na fase</span>
                    </label>
                    <label className="inline-flex items-center gap-2 text-zinc-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={koBatchSyncCountdown}
                        onChange={(e) => setKoBatchSyncCountdown(e.target.checked)}
                        className="accent-amber-400 w-3.5 h-3.5"
                      />
                      <span>Sincronizar cronômetro principal</span>
                    </label>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setKoBatchOpensAt(new Date().toISOString());
                        setKoBatchClosesAt(new Date(Date.now() + 24 * 3600 * 1000).toISOString());
                      }}
                      className="px-2.5 py-1 border border-zinc-800 bg-[#121216] hover:border-zinc-500 text-zinc-300 rounded-sm font-mono-tabular"
                    >
                      Agora → +24h
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const d = new Date();
                        d.setDate(d.getDate() + 1);
                        d.setHours(20, 0, 0, 0);
                        setKoBatchOpensAt(d.toISOString());
                        setKoBatchClosesAt(new Date(d.getTime() + 48 * 3600 * 1000).toISOString());
                      }}
                      className="px-2.5 py-1 border border-zinc-800 bg-[#121216] hover:border-zinc-500 text-zinc-300 rounded-sm font-mono-tabular"
                    >
                      Amanhã 20h (+48h)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setKoBatchOpensAt('');
                        setKoBatchClosesAt('');
                      }}
                      className="px-2.5 py-1 text-zinc-500 hover:text-zinc-200 border border-zinc-800 rounded-sm"
                    >
                      Limpar datas
                    </button>
                  </div>
                </div>
              </div>

              {/* VOTE CLEANUP (RESET TEST VOTES WITHOUT AFFECTING PARTICIPANTS/REGISTRATIONS) */}
              <div className="border border-red-900/40 bg-[#0b0b0e] p-5 rounded-sm space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-zinc-800/80 pb-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 text-xs font-medium text-red-300">
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Limpar Votos de Teste / Zerar Votação</span>
                    </div>
                    <p className="text-xs text-zinc-400">
                      Remove os votos e comprovantes de dispositivo no servidor para que quem votou em
                      testes possa votar novamente. Nunca altera inscrições nem participantes.
                    </p>
                  </div>
                  <span className="font-mono-tabular text-xs text-zinc-300 shrink-0">
                    {votes.length} voto{votes.length === 1 ? '' : 's'} registrado{votes.length === 1 ? '' : 's'}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 text-xs">
                  {(
                    [
                      {
                        scope: 'all',
                        label: `Limpar TODOS os Votos (${votes.length})`,
                        contestIds: 'all' as const,
                        disabled: votes.length === 0,
                        msg: 'Todos os votos e bloqueios de teste foram limpos (inscrições e participantes intactos)!',
                      },
                      {
                        scope: 'groups',
                        label: 'Limpar Só Votos dos Grupos',
                        contestIds: groups.map((g) => g.id),
                        disabled: votes.filter((v) => groups.some((g) => g.id === v.groupId)).length === 0,
                        msg: 'Votos da Fase de Grupos limpos com sucesso!',
                      },
                      {
                        scope: 'knockout',
                        label: 'Limpar Só Votos do Mata-Mata',
                        contestIds: matchups.map((m) => m.id),
                        disabled: votes.filter((v) => matchups.some((m) => m.id === v.groupId)).length === 0,
                        msg: 'Votos do Mata-Mata limpos com sucesso!',
                      },
                    ] as const
                  ).map((btn) =>
                    confirmVoteResetScope === btn.scope ? (
                      <div
                        key={btn.scope}
                        className="inline-flex items-center gap-2 border border-red-800/70 bg-red-950/30 px-3 py-1.5 rounded-sm"
                      >
                        <button
                          type="button"
                          disabled={Boolean(busyAction)}
                          onClick={() => {
                            setConfirmVoteResetScope(null);
                            void runAction(
                              `clear-votes-${btn.scope}`,
                              async () => {
                                await clearVotesForContests({
                                  contestIds: btn.contestIds,
                                  groups,
                                  matchups,
                                  participants,
                                });
                              },
                              btn.msg,
                            );
                          }}
                          className="px-2.5 py-1 text-xs font-semibold bg-red-500 hover:bg-red-400 text-white rounded-sm"
                        >
                          Confirmar Limpeza
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmVoteResetScope(null)}
                          className="px-2 py-1 text-xs text-zinc-400 hover:text-white"
                        >
                          Cancelar
                        </button>
                      </div>
                    ) : (
                      <button
                        key={btn.scope}
                        type="button"
                        disabled={Boolean(busyAction) || btn.disabled}
                        onClick={() => setConfirmVoteResetScope(btn.scope)}
                        className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-sm border transition-colors disabled:opacity-35 ${
                          btn.scope === 'all'
                            ? 'border-red-900/60 bg-red-950/20 text-red-200 hover:border-red-600'
                            : 'border-zinc-800 bg-[#121216] text-zinc-300 hover:border-red-800/60 hover:text-red-200'
                        }`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>{btn.label}</span>
                      </button>
                    ),
                  )}
                </div>
              </div>

              <div className="border border-zinc-800/80 bg-[#0b0b0e] px-4 py-3 rounded-sm flex items-center gap-2.5 text-xs text-zinc-300">
                <Lock className="w-4 h-4 text-amber-400 shrink-0" />
                <span>
                  <strong className="text-white">Apuração Privada (Voto Secreto):</strong> a contagem
                  em tempo real abaixo fica visível exclusivamente aqui no Painel Admin. O público só
                  enxerga os votos quando você clicar em{' '}
                  <span className="text-amber-300 font-medium">Publicar & Atualizar Chaveamento</span>.
                </span>
              </div>

              <div className="space-y-4">
                {groups.map((g) => {
                  const { totalVotes, standings } = computeGroupStandings(g, participants, votes);
                  return (
                    <div
                      key={g.id}
                      className="border border-zinc-800/80 bg-[#0b0b0e] rounded-sm p-6 space-y-5"
                    >
                      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-zinc-800/80 pb-4">
                        <div>
                          <div className="flex items-center gap-2 text-xs text-zinc-500">
                            <span>Chave {g.letter}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono-tabular text-zinc-300">
                              {totalVotes} votos no servidor
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>
                              {g.resultsPublished ? 'Resultados publicados' : 'Resultados ocultos'}
                            </span>
                          </div>
                          <h3 className="font-display text-xl font-semibold text-white mt-0.5">
                            {g.name}
                          </h3>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          {(['scheduled', 'open', 'closed'] as VotingStatus[]).map((st) => (
                            <button
                              key={st}
                              type="button"
                              disabled={Boolean(busyAction)}
                              onClick={() =>
                                void runAction(
                                  `status-${g.id}`,
                                  async () => {
                                    if (isPreviewDemo) {
                                      await ensureChampionshipInitialized(true);
                                    }
                                    await upsertGroup({ ...g, votingStatus: st });
                                  },
                                  `Status do ${g.name} alterado para ${
                                    st === 'open'
                                      ? 'Aberta'
                                      : st === 'closed'
                                        ? 'Encerrada'
                                        : 'Agendada'
                                  }.`,
                                )
                              }
                              className={`px-3 py-1.5 text-xs font-medium rounded-sm border transition-colors ${
                                g.votingStatus === st
                                  ? 'bg-zinc-100 border-zinc-100 text-zinc-950'
                                  : 'bg-[#121216] border-zinc-800 text-zinc-400 hover:text-white'
                              }`}
                            >
                              {st === 'open'
                                ? 'Abrir Votação'
                                : st === 'closed'
                                  ? 'Encerrar'
                                  : 'Agendar'}
                            </button>
                          ))}

                          <button
                            type="button"
                            disabled={Boolean(busyAction)}
                            onClick={() =>
                              void runAction(
                                `pub-${g.id}`,
                                async () => {
                                  if (isPreviewDemo) {
                                    await ensureChampionshipInitialized(true);
                                  }
                                  await publishGroupResults(
                                    g,
                                    participants,
                                    votes,
                                    !g.resultsPublished,
                                    matchups,
                                  );
                                },
                                g.resultsPublished
                                  ? `Resultados do ${g.name} ocultados e vagas do chaveamento limpas.`
                                  : `Resultados do ${g.name} publicados e 1º/2º colocados enviados automaticamente ao Chaveamento!`,
                              )
                            }
                            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-sm border transition-colors ${
                              g.resultsPublished
                                ? 'border-zinc-700 bg-[#121216] text-zinc-200 hover:border-zinc-500'
                                : 'border-amber-500/40 bg-amber-500/10 text-amber-300 hover:border-amber-400'
                            }`}
                          >
                            {g.resultsPublished ? (
                              <>
                                <EyeOff className="w-3.5 h-3.5" />
                                <span>Ocultar Resultados</span>
                              </>
                            ) : (
                              <>
                                <Eye className="w-3.5 h-3.5" />
                                <span>Publicar & Atualizar Chaveamento</span>
                              </>
                            )}
                          </button>

                          {confirmVoteResetScope === `g:${g.id}` ? (
                            <div className="inline-flex items-center gap-1.5 border border-red-800/70 bg-red-950/30 px-2 py-1 rounded-sm">
                              <button
                                type="button"
                                disabled={Boolean(busyAction)}
                                onClick={() => {
                                  setConfirmVoteResetScope(null);
                                  void runAction(
                                    `clear-v-${g.id}`,
                                    async () => {
                                      await clearVotesForContests({
                                        contestIds: [g.id],
                                        groups,
                                        matchups,
                                        participants,
                                      });
                                    },
                                    `Votos do ${g.name} limpos com sucesso.`,
                                  );
                                }}
                                className="px-2 py-0.5 text-[11px] font-semibold bg-red-500 hover:bg-red-400 text-white rounded-sm"
                              >
                                Confirmar
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmVoteResetScope(null)}
                                className="px-1.5 py-0.5 text-[11px] text-zinc-400 hover:text-white"
                              >
                                Não
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={Boolean(busyAction) || totalVotes === 0}
                              onClick={() => setConfirmVoteResetScope(`g:${g.id}`)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-red-300 border border-red-900/50 hover:border-red-700 rounded-sm disabled:opacity-35"
                              title={`Limpar votos apenas do ${g.name}`}
                            >
                              <Trash2 className="w-3 h-3" />
                              <span>Limpar votos</span>
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                        <div>
                          <label className="block text-zinc-400 mb-1.5">Abertura programada</label>
                          <input
                            type="datetime-local"
                            disabled={Boolean(busyAction)}
                            value={toDatetimeLocalValue(g.votingOpensAt)}
                            onChange={(e) => {
                              const iso = e.target.value
                                ? new Date(e.target.value).toISOString()
                                : '';
                              void runAction(
                                `open-at-${g.id}`,
                                async () => {
                                  if (isPreviewDemo) await ensureChampionshipInitialized(true);
                                  await upsertGroup({ ...g, votingOpensAt: iso });
                                },
                                `Horário de abertura do ${g.name} atualizado.`,
                              );
                            }}
                            className="w-full px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-zinc-200 font-mono-tabular"
                          />
                        </div>

                        <div>
                          <label className="block text-zinc-400 mb-1.5">
                            Encerramento programado
                          </label>
                          <input
                            type="datetime-local"
                            disabled={Boolean(busyAction)}
                            value={toDatetimeLocalValue(g.votingClosesAt)}
                            onChange={(e) => {
                              const iso = e.target.value
                                ? new Date(e.target.value).toISOString()
                                : '';
                              void runAction(
                                `close-at-${g.id}`,
                                async () => {
                                  if (isPreviewDemo) await ensureChampionshipInitialized(true);
                                  await upsertGroup({ ...g, votingClosesAt: iso });
                                },
                                `Horário de encerramento do ${g.name} atualizado.`,
                              );
                            }}
                            className="w-full px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-zinc-200 font-mono-tabular"
                          />
                        </div>

                        <div className="flex items-end">
                          <label className="w-full flex items-center justify-between px-3.5 py-2 border border-zinc-800 bg-[#121216] rounded-sm cursor-pointer">
                            <span className="text-zinc-300">Permitir alteração de voto</span>
                            <input
                              type="checkbox"
                              disabled={Boolean(busyAction)}
                              checked={g.allowVoteChange}
                              onChange={(e) =>
                                void runAction(
                                  `change-${g.id}`,
                                  async () => {
                                    if (isPreviewDemo) await ensureChampionshipInitialized(true);
                                    await upsertGroup({ ...g, allowVoteChange: e.target.checked });
                                  },
                                  `Alteração de voto ${
                                    e.target.checked ? 'habilitada' : 'desabilitada'
                                  } no ${g.name}.`,
                                )
                              }
                              className="accent-zinc-200 w-4 h-4"
                            />
                          </label>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2">
                        {standings.map((s) => (
                          <div
                            key={s.participantId}
                            className="px-3.5 py-2.5 border border-zinc-800/80 bg-[#08080a] rounded-sm flex items-center justify-between gap-2 text-xs"
                          >
                            <span className="truncate text-zinc-300">
                              {s.rank}º {s.participantName}
                            </span>
                            <span className="font-mono-tabular text-zinc-200 shrink-0">
                              {s.votes} ({s.percentage.toFixed(0)}%)
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* TAB 5: SETTINGS & REGULATION */}
          {activeTab === 'settings' && (
            <div className="space-y-8">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void runAction(
                    'save-config',
                    async () => {
                      if (isPreviewDemo) {
                        await ensureChampionshipInitialized(false);
                      }
                      await saveChampionshipConfig(configDraft);
                    },
                    'Configurações e regulamento do campeonato salvos e publicados no site.',
                  );
                }}
                className="border border-zinc-800/80 bg-[#0b0b0e] rounded-sm p-6 space-y-6"
              >
                <div className="flex items-center gap-2 border-b border-zinc-800/80 pb-4">
                  <FileText className="w-4 h-4 text-zinc-400" />
                  <h2 className="font-display text-lg font-semibold text-white">
                    Dados Gerais do Campeonato
                  </h2>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
                  <div>
                    <label className="block text-zinc-400 mb-1.5">Título do site / campeonato</label>
                    <input
                      type="text"
                      value={configDraft.title}
                      onChange={(e) =>
                        setConfigDraft({ ...configDraft, title: e.target.value })
                      }
                      className="w-full px-3.5 py-2.5 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-zinc-400 mb-1.5">Organizador / Marca</label>
                    <input
                      type="text"
                      value={configDraft.organizer}
                      onChange={(e) =>
                        setConfigDraft({ ...configDraft, organizer: e.target.value })
                      }
                      className="w-full px-3.5 py-2.5 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-zinc-400 mb-1.5">Edição atual</label>
                    <input
                      type="text"
                      value={configDraft.edition}
                      onChange={(e) =>
                        setConfigDraft({ ...configDraft, edition: e.target.value })
                      }
                      className="w-full px-3.5 py-2.5 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-zinc-400 mb-1.5">Status geral</label>
                    <select
                      value={configDraft.status}
                      onChange={(e) =>
                        setConfigDraft({
                          ...configDraft,
                          status: e.target.value as ChampionshipStatus,
                        })
                      }
                      className="w-full px-3.5 py-2.5 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                    >
                      <option value="draft">Em preparação</option>
                      <option value="open">Votação em andamento</option>
                      <option value="evaluating">Em apuração</option>
                      <option value="finished">Edição encerrada</option>
                    </select>
                  </div>
                </div>

                <div className="text-xs">
                  <label className="block text-zinc-400 mb-1.5">
                    Descrição pública exibida na tela inicial (Hero)
                  </label>
                  <textarea
                    rows={3}
                    value={configDraft.description}
                    onChange={(e) =>
                      setConfigDraft({ ...configDraft, description: e.target.value })
                    }
                    className="w-full px-3.5 py-2.5 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-6 text-xs pt-1">
                  <div className="flex items-center gap-2.5">
                    <label htmlFor="settings-reg-mode" className="text-zinc-300 font-medium">
                      Inscrições em /inscricao:
                    </label>
                    <select
                      id="settings-reg-mode"
                      value={resolveRegistrationMode(configDraft)}
                      onChange={(e) => {
                        const mode = e.target.value as RegistrationMode;
                        setConfigDraft({
                          ...configDraft,
                          registrationStatus: mode,
                          registrationOpen: mode === 'open',
                        });
                      }}
                      className="px-3 py-1.5 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                    >
                      <option value="open">Abertas</option>
                      <option value="paused">Pausadas</option>
                      <option value="finished">Finalizadas</option>
                    </select>
                  </div>

                  <label className="inline-flex items-center gap-2 text-zinc-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={configDraft.showPartnersCorner !== false}
                      onChange={(e) =>
                        setConfigDraft({ ...configDraft, showPartnersCorner: e.target.checked })
                      }
                      className="accent-amber-400 w-4 h-4"
                    />
                    <span>Exibir faixa de Parceiros no rodapé das páginas</span>
                  </label>
                </div>

                {/* Editable Championship Stage Timeline */}
                <div className="border-t border-zinc-800/80 pt-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="font-display text-base font-semibold text-white">
                        Fases do Campeonato (Linha do Tempo na Home)
                      </h3>
                      <p className="text-xs text-zinc-500">
                        Edite nomes, datas, status e descrições das etapas exibidas na página inicial.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setConfigDraft({
                          ...configDraft,
                          stageHistory: [
                            ...configDraft.stageHistory,
                            {
                              id: `stage_${Date.now()}`,
                              name: `Etapa ${configDraft.stageHistory.length + 1}`,
                              dateLabel: 'A definir',
                              status: 'upcoming',
                              summary: 'Descrição da etapa.',
                            },
                          ],
                        })
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-zinc-700 hover:border-zinc-500 text-zinc-200 rounded-sm"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Adicionar Etapa</span>
                    </button>
                  </div>

                  <div className="space-y-3">
                    {configDraft.stageHistory.map((st, idx) => (
                      <div
                        key={st.id}
                        className="border border-zinc-800 bg-[#121216] p-3.5 rounded-sm grid grid-cols-1 md:grid-cols-12 gap-3 text-xs items-end"
                      >
                        <div className="md:col-span-3">
                          <label className="block text-zinc-500 mb-1">Nome da etapa</label>
                          <input
                            type="text"
                            value={st.name}
                            onChange={(e) => {
                              const next = [...configDraft.stageHistory];
                              next[idx] = { ...st, name: e.target.value };
                              setConfigDraft({ ...configDraft, stageHistory: next });
                            }}
                            className="w-full px-2.5 py-1.5 bg-[#0b0b0e] border border-zinc-800 rounded-sm text-white"
                          />
                        </div>
                        <div className="md:col-span-2">
                          <label className="block text-zinc-500 mb-1">Data / Período</label>
                          <input
                            type="text"
                            value={st.dateLabel}
                            onChange={(e) => {
                              const next = [...configDraft.stageHistory];
                              next[idx] = { ...st, dateLabel: e.target.value };
                              setConfigDraft({ ...configDraft, stageHistory: next });
                            }}
                            className="w-full px-2.5 py-1.5 bg-[#0b0b0e] border border-zinc-800 rounded-sm text-white"
                          />
                        </div>
                        <div className="md:col-span-2">
                          <label className="block text-zinc-500 mb-1">Status</label>
                          <select
                            value={st.status}
                            onChange={(e) => {
                              const next = [...configDraft.stageHistory];
                              next[idx] = {
                                ...st,
                                status: e.target.value as 'upcoming' | 'active' | 'completed',
                              };
                              setConfigDraft({ ...configDraft, stageHistory: next });
                            }}
                            className="w-full px-2.5 py-1.5 bg-[#0b0b0e] border border-zinc-800 rounded-sm text-white"
                          >
                            <option value="upcoming">Em breve</option>
                            <option value="active">Ativa</option>
                            <option value="completed">Concluída</option>
                          </select>
                        </div>
                        <div className="md:col-span-4">
                          <label className="block text-zinc-500 mb-1">Resumo</label>
                          <input
                            type="text"
                            value={st.summary}
                            onChange={(e) => {
                              const next = [...configDraft.stageHistory];
                              next[idx] = { ...st, summary: e.target.value };
                              setConfigDraft({ ...configDraft, stageHistory: next });
                            }}
                            className="w-full px-2.5 py-1.5 bg-[#0b0b0e] border border-zinc-800 rounded-sm text-white"
                          />
                        </div>
                        <div className="md:col-span-1 flex justify-end">
                          <button
                            type="button"
                            onClick={() => {
                              const next = configDraft.stageHistory.filter((_, i) => i !== idx);
                              setConfigDraft({ ...configDraft, stageHistory: next });
                            }}
                            aria-label={`Remover etapa ${st.name}`}
                            className="p-2 text-zinc-400 hover:text-red-400 border border-zinc-800 rounded-sm"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="border-t border-zinc-800/80 pt-5 space-y-4">
                  <h3 className="font-display text-base font-semibold text-white">
                    Seções do Regulamento Editável
                  </h3>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                    {(
                      [
                        ['generalRules', '01. Regras Gerais'],
                        ['participationRules', '02. Regras de Participação'],
                        ['evaluationCriteria', '03. Critérios de Avaliação'],
                        ['groupFormat', '04. Funcionamento dos Grupos'],
                        ['votingFormat', '05. Funcionamento da Votação'],
                        ['tiebreakers', '06. Critérios de Desempate'],
                        ['schedule', '07. Cronograma'],
                        ['disqualificationRules', '08. Regras de Desclassificação'],
                      ] as [keyof ChampionshipConfig['regulation'], string][]
                    ).map(([key, label]) => (
                      <div key={key}>
                        <label className="block text-zinc-400 mb-1.5">{label}</label>
                        <textarea
                          rows={4}
                          value={configDraft.regulation[key]}
                          onChange={(e) =>
                            setConfigDraft({
                              ...configDraft,
                              regulation: {
                                ...configDraft.regulation,
                                [key]: e.target.value,
                              },
                            })
                          }
                          className="w-full px-3.5 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-zinc-100"
                        />
                      </div>
                    ))}
                  </div>
                </div>

                <div className="flex justify-end pt-2">
                  <button
                    type="submit"
                    disabled={Boolean(busyAction)}
                    className="px-6 py-2.5 text-xs font-semibold bg-zinc-100 hover:bg-white text-zinc-950 rounded-sm transition-colors"
                  >
                    {busyAction === 'save-config'
                      ? 'Salvando...'
                      : 'Salvar Todas as Configurações e Regulamento'}
                  </button>
                </div>
              </form>

              {authSession.isBootstrappedAdmin && (
                <div className="border border-zinc-800/80 bg-[#0b0b0e] rounded-sm p-6 space-y-5">
                  <div>
                    <h2 className="font-display text-lg font-semibold text-white">
                      Administradores Autorizados
                    </h2>
                    <p className="text-xs text-zinc-500 mt-1">
                      Adicione outros UIDs do Firebase Auth para delegar acesso administrativo.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                    <input
                      type="text"
                      value={newAdminUid}
                      onChange={(e) => setNewAdminUid(e.target.value)}
                      placeholder="UID do usuário Firebase"
                      className="px-3.5 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white font-mono-tabular"
                    />
                    <input
                      type="email"
                      value={newAdminEmail}
                      onChange={(e) => setNewAdminEmail(e.target.value)}
                      placeholder="E-mail Google verificado"
                      className="px-3.5 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                    />
                    <button
                      type="button"
                      disabled={!newAdminUid.trim() || !newAdminEmail.trim() || Boolean(busyAction)}
                      onClick={() =>
                        void runAction(
                          'add-admin',
                          async () => {
                            await addAdminUser(newAdminUid, newAdminEmail, 'admin');
                            setNewAdminUid('');
                            setNewAdminEmail('');
                          },
                          'Administrador adicionado com sucesso.',
                        )
                      }
                      className="px-4 py-2 text-xs font-semibold bg-zinc-100 hover:bg-white text-zinc-950 rounded-sm disabled:opacity-40"
                    >
                      Conceder Acesso
                    </button>
                  </div>

                  {admins.length > 0 && (
                    <div className="divide-y divide-zinc-800 border-t border-zinc-800 text-xs">
                      {admins.map((adm) => (
                        <div key={adm.uid} className="py-3 flex items-center justify-between gap-4">
                          <div>
                            <p className="text-zinc-200">{adm.email}</p>
                            <p className="font-mono-tabular text-[11px] text-zinc-500">
                              {adm.uid}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              void runAction(
                                `rm-adm-${adm.uid}`,
                                () => removeAdminUser(adm.uid),
                                'Administrador removido.',
                              )
                            }
                            className="text-zinc-400 hover:text-red-400"
                          >
                            Revogar
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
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
        groups={groups}
        queue={dramaticQueue}
        staticBuckets={dramaticStaticBuckets}
        saving={busyAction === 'save-dramatic-draw'}
        onConfirmSave={handleConfirmDramaticSave}
        onReshuffle={() => openDramaticDrawStage(dramaticSourceUsed)}
      />

      {/* Simplified Participant & Channel Modal with Automatic YouTube Channel + Photo Recognition */}
      {isParticipantModalOpen && editingParticipant && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleSaveParticipant}
            className="w-full max-w-xl border border-zinc-800 bg-[#0b0b0e] rounded-sm p-6 space-y-5 max-h-[92vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b border-zinc-800 pb-4">
              <div>
                <h2 className="font-display text-xl font-semibold text-white">
                  Participante & Canal
                </h2>
                <p className="text-xs text-zinc-500 mt-0.5">
                  Cole o link ou @ do canal: a foto do canal e o nome são reconhecidos automaticamente ao colar ou salvar.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsParticipantModalOpen(false)}
                className="text-xs text-zinc-400 hover:text-white"
              >
                Fechar
              </button>
            </div>

            {/* YouTube Links + Live Channel Avatar Preview */}
            <div className="border border-zinc-800/80 bg-[#08080a] p-4 rounded-sm space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="block text-zinc-400 mb-1">Link ou @ do Canal</label>
                  <input
                    type="text"
                    value={editingParticipant.channelUrl || ''}
                    onChange={(e) =>
                      setEditingParticipant({
                        ...editingParticipant,
                        channelUrl: e.target.value,
                      })
                    }
                    placeholder="https://youtube.com/@canal ou @canal"
                    className="w-full px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                  />
                </div>
                <div>
                  <label className="block text-zinc-400 mb-1">Link do Vídeo da Edição</label>
                  <input
                    type="text"
                    value={editingParticipant.youtubeUrl}
                    onChange={(e) =>
                      setEditingParticipant({
                        ...editingParticipant,
                        youtubeUrl: e.target.value,
                      })
                    }
                    placeholder="https://www.youtube.com/watch?v=..."
                    className="w-full px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <div className="flex items-center gap-3 min-w-0">
                  <ParticipantAvatar
                    name={editingParticipant.name || editingParticipant.channelName || 'Canal'}
                    channelName={editingParticipant.channelName || undefined}
                    avatarUrl={editingParticipant.avatarUrl}
                    channelUrl={editingParticipant.channelUrl}
                    youtubeUrl={editingParticipant.youtubeUrl}
                    sizeClass="w-11 h-11"
                  />
                  <div className="min-w-0 text-xs">
                    <p className="font-medium text-white truncate">
                      {lookupLoading
                        ? 'Reconhecendo canal no YouTube...'
                        : editingParticipant.channelName ||
                          editingParticipant.name ||
                          'Cole o link acima'}
                    </p>
                    <p className="text-[11px] text-zinc-400 truncate">
                      {editingParticipant.avatarUrl
                        ? 'Foto de perfil do canal capturada automaticamente'
                        : lookupPreview?.channelName
                          ? 'Canal identificado'
                          : 'Reconhecimento automático ao colar ou salvar'}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={
                    lookupLoading ||
                    (!editingParticipant.channelUrl && !editingParticipant.youtubeUrl)
                  }
                  onClick={() =>
                    void runYouTubeLookup(
                      editingParticipant.channelUrl || '',
                      editingParticipant.youtubeUrl,
                      false,
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-zinc-200 border border-zinc-700 hover:border-zinc-500 disabled:opacity-40 rounded-sm transition-colors shrink-0"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{lookupLoading ? 'Buscando...' : 'Atualizar do YouTube'}</span>
                </button>
              </div>

              {lookupError && (
                <p className="text-xs text-red-300 border border-red-900/50 bg-red-950/20 px-3 py-2 rounded-sm">
                  {lookupError}
                </p>
              )}
            </div>

            {/* Simplified Essential Fields */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div>
                <label className="block text-zinc-400 mb-1">
                  Nome do editor (opcional se colar o link)
                </label>
                <input
                  type="text"
                  value={editingParticipant.name}
                  onChange={(e) =>
                    setEditingParticipant({ ...editingParticipant, name: e.target.value })
                  }
                  placeholder="Preenchido automaticamente pelo canal"
                  className="w-full px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                />
              </div>

              <div>
                <label className="block text-zinc-400 mb-1">Nome do canal</label>
                <input
                  type="text"
                  value={editingParticipant.channelName || ''}
                  onChange={(e) =>
                    setEditingParticipant({ ...editingParticipant, channelName: e.target.value })
                  }
                  placeholder="Reconhecido automaticamente"
                  className="w-full px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div>
                <label className="block text-zinc-400 mb-1">Grupo *</label>
                <select
                  value={editingParticipant.groupId}
                  onChange={(e) =>
                    setEditingParticipant({ ...editingParticipant, groupId: e.target.value })
                  }
                  className="w-full px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                >
                  {!participants.some((p) => p.id === editingParticipant.id) && (
                    <option value="__random__">Aleatório (sortear grupo disponível)</option>
                  )}
                  {groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-zinc-400 mb-1">Posição no grupo (1–4)</label>
                <input
                  type="number"
                  min={1}
                  max={16}
                  required
                  value={editingParticipant.slotOrder}
                  onChange={(e) =>
                    setEditingParticipant({
                      ...editingParticipant,
                      slotOrder: Number(e.target.value) || 1,
                    })
                  }
                  className="w-full px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white font-mono-tabular"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div>
                <label className="block text-zinc-400 mb-1">Título da edição (opcional)</label>
                <input
                  type="text"
                  value={editingParticipant.editTitle}
                  onChange={(e) =>
                    setEditingParticipant({ ...editingParticipant, editTitle: e.target.value })
                  }
                  placeholder="Automático pelo vídeo se vazio"
                  className="w-full px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                />
              </div>

              <div>
                <label className="block text-zinc-400 mb-1">
                  Foto do canal (preenchida automática)
                </label>
                <input
                  type="text"
                  value={editingParticipant.avatarUrl}
                  onChange={(e) =>
                    setEditingParticipant({ ...editingParticipant, avatarUrl: e.target.value })
                  }
                  placeholder="Capturada do canal do YouTube"
                  className="w-full px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                />
              </div>
            </div>

            <div className="text-xs">
              <label className="block text-zinc-400 mb-1">Descrição curta (opcional)</label>
              <textarea
                rows={2}
                value={editingParticipant.description}
                onChange={(e) =>
                  setEditingParticipant({ ...editingParticipant, description: e.target.value })
                }
                placeholder="Notas rápidas sobre a edição..."
                className="w-full px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white"
              />
            </div>

            <div className="flex flex-wrap items-center justify-end gap-3 pt-3 border-t border-zinc-800">
              <button
                type="button"
                onClick={() => setIsParticipantModalOpen(false)}
                className="px-4 py-2 text-xs text-zinc-300 border border-zinc-800 rounded-sm"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={
                  Boolean(busyAction) ||
                  lookupLoading ||
                  (!editingParticipant.name.trim() &&
                    !(editingParticipant.channelUrl || '').trim() &&
                    !editingParticipant.youtubeUrl.trim())
                }
                onClick={() => void saveParticipantInternal(editingParticipant, true)}
                className="px-4 py-2 text-xs font-medium text-zinc-200 border border-zinc-700 hover:border-zinc-500 disabled:opacity-40 rounded-sm"
              >
                Salvar e Próximo
              </button>
              <button
                type="submit"
                disabled={
                  Boolean(busyAction) ||
                  lookupLoading ||
                  (!editingParticipant.name.trim() &&
                    !(editingParticipant.channelUrl || '').trim() &&
                    !editingParticipant.youtubeUrl.trim())
                }
                className="px-5 py-2 text-xs font-semibold bg-zinc-100 hover:bg-white disabled:opacity-40 text-zinc-950 rounded-sm"
              >
                {busyAction === 'save-participant' ? 'Salvando...' : 'Salvar e Publicar'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Group Edit / Create Modal */}
      {isGroupModalOpen && editingGroup && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleSaveGroup}
            className="w-full max-w-md border border-zinc-800 bg-[#0b0b0e] rounded-sm p-6 space-y-4"
          >
            <h2 className="font-display text-xl font-semibold text-white">Configurar Grupo</h2>

            <div className="grid grid-cols-2 gap-4 text-xs">
              <div>
                <label className="block text-zinc-400 mb-1">Letra *</label>
                <input
                  type="text"
                  required
                  maxLength={4}
                  value={editingGroup.letter}
                  onChange={(e) =>
                    setEditingGroup({ ...editingGroup, letter: e.target.value.toUpperCase() })
                  }
                  className="w-full px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                />
              </div>
              <div>
                <label className="block text-zinc-400 mb-1">Ordem *</label>
                <input
                  type="number"
                  min={1}
                  max={64}
                  required
                  value={editingGroup.order}
                  onChange={(e) =>
                    setEditingGroup({ ...editingGroup, order: Number(e.target.value) || 1 })
                  }
                  className="w-full px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white font-mono-tabular"
                />
              </div>
            </div>

            <div className="text-xs">
              <label className="block text-zinc-400 mb-1">Nome de exibição *</label>
              <input
                type="text"
                required
                value={editingGroup.name}
                onChange={(e) => setEditingGroup({ ...editingGroup, name: e.target.value })}
                className="w-full px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white"
              />
            </div>

            <div className="text-xs">
              <label className="block text-zinc-400 mb-1">Vagas de classificação no grupo</label>
              <input
                type="number"
                min={1}
                max={16}
                required
                value={editingGroup.qualifiedCount}
                onChange={(e) =>
                  setEditingGroup({
                    ...editingGroup,
                    qualifiedCount: Number(e.target.value) || 2,
                  })
                }
                className="w-full px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white font-mono-tabular"
              />
            </div>

            <div className="flex justify-end gap-3 pt-3 border-t border-zinc-800">
              <button
                type="button"
                onClick={() => setIsGroupModalOpen(false)}
                className="px-4 py-2 text-xs text-zinc-300 border border-zinc-800 rounded-sm"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={Boolean(busyAction)}
                className="px-5 py-2 text-xs font-semibold bg-zinc-100 hover:bg-white text-zinc-950 rounded-sm"
              >
                Salvar Grupo
              </button>
            </div>
          </form>
        </div>
      )}
    </motion.div>
  );
}
