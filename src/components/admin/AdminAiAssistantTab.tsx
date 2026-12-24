import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowUp,
  ArrowUpRight,
  Ban,
  Brain,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Menu,
  MessageSquare,
  PanelLeft,
  PanelRight,
  Pencil,
  Pin,
  Plus,
  RefreshCw,
  RotateCcw,
  Scale,
  Search,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { adminAction, resolveAdminAiQueue } from '../../services/adminApiClient';
import type {
  AiConfigPatch,
  AiSuggestedAnnouncement,
  AiSuggestedChatAction,
  AiSuggestedRole,
  AiSuggestedStageCue,
  AiSuggestedTournamentAction,
  ChampionshipConfig,
  CustomSiteTheme,
  KromaMemoryItem,
  KromaOperatorTone,
  KromaOperatorVerbosity,
} from '../../types/championship';
import { buildKromaStarterPrompts } from '../../utils/adminDiagnostics';
import type { SmartTournamentAnalysis } from '../../utils/smartTournament';
import { KromaActionCards } from './KromaActionCards';
import { useKroma, type KromaChatEntry, type KromaThread } from './KromaContext';
import { KromaDqView } from './KromaDqView';
import { KromaMark } from './KromaMark';
import { KromaMarkdown } from './KromaMarkdown';
import type { AdminActionRunner, AdminNavigateFn } from './adminUtils';

interface AdminAiAssistantTabProps {
  configDraft: ChampionshipConfig;
  setConfigDraft: React.Dispatch<React.SetStateAction<ChampionshipConfig>>;
  busyAction: string | null;
  runAction: AdminActionRunner;
  onNavigate: AdminNavigateFn;
  onPendingCountChange?: (count: number) => void;
  actorEmail?: string;
  onOpenAdminNav?: () => void;
  smartState?: SmartTournamentAnalysis | null;
  pendingRegistrationsCount?: number;
  missingVideosCount?: number;
  inconsistencyCount?: number;
}

type DeskView = 'chat' | 'dq' | 'memories' | 'queue' | 'personalize';

const TAB_LABELS: Record<string, string> = {
  overview: 'Resumo',
  ai: 'Kroma',
  'kroma-hq': 'Kroma HQ',
  themes: 'Temas',
  broadcast: 'Telão ao Vivo',
  voting: 'Votações',
  groups: 'Grupos',
  knockout: 'Mata-mata',
  bracket: 'Chaveamento',
  participants: 'Participantes',
  registrations: 'Inscrições',
  community: 'Comunidade',
  settings: 'Ajustes',
  system: 'Sistema',
  feedback: 'Feedbacks',
};

const TONE_OPTIONS: Array<{
  id: KromaOperatorTone;
  label: string;
  short: string;
  desc: string;
}> = [
  {
    id: 'direta',
    label: 'Direta',
    short: 'Direta',
    desc: 'Executiva, clara e sem rodeios. Prioriza ação e objetividade.',
  },
  {
    id: 'estrategica',
    label: 'Estratégica',
    short: 'Estratégica',
    desc: 'Explica riscos, dependências e ordem de prioridade antes de agir.',
  },
  {
    id: 'live',
    label: 'Ritmo de live',
    short: 'Live',
    desc: 'Frases curtas e escaneáveis em 2 segundos durante transmissão.',
  },
];

const VERBOSITY_OPTIONS: Array<{
  id: KromaOperatorVerbosity;
  label: string;
  desc: string;
}> = [
  { id: 'concisa', label: 'Concisa', desc: 'Até ~120 palavras' },
  { id: 'equilibrada', label: 'Equilibrada', desc: 'Contexto na medida' },
  { id: 'profunda', label: 'Profunda', desc: 'Análise completa' },
];

const MEMORY_CATEGORIES: Array<{ id: KromaMemoryItem['category'] | 'all'; label: string }> = [
  { id: 'all', label: 'Todas' },
  { id: 'preferencia', label: 'Preferência' },
  { id: 'regra', label: 'Regra' },
  { id: 'live', label: 'Live' },
  { id: 'estilo', label: 'Estilo' },
  { id: 'geral', label: 'Geral' },
];

const MEMORY_CATEGORY_LABELS: Record<KromaMemoryItem['category'], string> = {
  preferencia: 'Preferência',
  regra: 'Regra',
  live: 'Live',
  estilo: 'Estilo',
  geral: 'Geral',
};

const SLASH_COMMANDS: Array<{ cmd: string; label: string; desc: string; template: string }> = [
  {
    cmd: '/resumo',
    label: 'Resumo executivo',
    desc: 'Publicados, em aberto, pendências e próximo passo',
    template:
      'Monte um resumo executivo da fase atual separando dados publicados, votações em andamento, pendências e o próximo passo recomendado.',
  },
  {
    cmd: '/empates',
    label: 'Checar empates',
    desc: 'Lista empates exatos e opções de desempate',
    template:
      'Verifique se há empates exatos agora e sugira como abrir o desempate relâmpago ou o aviso oficial.',
  },
  {
    cmd: '/avancar',
    label: 'Auto-completar fase',
    desc: 'Mostra vencedores prontos e gera cartão',
    template:
      'Mostre quais vencedores já podem avançar no mata-mata e gere o cartão para auto-completar a próxima fase.',
  },
  {
    cmd: '/auditoria',
    label: 'Auditar painel',
    desc: 'Inconsistências, foco, vídeos e ajustes',
    template:
      'Faça uma auditoria objetiva de inconsistências, sincronização de foco, participantes sem vídeo e pendências do CAMP JP.',
  },
  {
    cmd: '/anuncio',
    label: 'Aviso oficial (%)',
    desc: 'Redige comunicado público sem contagem bruta',
    template:
      'Escreva um aviso oficial curto para publicar no site agora sobre a fase atual (somente %, sem votos brutos) e gere o cartão.',
  },
  {
    cmd: '/tema',
    label: 'Criar tema visual',
    desc: 'Paleta completa e atmosfera animada sob medida',
    template: '/tema ',
  },
  {
    cmd: '/memoria',
    label: 'Ensinar regra/preferência',
    desc: 'Salva uma instrução na memória da Kroma',
    template: 'Lembre que ',
  },
  {
    cmd: '/pendentes',
    label: 'Revisar pendências',
    desc: 'Inscrições, vídeos ausentes e retenções',
    template:
      'Faça um levantamento separado de inscrições pendentes, participantes sem vídeo e fila de retenção do chat.',
  },
  {
    cmd: '/nova-edicao',
    label: 'Planejar 64 vagas',
    desc: 'Checklist operacional para próxima edição 8×8',
    template:
      'Monte um checklist prático para preparar a próxima edição (64 vagas / 8×8) aproveitando o banco permanente de canais.',
  },
];

function getTimeGreeting(name: string): string {
  const hour = new Date().getHours();
  if (hour >= 5 && hour < 12) return `Bom dia, ${name}.`;
  if (hour >= 12 && hour < 18) return `Boa tarde, ${name}.`;
  return `Boa noite, ${name}.`;
}

