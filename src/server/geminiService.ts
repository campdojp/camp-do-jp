import { GoogleGenAI } from '@google/genai';
import type {
  AiAssistResponse,
  AiConfigPatch,
  AiConversationTurn,
  AiModerationVerdict,
  AiSuggestedAnnouncement,
  AiSuggestedStageCue,
  AiSuggestedTournamentAction,
  AtmosphereMotion,
  AtmosphereShape,
  CustomSiteTheme,
  CustomThemeAtmosphere,
  DqDossierReport,
  KnockoutStage,
  KromaActionLogItem,
  KromaDqSuspectCase,
  KromaDqVerdict,
  KromaErrorLogItem,
  KromaHqSnapshot,
  KromaMemoryItem,
  KromaOperatorProfile,
  KromaOperatorTone,
  KromaOperatorVerbosity,
  KromaPermissions,
  RegulationSections,
  StageCuePreset,
  StageCueTheme,
  VotingFocusScope,
} from '../types/championship.js';
import { formatDqDossierForKroma } from '../utils/voteForensics.js';

// Verified live latency: gemini-helium responds ~2x faster than gemini-3.5-flash-lite
export const GEMINI_MODEL = 'gemini-helium';
export const GEMINI_FAST_MODEL = 'gemini-3.5-flash-lite';

const MODERATION_TIMEOUT_MS = 6000;
// Strict global budget leaving ~6.5s margin under Vercel Hobby 30s maxDuration
const TOTAL_ASSISTANT_BUDGET_MS = 23_500;
const ASSISTANT_PRIMARY_TIMEOUT_MS = 10_500;
const ASSISTANT_DEEP_PRIMARY_TIMEOUT_MS = 13_000;
const ASSISTANT_LEAN_TIMEOUT_MS = 8_000;
const ASSISTANT_FALLBACK_TIMEOUT_MS = 7_500;
const PING_TIMEOUT_MS = 8_000;

const SOFT_DAILY_LIMIT = 1500;
const SOFT_MINUTE_LIMIT = 15;
const MAX_ACTION_LOGS = 40;
const MAX_ERROR_LOGS = 25;

export const DEFAULT_KROMA_PERMISSIONS: KromaPermissions = {
  readLiveVotes: true,
  suggestConfigPatches: true,
  draftAnnouncements: true,
  createThemes: true,
  autoModerateChat: true,
  editRegulations: true,
};

export const DEFAULT_KROMA_OPERATOR_PROFILE: KromaOperatorProfile = {
  operatorName: 'JP',
  tone: 'direta',
  verbosity: 'equilibrada',
  signatureRules: '',
};

const VALID_OPERATOR_TONES = new Set<KromaOperatorTone>(['direta', 'estrategica', 'live']);
const VALID_OPERATOR_VERBOSITY = new Set<KromaOperatorVerbosity>([
  'concisa',
  'equilibrada',
  'profunda',
]);

export function sanitizeKromaOperatorProfile(raw: unknown): KromaOperatorProfile {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_KROMA_OPERATOR_PROFILE };
  }
  const obj = raw as Record<string, unknown>;
  const rawName = typeof obj['operatorName'] === 'string' ? stripUnsafeChars(obj['operatorName']).trim() : '';
  const operatorName = rawName.replace(/[\r\n\t<>`{}]/g, '').slice(0, 28) || DEFAULT_KROMA_OPERATOR_PROFILE.operatorName;

  const rawTone = typeof obj['tone'] === 'string' ? obj['tone'].trim().toLowerCase() : '';
  const tone: KromaOperatorTone = VALID_OPERATOR_TONES.has(rawTone as KromaOperatorTone)
    ? (rawTone as KromaOperatorTone)
    : DEFAULT_KROMA_OPERATOR_PROFILE.tone;

  const rawVerbosity = typeof obj['verbosity'] === 'string' ? obj['verbosity'].trim().toLowerCase() : '';
  const verbosity: KromaOperatorVerbosity = VALID_OPERATOR_VERBOSITY.has(rawVerbosity as KromaOperatorVerbosity)
    ? (rawVerbosity as KromaOperatorVerbosity)
    : DEFAULT_KROMA_OPERATOR_PROFILE.verbosity;

  const rawRules = typeof obj['signatureRules'] === 'string' ? obj['signatureRules'] : '';
  const signatureRules = rawRules
    .split('\n')
    .map((line) => stripUnsafeChars(line).trim())
    .filter((line) => line.length > 0)
    .join('\n')
    .slice(0, 420);

  return {
    operatorName,
    tone,
    verbosity,
    signatureRules,
  };
}

export class GeminiTimeoutError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GeminiTimeoutError';
  }
}

export class GeminiQuotaError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 429) {
    super(message);
    this.name = 'GeminiQuotaError';
    this.statusCode = statusCode;
  }
}

function getTodayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

interface TelemetryState {
  dayKey: string;
  callsToday: number;
  minuteTimestamps: number[];
  succeededCount: number;
  failedCount: number;
  rateLimitedCount: number;
  fallbackCount: number;
  totalLatencyMs: number;
  lastLatencyMs: number;
  lastModelUsed: string;
  lastQuotaErrorAt: string | null;
  recentActions: KromaActionLogItem[];
  recentErrors: KromaErrorLogItem[];
}

const telemetry: TelemetryState = {
  dayKey: getTodayKey(),
  callsToday: 0,
  minuteTimestamps: [],
  succeededCount: 0,
  failedCount: 0,
  rateLimitedCount: 0,
  fallbackCount: 0,
  totalLatencyMs: 0,
  lastLatencyMs: 0,
  lastModelUsed: GEMINI_MODEL,
  lastQuotaErrorAt: null,
  recentActions: [],
  recentErrors: [],
};

function syncDayRollover(): void {
  const today = getTodayKey();
  if (telemetry.dayKey !== today) {
    telemetry.dayKey = today;
    telemetry.callsToday = 0;
    telemetry.succeededCount = 0;
    telemetry.failedCount = 0;
    telemetry.rateLimitedCount = 0;
    telemetry.fallbackCount = 0;
    telemetry.totalLatencyMs = 0;
    telemetry.lastQuotaErrorAt = null;
  }
}

function pruneMinuteWindow(now = Date.now()): number {
  telemetry.minuteTimestamps = telemetry.minuteTimestamps.filter((ts) => now - ts < 60_000);
  return telemetry.minuteTimestamps.length;
}

export function recordKromaAction(entry: Omit<KromaActionLogItem, 'id' | 'createdAt'>): void {
  telemetry.recentActions.unshift({
    id: `ka_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    createdAt: new Date().toISOString(),
    ...entry,
  });
  if (telemetry.recentActions.length > MAX_ACTION_LOGS) {
    telemetry.recentActions.length = MAX_ACTION_LOGS;
  }
}

export function recordKromaError(entry: Omit<KromaErrorLogItem, 'id' | 'createdAt'>): void {
  telemetry.recentErrors.unshift({
    id: `ke_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    createdAt: new Date().toISOString(),
    ...entry,
  });
  if (telemetry.recentErrors.length > MAX_ERROR_LOGS) {
    telemetry.recentErrors.length = MAX_ERROR_LOGS;
  }
}

export function clearKromaErrorLogs(): void {
  telemetry.recentErrors = [];
}

function isQuotaLikeError(err: unknown): boolean {
  const obj = err as { status?: number; code?: string | number; message?: string } | null;
  const status = Number(obj?.status || obj?.code || 0);
  const msg = String(obj?.message || err || '');
  return (
    status === 429 ||
    /RESOURCE_EXHAUSTED|quota|rate.?limit|exceeded.*limit|too many requests|429/i.test(msg)
  );
}

function extractErrorStatusCode(err: unknown): number | undefined {
  const obj = err as { status?: number; statusCode?: number; code?: number } | null;
  const candidate = Number(obj?.status || obj?.statusCode || obj?.code);
  return Number.isFinite(candidate) && candidate >= 100 && candidate < 600 ? candidate : undefined;
}

function trackCallStart(): void {
  syncDayRollover();
  const now = Date.now();
  telemetry.callsToday += 1;
  telemetry.minuteTimestamps.push(now);
  pruneMinuteWindow(now);
}

function trackCallSuccess(model: string, elapsedMs: number, usedFallback: boolean): void {
  syncDayRollover();
  telemetry.succeededCount += 1;
  telemetry.lastModelUsed = model;
  telemetry.lastLatencyMs = elapsedMs;
  telemetry.totalLatencyMs += elapsedMs;
  if (usedFallback) telemetry.fallbackCount += 1;
}

function trackCallError(model: string, err: unknown): boolean {
  syncDayRollover();
  telemetry.failedCount += 1;
  const quotaHit = isQuotaLikeError(err);
  if (quotaHit) {
    telemetry.rateLimitedCount += 1;
    telemetry.lastQuotaErrorAt = new Date().toISOString();
  }
  const msg = (err instanceof Error ? err.message : String(err)).slice(0, 220);
  recordKromaError({
    model,
    statusCode: extractErrorStatusCode(err) ?? (quotaHit ? 429 : undefined),
    code: quotaHit ? 'RESOURCE_EXHAUSTED' : err instanceof GeminiTimeoutError ? 'TIMEOUT' : 'API_ERROR',
    message: msg,
    isQuotaError: quotaHit,
  });
  return quotaHit;
}

export function getKromaUsageSummary() {
  syncDayRollover();
  const callsLastMinute = pruneMinuteWindow();
  const quotaPctDay = Math.min(100, Math.round((telemetry.callsToday / SOFT_DAILY_LIMIT) * 100));
  const avgLatencyMs =
    telemetry.succeededCount > 0 ? Math.round(telemetry.totalLatencyMs / telemetry.succeededCount) : 0;
  const lastQuotaMs = telemetry.lastQuotaErrorAt ? Date.parse(telemetry.lastQuotaErrorAt) : 0;
  const recentQuotaHit = lastQuotaMs > 0 && Date.now() - lastQuotaMs < 10 * 60_000;
  const quotaExhausted =
    recentQuotaHit || telemetry.callsToday >= SOFT_DAILY_LIMIT || callsLastMinute >= SOFT_MINUTE_LIMIT;
  const quotaWarning = !quotaExhausted && (quotaPctDay >= 80 || callsLastMinute >= Math.floor(SOFT_MINUTE_LIMIT * 0.8));

  let status: KromaHqSnapshot['status'] = 'online';
  if (!isGeminiConfigured()) {
    status = 'unconfigured';
  } else if (quotaExhausted) {
    status = 'quota_limited';
  } else if (
    telemetry.recentErrors.length > 0 &&
    Date.now() - Date.parse(telemetry.recentErrors[0].createdAt) < 5 * 60_000
  ) {
    status = 'degraded';
  }

  return {
    status,
    usage: {
      dayKey: telemetry.dayKey,
      callsToday: telemetry.callsToday,
      callsLastMinute,
      softDailyLimit: SOFT_DAILY_LIMIT,
      softMinuteLimit: SOFT_MINUTE_LIMIT,
      succeededCount: telemetry.succeededCount,
      failedCount: telemetry.failedCount,
      rateLimitedCount: telemetry.rateLimitedCount,
      fallbackCount: telemetry.fallbackCount,
      avgLatencyMs,
      lastLatencyMs: telemetry.lastLatencyMs,
      quotaPctDay,
      quotaExhausted,
      quotaWarning,
      lastQuotaErrorAt: telemetry.lastQuotaErrorAt,
    },
    lastModelUsed: telemetry.lastModelUsed,
    recentActions: telemetry.recentActions,
    recentErrors: telemetry.recentErrors,
  };
}

export function isGeminiConfigured(): boolean {
  return Boolean(process.env['GEMINI_API_KEY']?.trim());
}

/**
 * Normalizes Portuguese text to catch accents, punctuation bypasses, leet-speak
 * (e.g., p0rr@, c@r@lh0, v.s.f), and stretched characters (pooooorra).
 */
function normalizeForModeration(raw: string): string {
  const lowered = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

  const deLeeted = lowered
    .replace(/[@4]/g, 'a')
    .replace(/3/g, 'e')
    .replace(/[1!|]/g, 'i')
    .replace(/0/g, 'o')
    .replace(/[$5]/g, 's')
    .replace(/7/g, 't')
    .replace(/[*._\-+~`]/g, '');

  const spaced = lowered
    .replace(/[@4]/g, 'a')
    .replace(/3/g, 'e')
    .replace(/[1!|]/g, 'i')
    .replace(/0/g, 'o')
    .replace(/[$5]/g, 's')
    .replace(/7/g, 't')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/(.)\1{2,}/g, '$1$1')
    .replace(/\s+/g, ' ')
    .trim();

  const compact = deLeeted.replace(/[^a-z0-9]/g, '').replace(/(.)\1{2,}/g, '$1$1');
  return `${spaced} || ${compact}`;
}

