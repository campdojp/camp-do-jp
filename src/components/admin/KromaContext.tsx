import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  askAdminAiAssistant,
  fetchAdminAiQueue,
  fetchAdminAiStatus,
} from '../../services/adminApiClient';
import type { AiAssistResponse, ChatModerationQueueItem } from '../../types/championship';

export interface KromaChatEntry {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  response?: AiAssistResponse;
  appliedPatch?: boolean;
  publishedAnn?: boolean;
  isError?: boolean;
  timestamp: string;
}

export interface KromaThread {
  id: string;
  title: string;
  autoTitle?: boolean;
  updatedAt: number;
  messages: KromaChatEntry[];
}

export interface KromaNotificationToast {
  id: string;
  threadId: string;
  title: string;
  preview: string;
  elapsedMs?: number;
  isError?: boolean;
}

const THREADS_STORAGE_KEY = 'campjp_kroma_threads_v2';
const MAX_SAVED_THREADS = 20;

function nowTimeLabel(): string {
  return new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}

function makeFallbackTitle(text: string): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return 'Nova conversa';
  return clean.length > 42 ? `${clean.slice(0, 42).trim()}…` : clean;
}

function makePreviewSnippet(text: string): string {
  const clean = text
    .replace(/[*_`#>-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return 'Resposta pronta para leitura.';
  return clean.length > 96 ? `${clean.slice(0, 96).trim()}…` : clean;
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

function playSoftNotifyChime() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(990, ctx.currentTime + 0.14);
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.06, ctx.currentTime + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.24);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.26);
    window.setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 350);
  } catch {
    // Silent fallback when audio is blocked
  }
}

interface KromaContextValue {
  threads: KromaThread[];
  activeThreadId: string | null;
  activeThread: KromaThread | null;
  setActiveThreadId: (id: string | null) => void;
  aiMode: 'fast' | 'deep';
  setAiMode: (mode: 'fast' | 'deep') => void;
  askingThreadId: string | null;
  isAsking: boolean;
  animatingMsgId: string | null;
  setAnimatingMsgId: React.Dispatch<React.SetStateAction<string | null>>;
  aiConfigured: boolean | null;
  localFilterActive: boolean;
  queueItems: ChatModerationQueueItem[];
  pendingCount: number;
  loadingQueue: boolean;
  toastNotification: KromaNotificationToast | null;
  dismissToast: () => void;
  loadAiData: () => Promise<void>;
  handleAsk: (rawText: string, options?: { targetThreadId?: string | null; forceNew?: boolean }) => Promise<void>;
  handleStopAsk: () => void;
  handleNewChat: () => void;
  handleDeleteThread: (threadId: string) => void;
  updateMessageInThread: (
    threadId: string,
    entryId: string,
    updater: (m: KromaChatEntry) => KromaChatEntry,
  ) => void;
}

const KromaContext = createContext<KromaContextValue | null>(null);

export function KromaProvider({
  children,
  isAiTabVisible,
  onPendingCountChange,
}: {
  children: ReactNode;
  isAiTabVisible: boolean;
  onPendingCountChange?: (count: number) => void;
}) {
  const [threads, setThreads] = useState<KromaThread[]>(() => loadSavedThreads());
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [aiMode, setAiMode] = useState<'fast' | 'deep'>('fast');
  const [askingThreadId, setAskingThreadId] = useState<string | null>(null);
  const [animatingMsgId, setAnimatingMsgId] = useState<string | null>(null);
  const [aiConfigured, setAiConfigured] = useState<boolean | null>(null);
  const [localFilterActive, setLocalFilterActive] = useState(true);
  const [queueItems, setQueueItems] = useState<ChatModerationQueueItem[]>([]);
  const [pendingCount, setPendingCount] = useState(0);
  const [loadingQueue, setLoadingQueue] = useState(false);
  const [toastNotification, setToastNotification] = useState<KromaNotificationToast | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const threadsRef = useRef<KromaThread[]>(threads);
  const activeThreadIdRef = useRef<string | null>(activeThreadId);
  const isAiTabVisibleRef = useRef(isAiTabVisible);
  const toastTimerRef = useRef<number | null>(null);

  useEffect(() => {
    threadsRef.current = threads;
    persistThreads(threads);
  }, [threads]);

  useEffect(() => {
    activeThreadIdRef.current = activeThreadId;
  }, [activeThreadId]);

  useEffect(() => {
    isAiTabVisibleRef.current = isAiTabVisible;
  }, [isAiTabVisible]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      abortRef.current?.abort();
    };
  }, []);

  const showToast = useCallback((toast: KromaNotificationToast) => {
    setToastNotification(toast);
    playSoftNotifyChime();
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastNotification((prev) => (prev?.id === toast.id ? null : prev));
    }, 9500);
  }, []);

  const dismissToast = useCallback(() => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    setToastNotification(null);
  }, []);

  const loadAiData = useCallback(async () => {
    setLoadingQueue(true);
    try {
      const [status, queue] = await Promise.all([fetchAdminAiStatus(), fetchAdminAiQueue()]);
      setAiConfigured(status.configured);
      setLocalFilterActive(status.localFilterActive);
      setQueueItems(queue.items);
      setPendingCount(queue.pendingCount);
      onPendingCountChange?.(queue.pendingCount);
    } catch {
      setAiConfigured(false);
    } finally {
      setLoadingQueue(false);
    }
  }, [onPendingCountChange]);

  const handleNewChat = useCallback(() => {
    setActiveThreadId(null);
  }, []);

  const handleDeleteThread = useCallback((threadId: string) => {
    setThreads((prev) => prev.filter((t) => t.id !== threadId));
    if (activeThreadIdRef.current === threadId) {
      setActiveThreadId(null);
    }
  }, []);

  const updateMessageInThread = useCallback(
    (threadId: string, entryId: string, updater: (m: KromaChatEntry) => KromaChatEntry) => {
      setThreads((prev) =>
        prev.map((t) =>
          t.id === threadId
            ? { ...t, messages: t.messages.map((m) => (m.id === entryId ? updater(m) : m)) }
            : t,
        ),
      );
    },
    [],
  );

  const handleStopAsk = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setAskingThreadId(null);
  }, []);

  const handleAsk = useCallback(
    async (rawText: string, options?: { targetThreadId?: string | null; forceNew?: boolean }) => {
      const prompt = rawText.trim();
      if (!prompt || askingThreadId !== null) return;

      const desiredId = options?.forceNew ? null : (options?.targetThreadId ?? activeThreadIdRef.current);
      const existing = desiredId ? threadsRef.current.find((t) => t.id === desiredId) || null : null;
      const priorMessages = existing ? existing.messages : [];
      const historyPayload = priorMessages
        .filter((m) => !m.isError)
        .slice(-6)
        .map((m) => ({
          role: m.role,
          text: m.text.slice(0, 500),
        }));

      const userMsg: KromaChatEntry = {
        id: `u_${Date.now()}`,
        role: 'user',
        text: prompt,
        timestamp: nowTimeLabel(),
      };

      let tid: string;
      let initialTitle: string;
      if (!existing) {
        tid = `kr_${Date.now()}`;
        initialTitle = makeFallbackTitle(prompt);
        const newThread: KromaThread = {
          id: tid,
          title: initialTitle,
          autoTitle: false,
          updatedAt: Date.now(),
          messages: [userMsg],
        };
        setThreads((prev) => [newThread, ...prev].slice(0, MAX_SAVED_THREADS));
        setActiveThreadId(tid);
      } else {
        tid = existing.id;
        initialTitle = existing.title;
        setThreads((prev) => {
          const updated = prev.map((t) =>
            t.id === tid ? { ...t, updatedAt: Date.now(), messages: [...t.messages, userMsg] } : t,
          );
          return updated.sort((a, b) => b.updatedAt - a.updatedAt);
        });
      }

      const controller = new AbortController();
      abortRef.current = controller;
      setAskingThreadId(tid);

      try {
        const res = await askAdminAiAssistant(prompt, {
          history: historyPayload,
          mode: aiMode,
          signal: controller.signal,
        });
        const replyId = `a_${Date.now()}`;
        const replyEntry: KromaChatEntry = {
          id: replyId,
          role: 'assistant',
          text: res.reply,
          response: res,
          timestamp: nowTimeLabel(),
        };

        const smartTitle =
          typeof res.suggestedTitle === 'string' && res.suggestedTitle.trim().length >= 3
            ? res.suggestedTitle.trim().slice(0, 56)
            : '';

        let finalTitle = initialTitle;
        setThreads((prev) =>
          prev.map((t) => {
            if (t.id !== tid) return t;
            const shouldRename = Boolean(smartTitle) && (!t.autoTitle || t.messages.length <= 2);
            if (shouldRename) finalTitle = smartTitle;
            return {
              ...t,
              title: shouldRename ? smartTitle : t.title,
              autoTitle: shouldRename ? true : t.autoTitle,
              updatedAt: Date.now(),
              messages: [...t.messages, replyEntry],
            };
          }),
        );

        const isUserWatchingThread = isAiTabVisibleRef.current && activeThreadIdRef.current === tid;
        if (isUserWatchingThread) {
          setAnimatingMsgId(replyId);
        } else {
          showToast({
            id: `kt_${Date.now()}`,
            threadId: tid,
            title: finalTitle,
            preview: makePreviewSnippet(res.reply),
            elapsedMs: res.elapsedMs,
          });
        }
      } catch (err) {
        if (controller.signal.aborted) {
          return;
        }
        const message = err instanceof Error ? err.message : 'Não consegui consultar a Kroma agora.';
        const errEntry: KromaChatEntry = {
          id: `e_${Date.now()}`,
          role: 'assistant',
          text: message,
          isError: true,
          timestamp: nowTimeLabel(),
        };
        setThreads((prev) =>
          prev.map((t) =>
            t.id === tid ? { ...t, updatedAt: Date.now(), messages: [...t.messages, errEntry] } : t,
          ),
        );
        if (!isAiTabVisibleRef.current || activeThreadIdRef.current !== tid) {
          showToast({
            id: `kte_${Date.now()}`,
            threadId: tid,
            title: initialTitle,
            preview: message,
            isError: true,
          });
        }
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
        }
        setAskingThreadId((prev) => (prev === tid ? null : prev));
      }
    },
    [aiMode, askingThreadId, showToast],
  );

  const activeThread = activeThreadId ? threads.find((t) => t.id === activeThreadId) || null : null;

  return (
    <KromaContext.Provider
      value={{
        threads,
        activeThreadId,
        activeThread,
        setActiveThreadId,
        aiMode,
        setAiMode,
        askingThreadId,
        isAsking: askingThreadId !== null,
        animatingMsgId,
        setAnimatingMsgId,
        aiConfigured,
        localFilterActive,
        queueItems,
        pendingCount,
        loadingQueue,
        toastNotification,
        dismissToast,
        loadAiData,
        handleAsk,
        handleStopAsk,
        handleNewChat,
        handleDeleteThread,
        updateMessageInThread,
      }}
    >
      {children}
    </KromaContext.Provider>
  );
}

export function useKroma(): KromaContextValue {
  const ctx = useContext(KromaContext);
  if (!ctx) {
    throw new Error('useKroma deve ser usado dentro de KromaProvider.');
  }
  return ctx;
}