function formatThreadTime(ts: number): string {
  const diff = Date.now() - ts;
  if (diff < 60_000) return 'agora';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h`;
  return new Date(ts).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
}

function groupThreadsByDate(threads: KromaThread[]) {
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const sevenDaysAgo = startOfToday - 7 * 86_400_000;

  const pinned: KromaThread[] = [];
  const today: KromaThread[] = [];
  const week: KromaThread[] = [];
  const older: KromaThread[] = [];

  for (const t of threads) {
    if (t.pinned) pinned.push(t);
    else if (t.updatedAt >= startOfToday) today.push(t);
    else if (t.updatedAt >= sevenDaysAgo) week.push(t);
    else older.push(t);
  }

  return [
    { key: 'pinned', label: 'Fixadas', items: pinned },
    { key: 'today', label: 'Hoje', items: today },
    { key: 'week', label: 'Últimos 7 dias', items: week },
    { key: 'older', label: 'Anteriores', items: older },
  ].filter((g) => g.items.length > 0);
}

function getContextualErrorLinks(errorText: string): Array<{
  label: string;
  tab: Parameters<AdminNavigateFn>[0];
  sub?: string;
}> {
  const lower = errorText.toLowerCase();
  const links: Array<{ label: string; tab: Parameters<AdminNavigateFn>[0]; sub?: string }> = [];
  if (/voto|empate|fase|chaveamento|mata-mata/.test(lower)) {
    links.push({ label: 'Abrir Votações', tab: 'voting' });
    links.push({ label: 'Abrir Chaveamento', tab: 'bracket', sub: 'knockout' });
  }
  links.push({ label: 'Abrir Kroma HQ', tab: 'kroma-hq' });
  return links.slice(0, 3);
}

export function AdminAiAssistantTab({
  configDraft,
  setConfigDraft,
  busyAction,
  runAction,
  onNavigate,
  onPendingCountChange,
  actorEmail = 'JP',
  onOpenAdminNav,
  smartState = null,
  pendingRegistrationsCount = 0,
  missingVideosCount = 0,
  inconsistencyCount = 0,
}: AdminAiAssistantTabProps) {
  const {
    threads,
    activeThreadId,
    activeThread,
    setActiveThreadId,
    aiMode,
    setAiMode,
    profile,
    updateProfile,
    resetProfile,
    askingThreadId,
    streamStage,
    isAsking,
    animatingMsgId,
    setAnimatingMsgId,
    aiConfigured,
    visualState,
    quotaWarning,
    quotaExhausted,
    quotaPctDay,
    queueItems,
    pendingCount,
    loadingQueue,
    loadAiData,
    handleAsk,
    handleStopAsk,
    handleNewChat,
    handleDeleteThread,
    handleRenameThread,
    handleTogglePinThread,
    handleClearAllThreads,
    exportThreadMarkdown,
    updateMessageInThread,
  } = useKroma();

  const [deskView, setDeskView] = useState<DeskView>('chat');
  const [leftRailOpen, setLeftRailOpen] = useState(true);
  const [rightRailOpen, setRightRailOpen] = useState(true);
  const [mobileLeftOpen, setMobileLeftOpen] = useState(false);
  const [mobileRightOpen, setMobileRightOpen] = useState(false);
  const [historyQuery, setHistoryQuery] = useState('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [confirmClearMsgId, setConfirmClearMsgId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [exportedFeedback, setExportedFeedback] = useState(false);
  const [draft, setDraft] = useState('');
  const [slashIndex, setSlashIndex] = useState(0);
  const [revealedText, setRevealedText] = useState('');
  const [showJumpBottom, setShowJumpBottom] = useState(false);
  const [composerBottomOffset, setComposerBottomOffset] = useState(0);
  const [memoryFilter, setMemoryFilter] = useState<KromaMemoryItem['category'] | 'all'>('all');
  const [newMemoryText, setNewMemoryText] = useState('');
  const [newMemoryCategory, setNewMemoryCategory] =
    useState<KromaMemoryItem['category']>('preferencia');
  const [quickMemoryInput, setQuickMemoryInput] = useState('');
  const [profileSavedNotice, setProfileSavedNotice] = useState(false);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const stickToBottomRef = useRef(true);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const memories = useMemo(
    () => (Array.isArray(configDraft.kromaMemories) ? configDraft.kromaMemories : []),
    [configDraft.kromaMemories],
  );

  const filteredMemories = useMemo(() => {
    if (memoryFilter === 'all') return memories;
    return memories.filter((m) => m.category === memoryFilter);
  }, [memories, memoryFilter]);

  const starterPrompts = useMemo(
    () =>
      buildKromaStarterPrompts({
        smart: smartState,
        pendingRegistrationsCount,
        missingVideosCount,
        inconsistencyCount,
      }),
    [smartState, pendingRegistrationsCount, missingVideosCount, inconsistencyCount],
  );

  const filteredThreads = useMemo(() => {
    const q = historyQuery.trim().toLowerCase();
    if (!q) return threads;
    return threads.filter(
      (t) =>
        t.title.toLowerCase().includes(q) ||
        t.messages.some((m) => m.text.toLowerCase().includes(q)),
    );
  }, [threads, historyQuery]);

  const groupedThreads = useMemo(() => groupThreadsByDate(filteredThreads), [filteredThreads]);

  const slashMatches = useMemo(() => {
    if (!draft.startsWith('/') || draft.includes('\n')) return [];
    const token = draft.split(/\s/)[0].toLowerCase();
    if (draft.includes(' ') && token !== '/') return [];
    return SLASH_COMMANDS.filter((c) => c.cmd.startsWith(token));
  }, [draft]);

  useEffect(() => {
    setSlashIndex(0);
  }, [slashMatches.length]);

  useEffect(() => {
    void loadAiData();
  }, [loadAiData]);

  useEffect(() => {
    onPendingCountChange?.(pendingCount);
  }, [pendingCount, onPendingCountChange]);

  // Adjust composer above mobile virtual keyboard without distorting viewport
  useEffect(() => {
    const vv = typeof window !== 'undefined' ? window.visualViewport : null;
    if (!vv) return;
    const handleViewport = () => {
      const keyboardHeight = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
      setComposerBottomOffset(keyboardHeight > 80 ? keyboardHeight : 0);
    };
    vv.addEventListener('resize', handleViewport);
    vv.addEventListener('scroll', handleViewport);
    return () => {
      vv.removeEventListener('resize', handleViewport);
      vv.removeEventListener('scroll', handleViewport);
    };
  }, []);

  // Auto-grow composer textarea
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 168)}px`;
  }, [draft]);

  // Smooth typewriter reveal only for non-streamed structured responses
  useEffect(() => {
    if (!animatingMsgId || !activeThread) {
      setRevealedText('');
      return;
    }
    const target = activeThread.messages.find((m) => m.id === animatingMsgId);
    if (!target || target.role !== 'assistant' || !target.text) {
      setAnimatingMsgId(null);
      return;
    }
    const full = target.text;
    let index = 0;
    const step = Math.max(6, Math.ceil(full.length / 42));
    setRevealedText(full.slice(0, step));
    const timer = window.setInterval(() => {
      index += step;
      if (index >= full.length) {
        setRevealedText(full);
        window.clearInterval(timer);
        setAnimatingMsgId(null);
      } else {
        setRevealedText(full.slice(0, index));
      }
    }, 18);
    return () => window.clearInterval(timer);
  }, [animatingMsgId, activeThread, setAnimatingMsgId]);

  const messages = activeThread?.messages ?? [];
  const lastMsg = messages.length > 0 ? messages[messages.length - 1] : null;
  const lastMsgTextLen = lastMsg?.text.length ?? 0;
  const lastMsgStreaming = Boolean(lastMsg?.isStreaming);
  const isActiveThreadAsking = Boolean(activeThreadId && askingThreadId === activeThreadId);

  // Smart scroll follows streaming smoothly unless user scrolled up
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || deskView !== 'chat' || !stickToBottomRef.current) return;
    el.scrollTo({
      top: el.scrollHeight,
      behavior: lastMsgStreaming || Boolean(animatingMsgId) ? 'auto' : 'smooth',
    });
  }, [
    messages.length,
    lastMsgTextLen,
    lastMsgStreaming,
    revealedText.length,
    animatingMsgId,
    isActiveThreadAsking,
    deskView,
  ]);

  const handleScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    const nearBottom = distance < 140;
    stickToBottomRef.current = nearBottom;
    setShowJumpBottom(!nearBottom && messages.length > 0);
  }, [messages.length]);

  const scrollToBottom = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    stickToBottomRef.current = true;
    setShowJumpBottom(false);
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  }, []);

  const submitPrompt = useCallback(
    async (text: string, options?: { forceNew?: boolean; retryFromMsgId?: string }) => {
      const clean = text.trim();
      if (!clean || isAsking) return;
      setDraft('');
      setDeskView('chat');
      setMobileLeftOpen(false);
      setMobileRightOpen(false);
      stickToBottomRef.current = true;
      await handleAsk(clean, options);
    },
    [handleAsk, isAsking],
  );

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1600);
    } catch {
      // Clipboard unavailable in restricted contexts
    }
  };

  const handleExport = () => {
    if (!activeThread) return;
    if (exportThreadMarkdown(activeThread.id)) {
      setExportedFeedback(true);
      window.setTimeout(() => setExportedFeedback(false), 1800);
    }
  };

  const handleCycleTone = () => {
    const order: KromaOperatorTone[] = ['direta', 'estrategica', 'live'];
    const next = order[(order.indexOf(profile.tone) + 1) % order.length];
    updateProfile({ tone: next });
  };

  const saveMemoriesList = async (
    nextMemories: KromaMemoryItem[],
    successMsg: string,
    actionKey: string,
  ) => {
    await runAction(
      actionKey,
      async () => {
        await adminAction('save-config', { config: { kromaMemories: nextMemories } });
        setConfigDraft((prev) => ({ ...prev, kromaMemories: nextMemories }));
      },
      successMsg,
    );
  };

  const handleAddMemorySubmit = async (
    text: string,
    category: KromaMemoryItem['category'] = 'preferencia',
    clearFn?: () => void,
  ) => {
    const clean = text.trim().slice(0, 240);
    if (!clean) return;
    const item: KromaMemoryItem = {
      id: `mem_${Date.now()}`,
      text: clean,
      category,
      createdAt: new Date().toISOString(),
    };
    await saveMemoriesList([item, ...memories].slice(0, 60), 'Memória salva.', 'kroma-add-memory');
    clearFn?.();
  };

  const handleDeleteMemory = async (id: string) => {
    await saveMemoriesList(
      memories.filter((m) => m.id !== id),
      'Memória removida.',
      `kroma-del-mem-${id}`,
    );
  };

  // Action card callbacks (preserving every real backend mutation)
  const onApplyPatch = async (threadId: string, entryId: string, patch: AiConfigPatch) => {
    await runAction(
      `kroma-patch-${entryId}`,
      async () => {
        await adminAction('save-config', { config: patch });
        setConfigDraft((prev) => ({
          ...prev,
          ...patch,
          regulation: patch.regulation
            ? ({ ...prev.regulation, ...patch.regulation } as ChampionshipConfig['regulation'])
            : prev.regulation,
        }));
        updateMessageInThread(threadId, entryId, (m) => ({ ...m, appliedPatch: true }));
      },
      'Ajuste aplicado ao vivo.',
    );
  };

  const onPublishAnnouncement = async (
    threadId: string,
    entryId: string,
    ann: AiSuggestedAnnouncement,
  ) => {
    await runAction(
      `kroma-ann-${entryId}`,
      async () => {
        await adminAction('create-announcement', {
          badge: ann.badge || 'OFICIAL',
          title: ann.title,
          message: ann.message,
          ctaLabel: ann.ctaLabel || '',
          ctaRoute: ann.ctaRoute || '',
          pinned: Boolean(ann.pinned),
        });
        updateMessageInThread(threadId, entryId, (m) => ({ ...m, publishedAnn: true }));
      },
      'Aviso publicado ao vivo.',
    );
  };

  const onTriggerStageCue = async (
    threadId: string,
    entryId: string,
    cue: AiSuggestedStageCue,
  ) => {
    await runAction(
      `kroma-cue-${entryId}`,
      async () => {
        await adminAction('trigger-stage-cue', {
          preset: cue.preset || 'custom',
          badge: cue.badge || 'AO VIVO',
          title: cue.title,
          subtitle: cue.subtitle,
          theme: cue.theme || 'gold',
          durationSec: cue.durationSec ?? 16,
          ctaLabel: cue.ctaLabel || '',
          ctaRoute: cue.ctaRoute || '',
          pinned: Boolean(cue.pinned),
        });
        updateMessageInThread(threadId, entryId, (m) => ({ ...m, triggeredStageCue: true }));
      },
      'Telão disparado ao vivo.',
    );
  };

  const onSaveTheme = async (threadId: string, entryId: string, theme: CustomSiteTheme) => {
    const existing = Array.isArray(configDraft.customThemes) ? configDraft.customThemes : [];
    const nextThemes = [theme, ...existing.filter((t) => t.id !== theme.id)].slice(0, 24);
    await runAction(
      `kroma-theme-${entryId}`,
      async () => {
        await adminAction('save-config', { config: { customThemes: nextThemes } });
        setConfigDraft((prev) => ({ ...prev, customThemes: nextThemes }));
        updateMessageInThread(threadId, entryId, (m) => ({ ...m, appliedTheme: true }));
      },
      `Tema "${theme.name}" salvo.`,
    );
  };

  const onApplyChatAction = async (
    threadId: string,
    entryId: string,
    act: AiSuggestedChatAction,
  ) => {
    if (act.action === 'clear' && confirmClearMsgId !== entryId) {
      setConfirmClearMsgId(entryId);
      return;
    }
    setConfirmClearMsgId(null);
    await runAction(
      `kroma-chat-${entryId}`,
      async () => {
        if (act.action === 'clear') {
          await adminAction('clear-chat', {});
        } else {
          const patch: Partial<ChampionshipConfig> =
            act.action === 'close'
              ? { liveChatOpen: false }
              : act.action === 'open'
                ? { liveChatOpen: true, liveChatEnabled: true }
                : act.action === 'lock'
                  ? { liveChatLocked: true }
                  : { liveChatLocked: false };
          await adminAction('save-config', { config: patch });
          setConfigDraft((prev) => ({ ...prev, ...patch }));
        }
        updateMessageInThread(threadId, entryId, (m) => ({ ...m, appliedChatAction: true }));
      },
      'Ação do chat aplicada.',
    );
  };

  const onCreateRole = async (threadId: string, entryId: string, role: AiSuggestedRole) => {
    await runAction(
      `kroma-role-${entryId}`,
      async () => {
        await adminAction('save-chat-role', { role });
        updateMessageInThread(threadId, entryId, (m) => ({ ...m, createdRole: true }));
      },
      `Cargo "${role.name}" criado.`,
    );
  };

  const onApplyTournamentAction = async (
    threadId: string,
    entryId: string,
    act: AiSuggestedTournamentAction,
  ) => {
    await runAction(
      `kroma-tourn-${entryId}`,
      async () => {
        if (act.action === 'auto_advance') {
          await adminAction('auto-advance-bracket', {});
        } else if (act.action === 'publish_knockout') {
          await adminAction('publish-all-matchups', {
            stage: act.stage && act.stage !== 'all' ? act.stage : undefined,
          });
        } else if (act.action === 'sync_focus' && smartState) {
          const patch: Partial<ChampionshipConfig> = {
            votingFocusEnabled: true,
            votingFocusMode: true,
            votingFocusScope: smartState.recommendedFocusScope,
            votingFocusGroupId: smartState.recommendedFocusTargetId,
          };
          await adminAction('save-config', { config: patch });
          setConfigDraft((prev) => ({ ...prev, ...patch }));
        }
        updateMessageInThread(threadId, entryId, (m) => ({ ...m, appliedTournamentAction: true }));
      },
      'Ação do campeonato concluída.',
    );
  };

  const onSaveMemoryFromCard = async (threadId: string, entryId: string, memoryText: string) => {
    await handleAddMemorySubmit(memoryText, 'preferencia');
    updateMessageInThread(threadId, entryId, (m) => ({ ...m, savedMemory: true }));
  };

  const handleResolveQueueItem = async (
    itemId: string,
    decision: 'approve' | 'reject' | 'mute',
  ) => {
    await runAction(
      `ai-queue-${itemId}-${decision}`,
      async () => {
        await resolveAdminAiQueue({
          itemId,
          decision,
          durationMinutes: decision === 'mute' ? 60 : undefined,
          reason:
            decision === 'mute'
              ? 'Silenciado por 1h após revisão na fila de retenção.'
              : undefined,
        });
        await loadAiData();
      },
      decision === 'approve'
        ? 'Mensagem liberada.'
        : decision === 'mute'
          ? 'Usuário silenciado por 1h.'
          : 'Mensagem descartada.',
    );
  };

  // Real zero-cost operational metrics computed exclusively from live props
  const pulseMetrics = useMemo(() => {
    const ties = smartState?.exactTies.length ?? 0;
    const advances =
      (smartState?.pendingAutoAdvances.length ?? 0) +
      (smartState?.pendingWinnerInferences.length ?? 0);
    const unpublished = smartState?.unpublishedClosedMatchups.length ?? 0;
    const tiebreakers = smartState?.resolvableTiebreakers.length ?? 0;
    return [
      {
        id: 'ties',
        label: 'Empates',
        value: ties,
        highlight: ties > 0,
        prompt:
          'Liste os empates exatos atuais (separando confirmados de em andamento) e sugira como resolver.',
      },
      {
        id: 'advances',
        label: 'Avanços prontos',
        value: advances,
        highlight: advances > 0,
        prompt:
          'Mostre quais vencedores já podem avançar no mata-mata e gere o cartão para auto-completar.',
      },
      {
        id: 'unpublished',
        label: 'Sem publicar (%)',
        value: unpublished,
        highlight: unpublished > 0,
        prompt:
          'Quais confrontos encerrados ainda não foram publicados em porcentagem (%)? Gere o cartão.',
      },
      {
        id: 'alerts',
        label: 'Alertas',
        value: inconsistencyCount,
        highlight: inconsistencyCount > 0,
        prompt: 'Audite os alertas e inconsistências atuais do painel CAMP JP.',
      },
      {
        id: 'videos',
        label: 'Sem vídeo',
        value: missingVideosCount,
        highlight: missingVideosCount > 0,
        prompt: 'Liste quais participantes estão sem vídeo cadastrado e o impacto na fase atual.',
      },
      {
        id: 'regs',
        label: 'Inscrições',
        value: pendingRegistrationsCount,
        highlight: pendingRegistrationsCount > 0,
        prompt: 'Resuma as inscrições pendentes e a situação atual das vagas.',
      },
      ...(tiebreakers > 0
        ? [
            {
              id: 'tiebreakers',
              label: 'Desempates prontos',
              value: tiebreakers,
              highlight: true,
              prompt: 'Quais desempates relâmpago já têm vencedor pronto para aplicar?',
            },
          ]
        : []),
    ];
  }, [smartState, inconsistencyCount, missingVideosCount, pendingRegistrationsCount]);

  const activePulseItems = pulseMetrics.filter((m) => m.value > 0);
  const currentToneLabel = TONE_OPTIONS.find((t) => t.id === profile.tone)?.short || 'Direta';
  const currentVerbosityLabel =
    VERBOSITY_OPTIONS.find((v) => v.id === profile.verbosity)?.label || 'Equilibrada';

  const renderLeftSidebar = (isDrawer: boolean) => (
    <div className="flex flex-col h-full bg-[#090b10] text-zinc-200 select-none">
      {/* Brand header */}
      <div className="h-14 px-4 flex items-center justify-between border-b border-white/[0.06] shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <KromaMark size={24} state={visualState} />
          <div className="min-w-0 leading-tight">
            <p className="font-display text-[15px] font-bold tracking-tight text-white truncate">
              Kroma
            </p>
            <p className="text-[11px] text-zinc-500 truncate">Mesa editorial</p>
          </div>
        </div>
        {isDrawer && (
          <button
            type="button"
            onClick={() => setMobileLeftOpen(false)}
            aria-label="Fechar painel lateral"
            className="w-10 h-10 inline-flex items-center justify-center rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.05]"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Primary New Chat + View Switch */}
      <div className="p-3 space-y-2 border-b border-white/[0.06] shrink-0">
        <button
          type="button"
          onClick={() => {
            handleNewChat();
            setDeskView('chat');
            setMobileLeftOpen(false);
          }}
          className="w-full min-h-[42px] px-3 rounded-lg bg-amber-400 hover:bg-amber-300 text-zinc-950 text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
        >
          <Plus className="w-4 h-4 shrink-0" />
          <span>Nova conversa</span>
        </button>

        <nav className="grid grid-cols-1 gap-0.5 pt-1" aria-label="Áreas da Kroma">
          {(
            [
              { id: 'chat', label: 'Conversas', icon: MessageSquare, count: threads.length },
              { id: 'dq', label: 'Desclassificação', icon: Scale, count: null },
              { id: 'memories', label: 'Memórias', icon: Brain, count: memories.length },
              {
                id: 'queue',
                label: 'Retenções',
                icon: ShieldAlert,
                count: pendingCount,
                accent: pendingCount > 0,
              },
              {
                id: 'personalize',
                label: 'Personalizar',
                icon: SlidersHorizontal,
                count: null,
              },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = deskView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setDeskView(item.id);
                  setMobileLeftOpen(false);
                }}
                className={`w-full min-h-[38px] px-2.5 rounded-lg text-xs flex items-center justify-between gap-2 transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-white/[0.08] text-white font-semibold'
                    : 'text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.04]'
                }`}
              >
                <span className="inline-flex items-center gap-2.5 min-w-0">
                  <Icon className={`w-3.5 h-3.5 shrink-0 ${active ? 'text-amber-400' : ''}`} />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.count !== null && item.count > 0 && (
                  <span
                    className={`font-mono-tabular text-[11px] ${
                      'accent' in item && item.accent ? 'text-amber-300 font-semibold' : 'text-zinc-500'
                    }`}
                  >
                    {item.count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Thread search */}
      <div className="px-3 pt-3 pb-2 shrink-0">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={historyQuery}
            onChange={(e) => setHistoryQuery(e.target.value)}
            placeholder="Buscar conversa…"
            className="w-full h-9 pl-8 pr-2.5 rounded-lg bg-white/[0.03] border border-white/[0.06] focus:border-amber-400/50 focus:outline-none text-xs text-zinc-100 placeholder:text-zinc-500"
          />
        </div>
      </div>

      {/* History list */}
      <div className="flex-1 overflow-y-auto overscroll-contain px-2.5 pb-3 space-y-4">
        {groupedThreads.length === 0 ? (
          <p className="px-2 py-6 text-xs text-zinc-500 leading-relaxed">
            {historyQuery.trim()
              ? 'Nenhuma conversa encontrada para essa busca.'
              : 'Suas conversas ficam salvas aqui para retomar quando quiser.'}
          </p>
        ) : (
          groupedThreads.map((group) => (
            <div key={group.key} className="space-y-1">
              <p className="px-2 text-[11px] font-medium text-zinc-500">{group.label}</p>
              <ul className="space-y-0.5">
                {group.items.map((thread) => {
                  const active = deskView === 'chat' && activeThreadId === thread.id;
                  const isRenaming = renamingId === thread.id;
                  return (
                    <li key={thread.id} className="group relative">
                      {isRenaming ? (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            handleRenameThread(thread.id, renameDraft);
                            setRenamingId(null);
                          }}
                          className="flex items-center gap-1 px-1 py-0.5"
                        >
                          <input
                            autoFocus
                            value={renameDraft}
                            onChange={(e) => setRenameDraft(e.target.value)}
                            onBlur={() => setRenamingId(null)}
                            className="flex-1 min-w-0 h-8 px-2 rounded bg-[#141720] border border-amber-400/50 text-xs text-white focus:outline-none"
                          />
                        </form>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setActiveThreadId(thread.id);
                            setDeskView('chat');
                            setMobileLeftOpen(false);
                          }}
                          className={`w-full min-h-[38px] pl-2.5 pr-16 rounded-lg text-left transition-colors flex items-center gap-2 ${
                            active
                              ? 'bg-white/[0.08] text-white'
                              : 'text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200'
                          }`}
                        >
                          {thread.pinned && (
                            <Pin className="w-3 h-3 text-amber-400 shrink-0" />
                          )}
                          <span className="text-xs truncate flex-1">{thread.title}</span>
                        </button>
                      )}

                      {!isRenaming && (
                        <div className="absolute right-1 top-1/2 -translate-y-1/2 flex items-center gap-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                          <button
                            type="button"
                            onClick={() => handleTogglePinThread(thread.id)}
                            title={thread.pinned ? 'Desafixar' : 'Fixar'}
                            className="w-6 h-6 rounded inline-flex items-center justify-center text-zinc-400 hover:text-amber-300 hover:bg-white/[0.08]"
                          >
                            <Pin className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setRenamingId(thread.id);
                              setRenameDraft(thread.title);
                            }}
                            title="Renomear"
                            className="w-6 h-6 rounded inline-flex items-center justify-center text-zinc-400 hover:text-white hover:bg-white/[0.08]"
                          >
                            <Pencil className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteThread(thread.id)}
                            title="Excluir"
                            className="w-6 h-6 rounded inline-flex items-center justify-center text-zinc-400 hover:text-red-300 hover:bg-white/[0.08]"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      )}
                      {!isRenaming && (
                        <span className="pointer-events-none font-mono-tabular text-[10px] text-zinc-600 absolute right-2.5 top-1/2 -translate-y-1/2 group-hover:opacity-0">
                          {formatThreadTime(thread.updatedAt)}
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          ))
        )}
      </div>

      {/* Footer: clear history + operator + Kroma HQ */}
      <div className="p-3 border-t border-white/[0.06] space-y-2 shrink-0">
        {threads.length > 0 && (
          <div className="flex items-center justify-between px-1">
            {confirmClearAll ? (
              <div className="flex items-center gap-2 text-[11px]">
                <span className="text-red-300">Apagar tudo?</span>
                <button
                  type="button"
                  onClick={() => {
                    handleClearAllThreads();
                    setConfirmClearAll(false);
                  }}
                  className="font-semibold text-red-400 hover:text-red-300"
                >
                  Confirmar
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClearAll(false)}
                  className="text-zinc-400 hover:text-white"
                >
                  Cancelar
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmClearAll(true)}
                className="text-[11px] text-zinc-500 hover:text-zinc-300 transition-colors"
              >
                Limpar histórico
              </button>
            )}
          </div>
        )}

        <div className="flex items-center justify-between gap-2 pt-1">
          <div className="min-w-0">
            <p className="text-xs font-medium text-zinc-200 truncate">{profile.operatorName}</p>
            <p className="text-[11px] text-zinc-500 truncate">
              {currentToneLabel} · {actorEmail.split('@')[0]}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('kroma-hq')}
            className="min-h-[34px] px-2.5 rounded-lg border border-white/[0.08] hover:border-amber-400/40 text-[11px] font-medium text-zinc-300 hover:text-white inline-flex items-center gap-1 whitespace-nowrap shrink-0"
          >
            <span>HQ</span>
            <ArrowUpRight className="w-3 h-3 text-amber-400" />
          </button>
        </div>
      </div>
    </div>
  );

  const renderRightRail = (isDrawer: boolean) => (
    <div className="flex flex-col h-full bg-[#090b10] text-zinc-200 overflow-y-auto overscroll-contain">
      <div className="h-14 px-4 flex items-center justify-between border-b border-white/[0.06] shrink-0">
        <p className="text-xs font-semibold text-zinc-200">Pulso operacional</p>
        {isDrawer && (
          <button
            type="button"
            onClick={() => setMobileRightOpen(false)}
            aria-label="Fechar pulso operacional"
            className="w-10 h-10 inline-flex items-center justify-center rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.05]"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      <div className="p-4 space-y-6">
        {/* Live state summary */}
        <section className="space-y-2.5">
          <div className="flex items-baseline justify-between gap-2">
            <h3 className="text-[11px] font-medium text-zinc-500">Fase atual</h3>
            {smartState && (
              <span className="font-mono-tabular text-[11px] text-zinc-500">
                {smartState.focusOutOfSync ? 'Foco desatualizado' : 'Sincronizado'}
              </span>
            )}
          </div>
          <p className="font-display text-base font-semibold text-white leading-snug">
            {smartState?.activePhaseLabel || 'CAMP JP'}
          </p>
          <p className="text-xs text-zinc-400 leading-relaxed">
            Tom {currentToneLabel.toLowerCase()} · resposta {currentVerbosityLabel.toLowerCase()}.{' '}
            {aiMode === 'fast' ? 'Modo Rápida.' : 'Modo Análise.'}
          </p>
        </section>

        {/* Zero-cost live signals */}
        <section className="space-y-2 pt-4 border-t border-white/[0.06]">
          <h3 className="text-[11px] font-medium text-zinc-500">Sinais reais agora</h3>
          <div className="divide-y divide-white/[0.05]">
            {pulseMetrics.map((m) => (
              <button
                key={m.id}
                type="button"
                disabled={isAsking}
                onClick={() => void submitPrompt(m.prompt)}
                className="w-full py-2 flex items-center justify-between gap-3 text-left text-xs hover:text-white transition-colors disabled:opacity-50"
              >
                <span className={m.highlight ? 'text-zinc-100 font-medium' : 'text-zinc-400'}>
                  {m.label}
                </span>
                <span
                  className={`font-mono-tabular ${
                    m.highlight ? 'text-amber-300 font-semibold' : 'text-zinc-600'
                  }`}
                >
                  {m.value}
                </span>
              </button>
            ))}
          </div>
        </section>

        {/* Active memory quick editor */}
        <section className="space-y-3 pt-4 border-t border-white/[0.06]">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-[11px] font-medium text-zinc-500">
              Memória ativa ({memories.length})
            </h3>
            <button
              type="button"
              onClick={() => {
                setDeskView('memories');
                setMobileRightOpen(false);
              }}
              className="text-[11px] text-amber-400 hover:text-amber-300 whitespace-nowrap"
            >
              Gerenciar
            </button>
          </div>

          {memories.length === 0 ? (
            <p className="text-xs text-zinc-500 leading-relaxed">
              Salve preferências rápidas para a Kroma lembrar em toda conversa.
            </p>
          ) : (
            <ul className="space-y-2">
              {memories.slice(0, 4).map((m) => (
                <li key={m.id} className="text-xs text-zinc-300 leading-relaxed border-b border-white/[0.04] pb-2 last:border-b-0 last:pb-0">
                  <span className="text-[11px] text-zinc-500 mr-1.5">
                    {MEMORY_CATEGORY_LABELS[m.category] || m.category} ·
                  </span>
                  {m.text}
                </li>
              ))}
            </ul>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleAddMemorySubmit(quickMemoryInput, 'preferencia', () =>
                setQuickMemoryInput(''),
              );
            }}
            className="flex gap-1.5"
          >
            <input
              type="text"
              value={quickMemoryInput}
              onChange={(e) => setQuickMemoryInput(e.target.value)}
              placeholder="Anotar memória…"
              maxLength={240}
              className="flex-1 min-w-0 h-9 px-2.5 rounded-lg bg-white/[0.03] border border-white/[0.07] focus:border-amber-400/50 focus:outline-none text-xs text-zinc-100 placeholder:text-zinc-500"
            />
            <button
              type="submit"
              disabled={!quickMemoryInput.trim() || Boolean(busyAction)}
              className="h-9 px-2.5 rounded-lg bg-white/[0.08] hover:bg-amber-400 hover:text-zinc-950 disabled:opacity-40 text-xs font-semibold text-zinc-200 transition-colors shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </form>
        </section>

        {/* Quick 1-click commands */}
        <section className="space-y-2 pt-4 border-t border-white/[0.06]">
          <h3 className="text-[11px] font-medium text-zinc-500">Ações rápidas</h3>
          <div className="space-y-1">
            {[
              {
                label: 'Resumo executivo agora',
                prompt: SLASH_COMMANDS[0].template,
              },
              {
                label: 'Redigir aviso oficial (%)',
                prompt: SLASH_COMMANDS[4].template,
              },
              {
                label: 'Criar novo tema visual',
                prompt: 'Crie um tema visual dark cinematográfico em dourado e obsidiana com partículas discretas flutuando.',
              },
            ].map((cmd) => (
              <button
                key={cmd.label}
                type="button"
                disabled={isAsking}
                onClick={() => void submitPrompt(cmd.prompt)}
                className="w-full min-h-[36px] px-2.5 rounded-lg text-left text-xs text-zinc-300 hover:text-white hover:bg-white/[0.05] transition-colors flex items-center justify-between gap-2 disabled:opacity-50"
              >
                <span className="truncate">{cmd.label}</span>
                <ArrowUpRight className="w-3.5 h-3.5 text-zinc-600 shrink-0" />
              </button>
            ))}
          </div>
        </section>

        {/* Quota status line (unboxed, plain text) */}
        <section className="pt-4 border-t border-white/[0.06] text-[11px] text-zinc-500 space-y-1">
          <div className="flex items-center justify-between">
            <span>Uso diário estimado</span>
            <span className="font-mono-tabular text-zinc-400">{quotaPctDay}%</span>
          </div>
          {quotaExhausted ? (
            <p className="text-red-300">Limite atingido. Acompanhe no Kroma HQ.</p>
          ) : quotaWarning ? (
            <p className="text-amber-300">Uso próximo do limite diário.</p>
          ) : aiConfigured === false ? (
            <p className="text-zinc-400">Chave da IA não configurada no servidor.</p>
          ) : (
            <p className="text-zinc-500">Operação normal.</p>
          )}
        </section>
      </div>
    </div>
  );

  const renderMessageRow = (msg: KromaChatEntry, idx: number) => {
    const isUser = msg.role === 'user';
    const isAnimating = animatingMsgId === msg.id;
    const displayText = isAnimating ? revealedText : msg.text;
    const isStreamingNow = Boolean(msg.isStreaming);
    const modeTag =
      msg.modeUsed === 'deep' || msg.response?.mode === 'deep'
        ? 'Análise'
        : msg.modeUsed === 'fast' || msg.response?.mode === 'fast'
          ? 'Rápida'
          : null;
    const elapsedSec = msg.response?.elapsedMs
      ? `${(msg.response.elapsedMs / 1000).toFixed(1)}s`
      : null;

    if (isUser) {
      return (
        <motion.div
          key={msg.id}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
          className="flex justify-end"
        >
          <div className="max-w-[85%] sm:max-w-[74%] rounded-2xl rounded-tr-sm bg-[#151822] border border-white/[0.06] px-4 py-3 text-[14.5px] leading-relaxed text-zinc-100 whitespace-pre-wrap break-words">
            {msg.text}
          </div>
        </motion.div>
      );
    }

    if (msg.isError) {
      const errorLinks = getContextualErrorLinks(msg.text);
      const prevUserPrompt = (() => {
        for (let i = idx - 1; i >= 0; i--) {
          if (messages[i]?.role === 'user') return messages[i].text;
        }
        return '';
      })();

      return (
        <motion.div
          key={msg.id}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          className="rounded-xl border border-red-500/25 bg-[#140d0f] px-4 py-3.5 space-y-3"
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
            <div className="min-w-0 space-y-1">
              <p className="text-xs font-semibold text-red-200">Não consegui concluir esta resposta</p>
              <p className="text-sm text-zinc-200 leading-relaxed">{msg.text}</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            {prevUserPrompt && (
              <button
                type="button"
                disabled={isAsking}
                onClick={() =>
                  void submitPrompt(prevUserPrompt, { retryFromMsgId: msg.id })
                }
                className="min-h-[36px] px-3 rounded-lg bg-amber-400 hover:bg-amber-300 disabled:opacity-40 text-zinc-950 text-xs font-bold inline-flex items-center gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Tentar novamente</span>
              </button>
            )}
            {errorLinks.map((lnk) => (
              <button
                key={lnk.label}
                type="button"
                onClick={() => onNavigate(lnk.tab, lnk.sub)}
                className="min-h-[36px] px-3 rounded-lg border border-white/[0.1] hover:border-white/[0.22] text-zinc-200 text-xs font-medium inline-flex items-center gap-1"
              >
                <span>{lnk.label}</span>
                <ArrowUpRight className="w-3 h-3 text-zinc-400" />
              </button>
            ))}
          </div>
        </motion.div>
      );
    }

    const metaParts = ['Kroma', modeTag, msg.timestamp, elapsedSec].filter(Boolean);

    return (
      <motion.article
        key={msg.id}
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
        className="space-y-3"
      >
        <div className="flex items-start gap-3">
          <div className="pt-0.5 shrink-0">
            <KromaMark size={22} state={isStreamingNow ? 'thinking' : 'idle'} />
          </div>
          <div className="flex-1 min-w-0 space-y-3">
            {/* Editorial speaker line — zero pill clutter */}
            <div className="flex flex-wrap items-center gap-x-1.5 text-xs text-zinc-500">
              {metaParts.map((part, i) => (
                <span key={`${part}-${i}`} className="inline-flex items-center gap-1.5">
                  {i > 0 && <span aria-hidden="true">·</span>}
                  <span
                    className={
                      i === 0
                        ? 'font-medium text-zinc-200'
                        : i >= 2
                          ? 'font-mono-tabular text-[11px]'
                          : 'text-[11px]'
                    }
                  >
                    {part}
                  </span>
                </span>
              ))}
              {msg.response?.fallbackUsed && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-[11px] text-amber-300/90">Rota alternativa</span>
                </>
              )}
            </div>

            <div className="text-[14.5px] leading-[1.68] text-zinc-200 break-words">
              <KromaMarkdown
                text={displayText}
                showCursor={isStreamingNow || isAnimating}
              />
            </div>

            {activeThreadId && msg.response && (
              <KromaActionCards
                msg={msg}
                threadId={activeThreadId}
                busyAction={busyAction}
                confirmClearMsgId={confirmClearMsgId}
                setConfirmClearMsgId={setConfirmClearMsgId}
                onApplyPatch={onApplyPatch}
                onPublishAnnouncement={onPublishAnnouncement}
                onTriggerStageCue={onTriggerStageCue}
                onSaveTheme={onSaveTheme}
                onApplyChatAction={onApplyChatAction}
                onCreateRole={onCreateRole}
                onApplyTournamentAction={onApplyTournamentAction}
                onSaveMemory={onSaveMemoryFromCard}
                onNavigate={onNavigate}
              />
            )}

            {/* Quiet utility actions */}
            {!isStreamingNow && !isAnimating && (
              <div className="flex flex-wrap items-center gap-3 pt-0.5 text-xs text-zinc-500">
                <button
                  type="button"
                  onClick={() => void handleCopy(msg.id, msg.text)}
                  className="inline-flex items-center gap-1.5 hover:text-zinc-200 transition-colors min-h-[30px]"
                >
                  {copiedId === msg.id ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                      <span className="text-emerald-400">Copiado</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copiar</span>
                    </>
                  )}
                </button>

                {msg.response?.recommendedTab && (
                  <button
                    type="button"
                    onClick={() =>
                      onNavigate(
                        msg.response!.recommendedTab as Parameters<AdminNavigateFn>[0],
                        msg.response!.recommendedSub,
                      )
                    }
                    className="inline-flex items-center gap-1 hover:text-amber-300 transition-colors min-h-[30px]"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Abrir {TAB_LABELS[msg.response.recommendedTab] || 'aba'}</span>
                  </button>
                )}

                {(() => {
                  const prevUserPrompt = (() => {
                    for (let i = idx - 1; i >= 0; i--) {
                      if (messages[i]?.role === 'user') return messages[i].text;
                    }
                    return '';
                  })();
                  if (!prevUserPrompt) return null;
                  return (
                    <button
                      type="button"
                      disabled={isAsking}
                      onClick={() =>
                        void submitPrompt(prevUserPrompt, { retryFromMsgId: msg.id })
                      }
                      className="inline-flex items-center gap-1.5 hover:text-zinc-200 transition-colors min-h-[30px] disabled:opacity-40"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Refazer</span>
                    </button>
                  );
                })()}
              </div>
            )}

            {/* Hairline follow-up suggestions */}
            {!isStreamingNow &&
              !isAnimating &&
              idx === messages.length - 1 &&
              msg.response?.followUps &&
              msg.response.followUps.length > 0 && (
                <div className="pt-2 flex flex-wrap gap-x-4 gap-y-1.5 border-t border-white/[0.06]">
                  {msg.response.followUps.map((sug) => (
                    <button
                      key={sug}
                      type="button"
                      disabled={isAsking}
                      onClick={() => void submitPrompt(sug)}
                      className="text-left text-xs text-zinc-400 hover:text-amber-300 transition-colors inline-flex items-center gap-1 py-1 disabled:opacity-40"
                    >
                      <span>{sug}</span>
                      <ArrowUpRight className="w-3 h-3 shrink-0" />
                    </button>
                  ))}
                </div>
              )}
          </div>
        </div>
      </motion.article>
    );
  };

  const renderWelcomeBriefing = () => (
    <div className="max-w-2xl mx-auto w-full px-5 sm:px-6 pt-8 sm:pt-14 pb-8 space-y-8">
      <div className="space-y-4">
        <KromaMark size={38} state={visualState} />
        <div className="space-y-2">
          <h1 className="font-display text-3xl sm:text-[38px] font-bold tracking-tight text-white leading-[1.12]">
            {getTimeGreeting(profile.operatorName)}
          </h1>
          <p className="text-[15px] text-zinc-400 leading-relaxed max-w-xl">
            {smartState
              ? `Fase atual: ${smartState.activePhaseLabel}. ${
                  activePulseItems.length > 0
                    ? `Há ${activePulseItems.reduce((sum, x) => sum + x.value, 0)} sinal(is) real(is) esperando revisão.`
                    : 'Nenhuma inconsistência detectada agora.'
                }`
              : 'Pronta para analisar votos, revisar pendências, criar temas ou rascunhar avisos oficiais.'}
          </p>
        </div>

        {/* Inline tone selector */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 pt-1 text-xs">
          <span className="text-zinc-500">Tom:</span>
          {TONE_OPTIONS.map((t) => {
            const active = profile.tone === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => updateProfile({ tone: t.id })}
                className={`py-1 border-b transition-colors whitespace-nowrap ${
                  active
                    ? 'border-amber-400 text-white font-semibold'
                    : 'border-transparent text-zinc-500 hover:text-zinc-200'
                }`}
              >
                {t.label}
              </button>
            );
          })}
          <span className="text-zinc-700" aria-hidden="true">
            ·
          </span>
          <button
            type="button"
            onClick={() => setDeskView('personalize')}
            className="text-zinc-400 hover:text-amber-300 transition-colors whitespace-nowrap"
          >
            Personalizar
          </button>
        </div>
      </div>

      {/* Zero-cost live operational strip */}
      {activePulseItems.length > 0 && (
        <div className="flex flex-wrap gap-x-5 gap-y-2.5 py-3.5 border-y border-white/[0.07]">
          {activePulseItems.map((item) => (
            <button
              key={item.id}
              type="button"
              disabled={isAsking}
              onClick={() => void submitPrompt(item.prompt)}
              className="text-xs inline-flex items-baseline gap-1.5 text-zinc-300 hover:text-amber-300 transition-colors disabled:opacity-40 whitespace-nowrap"
            >
              <span className="font-mono-tabular text-sm font-semibold text-amber-300">
                {item.value}
              </span>
              <span>{item.label}</span>
            </button>
          ))}
        </div>
      )}

      {/* 2x2 hairline prompt suggestions */}
      <div className="grid grid-cols-1 sm:grid-cols-2 border-t border-white/[0.07]">
        {starterPrompts.slice(0, 4).map((sp, i) => (
          <button
            key={sp.id}
            type="button"
            disabled={isAsking}
            onClick={() => void submitPrompt(sp.prompt)}
            className={`group text-left py-4 px-1 sm:px-4 border-b border-white/[0.07] ${
              i % 2 === 0 ? 'sm:border-r' : ''
            } hover:bg-white/[0.025] transition-colors flex items-start justify-between gap-3 disabled:opacity-40`}
          >
            <div className="space-y-1 min-w-0">
              <p className="text-sm font-medium text-zinc-100 group-hover:text-white leading-snug">
                {sp.label}
              </p>
              <p className="text-xs text-zinc-500 line-clamp-2 leading-relaxed">{sp.prompt}</p>
            </div>
            <ArrowUpRight className="w-4 h-4 text-zinc-600 group-hover:text-amber-400 shrink-0 mt-0.5 transition-colors" />
          </button>
        ))}
      </div>
    </div>
  );

  const renderMemoriesView = () => (
    <div className="max-w-3xl mx-auto w-full px-5 sm:px-6 py-8 space-y-6">
      <div className="space-y-1.5">
        <h2 className="font-display text-2xl font-bold text-white">Memórias da Kroma</h2>
        <p className="text-sm text-zinc-400 leading-relaxed">
          Regras, preferências e decisões fixas que a Kroma consulta em toda conversa — inclusive em
          perguntas rápidas.
        </p>
      </div>

      {/* Add memory form */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void handleAddMemorySubmit(newMemoryText, newMemoryCategory, () => setNewMemoryText(''));
        }}
        className="rounded-xl border border-white/[0.08] bg-[#0e1118] p-4 space-y-3"
      >
        <textarea
          value={newMemoryText}
          onChange={(e) => setNewMemoryText(e.target.value)}
          rows={2}
          maxLength={240}
          placeholder="Ex.: Em avisos públicos, use frases curtas e nunca cite votos brutos."
          className="w-full bg-transparent text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none resize-none leading-relaxed"
        />
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/[0.06]">
          <div className="flex flex-wrap items-center gap-1.5">
            {MEMORY_CATEGORIES.filter((c) => c.id !== 'all').map((cat) => {
              const active = newMemoryCategory === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setNewMemoryCategory(cat.id as KromaMemoryItem['category'])}
                  className={`min-h-[30px] px-2.5 rounded-md text-xs transition-colors ${
                    active
                      ? 'bg-amber-400/15 text-amber-300 font-semibold'
                      : 'text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.04]'
                  }`}
                >
                  {cat.label}
                </button>
              );
            })}
          </div>
          <button
            type="submit"
            disabled={!newMemoryText.trim() || Boolean(busyAction)}
            className="min-h-[38px] px-4 rounded-lg bg-amber-400 hover:bg-amber-300 disabled:opacity-40 text-zinc-950 text-xs font-bold whitespace-nowrap"
          >
            Salvar memória
          </button>
        </div>
      </form>

      {/* Filter bar */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-white/[0.06]">
        {MEMORY_CATEGORIES.map((cat) => {
          const active = memoryFilter === cat.id;
          const count =
            cat.id === 'all'
              ? memories.length
              : memories.filter((m) => m.category === cat.id).length;
          return (
            <button
              key={cat.id}
              type="button"
              onClick={() => setMemoryFilter(cat.id)}
              className={`pb-2.5 text-xs border-b-2 transition-colors whitespace-nowrap ${
                active
                  ? 'border-amber-400 text-white font-semibold'
                  : 'border-transparent text-zinc-500 hover:text-zinc-200'
              }`}
            >
              {cat.label}{' '}
              <span className="font-mono-tabular text-zinc-500 ml-0.5">{count}</span>
            </button>
          );
        })}
      </div>

      {/* List */}
      {filteredMemories.length === 0 ? (
        <div className="py-10 text-center space-y-1.5">
          <p className="text-sm text-zinc-300">Nenhuma memória nesta categoria.</p>
          <p className="text-xs text-zinc-500">
            Você também pode dizer no chat: &ldquo;lembra que prefiro respostas em tópicos&rdquo;.
          </p>
        </div>
      ) : (
        <ul className="divide-y divide-white/[0.06]">
          {filteredMemories.map((m) => (
            <li key={m.id} className="py-3.5 flex items-start justify-between gap-4">
              <div className="min-w-0 space-y-1">
                <p className="text-xs text-zinc-500">
                  {MEMORY_CATEGORY_LABELS[m.category] || m.category} ·{' '}
                  <span className="font-mono-tabular">
                    {new Date(m.createdAt).toLocaleDateString('pt-BR')}
                  </span>
                </p>
                <p className="text-sm text-zinc-100 leading-relaxed break-words">{m.text}</p>
              </div>
              <button
                type="button"
                disabled={Boolean(busyAction)}
                onClick={() => void handleDeleteMemory(m.id)}
                aria-label="Excluir memória"
                className="w-9 h-9 rounded-lg inline-flex items-center justify-center text-zinc-500 hover:text-red-300 hover:bg-white/[0.05] shrink-0"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );

  const renderQueueView = () => (
    <div className="max-w-3xl mx-auto w-full px-5 sm:px-6 py-8 space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1.5">
          <h2 className="font-display text-2xl font-bold text-white">Fila de retenção</h2>
          <p className="text-sm text-zinc-400">
            Mensagens do chat retidas pelo filtro local ou pela revisão automática da Kroma.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadAiData()}
          disabled={loadingQueue}
          className="min-h-[38px] px-3 rounded-lg border border-white/[0.08] hover:border-white/[0.2] text-xs font-medium text-zinc-200 inline-flex items-center gap-1.5 whitespace-nowrap"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loadingQueue ? 'animate-spin' : ''}`} />
          <span>Atualizar</span>
        </button>
      </div>

      {queueItems.length === 0 ? (
        <div className="py-12 border-y border-white/[0.06] text-center space-y-2">
          <ShieldCheck className="w-8 h-8 text-emerald-400 mx-auto" />
          <p className="text-sm font-medium text-zinc-200">Nenhuma mensagem retida agora.</p>
          <p className="text-xs text-zinc-500">Quando algo precisar de revisão, aparece aqui.</p>
        </div>
      ) : (
        <ul className="divide-y divide-white/[0.06] border-t border-white/[0.06]">
          {queueItems.map((item) => {
            const pending = item.status === 'pending';
            return (
              <li key={item.id} className="py-4 space-y-2.5">
                <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
                  <div className="flex flex-wrap items-center gap-x-1.5">
                    <span className="font-semibold text-white">{item.channelName}</span>
                    <span className="text-zinc-600">·</span>
                    <span className="text-zinc-400">{item.aiCategory}</span>
                    <span className="text-zinc-600">·</span>
                    <span
                      className={
                        item.aiRisk === 'high'
                          ? 'text-red-300 font-medium'
                          : item.aiRisk === 'medium'
                            ? 'text-amber-300 font-medium'
                            : 'text-zinc-400'
                      }
                    >
                      Risco {item.aiRisk === 'high' ? 'alto' : item.aiRisk === 'medium' ? 'médio' : 'baixo'}
                    </span>
                  </div>
                  <span className="font-mono-tabular text-[11px] text-zinc-500">
                    {pending ? 'Pendente' : item.status}
                  </span>
                </div>

                <p className="text-sm text-zinc-100 leading-relaxed">&ldquo;{item.message}&rdquo;</p>
                {item.aiReason && (
                  <p className="text-xs text-zinc-400 leading-relaxed">{item.aiReason}</p>
                )}

                {pending && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    <button
                      type="button"
                      disabled={Boolean(busyAction)}
                      onClick={() => void handleResolveQueueItem(item.id, 'approve')}
                      className="min-h-[38px] px-3 rounded-lg bg-emerald-400 hover:bg-emerald-300 text-zinc-950 text-xs font-bold inline-flex items-center gap-1.5"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Liberar</span>
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(busyAction)}
                      onClick={() => void handleResolveQueueItem(item.id, 'reject')}
                      className="min-h-[38px] px-3 rounded-lg border border-white/[0.12] hover:border-white/[0.25] text-zinc-200 text-xs font-medium inline-flex items-center gap-1.5"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Descartar</span>
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(busyAction)}
                      onClick={() => void handleResolveQueueItem(item.id, 'mute')}
                      className="min-h-[38px] px-3 rounded-lg border border-red-500/35 hover:bg-red-500/15 text-red-200 text-xs font-medium inline-flex items-center gap-1.5"
                    >
                      <Ban className="w-3.5 h-3.5" />
                      <span>Silenciar 1h</span>
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );

  const renderPersonalizeView = () => (
    <div className="max-w-2xl mx-auto w-full px-5 sm:px-6 py-8 space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1.5">
          <h2 className="font-display text-2xl font-bold text-white">Personalizar a Kroma</h2>
          <p className="text-sm text-zinc-400 leading-relaxed">
            As alterações abaixo valem imediatamente na próxima mensagem — tanto no modo Rápida
            quanto em Análise.
          </p>
        </div>
        {profileSavedNotice && (
          <span className="inline-flex items-center gap-1.5 text-xs text-emerald-400 pt-1">
            <Check className="w-3.5 h-3.5" />
            Salvo neste navegador
          </span>
        )}
      </div>

      <div className="space-y-6 divide-y divide-white/[0.06]">
        {/* Operator name */}
        <section className="space-y-2.5 pt-1">
          <label htmlFor="kroma-operator-name" className="text-xs font-semibold text-zinc-200 block">
            Como a Kroma deve te chamar
          </label>
          <input
            id="kroma-operator-name"
            type="text"
            maxLength={28}
            value={profile.operatorName}
            onChange={(e) => {
              updateProfile({ operatorName: e.target.value });
              setProfileSavedNotice(true);
            }}
            placeholder="Ex.: JP"
            className="w-full sm:max-w-xs h-11 px-3.5 rounded-lg bg-[#0e1118] border border-white/[0.08] focus:border-amber-400/60 focus:outline-none text-sm text-white"
          />
        </section>

        {/* Tone */}
        <section className="space-y-3 pt-6">
          <p className="text-xs font-semibold text-zinc-200">Tom de resposta</p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {TONE_OPTIONS.map((t) => {
              const active = profile.tone === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    updateProfile({ tone: t.id });
                    setProfileSavedNotice(true);
                  }}
                  className={`p-3.5 rounded-xl border text-left transition-colors space-y-1 ${
                    active
                      ? 'border-amber-400/70 bg-amber-400/[0.06]'
                      : 'border-white/[0.07] bg-[#0d1016] hover:border-white/[0.18]'
                  }`}
                >
                  <p className={`text-sm font-semibold ${active ? 'text-amber-300' : 'text-white'}`}>
                    {t.label}
                  </p>
                  <p className="text-xs text-zinc-400 leading-relaxed">{t.desc}</p>
                </button>
              );
            })}
          </div>
        </section>

        {/* Verbosity */}
        <section className="space-y-3 pt-6">
          <p className="text-xs font-semibold text-zinc-200">Extensão padrão</p>
          <div className="grid grid-cols-3 gap-2 rounded-xl border border-white/[0.07] bg-[#0d1016] p-1">
            {VERBOSITY_OPTIONS.map((v) => {
              const active = profile.verbosity === v.id;
              return (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => {
                    updateProfile({ verbosity: v.id });
                    setProfileSavedNotice(true);
                  }}
                  className={`min-h-[46px] px-2 rounded-lg text-center transition-colors ${
                    active
                      ? 'bg-white/[0.1] text-white font-semibold'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <span className="block text-xs">{v.label}</span>
                  <span className="block text-[10px] text-zinc-500 mt-0.5 hidden sm:block">
                    {v.desc}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Custom signature rules */}
        <section className="space-y-2.5 pt-6">
          <div className="flex items-baseline justify-between gap-2">
            <label htmlFor="kroma-rules" className="text-xs font-semibold text-zinc-200">
              Regras fixas de estilo
            </label>
            <span className="font-mono-tabular text-[11px] text-zinc-500">
              {profile.signatureRules.length}/420
            </span>
          </div>
          <textarea
            id="kroma-rules"
            rows={4}
            maxLength={420}
            value={profile.signatureRules}
            onChange={(e) => {
              updateProfile({ signatureRules: e.target.value });
              setProfileSavedNotice(true);
            }}
            placeholder={
              'Ex.:\nComece resumos com a ação mais urgente\nUse tabelas quando comparar grupos\nEvite exageros e emojis em excesso'
            }
            className="w-full p-3.5 rounded-xl bg-[#0e1118] border border-white/[0.08] focus:border-amber-400/60 focus:outline-none text-sm text-zinc-100 placeholder:text-zinc-600 leading-relaxed resize-y"
          />
        </section>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-white/[0.06]">
        <button
          type="button"
          onClick={() => {
            resetProfile();
            setProfileSavedNotice(true);
          }}
          className="min-h-[40px] px-3 rounded-lg text-xs text-zinc-400 hover:text-white inline-flex items-center gap-1.5"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Restaurar padrão</span>
        </button>
        <button
          type="button"
          onClick={() => setDeskView('chat')}
          className="min-h-[40px] px-4 rounded-lg bg-amber-400 hover:bg-amber-300 text-zinc-950 text-xs font-bold"
        >
          Voltar para conversa
        </button>
      </div>
    </div>
  );

  const headerTitle =
    deskView === 'dq'
      ? 'Avaliação de Desclassificação'
      : deskView === 'memories'
        ? 'Memórias'
        : deskView === 'queue'
          ? 'Fila de retenção'
          : deskView === 'personalize'
            ? 'Personalizar'
            : activeThread?.title || 'Nova conversa';

  return (
    <div className="flex h-[calc(100dvh-1px)] md:h-[100dvh] w-full bg-[#07080b] text-zinc-100 overflow-hidden relative">
      {/* Desktop Left Rail */}
      {leftRailOpen && (
        <aside className="hidden lg:flex w-[252px] shrink-0 border-r border-white/[0.06] flex-col">
          {renderLeftSidebar(false)}
        </aside>
      )}

      {/* Center Stage */}
      <div className="flex-1 min-w-0 flex flex-col relative bg-[#07080b]">
        {/* Minimal single-row editorial header */}
        <header className="h-14 px-3 sm:px-4 border-b border-white/[0.06] flex items-center justify-between gap-2 shrink-0 bg-[#07080b]">
          <div className="flex items-center gap-1.5 min-w-0">
            {onOpenAdminNav && (
              <button
                type="button"
                onClick={onOpenAdminNav}
                aria-label="Abrir menu do painel"
                className="lg:hidden w-10 h-10 rounded-lg inline-flex items-center justify-center text-zinc-400 hover:text-white hover:bg-white/[0.05] shrink-0"
              >
                <Menu className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setMobileLeftOpen(true)}
              aria-label="Abrir conversas da Kroma"
              className="lg:hidden w-10 h-10 rounded-lg inline-flex items-center justify-center text-zinc-400 hover:text-white hover:bg-white/[0.05] shrink-0"
            >
              <PanelLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setLeftRailOpen((v) => !v)}
              aria-label={leftRailOpen ? 'Ocultar barra lateral' : 'Mostrar barra lateral'}
              className="hidden lg:inline-flex w-9 h-9 rounded-lg items-center justify-center text-zinc-400 hover:text-white hover:bg-white/[0.05] shrink-0"
            >
              <PanelLeft className="w-4 h-4" />
            </button>

            <h2 className="text-sm font-medium text-zinc-100 truncate px-1">{headerTitle}</h2>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {/* Mode segmented switch */}
            <div
              role="group"
              aria-label="Modo de resposta"
              className="hidden sm:inline-flex items-center rounded-lg border border-white/[0.08] bg-[#0e1118] p-0.5 shrink-0"
            >
              <button
                type="button"
                onClick={() => setAiMode('fast')}
                className={`min-h-[30px] px-2.5 rounded-md text-xs transition-colors whitespace-nowrap shrink-0 ${
                  aiMode === 'fast'
                    ? 'bg-amber-400 text-zinc-950 font-semibold'
                    : 'text-zinc-400 hover:text-zinc-100'
                }`}
              >
                Rápida
              </button>
              <button
                type="button"
                onClick={() => setAiMode('deep')}
                className={`min-h-[30px] px-2.5 rounded-md text-xs transition-colors whitespace-nowrap shrink-0 ${
                  aiMode === 'deep'
                    ? 'bg-amber-400 text-zinc-950 font-semibold'
                    : 'text-zinc-400 hover:text-zinc-100'
                }`}
              >
                Análise
              </button>
            </div>

            {deskView === 'chat' && activeThread && activeThread.messages.length > 0 && (
              <button
                type="button"
                onClick={handleExport}
                title="Exportar conversa em Markdown"
                className="min-h-[36px] px-2.5 rounded-lg border border-white/[0.07] hover:border-white/[0.18] text-xs text-zinc-300 hover:text-white inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                {exportedFeedback ? (
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                ) : (
                  <Download className="w-3.5 h-3.5" />
                )}
                <span className="hidden md:inline">
                  {exportedFeedback ? 'Exportado' : 'Exportar'}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setMobileRightOpen(true)}
              aria-label="Abrir pulso operacional"
              className="xl:hidden w-10 h-10 rounded-lg inline-flex items-center justify-center text-zinc-400 hover:text-white hover:bg-white/[0.05] shrink-0"
            >
              <PanelRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setRightRailOpen((v) => !v)}
              aria-label={rightRailOpen ? 'Ocultar pulso operacional' : 'Mostrar pulso operacional'}
              className="hidden xl:inline-flex w-9 h-9 rounded-lg items-center justify-center text-zinc-400 hover:text-white hover:bg-white/[0.05] shrink-0"
            >
              <PanelRight className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Main scrollable viewport */}
        <div
          ref={scrollRef}
          onScroll={handleScroll}
          className="flex-1 overflow-y-auto overscroll-contain relative"
        >
          {deskView === 'dq' && (
            <KromaDqView
              profile={profile}
              onAskInChat={(promptText) => {
                void submitPrompt(promptText, { forceNew: true });
              }}
            />
          )}
          {deskView === 'memories' && renderMemoriesView()}
          {deskView === 'queue' && renderQueueView()}
          {deskView === 'personalize' && renderPersonalizeView()}

          {deskView === 'chat' && (
            <>
              {messages.length === 0 ? (
                renderWelcomeBriefing()
              ) : (
                <div className="max-w-3xl mx-auto w-full px-4 sm:px-6 pt-6 pb-10 space-y-8">
                  {messages.map((msg, idx) => renderMessageRow(msg, idx))}

                  {/* Stage indicator while waiting before first streamed token */}
                  {isActiveThreadAsking && !lastMsgStreaming && (
                    <div className="flex items-center gap-3 py-1">
                      <KromaMark size={22} state="thinking" />
                      <span className="text-xs text-zinc-400">
                        {streamStage || 'Analisando estado ao vivo…'}
                      </span>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {/* Scroll-to-bottom button */}
        <AnimatePresence>
          {deskView === 'chat' && showJumpBottom && (
            <motion.button
              type="button"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 6 }}
              onClick={scrollToBottom}
              className="absolute bottom-[112px] left-1/2 -translate-x-1/2 z-20 min-h-[34px] px-3.5 rounded-full bg-[#151822] border border-white/[0.12] text-xs text-zinc-200 hover:text-white shadow-lg whitespace-nowrap"
            >
              Ir para o final
            </motion.button>
          )}
        </AnimatePresence>

        {/* Composer Dock (always visible in chat view) */}
        {deskView === 'chat' && (
          <div
            className="px-3 sm:px-6 pt-2 border-t border-white/[0.06] bg-[#07080b] shrink-0 relative"
            style={{
              paddingBottom: `max(12px, env(safe-area-inset-bottom))`,
              marginBottom: composerBottomOffset > 0 ? `${composerBottomOffset}px` : undefined,
            }}
          >
            <div className="max-w-3xl mx-auto relative">
              {/* Slash command palette */}
              <AnimatePresence>
                {slashMatches.length > 0 && (
                  <motion.div
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: 6 }}
                    className="absolute bottom-full left-0 right-0 mb-2 rounded-xl border border-white/[0.09] bg-[#0f1219] p-1.5 shadow-2xl max-h-64 overflow-y-auto z-30"
                  >
                    {slashMatches.map((item, i) => (
                      <button
                        key={item.cmd}
                        type="button"
                        onClick={() => {
                          setDraft(item.template);
                          textareaRef.current?.focus();
                        }}
                        className={`w-full px-3 py-2 rounded-lg text-left flex items-baseline justify-between gap-3 text-xs transition-colors ${
                          i === slashIndex ? 'bg-white/[0.08] text-white' : 'text-zinc-300 hover:bg-white/[0.04]'
                        }`}
                      >
                        <div className="flex items-baseline gap-2.5 min-w-0">
                          <span className="font-mono-tabular text-amber-300 font-semibold shrink-0">
                            {item.cmd}
                          </span>
                          <span className="font-medium truncate">{item.label}</span>
                        </div>
                        <span className="text-[11px] text-zinc-500 truncate hidden sm:inline">
                          {item.desc}
                        </span>
                      </button>
                    ))}
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Single-elevation composer surface */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void submitPrompt(draft);
                }}
                className="rounded-xl border border-white/[0.09] focus-within:border-amber-400/50 bg-[#0e1118] transition-colors"
              >
                <textarea
                  ref={textareaRef}
                  rows={1}
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (slashMatches.length > 0) {
                      if (e.key === 'ArrowDown') {
                        e.preventDefault();
                        setSlashIndex((i) => (i + 1) % slashMatches.length);
                        return;
                      }
                      if (e.key === 'ArrowUp') {
                        e.preventDefault();
                        setSlashIndex((i) => (i - 1 + slashMatches.length) % slashMatches.length);
                        return;
                      }
                      if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) {
                        e.preventDefault();
                        setDraft(slashMatches[slashIndex].template);
                        return;
                      }
                    }
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      void submitPrompt(draft);
                    }
                  }}
                  placeholder={`Pergunte algo para a Kroma ou digite / para comandos…`}
                  className="w-full bg-transparent px-4 pt-3.5 pb-2 text-[14.5px] text-zinc-100 placeholder:text-zinc-500 focus:outline-none resize-none leading-relaxed max-h-[168px]"
                />

                <div className="px-2.5 pb-2.5 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {/* Mobile mode toggle */}
                    <button
                      type="button"
                      onClick={() => setAiMode(aiMode === 'fast' ? 'deep' : 'fast')}
                      className="sm:hidden min-h-[34px] px-2.5 rounded-lg bg-white/[0.05] text-[11px] font-medium text-zinc-200 whitespace-nowrap"
                    >
                      {aiMode === 'fast' ? 'Rápida' : 'Análise'}
                    </button>

                    {/* Quick tone cycle */}
                    <button
                      type="button"
                      onClick={handleCycleTone}
                      title="Alternar tom da resposta"
                      className="min-h-[32px] px-2.5 rounded-lg hover:bg-white/[0.06] text-[11px] text-zinc-400 hover:text-zinc-100 transition-colors whitespace-nowrap"
                    >
                      Tom: <span className="text-zinc-200 font-medium">{currentToneLabel}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setDraft('/')}
                      className="min-h-[32px] px-2 rounded-lg hover:bg-white/[0.06] text-[11px] text-zinc-500 hover:text-zinc-200 transition-colors whitespace-nowrap font-mono-tabular"
                    >
                      / comandos
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {isAsking ? (
                      <button
                        type="button"
                        onClick={handleStopAsk}
                        aria-label="Parar resposta"
                        className="h-9 px-3 rounded-lg bg-white/[0.1] hover:bg-white/[0.16] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                      >
                        <Square className="w-3 h-3 fill-current" />
                        <span>Parar</span>
                      </button>
                    ) : (
                      <button
                        type="submit"
                        disabled={!draft.trim()}
                        aria-label="Enviar mensagem"
                        className="w-9 h-9 rounded-lg bg-amber-400 hover:bg-amber-300 disabled:bg-white/[0.06] disabled:text-zinc-600 text-zinc-950 inline-flex items-center justify-center transition-colors shrink-0"
                      >
                        <ArrowUp className="w-4 h-4 stroke-[2.4]" />
                      </button>
                    )}
                  </div>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>

      {/* Desktop Right Contextual Rail */}
      {rightRailOpen && (
        <aside className="hidden xl:flex w-[276px] shrink-0 border-l border-white/[0.06] flex-col">
          {renderRightRail(false)}
        </aside>
      )}

      {/* Mobile Left Drawer */}
      <AnimatePresence>
        {mobileLeftOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 lg:hidden flex"
          >
            <button
              type="button"
              aria-label="Fechar barra lateral"
              onClick={() => setMobileLeftOpen(false)}
              className="absolute inset-0 bg-black/65"
            />
            <motion.aside
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
              className="relative w-[min(86vw,300px)] h-full border-r border-white/[0.08]"
            >
              {renderLeftSidebar(true)}
            </motion.aside>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Mobile Right Drawer */}
      <AnimatePresence>
        {mobileRightOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 xl:hidden flex justify-end"
          >
            <button
              type="button"
              aria-label="Fechar pulso operacional"
              onClick={() => setMobileRightOpen(false)}
              className="absolute inset-0 bg-black/65"
            />
            <motion.aside
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
              className="relative w-[min(86vw,300px)] h-full border-l border-white/[0.08]"
            >
              {renderRightRail(true)}
            </motion.aside>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
