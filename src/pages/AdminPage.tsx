import {
  AlertCircle,
  BarChart2,
  CheckCircle2,
  Database,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  GitBranch,
  Layers,
  Lock,
  LogOut,
  Plus,
  RefreshCw,
  Shield,
  Sliders,
  Trash2,
  Trophy,
  Users,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useEffect, useMemo, useState } from 'react';
import { ParticipantAvatar } from '../components/ParticipantAvatar';
import { KNOCKOUT_STAGES, isSafeHttpUrl, resolveVideoThumbnailUrl } from '../config/constants';
import { useRouter } from '../context/RouterContext';
import { signInAdmin, signInAdminWithRedirect, signOutAdmin } from '../services/authService';
import {
  addAdminUser,
  advanceWinnerToNextMatchup,
  bulkUpdateGroupsVotingStatus,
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
  publishGroupResults,
  publishMatchupResults,
  removeAdminUser,
  saveChampionshipConfig,
  upsertGroup,
  upsertMatchup,
  upsertParticipant,
} from '../services/championshipService';
import { lookupYouTubeMetadata } from '../services/youtubeLookupService';
import type {
  AdminUser,
  AuthSessionState,
  ChampionshipConfig,
  ChampionshipStatus,
  Group,
  KnockoutStage,
  Matchup,
  Participant,
  VoteRecord,
  VotingStatus,
  YouTubeLookupResult,
} from '../types/championship';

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