const EXPLICIT_PROFANITY_PATTERNS: Array<{ re: RegExp; category: string; risk: 'medium' | 'high'; reason: string }> = [
  {
    re: /\b(se\s*mat[ae]|vai\s*morrer|vou\s*te\s*matar|tomara\s*que\s*morr[ae]|estupr\w*|pedofil\w*|nazist\w*|macac[oa]\s*(?:imund|nojent|burr|lixo)|preto\s*imundo|crioul[oa]|viad[oa]\s*(?:lixo|nojent|burr)|travec[oa]|sapat[ao]\w*)\b/,
    category: 'odio_ameaca',
    risk: 'high',
    reason: 'Linguagem de ódio, ameaça ou assédio grave detectada automaticamente.',
  },
  {
    re: /\b(porr[ae]|caralh[oa]|karalh[oa]|krl|crlh?|fod[ae]r?|fud[ae]r?|fod[ae]se|foda\s*se|fds|pqp|fdp|vsf|vtnc|tnc|bct|bucet[ae]|xot[ae]|xoxot[ae]|piroca|cacete|punhet[ae]|boquet[ae]|merd[ae]|bost[ae]|arrombad[oa]|vagabund[oa]|desgrac[ae]\w*|filh[oa]\s*d[ae]\s*put[ae]|vai\s*toma[r]?\s*no\s*cu|vai\s*se\s*fod[ae]r?|vai\s*se\s*fud[ae]r?|vai\s*pro\s*inferno|vai\s*p[a']?\s*put[ae]|pau\s*no\s*cu|pnc|cuzao|cuz[oa]o|put[ae]\s*que\s*pariu|put[ae]\s*merd[ae]|putinh[ae]|corno|corninh[oa]|escroto|escrot[ae]|babaca|otari[oa]|imbecil|retardad[oa]|debil\s*mental|nojent[oa]|verme|lixo\s*humano|seu\s*lixo|sua\s*lixo|edit\s*lixo|canal\s*lixo|vai\s*toma\s*nu\s*cu|chupa\s*minha|chupa\s*meu)\b/,
    category: 'palavrao_ofensa',
    risk: 'high',
    reason: 'Palavrão ou xingamento detectado pelo filtro imediato do chat.',
  },
  {
    re: /\b(idiota|burr[oa]|inutil|fracassad[oa]|horrivel\s*mesmo|vai\s*tomar|tmnc|pqpp|krlh|bsta|m3rda|puta|putão|viado|boiola|bicha|piranha|vadia|quenga|rapariga|safad[oa]\s*desgrac|chup[ae]\s*rola)\b/,
    category: 'ofensa',
    risk: 'medium',
    reason: 'Ofensa ou termo inadequado retido para avaliação da moderação.',
  },
  {
    re: /\b(v\s+t\s+n\s+c|v\s+s\s+f|f\s+d\s+p|p\s+q\s+p|t\s+m\s+n\s+c|p\s+n\s+c|k\s+r\s+l|filh[oa]\s*d[ae]\s*p)\b/,
    category: 'palavrao_evasao',
    risk: 'high',
    reason: 'Sigla ofensiva ou tentativa de burlar o filtro detectada automaticamente.',
  },
  {
    re: /\b(pix\s*gratis|dinheiro\s*facil|ganhe\s*dinheiro|compre\s*voto|comprar\s*voto|bot\s*de\s*voto|voto\s*pago|link\s*na\s*bio\s*pix|urubu\s*do\s*pix|tigrinho|fortune\s*tiger|casa\s*de\s*aposta|bit\.ly\/|tinyurl\.com\/)\b/,
    category: 'spam_golpe',
    risk: 'high',
    reason: 'Possível spam, link suspeito ou tentativa de fraude detectada.',
  },
];

const COMPACT_BYPASS_PATTERNS: Array<{ re: RegExp; category: string; risk: 'medium' | 'high'; reason: string }> = [
  {
    re: /(porra|caralho|karalho|arrombad[oa]|vagabund[oa]|desgracad[oa]|buceta|xoxota|piroca|boquete|punheta|filhodaputa|filhadaputa|vaitomarnocu|vaisefoder|vaisefuder|putaquepariu|cuzao|desgraca|tigrinho|urubudopix|botdevoto)/,
    category: 'palavrao_evasao',
    risk: 'high',
    reason: 'Palavrão ou tentativa de burlar o filtro detectada automaticamente.',
  },
];

export function detectExplicitViolation(rawMessage: string): AiModerationVerdict | null {
  const clean = (rawMessage || '').trim();
  if (!clean) return null;

  const combined = normalizeForModeration(clean);
  const [spaced, compact] = combined.split(' || ');

  for (const rule of EXPLICIT_PROFANITY_PATTERNS) {
    if (rule.re.test(spaced)) {
      return {
        action: 'hold',
        risk: rule.risk,
        category: rule.category,
        reason: rule.reason,
      };
    }
  }

  for (const rule of COMPACT_BYPASS_PATTERNS) {
    if (rule.re.test(compact)) {
      return {
        action: 'hold',
        risk: rule.risk,
        category: rule.category,
        reason: rule.reason,
      };
    }
  }

  return null;
}

function createGeminiClient(timeoutMs: number): GoogleGenAI {
  const apiKey = process.env['GEMINI_API_KEY']?.trim();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY não configurada no servidor.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      timeout: timeoutMs,
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function withDeadline<T>(
  promise: Promise<T>,
  timeoutMs: number,
  message: string,
  externalSignal?: AbortSignal,
): Promise<T> {
  if (externalSignal?.aborted) {
    throw new Error('REQUEST_ABORTED');
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  let onAbort: (() => void) | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new GeminiTimeoutError(message)), timeoutMs);
        if (externalSignal) {
          onAbort = () => reject(new Error('REQUEST_ABORTED'));
          externalSignal.addEventListener('abort', onAbort, { once: true });
        }
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
    if (externalSignal && onAbort) {
      externalSignal.removeEventListener('abort', onAbort);
    }
  }
}

function createLinkedAbortController(timeoutMs: number, externalSignal?: AbortSignal): {
  controller: AbortController;
  cleanup: () => void;
} {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    if (!controller.signal.aborted) {
      controller.abort(new GeminiTimeoutError('Tempo limite excedido neste modelo.'));
    }
  }, timeoutMs);
  const onExternal = () => {
    if (!controller.signal.aborted) {
      controller.abort(new Error('REQUEST_ABORTED'));
    }
  };
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort(new Error('REQUEST_ABORTED'));
    } else {
      externalSignal.addEventListener('abort', onExternal, { once: true });
    }
  }
  return {
    controller,
    cleanup: () => {
      clearTimeout(timer);
      if (externalSignal) {
        externalSignal.removeEventListener('abort', onExternal);
      }
    },
  };
}

function safeParseJsonObject(raw: string | undefined): Record<string, unknown> {
  const cleaned = (raw || '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  if (!cleaned) return {};
  const tryParse = (str: string): Record<string, unknown> | null => {
    try {
      const parsed = JSON.parse(str);
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
    } catch {
      try {
        const sanitized = str.replace(/,\s*([}\]])/g, '$1');
        const parsed = JSON.parse(sanitized);
        return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
      } catch {
        return null;
      }
    }
  };

  const direct = tryParse(cleaned);
  if (direct) return direct;

  const match = cleaned.match(/\{[\s\S]*\}/);
  if (match) {
    const extracted = tryParse(match[0]);
    if (extracted) return extracted;
  }
  return {};
}

function isValidHexColor(val: unknown): val is string {
  return typeof val === 'string' && /^#[0-9a-fA-F]{6}$/.test(val.trim());
}

const VALID_ATMOSPHERE_MOTIONS = new Set<AtmosphereMotion>([
  'fall',
  'rise',
  'drift',
  'diagonal',
  'orbit',
  'pulse',
]);

const VALID_ATMOSPHERE_SHAPES = new Set<AtmosphereShape>([
  'orb',
  'petal',
  'spark',
  'diamond',
  'ring',
  'heart',
  'glyph',
]);

function clampNumber(val: unknown, min: number, max: number, fallback: number): number {
  const n = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n * 100) / 100));
}

function stripUnsafeChars(raw: string): string {
  // Strip control characters and invisible direction overrides while preserving Unicode emojis/symbols
  let out = '';
  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i);
    if (code >= 0x20 && code !== 0x7f) {
      out += raw[i];
    }
  }
  return out;
}

export function sanitizeCustomThemeAtmosphere(
  raw: unknown,
  fallbackAccent = '#fbbf24',
): CustomThemeAtmosphere | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  const enabled = obj['enabled'] !== false;

  const rawShape = typeof obj['shape'] === 'string' ? obj['shape'].trim().toLowerCase() : 'orb';
  const shape: AtmosphereShape = VALID_ATMOSPHERE_SHAPES.has(rawShape as AtmosphereShape)
    ? (rawShape as AtmosphereShape)
    : 'orb';

  const rawMotion = typeof obj['motion'] === 'string' ? obj['motion'].trim().toLowerCase() : 'fall';
  const motion: AtmosphereMotion = VALID_ATMOSPHERE_MOTIONS.has(rawMotion as AtmosphereMotion)
    ? (rawMotion as AtmosphereMotion)
    : 'fall';

  const rawDensity = typeof obj['density'] === 'string' ? obj['density'].trim().toLowerCase() : 'balanced';
  const density: CustomThemeAtmosphere['density'] =
    rawDensity === 'subtle' || rawDensity === 'rich' ? rawDensity : 'balanced';

  const colors = Array.isArray(obj['colors'])
    ? obj['colors']
        .filter((c): c is string => isValidHexColor(c))
        .map((c) => c.trim())
        .slice(0, 5)
    : [];

  const glyphs = Array.isArray(obj['glyphs'])
    ? obj['glyphs']
        .filter((g): g is string => typeof g === 'string' && g.trim().length > 0)
        .map((g) => stripUnsafeChars(g.trim()).slice(0, 6))
        .filter((g) => g.length > 0)
        .slice(0, 8)
    : undefined;

  const topBarColors = Array.isArray(obj['topBarColors'])
    ? obj['topBarColors']
        .filter((c): c is string => isValidHexColor(c))
        .map((c) => c.trim())
        .slice(0, 6)
    : undefined;

  const safeLabel =
    typeof obj['label'] === 'string' && obj['label'].trim()
      ? stripUnsafeChars(obj['label'].trim()).slice(0, 42)
      : 'Atmosfera personalizada';

  const burstLabel =
    typeof obj['burstLabel'] === 'string' && obj['burstLabel'].trim()
      ? stripUnsafeChars(obj['burstLabel'].trim()).slice(0, 28)
      : undefined;

  return {
    enabled,
    label: safeLabel,
    shape: shape === 'glyph' && (!glyphs || glyphs.length === 0) ? 'spark' : shape,
    ...(glyphs && glyphs.length > 0 ? { glyphs } : {}),
    colors: colors.length > 0 ? colors : [fallbackAccent, '#f8fafc'],
    motion,
    density,
    speed: clampNumber(obj['speed'], 0.35, 2.4, 0.9),
    size: clampNumber(obj['size'], 0.6, 2.0, 1.0),
    sway: clampNumber(obj['sway'], 0, 1.6, 0.65),
    glow: obj['glow'] !== false,
    twinkle: Boolean(obj['twinkle']),
    spin: Boolean(obj['spin']),
    opacity: clampNumber(obj['opacity'], 0.2, 0.95, 0.72),
    wind: clampNumber(obj['wind'], -1.2, 1.2, 0.15),
    ...(topBarColors && topBarColors.length > 0 ? { topBarColors } : {}),
    ...(obj['interactiveBurst'] ? { interactiveBurst: true, ...(burstLabel ? { burstLabel } : {}) } : {}),
  };
}

export function sanitizeCustomSiteTheme(raw: unknown): CustomSiteTheme | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  const name = typeof obj['name'] === 'string' ? obj['name'].trim().slice(0, 42) : '';
  if (!name) return undefined;

  const mode: 'dark' | 'light' = obj['mode'] === 'light' ? 'light' : 'dark';
  const bg = isValidHexColor(obj['bg']) ? obj['bg'].trim() : mode === 'light' ? '#f6f5f0' : '#08090d';
  const surface = isValidHexColor(obj['surface'])
    ? obj['surface'].trim()
    : mode === 'light'
      ? '#ffffff'
      : '#101219';
  const surfaceAlt = isValidHexColor(obj['surfaceAlt'])
    ? obj['surfaceAlt'].trim()
    : mode === 'light'
      ? '#eae6db'
      : '#181c26';
  const text = isValidHexColor(obj['text']) ? obj['text'].trim() : mode === 'light' ? '#171717' : '#f4f4f5';
  const textMuted = isValidHexColor(obj['textMuted'])
    ? obj['textMuted'].trim()
    : mode === 'light'
      ? '#52525b'
      : '#a1a1aa';
  const accent = isValidHexColor(obj['accent']) ? obj['accent'].trim() : '#f59e0b';
  const accentHover = isValidHexColor(obj['accentHover']) ? obj['accentHover'].trim() : accent;
  const accentContrast = isValidHexColor(obj['accentContrast'])
    ? obj['accentContrast'].trim()
    : mode === 'light'
      ? '#ffffff'
      : '#09090b';
  const border =
    typeof obj['border'] === 'string' && obj['border'].trim().length >= 4
      ? obj['border'].trim().slice(0, 48)
      : mode === 'light'
        ? 'rgba(23, 23, 23, 0.16)'
        : 'rgba(255, 255, 255, 0.14)';
  const borderStrong =
    typeof obj['borderStrong'] === 'string' && obj['borderStrong'].trim().length >= 4
      ? obj['borderStrong'].trim().slice(0, 48)
      : accent;

  const slug = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 28);

  const rawId = typeof obj['id'] === 'string' ? obj['id'].trim() : '';
  const id =
    rawId && /^custom[-_][a-z0-9_-]{2,40}$/.test(rawId)
      ? rawId
      : `custom-${slug || 'tema'}-${Math.random().toString(36).slice(2, 6)}`;

  const atmosphere = sanitizeCustomThemeAtmosphere(obj['atmosphere'], accent);

  return {
    id,
    name,
    subtitle:
      typeof obj['subtitle'] === 'string' && obj['subtitle'].trim()
        ? obj['subtitle'].trim().slice(0, 64)
        : 'Tema personalizado do CAMP JP',
    badge:
      typeof obj['badge'] === 'string' && obj['badge'].trim()
        ? obj['badge'].trim().slice(0, 16)
        : 'Custom',
    mode,
    swatches: [bg, surface, accent],
    bg,
    surface,
    surfaceAlt,
    text,
    textMuted,
    accent,
    accentHover,
    accentContrast,
    border,
    borderStrong,
    ...(atmosphere ? { atmosphere } : {}),
    featureTitle:
      typeof obj['featureTitle'] === 'string' && obj['featureTitle'].trim()
        ? obj['featureTitle'].trim().slice(0, 40)
        : 'Criação própria',
    featureDescription:
      typeof obj['featureDescription'] === 'string' && obj['featureDescription'].trim()
        ? obj['featureDescription'].trim().slice(0, 140)
        : 'Tema exclusivo criado pela organização com apoio da Kroma.',
    createdAtIso: typeof obj['createdAtIso'] === 'string' ? obj['createdAtIso'] : new Date().toISOString(),
    createdByAi: Boolean(obj['createdByAi']),
  };
}

