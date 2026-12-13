import {
  AlertCircle,
  BarChart2,
  CheckCircle2,
  Database,
  Dices,
  ExternalLink,
  Eye,
  EyeOff,
  Film,
  GitBranch,
  Layers,
  Lock,
  LogOut,
  Megaphone,
  RefreshCw,
  Shield,
  Sliders,
  UserPlus,
  Users,
  Vote,
  Youtube,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  DramaticDrawStage,
  type DramaticDrawQueueItem,
} from '../components/DramaticDrawStage';
import {
  AdminAnnouncementsTab,
  AdminPartnersTab,
} from '../components/admin/AdminAnnouncementsPartnersTabs';
import { AdminDrawTab, AdminGroupsTab } from '../components/admin/AdminDrawGroupsTabs';
import { AdminKnockoutTab } from '../components/admin/AdminKnockoutTab';
import { GroupEditorModal, ParticipantEditorModal } from '../components/admin/AdminModals';
import { AdminOverviewTab } from '../components/admin/AdminOverviewTab';
import { AdminParticipantsTab } from '../components/admin/AdminParticipantsTab';
import { AdminRegistrationsTab } from '../components/admin/AdminRegistrationsTab';
import { AdminSettingsTab } from '../components/admin/AdminSettingsTab';
import { AdminVideosTab } from '../components/admin/AdminVideosTab';
import { AdminVotingTab } from '../components/admin/AdminVotingTab';
import {
  type AdminTab,
  formatAdminError,
  looksLikeYouTubeInput,
  secureShuffle,
} from '../components/admin/adminUtils';
import { useRouter } from '../context/RouterContext';
import { signInAdmin, signInAdminWithRedirect, signOutAdmin } from '../services/authService';
import {
  batchUpdateParticipantAvatars,
  deleteParticipant,
  ensureChampionshipInitialized,
  fetchAdmins,
  fetchAllVotesForAdmin,
  initializeChampionshipInFirestore,
  removeExampleParticipants,
  saveChampionshipConfig,
  upsertGroup,
  upsertParticipant,
} from '../services/championshipService';
import {
  batchAssignApprovedDrawToGroups,
  batchUpdatePreRegistrationAvatars,
  batchUpdateRegistrationAvatars,
  fetchChannelRegistryForAdmin,
  fetchPreRegistrationsForAdmin,
  fetchRegistrationsForAdmin,
  pickRandomAvailableGroupId,
} from '../services/registrationService';
import {
  clearAvatarCache,
  lookupYouTubeMetadata,
  resolveMissingChannelAvatarsBatch,
} from '../services/youtubeLookupService';
import type {
  AdminUser,
  AuthSessionState,
  ChampionshipConfig,
  ChannelRegistryRecord,
  Group,
  Matchup,
  Participant,
  PreRegistrationRecord,
  RegistrationRecord,
  VoteRecord,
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
  onRefreshData: () => Promise<void>;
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
  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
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
  const [editingParticipant, setEditingParticipant] = useState<Participant | null>(null);
  const [isParticipantModalOpen, setIsParticipantModalOpen] = useState(false);
  const [lookupPreview, setLookupPreview] = useState<YouTubeLookupResult | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [lookupLoading, setLookupLoading] = useState(false);
  const lastLookedUpKeyRef = useRef<string>('');

  // Group Editor State
  const [editingGroup, setEditingGroup] = useState<Group | null>(null);
  const [isGroupModalOpen, setIsGroupModalOpen] = useState(false);

  // Config & Regulation Draft State (protected against background avatar-sync overwrites)
  const [configDraft, setConfigDraftState] = useState<ChampionshipConfig>(config);
  const configDirtyRef = useRef(false);
  const setConfigDraft: React.Dispatch<React.SetStateAction<ChampionshipConfig>> = (updater) => {
    configDirtyRef.current = true;
    setConfigDraftState(updater);
  };
  useEffect(() => {
    if (!configDirtyRef.current && !busyAction) {
      setConfigDraftState(config);
    }
  }, [config, busyAction]);

  const nowMs = useNowTick(1000);

  // Registrations Queue + New Year Pre-Registrations + Persistent Channel Registry State
  const [registrations, setRegistrations] = useState<RegistrationRecord[]>([]);
  const [preRegistrations, setPreRegistrations] = useState<PreRegistrationRecord[]>([]);
  const [channelRegistry, setChannelRegistry] = useState<ChannelRegistryRecord[]>([]);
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

  const loadAdminRecords = async () => {
    if (!authSession.isAdmin) return;
    setLoadingVotes(true);
    try {
      const [vList, aList, rList, preList, regDbList] = await Promise.all([
        fetchAllVotesForAdmin().catch(() => null),
        fetchAdmins().catch(() => []),
        fetchRegistrationsForAdmin().catch(() => []),
        fetchPreRegistrationsForAdmin().catch(() => []),
        fetchChannelRegistryForAdmin().catch(() => []),
      ]);
      if (vList !== null) setVotes(vList);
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
            <Shield className="w-4 h-4 text-amber-400" />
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
            className="min-h-[42px] inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium text-zinc-200 border border-zinc-700 hover:border-zinc-500 rounded-sm"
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
    const partnerList = configDraft.partnerYoutubers || [];
    const targetParticipants =
      scope === 'partners'
        ? []
        : participants.filter(
            (p) => !p.isDemo && (Boolean(p.channelUrl?.trim()) || Boolean(p.youtubeUrl?.trim())),
          );
    const targetPartners = partnerList.filter((partner) => Boolean(partner.channelUrl?.trim()));
    const targetRegistrations =
      scope === 'partners' ? [] : registrations.filter((r) => Boolean(r.channelUrl?.trim()));
    const targetPreRegistrations =
      scope === 'partners'
        ? []
        : preRegistrations.filter((pre) => Boolean(pre.channelUrl?.trim()));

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
            participants,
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
    const existingInGroup = participants.filter((p) => p.groupId === groupId);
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
          await applyGroupDrawAssignmentsFallback();
        }
        setDramaticDrawOpen(false);
      },
      `Sorteio (${dramaticSeed}) salvo e anunciado oficialmente nos 8 grupos!`,
    );

    async function applyGroupDrawAssignmentsFallback() {
      const { applyGroupDrawAssignments } = await import('../services/championshipService');
      await applyGroupDrawAssignments(
        dramaticQueue.map((item) => ({
          participantId: item.itemId,
          groupId: item.groupId,
          slotOrder: item.slotOrder,
        })),
        participants,
      );
      if (dramaticReplaceDemoIds.length > 0) {
        const toRemove = participants.filter((p) => dramaticReplaceDemoIds.includes(p.id));
        if (toRemove.length > 0) {
          await removeExampleParticipants(toRemove);
        }
      }
    }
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
        ? (exampleToReplace?.slotOrder ??
          participants.filter((p) => p.groupId === resolvedGroupId && !p.isDemo).length + 1)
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

  const pendingRegistrationsCount = registrations.filter((r) => r.status === 'pending').length;
  const realParticipantsList = participants.filter((p) => !p.isDemo);
  const missingVideosCount = realParticipantsList.filter((p) => !p.youtubeUrl?.trim()).length;

  const navGroups: Array<{
    section: string;
    items: Array<{ id: AdminTab; label: string; icon: typeof BarChart2; badge: number }>;
  }> = [
    {
      section: 'Operação Diária',
      items: [
        { id: 'overview', label: 'Visão Geral', icon: BarChart2, badge: 0 },
        {
          id: 'registrations',
          label: 'Inscrições & Pré',
          icon: UserPlus,
          badge: pendingRegistrationsCount,
        },
        { id: 'participants', label: 'Participantes', icon: Users, badge: 0 },
        {
          id: 'videos',
          label: 'Vídeos das Edits',
          icon: Film,
          badge: missingVideosCount,
        },
      ],
    },
    {
      section: 'Torneio & Votação',
      items: [
        { id: 'voting', label: 'Votação & Horários', icon: Shield, badge: 0 },
        { id: 'draw', label: 'Sorteio (A–H)', icon: Dices, badge: 0 },
        { id: 'groups', label: 'Grupos', icon: Layers, badge: 0 },
        { id: 'knockout', label: 'Chaveamento', icon: GitBranch, badge: 0 },
      ],
    },
    {
      section: 'Conteúdo & Regras',
      items: [
        {
          id: 'announcements',
          label: 'Anúncios',
          icon: Megaphone,
          badge: config.announcement?.enabled ? 1 : 0,
        },
        {
          id: 'partners',
          label: 'Parceiros & Org.',
          icon: Youtube,
          badge: configDraft.partnerYoutubers?.length || 0,
        },
        { id: 'settings', label: 'Site, Regras & Admins', icon: Sliders, badge: 0 },
      ],
    },
  ];

  const flatNavItems = navGroups.flatMap((g) => g.items);

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
      className="max-w-7xl mx-auto px-4 sm:px-6 pt-8 space-y-6"
    >
      {/* Top Admin Studio Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-zinc-800/80 pb-5">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400">
            <span className="font-mono-tabular text-amber-400">Painel de Controle</span>
            <span>·</span>
            <span>{config.edition}</span>
            <span>·</span>
            <span className="truncate">{authSession.user.email}</span>
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-white">
            Administração — {config.title}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => navigate('/')}
            className="min-h-[42px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-zinc-200 border border-zinc-800 bg-[#0b0b0e] hover:border-zinc-600 rounded-sm whitespace-nowrap"
          >
            <span>Ver Site Público</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            disabled={loadingVotes || Boolean(busyAction)}
            onClick={() => {
              configDirtyRef.current = false;
              void Promise.allSettled([onRefreshData(), loadAdminRecords()]);
            }}
            className="min-h-[42px] inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-zinc-300 border border-zinc-800 bg-[#0b0b0e] hover:border-zinc-600 rounded-sm whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingVotes ? 'animate-spin' : ''}`} />
            <span>Atualizar dados</span>
          </button>

          <button
            type="button"
            onClick={() => void signOutAdmin()}
            className="min-h-[42px] inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-zinc-300 border border-zinc-800 bg-[#0b0b0e] hover:border-zinc-600 hover:text-white rounded-sm whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sair</span>
          </button>
        </div>
      </div>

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

      {/* First-Run Firestore Initialization Prompt */}
      {isPreviewDemo && (
        <div className="studio-panel-accent p-6 rounded-sm flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-medium text-amber-300">
              <Database className="w-4 h-4" />
              <span>1º Passo · Ativar Campeonato no Banco de Dados</span>
            </div>
            <p className="text-sm text-zinc-100 font-medium">
              Clique ao lado para ativar os 8 grupos (já abertos para votação) e liberar os votos
              públicos imediatamente.
            </p>
            <p className="text-xs text-zinc-400">
              Depois é só editar cada participante para trocar pelo canal e vídeo real do YouTube.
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
              className="min-h-[44px] px-5 py-3 text-xs font-semibold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-sm transition-colors"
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
              className="min-h-[44px] px-3.5 py-2.5 text-xs font-medium text-zinc-300 hover:text-white border border-zinc-700 hover:border-zinc-500 rounded-sm transition-colors"
            >
              Criar grupos vazios
            </button>
          </div>
        </div>
      )}

      {/* Always-visible Compact Live KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 studio-panel rounded-sm divide-y sm:divide-y-0 sm:divide-x divide-zinc-800/80 text-xs">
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

      {/* Quick 1-Click Foco na Votação Strip */}
      {(() => {
        const votingFocusActive = Boolean(
          configDraft.votingFocusMode ?? configDraft.preRegistrationHidden,
        );
        return (
          <div
            className={`rounded-sm border p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 transition-colors ${
              votingFocusActive
                ? 'border-amber-400/70 bg-[#14120c]'
                : 'border-zinc-800/80 bg-[#0b0b0e]'
            }`}
          >
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-xs font-semibold text-amber-300">
                <Vote className="w-4 h-4 shrink-0" />
                <span>
                  Modo Foco na Votação:{' '}
                  {votingFocusActive ? 'ATIVO NA TELA INICIAL' : 'DESATIVADO'}
                </span>
              </div>
              <p className="text-xs text-zinc-300 max-w-2xl leading-relaxed">
                Ative com 1 clique para esconder avisos de pré-inscrição da página inicial e colocar
                a votação dos grupos e vídeos dos editores no topo. Todas as pré-inscrições
                continuam salvas.
              </p>
            </div>

            <button
              type="button"
              disabled={Boolean(busyAction)}
              onClick={() => {
                const nextFocus = !votingFocusActive;
                const nextConfig: ChampionshipConfig = {
                  ...configDraft,
                  votingFocusMode: nextFocus,
                  preRegistrationHidden: nextFocus,
                };
                setConfigDraft(nextConfig);
                void runAction(
                  'toggle-voting-focus-bar',
                  async () => {
                    if (isPreviewDemo) {
                      await ensureChampionshipInitialized(false, nextConfig);
                    } else {
                      await saveChampionshipConfig(nextConfig);
                    }
                  },
                  nextFocus
                    ? 'Foco na Votação ATIVADO e salvo! A tela inicial agora destaca grupos e vídeos.'
                    : 'Foco na Votação desativado — pré-inscrição visível novamente conforme agendamento.',
                );
              }}
              className={`min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-sm border transition-colors whitespace-nowrap shrink-0 disabled:opacity-45 ${
                votingFocusActive
                  ? 'bg-amber-400 hover:bg-amber-300 border-amber-300 text-zinc-950'
                  : 'bg-[#121216] hover:border-amber-400/70 border-zinc-700 text-zinc-100'
              }`}
            >
              {votingFocusActive ? (
                <EyeOff className="w-4 h-4 shrink-0" />
              ) : (
                <Eye className="w-4 h-4 shrink-0" />
              )}
              <span>
                {busyAction === 'toggle-voting-focus-bar'
                  ? 'Salvando...'
                  : votingFocusActive
                    ? 'Foco na Votação ATIVO (Clique p/ Desativar)'
                    : 'Ativar Foco na Votação'}
              </span>
            </button>
          </div>
        );
      })()}

      {/* Main Categorized Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start">
        {/* Mobile Horizontal Category Bar */}
        <nav
          aria-label="Seções do painel administrativo"
          className="flex lg:hidden items-center gap-1.5 overflow-x-auto pb-1 studio-panel p-1.5 rounded-sm"
        >
          {flatNavItems.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`min-h-[44px] inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-sm transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-zinc-100 text-zinc-950 font-semibold'
                    : 'text-zinc-400 hover:text-zinc-100 hover:bg-[#121216]'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{tab.label}</span>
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
        </nav>

        {/* Desktop Categorized Sidebar */}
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
                    className={`w-full min-h-[40px] flex items-center justify-between gap-2 px-3 py-2 text-xs font-medium rounded-sm transition-colors text-left ${
                      active
                        ? 'bg-zinc-100 text-zinc-950 font-semibold'
                        : 'text-zinc-400 hover:text-zinc-100 hover:bg-[#121216]'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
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
            </div>
          ))}
        </aside>

        {/* Active Tab Workspace */}
        <div className="lg:col-span-9 space-y-6 min-w-0">
          {activeTab === 'overview' && (
            <AdminOverviewTab
              groups={groups}
              participants={participants}
              votes={votes}
              stats={stats}
              registrationsCount={registrations.length}
              pendingRegistrationsCount={pendingRegistrationsCount}
              preRegistrationsCount={preRegistrations.length}
              onNavigateTab={setActiveTab}
            />
          )}

          {activeTab === 'participants' && (
            <AdminParticipantsTab
              groups={groups}
              participants={participants}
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

          {activeTab === 'videos' && (
            <AdminVideosTab
              groups={groups}
              participants={participants}
              isPreviewDemo={isPreviewDemo}
              busyAction={busyAction}
              runAction={runAction}
            />
          )}

          {activeTab === 'registrations' && (
            <AdminRegistrationsTab
              authSession={authSession}
              config={config}
              configDraft={configDraft}
              setConfigDraft={setConfigDraft}
              groups={groups}
              participants={participants}
              registrations={registrations}
              preRegistrations={preRegistrations}
              channelRegistry={channelRegistry}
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

          {activeTab === 'partners' && (
            <AdminPartnersTab
              configDraft={configDraft}
              setConfigDraft={setConfigDraft}
              isPreviewDemo={isPreviewDemo}
              busyAction={busyAction}
              runAction={runAction}
              onSyncAllAvatars={handleSyncAllAvatars}
            />
          )}

          {activeTab === 'announcements' && (
            <AdminAnnouncementsTab
              configDraft={configDraft}
              setConfigDraft={setConfigDraft}
              isPreviewDemo={isPreviewDemo}
              busyAction={busyAction}
              runAction={runAction}
              onNavigateTab={setActiveTab}
            />
          )}

          {activeTab === 'draw' && (
            <AdminDrawTab
              groups={groups}
              participants={participants}
              registrations={registrations}
              isPreviewDemo={isPreviewDemo}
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

          {activeTab === 'groups' && (
            <AdminGroupsTab
              groups={groups}
              participants={participants}
              isPreviewDemo={isPreviewDemo}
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

          {activeTab === 'knockout' && (
            <AdminKnockoutTab
              config={config}
              configDraft={configDraft}
              setConfigDraft={setConfigDraft}
              groups={groups}
              matchups={matchups}
              matchupsPersisted={matchupsPersisted}
              participants={participants}
              votes={votes}
              isPreviewDemo={isPreviewDemo}
              busyAction={busyAction}
              nowMs={nowMs}
              runAction={runAction}
            />
          )}

          {activeTab === 'voting' && (
            <AdminVotingTab
              configDraft={configDraft}
              setConfigDraft={setConfigDraft}
              groups={groups}
              matchups={matchups}
              matchupsPersisted={matchupsPersisted}
              participants={participants}
              votes={votes}
              isPreviewDemo={isPreviewDemo}
              busyAction={busyAction}
              nowMs={nowMs}
              runAction={runAction}
            />
          )}

          {activeTab === 'settings' && (
            <AdminSettingsTab
              authSession={authSession}
              configDraft={configDraft}
              setConfigDraft={setConfigDraft}
              admins={admins}
              isPreviewDemo={isPreviewDemo}
              busyAction={busyAction}
              runAction={runAction}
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
        groups={groups}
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
        groups={groups}
        participants={participants}
        busyAction={busyAction}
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
    </motion.div>
  );
}
