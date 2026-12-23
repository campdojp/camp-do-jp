import {
  Activity,
  AlertOctagon,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  Brain,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  Lock,
  Megaphone,
  Menu,
  MessageSquare,
  MessageSquareOff,
  Palette,
  PanelLeft,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Radio,
  RefreshCw,
  RotateCcw,
  Search,
  Settings2,
  Shield,
  ShieldAlert,
  Sliders,
  Square,
  Trash2,
  Unlock,
  VolumeX,
  Wand2,
  X,
  Zap,
} from 'lucide-react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { adminAction, resolveAdminAiQueue } from '../../services/adminApiClient';
import {
  autoAdvanceBracket,
  publishAllMatchupResults,
} from '../../services/championshipService';
import {
  clearAllLiveChatMessages,
  createLiveAnnouncement,
} from '../../services/communityService';
import type {
  AiConfigPatch,
  AiSuggestedAnnouncement,
  AiSuggestedChatAction,
  AiSuggestedRole,
  AiSuggestedStageCue,
  AiSuggestedTournamentAction,
  ChampionshipConfig,
  ChatModerationQueueItem,
  CustomSiteTheme,
  KromaMemoryItem,
} from '../../types/championship';
import { type KromaChatEntry, type KromaThread, useKroma } from './KromaContext';
import { KromaMark } from './KromaMark';
import { KromaMarkdown } from './KromaMarkdown';
import type { AdminActionRunner, AdminNavigateFn } from './adminUtils';

export { KromaMark };

interface AdminAiAssistantTabProps {
  configDraft: ChampionshipConfig;
  setConfigDraft: React.Dispatch<React.SetStateAction<ChampionshipConfig>>;
  busyAction: string | null;
  runAction: AdminActionRunner;
  onNavigate: AdminNavigateFn;
  onPendingCountChange?: (count: number) => void;
  actorEmail?: string;
  onOpenAdminNav?: () => void;
}

const STARTER_SUGGESTIONS = [
  {
    label: 'O que falta fazer nesta fase?',
    prompt: 'Olhando o estado inteligente atual, diga exatamente o que falta fazer nesta fase e sugira a ação rápida.',
  },
  {
    label: 'Completar vagas da próxima fase',
    prompt: 'Verifique os vencedores decididos no mata-mata e gere o cartão para auto-completar a próxima fase.',
  },
  {
    label: 'Verificar empates e desempates',
    prompt: 'Existe algum empate exato ou desempate relâmpago pronto para aplicar agora?',
  },
  {
    label: 'Auditar pendências do camp',
    prompt: 'Liste inscrições pendentes, vídeos faltando, feedbacks não lidos e fila de moderação.',
  },
];

const PATCH_LABELS: Partial<Record<keyof AiConfigPatch, string>> = {
  title: 'Nome do campeonato',
  championshipName: 'Nome do campeonato',
  edition: 'Edição',
  description: 'Descrição do campeonato',
  heroBadgeLabel: 'Selo do topo',
  heroTagline: 'Frase de destaque',
  publicVoteBannerText: 'Faixa de votação',
  minWatchSecondsBeforeVote: 'Espera antes de votar (s)',
  liveChatEnabled: 'Chat ativado',
  liveChatOpen: 'Chat aberto',
  liveChatLocked: 'Chat somente leitura',
  liveChatSlowModeSeconds: 'Modo lento (s)',
  chatAutoAvatarByHandle: 'Foto automática pelo @ no chat',
  maintenanceMode: 'Modo manutenção',
  maintenanceMessage: 'Aviso de manutenção',
  countdownLabel: 'Texto do cronômetro',
  countdownEndsAt: 'Fim do cronômetro',
  registrationOpen: 'Inscrições abertas',
  registrationStatus: 'Status das inscrições',
  preRegistrationOpen: 'Pré-inscrição aberta',
  preRegistrationHidden: 'Ocultar pré-inscrição',
  preRegistrationLimit: 'Limite da pré-inscrição',
  preRegistrationTitle: 'Título da pré-inscrição',
  preRegistrationDescription: 'Texto da pré-inscrição',
  votingFocusMode: 'Modo foco de votação',
  votingFocusEnabled: 'Foco de votação ativo',
  votingFocusScope: 'Etapa em foco',
  knockoutUnlocked: 'Mata-mata liberado',
  autoSortOpenGroupsFirst: 'Grupos abertos primeiro',
  hideHomeVideosShowcase: 'Ocultar vitrine de vídeos',
  shuffleHomeVideosShowcase: 'Embaralhar vitrine de vídeos',
  showPartnersCorner: 'Mostrar parceiros',
  customFooterNote: 'Nota do rodapé',
  regulation: 'Regulamento',
};

const REG_STATUS_LABELS: Record<string, string> = {
  open: 'Abertas',
  paused: 'Pausadas',
  finished: 'Encerradas',
};

function formatPatchValue(key: keyof AiConfigPatch, val: unknown): string {
  if (typeof val === 'boolean') return val ? 'Ativado' : 'Desativado';
  if (key === 'registrationStatus' && typeof val === 'string') {
    return REG_STATUS_LABELS[val] || val;
  }
  if (key === 'regulation' && val && typeof val === 'object') {
    const count = Object.keys(val as Record<string, unknown>).length;
    return `${count} seç${count === 1 ? 'ão' : 'ões'}`;
  }
  if (key === 'countdownEndsAt' && typeof val === 'string') {
    const ms = Date.parse(val);
    if (!Number.isNaN(ms)) {
      return new Intl.DateTimeFormat('pt-BR', {
        day: '2-digit',
        month: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      }).format(new Date(ms));
    }
  }
  const str = String(val ?? '');
  return str.length > 42 ? `${str.slice(0, 40)}…` : str;
}

function normalizeConfigPatchForSave(
  current: ChampionshipConfig,
  patch: AiConfigPatch,
): Partial<ChampionshipConfig> {
  const { championshipName, regulation, ...rest } = patch;
  const out: Partial<ChampionshipConfig> = { ...rest };
  if (typeof championshipName === 'string' && championshipName.trim() && !out.title) {
    out.title = championshipName.trim();
  }
  if (regulation && typeof regulation === 'object') {
    out.regulation = { ...current.regulation, ...regulation };
  }
  return out;
}

function groupThreadsByRecency(threads: KromaThread[]): Array<{ label: string; items: KromaThread[] }> {
  const pinned: KromaThread[] = [];
  const today: KromaThread[] = [];
  const week: KromaThread[] = [];
  const older: KromaThread[] = [];

  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const todayMs = startOfToday.getTime();
  const weekMs = todayMs - 6 * 86_400_000;

  for (const t of threads) {
    if (t.pinned) {
      pinned.push(t);
    } else if (t.updatedAt >= todayMs) {
      today.push(t);
    } else if (t.updatedAt >= weekMs) {
      week.push(t);
    } else {
      older.push(t);
    }
  }

  return [
    { label: 'Fixadas', items: pinned },
    { label: 'Hoje', items: today },
    { label: 'Últimos 7 dias', items: week },
    { label: 'Anteriores', items: older },
  ].filter((g) => g.items.length > 0);
}

const THINKING_STAGES = [
  'Consultando o campeonato…',
  'Analisando votos e pendências…',
  'Preparando resposta…',
];

const SILKY_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

function KromaThinkingIndicator({ mode }: { mode: 'fast' | 'deep' }) {
  const [stageIdx, setStageIdx] = useState(0);
  const [elapsedSec, setElapsedSec] = useState(0);

  useEffect(() => {
    const started = Date.now();
    const stageId = window.setInterval(() => {
      setStageIdx((prev) => Math.min(prev + 1, THINKING_STAGES.length - 1));
    }, mode === 'deep' ? 2100 : 1250);
    const clockId = window.setInterval(() => {
      setElapsedSec((Date.now() - started) / 1000);
    }, 200);
    return () => {
      window.clearInterval(stageId);
      window.clearInterval(clockId);
    };
  }, [mode]);

  const statusLabel =
    elapsedSec >= 12
      ? 'Garantindo resposta pela rota rápida da Kroma…'
      : THINKING_STAGES[stageIdx];

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -6, transition: { duration: 0.16, ease: SILKY_EASE } }}
      transition={{ duration: 0.28, ease: SILKY_EASE }}
      className="flex items-start gap-3 sm:gap-3.5"
    >
      <div className="pt-0.5 shrink-0">
        <KromaMark size={24} spinning />
      </div>
      <div className="flex-1 min-w-0 space-y-2.5 pt-0.5">
        <div className="min-h-[1.25rem] flex flex-wrap items-center justify-between gap-2 overflow-hidden">
          <AnimatePresence mode="wait">
            <motion.span
              key={statusLabel}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.22, ease: SILKY_EASE }}
              className="text-[13px] font-medium text-zinc-300"
            >
              {statusLabel}
            </motion.span>
          </AnimatePresence>
          <span className="font-mono-tabular text-[11px] text-zinc-500 shrink-0">
            {elapsedSec.toFixed(1)}s
          </span>
        </div>
        <div className="space-y-2 max-w-sm" aria-hidden="true">
          {[90, 68, 46].map((w, i) => (
            <div
              key={i}
              style={{ width: `${w}%` }}
              className="h-2 rounded-full bg-white/[0.06] overflow-hidden relative"
            >
              <motion.span
                initial={{ x: '-120%' }}
                animate={{ x: '220%' }}
                transition={{
                  duration: 1.5,
                  repeat: Infinity,
                  delay: i * 0.14,
                  ease: [0.4, 0, 0.2, 1],
                }}
                className="absolute inset-y-0 w-1/2 bg-gradient-to-r from-transparent via-amber-400/35 to-transparent"
              />
            </div>
          ))}
        </div>
      </div>
    </motion.div>
  );
}

/**
 * Single-pass, flicker-free word-boundary reveal.
 * - Uses refs for callbacks so parent re-renders NEVER restart the animation.
 * - Calls onRevealComplete outside setState to avoid React render warnings.
 * - Stops requestAnimationFrame cleanly as soon as the full text is shown.
 */
