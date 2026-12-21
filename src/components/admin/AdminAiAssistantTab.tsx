import {
  AlertTriangle,
  ArrowUp,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Copy,
  History,
  Megaphone,
  MessageSquare,
  PanelLeft,
  Plus,
  RefreshCw,
  ShieldAlert,
  Sliders,
  Square,
  Trash2,
  VolumeX,
  X,
  Zap,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import {
  askAdminAiAssistant,
  fetchAdminAiQueue,
  fetchAdminAiStatus,
  resolveAdminAiQueue,
} from '../../services/adminApiClient';
import { createLiveAnnouncement } from '../../services/communityService';
import type {
  AiAssistResponse,
  AiConfigPatch,
  AiSuggestedAnnouncement,
  ChampionshipConfig,
  ChatModerationQueueItem,
} from '../../types/championship';
import type { AdminActionRunner, AdminNavigateFn } from './adminUtils';

interface AdminAiAssistantTabProps {
  configDraft: ChampionshipConfig;
  setConfigDraft: React.Dispatch<React.SetStateAction<ChampionshipConfig>>;
  busyAction: string | null;
  runAction: AdminActionRunner;
  onNavigate: AdminNavigateFn;
  onPendingCountChange?: (count: number) => void;
}

interface ChatEntry {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  response?: AiAssistResponse;
  appliedPatch?: boolean;
  publishedAnn?: boolean;
  isError?: boolean;
  timestamp: string;
}

interface KromaThread {
  id: string;
  title: string;
  updatedAt: number;
  messages: ChatEntry[];
}

const THREADS_STORAGE_KEY = 'campjp_kroma_threads_v2';
const MAX_SAVED_THREADS = 18;

const STARTER_CARDS = [
  {
    title: 'Resumo dos grupos',
    subtitle: 'Líderes, votos totais e disputas mais acirradas agora',
    prompt: 'Mostre um resumo organizado de todos os grupos, votos e quem lidera cada um.',
  },
  {
    title: 'Placar do mata-mata',
    subtitle: 'Confrontos abertos, vencedores e situação das chaves',
    prompt: 'Quais duelos do mata-mata estão abertos e qual o placar real agora?',
  },
  {
    title: 'Auditoria de pendências',
    subtitle: 'Inscrições, vídeos faltando, feedbacks e moderação',
    prompt: 'Liste inscrições pendentes, vídeos faltando, feedbacks não lidos e fila de moderação.',
  },
  {
    title: 'Escrever aviso ao vivo',
    subtitle: 'Gere um comunicado oficial pronto para publicar',
    prompt: 'Escreva um anúncio oficial avisando que a votação do Mata-Mata está aberta!',
  },
];

const PATCH_LABELS: Record<keyof AiConfigPatch, string> = {
  championshipName: 'Nome do campeonato',
  edition: 'Edição',
  minWatchSecondsBeforeVote: 'Espera antes de votar (s)',
  liveChatOpen: 'Chat aberto',
  liveChatLocked: 'Chat somente leitura',
  liveChatSlowModeSeconds: 'Modo lento (s)',
  maintenanceMode: 'Modo manutenção',
  maintenanceMessage: 'Aviso de manutenção',
  countdownLabel: 'Texto do cronômetro',
  registrationOpen: 'Inscrições abertas',
  showPartnersCorner: 'Mostrar parceiros',
  customFooterNote: 'Nota do rodapé',
};

function formatPatchValue(val: unknown): string {
  if (typeof val === 'boolean') return val ? 'Ativado' : 'Desativado';
  return String(val);
}

function nowTimeLabel(): string {
  return new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}

function makeThreadTitle(text: string): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return 'Nova conversa';
  return clean.length > 42 ? `${clean.slice(0, 42).trim()}…` : clean;
}

function loadSavedThreads(): KromaThread[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(THREADS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (t): t is KromaThread =>
          Boolean(t) &&
          typeof t === 'object' &&
          typeof (t as KromaThread).id === 'string' &&
          typeof (t as KromaThread).title === 'string' &&
          Array.isArray((t as KromaThread).messages),
      )
      .slice(0, MAX_SAVED_THREADS);
  } catch {
    return [];
  }
}

