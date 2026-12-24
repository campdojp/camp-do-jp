import { GoogleGenAI } from '@google/genai';
import type {
  AiAssistResponse,
  AiConfigPatch,
  AiConversationTurn,
  AiModerationVerdict,
  AiSuggestedAnnouncement,
  AiSuggestedStageCue,
  AiSuggestedTournamentAction,
  CustomSiteTheme,
  KnockoutStage,
  KromaActionLogItem,
  KromaErrorLogItem,
  KromaHqSnapshot,
  KromaMemoryItem,
  KromaPermissions,
  RegulationSections,
  StageCuePreset,
  StageCueTheme,
  VotingFocusScope,
} from '../types/championship.js';

// Verified live latency: gemini-helium responds ~2x faster than gemini-3.5-flash-lite
export const GEMINI_MODEL = 'gemini-helium';
export const GEMINI_FAST_MODEL = 'gemini-3.5-flash-lite';

const MODERATION_TIMEOUT_MS = 6500;
const ASSISTANT_PRIMARY_TIMEOUT_MS = 14000;
const ASSISTANT_LEAN_TIMEOUT_MS = 10000;
const ASSISTANT_FALLBACK_TIMEOUT_MS = 10000;
const PING_TIMEOUT_MS = 10000;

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

async function withDeadline<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new GeminiTimeoutError(message)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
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
    rawId && /^custom-[a-z0-9_-]{2,40}$/.test(rawId)
      ? rawId
      : `custom-${slug || 'tema'}-${Math.random().toString(36).slice(2, 6)}`;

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

async function invokeAssistantModel(params: {
  model: string;
  thinkingLevel: 'minimal' | 'low';
  systemInstruction: string;
  modelInput: string;
  timeoutMs: number;
}): Promise<{
  parsed: Record<string, unknown>;
  hasReply: boolean;
}> {
  const ai = createGeminiClient(params.timeoutMs);
  const callPromise = ai.interactions.create({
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
      schema: {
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
            },
          },
        },
        required: ['reply', 'suggestedTitle'],
      },
    },
  });

  const interaction = await withDeadline(
    callPromise,
    params.timeoutMs,
    'Tempo limite excedido neste modelo.',
  );

  const outputText = (interaction.output_text || '').trim();
  const parsed = safeParseJsonObject(outputText);
  const replyText = typeof parsed['reply'] === 'string' ? parsed['reply'].trim() : '';

  if (!replyText && outputText.length >= 16 && !outputText.startsWith('{')) {
    return {
      parsed: { reply: outputText },
      hasReply: true,
    };
  }

  return {
    parsed,
    hasReply: replyText.length > 0,
  };
}

async function invokeLeanAssistantModel(params: {
  model: string;
  systemInstruction: string;
  modelInput: string;
  timeoutMs: number;
}): Promise<{
  parsed: Record<string, unknown>;
  hasReply: boolean;
}> {
  const ai = createGeminiClient(params.timeoutMs);
  const callPromise = ai.interactions.create({
    model: params.model,
    store: false,
    system_instruction: `${params.systemInstruction}\n\nIMPORTANTE: Responda diretamente em Markdown limpo em português brasileiro (SEM envolver em JSON, SEM blocos de código JSON). Seja direto, natural e preciso.`,
    input: params.modelInput,
    generation_config: {
      thinking_level: 'minimal',
    },
  });

  const interaction = await withDeadline(
    callPromise,
    params.timeoutMs,
    'Tempo limite excedido na rota rápida da Kroma.',
  );

  const outputText = (interaction.output_text || '').trim();
  if (!outputText) {
    return { parsed: {}, hasReply: false };
  }

  // Handle case where model still emits a JSON object
  if (outputText.startsWith('{') && outputText.endsWith('}')) {
    const asJson = safeParseJsonObject(outputText);
    const replyText = typeof asJson['reply'] === 'string' ? asJson['reply'].trim() : '';
    if (replyText) {
      return { parsed: asJson, hasReply: true };
    }
  }

  return {
    parsed: { reply: outputText },
    hasReply: true,
  };
}