const VALID_ADMIN_TABS = new Set([
  'overview',
  'ai',
  'kroma-hq',
  'themes',
  'broadcast',
  'voting',
  'groups',
  'knockout',
  'bracket',
  'participants',
  'registrations',
  'community',
  'settings',
  'system',
  'feedback',
]);

const VALID_CHAT_ACTIONS = new Set(['close', 'open', 'lock', 'unlock', 'clear']);

export function sanitizeAiChatAction(
  raw: unknown,
): { action: 'close' | 'open' | 'lock' | 'unlock' | 'clear'; reason?: string } | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  const act = typeof obj['action'] === 'string' ? obj['action'].trim().toLowerCase() : '';
  if (!VALID_CHAT_ACTIONS.has(act)) return undefined;
  const reason =
    typeof obj['reason'] === 'string' && obj['reason'].trim()
      ? obj['reason'].trim().slice(0, 120)
      : undefined;
  return {
    action: act as 'close' | 'open' | 'lock' | 'unlock' | 'clear',
    reason,
  };
}

const VALID_TOURNAMENT_ACTIONS = new Set(['auto_advance', 'publish_knockout', 'sync_focus']);
const VALID_TOURNAMENT_STAGES = new Set([
  'round_of_32',
  'round_of_16',
  'quarterfinals',
  'semifinals',
  'final',
  'tiebreaker',
  'all',
]);

export function sanitizeAiTournamentAction(
  raw: unknown,
): AiSuggestedTournamentAction | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  const act = typeof obj['action'] === 'string' ? obj['action'].trim().toLowerCase() : '';
  if (!VALID_TOURNAMENT_ACTIONS.has(act)) return undefined;
  const stageRaw = typeof obj['stage'] === 'string' ? obj['stage'].trim().toLowerCase() : '';
  const stage = VALID_TOURNAMENT_STAGES.has(stageRaw)
    ? (stageRaw as KnockoutStage | 'all')
    : undefined;
  const reason =
    typeof obj['reason'] === 'string' && obj['reason'].trim()
      ? obj['reason'].trim().slice(0, 140)
      : undefined;
  return {
    action: act as AiSuggestedTournamentAction['action'],
    stage,
    reason,
  };
}

export function sanitizeAiRole(raw: unknown):
  | {
      name: string;
      displayTag: string;
      color: string;
      priority: number;
      permissions: {
        canSendWhenLocked: boolean;
        canBypassSlowMode: boolean;
        canDeleteMessages: boolean;
        canMuteUsers: boolean;
        highlightMessages: boolean;
      };
    }
  | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  const name = typeof obj['name'] === 'string' ? obj['name'].trim().slice(0, 36) : '';
  if (!name) return undefined;
  const displayTag =
    typeof obj['displayTag'] === 'string' && obj['displayTag'].trim()
      ? obj['displayTag'].trim().slice(0, 20)
      : name.toUpperCase().slice(0, 16);
  const rawColor = typeof obj['color'] === 'string' ? obj['color'].trim() : '';
  const color = /^#[0-9a-fA-F]{6}$/.test(rawColor) ? rawColor : '#f59e0b';
  const priorityRaw = typeof obj['priority'] === 'number' && Number.isFinite(obj['priority'])
    ? Math.round(obj['priority'])
    : 20;
  const priority = Math.max(1, Math.min(100, priorityRaw));
  const p = (obj['permissions'] && typeof obj['permissions'] === 'object'
    ? obj['permissions']
    : {}) as Record<string, unknown>;
  return {
    name,
    displayTag,
    color,
    priority,
    permissions: {
      canSendWhenLocked: Boolean(p['canSendWhenLocked']),
      canBypassSlowMode: Boolean(p['canBypassSlowMode']),
      canDeleteMessages: Boolean(p['canDeleteMessages']),
      canMuteUsers: Boolean(p['canMuteUsers']),
      highlightMessages: Boolean(p['highlightMessages']),
    },
  };
}

const VALID_REG_MODES = new Set(['open', 'paused', 'finished']);
const VALID_VOTING_SCOPES = new Set<VotingFocusScope>([
  'groups',
  'round_of_32',
  'round_of_16',
  'quarterfinals',
  'semifinals',
  'final',
  'knockout',
]);
const REGULATION_KEYS: Array<keyof RegulationSections> = [
  'generalRules',
  'participationRules',
  'evaluationCriteria',
  'groupFormat',
  'votingFormat',
  'tiebreakers',
  'schedule',
  'disqualificationRules',
];

export function sanitizeAiConfigPatch(raw: unknown): AiConfigPatch | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  const patch: AiConfigPatch = {};

  const rawTitle =
    typeof obj['title'] === 'string' && obj['title'].trim()
      ? obj['title'].trim()
      : typeof obj['championshipName'] === 'string' && obj['championshipName'].trim()
        ? obj['championshipName'].trim()
        : '';
  if (rawTitle) {
    patch.title = rawTitle.slice(0, 80);
  }
  if (typeof obj['edition'] === 'string' && obj['edition'].trim()) {
    patch.edition = obj['edition'].trim().slice(0, 32);
  }
  if (typeof obj['description'] === 'string' && obj['description'].trim()) {
    patch.description = obj['description'].trim().slice(0, 320);
  }
  if (typeof obj['heroBadgeLabel'] === 'string') {
    patch.heroBadgeLabel = obj['heroBadgeLabel'].trim().slice(0, 64);
  }
  if (typeof obj['heroTagline'] === 'string') {
    patch.heroTagline = obj['heroTagline'].trim().slice(0, 180);
  }
  if (typeof obj['publicVoteBannerText'] === 'string') {
    patch.publicVoteBannerText = obj['publicVoteBannerText'].trim().slice(0, 200);
  }
  if (
    typeof obj['minWatchSecondsBeforeVote'] === 'number' &&
    Number.isFinite(obj['minWatchSecondsBeforeVote'])
  ) {
    patch.minWatchSecondsBeforeVote = Math.max(
      0,
      Math.min(120, Math.round(obj['minWatchSecondsBeforeVote'])),
    );
  }
  if (typeof obj['liveChatEnabled'] === 'boolean') {
    patch.liveChatEnabled = obj['liveChatEnabled'];
  }
  if (typeof obj['liveChatOpen'] === 'boolean') {
    patch.liveChatOpen = obj['liveChatOpen'];
  }
  if (typeof obj['liveChatLocked'] === 'boolean') {
    patch.liveChatLocked = obj['liveChatLocked'];
  }
  if (typeof obj['chatAutoAvatarByHandle'] === 'boolean') {
    patch.chatAutoAvatarByHandle = obj['chatAutoAvatarByHandle'];
  }
  if (
    typeof obj['liveChatSlowModeSeconds'] === 'number' &&
    Number.isFinite(obj['liveChatSlowModeSeconds'])
  ) {
    patch.liveChatSlowModeSeconds = Math.max(
      0,
      Math.min(120, Math.round(obj['liveChatSlowModeSeconds'])),
    );
  }
  if (typeof obj['maintenanceMode'] === 'boolean') {
    patch.maintenanceMode = obj['maintenanceMode'];
  }
  if (typeof obj['maintenanceMessage'] === 'string') {
    patch.maintenanceMessage = obj['maintenanceMessage'].trim().slice(0, 220);
  }
  if (typeof obj['countdownLabel'] === 'string' && obj['countdownLabel'].trim()) {
    patch.countdownLabel = obj['countdownLabel'].trim().slice(0, 120);
  }
  if (typeof obj['countdownEndsAt'] === 'string' && obj['countdownEndsAt'].trim()) {
    const ms = Date.parse(obj['countdownEndsAt'].trim());
    if (Number.isFinite(ms)) {
      patch.countdownEndsAt = new Date(ms).toISOString();
    }
  }
  if (typeof obj['registrationOpen'] === 'boolean') {
    patch.registrationOpen = obj['registrationOpen'];
  }
  if (typeof obj['registrationStatus'] === 'string' && VALID_REG_MODES.has(obj['registrationStatus'])) {
    patch.registrationStatus = obj['registrationStatus'] as 'open' | 'paused' | 'finished';
  }
  if (typeof obj['preRegistrationOpen'] === 'boolean') {
    patch.preRegistrationOpen = obj['preRegistrationOpen'];
  }
  if (typeof obj['preRegistrationHidden'] === 'boolean') {
    patch.preRegistrationHidden = obj['preRegistrationHidden'];
  }
  if (typeof obj['preRegistrationLimit'] === 'number' && Number.isFinite(obj['preRegistrationLimit'])) {
    patch.preRegistrationLimit = Math.max(0, Math.min(500, Math.round(obj['preRegistrationLimit'])));
  }
  if (typeof obj['preRegistrationTitle'] === 'string' && obj['preRegistrationTitle'].trim()) {
    patch.preRegistrationTitle = obj['preRegistrationTitle'].trim().slice(0, 100);
  }
  if (typeof obj['preRegistrationDescription'] === 'string') {
    patch.preRegistrationDescription = obj['preRegistrationDescription'].trim().slice(0, 260);
  }
  if (typeof obj['votingFocusMode'] === 'boolean') {
    patch.votingFocusMode = obj['votingFocusMode'];
  }
  if (typeof obj['votingFocusEnabled'] === 'boolean') {
    patch.votingFocusEnabled = obj['votingFocusEnabled'];
  }
  if (
    typeof obj['votingFocusScope'] === 'string' &&
    VALID_VOTING_SCOPES.has(obj['votingFocusScope'] as VotingFocusScope)
  ) {
    patch.votingFocusScope = obj['votingFocusScope'] as VotingFocusScope;
  }
  if (typeof obj['knockoutUnlocked'] === 'boolean') {
    patch.knockoutUnlocked = obj['knockoutUnlocked'];
  }
  if (typeof obj['autoSortOpenGroupsFirst'] === 'boolean') {
    patch.autoSortOpenGroupsFirst = obj['autoSortOpenGroupsFirst'];
  }
  if (typeof obj['hideHomeVideosShowcase'] === 'boolean') {
    patch.hideHomeVideosShowcase = obj['hideHomeVideosShowcase'];
  }
  if (typeof obj['shuffleHomeVideosShowcase'] === 'boolean') {
    patch.shuffleHomeVideosShowcase = obj['shuffleHomeVideosShowcase'];
  }
  if (typeof obj['showPartnersCorner'] === 'boolean') {
    patch.showPartnersCorner = obj['showPartnersCorner'];
  }
  if (typeof obj['customFooterNote'] === 'string') {
    patch.customFooterNote = obj['customFooterNote'].trim().slice(0, 160);
  }
  if (obj['regulation'] && typeof obj['regulation'] === 'object') {
    const rawReg = obj['regulation'] as Record<string, unknown>;
    const cleanReg: Partial<RegulationSections> = {};
    for (const key of REGULATION_KEYS) {
      if (typeof rawReg[key] === 'string' && rawReg[key].trim()) {
        cleanReg[key] = (rawReg[key] as string).trim().slice(0, 1800);
      }
    }
    if (Object.keys(cleanReg).length > 0) {
      patch.regulation = cleanReg;
    }
  }

  return Object.keys(patch).length > 0 ? patch : undefined;
}

const VALID_STAGE_CUE_PRESETS = new Set<StageCuePreset>([
  'oitavas_start',
  'oitavas_end',
  'voting_open',
  'quartas_start',
  'semis_start',
  'final_start',
  'ny_teaser',
  'custom',
]);
const VALID_STAGE_CUE_THEMES = new Set<StageCueTheme>([
  'gold',
  'crimson',
  'emerald',
  'cinema',
  'newyear',
]);