function persistThreads(threads: KromaThread[]) {
  try {
    window.localStorage.setItem(
      THREADS_STORAGE_KEY,
      JSON.stringify(threads.slice(0, MAX_SAVED_THREADS)),
    );
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Brand-new Kroma signature emblem: sculpted 4-point aperture star
 * inspired by precision editing lenses and warm golden spectrum light.
 */
export function KromaMark({
  size = 28,
  spinning = false,
  className = '',
}: {
  size?: number;
  spinning?: boolean;
  className?: string;
}) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const gradId = `kroma-grad-${uid}`;
  const coreId = `kroma-core-${uid}`;

  return (
    <span
      style={{ width: size, height: size }}
      className={`relative inline-flex items-center justify-center shrink-0 select-none ${className}`}
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 40 40"
        className={`w-full h-full ${spinning ? 'animate-[spin_5s_linear_infinite]' : ''}`}
        fill="none"
      >
        <defs>
          <linearGradient id={gradId} x1="4" y1="4" x2="36" y2="36" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#fef08a" />
            <stop offset="48%" stopColor="#f59e0b" />
            <stop offset="100%" stopColor="#ea580c" />
          </linearGradient>
          <radialGradient id={coreId} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.95" />
            <stop offset="55%" stopColor="#fef08a" stopOpacity="0.35" />
            <stop offset="100%" stopColor="#f59e0b" stopOpacity="0" />
          </radialGradient>
        </defs>
        {/* Outer precision diamond halo */}
        <path
          d="M20 2C20 12.2 27.8 20 38 20C27.8 20 20 27.8 20 38C20 27.8 12.2 20 2 20C12.2 20 20 12.2 20 2Z"
          fill={`url(#${gradId})`}
        />
        {/* Secondary subtle offset blade for dimensional depth */}
        <path
          d="M20 9.5C21.2 15.6 24.4 18.8 30.5 20C24.4 21.2 21.2 24.4 20 30.5C18.8 24.4 15.6 21.2 9.5 20C15.6 18.8 18.8 15.6 20 9.5Z"
          fill={`url(#${coreId})`}
        />
        <circle cx="20" cy="20" r="2.2" fill="#09090d" opacity="0.22" />
        <circle cx="20" cy="20" r="1.4" fill="#fffbeb" />
      </svg>
    </span>
  );
}

function renderInlineFormatting(text: string): React.ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((chunk, idx) => {
    if (chunk.startsWith('**') && chunk.endsWith('**')) {
      return (
        <strong key={idx} className="font-semibold text-white">
          {chunk.slice(2, -2)}
        </strong>
      );
    }
    if (chunk.startsWith('`') && chunk.endsWith('`')) {
      return (
        <code
          key={idx}
          className="px-1.5 py-0.5 rounded-md bg-zinc-800/90 border border-zinc-700/70 font-mono-tabular text-[12px] text-amber-200"
        >
          {chunk.slice(1, -1)}
        </code>
      );
    }
    return <span key={idx}>{chunk}</span>;
  });
}

function KromaFormattedText({ text }: { text: string }) {
  const lines = text.split('\n');
  const blocks: React.ReactNode[] = [];
  let listItems: Array<{ marker: string; content: string }> = [];

  const flushList = (keyPrefix: string) => {
    if (listItems.length === 0) return;
    blocks.push(
      <ul key={`${keyPrefix}-ul`} className="space-y-2 pl-1">
        {listItems.map((item, i) => (
          <li key={i} className="flex items-start gap-2.5 text-[14px] leading-[1.65] text-zinc-200">
            {item.marker ? (
              <span className="font-mono-tabular text-xs font-semibold text-amber-400 mt-1 shrink-0 min-w-[1.2rem]">
                {item.marker}
              </span>
            ) : (
              <span className="mt-2.5 w-1.5 h-1.5 rounded-full bg-amber-400/80 shrink-0" />
            )}
            <span className="min-w-0 flex-1">{renderInlineFormatting(item.content)}</span>
          </li>
        ))}
      </ul>,
    );
    listItems = [];
  };

  lines.forEach((rawLine, idx) => {
    const line = rawLine.trim();
    if (!line) {
      flushList(`gap-${idx}`);
      return;
    }
    if (/^-{3,}$/.test(line)) {
      flushList(`hr-${idx}`);
      blocks.push(<hr key={`hr-${idx}`} className="border-zinc-800/80 my-3" />);
      return;
    }
    if (line.startsWith('### ') || line.startsWith('## ') || line.startsWith('# ')) {
      flushList(`hdr-${idx}`);
      const title = line.replace(/^#{1,3}\s+/, '');
      blocks.push(
        <h4
          key={`h-${idx}`}
          className="font-display text-[15px] font-bold text-white pt-2 first:pt-0 tracking-[-0.01em]"
        >
          {renderInlineFormatting(title)}
        </h4>,
      );
      return;
    }
    const bulletMatch = line.match(/^[•\-*]\s+(.*)$/);
    if (bulletMatch) {
      listItems.push({ marker: '', content: bulletMatch[1] });
      return;
    }
    const numberedMatch = line.match(/^(\d+\.)\s+(.*)$/);
    if (numberedMatch) {
      listItems.push({ marker: numberedMatch[1], content: numberedMatch[2] });
      return;
    }
    flushList(`p-${idx}`);
    blocks.push(
      <p key={`p-${idx}`} className="text-[14px] leading-[1.7] text-zinc-200">
        {renderInlineFormatting(line)}
      </p>,
    );
  });

  flushList('end');
  return <div className="space-y-3">{blocks}</div>;
}

const THINKING_STAGES = [
  'Consultando o campeonato ao vivo…',
  'Comparando placares e pendências…',
  'Organizando resposta clara…',
];

function KromaThinkingState({ mode }: { mode: 'fast' | 'deep' }) {
  const [stageIdx, setStageIdx] = useState(0);

  useEffect(() => {
    const id = window.setInterval(() => {
      setStageIdx((prev) => Math.min(prev + 1, THINKING_STAGES.length - 1));
    }, mode === 'deep' ? 2200 : 1200);
    return () => window.clearInterval(id);
  }, [mode]);

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -4 }}
      transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
      className="flex items-start gap-3.5 sm:gap-4"
    >
      <div className="relative pt-0.5 shrink-0">
        <motion.span
          aria-hidden="true"
          animate={{ scale: [0.95, 1.45, 0.95], opacity: [0.22, 0.5, 0.22] }}
          transition={{ duration: 1.8, repeat: Infinity, ease: 'easeInOut' }}
          className="absolute inset-0 rounded-full bg-amber-400/25 pointer-events-none"
        />
        <KromaMark size={26} spinning />
      </div>

      <div className="flex-1 min-w-0 space-y-2.5 pt-0.5">
        <div className="flex items-center gap-2 text-xs font-medium text-amber-200/90">
          <AnimatePresence mode="wait">
            <motion.span
              key={stageIdx}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.16 }}
            >
              {THINKING_STAGES[stageIdx]}
            </motion.span>
          </AnimatePresence>
        </div>

        {/* Compositor-friendly shimmer bars */}
        <div className="space-y-2 max-w-md" aria-hidden="true">
          {[92, 74, 52].map((w, i) => (
            <div
              key={i}
              style={{ width: `${w}%` }}
              className="h-2.5 rounded-full bg-zinc-800/80 overflow-hidden relative"
            >
              <motion.span
                initial={{ x: '-100%' }}
                animate={{ x: '200%' }}
                transition={{
                  duration: 1.4,
                  repeat: Infinity,
                  delay: i * 0.14,
                  ease: 'easeInOut',
                }}
                className="absolute inset-y-0 w-1/2 bg-gradient-to-r from-transparent via-amber-400/25 to-transparent"
              />
            </div>
          ))}
        </div>
      </div>
    </motion.div>
  );
}

