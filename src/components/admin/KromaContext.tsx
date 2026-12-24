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
  askAdminAiAssistantStream,
  fetchAdminAiQueue,
  fetchAdminAiStatus,
} from '../../services/adminApiClient';
import type {
  AiAssistResponse,
  ChatModerationQueueItem,
  KromaOperatorProfile,
  KromaOperatorTone,
  KromaOperatorVerbosity,
} from '../../types/championship';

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
  isStreaming?: boolean;
  isError?: boolean;
  modeUsed?: 'fast' | 'deep';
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
const AI_MODE_STORAGE_KEY = 'campjp_kroma_mode_v1';
const OPERATOR_PROFILE_STORAGE_KEY = 'campjp_kroma_profile_v1';
const MAX_SAVED_THREADS = 30;
const MAX_MESSAGES_PER_THREAD = 60;

export const DEFAULT_OPERATOR_PROFILE: KromaOperatorProfile = {
  operatorName: 'JP',
  tone: 'direta',
  verbosity: 'equilibrada',
  signatureRules: '',
};

const VALID_TONES: ReadonlySet<string> = new Set<KromaOperatorTone>(['direta', 'estrategica', 'live']);
const VALID_VERBOSITY: ReadonlySet<string> = new Set<KromaOperatorVerbosity>([
  'concisa',
  'equilibrada',
  'profunda',
]);

function normalizeClientProfile(raw: Partial<KromaOperatorProfile> | null | undefined): KromaOperatorProfile {
  const operatorName =
    typeof raw?.operatorName === 'string' && raw.operatorName.trim()
      ? raw.operatorName.trim().slice(0, 28)
      : DEFAULT_OPERATOR_PROFILE.operatorName;
  const tone: KromaOperatorTone =
    typeof raw?.tone === 'string' && VALID_TONES.has(raw.tone)
      ? (raw.tone as KromaOperatorTone)
      : DEFAULT_OPERATOR_PROFILE.tone;
  const verbosity: KromaOperatorVerbosity =
    typeof raw?.verbosity === 'string' && VALID_VERBOSITY.has(raw.verbosity)
      ? (raw.verbosity as KromaOperatorVerbosity)
      : DEFAULT_OPERATOR_PROFILE.verbosity;
  const signatureRules =
    typeof raw?.signatureRules === 'string' ? raw.signatureRules.slice(0, 420) : '';
  return { operatorName, tone, verbosity, signatureRules };
}

function loadSavedOperatorProfile(): KromaOperatorProfile {
  if (typeof window === 'undefined') return { ...DEFAULT_OPERATOR_PROFILE };
  try {
    const raw = window.localStorage.getItem(OPERATOR_PROFILE_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_OPERATOR_PROFILE };
    const parsed = JSON.parse(raw) as Partial<KromaOperatorProfile>;
    return normalizeClientProfile(parsed);
  } catch {
    return { ...DEFAULT_OPERATOR_PROFILE };
  }
}