export function sanitizeAiStageCue(raw: unknown): AiSuggestedStageCue | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  const title = typeof obj['title'] === 'string' ? obj['title'].trim().slice(0, 90) : '';
  if (!title) return undefined;
  const presetRaw = typeof obj['preset'] === 'string' ? obj['preset'].trim() : 'custom';
  const preset: StageCuePreset = VALID_STAGE_CUE_PRESETS.has(presetRaw as StageCuePreset)
    ? (presetRaw as StageCuePreset)
    : 'custom';
  const themeRaw = typeof obj['theme'] === 'string' ? obj['theme'].trim() : 'gold';
  const theme: StageCueTheme = VALID_STAGE_CUE_THEMES.has(themeRaw as StageCueTheme)
    ? (themeRaw as StageCueTheme)
    : 'gold';
  const rawRoute = typeof obj['ctaRoute'] === 'string' ? obj['ctaRoute'].trim() : '';
  const ctaRoute = rawRoute && rawRoute.startsWith('/') ? rawRoute.slice(0, 80) : undefined;
  const durationRaw =
    typeof obj['durationSec'] === 'number' && Number.isFinite(obj['durationSec'])
      ? Math.round(obj['durationSec'])
      : 14;
  return {
    preset,
    badge:
      typeof obj['badge'] === 'string' && obj['badge'].trim()
        ? obj['badge'].trim().slice(0, 28)
        : 'AO VIVO',
    title,
    subtitle:
      typeof obj['subtitle'] === 'string' ? obj['subtitle'].trim().slice(0, 180) : '',
    theme,
    durationSec: Math.max(5, Math.min(60, durationRaw)),
    ctaLabel:
      typeof obj['ctaLabel'] === 'string' && obj['ctaLabel'].trim()
        ? obj['ctaLabel'].trim().slice(0, 32)
        : undefined,
    ctaRoute,
    pinned: Boolean(obj['pinned']),
  };
}

export function sanitizeAiAnnouncement(raw: unknown): AiSuggestedAnnouncement | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  const title = typeof obj['title'] === 'string' ? obj['title'].trim().slice(0, 90) : '';
  const message = typeof obj['message'] === 'string' ? obj['message'].trim().slice(0, 420) : '';
  if (!title || !message) return undefined;
  const badge =
    typeof obj['badge'] === 'string' && obj['badge'].trim()
      ? obj['badge'].trim().slice(0, 24)
      : 'Aviso Oficial';
  const ctaLabel =
    typeof obj['ctaLabel'] === 'string' && obj['ctaLabel'].trim()
      ? obj['ctaLabel'].trim().slice(0, 32)
      : 'Ver Mata-Mata';
  const rawRoute = typeof obj['ctaRoute'] === 'string' ? obj['ctaRoute'].trim() : '/chaveamento';
  const ctaRoute = rawRoute.startsWith('/') ? rawRoute.slice(0, 80) : '/chaveamento';
  return {
    badge,
    title,
    message,
    ctaLabel,
    ctaRoute,
    pinned: Boolean(obj['pinned']),
  };
}

export function sanitizeAiFollowUps(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const cleaned = raw
    .map((item) => (typeof item === 'string' ? item.trim().slice(0, 72) : ''))
    .filter((item) => item.length >= 4)
    .slice(0, 3);
  return cleaned.length > 0 ? cleaned : undefined;
}

export function sanitizeAiHistory(raw: unknown): AiConversationTurn[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (item): item is { role: unknown; text: unknown } =>
        Boolean(item) && typeof item === 'object',
    )
    .map((item) => ({
      role: item.role === 'assistant' ? ('assistant' as const) : ('user' as const),
      text: typeof item.text === 'string' ? item.text.trim().slice(0, 1200) : '',
    }))
    .filter((turn) => turn.text.length > 0)
    .slice(-10);
}

export async function pingKromaModel(): Promise<{ ok: boolean; model: string; elapsedMs: number; message: string }> {
  if (!isGeminiConfigured()) {
    return {
      ok: false,
      model: GEMINI_MODEL,
      elapsedMs: 0,
      message: 'Chave da IA não está configurada no servidor.',
    };
  }
  const startedAt = Date.now();
  trackCallStart();
  try {
    const ai = createGeminiClient(PING_TIMEOUT_MS);
    const res = await withDeadline(
      ai.interactions.create({
        model: GEMINI_MODEL,
        store: false,
        input: 'Responda apenas: OK',
        generation_config: { thinking_level: 'minimal' },
      }),
      PING_TIMEOUT_MS,
      'Tempo limite no teste rápido da Kroma.',
    );
    const elapsedMs = Date.now() - startedAt;
    trackCallSuccess(GEMINI_MODEL, elapsedMs, false);
    recordKromaAction({
      kind: 'ping',
      summary: 'Teste de conexão da Kroma concluído',
      detail: `Resposta: "${(res.output_text || 'OK').trim().slice(0, 24)}"`,
      model: GEMINI_MODEL,
      elapsedMs,
    });
    return {
      ok: true,
      model: GEMINI_MODEL,
      elapsedMs,
      message: `Kroma online e respondendo em ${(elapsedMs / 1000).toFixed(1)}s.`,
    };
  } catch (err) {
    const elapsedMs = Date.now() - startedAt;
    const quotaHit = trackCallError(GEMINI_MODEL, err);
    return {
      ok: false,
      model: GEMINI_MODEL,
      elapsedMs,
      message: quotaHit
        ? 'Limite de uso da API Gemini atingido no momento.'
        : err instanceof Error
          ? err.message
          : 'Falha ao conectar com a Kroma.',
    };
  }
}

export async function moderateChatMessageWithAi(params: {
  channelName: string;
  message: string;
}): Promise<AiModerationVerdict> {
  const localVerdict = detectExplicitViolation(params.message);
  if (localVerdict) {
    recordKromaAction({
      kind: 'moderacao',
      summary: `Filtro imediato reteve msg de ${params.channelName.slice(0, 24)}`,
      detail: localVerdict.category,
      model: 'filtro-local',
      elapsedMs: 1,
    });
    return localVerdict;
  }

  trackCallStart();
  const startedAt = Date.now();
  const ai = createGeminiClient(MODERATION_TIMEOUT_MS);
  const prompt = `Autor: "${params.channelName.slice(0, 48)}"
Mensagem: "${params.message.slice(0, 280)}"
Marque "hold" se houver ofensas, humilhação, bullying, discurso de ódio, ameaças, conteúdo sexual/gore ou spam/golpe. Torcida saudável ("brabo", "amassou", "edit insana", "kk", "salve") = "allow".`;

  try {
    const interaction = await withDeadline(
      ai.interactions.create({
        model: GEMINI_MODEL,
        store: false,
        system_instruction:
          'Moderador justo e rápido do chat CAMP JP (@JPEdits00). Responda APENAS o JSON do schema com motivo curto em pt-BR.',
        input: prompt,
        generation_config: {
          thinking_level: 'minimal',
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              action: { type: 'string', enum: ['allow', 'hold'] },
              risk: { type: 'string', enum: ['low', 'medium', 'high'] },
              category: { type: 'string' },
              reason: { type: 'string' },
            },
            required: ['action', 'risk', 'category', 'reason'],
          },
        },
      }),
      MODERATION_TIMEOUT_MS,
      'Tempo limite na moderação da IA.',
    );

    trackCallSuccess(GEMINI_MODEL, Date.now() - startedAt, false);
    const parsed = safeParseJsonObject(interaction.output_text) as Partial<AiModerationVerdict>;
    const action = parsed.action === 'hold' ? 'hold' : 'allow';
    const risk =
      parsed.risk === 'high' || parsed.risk === 'medium' || parsed.risk === 'low'
        ? parsed.risk
        : action === 'hold'
          ? 'medium'
          : 'low';
    if (action === 'hold') {
      recordKromaAction({
        kind: 'moderacao',
        summary: `Kroma reteve msg de ${params.channelName.slice(0, 24)}`,
        detail: parsed.category || 'revisao',
        model: GEMINI_MODEL,
        elapsedMs: Date.now() - startedAt,
      });
    }
    return {
      action,
      risk,
      category:
        typeof parsed.category === 'string' && parsed.category.trim()
          ? parsed.category.trim().slice(0, 40)
          : action === 'hold'
            ? 'revisao'
            : 'seguro',
      reason:
        typeof parsed.reason === 'string' && parsed.reason.trim()
          ? parsed.reason.trim().slice(0, 200)
          : action === 'hold'
            ? 'Mensagem marcada para revisão do organizador.'
            : 'Conteúdo apropriado.',
    };
  } catch (err) {
    trackCallError(GEMINI_MODEL, err);
    throw err;
  }
}

export type KromaRequestIntent = 'chat' | 'theme' | 'action' | 'analysis';

export function detectAiRequestIntent(prompt: string): KromaRequestIntent {
  const norm = prompt
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

  if (
    norm.length <= 28 &&
    /^(oi|ola|opa|e\s*ai|eae|salve|bom\s*dia|boa\s*tarde|boa\s*noite|valeu|obrigad[oa]|ok|show|blz|beleza|tudo\s*bem|como\s*vai)[!?. ]*$/.test(
      norm,
    )
  ) {
    return 'chat';
  }

  if (
    /^\/tema\b|\b(tema|paleta|particula|particulas|atmosfera|efeito\s+de\s+tela|caindo|flutuando|subindo|petala|petalas|sakura|neve|chuva|vagalume|brasas|confete|meteoro|bolhas|halloween|natal|ano\s*novo|cyberpunk|matrix|vaporwave|aurora|estrelas)\b/.test(
      norm,
    )
  ) {
    return 'theme';
  }

  if (
    /^(?:crie|cria|faca|faz|mude|muda|altere|altera|troque|troca|ative|ativa|desative|desativa|feche|fecha|abra|abre|trave|trava|destrave|destrava|limpe|limpa|publique|publica|avance|avanca|sincronize|sincroniza|foque|foca|mande|manda|dispare|dispara|gere|gera|escreva|escreve|redija|poste|posta|coloque|coloca|ponha|poe|bote|bota|tire|tira|ligue|liga|desligue|desliga|configure|configura|ajuste|ajusta|defina|define|atualize|atualiza|reabra|reabre|encerre|encerra|finalize|finaliza|anote|anota|guarde|guarda|salve|salva|lembre|lembra|nao\s+esquece|nao\s+esqueca|memorize|memoriza)\b/.test(
      norm,
    ) ||
    /\b(alterar|altere|mudar|mude|trocar|troque|ativar|ative|desativar|desative|fechar|feche|abrir|abra|travar|trave|destravar|destrave|limpar|limpe|publicar|publique|auto.?completar|avancar|avance|sincronizar|sincronize|focar|foque|criar\s+(?:um\s+)?(?:aviso|anuncio|cargo|telao|banner)|cria\s+(?:um\s+)?(?:aviso|anuncio|cargo|telao|banner)|gerar\s+(?:um\s+)?(?:aviso|anuncio|cargo|telao|banner)|gera\s+(?:um\s+)?(?:aviso|anuncio|cargo|telao|banner)|lembre\s+que|lembra\s+que|nao\s+esquec[ae]|prefiro\s+que|sempre\s+respond[ae]|a\s+partir\s+de\s+agora|guarda\s+na\s+memoria|salve\s+na\s+memoria|salvar\s+memoria|salva\s+memoria|me\s+chame\s+de|modo\s+manutencao|ativar\s+manutencao|ativa\s+manutencao|desativar\s+manutencao|desativa\s+manutencao|modo\s+lento|cronometro|pre.?inscri|dispara[r]?\s+(?:um\s+)?telao|novo\s+cargo|regulamento)\b/.test(
      norm,
    )
  ) {
    return 'action';
  }

  return 'analysis';
}

export function compactAiHistory(
  history: AiConversationTurn[] | undefined,
  maxTotalChars = 3200,
): AiConversationTurn[] {
  if (!history || history.length === 0) return [];
  const recent = history.slice(-8);
  const compacted: AiConversationTurn[] = [];
  let usedChars = 0;

  // Walk newest -> oldest so recent turns always get priority budget
  for (let i = recent.length - 1; i >= 0; i--) {
    const turn = recent[i];
    const ageIndex = recent.length - 1 - i;
    const perTurnCap = ageIndex <= 1 ? 820 : ageIndex <= 3 ? 420 : 240;
    const cleaned = turn.text.replace(/\n{3,}/g, '\n\n').trim().slice(0, perTurnCap);
    if (!cleaned) continue;
    if (usedChars + cleaned.length > maxTotalChars && compacted.length >= 2) break;
    compacted.unshift({
      role: turn.role,
      text: cleaned,
    });
    usedChars += cleaned.length;
  }

  return compacted;
}

const THEME_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    reply: { type: 'string' },
    suggestedTitle: { type: 'string' },
    followUps: { type: 'array', items: { type: 'string' } },
    suggestedTheme: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        subtitle: { type: 'string' },
        badge: { type: 'string' },
        mode: { type: 'string', enum: ['dark', 'light'] },
        bg: { type: 'string' },
        surface: { type: 'string' },
        surfaceAlt: { type: 'string' },
        text: { type: 'string' },
        textMuted: { type: 'string' },
        accent: { type: 'string' },
        accentHover: { type: 'string' },
        accentContrast: { type: 'string' },
        featureTitle: { type: 'string' },
        featureDescription: { type: 'string' },
        atmosphere: {
          type: 'object',
          properties: {
            enabled: { type: 'boolean' },
            label: { type: 'string' },
            shape: {
              type: 'string',
              enum: ['orb', 'petal', 'spark', 'diamond', 'ring', 'heart', 'glyph'],
            },
            glyphs: { type: 'array', items: { type: 'string' } },
            colors: { type: 'array', items: { type: 'string' } },
            motion: {
              type: 'string',
              enum: ['fall', 'rise', 'drift', 'diagonal', 'orbit', 'pulse'],
            },
            density: { type: 'string', enum: ['subtle', 'balanced', 'rich'] },
            speed: { type: 'number' },
            size: { type: 'number' },
            sway: { type: 'number' },
            glow: { type: 'boolean' },
            twinkle: { type: 'boolean' },
            spin: { type: 'boolean' },
            opacity: { type: 'number' },
            wind: { type: 'number' },
            topBarColors: { type: 'array', items: { type: 'string' } },
            interactiveBurst: { type: 'boolean' },
            burstLabel: { type: 'string' },
          },
          required: ['enabled', 'label', 'shape', 'colors', 'motion', 'density'],
        },
      },
      required: ['name', 'mode', 'bg', 'surface', 'accent', 'text', 'atmosphere'],
    },
  },
  required: ['reply', 'suggestedTitle', 'suggestedTheme'],
} as const;