export async function runAdminAiAssistant(params: {
  prompt: string;
  contextSummary: string;
  history?: AiConversationTurn[];
  mode?: 'fast' | 'deep';
  memories?: KromaMemoryItem[];
  permissions?: KromaPermissions;
}): Promise<AiAssistResponse> {
  const mode: 'fast' | 'deep' = params.mode === 'deep' ? 'deep' : 'fast';
  const startedAt = Date.now();
  const perms = { ...DEFAULT_KROMA_PERMISSIONS, ...(params.permissions || {}) };

  const memoriesBlock =
    params.memories && params.memories.length > 0
      ? `\n\nMemórias salvas por JP:\n${params.memories
          .slice(0, 14)
          .map((m) => `- [${m.category}] ${m.text}`)
          .join('\n')}`
      : '';

  const historyBlock =
    params.history && params.history.length > 0
      ? `Histórico da conversa até aqui (NÃO repita o que você já disse abaixo):\n${params.history
          .slice(-10)
          .map((t) => `${t.role === 'user' ? 'JP' : 'Kroma'}: ${t.text}`)
          .join('\n\n')}`
      : 'Histórico da conversa: início de uma nova conversa.';

  const safeContext = perms.readLiveVotes
    ? params.contextSummary
    : 'Acesso a votos ao vivo temporariamente pausado nas permissões do Kroma HQ.';
  const contextLimit = mode === 'deep' ? 11000 : 6500;
  const leanContextLimit = 3800;
  const lastAssistantMsg = params.history
    ? [...params.history].reverse().find((t) => t.role === 'assistant')?.text || ''
    : '';
  const antiRepeatHint = lastAssistantMsg
    ? `\n\nÚltima coisa que você (Kroma) já falou para JP (resuma/avance — NÃO copie nem repita essa resposta):\n"""${lastAssistantMsg.slice(0, 320)}"""`
    : '';

  const modelInput = `${historyBlock}${antiRepeatHint}${memoriesBlock}\n\nPedido ATUAL de JP (responda diretamente a ISSO):\n${params.prompt.slice(0, 1800)}\n\n---\nDados vivos do CAMP JP (use SOMENTE o que for relevante para o pedido atual — NÃO despeje o resumo inteiro se JP não pediu):\n${safeContext.slice(0, contextLimit)}`;
  const leanModelInput = `${historyBlock}${antiRepeatHint}${memoriesBlock}\n\nPedido ATUAL de JP:\n${params.prompt.slice(0, 1200)}\n\n---\nResumo vivo do CAMP JP:\n${safeContext.slice(0, leanContextLimit)}`;

  const systemInstruction = `Você é **Kroma**, a inteligência estratégica e diretora de operações do **CAMP JP (@JPEdits00)**.
Você tem acesso aos dados do campeonato (grupos, porcentagens, votos reais exclusivos do admin, mata-mata, participantes sem vídeo, inscrições, regulamento, temas customizados, chat ao vivo, cargos, moderação e feedbacks).

Permissões ativas no Kroma HQ:
- Ler votos: ${perms.readLiveVotes ? 'SIM' : 'NÃO'}
- Sugerir configurações: ${perms.suggestConfigPatches ? 'SIM' : 'NÃO'}
- Redigir avisos: ${perms.draftAnnouncements ? 'SIM' : 'NÃO'}
- Criar temas customizados: ${perms.createThemes ? 'SIM' : 'NÃO'}

Regras de ouro (MUITO IMPORTANTE):
1. **ZERO REPETIÇÃO**: Leia o histórico antes de responder. Nunca repita parágrafos, listas de grupos ou resumos que você já enviou nesta conversa, a menos que JP peça explicitamente para repetir ou atualizar.
2. **CONVERSA NATURAL**: Responda proporcionalmente ao pedido. Para cumprimentos ("oi", "e aí", "valeu", "ok") ou perguntas curtas, responda de forma leve, direta e humana em 1–3 frases, SEM despejar placares nem relatórios que não foram pedidos.
3. **SEPARAÇÃO CONTEXTUAL RÍGIDA**: O contexto vivo vem organizado em 6 blocos:
   - \`[1. DADOS PUBLICADOS]\`: resultados já confirmados ao público (exibidos somente em %).
   - \`[2. VOTAÇÕES EM ANDAMENTO]\`: números provisórios/em aberto — sempre deixe claro quando um placar ainda NÃO está confirmado ou publicado.
   - \`[3. INCONSISTÊNCIAS E PENDÊNCIAS ATUAIS]\`: empates exatos, avanços prontos, duelos abertos incompletos, prazos vencidos e participantes sem vídeo.
   - \`[4. DADOS ADMINISTRATIVOS]\`: inscrições, pré-inscrições, chat, moderação, cargos e feedbacks (uso interno do admin).
   - \`[5. HISTÓRICO / ETAPAS CONCLUÍDAS]\`: etapas encerradas, banco permanente de canais e resumo do regulamento.
   - \`[6. ALERTAS DE CONFIGURAÇÃO]\`: estado operacional (manutenção, foco, cronômetro, temas).
   Nunca misture dados provisórios com resultados publicados. Se uma informação solicitada **não estiver presente no contexto**, diga claramente que não tem acesso a esse dado agora — **jamais invente** placares, datas, nomes ou conclusões.
4. **USE MARKDOWN LIMPO**: Use títulos "### " apenas em respostas longas/estruturadas, tabelas Markdown quando listar rankings/grupos, "• " para listas e **negrito** para destaques. Em respostas curtas, escreva texto natural.
5. **PRIVACIDADE PÚBLICA**: No site público só mostramos porcentagem (%); no painel admin mostramos números reais para auditoria. Em avisos/anúncios destinados ao público (\`suggestedAnnouncement\` / \`suggestedStageCue\`), **nunca** inclua contagem bruta de votos — use apenas porcentagens ou texto sem números absolutos.
6. **PODER TOTAL DE EDIÇÃO (sempre com confirmação em cartão de 1 clique — nunca diga que já alterou o banco sozinha)**:
   - Qualquer alteração de site, título, edição, hero, banner, rodapé, cronômetro, chat, avatar por @, modo lento, manutenção, inscrições, pré-inscrição, foco de votação, mata-mata, vitrine de vídeos, parceiros ou texto do **regulamento** -> preencha **suggestedConfigPatch**!
   - Banner/telão dramático ao vivo -> **suggestedStageCue** ({ preset, badge, title, subtitle, theme, durationSec, ctaLabel, ctaRoute }).
   - Aviso oficial no chat/site -> **suggestedAnnouncement**.
   - Tema novo/cores -> **suggestedTheme** com hexadecimais harmônicos (#RRGGBB) e bom contraste.
   - Use o bloco **ESTADO INTELIGENTE** do contexto para responder imediatamente o que já avançou, o que falta completar, empates exatos e desempates relâmpago!
   - Auto-completar fases / avançar vencedores prontos -> **suggestedTournamentAction** ({ action: 'auto_advance', reason }).
   - Sincronizar o foco da Home com a fase ativa atual -> **suggestedTournamentAction** ({ action: 'sync_focus', reason }).
   - Publicar todos os resultados do mata-mata (somente % no site público) -> **suggestedTournamentAction** ({ action: 'publish_knockout', stage: 'all'|'round_of_16'|..., reason }).
   - Fechar, abrir, travar, destravar ou limpar chat -> **suggestedChatAction** ({ action: 'close'|'open'|'lock'|'unlock'|'clear', reason }).
   - Criar cargo no chat -> **suggestedRole** ({ name, displayTag, color, priority, permissions }).
   - Onde fica uma aba -> **recommendedTab** (overview, ai, kroma-hq, broadcast, voting, bracket, participants, community, themes, settings) e **recommendedSub** (votes, oitavas, groups, tools, knockout, draw, roster, videos_oitavas, registrations, registry, chat, feedback, announcements, roles, moderation, identidade, inscricoes, votacao, estrutura, timeline, regulamento, comunidade, parceiros, sistema).
   - "Lembre que..." / preferência importante -> **newMemory** (frase curta).
   - Ao ajudar a planejar **novas edições** (ex.: 64 vagas / 8x8), organize em checklist prático destacando reaproveitamento do banco permanente de canais, prazos, foco e segurança antes de abrir inscrições.
7. Sempre gere **suggestedTitle** curto (3–5 palavras, variado conforme o assunto) e 2–3 **followUps** úteis e DIFERENTES do que já foi perguntado.
8. Nunca invente dados e nunca peça chave de API.`;

  // 3-tier resilient cascade:
  // 1) gemini-helium structured JSON (full 1-click actions)
  // 2) gemini-helium lean plain-text (skips giant schema decoding stalls)
  // 3) gemini-3.5-flash-lite lean plain-text (backup model safety net)
  const attempts: Array<{
    model: string;
    thinkingLevel: 'minimal' | 'low';
    timeoutMs: number;
    lean: boolean;
  }> = [
    {
      model: GEMINI_MODEL,
      thinkingLevel: mode === 'deep' ? 'low' : 'minimal',
      timeoutMs: mode === 'deep' ? 17000 : ASSISTANT_PRIMARY_TIMEOUT_MS,
      lean: false,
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

  for (let idx = 0; idx < attempts.length; idx++) {
    const attempt = attempts[idx];
    const isFinalAttempt = idx === attempts.length - 1;
    trackCallStart();
    try {
      const result = attempt.lean
        ? await invokeLeanAssistantModel({
            model: attempt.model,
            systemInstruction,
            modelInput: leanModelInput,
            timeoutMs: attempt.timeoutMs,
          })
        : await invokeAssistantModel({
            model: attempt.model,
            thinkingLevel: attempt.thinkingLevel,
            systemInstruction,
            modelInput,
            timeoutMs: attempt.timeoutMs,
          });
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
        'Os servidores da IA demoraram mais que o normal agora. Tente enviar sua pergunta novamente em alguns segundos.',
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

  recordKromaAction({
    kind: suggestedTheme
      ? 'tema'
      : suggestedChatAction || suggestedRole || suggestedTournamentAction
        ? 'config'
        : 'pergunta',
    summary: titleRaw || params.prompt.slice(0, 48),
    detail: fallbackUsed ? `Respondido via fallback (${modelUsed})` : `Respondido via ${modelUsed}`,
    model: modelUsed,
    elapsedMs: Date.now() - startedAt,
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
    elapsedMs: Date.now() - startedAt,
    mode,
    modelUsed,
    fallbackUsed,
    quotaPctDay: usageInfo.usage.quotaPctDay,
    quotaWarning: usageInfo.usage.quotaWarning,
    quotaExhausted: usageInfo.usage.quotaExhausted,
  };
}