function KromaAnimatedReply({
  text,
  shouldAnimate,
  onRevealComplete,
}: {
  text: string;
  shouldAnimate: boolean;
  onRevealComplete?: () => void;
}) {
  const [visibleLen, setVisibleLen] = useState(shouldAnimate ? 0 : text.length);

  useEffect(() => {
    if (!shouldAnimate) {
      setVisibleLen(text.length);
      return;
    }
    setVisibleLen(0);
    const step = Math.max(8, Math.ceil(text.length / 42));
    const timer = window.setInterval(() => {
      setVisibleLen((prev) => {
        const next = prev + step;
        if (next >= text.length) {
          window.clearInterval(timer);
          onRevealComplete?.();
          return text.length;
        }
        return next;
      });
    }, 20);
    return () => window.clearInterval(timer);
  }, [text, shouldAnimate, onRevealComplete]);

  const isStreaming = visibleLen < text.length;
  const shown = isStreaming ? text.slice(0, visibleLen) : text;

  return (
    <div
      onClick={() => {
        if (isStreaming) {
          setVisibleLen(text.length);
          onRevealComplete?.();
        }
      }}
      title={isStreaming ? 'Clique para mostrar tudo agora' : undefined}
      className={isStreaming ? 'cursor-pointer' : undefined}
    >
      <KromaFormattedText text={shown} />
      {isStreaming && (
        <span
          aria-hidden="true"
          className="inline-block w-2 h-4 ml-1 align-middle bg-amber-400 rounded-[2px] animate-pulse"
        />
      )}
    </div>
  );
}