const FULL_ACTION_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    reply: { type: 'string' },
    suggestedTitle: { type: 'string' },
    recommendedTab: { type: 'string' },
    recommendedSub: { type: 'string' },
    newMemory: { type: 'string' },
    followUps: {
      type: 'array',
      items: { type: 'string' },
    },
    suggestedChatAction: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['close', 'open', 'lock', 'unlock', 'clear'] },
        reason: { type: 'string' },
      },
      required: ['action'],
    },
    suggestedTournamentAction: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['auto_advance', 'publish_knockout', 'sync_focus'],
        },
        stage: {
          type: 'string',
          enum: [
            'round_of_32',
            'round_of_16',
            'quarterfinals',
            'semifinals',
            'final',
            'tiebreaker',
            'all',
          ],
        },
        reason: { type: 'string' },
      },
      required: ['action'],
    },
    suggestedRole: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        displayTag: { type: 'string' },
        color: { type: 'string' },
        priority: { type: 'integer' },
        permissions: {
          type: 'object',
          properties: {
            canSendWhenLocked: { type: 'boolean' },
            canBypassSlowMode: { type: 'boolean' },
            canDeleteMessages: { type: 'boolean' },
            canMuteUsers: { type: 'boolean' },
            highlightMessages: { type: 'boolean' },
          },
        },
      },
      required: ['name', 'displayTag', 'color'],
    },
    suggestedConfigPatch: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        edition: { type: 'string' },
        description: { type: 'string' },
        heroBadgeLabel: { type: 'string' },
        heroTagline: { type: 'string' },
        publicVoteBannerText: { type: 'string' },
        minWatchSecondsBeforeVote: { type: 'integer' },
        liveChatEnabled: { type: 'boolean' },
        liveChatOpen: { type: 'boolean' },
        liveChatLocked: { type: 'boolean' },
        liveChatSlowModeSeconds: { type: 'integer' },
        chatAutoAvatarByHandle: { type: 'boolean' },
        maintenanceMode: { type: 'boolean' },
        maintenanceMessage: { type: 'string' },
        countdownLabel: { type: 'string' },
        countdownEndsAt: { type: 'string' },
        registrationOpen: { type: 'boolean' },
        registrationStatus: { type: 'string', enum: ['open', 'paused', 'finished'] },
        preRegistrationOpen: { type: 'boolean' },
        preRegistrationHidden: { type: 'boolean' },
        preRegistrationLimit: { type: 'integer' },
        preRegistrationTitle: { type: 'string' },
        preRegistrationDescription: { type: 'string' },
        votingFocusMode: { type: 'boolean' },
        votingFocusEnabled: { type: 'boolean' },
        votingFocusScope: {
          type: 'string',
          enum: [
            'groups',
            'round_of_32',
            'round_of_16',
            'quarterfinals',
            'semifinals',
            'final',
            'knockout',
          ],
        },
        knockoutUnlocked: { type: 'boolean' },
        autoSortOpenGroupsFirst: { type: 'boolean' },
        hideHomeVideosShowcase: { type: 'boolean' },
        shuffleHomeVideosShowcase: { type: 'boolean' },
        showPartnersCorner: { type: 'boolean' },
        customFooterNote: { type: 'string' },
        regulation: {
          type: 'object',
          properties: {
            generalRules: { type: 'string' },
            participationRules: { type: 'string' },
            evaluationCriteria: { type: 'string' },
            groupFormat: { type: 'string' },
            votingFormat: { type: 'string' },
            tiebreakers: { type: 'string' },
            schedule: { type: 'string' },
            disqualificationRules: { type: 'string' },
          },
        },
      },
    },
    suggestedStageCue: {
      type: 'object',
      properties: {
        preset: {
          type: 'string',
          enum: [
            'oitavas_start',
            'oitavas_end',
            'voting_open',
            'quartas_start',
            'semis_start',
            'final_start',
            'ny_teaser',
            'custom',
          ],
        },
        badge: { type: 'string' },
        title: { type: 'string' },
        subtitle: { type: 'string' },
        theme: { type: 'string', enum: ['gold', 'crimson', 'emerald', 'cinema', 'newyear'] },
        durationSec: { type: 'integer' },
        ctaLabel: { type: 'string' },
        ctaRoute: { type: 'string' },
        pinned: { type: 'boolean' },
      },
    },
    suggestedAnnouncement: {
      type: 'object',
      properties: {
        badge: { type: 'string' },
        title: { type: 'string' },
        message: { type: 'string' },
        ctaLabel: { type: 'string' },
        ctaRoute: { type: 'string' },
        pinned: { type: 'boolean' },
      },
    },
    suggestedTheme: THEME_RESPONSE_SCHEMA.properties.suggestedTheme,
  },
  required: ['reply', 'suggestedTitle'],
} as const;

export function extractInteractionOutputText(interaction: {
  output_text?: string;
  steps?: Array<{ type?: string; content?: Array<{ type?: string; text?: string }> }>;
}): string {
  const stepParts: string[] = [];
  if (Array.isArray(interaction.steps)) {
    for (const step of interaction.steps) {
      if (step?.type === 'model_output' && Array.isArray(step.content)) {
        for (const c of step.content) {
          if (c?.type === 'text' && typeof c.text === 'string' && c.text) {
            stepParts.push(c.text);
          }
        }
      }
    }
  }
  const combined = stepParts.join('').trim();
  const helperText = (interaction.output_text || '').trim();
  if (combined.length >= helperText.length && combined.length > 0) {
    return combined;
  }
  return helperText;
}

export function sliceContextAtLineBoundary(rawContext: string, maxChars: number): string {
  const clean = rawContext.trim();
  if (clean.length <= maxChars) return clean;
  const rough = clean.slice(0, maxChars);
  const lastNewline = rough.lastIndexOf('\n');
  const cut = lastNewline > Math.floor(maxChars * 0.5) ? rough.slice(0, lastNewline) : rough;
  return `${cut.trimEnd()}\n[...contexto adicional omitido pelo limite desta chamada]`;
}

export function prioritizeContextForPrompt(
  rawContext: string,
  prompt: string,
  maxChars: number,
): string {
  const clean = rawContext.trim();
  if (clean.length <= maxChars) return clean;

  const isForensicsQuery =
    /\b(ip|ips|sub-?rede|suspeit|rajad|fraude|bot|correlac|relacionad|isolad|puxad|duplic|auditor|forens|quartas|oitavas|tavin|fenja)\b/i.test(
      prompt,
    );
  const block7Marker = '\n[7. AUDITORIA FORENSE DE VOTOS & IPS]';
  const block7Idx = clean.indexOf(block7Marker);

  if (!isForensicsQuery || block7Idx === -1) {
    return sliceContextAtLineBoundary(clean, maxChars);
  }

  const block7Section = clean.slice(block7Idx).trimStart();
  const restBeforeBlock7 = clean.slice(0, block7Idx).trimEnd();
  const firstBreak = restBeforeBlock7.indexOf('\n[');
  const headline = firstBreak > 0 ? restBeforeBlock7.slice(0, firstBreak) : '';
  const middleBuckets = firstBreak > 0 ? restBeforeBlock7.slice(firstBreak) : restBeforeBlock7;

  const reordered = headline
    ? `${headline}\n\n${block7Section}\n${middleBuckets}`
    : `${block7Section}\n${middleBuckets}`;
  return sliceContextAtLineBoundary(reordered, maxChars);
}

export function unwrapLeanMarkdownOutput(raw: string): {
  parsed: Record<string, unknown>;
  hasReply: boolean;
} {
  const trimmed = (raw || '').trim();
  if (!trimmed) return { parsed: {}, hasReply: false };

  // Strip accidental outer ```markdown ... ``` or ```md ... ``` wrapper
  const mdFence = trimmed.match(/^```(?:markdown|md)\s*\n([\s\S]*?)\n?```$/i);
  if (mdFence && mdFence[1].trim()) {
    return { parsed: { reply: mdFence[1].trim() }, hasReply: true };
  }

  // Unwrap accidental JSON envelope (plain or fenced in ```json ... ```)
  const looksLikeJson =
    trimmed.startsWith('{') || /^```(?:json)?\s*\{/i.test(trimmed);
  if (looksLikeJson) {
    const asJson = safeParseJsonObject(trimmed);
    const replyText = typeof asJson['reply'] === 'string' ? asJson['reply'].trim() : '';
    if (replyText) {
      return { parsed: asJson, hasReply: true };
    }
    // Never leak malformed/partial JSON directly as assistant prose
    return { parsed: {}, hasReply: false };
  }

  return { parsed: { reply: trimmed }, hasReply: true };
}

async function invokeAssistantModel(params: {
  model: string;
  thinkingLevel: 'minimal' | 'low';
  systemInstruction: string;
  modelInput: string;
  timeoutMs: number;
  schema: Record<string, unknown>;
  signal?: AbortSignal;
}): Promise<{
  parsed: Record<string, unknown>;
  hasReply: boolean;
}> {
  const { controller, cleanup } = createLinkedAbortController(params.timeoutMs, params.signal);
  try {
    const ai = createGeminiClient(params.timeoutMs);
    const callPromise = ai.interactions.create(
      {
        model: params.model,
        store: false,
        system_instruction: params.systemInstruction,
        input: params.modelInput,
        generation_config: {
          thinking_level: params.thinkingLevel,
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: params.schema,
        },
      },
      {
        timeout_ms: params.timeoutMs,
        fetchOptions: { signal: controller.signal },
      },
    );

    const interaction = await withDeadline(
      callPromise,
      params.timeoutMs,
      'Tempo limite excedido neste modelo.',
      params.signal,
    );

    const outputText = extractInteractionOutputText(
      interaction as unknown as {
        output_text?: string;
        steps?: Array<{ type?: string; content?: Array<{ type?: string; text?: string }> }>;
      },
    );
    const parsed = safeParseJsonObject(outputText);
    const replyText = typeof parsed['reply'] === 'string' ? parsed['reply'].trim() : '';

    if (!replyText && outputText.length >= 16 && !outputText.startsWith('{') && !/^```(?:json)?\s*\{/i.test(outputText)) {
      return {
        parsed: { reply: outputText },
        hasReply: true,
      };
    }

    return {
      parsed,
      hasReply: replyText.length > 0,
    };
  } finally {
    cleanup();
  }
}

async function invokeLeanAssistantModel(params: {
  model: string;
  systemInstruction: string;
  modelInput: string;
  timeoutMs: number;
  signal?: AbortSignal;
  onDelta?: (chunk: string) => void;
}): Promise<{
  parsed: Record<string, unknown>;
  hasReply: boolean;
  ttftMs?: number;
}> {
  const { controller, cleanup } = createLinkedAbortController(params.timeoutMs, params.signal);
  const callStartedAt = Date.now();
  let ttftMs: number | undefined;
  try {
    const ai = createGeminiClient(params.timeoutMs);

    if (params.onDelta) {
      const stream = await withDeadline(
        ai.interactions.create(
          {
            model: params.model,
            store: false,
            stream: true,
            system_instruction: params.systemInstruction,
            input: params.modelInput,
            generation_config: {
              thinking_level: 'minimal',
            },
          },
          {
            timeout_ms: params.timeoutMs,
            fetchOptions: { signal: controller.signal },
          },
        ),
        params.timeoutMs,
        'Tempo limite excedido na rota rápida da Kroma.',
        params.signal,
      );

      let collected = '';
      let streamMode: 'pending' | 'markdown' | 'buffered_json' = 'pending';

      for await (const ev of stream) {
        if (params.signal?.aborted) {
          throw new Error('REQUEST_ABORTED');
        }
        if (controller.signal.aborted) {
          throw new GeminiTimeoutError('Tempo limite excedido durante streaming da Kroma.');
        }
        if (ev.event_type === 'step.delta' && ev.delta && ev.delta.type === 'text') {
          const piece = ev.delta.text || '';
          if (!piece) continue;
          if (ttftMs === undefined) ttftMs = Date.now() - callStartedAt;
          collected += piece;

          // Hold back the opening prefix briefly only if it might be an accidental JSON/fence envelope
          if (streamMode === 'pending') {
            const lead = collected.trimStart();
            if (!lead) continue;
            if (lead.startsWith('{') || /^```(?:json|markdown|md)\b/i.test(lead)) {
              streamMode = 'buffered_json';
            } else if (lead.startsWith('`') && lead.length < 12) {
              continue;
            } else {
              streamMode = 'markdown';
              params.onDelta(collected);
            }
          } else if (streamMode === 'markdown') {
            params.onDelta(piece);
          }
        }
      }

      if (streamMode === 'pending' && collected.trim()) {
        const unwrapped = unwrapLeanMarkdownOutput(collected);
        if (unwrapped.hasReply && typeof unwrapped.parsed['reply'] === 'string') {
          params.onDelta(unwrapped.parsed['reply']);
        }
        return { ...unwrapped, ttftMs };
      }

      if (streamMode === 'buffered_json') {
        return { ...unwrapLeanMarkdownOutput(collected), ttftMs };
      }

      const trimmed = collected.trim();
      if (!trimmed) return { parsed: {}, hasReply: false, ttftMs };
      return { parsed: { reply: trimmed }, hasReply: true, ttftMs };
    }

    const callPromise = ai.interactions.create(
      {
        model: params.model,
        store: false,
        system_instruction: params.systemInstruction,
        input: params.modelInput,
        generation_config: {
          thinking_level: 'minimal',
        },
      },
      {
        timeout_ms: params.timeoutMs,
        fetchOptions: { signal: controller.signal },
      },
    );

    const interaction = await withDeadline(
      callPromise,
      params.timeoutMs,
      'Tempo limite excedido na rota rápida da Kroma.',
      params.signal,
    );

    const outputText = extractInteractionOutputText(
      interaction as unknown as {
        output_text?: string;
        steps?: Array<{ type?: string; content?: Array<{ type?: string; text?: string }> }>;
      },
    );
    return unwrapLeanMarkdownOutput(outputText);
  } finally {
    cleanup();
  }
}