type AdminTab = 'overview' | 'participants' | 'groups' | 'knockout' | 'voting' | 'settings';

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

  // Group Editor State
  const [editingGroup, setEditingGroup] = useState<Group | null>(null);
  const [isGroupModalOpen, setIsGroupModalOpen] = useState(false);

  // Config & Regulation Draft State
  const [configDraft, setConfigDraft] = useState<ChampionshipConfig>(config);
  useEffect(() => {
    setConfigDraft(config);
  }, [config]);

  // Additional Admin Form State
  const [newAdminUid, setNewAdminUid] = useState('');
  const [newAdminEmail, setNewAdminEmail] = useState('');

  const loadAdminRecords = async () => {
    if (!authSession.isAdmin) return;
    setLoadingVotes(true);
    try {
      const [vList, aList] = await Promise.all([
        fetchAllVotesForAdmin(),
        fetchAdmins().catch(() => []),
      ]);
      setVotes(vList);
      setAdmins(aList);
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
    if (authSession.ready && authSession.isAdmin && !isPreviewDemo) {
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

  const runAction = async (key: string, fn: () => Promise<void>, successMessage: string) => {
    setBusyAction(key);
    setFeedback(null);
    try {
      await fn();
      await onRefreshData();
      await loadAdminRecords();
      setFeedback({ type: 'success', text: successMessage });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: formatAdminError(err),
      });
    } finally {
      setBusyAction(null);
    }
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
    setEditingParticipant({
      ...p,
      channelName: p.channelName || '',
      channelUrl: p.channelUrl || '',
      bannerUrl: p.bannerUrl || '',
      thumbnailUrl: p.thumbnailUrl || '',
    });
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

  const handleYouTubeLookup = async () => {
    if (!editingParticipant) return;
    setLookupLoading(true);
    setLookupError(null);
    setLookupPreview(null);
    try {
      const res = await lookupYouTubeMetadata({
        channelUrl: editingParticipant.channelUrl,
        videoUrl: editingParticipant.youtubeUrl,
      });
      setLookupPreview(res);
      // Auto-apply retrieved fields immediately to make editing effortless
      setEditingParticipant((prev) =>
        prev
          ? {
              ...prev,
              name: prev.name.trim() || res.channelName || '',
              channelName: res.channelName || prev.channelName || '',
              channelUrl: res.channelUrl || prev.channelUrl || '',
              avatarUrl: res.avatarUrl || prev.avatarUrl || '',
              bannerUrl: res.bannerUrl || prev.bannerUrl || '',
              editTitle: res.videoTitle || prev.editTitle || '',
              thumbnailUrl: res.thumbnailUrl || prev.thumbnailUrl || '',
              isDemo: false,
            }
          : null,
      );
    } catch (err) {
      setLookupError(
        err instanceof Error ? err.message : 'Não foi possível importar metadados do YouTube.',
      );
    } finally {
      setLookupLoading(false);
    }
  };

  const applyLookupPreview = () => {
    if (!editingParticipant || !lookupPreview) return;
    setEditingParticipant({
      ...editingParticipant,
      name: editingParticipant.name.trim() || lookupPreview.channelName || '',
      channelName: lookupPreview.channelName || editingParticipant.channelName || '',
      channelUrl: lookupPreview.channelUrl || editingParticipant.channelUrl || '',
      avatarUrl: lookupPreview.avatarUrl || editingParticipant.avatarUrl || '',
      bannerUrl: lookupPreview.bannerUrl || editingParticipant.bannerUrl || '',
      editTitle: lookupPreview.videoTitle || editingParticipant.editTitle || '',
      thumbnailUrl: lookupPreview.thumbnailUrl || editingParticipant.thumbnailUrl || '',
      isDemo: false,
    });
  };

  const saveParticipantInternal = async (
    participantToSave: Participant,
    addNextAfterSave: boolean,
  ) => {
    const cleanName = participantToSave.name.trim();
    if (!cleanName) return;
    const normalized: Participant = {
      ...participantToSave,
      name: cleanName,
      editTitle: participantToSave.editTitle.trim() || `Edição — ${cleanName}`,
      isDemo: participantToSave.isDemo && !participantToSave.youtubeUrl && !participantToSave.channelUrl,
    };

    await runAction(
      'save-participant',
      async () => {
        if (isPreviewDemo) {
          await ensureChampionshipInitialized(normalized.id.startsWith('demo_'));
        }
        await upsertParticipant(normalized);
      },
      `"${normalized.name}" salvo e publicado ao vivo no site.`,
    );

    if (addNextAfterSave) {
      let nextGroupId = normalized.groupId;
      let nextSlot = normalized.slotOrder + 1;
      if (nextSlot > 4) {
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
            { id: 'participants', label: 'Participantes & Canais', icon: Users },
            { id: 'voting', label: 'Votação & Resultados', icon: Shield },
            { id: 'knockout', label: 'Mata-Mata (Oitavas → Final)', icon: GitBranch },
            { id: 'groups', label: 'Configurar Grupos', icon: Layers },
            { id: 'overview', label: 'Relatório de Votos', icon: BarChart2 },
            { id: 'settings', label: 'Regulamento & Admins', icon: Sliders },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id as AdminTab)}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 text-xs font-medium rounded-sm transition-colors text-left ${
                  active
                    ? 'bg-zinc-100 text-zinc-950'
                    : 'text-zinc-400 hover:text-zinc-100 hover:bg-[#121216]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{tab.label}</span>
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
                                      sizeClass="w-8 h-8"
                                    />
                                    <div className="min-w-0">
                                      <p className="font-medium text-zinc-100 truncate">
                                        #{p.slotOrder} · {p.name}
                                      </p>
                                      <p className="text-[11px] text-zinc-500 truncate">
                                        {p.channelName || 'Canal não informado'} ·{' '}
                                        {p.youtubeUrl ? 'Com vídeo' : 'Sem vídeo'} · {vCount} votos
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
                                    sizeClass="w-8 h-8"
                                  />
                                  <div className="min-w-0">
                                    <p className="font-medium text-zinc-100 truncate">{p.name}</p>
                                    <p className="text-[11px] text-zinc-500 truncate">
                                      {p.channelName || 'Sem canal'} · #{p.slotOrder}
                                      {p.isDemo ? ' · Exemplo' : ''}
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

          {/* TAB 3: GROUPS MANAGEMENT */}
          {activeTab === 'groups' && (
            <div className="space-y-6">
              <div className="flex items-center justify-between">
                <p className="text-xs text-zinc-400">
                  Organize as chaves e os competidores vinculados a cada grupo.
                </p>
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
                    Defina os confrontos 1v1, abra ou encerre votações (1 voto por confronto) e
                    avance vencedores automaticamente até a Grande Final.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 shrink-0">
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
                      </div>
                    );
                  })}
              </div>
            </div>
          )}

          {/* TAB 5: VOTING & PUBLICATION CONTROLS */}
          {activeTab === 'voting' && (
            <div className="space-y-6">
              <div className="border border-zinc-800/80 bg-[#0b0b0e] p-5 rounded-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <p className="text-xs text-zinc-400">
                  Controle abertura, encerramento, prazos agendados, alteração de voto e publicação
                  oficial por grupo ou em lote.
                </p>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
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
                        'Todos os 8 grupos foram abertos juntos para votação.',
                      )
                    }
                    className="px-3.5 py-2 text-xs font-semibold bg-zinc-100 hover:bg-white text-zinc-950 rounded-sm disabled:opacity-40"
                  >
                    Abrir Todos os Grupos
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
                        'Todos os grupos foram encerrados.',
                      )
                    }
                    className="px-3.5 py-2 text-xs font-medium text-zinc-200 border border-zinc-700 hover:border-zinc-500 rounded-sm disabled:opacity-40"
                  >
                    Encerrar Todos
                  </button>
                </div>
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
                                  );
                                },
                                g.resultsPublished
                                  ? `Resultados do ${g.name} ocultados do público.`
                                  : `Resultados do ${g.name} publicados oficialmente.`,
                              )
                            }
                            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-sm border border-zinc-700 bg-[#121216] text-zinc-200 hover:border-zinc-500 transition-colors"
                          >
                            {g.resultsPublished ? (
                              <>
                                <EyeOff className="w-3.5 h-3.5" />
                                <span>Ocultar Resultados</span>
                              </>
                            ) : (
                              <>
                                <Eye className="w-3.5 h-3.5" />
                                <span>Publicar Resultados</span>
                              </>
                            )}
                          </button>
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

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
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
                  <label className="block text-zinc-400 mb-1.5">Descrição pública do evento</label>
                  <textarea
                    rows={3}
                    value={configDraft.description}
                    onChange={(e) =>
                      setConfigDraft({ ...configDraft, description: e.target.value })
                    }
                    className="w-full px-3.5 py-2.5 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                  />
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
                      : 'Salvar Configurações e Regulamento'}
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

      {/* Participant & Channel Editor Modal with Instant YouTube Auto-Import & Save-and-Publish */}
      {isParticipantModalOpen && editingParticipant && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleSaveParticipant}
            className="w-full max-w-2xl border border-zinc-800 bg-[#0b0b0e] rounded-sm p-6 space-y-5 max-h-[92vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b border-zinc-800 pb-4">
              <div>
                <h2 className="font-display text-xl font-semibold text-white">
                  Participante & Canal
                </h2>
                <p className="text-xs text-zinc-500 mt-0.5">
                  Cole o link ou @ do canal / vídeo do YouTube para preencher automaticamente e salvar direto no site.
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

            {/* YouTube Links + Auto Import Bar */}
            <div className="border border-zinc-800/80 bg-[#08080a] p-4 rounded-sm space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="block text-zinc-400 mb-1">Canal do YouTube (URL ou @handle)</label>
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
                  <label className="block text-zinc-400 mb-1">URL do vídeo da competição</label>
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

              <div className="flex flex-wrap items-center justify-between gap-3">
                <button
                  type="button"
                  disabled={
                    lookupLoading ||
                    (!editingParticipant.channelUrl && !editingParticipant.youtubeUrl)
                  }
                  onClick={() => void handleYouTubeLookup()}
                  className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium bg-zinc-100 hover:bg-white disabled:opacity-40 text-zinc-950 rounded-sm transition-colors"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>
                    {lookupLoading ? 'Consultando YouTube...' : 'Importar e Preencher do YouTube'}
                  </span>
                </button>
                <span className="text-[11px] text-zinc-500">
                  Preenche automaticamente foto, banner, título e miniatura nos campos abaixo.
                </span>
              </div>

              {lookupError && (
                <p className="text-xs text-red-300 border border-red-900/50 bg-red-950/20 px-3 py-2 rounded-sm">
                  {lookupError}
                </p>
              )}

              {lookupPreview && (
                <div className="border border-zinc-700/80 bg-[#121216] p-4 rounded-sm space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-xs font-medium text-zinc-200">
                      Dados importados e aplicados (
                      {lookupPreview.source === 'youtube_api'
                        ? 'YouTube Data API'
                        : 'Metadados públicos / oEmbed'}
                      )
                    </span>
                    <button
                      type="button"
                      onClick={applyLookupPreview}
                      className="px-3 py-1 text-[11px] font-medium text-zinc-300 border border-zinc-700 hover:border-zinc-500 rounded-sm"
                    >
                      Reaplicar
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                    <div className="flex items-center gap-3">
                      <ParticipantAvatar
                        name={editingParticipant.name || lookupPreview.channelName || 'Canal'}
                        channelName={lookupPreview.channelName || undefined}
                        avatarUrl={lookupPreview.avatarUrl || ''}
                        sizeClass="w-11 h-11"
                      />
                      <div className="min-w-0">
                        <p className="font-medium text-white truncate">
                          {lookupPreview.channelName || 'Canal não identificado'}
                        </p>
                        <p className="text-[11px] text-zinc-400 truncate">
                          {lookupPreview.channelUrl || 'URL do canal não informada'}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-3">
                      {lookupPreview.thumbnailUrl && isSafeHttpUrl(lookupPreview.thumbnailUrl) ? (
                        <img
                          src={lookupPreview.thumbnailUrl}
                          alt="Prévia da miniatura"
                          referrerPolicy="no-referrer"
                          className="w-20 aspect-video object-cover rounded-sm border border-zinc-700 shrink-0"
                        />
                      ) : null}
                      <p className="text-zinc-300 line-clamp-2">
                        {lookupPreview.videoTitle || 'Título do vídeo não encontrado'}
                      </p>
                    </div>
                  </div>

                  {lookupPreview.warnings.length > 0 && (
                    <div className="text-[11px] text-zinc-400 space-y-0.5 pt-1 border-t border-zinc-800">
                      {lookupPreview.warnings.map((w, i) => (
                        <p key={i}>• {w}</p>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Editable Fields */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div>
                <label className="block text-zinc-400 mb-1">Nome do editor *</label>
                <input
                  type="text"
                  required
                  value={editingParticipant.name}
                  onChange={(e) =>
                    setEditingParticipant({ ...editingParticipant, name: e.target.value })
                  }
                  placeholder="Ex: Nome ou apelido do editor"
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
                  placeholder="Preenchido automaticamente ou manual"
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
                  {groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-zinc-400 mb-1">Ordem no grupo (1–4)</label>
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

            <div className="text-xs">
              <label className="block text-zinc-400 mb-1">Título da edição (opcional — gera automático se vazio)</label>
              <input
                type="text"
                value={editingParticipant.editTitle}
                onChange={(e) =>
                  setEditingParticipant({ ...editingParticipant, editTitle: e.target.value })
                }
                placeholder="Ex: Edição Oficial — Grupo A"
                className="w-full px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div>
                <label className="block text-zinc-400 mb-1">Foto do canal (URL)</label>
                <input
                  type="text"
                  value={editingParticipant.avatarUrl}
                  onChange={(e) =>
                    setEditingParticipant({ ...editingParticipant, avatarUrl: e.target.value })
                  }
                  placeholder="https://..."
                  className="w-full px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                />
              </div>
              <div>
                <label className="block text-zinc-400 mb-1">Banner do canal (opcional)</label>
                <input
                  type="text"
                  value={editingParticipant.bannerUrl || ''}
                  onChange={(e) =>
                    setEditingParticipant({ ...editingParticipant, bannerUrl: e.target.value })
                  }
                  placeholder="https://..."
                  className="w-full px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                />
              </div>
              <div>
                <label className="block text-zinc-400 mb-1">Miniatura do vídeo (opcional)</label>
                <input
                  type="text"
                  value={editingParticipant.thumbnailUrl || ''}
                  onChange={(e) =>
                    setEditingParticipant({ ...editingParticipant, thumbnailUrl: e.target.value })
                  }
                  placeholder="Automática do YouTube"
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
                className="w-full px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white"
              />
            </div>

            <label className="flex items-center gap-2.5 text-xs text-zinc-300 cursor-pointer">
              <input
                type="checkbox"
                checked={editingParticipant.isDemo}
                onChange={(e) =>
                  setEditingParticipant({ ...editingParticipant, isDemo: e.target.checked })
                }
                className="accent-zinc-200 w-4 h-4"
              />
              <span>Identificar como registro demonstrativo</span>
            </label>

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
                disabled={Boolean(busyAction) || !editingParticipant.name.trim()}
                onClick={() => void saveParticipantInternal(editingParticipant, true)}
                className="px-4 py-2 text-xs font-medium text-zinc-200 border border-zinc-700 hover:border-zinc-500 disabled:opacity-40 rounded-sm"
              >
                Salvar e Adicionar Próximo
              </button>
              <button
                type="submit"
                disabled={Boolean(busyAction) || !editingParticipant.name.trim()}
                className="px-5 py-2 text-xs font-semibold bg-zinc-100 hover:bg-white disabled:opacity-40 text-zinc-950 rounded-sm"
              >
                {busyAction === 'save-participant' ? 'Publicando...' : 'Salvar e Publicar'}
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