const StreamingAssistantText = memo(function StreamingAssistantText({
  messageId,
  text,
  shouldAnimate,
  onRevealComplete,
}: {
  messageId: string;
  text: string;
  shouldAnimate: boolean;
  onRevealComplete?: (id: string) => void;
}) {
  const onCompleteRef = useRef(onRevealComplete);
  onCompleteRef.current = onRevealComplete;

  const doneForIdRef = useRef<string | null>(shouldAnimate ? null : messageId);
  const [visibleLen, setVisibleLen] = useState(shouldAnimate ? 0 : text.length);

  useEffect(() => {
    if (!shouldAnimate || doneForIdRef.current === messageId) {
      setVisibleLen(text.length);
      return;
    }

    // For short replies or markdown tables/code blocks, reveal smoothly in one calm motion
    // to prevent broken table pipes or flashing code fences mid-stream.
    const hasHeavyMarkdown = text.includes('```') || (text.includes('|') && text.includes('---'));
    if (hasHeavyMarkdown || text.length <= 28) {
      doneForIdRef.current = messageId;
      setVisibleLen(text.length);
      onCompleteRef.current?.(messageId);
      return;
    }

    let rafId = 0;
    let lastTime = 0;
    let current = 0;
    let cancelled = false;
    const chunkBase = Math.max(8, Math.ceil(text.length / 42));

    setVisibleLen(0);

    const tick = (now: number) => {
      if (cancelled) return;
      if (now - lastTime >= 22) {
        lastTime = now;
        let next = Math.min(text.length, current + chunkBase);
        // Snap forward to next whitespace so words & markdown markers stay intact
        if (next < text.length) {
          const nextSpace = text.indexOf(' ', next);
          if (nextSpace !== -1 && nextSpace - next < 16) {
            next = nextSpace + 1;
          }
        }
        current = next;
        setVisibleLen(current);

        if (current >= text.length) {
          doneForIdRef.current = messageId;
          onCompleteRef.current?.(messageId);
          return;
        }
      }
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      cancelled = true;
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [messageId, text, shouldAnimate]);

  const isStreaming = visibleLen < text.length;
  const shown = isStreaming ? text.slice(0, visibleLen) : text;

  const handleSkip = () => {
    if (!isStreaming) return;
    doneForIdRef.current = messageId;
    setVisibleLen(text.length);
    onCompleteRef.current?.(messageId);
  };

  return (
    <motion.div
      initial={shouldAnimate ? { opacity: 0.72 } : false}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.35, ease: SILKY_EASE }}
      onClick={handleSkip}
      title={isStreaming ? 'Toque para mostrar tudo agora' : undefined}
      className={isStreaming ? 'cursor-pointer min-w-0 max-w-full' : 'min-w-0 max-w-full'}
    >
      <KromaMarkdown text={shown} />
      {isStreaming && (
        <span
          aria-hidden="true"
          className="inline-block w-[6px] h-[16px] ml-1 align-middle bg-amber-400/90 rounded-[2px] animate-pulse"
        />
      )}
    </motion.div>
  );
});

