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
  appliedTheme?: boolean;
  appliedChatAction?: boolean;
  createdRole?: boolean;
  savedMemory?: boolean;
  triggeredStageCue?: boolean;
  appliedTournamentAction?: boolean;
  isError?: boolean;
  timestamp: string;
}

export interface KromaThread {
  id: string;
  title: string;
  autoTitle?: boolean;
  pinned?: boolean;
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
const ACTIVE_THREAD_STORAGE_KEY = 'campjp_kroma_active_v2';
const MAX_SAVED_THREADS = 30;
const MAX_MESSAGES_PER_THREAD = 60;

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

function loadSavedActiveThreadId(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(ACTIVE_THREAD_STORAGE_KEY) || null;
  } catch {
    return null;
  }
}

function persistThreads(threads: KromaThread[]) {
  try {
    const slim = threads.slice(0, MAX_SAVED_THREADS).map((t) => ({
      ...t,
      messages: t.messages.slice(-MAX_MESSAGES_PER_THREAD),
    }));
    window.localStorage.setItem(THREADS_STORAGE_KEY, JSON.stringify(slim));
  } catch {
    // Fallback: save only the most recent 8 threads if storage quota is tight
    try {
      const compact = threads.slice(0, 8).map((t) => ({
        ...t,
        messages: t.messages.slice(-24),
      }));
      window.localStorage.setItem(THREADS_STORAGE_KEY, JSON.stringify(compact));
    } catch {
      // Ignore persistent storage quota failure
    }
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
  aiStatus: 'online' | 'degraded' | 'quota_limited' | 'unconfigured';
  quotaPctDay: number;
  quotaWarning: boolean;
  quotaExhausted: boolean;
  callsToday: number;
  softDailyLimit: number;
  callsLastMinute: number;
  softMinuteLimit: number;
  localFilterActive: boolean;
  queueItems: ChatModerationQueueItem[];
  pendingCount: number;
  loadingQueue: boolean;
  toastNotification: KromaNotificationToast | null;
  dismissToast: () => void;
  loadAiData: () => Promise<void>;
  handleAsk: (
    rawText: string,
    options?: { targetThreadId?: string | null; forceNew?: boolean; retryFromMsgId?: string },
  ) => Promise<void>;
  handleStopAsk: () => void;
  handleNewChat: () => void;
  handleDeleteThread: (threadId: string) => void;
  handleRenameThread: (threadId: string, newTitle: string) => void;
  handleTogglePinThread: (threadId: string) => void;
  handleClearAllThreads: () => void;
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
  const [activeThreadId, setActiveThreadId] = useState<string | null>(() => {
    const saved = loadSavedActiveThreadId();
    if (!saved) return null;
    const initial = loadSavedThreads();
    return initial.some((t) => t.id === saved) ? saved : null;
  });
  const [aiMode, setAiMode] = useState<'fast' | 'deep'>('fast');
  const [askingThreadId, setAskingThreadId] = useState<string | null>(null);
  const [animatingMsgId, setAnimatingMsgId] = useState<string | null>(null);
  const [aiConfigured, setAiConfigured] = useState<boolean | null>(null);
  const [aiStatus, setAiStatus] = useState<'online' | 'degraded' | 'quota_limited' | 'unconfigured'>('online');
  const [quotaPctDay, setQuotaPctDay] = useState(0);
  const [quotaWarning, setQuotaWarning] = useState(false);
  const [quotaExhausted, setQuotaExhausted] = useState(false);
  const [callsToday, setCallsToday] = useState(0);
  const [softDailyLimit, setSoftDailyLimit] = useState(1500);
  const [callsLastMinute, setCallsLastMinute] = useState(0);
  const [softMinuteLimit, setSoftMinuteLimit] = useState(15);
  const [localFilterActive, setLocalFilterActive] = useState(true);
  const [queueItems, setQueueItems] = useState<ChatModerationQueueItem[]>([]);
  const [pendingCount, setPendingCount] = useState(0);
  const [loadingQueue, setLoadingQueue] = useState(false);
  const [toastNotification, setToastNotification] = useState<KromaNotificationToast | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const inFlightRef = useRef<string | null>(null);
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
    try {
      if (activeThreadId) {
        window.localStorage.setItem(ACTIVE_THREAD_STORAGE_KEY, activeThreadId);
      } else {
        window.localStorage.removeItem(ACTIVE_THREAD_STORAGE_KEY);
      }
    } catch {
      // Ignore storage errors
    }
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
      setAiStatus(status.status);
      setQuotaPctDay(status.quotaPctDay);
      setQuotaWarning(status.quotaWarning);
      setQuotaExhausted(status.quotaExhausted);
      setCallsToday(status.callsToday);
      setSoftDailyLimit(status.softDailyLimit);
      setCallsLastMinute(status.callsLastMinute);
      setSoftMinuteLimit(status.softMinuteLimit);
      setLocalFilterActive(status.localFilterActive);
      setQueueItems(queue.items);
      setPendingCount(queue.pendingCount);
      onPendingCountChange?.(queue.pendingCount);
    } catch {
      setAiConfigured(false);
      setAiStatus('degraded');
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

  const handleRenameThread = useCallback((threadId: string, newTitle: string) => {
    const clean = newTitle.replace(/\s+/g, ' ').trim().slice(0, 60);
    if (!clean) return;
    setThreads((prev) =>
      prev.map((t) => (t.id === threadId ? { ...t, title: clean, autoTitle: true } : t)),
    );
  }, []);

  const handleTogglePinThread = useCallback((threadId: string) => {
    setThreads((prev) =>
      prev.map((t) => (t.id === threadId ? { ...t, pinned: !t.pinned } : t)),
    );
  }, []);

  const handleClearAllThreads = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    inFlightRef.current = null;
    setAskingThreadId(null);
    setAnimatingMsgId(null);
    setActiveThreadId(null);
    setThreads([]);
  }, []);

  const updateMessageInThread = useCallback(
    (threadId: string, entryId: string, updater: (m: KromaChatEntry) => KromaChatEntry) => {
      setThreads((prev) =>
        prev.map((t) =>
          t.id === threadId
            ? {
                ...t,
                updatedAt: Date.now(),
                messages: t.messages.map((m) => (m.id === entryId ? updater(m) : m)),
              }
            : t,
        ),
      );
    },
    [],
  );

  const handleStopAsk = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    inFlightRef.current = null;
    setAskingThreadId(null);
  }, []);

  const handleAsk = useCallback(
    async (
      rawText: string,
      options?: { targetThreadId?: string | null; forceNew?: boolean; retryFromMsgId?: string },
    ) => {
      const prompt = rawText.trim();
      if (!prompt || inFlightRef.current !== null) return;

      const desiredId = options?.forceNew ? null : (options?.targetThreadId ?? activeThreadIdRef.current);
      const existing = desiredId ? threadsRef.current.find((t) => t.id === desiredId) || null : null;
      const retryIdx =
        existing && options?.retryFromMsgId
          ? existing.messages.findIndex((m) => m.id === options.retryFromMsgId)
          : -1;
      const isRetry = Boolean(existing && retryIdx >= 0);

      const priorBase = existing
        ? isRetry
          ? existing.messages.slice(0, retryIdx)
          : existing.messages
        : [];

      // Exclude the prompt itself when retrying (it's already the last user message in priorBase)
      const historySource = isRetry
        ? priorBase.filter((m, idx) => !(idx === priorBase.length - 1 && m.role === 'user'))
        : priorBase;

      const historyPayload = historySource
        .filter((m) => !m.isError)
        .slice(-10)
        .map((m) => ({
          role: m.role,
          text: m.text.slice(0, 1200),
        }));

      const userMsg: KromaChatEntry = {
        id: `u_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        role: 'user',
        text: prompt,
        timestamp: nowTimeLabel(),
      };

      let tid: string;
      let initialTitle: string;
      if (!existing) {
        tid = `kr_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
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
        const nextMessages = isRetry
          ? priorBase
          : [...existing.messages, userMsg].slice(-MAX_MESSAGES_PER_THREAD);
        setThreads((prev) => {
          const updated = prev.map((t) =>
            t.id === tid
              ? {
                  ...t,
                  updatedAt: Date.now(),
                  messages: nextMessages,
                }
              : t,
          );
          return updated.sort((a, b) => b.updatedAt - a.updatedAt);
        });
      }

      const controller = new AbortController();
      abortRef.current = controller;
      inFlightRef.current = tid;
      setAskingThreadId(tid);

      try {
        const res = await askAdminAiAssistant(prompt, {
          history: historyPayload,
          mode: aiMode,
          signal: controller.signal,
        });
        if (typeof res.quotaPctDay === 'number') setQuotaPctDay(res.quotaPctDay);
        if (typeof res.quotaWarning === 'boolean') setQuotaWarning(res.quotaWarning);
        if (typeof res.quotaExhausted === 'boolean') {
          setQuotaExhausted(res.quotaExhausted);
          setAiStatus(res.quotaExhausted ? 'quota_limited' : 'online');
        }
        const replyId = `a_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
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
        const errWithStatus = err as { status?: number; details?: { quotaExhausted?: boolean } };
        if (errWithStatus?.status === 429 || errWithStatus?.details?.quotaExhausted) {
          setQuotaExhausted(true);
          setAiStatus('quota_limited');
        } else {
          setAiStatus('degraded');
        }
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
        if (inFlightRef.current === tid) {
          inFlightRef.current = null;
        }
        setAskingThreadId((prev) => (prev === tid ? null : prev));
      }
    },
    [aiMode, showToast],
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
        aiStatus,
        quotaPctDay,
        quotaWarning,
        quotaExhausted,
        callsToday,
        softDailyLimit,
        callsLastMinute,
        softMinuteLimit,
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
        handleRenameThread,
        handleTogglePinThread,
        handleClearAllThreads,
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