function persistOperatorProfile(profile: KromaOperatorProfile) {
  try {
    window.localStorage.setItem(OPERATOR_PROFILE_STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // Ignore storage quota errors
  }
}

export function formatThreadAsMarkdown(thread: KromaThread): string {
  const header = `# ${thread.title}\n\n_Exportado da Kroma · ${new Date(thread.updatedAt).toLocaleString('pt-BR')}_\n\n---\n\n`;
  const body = thread.messages
    .map((m) => {
      const speaker = m.role === 'user' ? 'Você' : 'Kroma';
      const meta = m.timestamp ? ` (${m.timestamp})` : '';
      return `### ${speaker}${meta}\n\n${m.text}\n`;
    })
    .join('\n---\n\n');
  return header + body;
}

function loadSavedAiMode(): 'fast' | 'deep' {
  if (typeof window === 'undefined') return 'fast';
  try {
    return window.localStorage.getItem(AI_MODE_STORAGE_KEY) === 'deep' ? 'deep' : 'fast';
  } catch {
    return 'fast';
  }
}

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
      .slice(0, MAX_SAVED_THREADS)
      .map((t) => ({
        ...t,
        messages: t.messages.map((m) => (m.isStreaming ? { ...m, isStreaming: false } : m)),
      }));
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
  profile: KromaOperatorProfile;
  updateProfile: (patch: Partial<KromaOperatorProfile>) => void;
  resetProfile: () => void;
  askingThreadId: string | null;
  streamStage: string | null;
  isAsking: boolean;
  animatingMsgId: string | null;
  setAnimatingMsgId: React.Dispatch<React.SetStateAction<string | null>>;
  aiConfigured: boolean | null;
  aiStatus: 'online' | 'degraded' | 'quota_limited' | 'unconfigured';
  visualState: 'idle' | 'thinking' | 'success' | 'degraded' | 'quota' | 'unconfigured';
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
  exportThreadMarkdown: (threadId: string) => boolean;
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
  const [aiMode, setAiModeState] = useState<'fast' | 'deep'>(() => loadSavedAiMode());
  const setAiMode = useCallback((mode: 'fast' | 'deep') => {
    setAiModeState(mode);
    try {
      window.localStorage.setItem(AI_MODE_STORAGE_KEY, mode);
    } catch {
      // Ignore storage errors
    }
  }, []);
  const [profile, setProfile] = useState<KromaOperatorProfile>(() => loadSavedOperatorProfile());
  const profileRef = useRef<KromaOperatorProfile>(profile);
  useEffect(() => {
    profileRef.current = profile;
  }, [profile]);
  const updateProfile = useCallback((patch: Partial<KromaOperatorProfile>) => {
    setProfile((prev) => {
      const next = normalizeClientProfile({ ...prev, ...patch });
      persistOperatorProfile(next);
      return next;
    });
  }, []);
  const resetProfile = useCallback(() => {
    const next = { ...DEFAULT_OPERATOR_PROFILE };
    setProfile(next);
    persistOperatorProfile(next);
  }, []);
  const [askingThreadId, setAskingThreadId] = useState<string | null>(null);
  const [streamStage, setStreamStage] = useState<string | null>(null);
  const [justCompleted, setJustCompleted] = useState(false);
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
  const successPulseTimerRef = useRef<number | null>(null);

  const persistTimerRef = useRef<number | null>(null);
  useEffect(() => {
    threadsRef.current = threads;
    const hasStreaming = threads.some((t) => t.messages.some((m) => m.isStreaming));
    if (persistTimerRef.current !== null) {
      window.clearTimeout(persistTimerRef.current);
      persistTimerRef.current = null;
    }
    if (hasStreaming) {
      persistTimerRef.current = window.setTimeout(() => {
        persistTimerRef.current = null;
        persistThreads(threadsRef.current);
      }, 600);
    } else {
      persistThreads(threads);
    }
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
      if (successPulseTimerRef.current !== null) {
        window.clearTimeout(successPulseTimerRef.current);
      }
      if (persistTimerRef.current !== null) {
        window.clearTimeout(persistTimerRef.current);
        persistThreads(threadsRef.current);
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
      // Preserve last known configuration status on transient network failure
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

  const exportThreadMarkdown = useCallback((threadId: string): boolean => {
    const target = threadsRef.current.find((t) => t.id === threadId);
    if (!target || target.messages.length === 0) return false;
    try {
      const md = formatThreadAsMarkdown(target);
      const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const slug =
        target.title
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '')
          .slice(0, 40) || 'conversa';
      const a = document.createElement('a');
      a.href = url;
      a.download = `kroma-${slug}.md`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      return true;
    } catch {
      return false;
    }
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
    setStreamStage(null);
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
      setStreamStage('Conectando à Kroma…');

      const replyId = `a_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      let insertedStreamMsg = false;
      let streamedText = '';

      const resetStreamDraft = () => {
        streamedText = '';
        if (insertedStreamMsg) {
          insertedStreamMsg = false;
          setThreads((prev) =>
            prev.map((t) =>
              t.id === tid
                ? { ...t, messages: t.messages.filter((m) => m.id !== replyId) }
                : t,
            ),
          );
        }
      };

      try {
        const requestedMode = aiMode;
        const res = await askAdminAiAssistantStream(prompt, {
          history: historyPayload,
          mode: requestedMode,
          profile: profileRef.current,
          signal: controller.signal,
          onStage: (stage) => {
            if (controller.signal.aborted) return;
            if (stage.phase === 'fallback') {
              resetStreamDraft();
            }
            setStreamStage(stage.label);
          },
          onReset: () => {
            if (controller.signal.aborted) return;
            resetStreamDraft();
          },
          onDelta: (chunk) => {
            if (controller.signal.aborted || !chunk) return;
            streamedText += chunk;
            const snapshotText = streamedText;
            if (!insertedStreamMsg) {
              insertedStreamMsg = true;
              const liveEntry: KromaChatEntry = {
                id: replyId,
                role: 'assistant',
                text: snapshotText,
                isStreaming: true,
                timestamp: nowTimeLabel(),
              };
              setThreads((prev) =>
                prev.map((t) =>
                  t.id === tid
                    ? { ...t, updatedAt: Date.now(), messages: [...t.messages, liveEntry] }
                    : t,
                ),
              );
            } else {
              setThreads((prev) =>
                prev.map((t) =>
                  t.id === tid
                    ? {
                        ...t,
                        messages: t.messages.map((m) =>
                          m.id === replyId ? { ...m, text: snapshotText, isStreaming: true } : m,
                        ),
                      }
                    : t,
                ),
              );
            }
          },
        });
        if (typeof res.quotaPctDay === 'number') setQuotaPctDay(res.quotaPctDay);
        if (typeof res.quotaWarning === 'boolean') setQuotaWarning(res.quotaWarning);
        if (typeof res.quotaExhausted === 'boolean') {
          setQuotaExhausted(res.quotaExhausted);
          setAiStatus(res.quotaExhausted ? 'quota_limited' : 'online');
        }
        const replyEntry: KromaChatEntry = {
          id: replyId,
          role: 'assistant',
          text: res.reply,
          response: res,
          modeUsed: res.mode || requestedMode,
          isStreaming: false,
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
            const hasPlaceholder = t.messages.some((m) => m.id === replyId);
            const nextMsgs = hasPlaceholder
              ? t.messages.map((m) => (m.id === replyId ? replyEntry : m))
              : [...t.messages, replyEntry];
            return {
              ...t,
              title: shouldRename ? smartTitle : t.title,
              autoTitle: shouldRename ? true : t.autoTitle,
              updatedAt: Date.now(),
              messages: nextMsgs,
            };
          }),
        );

        setJustCompleted(true);
        if (successPulseTimerRef.current !== null) {
          window.clearTimeout(successPulseTimerRef.current);
        }
        successPulseTimerRef.current = window.setTimeout(() => {
          setJustCompleted(false);
        }, 2600);

        const isUserWatchingThread = isAiTabVisibleRef.current && activeThreadIdRef.current === tid;
        if (isUserWatchingThread && !insertedStreamMsg) {
          // Only animate typewriter when response wasn't already streamed token-by-token
          setAnimatingMsgId(replyId);
        } else if (!isUserWatchingThread) {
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
          if (insertedStreamMsg) {
            setThreads((prev) =>
              prev.map((t) =>
                t.id === tid
                  ? {
                      ...t,
                      messages: t.messages.map((m) =>
                        m.id === replyId ? { ...m, isStreaming: false } : m,
                      ),
                    }
                  : t,
              ),
            );
          }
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
            t.id === tid
              ? {
                  ...t,
                  updatedAt: Date.now(),
                  messages: [
                    ...t.messages.filter((m) => !(m.id === replyId && m.isStreaming)),
                    errEntry,
                  ],
                }
              : t,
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
          setStreamStage(null);
        }
        setAskingThreadId((prev) => (prev === tid ? null : prev));
      }
    },
    [aiMode, showToast],
  );

  const activeThread = activeThreadId ? threads.find((t) => t.id === activeThreadId) || null : null;

  const visualState: KromaContextValue['visualState'] =
    askingThreadId !== null
      ? 'thinking'
      : aiConfigured === false
        ? 'unconfigured'
        : quotaExhausted || aiStatus === 'quota_limited'
          ? 'quota'
          : aiStatus === 'degraded'
            ? 'degraded'
            : justCompleted
              ? 'success'
              : 'idle';

  return (
    <KromaContext.Provider
      value={{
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
        isAsking: askingThreadId !== null,
        animatingMsgId,
        setAnimatingMsgId,
        aiConfigured,
        aiStatus,
        visualState,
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
        exportThreadMarkdown,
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