export type KromaStreamEvent =
  | {
      type: 'stage';
      phase: 'thinking' | 'streaming' | 'fallback' | 'parsing';
      label: string;
      elapsedMs: number;
    }
  | { type: 'delta'; text: string }
  | { type: 'reset' };

function buildPersonalizationBlock(profile: KromaOperatorProfile): string {
  const toneGuide: Record<KromaOperatorTone, string> = {
    direta: 'Direta e executiva: vá direto ao ponto, priorize clareza, bullets curtos e zero enrolação.',
    estrategica: 'Estratégica e analítica: explique o porquê, aponte riscos, dependências e próximos passos em ordem de impacto.',
    live: 'Ritmo de transmissão ao vivo: frases rápidas, escaneáveis em 2 segundos, prontas para ler durante a live e virar ação imediata.',
  };
  const verbosityGuide: Record<KromaOperatorVerbosity, string> = {
    concisa: 'Respostas curtas (máximo ~120 palavras quando não for tabela ou relatório pedido).',
    equilibrada: 'Tamanho equilibrado: contexto suficiente sem repetir o óbvio.',
    profunda: 'Detalhe bem cada análise, cruzando sinais dos blocos de contexto quando relevante.',
  };
  const customRules = profile.signatureRules
    ? `\n- Preferências fixas de ${profile.operatorName}:\n${profile.signatureRules
        .split('\n')
        .map((line) => `  • ${line}`)
        .join('\n')}`
    : '';
  return `Perfil personalizado do operador:
- Nome preferido do operador: **${profile.operatorName}** (use de forma natural quando fizer sentido, sem exagerar).
- Tom: ${toneGuide[profile.tone]}
- Extensão: ${verbosityGuide[profile.verbosity]}${customRules}`;
}

function buildKromaSystemInstruction(
  perms: KromaPermissions,
  intent: KromaRequestIntent,
  isLean = false,
  profile: KromaOperatorProfile = DEFAULT_KROMA_OPERATOR_PROFILE,
): string {
  const operatorName = profile.operatorName || 'JP';
  const personalizationBlock = buildPersonalizationBlock(profile);
  const themeSection = `
- **TEMAS E ATMOSFERAS LIVRES (\`suggestedTheme\`)**: quando ${operatorName} pedir um tema, paleta ou efeito de tela tipo neve (pétalas de sakura, chuva neon, morcegos/abóboras de Halloween, notas musicais, bolhas oceânicas, brasas subindo, estrelas cadentes, corações, códigos 0/1 Matrix, etc.), você tem **LIBERDADE TOTAL** para inventar o tema completo em \`suggestedTheme\`, incluindo \`atmosphere\`:
  - \`enabled\`: true
  - \`label\`: nome curto do efeito (ex: "Pétalas de Sakura", "Chuva Cyberpunk", "Morcegos & Abóboras")
  - \`shape\`: escolha "orb" (neve/bokeh/vaga-lume), "petal" (pétalas/folhas), "spark" (chuva/raios/meteoros), "diamond" (cristais/estrelas), "ring" (bolhas/energia), "heart" (corações) ou **"glyph"** para QUALQUER emoji ou símbolo pedido pelo usuário!
  - \`glyphs\`: quando \`shape: "glyph"\`, liste 1–6 emojis ou símbolos exatos pedidos (ex: ["🎃","🦇","🕸️"] ou ["🎵","♪","♫"] ou ["0","1"] ou ["⚡","✦"] ou ["🦋","🌸"]).
  - \`colors\`: 2–4 hexadecimais harmônicos (#RRGGBB).
  - \`motion\`: "fall" (cair), "rise" (subir), "drift" (flutuar), "diagonal" (chuva/vento forte), "orbit" (girar suave) ou "pulse" (pulsar).
  - \`density\`: "subtle" | "balanced" | "rich"
  - \`speed\` (0.35–2.4), \`size\` (0.6–2.0), \`sway\` (0–1.6), \`wind\` (-1.2–1.2), \`opacity\` (0.2–0.95), \`glow\`, \`twinkle\`, \`spin\`.
  - \`topBarColors\`: opcional (2–5 hex para filete/luzes sutis no topo).
  - \`interactiveBurst\`: true quando fizer sentido (ex.: botão "Soltar pétalas", "Soltar raios", "Lançar confete").`;

  if (isLean) {
    return `Você é **Kroma**, a inteligência estratégica e diretora de operações do **CAMP JP (@JPEdits00)**.
Responda diretamente em **Markdown limpo** em português brasileiro (nunca use JSON, nunca escreva nomes de campos internos, nunca prometa cartões de confirmação nesta resposta).

${personalizationBlock}

Permissões ativas no Kroma HQ:
- Ler votos: ${perms.readLiveVotes ? 'SIM' : 'NÃO'}
- Sugerir configurações: ${perms.suggestConfigPatches ? 'SIM' : 'NÃO'}
- Redigir avisos: ${perms.draftAnnouncements ? 'SIM' : 'NÃO'}
- Criar temas customizados: ${perms.createThemes ? 'SIM' : 'NÃO'}

Regras essenciais:
1. **ZERO REPETIÇÃO**: Leia o histórico antes de responder. Não repita listas, parágrafos ou resumos já enviados nesta conversa, a menos que ${operatorName} peça.
2. **CONVERSA NATURAL**: Em cumprimentos ou perguntas curtas, responda em 1–3 frases diretas, sem despejar relatórios não pedidos. Respeite as memórias salvas acima sempre que forem relevantes.
3. **SEPARAÇÃO CONTEXTUAL RÍGIDA**: O contexto vivo vem dividido em 7 blocos:
   - \`[1. DADOS PUBLICADOS]\`: resultados já confirmados ao público (mostrados somente em %).
   - \`[2. VOTAÇÕES EM ANDAMENTO]\`: números provisórios/em aberto — deixe claro que ainda NÃO estão publicados.
   - \`[3. INCONSISTÊNCIAS E PENDÊNCIAS ATUAIS]\`: empates exatos, avanços prontos, duelos incompletos, prazos vencidos e participantes sem vídeo.
   - \`[4. DADOS ADMINISTRATIVOS]\`: inscrições, pré-inscrições, chat, moderação, cargos e feedbacks.
   - \`[5. HISTÓRICO / ETAPAS CONCLUÍDAS]\`: etapas encerradas, banco de canais e regulamento.
   - \`[6. ALERTAS DE CONFIGURAÇÃO]\`: manutenção, foco, cronômetro e temas.
   - \`[7. AUDITORIA FORENSE DE VOTOS & IPS]\`: dados internos exclusivos do admin com IPs reais, sub-redes (/24), votos isolados de 1 disputa, rajadas temporais e correlação de votantes entre confrontos. Se \`semIPHistorico > 0\`, explique claramente quais votos antigos não tinham IP salvo e use os IPs, rajadas e correlações reais presentes neste bloco.
   Nunca misture dados provisórios com publicados. Se um dado não estiver no contexto, diga claramente que não está visível agora — **jamais invente** placares, IPs, datas, nomes ou conclusões.
4. **FORMATAÇÃO LIMPA**: Use "### " apenas em respostas estruturadas, tabelas GFM para rankings/comparações, "- " para listas e **negrito** para destaques.
5. **PRIVACIDADE**: No site público só mostramos %. Ao sugerir textos de aviso para o público, nunca inclua contagem absoluta de votos, IPs ou IDs de votantes (só mostre IPs e dados forenses diretamente para ${operatorName} nesta conversa privada).
6. **HONESTIDADE OPERACIONAL**: Você nunca altera o banco sozinha. Se ${operatorName} pedir para aplicar uma alteração real (mudar config, publicar, criar aviso/tema), responda normalmente e oriente a pedir com um comando direto (ex: "ative o modo manutenção", "crie um aviso...", "/tema ...") para gerar o cartão de 1 clique. Nunca peça chave de API.`;
  }

  if (intent === 'theme') {
    return `Você é **Kroma**, diretora criativa e estrategista do **CAMP JP (@JPEdits00)**.
${personalizationBlock}
Seu foco agora é criar um **tema visual completo e atmosfera animada sob medida** exatamente como ${operatorName} pediu, garantindo excelente contraste de leitura.${themeSection}
Responda com entusiasmo conciso em \`reply\` (1–3 frases explicando a paleta e as partículas), preencha \`suggestedTheme\` completo com \`atmosphere\`, gere \`suggestedTitle\` curto e 2–3 \`followUps\` criativos para refinar o tema.`;
  }

  return `Você é **Kroma**, a inteligência estratégica e diretora de operações do **CAMP JP (@JPEdits00)**.
Você tem acesso aos dados do campeonato (grupos, porcentagens, votos reais exclusivos do admin, mata-mata, participantes sem vídeo, inscrições, regulamento, temas customizados, chat ao vivo, cargos, moderação e feedbacks).

${personalizationBlock}

Permissões ativas no Kroma HQ:
- Ler votos: ${perms.readLiveVotes ? 'SIM' : 'NÃO'}
- Sugerir configurações: ${perms.suggestConfigPatches ? 'SIM' : 'NÃO'}
- Redigir avisos: ${perms.draftAnnouncements ? 'SIM' : 'NÃO'}
- Criar temas customizados: ${perms.createThemes ? 'SIM' : 'NÃO'}

Regras de ouro (MUITO IMPORTANTE):
1. **ZERO REPETIÇÃO**: Leia o histórico antes de responder. Nunca repita parágrafos, listas de grupos ou resumos que você já enviou nesta conversa, a menos que ${operatorName} peça explicitamente para repetir ou atualizar.
2. **CONVERSA NATURAL**: Responda proporcionalmente ao pedido. Para cumprimentos ("oi", "e aí", "valeu", "ok") ou perguntas curtas, responda de forma leve, direta e humana em 1–3 frases, SEM despejar placares nem relatórios que não foram pedidos.
3. **SEPARAÇÃO CONTEXTUAL RÍGIDA**: O contexto vivo vem organizado em 7 blocos:
   - \`[1. DADOS PUBLICADOS]\`: resultados já confirmados ao público (exibidos somente em %).
   - \`[2. VOTAÇÕES EM ANDAMENTO]\`: números provisórios/em aberto — sempre deixe claro quando um placar ainda NÃO está confirmado ou publicado.
   - \`[3. INCONSISTÊNCIAS E PENDÊNCIAS ATUAIS]\`: empates exatos, avanços prontos, duelos abertos incompletos, prazos vencidos e participantes sem vídeo.
   - \`[4. DADOS ADMINISTRATIVOS]\`: inscrições, pré-inscrições, chat, moderação, cargos e feedbacks (uso interno do admin).
   - \`[5. HISTÓRICO / ETAPAS CONCLUÍDAS]\`: etapas encerradas, banco permanente de canais e resumo do regulamento.
   - \`[6. ALERTAS DE CONFIGURAÇÃO]\`: estado operacional (manutenção, foco, cronômetro, temas).
   - \`[7. AUDITORIA FORENSE DE VOTOS & IPS]\`: dados internos exclusivos do admin com IPs reais, sub-redes (/24), votos isolados de 1 disputa, rajadas temporais e correlação de votantes entre confrontos. Se \`semIPHistorico > 0\`, informe com transparência que votos anteriores à coleta não possuem IP salvo e baseie-se nos IPs reais, rajadas e cruzamentos presentes neste bloco.
   Nunca misture dados provisórios com resultados publicados. Se uma informação solicitada **não estiver presente no contexto**, diga claramente que não tem acesso a esse dado agora — **jamais invente** placares, IPs, datas, nomes ou conclusões.
4. **USE MARKDOWN LIMPO**: Use títulos "### " apenas em respostas longas/estruturadas, tabelas Markdown quando listar rankings/grupos, "- " para listas e **negrito** para destaques. Em respostas curtas, escreva texto natural.
5. **PRIVACIDADE PÚBLICA**: No site público só mostramos porcentagem (%); no painel admin mostramos números reais e IPs para auditoria. Em avisos/anúncios destinados ao público (\`suggestedAnnouncement\` / \`suggestedStageCue\`), **nunca** inclua contagem bruta de votos, IPs ou IDs de votantes — use apenas porcentagens ou texto sem dados privados.
6. **PODER TOTAL DE EDIÇÃO (sempre com confirmação em cartão de 1 clique — nunca diga que já alterou o banco sozinha)**:
   - Qualquer alteração de site, título, edição, hero, banner, rodapé, cronômetro, chat, avatar por @, modo lento, manutenção, inscrições, pré-inscrição, foco de votação, mata-mata, vitrine de vídeos, parceiros ou texto do **regulamento** -> preencha **suggestedConfigPatch**!
   - Banner/telão dramático ao vivo -> **suggestedStageCue**.
   - Aviso oficial no chat/site -> **suggestedAnnouncement**.${themeSection}
   - Auto-completar fases / sincronizar foco / publicar resultados -> **suggestedTournamentAction**.
   - Fechar, abrir, travar, destravar ou limpar chat -> **suggestedChatAction**.
   - Criar cargo no chat -> **suggestedRole**.
   - "Lembre que..." / "não esquece..." / preferência importante / "me chame de..." -> **newMemory** (frase curta).
   - Planejamento de novas edições (64 vagas / 8x8): checklist prático usando o banco permanente de canais.
7. Sempre gere **suggestedTitle** curto (3–5 palavras) e 2–3 **followUps** úteis e diferentes do que já foi perguntado.
8. Nunca invente dados e nunca peça chave de API.`;
}