export function AdminAiAssistantTab({
  configDraft,
  setConfigDraft,
  busyAction,
  runAction,
  onNavigate,
  actorEmail,
  onOpenAdminNav,
}: AdminAiAssistantTabProps) {
  const {
    threads,
    activeThreadId,
    activeThread,
    setActiveThreadId,
    aiMode,
    setAiMode,
    askingThreadId,
    animatingMsgId,
    setAnimatingMsgId,
    aiConfigured,
    quotaPctDay,
    quotaWarning,
    quotaExhausted,
    callsToday,
    softDailyLimit,
    localFilterActive,
    queueItems,
    pendingCount,
    loadingQueue,
    loadAiData,
    handleAsk: askKroma,
    handleStopAsk,
    handleNewChat: newKromaChat,
    handleDeleteThread,
    handleRenameThread,
    handleTogglePinThread,
    handleClearAllThreads,
    updateMessageInThread,
  } = useKroma();

  const [panelView, setPanelView] = useState<'chat' | 'queue'>('chat');
  const [queueFilter, setQueueFilter] = useState<'pending' | 'all'>('pending');
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const [historySearch, setHistorySearch] = useState('');
  const [editingThreadId, setEditingThreadId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [confirmClearHistory, setConfirmClearHistory] = useState(false);

  const [promptInput, setPromptInput] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [confirmClearMsgId, setConfirmClearMsgId] = useState<string | null>(null);
  const [showScrollBottom, setShowScrollBottom] = useState(false);
  const [viewportHeight, setViewportHeight] = useState<number | null>(null);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const stickToBottomRef = useRef(true);

  const messages: KromaChatEntry[] = activeThread ? activeThread.messages : [];
  const asking = activeThreadId !== null && askingThreadId === activeThreadId;

  // Adapt cleanly to virtual keyboard height on iOS Safari & Android Chrome
  useEffect(() => {
    const vv = typeof window !== 'undefined' ? window.visualViewport : null;
    if (!vv) return;

    const update = () => {
      if (window.innerWidth < 1024) {
        setViewportHeight(Math.round(vv.height));
      } else {
        setViewportHeight(null);
      }
    };
    update();
    vv.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);
    return () => {
      vv.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
    };
  }, []);

  // Auto-resize composer textarea cleanly
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [promptInput]);

  // Smart scroll: only follow new content when user is already near the bottom
  const scrollToBottom = useCallback((smooth = true) => {
    const el = scrollContainerRef.current;
    if (!el) return;
    el.scrollTo({
      top: el.scrollHeight,
      behavior: smooth ? 'smooth' : 'auto',
    });
    stickToBottomRef.current = true;
    setShowScrollBottom(false);
  }, []);

  useEffect(() => {
    if (panelView !== 'chat') return;
    if (messages.length === 0 && !asking) return;
    if (stickToBottomRef.current) {
      scrollToBottom(true);
    }
  }, [messages.length, asking, panelView, scrollToBottom]);

  useEffect(() => {
    // When switching conversations, jump straight to latest message cleanly
    if (activeThreadId && panelView === 'chat') {
      stickToBottomRef.current = true;
      requestAnimationFrame(() => scrollToBottom(false));
    }
  }, [activeThreadId, panelView, scrollToBottom]);

  const handleScrollContainer = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    const nearBottom = distance < 120;
    stickToBottomRef.current = nearBottom;
    setShowScrollBottom(!nearBottom && el.scrollHeight > el.clientHeight + 240);
  }, []);

  const filteredThreads = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    if (!q) return threads;
    return threads.filter(
      (t) =>
        t.title.toLowerCase().includes(q) ||
        t.messages.some((m) => m.text.toLowerCase().includes(q)),
    );
  }, [threads, historySearch]);

  const groupedThreads = useMemo(
    () => groupThreadsByRecency(filteredThreads),
    [filteredThreads],
  );

  const userInitial = (actorEmail?.trim()?.[0] || 'J').toUpperCase();
  const userLabel = actorEmail ? actorEmail.split('@')[0] : 'JP Admin';

  const handleNewChat = () => {
    newKromaChat();
    setPanelView('chat');
    setMobileDrawerOpen(false);
    setSettingsOpen(false);
    setPromptInput('');
    stickToBottomRef.current = true;
    window.setTimeout(() => textareaRef.current?.focus(), 60);
  };

  const handleAsk = async (rawText: string) => {
    const prompt = rawText.trim();
    if (!prompt || askingThreadId !== null) return;
    setPromptInput('');
    setPanelView('chat');
    stickToBottomRef.current = true;
    await askKroma(prompt, { targetThreadId: activeThreadId });
  };

  const handleRevealComplete = useCallback(
    (msgId: string) => {
      setAnimatingMsgId((prev) => (prev === msgId ? null : prev));
    },
    [setAnimatingMsgId],
  );

  const handleRetryLast = async (entryIndex: number) => {
    if (askingThreadId !== null) return;
    const targetMsg = messages[entryIndex];
    const prevUser = [...messages.slice(0, entryIndex)]
      .reverse()
      .find((m) => m.role === 'user');
    if (prevUser && targetMsg) {
      stickToBottomRef.current = true;
      await askKroma(prevUser.text, {
        targetThreadId: activeThreadId,
        retryFromMsgId: targetMsg.id,
      });
    }
  };

  const handleCopyReply = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    } catch {
      // Clipboard blocked in restricted browser contexts
    }
  };

  const handleApplyPatch = async (threadId: string, entryId: string, patch: AiConfigPatch) => {
    const normalized = normalizeConfigPatchForSave(configDraft, patch);
    const ok = await runAction(
      `ai-patch-${entryId}`,
      async () => {
        await adminAction('save-config', { config: normalized });
        setConfigDraft((prev) => ({
          ...prev,
          ...normalized,
          regulation: normalized.regulation
            ? { ...prev.regulation, ...normalized.regulation }
            : prev.regulation,
        }));
      },
      'Configuração aplicada ao vivo pela Kroma!',
    );
    if (ok) {
      updateMessageInThread(threadId, entryId, (m) => ({ ...m, appliedPatch: true }));
    }
  };

  const handleTriggerStageCue = async (
    threadId: string,
    entryId: string,
    cue: AiSuggestedStageCue,
  ) => {
    const ok = await runAction(
      `ai-cue-${entryId}`,
      async () => {
        await adminAction('trigger-stage-cue', { cue });
      },
      `Telão "${cue.title}" disparado ao vivo!`,
    );
    if (ok) {
      updateMessageInThread(threadId, entryId, (m) => ({ ...m, triggeredStageCue: true }));
    }
  };

  const handlePublishAnnouncement = async (
    threadId: string,
    entryId: string,
    ann: AiSuggestedAnnouncement,
  ) => {
    const ok = await runAction(
      `ai-ann-${entryId}`,
      async () => {
        await createLiveAnnouncement({
          badge: ann.badge,
          title: ann.title,
          message: ann.message,
          ctaLabel: ann.ctaLabel,
          ctaRoute: ann.ctaRoute,
          pinned: Boolean(ann.pinned),
        });
      },
      `Aviso "${ann.title}" publicado ao vivo!`,
    );
    if (ok) {
      updateMessageInThread(threadId, entryId, (m) => ({ ...m, publishedAnn: true }));
    }
  };

  const handleSaveSuggestedTheme = async (
    threadId: string,
    entryId: string,
    theme: CustomSiteTheme,
  ) => {
    const existing = configDraft.customThemes || [];
    const nextThemes = [theme, ...existing.filter((t) => t.id !== theme.id)].slice(0, 24);
    const ok = await runAction(
      `ai-theme-${entryId}`,
      async () => {
        await adminAction('save-config', { config: { customThemes: nextThemes } });
        setConfigDraft((prev) => ({ ...prev, customThemes: nextThemes }));
      },
      `Tema "${theme.name}" salvo! Ele já aparece no seletor do site.`,
    );
    if (ok) {
      updateMessageInThread(threadId, entryId, (m) => ({ ...m, appliedTheme: true }));
    }
  };

  const handleSaveSuggestedMemory = async (
    threadId: string,
    entryId: string,
    memoryText: string,
    category: KromaMemoryItem['category'] = 'geral',
  ) => {
    const existing = configDraft.kromaMemories || [];
    const nextMemories: KromaMemoryItem[] = [
      {
        id: `mem_${Date.now()}`,
        text: memoryText.slice(0, 240),
        category,
        createdAt: new Date().toISOString(),
      },
      ...existing,
    ].slice(0, 60);
    const ok = await runAction(
      `ai-mem-${entryId}`,
      async () => {
        await adminAction('save-config', { config: { kromaMemories: nextMemories } });
        setConfigDraft((prev) => ({ ...prev, kromaMemories: nextMemories }));
      },
      'Memória gravada no Kroma HQ!',
    );
    if (ok) {
      updateMessageInThread(threadId, entryId, (m) => ({ ...m, savedMemory: true }));
    }
  };

  const handleApplyChatAction = async (
    threadId: string,
    entryId: string,
    chatAction: AiSuggestedChatAction,
  ) => {
    if (chatAction.action === 'clear' && confirmClearMsgId !== entryId) {
      setConfirmClearMsgId(entryId);
      return;
    }
    const labels: Record<AiSuggestedChatAction['action'], string> = {
      close: 'Chat ao vivo fechado!',
      open: 'Chat ao vivo aberto!',
      lock: 'Chat travado (somente leitura)!',
      unlock: 'Chat destravado!',
      clear: 'Todas as mensagens do chat foram limpas!',
    };
    const ok = await runAction(
      `ai-chat-${entryId}`,
      async () => {
        if (chatAction.action === 'clear') {
          await clearAllLiveChatMessages();
          setConfirmClearMsgId(null);
        } else {
          const patch: Partial<ChampionshipConfig> =
            chatAction.action === 'close'
              ? { liveChatOpen: false }
              : chatAction.action === 'open'
                ? { liveChatOpen: true, liveChatLocked: false }
                : chatAction.action === 'lock'
                  ? { liveChatLocked: true }
                  : { liveChatLocked: false };
          await adminAction('save-config', { config: patch });
          setConfigDraft((prev) => ({ ...prev, ...patch }));
        }
      },
      labels[chatAction.action],
    );
    if (ok) {
      updateMessageInThread(threadId, entryId, (m) => ({ ...m, appliedChatAction: true }));
    }
  };

  const handleCreateSuggestedRole = async (
    threadId: string,
    entryId: string,
    role: AiSuggestedRole,
  ) => {
    const ok = await runAction(
      `ai-role-${entryId}`,
      async () => {
        await adminAction('save-chat-role', {
          role: {
            name: role.name,
            displayTag: role.displayTag,
            color: role.color,
            priority: role.priority ?? 20,
            permissions: role.permissions,
          },
        });
      },
      `Cargo "${role.name}" criado!`,
    );
    if (ok) {
      updateMessageInThread(threadId, entryId, (m) => ({ ...m, createdRole: true }));
    }
  };

  const handleApplyTournamentAction = async (
    threadId: string,
    entryId: string,
    act: AiSuggestedTournamentAction,
  ) => {
    const labelMap: Record<AiSuggestedTournamentAction['action'], string> = {
      auto_advance: 'Vencedores avançados e fases atualizadas automaticamente!',
      sync_focus: 'Fases sincronizadas e foco da Home atualizado!',
      publish_knockout: 'Resultados do mata-mata publicados em porcentagem (%)!',
    };
    const ok = await runAction(
      `ai-tourn-${entryId}`,
      async () => {
        if (act.action === 'auto_advance' || act.action === 'sync_focus') {
          const res = await autoAdvanceBracket({ syncFocus: act.action === 'sync_focus' });
          setConfigDraft(res.config);
        } else {
          await publishAllMatchupResults({ stage: act.stage || 'all', publish: true });
        }
      },
      labelMap[act.action],
    );
    if (ok) {
      updateMessageInThread(threadId, entryId, (m) => ({ ...m, appliedTournamentAction: true }));
    }
  };

  const handleResolveQueue = async (
    item: ChatModerationQueueItem,
    decision: 'approve' | 'reject' | 'mute',
    durationMinutes?: number,
  ) => {
    const label =
      decision === 'approve'
        ? `Mensagem de ${item.channelName} liberada!`
        : decision === 'mute'
          ? `${item.channelName} silenciado (${durationMinutes ? `${durationMinutes}m` : 'permanente'}).`
          : `Mensagem de ${item.channelName} descartada.`;

    const ok = await runAction(
      `ai-q-${item.id}-${decision}`,
      async () => {
        await resolveAdminAiQueue({
          itemId: item.id,
          decision,
          durationMinutes,
          reason: item.aiReason,
        });
      },
      label,
    );
    if (ok) {
      await loadAiData();
    }
  };

  const visibleQueue =
    queueFilter === 'pending' ? queueItems.filter((i) => i.status === 'pending') : queueItems;

  const commitRename = () => {
    if (editingThreadId && editingTitle.trim()) {
      handleRenameThread(editingThreadId, editingTitle);
    }
    setEditingThreadId(null);
    setEditingTitle('');
  };

  const renderSidebarContent = (isMobileDrawer = false) => (
    <div
      className={`flex flex-col h-full bg-[#0a0b0f] ${
        isMobileDrawer ? 'pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]' : ''
      }`}
    >
      {/* Top: Brand + Collapse / Close */}
      <div className="px-3.5 pt-3.5 pb-2.5 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <KromaMark size={24} />
          <span className="font-display text-[15px] font-bold tracking-tight text-white">
            Kroma
          </span>
        </div>
        {isMobileDrawer ? (
          <button
            type="button"
            onClick={() => setMobileDrawerOpen(false)}
            aria-label="Fechar menu"
            className="min-w-[44px] min-h-[44px] -mr-2 rounded-xl hover:bg-white/[0.06] text-zinc-400 hover:text-white inline-flex items-center justify-center transition-colors"
          >
            <X className="w-4.5 h-4.5" />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            aria-label="Recolher barra lateral"
            title="Recolher barra lateral"
            className="w-8 h-8 rounded-lg hover:bg-white/[0.06] text-zinc-400 hover:text-white inline-flex items-center justify-center transition-colors"
          >
            <PanelLeft className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Primary Actions + Search */}
      <div className="px-3 space-y-2 pb-2.5 shrink-0">
        <button
          type="button"
          onClick={handleNewChat}
          className={`w-full ${isMobileDrawer ? 'min-h-[44px]' : 'min-h-[38px]'} px-3 rounded-xl bg-white/[0.06] hover:bg-white/[0.1] text-[13px] font-medium text-white inline-flex items-center gap-2.5 transition-colors`}
        >
          <Plus className="w-4 h-4 text-amber-400 shrink-0" />
          <span>Nova conversa</span>
        </button>

        <div className="relative flex items-center">
          <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 pointer-events-none" />
          <input
            type="search"
            value={historySearch}
            onChange={(e) => setHistorySearch(e.target.value)}
            placeholder="Buscar conversas…"
            className={`w-full ${isMobileDrawer ? 'min-h-[42px]' : 'min-h-[34px]'} pl-8 pr-3 rounded-xl bg-transparent border border-white/[0.08] focus:border-white/[0.22] focus:bg-white/[0.03] focus:outline-none text-xs text-zinc-100 placeholder:text-zinc-500 transition-colors`}
          />
        </div>

        <button
          type="button"
          onClick={() => {
            setPanelView(panelView === 'queue' ? 'chat' : 'queue');
            setMobileDrawerOpen(false);
          }}
          className={`w-full ${isMobileDrawer ? 'min-h-[44px]' : 'min-h-[36px]'} px-3 rounded-xl text-xs font-medium inline-flex items-center justify-between transition-colors ${
            panelView === 'queue'
              ? 'bg-amber-400/15 text-amber-200'
              : 'text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-100'
          }`}
        >
          <span className="inline-flex items-center gap-2.5">
            <ShieldAlert className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span>Fila de retenção</span>
          </span>
          <span className="font-mono-tabular tabular-nums text-[11px]">{pendingCount}</span>
        </button>
      </div>

      {/* Grouped History List */}
      <div className="flex-1 overflow-y-auto overscroll-contain px-2.5 py-2 space-y-4">
        {groupedThreads.length === 0 ? (
          <p className="px-2.5 py-6 text-xs text-zinc-500 leading-relaxed">
            {historySearch.trim()
              ? 'Nenhuma conversa encontrada.'
              : 'Suas conversas ficam salvas aqui.'}
          </p>
        ) : (
          groupedThreads.map((group) => (
            <div key={group.label} className="space-y-0.5">
              <p className="px-2.5 pb-1 text-[11px] font-medium text-zinc-500">
                {group.label}
              </p>
              {group.items.map((t) => {
                const active = panelView === 'chat' && activeThreadId === t.id;
                const isEditing = editingThreadId === t.id;
                return (
                  <div
                    key={t.id}
                    className={`group flex items-center gap-1 rounded-xl px-2.5 ${
                      isMobileDrawer ? 'min-h-[44px]' : 'min-h-[36px]'
                    } transition-colors ${
                      active
                        ? 'bg-white/[0.09] text-white'
                        : 'text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-100'
                    }`}
                  >
                    {isEditing ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          commitRename();
                        }}
                        className="flex-1 flex items-center gap-1 min-w-0"
                      >
                        <input
                          type="text"
                          autoFocus
                          value={editingTitle}
                          onChange={(e) => setEditingTitle(e.target.value)}
                          onBlur={commitRename}
                          onKeyDown={(e) => {
                            if (e.key === 'Escape') {
                              setEditingThreadId(null);
                              setEditingTitle('');
                            }
                          }}
                          className="flex-1 min-w-0 bg-black/50 border border-amber-400/50 rounded-md px-2 py-1 text-xs text-white focus:outline-none"
                        />
                      </form>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setActiveThreadId(t.id);
                            setPanelView('chat');
                            setMobileDrawerOpen(false);
                          }}
                          className="flex-1 min-w-0 flex items-center gap-2 text-left text-[13px] py-1.5"
                        >
                          {askingThreadId === t.id ? (
                            <KromaMark size={13} spinning />
                          ) : t.pinned ? (
                            <Pin className="w-3 h-3 shrink-0 text-amber-400" />
                          ) : (
                            <MessageSquare className="w-3.5 h-3.5 shrink-0 opacity-45" />
                          )}
                          <span className="truncate">{t.title}</span>
                        </button>
                        <div className="flex items-center gap-0.5 shrink-0 opacity-75 lg:opacity-0 lg:group-hover:opacity-100 transition-opacity">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleTogglePinThread(t.id);
                            }}
                            title={t.pinned ? 'Desafixar' : 'Fixar'}
                            aria-label={t.pinned ? `Desafixar ${t.title}` : `Fixar ${t.title}`}
                            className="p-1.5 rounded-lg hover:bg-white/[0.1] text-zinc-400 hover:text-amber-300"
                          >
                            {t.pinned ? (
                              <PinOff className="w-3 h-3" />
                            ) : (
                              <Pin className="w-3 h-3" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setEditingThreadId(t.id);
                              setEditingTitle(t.title);
                            }}
                            title="Renomear"
                            aria-label={`Renomear ${t.title}`}
                            className="p-1.5 rounded-lg hover:bg-white/[0.1] text-zinc-400 hover:text-white"
                          >
                            <Pencil className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDeleteThread(t.id);
                            }}
                            title="Excluir"
                            aria-label={`Excluir ${t.title}`}
                            className="p-1.5 rounded-lg hover:bg-white/[0.1] text-zinc-400 hover:text-red-300"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          ))
        )}
      </div>

      {/* Bottom: Settings + Kroma HQ + Profile */}
      <div className="border-t border-white/[0.06] p-3 space-y-1.5 shrink-0">
        <AnimatePresence initial={false}>
          {settingsOpen && (
            <motion.div
              initial={{ opacity: 0, y: 8, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 6, scale: 0.97 }}
              transition={{ duration: 0.18, ease: SILKY_EASE }}
              className="mb-2 rounded-xl border border-white/[0.09] bg-[#101218] p-3 space-y-3 text-xs shadow-xl"
            >
              <div className="flex items-center justify-between">
                <span className="font-medium text-zinc-200">Modo de resposta</span>
                <button
                  type="button"
                  onClick={() => setSettingsOpen(false)}
                  aria-label="Fechar configurações"
                  className="text-zinc-500 hover:text-white p-1"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-black/40">
                <button
                  type="button"
                  onClick={() => setAiMode('fast')}
                  className={`min-h-[34px] rounded-md text-xs font-medium transition-colors ${
                    aiMode === 'fast'
                      ? 'bg-white text-zinc-950 font-semibold'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  Rápida
                </button>
                <button
                  type="button"
                  onClick={() => setAiMode('deep')}
                  className={`min-h-[34px] rounded-md text-xs font-medium transition-colors ${
                    aiMode === 'deep'
                      ? 'bg-white text-zinc-950 font-semibold'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  Análise
                </button>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSettingsOpen(false);
                  setMobileDrawerOpen(false);
                  onNavigate('kroma-hq');
                }}
                className="w-full min-h-[34px] px-2.5 rounded-lg border border-white/[0.08] hover:border-amber-400/40 text-zinc-200 inline-flex items-center justify-between transition-colors"
              >
                <span className="inline-flex items-center gap-2">
                  <Activity className="w-3.5 h-3.5 text-amber-400" />
                  <span>Abrir Kroma HQ</span>
                </span>
                <ArrowUpRight className="w-3.5 h-3.5 text-zinc-500" />
              </button>
              {threads.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    if (!confirmClearHistory) {
                      setConfirmClearHistory(true);
                      return;
                    }
                    handleClearAllThreads();
                    setConfirmClearHistory(false);
                    setSettingsOpen(false);
                  }}
                  className={`w-full min-h-[34px] px-2.5 rounded-lg text-xs font-medium transition-colors ${
                    confirmClearHistory
                      ? 'bg-red-500/20 text-red-200 border border-red-500/40'
                      : 'text-zinc-400 hover:text-red-300 hover:bg-white/[0.04]'
                  }`}
                >
                  {confirmClearHistory ? 'Confirmar limpeza do histórico' : 'Limpar histórico local'}
                </button>
              )}
            </motion.div>
          )}
        </AnimatePresence>

        <button
          type="button"
          onClick={() => {
            setConfirmClearHistory(false);
            setSettingsOpen((v) => !v);
          }}
          className={`w-full ${isMobileDrawer ? 'min-h-[44px]' : 'min-h-[34px]'} px-2.5 rounded-xl text-xs text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.05] inline-flex items-center gap-2.5 transition-colors`}
        >
          <Settings2 className="w-3.5 h-3.5 shrink-0" />
          <span>Configurações</span>
        </button>

        {isMobileDrawer && onOpenAdminNav && (
          <button
            type="button"
            onClick={() => {
              setMobileDrawerOpen(false);
              onOpenAdminNav();
            }}
            className="w-full min-h-[44px] px-2.5 rounded-xl text-xs text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.05] inline-flex items-center gap-2.5 transition-colors"
          >
            <Menu className="w-3.5 h-3.5 shrink-0" />
            <span>Menu do painel admin</span>
          </button>
        )}

        <div className="pt-1 px-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-7 h-7 rounded-full bg-amber-400/15 text-amber-300 text-xs font-bold inline-flex items-center justify-center shrink-0">
              {userInitial}
            </span>
            <div className="min-w-0">
              <p className="text-xs font-medium text-zinc-200 truncate">{userLabel}</p>
              <p className="text-[10.5px] text-zinc-500 truncate">
                {aiConfigured === null
                  ? 'Conectando…'
                  : aiConfigured
                    ? 'Online'
                    : localFilterActive
                      ? 'Filtro local'
                      : 'Sem chave API'}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={loadingQueue}
            onClick={() => void loadAiData()}
            aria-label="Sincronizar"
            title="Sincronizar"
            className="p-2 rounded-lg text-zinc-500 hover:text-zinc-200 hover:bg-white/[0.06] transition-colors shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingQueue ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>
    </div>
  );

  const containerStyle = viewportHeight ? { height: `${viewportHeight}px` } : undefined;

  return (
    <MotionConfig reducedMotion="user">
    <div
      style={containerStyle}
      className="flex h-[100dvh] lg:h-[calc(100dvh-56px)] w-full bg-[#090a0d] text-zinc-100 overflow-hidden relative"
    >
      {/* Desktop Collapsible Sidebar */}
      <AnimatePresence initial={false}>
        {sidebarOpen && (
          <motion.aside
            initial={{ opacity: 0, width: 0 }}
            animate={{ opacity: 1, width: 264 }}
            exit={{ opacity: 0, width: 0 }}
            transition={{ duration: 0.24, ease: SILKY_EASE }}
            className="hidden lg:flex shrink-0 flex-col border-r border-white/[0.06] overflow-hidden"
          >
            <div className="w-[264px] h-full">{renderSidebarContent(false)}</div>
          </motion.aside>
        )}
      </AnimatePresence>

      {/* Mobile Native-Feel Slide-Over Drawer */}
      <AnimatePresence>
        {mobileDrawerOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={(e) => {
              if (e.target === e.currentTarget) setMobileDrawerOpen(false);
            }}
            className="lg:hidden fixed inset-0 z-50 bg-black/70 backdrop-blur-[2px] flex"
          >
            <motion.aside
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ type: 'spring', stiffness: 420, damping: 38 }}
              className="w-[82vw] max-w-[304px] h-full border-r border-white/[0.08] shadow-2xl"
            >
              {renderSidebarContent(true)}
            </motion.aside>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main Conversational Stage */}
      <div className="flex-1 min-w-0 flex flex-col bg-[#090a0d] relative">
        {/* Minimal Compact Header */}
        <header className="shrink-0 min-h-[52px] px-2.5 sm:px-4 pt-[env(safe-area-inset-top)] border-b border-white/[0.05] flex items-center justify-between gap-2 bg-[#090a0d]/95 backdrop-blur-md z-10">
          <div className="flex items-center gap-1 min-w-0">
            {!sidebarOpen && (
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                aria-label="Abrir barra lateral"
                className="hidden lg:inline-flex w-9 h-9 rounded-lg hover:bg-white/[0.06] text-zinc-400 hover:text-white items-center justify-center transition-colors shrink-0"
              >
                <PanelLeft className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setMobileDrawerOpen(true)}
              aria-label="Abrir histórico e menu"
              className="lg:hidden inline-flex min-w-[44px] min-h-[44px] rounded-xl hover:bg-white/[0.06] text-zinc-300 items-center justify-center transition-colors shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>

            <div className="flex items-center gap-2 min-w-0 pl-0.5">
              <KromaMark size={20} className="shrink-0" />
              <span className="font-display text-[15px] font-bold tracking-tight text-white truncate max-w-[42vw] sm:max-w-[320px]">
                {panelView === 'queue'
                  ? 'Retenções'
                  : activeThread
                    ? activeThread.title
                    : 'Kroma'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {/* Discreet Sliding Mode Segmented Switch */}
            <div className="hidden sm:inline-flex items-center p-0.5 rounded-lg bg-white/[0.05] text-xs mr-1 relative">
              {(
                [
                  { id: 'fast', label: 'Rápida' },
                  { id: 'deep', label: 'Análise' },
                ] as const
              ).map((opt) => {
                const active = aiMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setAiMode(opt.id)}
                    className={`relative min-h-[30px] px-3 rounded-md font-medium transition-colors whitespace-nowrap ${
                      active ? 'text-white' : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="kroma-mode-pill"
                        transition={{ type: 'spring', stiffness: 520, damping: 38 }}
                        className="absolute inset-0 rounded-md bg-white/[0.14]"
                      />
                    )}
                    <span className="relative z-10">{opt.label}</span>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => onNavigate('kroma-hq')}
              aria-label="Kroma HQ"
              title="Kroma HQ"
              className="hidden sm:inline-flex min-h-[34px] px-2.5 rounded-lg text-xs font-medium text-zinc-400 hover:text-white hover:bg-white/[0.06] items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <Activity className="w-3.5 h-3.5 text-amber-400" />
              <span>HQ</span>
            </button>

            <button
              type="button"
              onClick={handleNewChat}
              aria-label="Nova conversa"
              title="Nova conversa"
              className="min-w-[44px] min-h-[44px] lg:min-w-[34px] lg:min-h-[34px] rounded-xl lg:rounded-lg hover:bg-white/[0.06] text-zinc-300 hover:text-white inline-flex items-center justify-center transition-colors"
            >
              <Plus className="w-5 h-5 lg:w-4 lg:h-4" />
            </button>
          </div>
        </header>

        {/* Quiet Quota Alert Strip */}
        {(quotaExhausted || quotaWarning) && (
          <div
            role="alert"
            className={`shrink-0 px-4 py-2 border-b text-xs flex flex-wrap items-center justify-between gap-2 ${
              quotaExhausted
                ? 'bg-red-950/45 border-red-500/35 text-red-100'
                : 'bg-amber-950/30 border-amber-400/30 text-amber-100'
            }`}
          >
            <span className="inline-flex items-center gap-2 min-w-0">
              <AlertOctagon
                className={`w-3.5 h-3.5 shrink-0 ${quotaExhausted ? 'text-red-400' : 'text-amber-400'}`}
              />
              <span className="truncate">
                {quotaExhausted
                  ? 'Limite da IA atingido agora. Aguarde alguns minutos.'
                  : `Uso diário em ${quotaPctDay}% (${callsToday}/${softDailyLimit}).`}
              </span>
            </span>
            <button
              type="button"
              onClick={() => onNavigate('kroma-hq')}
              className="font-medium underline underline-offset-2 hover:text-white shrink-0"
            >
              Ver HQ
            </button>
          </div>
        )}

        {panelView === 'queue' ? (
          /* Moderation Queue View */
          <div className="flex-1 overflow-y-auto overscroll-contain px-4 sm:px-6 py-6 pb-[max(2rem,env(safe-area-inset-bottom))]">
            <div className="max-w-[740px] mx-auto space-y-5">
              <div className="flex flex-wrap items-end justify-between gap-3 border-b border-white/[0.08] pb-4">
                <div>
                  <h2 className="font-display text-lg font-bold text-white">
                    Fila de retenção
                  </h2>
                  <p className="text-xs text-zinc-400 mt-0.5">
                    Mensagens seguras aguardando revisão antes de ir ao chat público.
                  </p>
                </div>
                <div className="inline-flex items-center p-1 rounded-xl bg-white/[0.04] text-xs relative">
                  {(
                    [
                      { id: 'pending', label: `Pendentes (${pendingCount})` },
                      { id: 'all', label: `Histórico (${queueItems.length})` },
                    ] as const
                  ).map((opt) => {
                    const active = queueFilter === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setQueueFilter(opt.id)}
                        className={`relative min-h-[34px] px-3 rounded-lg font-medium transition-colors whitespace-nowrap ${
                          active ? 'text-zinc-950 font-semibold' : 'text-zinc-400 hover:text-white'
                        }`}
                      >
                        {active && (
                          <motion.span
                            layoutId="kroma-queue-pill"
                            transition={{ type: 'spring', stiffness: 520, damping: 38 }}
                            className="absolute inset-0 rounded-lg bg-white"
                          />
                        )}
                        <span className="relative z-10">{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {visibleQueue.length === 0 ? (
                <div className="py-16 text-center space-y-2">
                  <CheckCircle2 className="w-8 h-8 text-emerald-400/80 mx-auto" />
                  <p className="text-sm font-medium text-white">
                    {queueFilter === 'pending' ? 'Tudo limpo por aqui.' : 'Nenhum registro ainda.'}
                  </p>
                  <p className="text-xs text-zinc-500 max-w-sm mx-auto">
                    Mensagens retidas automaticamente aparecem aqui para revisão rápida.
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-white/[0.07]">
                  {visibleQueue.map((item) => {
                    const riskLabel =
                      item.aiRisk === 'high'
                        ? 'Risco alto'
                        : item.aiRisk === 'low'
                          ? 'Risco baixo'
                          : 'Risco médio';
                    const riskClass =
                      item.aiRisk === 'high'
                        ? 'text-red-400'
                        : item.aiRisk === 'medium'
                          ? 'text-amber-400'
                          : 'text-zinc-400';

                    return (
                      <article key={item.id} className="py-5 first:pt-2 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span className="text-zinc-200 font-semibold truncate">
                            {item.channelName}{' '}
                            <span className="text-zinc-500 font-normal">· {item.aiCategory}</span>
                          </span>
                          <span className={`font-mono-tabular font-medium ${riskClass}`}>
                            {riskLabel}
                          </span>
                        </div>
                        <p className="text-[14px] text-zinc-100 rounded-xl bg-white/[0.04] px-4 py-3 leading-relaxed break-words">
                          &ldquo;{item.message}&rdquo;
                        </p>
                        <p className="text-xs text-zinc-400">{item.aiReason}</p>
                        {item.status === 'pending' ? (
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              disabled={Boolean(busyAction)}
                              onClick={() => void handleResolveQueue(item, 'approve')}
                              className="min-h-[40px] px-3.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-200 text-xs font-medium inline-flex items-center gap-1.5 transition-colors"
                            >
                              <Check className="w-3.5 h-3.5" />
                              <span>Aprovar</span>
                            </button>
                            <button
                              type="button"
                              disabled={Boolean(busyAction)}
                              onClick={() => void handleResolveQueue(item, 'reject')}
                              className="min-h-[40px] px-3.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.1] text-zinc-200 text-xs font-medium inline-flex items-center gap-1.5 transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>Descartar</span>
                            </button>
                            <button
                              type="button"
                              disabled={Boolean(busyAction)}
                              onClick={() => void handleResolveQueue(item, 'mute', 60)}
                              className="min-h-[40px] px-3.5 rounded-xl bg-red-500/15 hover:bg-red-500/25 text-red-200 text-xs font-medium inline-flex items-center gap-1.5 transition-colors"
                            >
                              <VolumeX className="w-3.5 h-3.5" />
                              <span>Mutar 1h</span>
                            </button>
                          </div>
                        ) : (
                          <p className="text-xs text-zinc-500">
                            Resolvido ({item.status}) por {item.reviewedBy || 'admin'}
                          </p>
                        )}
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        ) : (
          /* Core Conversational View */
          <>
            <div
              ref={scrollContainerRef}
              onScroll={handleScrollContainer}
              className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 sm:px-6"
            >
              <div className="max-w-[760px] mx-auto min-h-full flex flex-col">
                <AnimatePresence mode="wait" initial={false}>
                {messages.length === 0 && !asking ? (
                  /* Minimalist Centered Greeting */
                  <motion.div
                    key="kroma-empty"
                    initial={{ opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -10 }}
                    transition={{ duration: 0.28, ease: SILKY_EASE }}
                    className="flex-1 flex flex-col items-center justify-center text-center py-8 sm:py-12 space-y-8 my-auto"
                  >
                    <motion.div
                      initial={{ opacity: 0, y: 12, scale: 0.96 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      transition={{ duration: 0.36, ease: SILKY_EASE }}
                      className="space-y-3 max-w-md px-2"
                    >
                      <motion.div
                        animate={{ y: [0, -3, 0] }}
                        transition={{ duration: 4.2, repeat: Infinity, ease: 'easeInOut' }}
                        className="flex justify-center pb-1"
                      >
                        <KromaMark size={42} />
                      </motion.div>
                      <h1 className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight text-white text-balance">
                        Kroma
                      </h1>
                      <p className="text-[15px] text-zinc-400 leading-relaxed text-balance">
                        {aiConfigured === false
                          ? 'Chave da IA não configurada no servidor neste momento.'
                          : 'Inteligência direta para operar o CAMP JP com precisão.'}
                      </p>
                    </motion.div>

                    <div className="w-full max-w-[600px] grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {STARTER_SUGGESTIONS.map((item, idx) => (
                        <motion.button
                          key={item.label}
                          type="button"
                          initial={{ opacity: 0, y: 10 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ duration: 0.28, delay: 0.06 + idx * 0.045, ease: SILKY_EASE }}
                          whileHover={{ y: -1 }}
                          whileTap={{ scale: 0.985 }}
                          onClick={() => void handleAsk(item.prompt)}
                          className="min-h-[48px] px-4 py-3 rounded-xl border border-white/[0.08] hover:border-white/[0.2] hover:bg-white/[0.04] text-left text-[13.5px] font-medium text-zinc-300 hover:text-white flex items-center justify-between gap-2 transition-colors"
                        >
                          <span className="truncate">{item.label}</span>
                          <ArrowUpRight className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                        </motion.button>
                      ))}
                    </div>
                  </motion.div>
                ) : (
                  /* Chronological Natural Conversation Stream */
                  <motion.div
                    key={activeThreadId || 'active-stream'}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.2, ease: SILKY_EASE }}
                    className="py-6 sm:py-8 space-y-7"
                  >
                    {messages.map((msg, msgIdx) => {
                      if (msg.role === 'user') {
                        return (
                          <motion.div
                            key={msg.id}
                            layout="position"
                            initial={{ opacity: 0, y: 10, scale: 0.985 }}
                            animate={{ opacity: 1, y: 0, scale: 1 }}
                            transition={{ duration: 0.24, ease: SILKY_EASE }}
                            className="flex justify-end"
                          >
                            <div className="max-w-[88%] sm:max-w-[78%] rounded-2xl bg-[#1c1f27] px-4 py-3 text-[15px] leading-[1.6] text-zinc-100 whitespace-pre-wrap break-words">
                              {msg.text}
                            </div>
                          </motion.div>
                        );
                      }

                      return (
                        <motion.div
                          key={msg.id}
                          layout="position"
                          initial={{ opacity: 0, y: 10 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ duration: 0.28, ease: SILKY_EASE }}
                          className="flex items-start gap-3 sm:gap-3.5 min-w-0"
                        >
                          <div className="pt-1 shrink-0">
                            <KromaMark size={22} />
                          </div>

                          <div className="flex-1 min-w-0 space-y-3">
                            {msg.isError ? (
                              <div className="rounded-xl border border-red-500/35 bg-red-950/25 px-4 py-3 text-[14px] text-red-100 space-y-2.5">
                                <p className="leading-relaxed break-words">{msg.text}</p>
                                <button
                                  type="button"
                                  disabled={askingThreadId !== null}
                                  onClick={() => void handleRetryLast(msgIdx)}
                                  className="min-h-[36px] px-3 rounded-lg bg-white/[0.1] hover:bg-white/[0.16] text-xs font-medium text-white inline-flex items-center gap-1.5 transition-colors"
                                >
                                  <RotateCcw className="w-3.5 h-3.5" />
                                  <span>Tentar novamente</span>
                                </button>
                              </div>
                            ) : (
                              <StreamingAssistantText
                                messageId={msg.id}
                                text={msg.text}
                                shouldAnimate={animatingMsgId === msg.id}
                                onRevealComplete={handleRevealComplete}
                              />
                            )}

                            {/* 1-Click Config Patch Action */}
                            {msg.response?.suggestedConfigPatch &&
                              Object.keys(msg.response.suggestedConfigPatch).length > 0 &&
                              activeThreadId && (
                                <div className="rounded-xl border border-white/[0.1] bg-[#101218] p-3.5 space-y-2.5 max-w-md">
                                  <div className="flex items-center gap-2 text-xs font-semibold text-amber-300">
                                    <Sliders className="w-3.5 h-3.5 shrink-0" />
                                    <span>Ajuste de configuração</span>
                                  </div>
                                  <dl className="divide-y divide-white/[0.06] text-xs">
                                    {(
                                      Object.entries(msg.response.suggestedConfigPatch) as Array<
                                        [keyof AiConfigPatch, unknown]
                                      >
                                    ).map(([k, v]) => (
                                      <div
                                        key={k}
                                        className="py-1.5 flex items-center justify-between gap-3"
                                      >
                                        <dt className="text-zinc-400 truncate">
                                          {PATCH_LABELS[k] || k}
                                        </dt>
                                        <dd className="font-mono-tabular text-zinc-100 shrink-0 text-right max-w-[55%] truncate">
                                          {formatPatchValue(k, v)}
                                        </dd>
                                      </div>
                                    ))}
                                  </dl>
                                  <button
                                    type="button"
                                    disabled={Boolean(msg.appliedPatch) || Boolean(busyAction)}
                                    onClick={() =>
                                      void handleApplyPatch(
                                        activeThreadId,
                                        msg.id,
                                        msg.response!.suggestedConfigPatch!,
                                      )
                                    }
                                    className="w-full min-h-[40px] rounded-lg bg-amber-400 hover:bg-amber-300 disabled:bg-emerald-500/15 disabled:text-emerald-300 text-zinc-950 text-xs font-bold transition-colors"
                                  >
                                    {msg.appliedPatch ? 'Aplicado ao vivo' : 'Aplicar configuração'}
                                  </button>
                                </div>
                              )}

                            {/* 1-Click Live Announcement Action */}
                            {msg.response?.suggestedAnnouncement && activeThreadId && (
                              <div className="rounded-xl border border-white/[0.1] bg-[#101218] p-3.5 space-y-2.5 max-w-md">
                                <div className="flex items-center gap-2 text-xs font-semibold text-amber-300">
                                  <Megaphone className="w-3.5 h-3.5 shrink-0" />
                                  <span>Aviso pronto para publicar</span>
                                </div>
                                <div className="space-y-1 text-xs">
                                  <p className="text-zinc-400">
                                    {msg.response.suggestedAnnouncement.badge}
                                  </p>
                                  <p className="font-display text-sm font-bold text-white">
                                    {msg.response.suggestedAnnouncement.title}
                                  </p>
                                  <p className="text-zinc-300 leading-relaxed">
                                    {msg.response.suggestedAnnouncement.message}
                                  </p>
                                </div>
                                <button
                                  type="button"
                                  disabled={Boolean(msg.publishedAnn) || Boolean(busyAction)}
                                  onClick={() =>
                                    void handlePublishAnnouncement(
                                      activeThreadId,
                                      msg.id,
                                      msg.response!.suggestedAnnouncement!,
                                    )
                                  }
                                  className="w-full min-h-[40px] rounded-lg bg-amber-400 hover:bg-amber-300 disabled:bg-emerald-500/15 disabled:text-emerald-300 text-zinc-950 text-xs font-bold transition-colors"
                                >
                                  {msg.publishedAnn ? 'Publicado ao vivo' : 'Publicar aviso agora'}
                                </button>
                              </div>
                            )}

                            {/* 1-Click Live Stage Cue Action */}
                            {msg.response?.suggestedStageCue && activeThreadId && (
                              <div className="rounded-xl border border-white/[0.1] bg-[#101218] p-3.5 space-y-2.5 max-w-md">
                                <div className="flex items-center justify-between gap-2 text-xs font-semibold text-amber-300">
                                  <span className="inline-flex items-center gap-2">
                                    <Radio className="w-3.5 h-3.5 shrink-0" />
                                    <span>Telão ao vivo pronto</span>
                                  </span>
                                  <span className="font-mono-tabular text-[11px] font-normal text-zinc-400">
                                    {msg.response.suggestedStageCue.durationSec ?? 16}s
                                  </span>
                                </div>
                                <div className="space-y-1 text-xs">
                                  <p className="text-zinc-400">
                                    {msg.response.suggestedStageCue.badge}
                                  </p>
                                  <p className="font-display text-sm font-bold text-white">
                                    {msg.response.suggestedStageCue.title}
                                  </p>
                                  <p className="text-zinc-300 leading-relaxed">
                                    {msg.response.suggestedStageCue.subtitle}
                                  </p>
                                </div>
                                <button
                                  type="button"
                                  disabled={Boolean(msg.triggeredStageCue) || Boolean(busyAction)}
                                  onClick={() =>
                                    void handleTriggerStageCue(
                                      activeThreadId,
                                      msg.id,
                                      msg.response!.suggestedStageCue!,
                                    )
                                  }
                                  className="w-full min-h-[40px] rounded-lg bg-amber-400 hover:bg-amber-300 disabled:bg-emerald-500/15 disabled:text-emerald-300 text-zinc-950 text-xs font-bold transition-colors"
                                >
                                  {msg.triggeredStageCue
                                    ? 'Telão disparado ao vivo'
                                    : 'Disparar no telão agora'}
                                </button>
                              </div>
                            )}

                            {/* 1-Click Theme Creation Action */}
                            {msg.response?.suggestedTheme && activeThreadId && (
                              <div className="rounded-xl border border-white/[0.1] bg-[#101218] p-3.5 space-y-2.5 max-w-md">
                                <div className="flex items-center justify-between gap-2 text-xs font-semibold text-amber-300">
                                  <span className="inline-flex items-center gap-2">
                                    <Palette className="w-3.5 h-3.5 shrink-0" />
                                    <span>Tema criado</span>
                                  </span>
                                  <span className="text-[11px] font-normal text-zinc-400 capitalize">
                                    {msg.response.suggestedTheme.mode}
                                  </span>
                                </div>
                                <div
                                  className="rounded-lg border p-3 space-y-1"
                                  style={{
                                    backgroundColor: msg.response.suggestedTheme.bg,
                                    borderColor: msg.response.suggestedTheme.accent,
                                  }}
                                >
                                  <p
                                    className="font-display text-sm font-bold"
                                    style={{ color: msg.response.suggestedTheme.text }}
                                  >
                                    {msg.response.suggestedTheme.name}
                                  </p>
                                  <p
                                    className="text-[11px] opacity-80"
                                    style={{ color: msg.response.suggestedTheme.text }}
                                  >
                                    {msg.response.suggestedTheme.subtitle}
                                  </p>
                                  <div className="flex items-center gap-1.5 pt-1">
                                    {[
                                      msg.response.suggestedTheme.bg,
                                      msg.response.suggestedTheme.surface,
                                      msg.response.suggestedTheme.accent,
                                      msg.response.suggestedTheme.text,
                                    ].map((hex, i) => (
                                      <span
                                        key={i}
                                        className="w-4 h-4 rounded border border-white/20"
                                        style={{ backgroundColor: hex }}
                                      />
                                    ))}
                                  </div>
                                </div>
                                <div className="flex gap-2">
                                  <button
                                    type="button"
                                    disabled={Boolean(msg.appliedTheme) || Boolean(busyAction)}
                                    onClick={() =>
                                      void handleSaveSuggestedTheme(
                                        activeThreadId,
                                        msg.id,
                                        msg.response!.suggestedTheme!,
                                      )
                                    }
                                    className="flex-1 min-h-[40px] rounded-lg bg-amber-400 hover:bg-amber-300 disabled:bg-emerald-500/15 disabled:text-emerald-300 text-zinc-950 text-xs font-bold transition-colors"
                                  >
                                    {msg.appliedTheme ? 'Tema salvo' : 'Salvar tema no site'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => onNavigate('themes')}
                                    className="min-h-[40px] px-3 rounded-lg border border-white/[0.1] hover:border-white/[0.25] text-zinc-200 text-xs font-medium"
                                  >
                                    Estúdio
                                  </button>
                                </div>
                              </div>
                            )}

                            {/* 1-Click Live Chat Action */}
                            {msg.response?.suggestedChatAction && activeThreadId && (() => {
                              const ca = msg.response!.suggestedChatAction!;
                              const isClear = ca.action === 'clear';
                              const awaitingConfirm = isClear && confirmClearMsgId === msg.id;
                              const metaMap: Record<
                                AiSuggestedChatAction['action'],
                                { title: string; button: string; done: string }
                              > = {
                                close: { title: 'Fechar chat ao vivo', button: 'Fechar chat agora', done: 'Chat fechado' },
                                open: { title: 'Abrir chat ao vivo', button: 'Abrir chat agora', done: 'Chat aberto' },
                                lock: { title: 'Travar chat (somente leitura)', button: 'Travar chat agora', done: 'Chat travado' },
                                unlock: { title: 'Destravar chat ao vivo', button: 'Destravar chat agora', done: 'Chat destravado' },
                                clear: {
                                  title: 'Limpar mensagens do chat',
                                  button: awaitingConfirm ? 'Confirmar limpeza' : 'Limpar mensagens',
                                  done: 'Chat limpo',
                                },
                              };
                              const meta = metaMap[ca.action];
                              return (
                                <div className="rounded-xl border border-white/[0.1] bg-[#101218] p-3.5 space-y-2.5 max-w-md">
                                  <div className="flex items-center gap-2 text-xs font-semibold text-amber-300">
                                    {isClear ? (
                                      <Trash2 className="w-3.5 h-3.5 text-red-400 shrink-0" />
                                    ) : ca.action === 'close' ? (
                                      <MessageSquareOff className="w-3.5 h-3.5 shrink-0" />
                                    ) : ca.action === 'lock' ? (
                                      <Lock className="w-3.5 h-3.5 shrink-0" />
                                    ) : (
                                      <Unlock className="w-3.5 h-3.5 shrink-0" />
                                    )}
                                    <span>{meta.title}</span>
                                  </div>
                                  {ca.reason && (
                                    <p className="text-xs text-zinc-400 leading-relaxed">{ca.reason}</p>
                                  )}
                                  <div className="flex flex-wrap gap-2">
                                    <button
                                      type="button"
                                      disabled={Boolean(msg.appliedChatAction) || Boolean(busyAction)}
                                      onClick={() => void handleApplyChatAction(activeThreadId, msg.id, ca)}
                                      className={`flex-1 min-h-[40px] px-3 rounded-lg text-xs font-bold transition-colors disabled:bg-emerald-500/15 disabled:text-emerald-300 ${
                                        isClear
                                          ? awaitingConfirm
                                            ? 'bg-red-500 hover:bg-red-400 text-white'
                                            : 'border border-red-500/45 bg-red-500/15 hover:bg-red-500/25 text-red-200'
                                          : 'bg-amber-400 hover:bg-amber-300 text-zinc-950'
                                      }`}
                                    >
                                      {msg.appliedChatAction ? meta.done : meta.button}
                                    </button>
                                    {awaitingConfirm && !msg.appliedChatAction && (
                                      <button
                                        type="button"
                                        onClick={() => setConfirmClearMsgId(null)}
                                        className="min-h-[40px] px-3 rounded-lg border border-white/[0.1] text-zinc-300 hover:text-white text-xs"
                                      >
                                        Cancelar
                                      </button>
                                    )}
                                  </div>
                                </div>
                              );
                            })()}

                            {/* 1-Click Role Creation Action (Fixed exact schema field names) */}
                            {msg.response?.suggestedRole && activeThreadId && (() => {
                              const role = msg.response!.suggestedRole!;
                              const perms = role.permissions || {};
                              const permLabels = [
                                perms.canSendWhenLocked && 'Enviar travado',
                                perms.canBypassSlowMode && 'Sem modo lento',
                                perms.canDeleteMessages && 'Apagar msgs',
                                perms.canMuteUsers && 'Mutar usuários',
                                perms.highlightMessages && 'Destacar msgs',
                              ].filter(Boolean) as string[];
                              return (
                                <div className="rounded-xl border border-white/[0.1] bg-[#101218] p-3.5 space-y-2.5 max-w-md">
                                  <div className="flex items-center justify-between gap-2 text-xs font-semibold text-amber-300">
                                    <span className="inline-flex items-center gap-2">
                                      <Shield className="w-3.5 h-3.5 shrink-0" />
                                      <span>Cargo sugerido</span>
                                    </span>
                                    <span className="font-mono-tabular text-[11px] font-normal text-zinc-400">
                                      Prioridade {role.priority ?? 20}
                                    </span>
                                  </div>
                                  <div className="flex items-center justify-between gap-3 py-1">
                                    <div className="flex items-center gap-2 min-w-0">
                                      <span
                                        className="w-3 h-3 rounded-full shrink-0"
                                        style={{ backgroundColor: role.color }}
                                      />
                                      <span className="font-display text-sm font-bold text-white truncate">
                                        {role.name}
                                      </span>
                                    </div>
                                    <span
                                      className="font-mono-tabular text-[11px] font-semibold"
                                      style={{ color: role.color }}
                                    >
                                      {role.displayTag || role.name}
                                    </span>
                                  </div>
                                  <p className="text-[11px] text-zinc-400 leading-relaxed">
                                    {permLabels.length > 0
                                      ? permLabels.join(' · ')
                                      : 'Destaque visual no chat'}
                                  </p>
                                  <div className="flex gap-2">
                                    <button
                                      type="button"
                                      disabled={Boolean(msg.createdRole) || Boolean(busyAction)}
                                      onClick={() =>
                                        void handleCreateSuggestedRole(activeThreadId, msg.id, role)
                                      }
                                      className="flex-1 min-h-[40px] rounded-lg bg-amber-400 hover:bg-amber-300 disabled:bg-emerald-500/15 disabled:text-emerald-300 text-zinc-950 text-xs font-bold transition-colors"
                                    >
                                      {msg.createdRole ? 'Cargo criado' : 'Criar cargo agora'}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => onNavigate('community', 'roles')}
                                      className="min-h-[40px] px-3 rounded-lg border border-white/[0.1] hover:border-white/[0.25] text-zinc-200 text-xs font-medium"
                                    >
                                      Ver cargos
                                    </button>
                                  </div>
                                </div>
                              );
                            })()}

                            {/* 1-Click Tournament Automation Action */}
                            {msg.response?.suggestedTournamentAction &&
                              activeThreadId &&
                              (() => {
                                const act = msg.response!.suggestedTournamentAction!;
                                const title =
                                  act.action === 'auto_advance'
                                    ? 'Auto-completar fases do chaveamento'
                                    : act.action === 'sync_focus'
                                      ? 'Sincronizar fases e foco da Home'
                                      : 'Publicar votos do mata-mata (%)';
                                const cta =
                                  act.action === 'auto_advance'
                                    ? 'Completar agora'
                                    : act.action === 'sync_focus'
                                      ? 'Sincronizar agora'
                                      : 'Publicar agora (%)';
                                const doneText =
                                  act.action === 'publish_knockout'
                                    ? 'Publicado'
                                    : 'Concluído';
                                const navTarget =
                                  act.action === 'publish_knockout'
                                    ? (['voting', 'oitavas'] as const)
                                    : (['bracket', 'knockout'] as const);

                                return (
                                  <div className="rounded-xl border border-emerald-400/30 bg-[#0d1412] p-3.5 space-y-2.5 max-w-md">
                                    <div className="flex items-start gap-2.5">
                                      <span className="w-8 h-8 rounded-lg bg-emerald-400/15 border border-emerald-400/30 text-emerald-300 inline-flex items-center justify-center shrink-0">
                                        {act.action === 'publish_knockout' ? (
                                          <Eye className="w-4 h-4" />
                                        ) : (
                                          <Wand2 className="w-4 h-4" />
                                        )}
                                      </span>
                                      <div className="min-w-0">
                                        <p className="text-xs font-bold text-white">{title}</p>
                                        {act.reason && (
                                          <p className="text-[11px] text-zinc-300 leading-relaxed mt-0.5">
                                            {act.reason}
                                          </p>
                                        )}
                                      </div>
                                    </div>
                                    <div className="flex gap-2">
                                      <button
                                        type="button"
                                        disabled={
                                          Boolean(msg.appliedTournamentAction) ||
                                          Boolean(busyAction)
                                        }
                                        onClick={() =>
                                          void handleApplyTournamentAction(
                                            activeThreadId,
                                            msg.id,
                                            act,
                                          )
                                        }
                                        className="flex-1 min-h-[40px] rounded-lg bg-emerald-400 hover:bg-emerald-300 disabled:bg-emerald-500/15 disabled:text-emerald-300 text-zinc-950 text-xs font-bold transition-colors"
                                      >
                                        {msg.appliedTournamentAction ? doneText : cta}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => onNavigate(navTarget[0], navTarget[1])}
                                        className="min-h-[40px] px-3 rounded-lg border border-white/[0.1] hover:border-white/[0.25] text-zinc-200 text-xs font-medium"
                                      >
                                        Abrir aba
                                      </button>
                                    </div>
                                  </div>
                                );
                              })()}

                            {/* 1-Click Memory Save Action */}
                            {msg.response?.newMemory && activeThreadId && (
                              <div className="rounded-xl border border-white/[0.1] bg-[#101218] px-3.5 py-3 flex flex-wrap items-center justify-between gap-3 max-w-md">
                                <div className="flex items-start gap-2.5 min-w-0 flex-1">
                                  <Brain className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                                  <div className="min-w-0">
                                    <p className="text-[11px] font-medium text-amber-300">
                                      Salvar na memória
                                    </p>
                                    <p className="text-xs text-zinc-200 leading-relaxed">
                                      {msg.response.newMemory}
                                    </p>
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  disabled={Boolean(msg.savedMemory) || Boolean(busyAction)}
                                  onClick={() =>
                                    void handleSaveSuggestedMemory(
                                      activeThreadId,
                                      msg.id,
                                      msg.response!.newMemory!,
                                    )
                                  }
                                  className="min-h-[36px] px-3 rounded-lg bg-white hover:bg-zinc-200 disabled:bg-emerald-500/15 disabled:text-emerald-300 text-zinc-950 text-xs font-semibold shrink-0"
                                >
                                  {msg.savedMemory ? 'Salvo' : 'Memorizar'}
                                </button>
                              </div>
                            )}

                            {/* Quiet Message Actions */}
                            {!msg.isError && (
                              <div className="flex flex-wrap items-center gap-3 text-[12px] text-zinc-500 pt-0.5">
                                <button
                                  type="button"
                                  onClick={() => void handleCopyReply(msg.id, msg.text)}
                                  className="min-h-[32px] -ml-1.5 px-1.5 rounded-lg inline-flex items-center gap-1 hover:text-zinc-200 hover:bg-white/[0.05] transition-colors"
                                >
                                  {copiedId === msg.id ? (
                                    <>
                                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                                      <span className="text-emerald-300">Copiado</span>
                                    </>
                                  ) : (
                                    <>
                                      <Copy className="w-3.5 h-3.5" />
                                      <span>Copiar</span>
                                    </>
                                  )}
                                </button>
                                <button
                                  type="button"
                                  disabled={askingThreadId !== null}
                                  onClick={() => void handleRetryLast(msgIdx)}
                                  className="min-h-[32px] px-1.5 rounded-lg inline-flex items-center gap-1 hover:text-zinc-200 hover:bg-white/[0.05] transition-colors disabled:opacity-40"
                                >
                                  <RotateCcw className="w-3.5 h-3.5" />
                                  <span>Refazer</span>
                                </button>
                                {msg.response?.recommendedTab && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onNavigate(
                                        msg.response!.recommendedTab === 'knockout'
                                          ? 'bracket'
                                          : msg.response!.recommendedTab === 'feedback'
                                            ? 'community'
                                            : (msg.response!.recommendedTab as Parameters<AdminNavigateFn>[0]),
                                        msg.response!.recommendedSub ||
                                          (msg.response!.recommendedTab === 'feedback'
                                            ? 'feedback'
                                            : msg.response!.recommendedTab === 'knockout'
                                              ? 'knockout'
                                              : undefined),
                                      )
                                    }
                                    className="min-h-[32px] px-1.5 rounded-lg inline-flex items-center gap-1 text-amber-400 hover:text-amber-300 hover:bg-amber-400/10 font-medium transition-colors"
                                  >
                                    <span>Abrir aba</span>
                                    <ArrowUpRight className="w-3.5 h-3.5" />
                                  </button>
                                )}
                                <span className="font-mono-tabular tabular-nums text-[11px] text-zinc-600 ml-auto">
                                  {msg.timestamp}
                                  {typeof msg.response?.elapsedMs === 'number'
                                    ? ` · ${(msg.response.elapsedMs / 1000).toFixed(1)}s`
                                    : ''}
                                </span>
                              </div>
                            )}

                            {/* Discreet Follow-up Suggestions */}
                            {msg.response?.followUps &&
                              msg.response.followUps.length > 0 &&
                              !asking &&
                              msg.id === messages[messages.length - 1]?.id && (
                                <div className="flex flex-wrap gap-2 pt-1">
                                  {msg.response.followUps.map((fu) => (
                                    <button
                                      key={fu}
                                      type="button"
                                      onClick={() => void handleAsk(fu)}
                                      className="min-h-[36px] px-3 rounded-xl border border-white/[0.08] hover:border-white/[0.2] hover:bg-white/[0.04] text-xs text-zinc-300 hover:text-white transition-colors text-left"
                                    >
                                      {fu}
                                    </button>
                                  ))}
                                </div>
                              )}
                          </div>
                        </motion.div>
                      );
                    })}

                    <AnimatePresence>
                      {asking && <KromaThinkingIndicator mode={aiMode} />}
                    </AnimatePresence>

                    <div className="h-4" />
                  </motion.div>
                )}
                </AnimatePresence>
              </div>
            </div>

            {/* Smart Floating Scroll-to-Bottom Button */}
            <AnimatePresence>
              {showScrollBottom && (
                <motion.button
                  type="button"
                  initial={{ opacity: 0, y: 8, scale: 0.92 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 8, scale: 0.92 }}
                  transition={{ duration: 0.14 }}
                  onClick={() => scrollToBottom(true)}
                  aria-label="Ir para o final da conversa"
                  className="absolute right-4 sm:right-6 bottom-[106px] z-20 w-10 h-10 rounded-full border border-white/[0.12] bg-[#14171f]/95 text-zinc-200 hover:text-white shadow-lg inline-flex items-center justify-center backdrop-blur-md"
                >
                  <ArrowDown className="w-4 h-4" />
                </motion.button>
              )}
            </AnimatePresence>

            {/* Fixed Bottom Composer (Keyboard & Safe-Area Aware) */}
            <div className="shrink-0 px-3 sm:px-6 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] bg-gradient-to-t from-[#090a0d] via-[#090a0d] to-transparent">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleAsk(promptInput);
                }}
                className="max-w-[760px] mx-auto rounded-2xl border border-white/[0.11] bg-[#13151c] focus-within:border-white/[0.24] transition-colors shadow-[0_8px_30px_-16px_rgba(0,0,0,0.85)]"
              >
                <div className="flex items-end gap-2 px-3 sm:px-4 py-2">
                  <textarea
                    ref={textareaRef}
                    rows={1}
                    value={promptInput}
                    onChange={(e) => setPromptInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                        e.preventDefault();
                        void handleAsk(promptInput);
                      }
                    }}
                    placeholder="Pergunte à Kroma…"
                    className="flex-1 min-w-0 bg-transparent text-[15px] sm:text-[14.5px] leading-[1.5] text-white placeholder:text-zinc-500 resize-none focus:outline-none py-1.5 max-h-[160px] overflow-y-auto"
                  />

                  <div className="flex items-center gap-1.5 pb-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setAiMode(aiMode === 'fast' ? 'deep' : 'fast')}
                      title={aiMode === 'deep' ? 'Modo Análise' : 'Modo Rápida'}
                      aria-label="Alternar modo de resposta"
                      className="sm:hidden min-w-[38px] min-h-[38px] rounded-xl text-zinc-400 hover:text-amber-300 inline-flex items-center justify-center transition-colors"
                    >
                      <Zap className={`w-4 h-4 ${aiMode === 'deep' ? 'text-amber-400' : ''}`} />
                    </button>

                    <AnimatePresence mode="popLayout" initial={false}>
                      {asking ? (
                        <motion.button
                          key="stop-btn"
                          type="button"
                          initial={{ scale: 0.78, opacity: 0 }}
                          animate={{ scale: 1, opacity: 1 }}
                          exit={{ scale: 0.78, opacity: 0 }}
                          whileTap={{ scale: 0.9 }}
                          transition={{ duration: 0.16, ease: SILKY_EASE }}
                          onClick={handleStopAsk}
                          aria-label="Interromper resposta"
                          title="Interromper resposta"
                          className="w-10 h-10 sm:w-9 sm:h-9 rounded-xl bg-white text-zinc-950 hover:bg-zinc-200 inline-flex items-center justify-center transition-colors shrink-0"
                        >
                          <Square className="w-3.5 h-3.5 fill-current" />
                        </motion.button>
                      ) : (
                        <motion.button
                          key="send-btn"
                          type="submit"
                          initial={{ scale: 0.78, opacity: 0 }}
                          animate={{ scale: 1, opacity: 1 }}
                          exit={{ scale: 0.78, opacity: 0 }}
                          whileTap={{ scale: 0.9 }}
                          transition={{ duration: 0.16, ease: SILKY_EASE }}
                          disabled={!promptInput.trim() || askingThreadId !== null}
                          aria-label="Enviar mensagem"
                          title="Enviar mensagem"
                          className="w-10 h-10 sm:w-9 sm:h-9 rounded-xl bg-amber-400 hover:bg-amber-300 disabled:bg-white/[0.08] disabled:text-zinc-600 text-zinc-950 inline-flex items-center justify-center transition-colors shrink-0"
                        >
                          <ArrowUp className="w-4.5 h-4.5 stroke-[2.25]" />
                        </motion.button>
                      )}
                    </AnimatePresence>
                  </div>
                </div>
              </form>
              <p className="hidden sm:block text-center text-[11px] text-zinc-600 mt-1.5">
                Enter envia · Shift + Enter quebra linha · Confira decisões críticas antes de publicar
              </p>
            </div>
          </>
        )}
      </div>
    </div>
    </MotionConfig>
  );
}