export function AdminAiAssistantTab({
  setConfigDraft,
  busyAction,
  runAction,
  onNavigate,
  onPendingCountChange,
}: AdminAiAssistantTabProps) {
  const [aiConfigured, setAiConfigured] = useState<boolean | null>(null);
  const [queueItems, setQueueItems] = useState<ChatModerationQueueItem[]>([]);
  const [pendingCount, setPendingCount] = useState(0);
  const [panelView, setPanelView] = useState<'chat' | 'queue'>('chat');
  const [queueFilter, setQueueFilter] = useState<'pending' | 'all'>('pending');
  const [loadingQueue, setLoadingQueue] = useState(false);

  const [threads, setThreads] = useState<KromaThread[]>(() => loadSavedThreads());
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileHistoryOpen, setMobileHistoryOpen] = useState(false);

  const [promptInput, setPromptInput] = useState('');
  const [aiMode, setAiMode] = useState<'fast' | 'deep'>('fast');
  const [asking, setAsking] = useState(false);
  const [animatingMsgId, setAnimatingMsgId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const activeThread = activeThreadId ? threads.find((t) => t.id === activeThreadId) || null : null;
  const messages = activeThread ? activeThread.messages : [];

  useEffect(() => {
    persistThreads(threads);
  }, [threads]);

  useEffect(() => {
    if (messages.length === 0 && !asking) return;
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, asking]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 152)}px`;
  }, [promptInput]);

  const loadAiData = useCallback(async () => {
    setLoadingQueue(true);
    try {
      const [status, queue] = await Promise.all([fetchAdminAiStatus(), fetchAdminAiQueue()]);
      setAiConfigured(status.configured);
      setQueueItems(queue.items);
      setPendingCount(queue.pendingCount);
      onPendingCountChange?.(queue.pendingCount);
    } catch {
      setAiConfigured(false);
    } finally {
      setLoadingQueue(false);
    }
  }, [onPendingCountChange]);

  useEffect(() => {
    void loadAiData();
  }, [loadAiData]);

  const handleNewChat = () => {
    setActiveThreadId(null);
    setPanelView('chat');
    setMobileHistoryOpen(false);
    window.setTimeout(() => textareaRef.current?.focus(), 60);
  };

  const handleDeleteThread = (threadId: string) => {
    setThreads((prev) => prev.filter((t) => t.id !== threadId));
    if (activeThreadId === threadId) {
      setActiveThreadId(null);
    }
  };

  const handleCopyReply = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  const updateMessageInThread = (
    threadId: string,
    entryId: string,
    updater: (m: ChatEntry) => ChatEntry,
  ) => {
    setThreads((prev) =>
      prev.map((t) =>
        t.id === threadId
          ? { ...t, messages: t.messages.map((m) => (m.id === entryId ? updater(m) : m)) }
          : t,
      ),
    );
  };

  const handleStopAsk = () => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setAsking(false);
  };

  const handleAsk = async (rawText?: string) => {
    const prompt = (rawText ?? promptInput).trim();
    if (!prompt || asking) return;

    setPanelView('chat');
    setMobileHistoryOpen(false);
    setPromptInput('');

    const priorMessages = activeThread ? activeThread.messages : [];
    const historyPayload = priorMessages
      .filter((m) => !m.isError)
      .slice(-6)
      .map((m) => ({
        role: m.role,
        text: m.text.slice(0, 500),
      }));

    const userMsg: ChatEntry = {
      id: `u_${Date.now()}`,
      role: 'user',
      text: prompt,
      timestamp: nowTimeLabel(),
    };

    let targetThreadId = activeThreadId;
    if (!targetThreadId || !threads.some((t) => t.id === targetThreadId)) {
      targetThreadId = `kr_${Date.now()}`;
      const newThread: KromaThread = {
        id: targetThreadId,
        title: makeThreadTitle(prompt),
        updatedAt: Date.now(),
        messages: [userMsg],
      };
      setThreads((prev) => [newThread, ...prev].slice(0, MAX_SAVED_THREADS));
      setActiveThreadId(targetThreadId);
    } else {
      const tid = targetThreadId;
      setThreads((prev) => {
        const updated = prev.map((t) =>
          t.id === tid ? { ...t, updatedAt: Date.now(), messages: [...t.messages, userMsg] } : t,
        );
        return updated.sort((a, b) => b.updatedAt - a.updatedAt);
      });
    }

    const controller = new AbortController();
    abortControllerRef.current = controller;
    setAsking(true);
    const tid = targetThreadId;
    try {
      const res = await askAdminAiAssistant(prompt, {
        history: historyPayload,
        mode: aiMode,
        signal: controller.signal,
      });
      const replyId = `a_${Date.now()}`;
      const replyEntry: ChatEntry = {
        id: replyId,
        role: 'assistant',
        text: res.reply,
        response: res,
        timestamp: nowTimeLabel(),
      };
      setAnimatingMsgId(replyId);
      setThreads((prev) =>
        prev.map((t) =>
          t.id === tid ? { ...t, updatedAt: Date.now(), messages: [...t.messages, replyEntry] } : t,
        ),
      );
    } catch (err) {
      if (controller.signal.aborted) {
        return;
      }
      const errEntry: ChatEntry = {
        id: `e_${Date.now()}`,
        role: 'assistant',
        text: err instanceof Error ? err.message : 'Não consegui consultar a Kroma agora.',
        isError: true,
        timestamp: nowTimeLabel(),
      };
      setThreads((prev) =>
        prev.map((t) =>
          t.id === tid ? { ...t, updatedAt: Date.now(), messages: [...t.messages, errEntry] } : t,
        ),
      );
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      setAsking(false);
    }
  };

  const handleApplyPatch = async (threadId: string, entryId: string, patch: AiConfigPatch) => {
    await runAction(
      `ai-patch-${entryId}`,
      async () => {
        setConfigDraft((prev) => ({
          ...prev,
          ...patch,
          updatedAt: new Date().toISOString(),
        }));
      },
      'Ajuste sugerido pela Kroma aplicado ao rascunho!',
    );
    updateMessageInThread(threadId, entryId, (m) => ({ ...m, appliedPatch: true }));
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
          authorName: 'JP Edits (@JPEdits00)',
        });
      },
      'Aviso criado pela Kroma publicado ao vivo!',
    );
    if (ok) {
      updateMessageInThread(threadId, entryId, (m) => ({ ...m, publishedAnn: true }));
    }
  };

  const handleResolveQueue = async (
    item: ChatModerationQueueItem,
    decision: 'approve' | 'reject' | 'mute',
    durationMinutes?: number,
  ) => {
    const label =
      decision === 'approve'
        ? `Mensagem de ${item.channelName} liberada no chat!`
        : decision === 'mute'
          ? `${item.channelName} mutado (${durationMinutes ? `${durationMinutes}m` : 'permanente'}).`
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

  const renderSidebarContent = (compactMobile = false) => (
    <div className="flex flex-col h-full">
      <div className="p-3 space-y-2 border-b border-zinc-800/70">
        {compactMobile && (
          <div className="flex items-center justify-between px-1 pb-1">
            <div className="flex items-center gap-2">
              <KromaMark size={22} />
              <span className="font-display text-sm font-bold text-white">Kroma</span>
            </div>
            <button
              type="button"
              onClick={() => setMobileHistoryOpen(false)}
              aria-label="Fechar conversas"
              className="w-8 h-8 rounded-lg hover:bg-zinc-800 text-zinc-400 hover:text-white inline-flex items-center justify-center"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        <button
          type="button"
          onClick={handleNewChat}
          className="w-full min-h-[40px] px-3 rounded-xl border border-zinc-700/80 bg-[#14141b] hover:bg-[#1a1a24] hover:border-amber-400/50 text-xs font-semibold text-white inline-flex items-center justify-between transition-colors"
        >
          <span className="inline-flex items-center gap-2">
            <Plus className="w-3.5 h-3.5 text-amber-400" />
            <span>Nova conversa</span>
          </span>
        </button>

        <button
          type="button"
          onClick={() => {
            setPanelView('queue');
            setMobileHistoryOpen(false);
          }}
          className={`w-full min-h-[38px] px-3 rounded-xl text-xs font-medium inline-flex items-center justify-between transition-colors ${
            panelView === 'queue'
              ? 'bg-amber-400/15 text-amber-200 border border-amber-400/40'
              : 'text-zinc-300 hover:bg-zinc-900 border border-transparent'
          }`}
        >
          <span className="inline-flex items-center gap-2">
            <ShieldAlert className="w-3.5 h-3.5 text-amber-400" />
            <span>Fila de retenção</span>
          </span>
          <span
            className={`font-mono-tabular text-[11px] font-semibold ${
              pendingCount > 0 ? 'text-amber-300' : 'text-zinc-500'
            }`}
          >
            {pendingCount}
          </span>
        </button>
      </div>

      <div className="flex-1 overflow-y-auto overscroll-contain p-2.5 space-y-1">
        <p className="px-2 pt-1 pb-1.5 text-[11px] font-medium text-zinc-500">Recentes</p>
        {threads.length === 0 ? (
          <p className="px-2 py-4 text-xs text-zinc-600 leading-relaxed">
            Suas conversas com a Kroma ficam salvas aqui para revisar ou mostrar em live.
          </p>
        ) : (
          threads.map((t) => {
            const active = panelView === 'chat' && activeThreadId === t.id;
            return (
              <div
                key={t.id}
                className={`group flex items-center gap-1 rounded-xl px-2.5 py-2 transition-colors ${
                  active ? 'bg-zinc-800/80 text-white' : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    setActiveThreadId(t.id);
                    setPanelView('chat');
                    setMobileHistoryOpen(false);
                  }}
                  className="flex-1 min-w-0 flex items-center gap-2 text-left text-xs"
                >
                  <MessageSquare className="w-3.5 h-3.5 shrink-0 opacity-60" />
                  <span className="truncate">{t.title}</span>
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleDeleteThread(t.id);
                  }}
                  aria-label={`Remover conversa ${t.title}`}
                  className="opacity-60 sm:opacity-0 sm:group-hover:opacity-100 p-1 rounded hover:bg-zinc-700/70 hover:text-red-300 transition-opacity shrink-0"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            );
          })
        )}
      </div>

      <div className="p-3 border-t border-zinc-800/70 flex items-center justify-between gap-2 text-[11px] text-zinc-500">
        <span className="truncate">
          {aiConfigured === null
            ? 'Conectando…'
            : aiConfigured
              ? 'Leitura ao vivo'
              : 'Chave pendente'}
        </span>
        <button
          type="button"
          disabled={loadingQueue}
          onClick={() => void loadAiData()}
          title="Sincronizar dados do torneio"
          aria-label="Sincronizar dados"
          className="p-1.5 rounded-lg hover:bg-zinc-800 text-zinc-400 hover:text-white transition-colors"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loadingQueue ? 'animate-spin' : ''}`} />
        </button>
      </div>
    </div>
  );

  return (
    <div className="rounded-2xl border border-zinc-800/90 bg-[#09090d] overflow-hidden flex h-[calc(100dvh-13rem)] min-h-[580px] max-h-[820px] relative shadow-[0_24px_60px_-28px_rgba(0,0,0,0.9)]">
      {/* Desktop Left Sidebar (Gemini/ChatGPT Workspace Rail) */}
      {sidebarOpen && (
        <aside className="hidden lg:flex w-[248px] shrink-0 flex-col bg-[#0c0c11] border-r border-zinc-800/75">
          {renderSidebarContent(false)}
        </aside>
      )}

      {/* Mobile Slide-Over Conversations Drawer */}
      <AnimatePresence>
        {mobileHistoryOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.14 }}
            onClick={(e) => {
              if (e.target === e.currentTarget) setMobileHistoryOpen(false);
            }}
            className="lg:hidden absolute inset-0 z-30 bg-black/75 flex"
          >
            <motion.aside
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ type: 'spring', stiffness: 420, damping: 36 }}
              className="w-[264px] max-w-[82%] h-full bg-[#0c0c11] border-r border-zinc-800 shadow-2xl"
            >
              {renderSidebarContent(true)}
            </motion.aside>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main Conversational Stage */}
      <div className="flex-1 min-w-0 flex flex-col bg-[#09090d]">
        {/* Minimal Workspace Top Bar */}
        <header className="h-[54px] shrink-0 px-3 sm:px-5 border-b border-zinc-800/60 flex items-center justify-between gap-2 bg-[#09090d]">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen((v) => !v)}
              aria-label="Alternar barra lateral"
              className="hidden lg:inline-flex w-9 h-9 rounded-lg hover:bg-zinc-900 text-zinc-400 hover:text-white items-center justify-center transition-colors shrink-0"
            >
              <PanelLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setMobileHistoryOpen(true)}
              aria-label="Abrir conversas recentes"
              className="lg:hidden inline-flex w-9 h-9 rounded-lg hover:bg-zinc-900 text-zinc-300 items-center justify-center transition-colors shrink-0"
            >
              <History className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2 min-w-0">
              <KromaMark size={24} />
              <span className="font-display text-sm font-bold text-white tracking-tight whitespace-nowrap">
                Kroma
              </span>
              <span className="hidden sm:inline text-xs text-zinc-500 truncate">
                {panelView === 'queue'
                  ? '· Retenções do chat'
                  : activeThread
                    ? `· ${activeThread.title}`
                    : '· IA do CAMP JP'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setPanelView(panelView === 'queue' ? 'chat' : 'queue')}
              className={`min-h-[34px] px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                panelView === 'queue'
                  ? 'bg-amber-400 text-zinc-950 font-semibold'
                  : 'text-zinc-300 hover:bg-zinc-900 border border-zinc-800'
              }`}
            >
              <ShieldAlert className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Retenções</span>
              <span className="font-mono-tabular">{pendingCount}</span>
            </button>

            <button
              type="button"
              onClick={handleNewChat}
              title="Nova conversa"
              aria-label="Nova conversa"
              className="lg:hidden w-9 h-9 rounded-lg border border-zinc-800 hover:border-zinc-600 text-zinc-200 inline-flex items-center justify-center transition-colors"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>
        </header>

        {panelView === 'queue' ? (
          /* Clean Moderation Queue Canvas */
          <div className="flex-1 overflow-y-auto overscroll-contain px-4 sm:px-8 py-6">
            <div className="max-w-[780px] mx-auto space-y-5">
              <div className="flex flex-wrap items-end justify-between gap-3 border-b border-zinc-800/80 pb-4">
                <div>
                  <h3 className="font-display text-lg font-bold text-white">
                    Mensagens retidas pela Kroma
                  </h3>
                  <p className="text-xs text-zinc-400 mt-0.5">
                    Avalie mensagens suspeitas antes que apareçam no chat público.
                  </p>
                </div>
                <div className="inline-flex items-center p-1 rounded-xl border border-zinc-800 bg-[#0d0d13] text-xs">
                  <button
                    type="button"
                    onClick={() => setQueueFilter('pending')}
                    className={`min-h-[32px] px-3 rounded-lg font-semibold transition-colors ${
                      queueFilter === 'pending'
                        ? 'bg-amber-400 text-zinc-950'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    Pendentes ({pendingCount})
                  </button>
                  <button
                    type="button"
                    onClick={() => setQueueFilter('all')}
                    className={`min-h-[32px] px-3 rounded-lg font-semibold transition-colors ${
                      queueFilter === 'all'
                        ? 'bg-zinc-100 text-zinc-950'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    Histórico ({queueItems.length})
                  </button>
                </div>
              </div>

              {visibleQueue.length === 0 ? (
                <div className="py-16 text-center space-y-2.5">
                  <CheckCircle2 className="w-9 h-9 text-emerald-400/80 mx-auto" />
                  <p className="text-sm font-semibold text-white">
                    {queueFilter === 'pending' ? 'Tudo limpo por aqui!' : 'Nenhum registro ainda.'}
                  </p>
                  <p className="text-xs text-zinc-400 max-w-sm mx-auto leading-relaxed">
                    Quando a Kroma segurar alguma mensagem suspeita do chat ao vivo, ela aparece
                    aqui para você liberar, descartar ou silenciar.
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  {visibleQueue.map((item) => {
                    const riskText =
                      item.aiRisk === 'high'
                        ? 'Risco alto'
                        : item.aiRisk === 'low'
                          ? 'Risco baixo'
                          : 'Risco médio';
                    const riskColor =
                      item.aiRisk === 'high'
                        ? 'text-red-400'
                        : item.aiRisk === 'medium'
                          ? 'text-amber-400'
                          : 'text-zinc-400';
                    const statusLabel =
                      item.status === 'approved'
                        ? 'Aprovada'
                        : item.status === 'muted'
                          ? 'Mutado'
                          : item.status === 'rejected'
                            ? 'Descartada'
                            : 'Pendente';

                    return (
                      <article
                        key={item.id}
                        className="rounded-2xl border border-zinc-800/90 bg-[#0e0e14] p-4 sm:p-5 space-y-3"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="font-bold text-white truncate">{item.channelName}</span>
                            <span className="text-zinc-600">·</span>
                            <span className="text-zinc-400">{item.aiCategory}</span>
                          </div>
                          <span className={`font-mono-tabular font-semibold ${riskColor}`}>
                            {riskText}
                          </span>
                        </div>

                        <p className="text-sm text-zinc-100 bg-[#09090d] border border-zinc-800/80 rounded-xl px-4 py-3 leading-relaxed break-words">
                          &ldquo;{item.message}&rdquo;
                        </p>

                        <p className="text-xs text-amber-200/90 flex items-start gap-2">
                          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                          <span>{item.aiReason}</span>
                        </p>

                        {item.status === 'pending' ? (
                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            <button
                              type="button"
                              disabled={Boolean(busyAction)}
                              onClick={() => void handleResolveQueue(item, 'approve')}
                              className="min-h-[38px] px-3.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-200 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                            >
                              <Check className="w-3.5 h-3.5" />
                              <span>Aprovar</span>
                            </button>
                            <button
                              type="button"
                              disabled={Boolean(busyAction)}
                              onClick={() => void handleResolveQueue(item, 'reject')}
                              className="min-h-[38px] px-3.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>Descartar</span>
                            </button>
                            <button
                              type="button"
                              disabled={Boolean(busyAction)}
                              onClick={() => void handleResolveQueue(item, 'mute', 60)}
                              className="min-h-[38px] px-3.5 rounded-xl bg-red-500/15 hover:bg-red-500/25 border border-red-500/40 text-red-200 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                            >
                              <VolumeX className="w-3.5 h-3.5" />
                              <span>Mutar 1h</span>
                            </button>
                            <button
                              type="button"
                              disabled={Boolean(busyAction)}
                              onClick={() => void handleResolveQueue(item, 'mute')}
                              className="min-h-[38px] px-3.5 rounded-xl bg-red-950/60 hover:bg-red-900/50 border border-red-800 text-red-200 text-xs font-semibold transition-colors"
                            >
                              Banir chat
                            </button>
                          </div>
                        ) : (
                          <p className="text-xs font-mono-tabular text-zinc-500">
                            {statusLabel} por {item.reviewedBy || 'admin'}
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
          /* Flagship Gemini / ChatGPT Style Conversational Canvas */
          <>
            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 sm:px-8">
              <div className="max-w-[740px] mx-auto py-6 sm:py-10 min-h-full flex flex-col">
                {messages.length === 0 && !asking ? (
                  <div className="flex-1 flex flex-col items-center justify-center text-center space-y-8 my-auto">
                    <motion.div
                      initial={{ opacity: 0, scale: 0.92 }}
                      animate={{ opacity: 1, scale: 1 }}
                      transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
                      className="space-y-4 max-w-lg"
                    >
                      <div className="relative inline-flex items-center justify-center">
                        <span
                          aria-hidden="true"
                          className="hidden sm:block absolute inset-0 scale-[2.2] rounded-full bg-amber-400/12 blur-2xl pointer-events-none"
                        />
                        <KromaMark size={52} />
                      </div>
                      <h2 className="font-display text-2xl sm:text-4xl font-extrabold tracking-tight text-white text-balance">
                        Olá, JP. O que vamos analisar hoje?
                      </h2>
                      <p className="text-sm text-zinc-400 leading-relaxed">
                        {aiConfigured === false
                          ? 'Configure GEMINI_API_KEY no servidor para ativar as respostas ao vivo da Kroma.'
                          : 'Acesso completo aos grupos, votos, mata-mata, chat ao vivo, inscrições e feedbacks.'}
                      </p>
                    </motion.div>

                    <div className="w-full grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-left">
                      {STARTER_CARDS.map((card) => (
                        <button
                          key={card.title}
                          type="button"
                          onClick={() => void handleAsk(card.prompt)}
                          className="group rounded-2xl border border-zinc-800/90 bg-[#0e0e14] hover:bg-[#14141d] hover:border-amber-400/45 p-4 space-y-1 transition-colors text-left"
                        >
                          <p className="text-sm font-semibold text-zinc-100 group-hover:text-white flex items-center justify-between gap-2">
                            <span>{card.title}</span>
                            <ArrowUpRight className="w-3.5 h-3.5 text-zinc-500 group-hover:text-amber-400 transition-colors shrink-0" />
                          </p>
                          <p className="text-xs text-zinc-400 leading-relaxed">{card.subtitle}</p>
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="space-y-7 pb-6">
                    {messages.map((msg) => {
                      const isUser = msg.role === 'user';
                      if (isUser) {
                        return (
                          <motion.div
                            key={msg.id}
                            initial={{ opacity: 0, y: 8 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                            className="flex justify-end"
                          >
                            <div className="max-w-[85%] sm:max-w-[75%] rounded-3xl bg-[#1e1e27] border border-zinc-700/50 px-5 py-3 text-[14px] leading-relaxed text-zinc-100 whitespace-pre-wrap">
                              {msg.text}
                            </div>
                          </motion.div>
                        );
                      }

                      return (
                        <motion.div
                          key={msg.id}
                          initial={{ opacity: 0, y: 8 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                          className="flex items-start gap-3.5 sm:gap-4"
                        >
                          <div className="pt-1 shrink-0">
                            <KromaMark size={26} />
                          </div>

                          <div className="flex-1 min-w-0 space-y-3.5">
                            {msg.isError ? (
                              <p className="text-sm text-red-200 bg-red-950/35 border border-red-800/60 rounded-2xl px-4 py-3 leading-relaxed">
                                {msg.text}
                              </p>
                            ) : (
                              <KromaAnimatedReply
                                text={msg.text}
                                shouldAnimate={animatingMsgId === msg.id}
                                onRevealComplete={() =>
                                  setAnimatingMsgId((prev) => (prev === msg.id ? null : prev))
                                }
                              />
                            )}

                            {/* 1-Click Config Patch Card */}
                            {msg.response?.suggestedConfigPatch && activeThreadId && (
                              <div className="rounded-2xl border border-amber-400/35 bg-[#100f15] p-4 space-y-3 max-w-md">
                                <div className="flex items-center gap-2 text-xs font-bold text-amber-300">
                                  <Sliders className="w-3.5 h-3.5 shrink-0" />
                                  <span>Ajuste pronto para aplicar</span>
                                </div>
                                <div className="divide-y divide-zinc-800/70 text-xs">
                                  {Object.entries(msg.response.suggestedConfigPatch).map(([k, v]) => (
                                    <div key={k} className="flex items-center justify-between gap-3 py-1.5">
                                      <span className="text-zinc-400">
                                        {PATCH_LABELS[k as keyof AiConfigPatch] || k}
                                      </span>
                                      <span className="font-mono-tabular font-semibold text-white">
                                        {formatPatchValue(v)}
                                      </span>
                                    </div>
                                  ))}
                                </div>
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
                                  className="w-full min-h-[40px] rounded-xl bg-amber-400 hover:bg-amber-300 disabled:bg-emerald-500/20 disabled:border disabled:border-emerald-500/40 disabled:text-emerald-200 text-zinc-950 text-xs font-bold transition-colors"
                                >
                                  {msg.appliedPatch ? 'Aplicado no rascunho' : 'Aplicar configuração'}
                                </button>
                              </div>
                            )}

                            {/* 1-Click Announcement Card */}
                            {msg.response?.suggestedAnnouncement && activeThreadId && (
                              <div className="rounded-2xl border border-amber-400/35 bg-[#100f15] p-4 space-y-3 max-w-md">
                                <div className="flex items-center gap-2 text-xs font-bold text-amber-300">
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
                                  className="w-full min-h-[40px] rounded-xl bg-amber-400 hover:bg-amber-300 disabled:bg-emerald-500/20 disabled:border disabled:border-emerald-500/40 disabled:text-emerald-200 text-zinc-950 text-xs font-bold transition-colors"
                                >
                                  {msg.publishedAnn ? 'Publicado ao vivo' : 'Publicar aviso agora'}
                                </button>
                              </div>
                            )}

                            {/* Subtle Utility Row */}
                            <div className="flex flex-wrap items-center gap-3 text-[11px] text-zinc-500 pt-0.5">
                              {!msg.isError && (
                                <button
                                  type="button"
                                  onClick={() => void handleCopyReply(msg.id, msg.text)}
                                  className="inline-flex items-center gap-1 hover:text-zinc-200 transition-colors"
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
                              )}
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
                                      msg.response!.recommendedTab === 'feedback' ? 'feedback' : undefined,
                                    )
                                  }
                                  className="inline-flex items-center gap-1 text-amber-400 hover:text-amber-300 font-medium transition-colors"
                                >
                                  <span>Abrir aba sugerida</span>
                                  <ArrowUpRight className="w-3.5 h-3.5" />
                                </button>
                              )}
                              <span className="font-mono-tabular">{msg.timestamp}</span>
                              {typeof msg.response?.elapsedMs === 'number' && !msg.isError && (
                                <span className="font-mono-tabular text-zinc-600">
                                  · {(msg.response.elapsedMs / 1000).toFixed(1)}s
                                  {msg.response.mode === 'deep' ? ' · Análise' : ' · Rápida'}
                                </span>
                              )}
                            </div>

                            {/* Smart Follow-up Suggestions */}
                            {msg.response?.followUps &&
                              msg.response.followUps.length > 0 &&
                              !asking &&
                              msg.id === messages[messages.length - 1]?.id && (
                                <motion.div
                                  initial={{ opacity: 0, y: 6 }}
                                  animate={{ opacity: 1, y: 0 }}
                                  transition={{ duration: 0.2, delay: 0.08 }}
                                  className="flex flex-wrap gap-2 pt-1.5"
                                >
                                  {msg.response.followUps.map((fq) => (
                                    <button
                                      key={fq}
                                      type="button"
                                      onClick={() => void handleAsk(fq)}
                                      className="px-3 py-1.5 rounded-xl border border-zinc-800 hover:border-amber-400/50 bg-[#0e0e15] hover:bg-[#151520] text-xs text-zinc-300 hover:text-amber-200 transition-colors text-left"
                                    >
                                      {fq}
                                    </button>
                                  ))}
                                </motion.div>
                              )}
                          </div>
                        </motion.div>
                      );
                    })}

                    <AnimatePresence>
                      {asking && <KromaThinkingState mode={aiMode} />}
                    </AnimatePresence>

                    <div ref={chatEndRef} />
                  </div>
                )}
              </div>
            </div>

            {/* Signature Floating Pill Composer (Gemini / ChatGPT feel) */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleAsk();
              }}
              className="shrink-0 px-3 sm:px-8 pt-2 pb-3.5 bg-[#09090d]"
            >
              <div className="max-w-[740px] mx-auto space-y-2">
                <div className="flex flex-col gap-1.5 rounded-[24px] border border-zinc-700/80 bg-[#121218] px-3.5 pt-2 pb-2 focus-within:border-amber-400/70 transition-colors shadow-[0_12px_32px_-16px_rgba(0,0,0,0.85)]">
                  <div className="flex items-end gap-2">
                    <textarea
                      ref={textareaRef}
                      rows={1}
                      value={promptInput}
                      onChange={(e) => setPromptInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault();
                          void handleAsk();
                        }
                      }}
                      placeholder="Pergunte qualquer coisa à Kroma..."
                      className="flex-1 bg-transparent px-1.5 py-2 text-sm text-white placeholder:text-zinc-500 resize-none focus:outline-none max-h-[152px]"
                    />
                    {asking ? (
                      <button
                        type="button"
                        onClick={handleStopAsk}
                        aria-label="Parar resposta da Kroma"
                        className="w-10 h-10 rounded-full bg-zinc-200 hover:bg-white text-zinc-950 inline-flex items-center justify-center transition-colors shrink-0"
                      >
                        <Square className="w-3.5 h-3.5 fill-current" />
                      </button>
                    ) : (
                      <button
                        type="submit"
                        disabled={!promptInput.trim()}
                        aria-label="Enviar mensagem para Kroma"
                        className="w-10 h-10 rounded-full bg-amber-400 hover:bg-amber-300 disabled:bg-zinc-800 disabled:text-zinc-500 text-zinc-950 inline-flex items-center justify-center transition-colors shrink-0"
                      >
                        <ArrowUp className="w-4.5 h-4.5 stroke-[2.5]" />
                      </button>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-2 px-1 pt-0.5 border-t border-zinc-800/60">
                    <div className="inline-flex items-center gap-1" role="group" aria-label="Velocidade da Kroma">
                      <button
                        type="button"
                        onClick={() => setAiMode('fast')}
                        className={`min-h-[26px] px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 transition-colors ${
                          aiMode === 'fast'
                            ? 'bg-amber-400/18 text-amber-300'
                            : 'text-zinc-500 hover:text-zinc-300'
                        }`}
                      >
                        <Zap className="w-3 h-3" />
                        <span>Rápida</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setAiMode('deep')}
                        className={`min-h-[26px] px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 transition-colors ${
                          aiMode === 'deep'
                            ? 'bg-amber-400/18 text-amber-300'
                            : 'text-zinc-500 hover:text-zinc-300'
                        }`}
                      >
                        <span>Análise</span>
                      </button>
                    </div>
                    <span className="text-[11px] text-zinc-500 truncate">
                      Memória ativa · Dados ao vivo
                    </span>
                  </div>
                </div>
              </div>
            </form>
          </>
        )}
      </div>
    </div>
  );
}