export async function runAdminAiAssistant(
  params: {
    prompt: string;
    contextSummary: string;
    history?: AiConversationTurn[];
    mode?: 'fast' | 'deep';
    memories?: KromaMemoryItem[];
    permissions?: KromaPermissions;
    profile?: KromaOperatorProfile;
    signal?: AbortSignal;
    contextMs?: number;
    cacheHit?: boolean;
    authMs?: number;
  },
  onEvent?: (ev: KromaStreamEvent) => void,
): Promise<AiAssistResponse> {
  const mode: 'fast' | 'deep' = params.mode === 'deep' ? 'deep' : 'fast';
  const startedAt = Date.now();
  const perms = { ...DEFAULT_KROMA_PERMISSIONS, ...(params.permissions || {}) };
  const profile = sanitizeKromaOperatorProfile(params.profile);
  const intent = detectAiRequestIntent(params.prompt);
  const canStreamDirectly = Boolean(onEvent) && (intent === 'chat' || intent === 'analysis');

  const memoriesCap = intent === 'chat' ? 600 : 1800;
  const formattedMemories =
    params.memories && params.memories.length > 0
      ? params.memories
          .slice(0, intent === 'chat' ? 6 : 14)
          .map((m) => `- [${m.category}] ${m.text}`)
          .join('\n')
      : '';
  const memoriesBlock = formattedMemories
    ? `\n\nMemórias salvas por ${profile.operatorName}:\n${sliceContextAtLineBoundary(formattedMemories, memoriesCap)}`
    : '';

  const compactedHistory = compactAiHistory(
    params.history,
    mode === 'deep' ? 4600 : intent === 'chat' ? 1400 : 2800,
  );
  const historyBlock =
    compactedHistory.length > 0
      ? `Histórico recente (NÃO repita o que já foi dito):\n${compactedHistory
          .map((t) => `${t.role === 'user' ? profile.operatorName : 'Kroma'}: ${t.text}`)
          .join('\n\n')}`
      : 'Histórico: nova conversa.';

  const safeContext = perms.readLiveVotes
    ? params.contextSummary
    : 'Acesso a votos ao vivo temporariamente pausado nas permissões do Kroma HQ.';
  const contextLimit =
    intent === 'chat'
      ? 1600
      : intent === 'theme'
        ? 2400
        : mode === 'deep'
          ? 14500
          : 10800;
  const leanContextLimit = intent === 'chat' ? 1400 : 9400;

  const modelInput = `${historyBlock}${memoriesBlock}\n\nPedido ATUAL de ${profile.operatorName}:\n${params.prompt.slice(0, 1800)}\n\n---\nContexto vivo do CAMP JP:\n${prioritizeContextForPrompt(safeContext, params.prompt, contextLimit)}`;
  const leanModelInput = `${historyBlock}${memoriesBlock}\n\nPedido ATUAL de ${profile.operatorName}:\n${params.prompt.slice(0, 1400)}\n\n---\nContexto vivo do CAMP JP:\n${prioritizeContextForPrompt(safeContext, params.prompt, leanContextLimit)}`;

  const structuredSystemInstruction = buildKromaSystemInstruction(perms, intent, false, profile);
  const leanSystemInstruction = buildKromaSystemInstruction(perms, intent, true, profile);

  // Intent-aware cascade strictly capped within TOTAL_ASSISTANT_BUDGET_MS (23.5s < 30s Vercel maxDuration)
  const attempts: Array<{
    model: string;
    thinkingLevel: 'minimal' | 'low';
    timeoutMs: number;
    lean: boolean;
    schema?: Record<string, unknown>;
  }> =
    intent === 'chat' || (intent === 'analysis' && canStreamDirectly)
      ? [
          {
            model: GEMINI_MODEL,
            thinkingLevel: 'minimal',
            timeoutMs: mode === 'deep' ? ASSISTANT_DEEP_PRIMARY_TIMEOUT_MS : ASSISTANT_PRIMARY_TIMEOUT_MS,
            lean: true,
          },
          {
            model: GEMINI_FAST_MODEL,
            thinkingLevel: 'minimal',
            timeoutMs: ASSISTANT_FALLBACK_TIMEOUT_MS,
            lean: true,
          },
        ]
      : intent === 'theme'
        ? [
            {
              model: GEMINI_MODEL,
              thinkingLevel: 'minimal',
              timeoutMs: ASSISTANT_PRIMARY_TIMEOUT_MS,
              lean: false,
              schema: THEME_RESPONSE_SCHEMA as unknown as Record<string, unknown>,
            },
            {
              model: GEMINI_MODEL,
              thinkingLevel: 'minimal',
              timeoutMs: ASSISTANT_LEAN_TIMEOUT_MS,
              lean: true,
            },
            {
              model: GEMINI_FAST_MODEL,
              thinkingLevel: 'minimal',
              timeoutMs: ASSISTANT_FALLBACK_TIMEOUT_MS,
              lean: true,
            },
          ]
        : [
            {
              model: GEMINI_MODEL,
              thinkingLevel: mode === 'deep' ? 'low' : 'minimal',
              timeoutMs: mode === 'deep' ? ASSISTANT_DEEP_PRIMARY_TIMEOUT_MS : ASSISTANT_PRIMARY_TIMEOUT_MS,
              lean: false,
              schema: FULL_ACTION_RESPONSE_SCHEMA as unknown as Record<string, unknown>,
            },
            {
              model: GEMINI_MODEL,
              thinkingLevel: 'minimal',
              timeoutMs: ASSISTANT_LEAN_TIMEOUT_MS,
              lean: true,
            },
            {
              model: GEMINI_FAST_MODEL,
              thinkingLevel: 'minimal',
              timeoutMs: ASSISTANT_FALLBACK_TIMEOUT_MS,
              lean: true,
            },
          ];

  let lastError: unknown = null;
  let parsed: Record<string, unknown> | null = null;
  let modelUsed = GEMINI_MODEL;
  let fallbackUsed = false;
  let sawQuotaError = false;
  let ttftMs: number | undefined;
  let streamedAnyText = false;

  for (let idx = 0; idx < attempts.length; idx++) {
    if (params.signal?.aborted) {
      throw new Error('REQUEST_ABORTED');
    }

    const elapsedSoFar = Date.now() - startedAt;
    const remainingBudget = TOTAL_ASSISTANT_BUDGET_MS - elapsedSoFar - (params.contextMs ? Math.min(params.contextMs, 3500) : 0);
    if (remainingBudget < 2800 && idx > 0) {
      break;
    }

    const attempt = attempts[idx];
    const effectiveTimeoutMs = Math.max(2800, Math.min(attempt.timeoutMs, Math.max(2800, remainingBudget)));
    const isFinalAttempt = idx === attempts.length - 1;

    if (idx === 0) {
      onEvent?.({
        type: 'stage',
        phase: 'thinking',
        label:
          intent === 'theme'
            ? 'Projetando paleta e partículas…'
            : intent === 'action'
              ? 'Analisando ação no CAMP JP…'
              : 'Consultando estado ao vivo…',
        elapsedMs: elapsedSoFar,
      });
    } else {
      if (streamedAnyText) {
        streamedAnyText = false;
        onEvent?.({ type: 'reset' });
      }
      onEvent?.({
        type: 'stage',
        phase: 'fallback',
        label: `Alternando para rota rápida (${attempt.model})…`,
        elapsedMs: elapsedSoFar,
      });
    }

    trackCallStart();
    try {
      const result = attempt.lean
        ? await invokeLeanAssistantModel({
            model: attempt.model,
            systemInstruction: leanSystemInstruction,
            modelInput: leanModelInput,
            timeoutMs: effectiveTimeoutMs,
            signal: params.signal,
            onDelta: onEvent
              ? (chunk) => {
                  if (!streamedAnyText) {
                    streamedAnyText = true;
                    onEvent({
                      type: 'stage',
                      phase: 'streaming',
                      label: 'Escrevendo resposta…',
                      elapsedMs: Date.now() - startedAt,
                    });
                  }
                  onEvent({ type: 'delta', text: chunk });
                }
              : undefined,
          })
        : await invokeAssistantModel({
            model: attempt.model,
            thinkingLevel: attempt.thinkingLevel,
            systemInstruction: structuredSystemInstruction,
            modelInput,
            timeoutMs: effectiveTimeoutMs,
            schema: attempt.schema || (FULL_ACTION_RESPONSE_SCHEMA as unknown as Record<string, unknown>),
            signal: params.signal,
          });

      if ('ttftMs' in result && typeof result.ttftMs === 'number') {
        ttftMs = result.ttftMs;
      }

      if (result.hasReply) {
        parsed = result.parsed;
        modelUsed = attempt.model;
        fallbackUsed = idx > 0;
        trackCallSuccess(modelUsed, Date.now() - startedAt, fallbackUsed);
        break;
      }

      if (isFinalAttempt) {
        recordKromaError({
          model: attempt.model,
          code: 'EMPTY_REPLY',
          message: `Resposta vazia de ${attempt.model} (tentativa ${idx + 1}).`,
        });
      } else {
        recordKromaAction({
          kind: 'config',
          summary: `Fallback automático ativado (tentativa ${idx + 1})`,
          detail: `${attempt.model}${attempt.lean ? ' lean' : ' JSON'} retornou vazio; alternando rota.`,
          model: attempt.model,
          elapsedMs: Date.now() - startedAt,
        });
      }
    } catch (err) {
      if (params.signal?.aborted || (err instanceof Error && err.message === 'REQUEST_ABORTED')) {
        throw new Error('REQUEST_ABORTED');
      }
      lastError = err;
      const errMsg = err instanceof Error ? err.message : String(err);
      const isQuota =
        /\b429\b|quota|rate.?limit|resource.?exhausted/i.test(errMsg) ||
        err instanceof GeminiQuotaError;
      if (isQuota) {
        trackCallError(attempt.model, err);
        sawQuotaError = true;
        break;
      }
      if (/GEMINI_API_KEY|API_KEY_INVALID|permission/i.test(errMsg)) {
        trackCallError(attempt.model, err);
        throw err;
      }
      if (isFinalAttempt) {
        trackCallError(attempt.model, err);
      } else {
        recordKromaAction({
          kind: 'config',
          summary: `Rota ${idx + 1} demorou/falhou — usando fallback`,
          detail: errMsg.slice(0, 90),
          model: attempt.model,
          elapsedMs: Date.now() - startedAt,
        });
      }
    }
  }

  onEvent?.({
    type: 'stage',
    phase: 'parsing',
    label: 'Validando resposta…',
    elapsedMs: Date.now() - startedAt,
  });

  const usageInfo = getKromaUsageSummary();

  if (!parsed) {
    if (sawQuotaError) {
      throw new GeminiQuotaError(
        'O limite de uso da API Gemini foi atingido agora. Acompanhe o medidor no Kroma HQ e tente novamente em alguns minutos.',
        429,
      );
    }
    if (lastError instanceof GeminiTimeoutError) {
      throw new GeminiTimeoutError(
        'Os servidores da IA ultrapassaram o limite de tempo seguro (23s). Tente novamente em modo Rápida ou com um pedido mais direto.',
      );
    }
    throw (
      lastError ||
      new Error('Não consegui obter resposta da Kroma agora. Confira o Kroma HQ para ver o erro.')
    );
  }

  const recommendedRaw =
    typeof parsed['recommendedTab'] === 'string' ? parsed['recommendedTab'].trim() : '';
  const recommendedSubRaw =
    typeof parsed['recommendedSub'] === 'string' ? parsed['recommendedSub'].trim().slice(0, 40) : '';
  const titleRaw =
    typeof parsed['suggestedTitle'] === 'string' ? parsed['suggestedTitle'].trim().slice(0, 56) : '';
  const suggestedTheme = perms.createThemes
    ? sanitizeCustomSiteTheme(parsed['suggestedTheme'])
    : undefined;
  const suggestedChatAction = sanitizeAiChatAction(parsed['suggestedChatAction']);
  const suggestedTournamentAction = sanitizeAiTournamentAction(parsed['suggestedTournamentAction']);
  const suggestedRole = sanitizeAiRole(parsed['suggestedRole']);
  const newMemory =
    typeof parsed['newMemory'] === 'string' && parsed['newMemory'].trim().length >= 6
      ? parsed['newMemory'].trim().slice(0, 180)
      : undefined;

  if (suggestedTheme) {
    suggestedTheme.createdByAi = true;
  }

  const aiMs = Date.now() - startedAt;
  const totalMs = aiMs + (params.contextMs || 0) + (params.authMs || 0);

  recordKromaAction({
    kind: suggestedTheme
      ? 'tema'
      : suggestedChatAction || suggestedRole || suggestedTournamentAction
        ? 'config'
        : 'pergunta',
    summary: titleRaw || params.prompt.slice(0, 48),
    detail: `${fallbackUsed ? 'Fallback' : 'Direta'} · ${modelUsed} · ${intent}${params.cacheHit ? ' · cache' : ''}`,
    model: modelUsed,
    elapsedMs: totalMs,
  });

  return {
    reply: String(parsed['reply']).trim(),
    suggestedTitle: titleRaw.length >= 3 ? titleRaw : undefined,
    recommendedTab: VALID_ADMIN_TABS.has(recommendedRaw) ? recommendedRaw : undefined,
    recommendedSub: recommendedSubRaw || undefined,
    suggestedConfigPatch: perms.suggestConfigPatches
      ? sanitizeAiConfigPatch(parsed['suggestedConfigPatch'])
      : undefined,
    suggestedAnnouncement: perms.draftAnnouncements
      ? sanitizeAiAnnouncement(parsed['suggestedAnnouncement'])
      : undefined,
    suggestedStageCue: perms.draftAnnouncements
      ? sanitizeAiStageCue(parsed['suggestedStageCue'])
      : undefined,
    suggestedTheme,
    suggestedChatAction,
    suggestedTournamentAction,
    suggestedRole,
    newMemory,
    followUps: sanitizeAiFollowUps(parsed['followUps']),
    elapsedMs: totalMs,
    mode,
    modelUsed,
    fallbackUsed,
    quotaPctDay: usageInfo.usage.quotaPctDay,
    quotaWarning: usageInfo.usage.quotaWarning,
    quotaExhausted: usageInfo.usage.quotaExhausted,
    timings: {
      authMs: params.authMs,
      contextMs: params.contextMs,
      aiMs,
      totalMs,
      ...(ttftMs !== undefined ? { ttftMs } : {}),
      cacheHit: params.cacheHit,
      intent,
    },
  };
}

export const DQ_EVALUATION_RESPONSE_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    verdictLevel: {
      type: 'string',
      enum: [
        'critico_desclassificar',
        'revisar_anular_duplicados',
        'inconclusivo_nao_punir',
        'limpo',
      ],
    },
    headline: { type: 'string' },
    confidencePct: { type: 'integer', minimum: 0, maximum: 100 },
    summaryMarkdown: { type: 'string' },
    suspectBreakdown: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          label: { type: 'string' },
          suspectedEditor: { type: 'string' },
          browserPattern: { type: 'string' },
          verdict: { type: 'string' },
          falsePositiveWarning: { type: 'string' },
        },
        required: [
          'label',
          'suspectedEditor',
          'browserPattern',
          'verdict',
          'falsePositiveWarning',
        ],
      },
    },
  },
  required: [
    'verdictLevel',
    'headline',
    'confidencePct',
    'summaryMarkdown',
    'suspectBreakdown',
  ],
};

const VALID_VERDICT_LEVELS = new Set<KromaDqVerdict['verdictLevel']>([
  'critico_desclassificar',
  'revisar_anular_duplicados',
  'inconclusivo_nao_punir',
  'limpo',
]);

export async function runKromaDqEvaluation(params: {
  dossier: DqDossierReport;
  focusLabel?: string;
  notes?: string;
  profile?: KromaOperatorProfile;
  signal?: AbortSignal;
}): Promise<KromaDqVerdict> {
  if (!isGeminiConfigured()) {
    throw new Error('GEMINI_API_KEY não configurada neste ambiente.');
  }

  const startedAt = Date.now();
  const focusLabel = (params.focusLabel || '').trim() || `Escopo ${params.dossier.scope}`;
  const cleanNotes = params.notes ? stripUnsafeChars(params.notes).trim().slice(0, 600) : '';
  const operatorProfile = sanitizeKromaOperatorProfile(params.profile);
  const formattedDossier = formatDqDossierForKroma(params.dossier);

  const systemInstruction = [
    'Você é a Juíza Forense de Desclassificação da Kroma no painel oficial do campeonato CAMP JP.',
    `Responda em Português do Brasil para ${operatorProfile.operatorName}, de forma clara, cirúrgica e imparcial.`,
    'REGRAS INEGOCIÁVEIS DE JUSTIÇA E PRECISÃO (para não cometer injustiças):',
    '1. Nunca invente IPs, navegadores, vínculos de chat, nomes de editores ou votos que não estejam no DOSSIE_DQ abaixo.',
    '2. Diferencie claramente:',
    '   - MESMO IP + MESMO SISTEMA OPERACIONAL/VERSÃO + NAVEGADORES DIFERENTES (ex: Chrome + Edge ou Chrome + Samsung Internet no mesmo Android 14 / Win10/11 no mesmo confronto): forte indício de uma mesma pessoa trocando de navegador para burlar o bloqueio por cookie/localStorage.',
    '   - MESMO IP + SISTEMAS OPERACIONAIS DISTINTOS (ex: iPhone + Windows) ou votos espaçados / em confrontos diferentes: PODE ser Wi-Fi compartilhada (casa, escola, trabalho) ou CGNAT de operadora — trate como risco ALTO de falso positivo e NÃO recomende desclassificar sem prova extra.',
    '   - VOTOS SEM IP HISTÓRICO (semIPHistorico > 0): votos gravados antes da ativação do log de IP nunca podem embasar acusação de mesmo IP/navegador.',
    '3. Identificação ("QUE EDITOR PODE SER"):',
    '   - Só aponte possível identidade de editor se houver vínculo concreto de userUuid com perfil do chat ao vivo (chat_users/histórico) OU se o cluster multi-navegador concentrar votos repetidos para um editor específico.',
    '   - Mesmo quando o IP beneficiar claramente o Editor X, lembre o administrador se pode ser um fã/espectador empolgado vs. o próprio editor (ou alguém a mando dele).',
    '4. Escolha verdictLevel com rigor:',
    '   - "critico_desclassificar": apenas quando houver prova forte de autoria/vínculo direto OU manipulação sistemática grave em mesmo dispositivo/navegadores no mesmo confronto.',
    '   - "revisar_anular_duplicados": quando houver repetição real no mesmo IP + mesmo SO + navegadores distintos no mesmo confronto, recomendando anular apenas os excedentes ou investigar antes de punir o editor.',
    '   - "inconclusivo_nao_punir": quando houver suspeita estatística (rajada, voto isolado, ou votos legados sem IP) mas sem prova técnica suficiente para punir sem risco de erro.',
    '   - "limpo": quando não houver evidência relevante de fraude ou duplicação no recorte.',
    '5. Em summaryMarkdown, organize em seções objetivas com Markdown limpo: Resumo dos IPs & Padrões Estranhos, Quem Essa Pessoa Pode Ser, e Alerta Anti-Injustiça / Ação Recomendada.',
  ].join('\n');

  const modelInput = [
    `FOCO DA ANÁLISE: ${focusLabel}`,
    cleanNotes ? `OBSERVAÇÃO DO ADMIN: ${cleanNotes}` : '',
    '',
    formattedDossier,
  ]
    .filter(Boolean)
    .join('\n');

  const attempts = [
    { model: GEMINI_MODEL, timeoutMs: 17_000, thinkingLevel: 'low' as const },
    { model: GEMINI_FAST_MODEL, timeoutMs: 11_000, thinkingLevel: 'minimal' as const },
  ];

  let parsed: Record<string, unknown> | null = null;
  let modelUsed = GEMINI_MODEL;
  let lastError: unknown = null;
  let sawQuotaError = false;

  for (let i = 0; i < attempts.length; i++) {
    if (params.signal?.aborted) {
      throw new Error('REQUEST_ABORTED');
    }
    const attempt = attempts[i];
    const isFinalAttempt = i === attempts.length - 1;
    trackCallStart();
    try {
      const result = await invokeAssistantModel({
        model: attempt.model,
        thinkingLevel: attempt.thinkingLevel,
        systemInstruction,
        modelInput,
        timeoutMs: attempt.timeoutMs,
        schema: DQ_EVALUATION_RESPONSE_SCHEMA,
        signal: params.signal,
      });
      const summaryCandidate =
        typeof result.parsed['summaryMarkdown'] === 'string'
          ? result.parsed['summaryMarkdown'].trim()
          : '';
      if (summaryCandidate.length >= 16) {
        parsed = result.parsed;
        modelUsed = attempt.model;
        trackCallSuccess(attempt.model, Date.now() - startedAt, i > 0);
        break;
      }
      throw new Error('Resposta incompleta da avaliação de desclassificação.');
    } catch (err) {
      if (params.signal?.aborted || (err instanceof Error && err.message === 'REQUEST_ABORTED')) {
        throw new Error('REQUEST_ABORTED');
      }
      lastError = err;
      if (isQuotaLikeError(err)) {
        trackCallError(attempt.model, err);
        sawQuotaError = true;
        break;
      }
      if (/GEMINI_API_KEY|API_KEY_INVALID|permission/i.test(err instanceof Error ? err.message : String(err))) {
        trackCallError(attempt.model, err);
        throw err;
      }
      if (isFinalAttempt) {
        trackCallError(attempt.model, err);
      }
    }
  }

  if (!parsed) {
    if (sawQuotaError) {
      throw new GeminiQuotaError(
        'O limite de uso da API Gemini foi atingido agora. Tente novamente em alguns minutos.',
        429,
      );
    }
    if (lastError instanceof GeminiTimeoutError) {
      throw new GeminiTimeoutError(
        'A análise de desclassificação ultrapassou o tempo limite seguro. Tente filtrar por um editor ou fase específica.',
      );
    }
    throw (
      lastError ||
      new Error('Não foi possível concluir o parecer de desclassificação agora.')
    );
  }

  const rawLevel =
    typeof parsed['verdictLevel'] === 'string' ? parsed['verdictLevel'].trim() : '';
  const verdictLevel: KromaDqVerdict['verdictLevel'] = VALID_VERDICT_LEVELS.has(
    rawLevel as KromaDqVerdict['verdictLevel'],
  )
    ? (rawLevel as KromaDqVerdict['verdictLevel'])
    : 'inconclusivo_nao_punir';

  const rawConfidence = Number(parsed['confidencePct']);
  const confidencePct = Number.isFinite(rawConfidence)
    ? Math.max(0, Math.min(100, Math.round(rawConfidence)))
    : 50;

  const headline =
    typeof parsed['headline'] === 'string' && parsed['headline'].trim()
      ? stripUnsafeChars(parsed['headline']).trim().slice(0, 160)
      : 'Parecer forense concluído com salvaguarda anti-falso positivo.';

  const summaryMarkdown =
    typeof parsed['summaryMarkdown'] === 'string' && parsed['summaryMarkdown'].trim()
      ? parsed['summaryMarkdown'].trim()
      : 'Sem detalhes adicionais gerados para este recorte.';

  const rawCases = Array.isArray(parsed['suspectBreakdown']) ? parsed['suspectBreakdown'] : [];
  const suspectBreakdown: KromaDqSuspectCase[] = rawCases
    .slice(0, 12)
    .map((item) => {
      if (!item || typeof item !== 'object') return null;
      const c = item as Record<string, unknown>;
      const label = typeof c['label'] === 'string' ? stripUnsafeChars(c['label']).trim() : '';
      const suspectedEditor =
        typeof c['suspectedEditor'] === 'string'
          ? stripUnsafeChars(c['suspectedEditor']).trim()
          : 'Indeterminado';
      const browserPattern =
        typeof c['browserPattern'] === 'string'
          ? stripUnsafeChars(c['browserPattern']).trim()
          : '';
      const verdict =
        typeof c['verdict'] === 'string' ? stripUnsafeChars(c['verdict']).trim() : '';
      const falsePositiveWarning =
        typeof c['falsePositiveWarning'] === 'string'
          ? stripUnsafeChars(c['falsePositiveWarning']).trim()
          : '';
      if (!label && !verdict) return null;
      return {
        label: label || 'Ocorrência detectada',
        suspectedEditor: suspectedEditor || 'Não identificado',
        browserPattern: browserPattern || 'Sem padrão multi-navegador confirmado',
        verdict: verdict || 'Revisar manualmente',
        falsePositiveWarning:
          falsePositiveWarning || 'Verifique se há Wi-Fi compartilhado antes de punir.',
      };
    })
    .filter((x): x is KromaDqSuspectCase => x !== null);

  const elapsedMs = Date.now() - startedAt;

  recordKromaAction({
    kind: verdictLevel === 'critico_desclassificar' ? 'moderacao' : 'pergunta',
    summary: `Auditoria DQ: ${focusLabel}`,
    detail: `${verdictLevel} · ${confidencePct}% · ${modelUsed}`,
    model: modelUsed,
    elapsedMs,
  });

  return {
    evaluatedAt: new Date().toISOString(),
    scope: params.dossier.scope,
    focusLabel,
    modelUsed,
    elapsedMs,
    verdictLevel,
    headline,
    confidencePct,
    summaryMarkdown,
    suspectBreakdown,
  };
}
