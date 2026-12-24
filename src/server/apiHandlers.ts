import crypto from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { getLastDatabaseError, getPool, isDatabaseConfigured } from '../db/index.js';
import { getFirebaseAdminStatus, verifyFirebaseIdToken } from '../lib/firebase-admin.js';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  HttpError,
  checkChannelRegistryInDb,
  deleteFeedbackInDb,
  enqueueChatModerationItemInDb,
  executeAdminAction,
  getAdminFullState,
  getBeatSyncLeaderboardInDb,
  normalizeBeatSyncDifficultyFilter,
  getChatFastSnapshotInDb,
  getCommunityFeed,
  getDqDossierForAdmin,
  getEnvAdminEmails,
  getKromaRuntimePayload,
  getPublicChampionshipState,
  getUserHistoryForAdmin,
  getVoteForensicsForAdmin,
  getVoterReceiptsMap,
  hasVoterHistoryInDb,
  invalidateAiContextCache,
  invalidatePublicStateCache,
  isEmailAuthorizedAdmin,
  listChatModerationQueueForAdmin,
  listChatRolesForAdmin,
  listFeedbackForAdmin,
  markFeedbackReadInDb,
  resolveChatModerationItemInDb,
  sanitizePublicConfig,
  sendChatMessageInDb,
  submitBeatSyncScoreInDb,
  submitFeedbackInDb,
  submitPreRegistrationInDb,
  submitRegistrationInDb,
  submitVoteInDb,
  toggleAnnouncementLikeInDb,
  validateSecretNewYearInviteInDb,
  verifyChatSenderCanPostInDb,
} from './dbService.js';
import {
  DEFAULT_KROMA_PERMISSIONS,
  GEMINI_FAST_MODEL,
  GEMINI_MODEL,
  GeminiQuotaError,
  GeminiTimeoutError,
  clearKromaErrorLogs,
  detectExplicitViolation,
  getKromaUsageSummary,
  isGeminiConfigured,
  moderateChatMessageWithAi,
  pingKromaModel,
  recordKromaAction,
  runAdminAiAssistant,
  runKromaDqEvaluation,
  sanitizeAiHistory,
  sanitizeKromaOperatorProfile,
} from './geminiService.js';
import { normalizeClientIp } from '../utils/voteForensics.js';
import {
  dispatchDueVoteReminders,
  escapeHtml,
  getEmailProviderStatus,
  getReminderStatsForAdmin,
  getReminderStatusForDevice,
  maybeAutoDispatchDueReminders,
  sendTestReminderEmail,
  subscribeVoteReminderInDb,
  unsubscribeByTokenInDb,
  unsubscribeDeviceInDb,
  updateReminderPreferencesInDb,
} from './reminderService.js';

export interface ApiRequest extends IncomingMessage {
  body?: unknown;
  ip?: string;
}

export interface ApiResponse extends ServerResponse {
  status?: (code: number) => ApiResponse;
  json?: (payload: unknown) => void;
}

interface RateBucket {
  count: number;
  resetAt: number;
}

interface ChallengeRecord {
  nonce: string;
  voterId: string;
  groupId: string;
  expiresAt: number;
}

interface StatelessChallengePayload {
  nonce: string;
  voterId: string;
  groupId: string;
  expiresAt: number;
}

const activeAiByAdmin = new Map<string, number>();

function writeSseEvent(res: ApiResponse, event: string, data: unknown) {
  if (res.writableEnded || res.destroyed) return;
  try {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  } catch {
    // Client socket already closed
  }
}

const EPHEMERAL_DEV_SECRET = crypto.randomBytes(32).toString('hex');

const ipRateMap = new Map<string, RateBucket>();
const voterRateMap = new Map<string, RateBucket>();
const pendingChallenges = new Map<string, ChallengeRecord>();
const usedChallengeNonces = new Map<string, number>();

function pruneStores() {
  const now = Date.now();
  for (const [k, v] of ipRateMap.entries()) {
    if (v.resetAt <= now) ipRateMap.delete(k);
  }
  for (const [k, v] of voterRateMap.entries()) {
    if (v.resetAt <= now) voterRateMap.delete(k);
  }
  for (const [k, v] of pendingChallenges.entries()) {
    if (v.expiresAt <= now) pendingChallenges.delete(k);
  }
  for (const [k, exp] of usedChallengeNonces.entries()) {
    if (exp <= now) usedChallengeNonces.delete(k);
  }
}

setInterval(pruneStores, 60_000).unref?.();

function resolveHmacSecret(): string {
  const envSecret = process.env['VOTING_HMAC_SECRET']?.trim();
  if (envSecret && envSecret.length >= 16) {
    return envSecret;
  }
  const vercelProjectKey = process.env['VERCEL_PROJECT_ID']?.trim();
  if (vercelProjectKey) {
    return crypto
      .createHmac('sha256', vercelProjectKey)
      .update(process.env['VERCEL_ORG_ID']?.trim() || vercelProjectKey)
      .digest('hex');
  }
  return EPHEMERAL_DEV_SECRET;
}

function sendJson(res: ApiResponse, statusCode: number, payload: unknown) {
  if (res.writableEnded) return;
  if (!res.headersSent) {
    res.statusCode = statusCode;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
  }
  res.end(JSON.stringify(payload));
}

async function readJsonBody(
  req: ApiRequest,
  maxBytes = 256_000,
): Promise<Record<string, unknown>> {
  if (Buffer.isBuffer(req.body)) {
    const raw = req.body.toString('utf8').trim();
    try {
      return raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  }
  if (req.body && typeof req.body === 'object') {
    return req.body as Record<string, unknown>;
  }
  if (typeof req.body === 'string' && req.body.trim()) {
    try {
      return JSON.parse(req.body) as Record<string, unknown>;
    } catch {
      return {};
    }
  }
  if (req.readableEnded) return {};
  return await new Promise<Record<string, unknown>>((resolve, reject) => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    let exceeded = false;
    req.on('data', (chunk: Buffer) => {
      totalBytes += chunk.length;
      if (totalBytes <= maxBytes) {
        chunks.push(chunk);
      } else {
        exceeded = true;
      }
    });
    req.on('end', () => {
      if (exceeded) {
        reject(new HttpError(413, 'Tamanho máximo da requisição excedido.'));
        return;
      }
      try {
        const raw = Buffer.concat(chunks).toString('utf8').trim();
        resolve(raw ? (JSON.parse(raw) as Record<string, unknown>) : {});
      } catch {
        resolve({});
      }
    });
    req.on('error', () => resolve({}));
  });
}

function checkRateLimit(
  map: Map<string, RateBucket>,
  key: string,
  maxRequests: number,
  windowMs: number,
): boolean {
  const now = Date.now();
  const bucket = map.get(key);
  if (!bucket || bucket.resetAt <= now) {
    map.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (bucket.count >= maxRequests) {
    return false;
  }
  bucket.count += 1;
  return true;
}

function getClientIp(req: ApiRequest): string {
  const candidates = [
    req.headers['x-vercel-forwarded-for'],
    req.headers['x-forwarded-for'],
    req.headers['x-real-ip'],
    req.ip,
    req.socket?.remoteAddress,
  ];
  for (const candidate of candidates) {
    const normalized = normalizeClientIp(candidate);
    if (normalized) return normalized;
  }
  return 'unknown';
}

export function signValue(payload: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(payload).digest('hex');
}

export function createSignedToken(value: string, secret: string): string {
  return `${value}.${signValue(value, secret)}`;
}

export function verifySignedToken(token: string, secret: string): string | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [value, sig] = parts;
  if (!value || !sig || !/^[a-zA-Z0-9_\-]+$/.test(value)) return null;
  const expected = signValue(value, secret);
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expBuf)) return null;
  return value;
}

export function signStatelessChallenge(payload: StatelessChallengePayload, secret: string): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = signValue(encoded, secret);
  return `${encoded}.${sig}`;
}

export function verifyStatelessChallenge(token: string, secret: string): StatelessChallengePayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;
  const expected = signValue(encoded, secret);
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expBuf)) return null;
  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8'),
    ) as StatelessChallengePayload;
    if (
      typeof parsed?.nonce !== 'string' ||
      typeof parsed?.voterId !== 'string' ||
      typeof parsed?.groupId !== 'string' ||
      typeof parsed?.expiresAt !== 'number'
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function verifySubmittedChallengeProof(params: {
  challengeProof: string;
  contestId: string;
  participantId: string;
  candidateVoterIds: string[];
  secret: string;
}): boolean {
  const parts = params.challengeProof.split('.');
  if (parts.length !== 2) return false;
  const [tsStr, sig] = parts;
  if (!/^\d{10,16}$/.test(tsStr) || !/^[a-f0-9]{64}$/i.test(sig)) return false;
  const ts = Number(tsStr);
  const ageMs = Date.now() - ts;
  if (!Number.isFinite(ts) || ageMs < -30_000 || ageMs > 600_000) return false;
  const sigBuf = Buffer.from(sig.toLowerCase(), 'utf8');
  for (const vid of params.candidateVoterIds) {
    const expected = signValue(
      `${vid}:${params.contestId}:${params.participantId}:${tsStr}`,
      params.secret,
    );
    const expBuf = Buffer.from(expected.toLowerCase(), 'utf8');
    if (sigBuf.length === expBuf.length && crypto.timingSafeEqual(sigBuf, expBuf)) {
      return true;
    }
  }
  return false;
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  if (!cookieHeader) return {};
  const result: Record<string, string> = {};
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) result[key] = decodeURIComponent(val);
  }
  return result;
}

function isValidId(val: unknown): val is string {
  return typeof val === 'string' && val.length >= 1 && val.length <= 64 && /^[a-zA-Z0-9_\-]+$/.test(val);
}

function setVoterCookie(res: ApiResponse, signedToken: string) {
  res.setHeader(
    'Set-Cookie',
    `campjp_voter=${encodeURIComponent(signedToken)}; Path=/; Max-Age=2592000; HttpOnly; Secure; SameSite=None; Partitioned`,
  );
}

export function verifySameOriginRequest(req: ApiRequest, res: ApiResponse): boolean {
  const secFetchSite = req.headers['sec-fetch-site'];
  if (typeof secFetchSite === 'string' && secFetchSite.trim().toLowerCase() === 'cross-site') {
    sendJson(res, 403, { error: 'Requisição cross-site não permitida.' });
    return false;
  }

  const origin = req.headers.origin;
  if (!origin || typeof origin !== 'string') {
    return true;
  }

  const allowedHosts = new Set<string>();
  const addHostHeader = (raw: string | string[] | undefined) => {
    if (!raw) return;
    const list = Array.isArray(raw) ? raw.join(',') : raw;
    for (const item of list.split(',')) {
      const clean = item.trim().toLowerCase();
      if (clean) {
        allowedHosts.add(clean);
        allowedHosts.add(clean.split(':')[0]);
      }
    }
  };

  addHostHeader(req.headers['x-forwarded-host']);
  addHostHeader(req.headers.host);
  addHostHeader(process.env['VERCEL_URL']);
  addHostHeader(process.env['VERCEL_BRANCH_URL']);
  addHostHeader(process.env['VERCEL_PROJECT_PRODUCTION_URL']);

  if (process.env['APP_URL']) {
    try {
      const appUrl = new URL(process.env['APP_URL']);
      allowedHosts.add(appUrl.host.toLowerCase());
      allowedHosts.add(appUrl.hostname.toLowerCase());
    } catch {
      // Ignore invalid APP_URL
    }
  }

  try {
    const parsed = new URL(origin);
    const originHost = parsed.host.toLowerCase();
    const originHostname = parsed.hostname.toLowerCase();
    if (!allowedHosts.has(originHost) && !allowedHosts.has(originHostname)) {
      sendJson(res, 403, { error: 'Origem da requisição não autorizada.' });
      return false;
    }
  } catch {
    sendJson(res, 403, { error: 'Cabeçalho de origem inválido.' });
    return false;
  }
  return true;
}

function getQueryParams(req: ApiRequest): URLSearchParams {
  try {
    const rawUrl = req.url || '/';
    const idx = rawUrl.indexOf('?');
    return new URLSearchParams(idx >= 0 ? rawUrl.slice(idx + 1) : '');
  } catch {
    return new URLSearchParams();
  }
}

function setResponseCookies(res: ApiResponse, cookiesList: string[]) {
  res.setHeader('Set-Cookie', cookiesList);
}

const LEGACY_VOTER_ID_REGEX = /^v_[a-f0-9]{16,40}$/i;

function extractLegacyVoterId(req: ApiRequest, cookies?: Record<string, string>): string | null {
  const parsedCookies = cookies || parseCookies(req.headers.cookie);
  const fromHeader =
    typeof req.headers['x-legacy-voter-id'] === 'string'
      ? req.headers['x-legacy-voter-id'].trim()
      : '';
  if (fromHeader && LEGACY_VOTER_ID_REGEX.test(fromHeader)) {
    return fromHeader;
  }
  const fromCookie = (parsedCookies['campjp_device_id'] || '').trim();
  if (fromCookie && LEGACY_VOTER_ID_REGEX.test(fromCookie)) {
    return fromCookie;
  }
  return null;
}

async function resolveOrCreateVisitorIdentity(req: ApiRequest, res: ApiResponse): Promise<{
  voterId: string;
  sessionToken: string;
  userUuid: string;
  uuidToken: string;
  legacyVoterId: string | null;
}> {
  const secret = resolveHmacSecret();
  const cookies = parseCookies(req.headers.cookie);
  const legacyVoterId = extractLegacyVoterId(req, cookies);

  const voterCookie = cookies['campjp_voter'];
  const voterHeader =
    typeof req.headers['x-voter-token'] === 'string' ? req.headers['x-voter-token'] : undefined;
  let voterId =
    (voterCookie ? verifySignedToken(voterCookie, secret) : null) ||
    (voterHeader ? verifySignedToken(voterHeader, secret) : null);

  // Preserve returning voters from the previous Firebase version so they keep receipts and cannot vote twice
  if (legacyVoterId && legacyVoterId !== voterId) {
    try {
      if (await hasVoterHistoryInDb(legacyVoterId)) {
        voterId = legacyVoterId;
      }
    } catch {
      // Ignore transient lookup issues; submitVoteInDb still enforces legacyVoterId deduplication
    }
  }

  if (!voterId) {
    voterId = `v_${crypto.randomBytes(16).toString('hex')}`;
  }
  const sessionToken = `${voterId}.${signValue(voterId, secret)}`;

  const uuidCookie = cookies['campjp_uuid'];
  const uuidHeader =
    typeof req.headers['x-visitor-token'] === 'string' ? req.headers['x-visitor-token'] : undefined;
  let userUuid =
    (uuidCookie ? verifySignedToken(uuidCookie, secret) : null) ||
    (uuidHeader ? verifySignedToken(uuidHeader, secret) : null);

  if (!userUuid) {
    userUuid = `u_${crypto.randomUUID().replace(/-/g, '')}`;
  }
  const uuidToken = `${userUuid}.${signValue(userUuid, secret)}`;

  setResponseCookies(res, [
    `campjp_voter=${encodeURIComponent(sessionToken)}; Path=/; Max-Age=2592000; HttpOnly; Secure; SameSite=None; Partitioned`,
    `campjp_uuid=${encodeURIComponent(uuidToken)}; Path=/; Max-Age=31536000; HttpOnly; Secure; SameSite=None; Partitioned`,
  ]);

  return { voterId, sessionToken, userUuid, uuidToken, legacyVoterId };
}

function handleCaughtError(res: ApiResponse, err: unknown, fallbackMsg: string) {
  if (res.writableEnded) return;
  if (err instanceof HttpError) {
    sendJson(res, err.statusCode, { error: err.message, ...(err.details || {}) });
    return;
  }
  console.error(fallbackMsg, err);
  sendJson(res, 500, { error: err instanceof Error ? err.message : fallbackMsg });
}

export async function handleHealth(_req: ApiRequest, res: ApiResponse) {
  try {
    res.setHeader('Cache-Control', 'no-store, max-age=0');
    const dbConfigured = isDatabaseConfigured();
    let dbReachable = false;
    let dbLatencyMs: number | null = null;
    let pingError: string | null = getLastDatabaseError();

    if (dbConfigured) {
      const startMs = Date.now();
      try {
        await getPool().query('SELECT 1');
        dbReachable = true;
        dbLatencyMs = Date.now() - startMs;
        pingError = null;
      } catch (err) {
        dbReachable = false;
        dbLatencyMs = Date.now() - startMs;
        pingError = err instanceof Error ? err.message : 'Falha ao conectar no PostgreSQL.';
      }
    }

    const fbStatus = getFirebaseAdminStatus();
    const hmacSecretConfigured = Boolean(process.env['VOTING_HMAC_SECRET']?.trim());

    sendJson(res, 200, {
      ok: !dbConfigured || dbReachable,
      status: !dbConfigured ? 'unconfigured' : dbReachable ? 'ok' : 'degraded',
      service: 'camp-jp',
      environment: process.env['VERCEL_ENV'] || 'local',
      dbConfigured,
      dbReachable,
      dbLatencyMs,
      dbError: pingError,
      firebaseProjectId: fbStatus.projectId,
      firebaseServiceAccountConfigured: fbStatus.hasServiceAccount,
      hmacSecretConfigured,
      serverTimeMs: Date.now(),
    });
  } catch (err) {
    handleCaughtError(res, err, 'Erro ao verificar saúde da API.');
  }
}

export async function handleVoterSession(req: ApiRequest, res: ApiResponse) {
  try {
    const identity = await resolveOrCreateVisitorIdentity(req, res);
    if (req.method === 'POST') {
      if (!verifySameOriginRequest(req, res)) return;
      const ip = getClientIp(req);
      if (!checkRateLimit(ipRateMap, `votesubmit:${ip}`, 30, 60_000)) {
        sendJson(res, 429, { error: 'Muitas tentativas de voto em sequência. Aguarde um instante.' });
        return;
      }
      const body = await readJsonBody(req);
      const contestId = typeof body['contestId'] === 'string' ? body['contestId'] : typeof body['groupId'] === 'string' ? body['groupId'] : '';
      const participantId = typeof body['participantId'] === 'string' ? body['participantId'] : '';
      const challengeProof = typeof body['challengeProof'] === 'string' ? body['challengeProof'] : '';
      const headerOrBodyToken =
        typeof body['sessionToken'] === 'string'
          ? verifySignedToken(body['sessionToken'], resolveHmacSecret())
          : null;
      const effectiveVoterId =
        identity.legacyVoterId && identity.voterId === identity.legacyVoterId
          ? identity.legacyVoterId
          : headerOrBodyToken || identity.voterId;

      if (!isValidId(contestId) || !isValidId(participantId)) {
        sendJson(res, 400, { error: 'Dados do confronto ou participante inválidos.' });
        return;
      }

      const secret = resolveHmacSecret();
      const candidateProofVoterIds = Array.from(
        new Set(
          [effectiveVoterId, identity.voterId, headerOrBodyToken, identity.legacyVoterId].filter(
            (v): v is string => Boolean(v),
          ),
        ),
      );
      if (
        !verifySubmittedChallengeProof({
          challengeProof,
          contestId,
          participantId,
          candidateVoterIds: candidateProofVoterIds,
          secret,
        })
      ) {
        sendJson(res, 403, {
          error: 'Validação de segurança do voto expirada ou inválida. Clique em votar novamente.',
        });
        return;
      }

      const voterUserAgent =
        typeof req.headers['user-agent'] === 'string'
          ? req.headers['user-agent'].trim().slice(0, 240)
          : '';
      const receipt = await submitVoteInDb({
        contestId,
        participantId,
        voterId: effectiveVoterId,
        legacyVoterId: identity.legacyVoterId,
        challengeProof,
        voterIp: ip === 'unknown' ? '' : ip,
        voterUserAgent,
        userUuid: identity.userUuid,
      });
      sendJson(res, 200, {
        ok: true,
        voterId: receipt.voterId || effectiveVoterId,
        userUuid: identity.userUuid,
        receipt,
      });
      return;
    }

    const query = getQueryParams(req);
    const contestId = query.get('contestId') || undefined;
    const includeReceipts = query.get('receipts') === '1' || Boolean(contestId);

    if (includeReceipts) {
      const receiptsData = await getVoterReceiptsMap(
        identity.voterId,
        contestId,
        identity.legacyVoterId,
      );
      sendJson(res, 200, {
        voterId: identity.voterId,
        sessionToken: identity.sessionToken,
        userUuid: identity.userUuid,
        uuidToken: identity.uuidToken,
        receipt: receiptsData.receipt,
        receiptsByContest: receiptsData.receiptsByContest,
      });
      return;
    }

    sendJson(res, 200, {
      voterId: identity.voterId,
      sessionToken: identity.sessionToken,
      userUuid: identity.userUuid,
      uuidToken: identity.uuidToken,
    });
  } catch (err) {
    handleCaughtError(res, err, 'Erro ao processar sessão de votação.');
  }
}

export async function handleVotingChallenge(req: ApiRequest, res: ApiResponse) {
  try {
    if (req.method !== 'POST') {
      sendJson(res, 405, { error: 'Método não permitido.' });
      return;
    }
    if (!verifySameOriginRequest(req, res)) return;

    const secret = resolveHmacSecret();
    const ip = getClientIp(req);
    if (!checkRateLimit(ipRateMap, `challenge:${ip}`, 30, 60_000)) {
      sendJson(res, 429, {
        error: 'Muitas solicitações em sequência. Aguarde alguns segundos e tente novamente.',
      });
      return;
    }

    const body = await readJsonBody(req);
    const { groupId, sessionToken } = body;
    if (!isValidId(groupId)) {
      sendJson(res, 400, { error: 'Identificador de grupo ou confronto inválido.' });
      return;
    }

    const cookies = parseCookies(req.headers.cookie);
    const voterFromCookie = cookies['campjp_voter']
      ? verifySignedToken(cookies['campjp_voter'], secret)
      : null;
    const voterFromHeader =
      typeof req.headers['x-voter-token'] === 'string'
        ? verifySignedToken(req.headers['x-voter-token'], secret)
        : null;
    const voterFromBody =
      typeof sessionToken === 'string' ? verifySignedToken(sessionToken, secret) : null;
    const legacyVoterId = extractLegacyVoterId(req, cookies);
    let voterId = voterFromCookie || voterFromHeader || voterFromBody;
    let cookieNeedsUpdate = false;

    if (legacyVoterId && legacyVoterId !== voterId) {
      try {
        if (await hasVoterHistoryInDb(legacyVoterId)) {
          voterId = legacyVoterId;
          cookieNeedsUpdate = true;
        }
      } catch {
        // Ignore transient check
      }
    }

    if (!voterId) {
      voterId = `v_${crypto.randomBytes(16).toString('hex')}`;
      cookieNeedsUpdate = true;
    }

    const mintedSessionToken = createSignedToken(voterId, secret);
    if (cookieNeedsUpdate) {
      setVoterCookie(res, mintedSessionToken);
    }

    const nonce = crypto.randomBytes(16).toString('hex');
    const expiresAt = Date.now() + 600_000;

    pendingChallenges.set(nonce, {
      nonce,
      voterId,
      groupId,
      expiresAt,
    });

    const challengeToken = signStatelessChallenge(
      {
        nonce,
        voterId,
        groupId,
        expiresAt,
      },
      secret,
    );

    sendJson(res, 200, {
      nonce,
      voterId,
      sessionToken: mintedSessionToken,
      expiresInSeconds: 600,
      challengeToken,
    });
  } catch (err) {
    handleCaughtError(res, err, 'Erro ao gerar desafio de votação.');
  }
}

export async function handleVotingVerify(req: ApiRequest, res: ApiResponse) {
  try {
    if (req.method !== 'POST') {
      sendJson(res, 405, { error: 'Método não permitido.' });
      return;
    }
    if (!verifySameOriginRequest(req, res)) return;

  const secret = resolveHmacSecret();
  const ip = getClientIp(req);
  if (!checkRateLimit(ipRateMap, `verify:${ip}`, 20, 60_000)) {
    sendJson(res, 429, {
      error: 'Limite de votos por minuto atingido neste endereço. Aguarde um instante.',
    });
    return;
  }

  const body = await readJsonBody(req);
  const {
    nonce,
    groupId,
    participantId,
    sessionToken,
    challengeToken,
    votingOpensAt,
    votingClosesAt,
  } = body;

  if (typeof nonce !== 'string' || !/^[a-f0-9]{32}$/.test(nonce)) {
    sendJson(res, 400, { error: 'Token de confirmação inválido. Tente novamente.' });
    return;
  }

  if (!isValidId(groupId) || !isValidId(participantId)) {
    sendJson(res, 400, { error: 'Dados do confronto ou participante inválidos.' });
    return;
  }

  if (usedChallengeNonces.has(nonce)) {
    sendJson(res, 409, { error: 'Esta confirmação já foi utilizada. Clique em votar novamente.' });
    return;
  }

  const nowMs = Date.now();
  const cookies = parseCookies(req.headers.cookie);
  const voterFromCookie = cookies['campjp_voter']
    ? verifySignedToken(cookies['campjp_voter'], secret)
    : null;
  const voterFromBody =
    typeof sessionToken === 'string' ? verifySignedToken(sessionToken, secret) : null;

  const memoryRecord = pendingChallenges.get(nonce);
  const statelessRecord =
    typeof challengeToken === 'string' ? verifyStatelessChallenge(challengeToken, secret) : null;

  let challengeVoterId: string | null = null;
  let challengeGroupId: string | null = null;

  if (memoryRecord) {
    if (memoryRecord.expiresAt <= nowMs) {
      pendingChallenges.delete(nonce);
      sendJson(res, 410, { error: 'Sessão de confirmação expirada. Clique em votar novamente.' });
      return;
    }
    challengeVoterId = memoryRecord.voterId;
    challengeGroupId = memoryRecord.groupId;
  } else if (statelessRecord && statelessRecord.nonce === nonce) {
    if (statelessRecord.expiresAt <= nowMs) {
      sendJson(res, 410, { error: 'Sessão de confirmação expirada. Clique em votar novamente.' });
      return;
    }
    challengeVoterId = statelessRecord.voterId;
    challengeGroupId = statelessRecord.groupId;
  } else {
    // Fallback if client provided valid signed session token directly
    const directVoter = voterFromCookie || voterFromBody;
    if (!directVoter) {
      sendJson(res, 410, { error: 'Sessão não reconhecida. Atualize a página e tente novamente.' });
      return;
    }
    challengeVoterId = directVoter;
    challengeGroupId = groupId;
  }

  const voterFromHeader =
    typeof req.headers['x-voter-token'] === 'string'
      ? verifySignedToken(req.headers['x-voter-token'], secret)
      : null;
  const effectiveVoterId = voterFromCookie || voterFromHeader || voterFromBody || challengeVoterId;
  if (!effectiveVoterId || effectiveVoterId !== challengeVoterId || groupId !== challengeGroupId) {
    sendJson(res, 403, { error: 'Sessão de dispositivo incompatível. Atualize a página e tente novamente.' });
    return;
  }

  if (!checkRateLimit(voterRateMap, `voter:${effectiveVoterId}`, 10, 60_000)) {
    sendJson(res, 429, {
      error: 'Muitas tentativas seguidas neste dispositivo. Aguarde alguns segundos.',
    });
    return;
  }

  if (typeof votingOpensAt === 'string' && votingOpensAt.trim().length > 0) {
    const opensMs = Date.parse(votingOpensAt);
    if (!Number.isNaN(opensMs) && nowMs < opensMs) {
      sendJson(res, 403, { error: 'A janela de votação ainda não foi aberta.' });
      return;
    }
  }
  if (typeof votingClosesAt === 'string' && votingClosesAt.trim().length > 0) {
    const closesMs = Date.parse(votingClosesAt);
    if (!Number.isNaN(closesMs) && nowMs > closesMs) {
      sendJson(res, 403, { error: 'O prazo oficial de votação foi encerrado.' });
      return;
    }
  }

  pendingChallenges.delete(nonce);
  usedChallengeNonces.set(nonce, nowMs + 300_000);

  const timestamp = nowMs.toString();
  const proofSig = signValue(
    `${effectiveVoterId}:${groupId}:${participantId}:${timestamp}`,
    secret,
  );
  const challengeProof = `${timestamp}.${proofSig}`;

  sendJson(res, 200, {
    voterId: effectiveVoterId,
    challengeProof,
    verifiedAt: nowMs,
  });
  } catch (err) {
    handleCaughtError(res, err, 'Erro ao validar confirmação de voto.');
  }
}

export function classifyAdminTokenError(error: unknown): {
  statusCode: number;
  code: string;
  message: string;
} {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || '')
      : '';
  const rawMessage =
    typeof error === 'object' && error !== null && 'message' in error
      ? String((error as { message?: unknown }).message || '')
      : '';
  if (code === 'auth/id-token-expired' || code === 'auth/user-disabled' || code === 'auth/id-token-revoked') {
    return {
      statusCode: 401,
      code,
      message: 'Sessão administrativa expirada ou revogada. Faça login novamente.',
    };
  }
  if (rawMessage.includes('"aud"') || rawMessage.toLowerCase().includes('audience')) {
    const activeProjectId = getFirebaseAdminStatus().projectId;
    return {
      statusCode: 401,
      code: code || 'auth/argument-error',
      message:
        `Token inválido para o projeto Firebase configurado no servidor (${activeProjectId}). Remova ou corrija FIREBASE_PROJECT_ID / FIREBASE_SERVICE_ACCOUNT_JSON na Vercel para usar gen-lang-client-0974544160.`,
    };
  }
  if (code.startsWith('auth/')) {
    return {
      statusCode: 401,
      code,
      message: 'Token de autenticação inválido para este projeto Firebase.',
    };
  }
  return {
    statusCode: 503,
    code: code || 'ADMIN_VERIFY_UNAVAILABLE',
    message: 'Falha temporária ao validar a sessão administrativa no servidor.',
  };
}

export async function handleAdminVerify(req: ApiRequest, res: ApiResponse) {
  try {
    res.setHeader('Cache-Control', 'no-store, max-age=0');
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      sendJson(res, 401, { authorized: false, error: 'Token de autenticação ausente.' });
      return;
    }

    const token = authHeader.slice('Bearer '.length).trim();
    if (!token) {
      sendJson(res, 401, { authorized: false, error: 'Token inválido.' });
      return;
    }

    let decoded;
    try {
      decoded = await verifyFirebaseIdToken(token);
    } catch (error) {
      console.error('Erro ao validar token administrativo:', error);
      const classified = classifyAdminTokenError(error);
      sendJson(res, classified.statusCode, {
        authorized: false,
        code: classified.code,
        error: classified.message,
      });
      return;
    }

    const signInProvider = decoded.firebase?.sign_in_provider;
    if (signInProvider === 'anonymous') {
      sendJson(res, 403, {
        authorized: false,
        error: 'Contas anônimas não possuem permissão administrativa.',
      });
      return;
    }

    const email = (decoded.email || '').toLowerCase();
    const verified = decoded.email_verified === true;
    if (!email) {
      sendJson(res, 403, { authorized: false, error: 'Conta sem e-mail associado.' });
      return;
    }
    if (!verified) {
      sendJson(res, 403, { authorized: false, error: 'E-mail administrativo não verificado.' });
      return;
    }

    try {
      const adminInfo = await isEmailAuthorizedAdmin(email);
      if (!adminInfo.authorized || !adminInfo.role) {
        sendJson(res, 403, {
          authorized: false,
          role: null,
          uid: decoded.uid,
          email,
          emailVerified: verified,
          isBootstrappedAdmin: false,
          error: 'Esta conta não tem permissão administrativa registrada para o CAMP JP.',
        });
        return;
      }
      sendJson(res, 200, {
        authorized: true,
        role: adminInfo.role,
        uid: decoded.uid,
        email,
        emailVerified: verified,
        isBootstrappedAdmin: adminInfo.isBootstrapped,
      });
    } catch (error) {
      console.error('Erro ao consultar autorização administrativa:', error);
      sendJson(res, 500, {
        authorized: false,
        error: 'Erro ao verificar permissões administrativas no servidor.',
      });
    }
  } catch (err) {
    handleCaughtError(res, err, 'Erro ao validar sessão administrativa.');
  }
}

async function requireAdminIdentity(
  req: ApiRequest,
  res: ApiResponse,
): Promise<{ email: string; uid: string; role: 'super_admin' | 'admin' } | null> {
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    sendJson(res, 401, { error: 'Autenticação administrativa necessária.' });
    return null;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    sendJson(res, 401, { error: 'Token administrativo inválido.' });
    return null;
  }

  let decoded;
  try {
    decoded = await verifyFirebaseIdToken(token);
  } catch (err) {
    console.error('Falha ao validar sessão administrativa:', err);
    const classified = classifyAdminTokenError(err);
    sendJson(res, classified.statusCode, { code: classified.code, error: classified.message });
    return null;
  }

  if (decoded.firebase?.sign_in_provider === 'anonymous') {
    sendJson(res, 403, { error: 'Contas anônimas não possuem permissão administrativa.' });
    return null;
  }

  const email = (decoded.email || '').toLowerCase();
  if (!email || decoded.email_verified !== true) {
    sendJson(res, 403, { error: 'E-mail administrativo não verificado.' });
    return null;
  }

  const adminInfo = await isEmailAuthorizedAdmin(email);
  if (!adminInfo.authorized || !adminInfo.role) {
    sendJson(res, 403, { error: 'Esta conta não tem permissão administrativa.' });
    return null;
  }
  return { email, uid: decoded.uid, role: adminInfo.role };
}

export async function handlePublicState(req: ApiRequest, res: ApiResponse) {
  if (req.method !== 'GET') {
    sendJson(res, 405, { error: 'Método não permitido.' });
    return;
  }
  try {
    const query = getQueryParams(req);
    const isAdminQuery = query.get('admin') === '1';
    if (isAdminQuery) {
      res.setHeader('Cache-Control', 'no-store, max-age=0');
    } else {
      res.setHeader('Cache-Control', 'public, max-age=1, s-maxage=3, stale-while-revalidate=12');
    }
    const state = await getPublicChampionshipState(false);
    // No-cron auto-dispatcher: trigger without blocking the state response
    void maybeAutoDispatchDueReminders({
      appBaseUrl: resolveRequestAppOrigin(req),
      force: false,
      timeoutMs: 3500,
    }).catch(() => undefined);
    sendJson(res, 200, {
      ...state,
      config: sanitizePublicConfig(state.config),
    });
  } catch (err) {
    handleCaughtError(res, err, 'Erro ao carregar estado público do campeonato.');
  }
}

export async function handleRegistrations(req: ApiRequest, res: ApiResponse) {
  try {
    if (req.method === 'GET') {
      const query = getQueryParams(req);
      const validateInvite = query.get('validateInvite') || '';
      if (validateInvite) {
        res.setHeader('Cache-Control', 'no-store, max-age=0');
        const invite = await validateSecretNewYearInviteInDb(validateInvite);
        sendJson(res, 200, invite);
        return;
      }
      const channelUrl = query.get('channelUrl') || '';
      if (!channelUrl) {
        sendJson(res, 400, { error: 'Informe channelUrl para consultar o registro.' });
        return;
      }
      const record = await checkChannelRegistryInDb(channelUrl);
      sendJson(res, 200, { record });
      return;
    }

    if (req.method === 'POST') {
      if (!verifySameOriginRequest(req, res)) return;
      const ip = getClientIp(req);
      if (!checkRateLimit(ipRateMap, `reg:${ip}`, 15, 60_000)) {
        sendJson(res, 429, { error: 'Muitas tentativas em sequência. Aguarde um minuto.' });
        return;
      }
      const body = await readJsonBody(req);
      const action = String(body['action'] || 'register');
      if (action === 'pre-register') {
        const record = await submitPreRegistrationInDb({
          name: String(body['name'] || ''),
          channelInput: String(body['channelInput'] || body['channelUrl'] || ''),
          avatarUrl: typeof body['avatarUrl'] === 'string' ? body['avatarUrl'] : '',
          notes: typeof body['notes'] === 'string' ? body['notes'] : '',
          firstTimePriority: body['firstTimePriority'] !== false,
          editionTag: typeof body['editionTag'] === 'string' ? body['editionTag'] : 'Edição de Ano Novo',
          inviteToken: typeof body['inviteToken'] === 'string' ? body['inviteToken'] : '',
        });
        invalidatePublicStateCache();
        sendJson(res, 200, {
          ok: true,
          record,
          preRegistrationCount: record.preRegistrationCount,
          preRegistrationLimit: record.preRegistrationLimit,
        });
        return;
      }
      const record = await submitRegistrationInDb({
        name: String(body['name'] || ''),
        channelInput: String(body['channelInput'] || body['channelUrl'] || ''),
        avatarUrl: typeof body['avatarUrl'] === 'string' ? body['avatarUrl'] : '',
        contactInfo: typeof body['contactInfo'] === 'string' ? body['contactInfo'] : '',
        notes: typeof body['notes'] === 'string' ? body['notes'] : '',
        editionTag: typeof body['editionTag'] === 'string' ? body['editionTag'] : '',
      });
      invalidatePublicStateCache();
      sendJson(res, 200, { ok: true, record });
      return;
    }

    sendJson(res, 405, { error: 'Método não permitido.' });
  } catch (err) {
    handleCaughtError(res, err, 'Erro ao processar inscrição.');
  }
}

export function verifyCronSecretHeader(req: ApiRequest): boolean {
  const configured = process.env['CRON_SECRET']?.trim();
  if (!configured || configured.length < 12) return false;
  const authHeader = typeof req.headers.authorization === 'string' ? req.headers.authorization.trim() : '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice('Bearer '.length).trim() : '';
  const xCron = typeof req.headers['x-cron-secret'] === 'string' ? req.headers['x-cron-secret'].trim() : '';
  const provided = bearer || xCron;
  if (!provided) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(configured);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function resolveRequestAppOrigin(req: ApiRequest): string {
  const envUrl = process.env['APP_URL']?.trim();
  if (envUrl) return envUrl.replace(/\/+$/, '');
  const protoHeader = typeof req.headers['x-forwarded-proto'] === 'string'
    ? req.headers['x-forwarded-proto'].split(',')[0].trim()
    : 'https';
  const hostHeader = typeof req.headers['x-forwarded-host'] === 'string'
    ? req.headers['x-forwarded-host'].split(',')[0].trim()
    : typeof req.headers.host === 'string'
      ? req.headers.host.trim()
      : 'camp-jp.vercel.app';
  const safeProto = protoHeader === 'http' ? 'http' : 'https';
  return `${safeProto}://${hostHeader}`;
}

function sendHtmlPage(res: ApiResponse, statusCode: number, title: string, message: string, origin: string) {
  if (res.writableEnded) return;
  const safeTitle = escapeHtml(title);
  const safeMessage = escapeHtml(message);
  const safeOrigin = escapeHtml(origin);
  if (!res.headersSent) {
    res.statusCode = statusCode;
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store, max-age=0');
  }
  res.end(`<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${safeTitle} · CAMP JP</title>
</head>
<body style="margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#070709;color:#e4e4e7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;padding:20px;">
  <div style="max-width:440px;width:100%;background:#0f0f13;border:1px solid #27272a;border-radius:16px;padding:28px;text-align:center;">
    <h1 style="margin:0 0 10px 0;font-size:20px;color:#fff;">${safeTitle}</h1>
    <p style="margin:0 0 22px 0;font-size:14px;line-height:1.6;color:#a1a1aa;">${safeMessage}</p>
    <a href="${safeOrigin}/" style="display:inline-block;padding:12px 22px;background:#fbbf24;color:#09090b;font-weight:700;font-size:13px;border-radius:10px;text-decoration:none;">Voltar ao CAMP JP</a>
  </div>
</body>
</html>`);
}

export async function handleCommunity(req: ApiRequest, res: ApiResponse) {
  try {
    const query = getQueryParams(req);
    const viewParam = query.get('view') || '';

    // Public signed unsubscribe link (no session cookie required)
    if (req.method === 'GET' && viewParam === 'reminder-unsubscribe') {
      const token = query.get('token') || '';
      const ok = await unsubscribeByTokenInDb(token);
      const origin = resolveRequestAppOrigin(req);
      if (ok) {
        sendHtmlPage(
          res,
          200,
          'Lembretes cancelados',
          'Pronto! Você não receberá mais e-mails de lembrete do CAMP JP. Você pode ativar novamente quando quiser direto no site.',
          origin,
        );
      } else {
        sendHtmlPage(
          res,
          400,
          'Link inválido ou expirado',
          'Não foi possível confirmar o cancelamento deste lembrete. Se preferir, abra o site e gerencie suas preferências no botão Me lembre.',
          origin,
        );
      }
      return;
    }

    // Protected cron trigger for automated reminder dispatch
    if (viewParam === 'reminder-cron' && (req.method === 'GET' || req.method === 'POST')) {
      res.setHeader('Cache-Control', 'no-store, max-age=0');
      let authorized = verifyCronSecretHeader(req);
      if (!authorized) {
        const authHeader = req.headers.authorization;
        if (authHeader && authHeader.startsWith('Bearer ')) {
          try {
            const decoded = await verifyFirebaseIdToken(authHeader.slice('Bearer '.length).trim());
            if (
              decoded.firebase?.sign_in_provider !== 'anonymous' &&
              decoded.email_verified === true &&
              decoded.email
            ) {
              const info = await isEmailAuthorizedAdmin(decoded.email);
              authorized = info.authorized;
            }
          } catch {
            authorized = false;
          }
        }
      }
      if (!authorized) {
        sendJson(res, 401, { error: 'Não autorizado para disparar lembretes automáticos.' });
        return;
      }
      const dryRun = query.get('dryRun') === '1';
      const summary = await dispatchDueVoteReminders({
        appBaseUrl: resolveRequestAppOrigin(req),
        dryRun,
      });
      sendJson(res, 200, summary);
      return;
    }

    if (req.method === 'GET' && viewParam === 'sync-leaderboard') {
      res.setHeader('Cache-Control', 'public, max-age=3, stale-while-revalidate=10');
      const limitParam = Number(query.get('limit') || 15);
      const difficultyParam = normalizeBeatSyncDifficultyFilter(query.get('difficulty'));
      const leaderboard = await getBeatSyncLeaderboardInDb(limitParam, difficultyParam);
      sendJson(res, 200, { ok: true, difficulty: difficultyParam, leaderboard });
      return;
    }

    const identity = await resolveOrCreateVisitorIdentity(req, res);

    if (req.method === 'GET') {
      res.setHeader('Cache-Control', 'no-store, max-age=0');
      if (viewParam === 'reminder-status') {
        const status = await getReminderStatusForDevice(identity.userUuid);
        sendJson(res, 200, status);
        return;
      }
      if (query.get('view') === 'chat-fast') {
        const fast = await getChatFastSnapshotInDb({
          userUuid: identity.userUuid,
        });
        sendJson(res, 200, {
          ...fast,
          visitorUuid: identity.userUuid,
          uuidToken: identity.uuidToken,
        });
        return;
      }
      const includeClosed = query.get('includeClosed') !== '0';
      const feed = await getCommunityFeed({
        userUuid: identity.userUuid,
        includeClosedAnnouncements: includeClosed,
      });
      sendJson(res, 200, {
        ...feed,
        visitorUuid: identity.userUuid,
        uuidToken: identity.uuidToken,
      });
      return;
    }

    if (req.method === 'POST') {
      if (!verifySameOriginRequest(req, res)) return;
      const body = await readJsonBody(req);
      const action = String(body['action'] || '');

      if (action === 'submit-sync-score') {
        const ip = getClientIp(req);
        if (!checkRateLimit(ipRateMap, `beatscore:${ip}`, 15, 60_000)) {
          sendJson(res, 429, { error: 'Muitos envios seguidos no ranking. Aguarde um instante.' });
          return;
        }
        const saved = await submitBeatSyncScoreInDb({
          playerName: String(body['playerName'] || ''),
          score: Number(body['score'] || 0),
          maxCombo: Number(body['maxCombo'] || 0),
          accuracyPct: Number(body['accuracyPct'] || 0),
          difficulty: String(body['difficulty'] || 'pro'),
        });
        sendJson(res, 200, { ok: true, ...saved });
        return;
      }

      if (action === 'toggle-like') {
        const ip = getClientIp(req);
        if (!checkRateLimit(ipRateMap, `like:${ip}`, 40, 60_000)) {
          sendJson(res, 429, { error: 'Aguarde alguns segundos antes de curtir novamente.' });
          return;
        }
        const announcementId = String(body['announcementId'] || '').trim();
        if (!announcementId) {
          sendJson(res, 400, { error: 'Anúncio não informado.' });
          return;
        }
        const result = await toggleAnnouncementLikeInDb(announcementId, identity.userUuid);
        sendJson(res, 200, { ok: true, ...result });
        return;
      }

      if (action === 'send-message') {
        const ip = getClientIp(req);
        if (!checkRateLimit(ipRateMap, `chat:${ip}`, 30, 60_000)) {
          sendJson(res, 429, { error: 'Limite temporário de envios atingido.' });
          return;
        }
        let isAdmin = false;
        const authHeader = req.headers.authorization;
        if (authHeader && authHeader.startsWith('Bearer ')) {
          try {
            const decoded = await verifyFirebaseIdToken(authHeader.slice('Bearer '.length).trim());
            if (
              decoded.firebase?.sign_in_provider !== 'anonymous' &&
              decoded.email_verified === true &&
              decoded.email
            ) {
              const info = await isEmailAuthorizedAdmin(decoded.email);
              isAdmin = info.authorized;
            }
          } catch {
            isAdmin = false;
          }
        }
        const rawChannelName = String(body['channelName'] || '');
        const rawChannelUrl = typeof body['channelUrl'] === 'string' ? body['channelUrl'] : '';
        const rawAvatarUrl = typeof body['avatarUrl'] === 'string' ? body['avatarUrl'] : '';
        const rawMessage = String(body['message'] || '');

        const { bypassAi, preCheckedRoles } = await verifyChatSenderCanPostInDb({
          userUuid: identity.userUuid,
          channelName: rawChannelName,
          message: rawMessage,
          isAdmin,
        });

        if (!bypassAi) {
          let verdict = detectExplicitViolation(rawMessage);
          if (!verdict && isGeminiConfigured()) {
            try {
              const aiVerdict = await moderateChatMessageWithAi({
                channelName: rawChannelName,
                message: rawMessage,
              });
              if (aiVerdict.action === 'hold') {
                verdict = aiVerdict;
              }
            } catch (aiErr) {
              // Log transient AI outage without silently losing chat usability
              console.warn('[chat-ai-moderation] falha transitória:', aiErr instanceof Error ? aiErr.message : aiErr);
            }
          }

          if (verdict && verdict.action === 'hold') {
            const held = await enqueueChatModerationItemInDb({
              userUuid: identity.userUuid,
              channelName: rawChannelName,
              channelUrl: rawChannelUrl,
              avatarUrl: rawAvatarUrl,
              message: rawMessage,
              aiRisk: verdict.risk,
              aiCategory: verdict.category,
              aiReason: verdict.reason,
            });
            sendJson(res, 200, {
              ok: true,
              heldForReview: true,
              reason: held.aiReason,
              visitorUuid: identity.userUuid,
            });
            return;
          }
        }

        const message = await sendChatMessageInDb({
          userUuid: identity.userUuid,
          channelName: rawChannelName,
          channelUrl: rawChannelUrl,
          avatarUrl: rawAvatarUrl,
          message: rawMessage,
          isAdmin,
          skipPreChecks: true,
          preCheckedRoles,
        });
        sendJson(res, 200, { ok: true, message, visitorUuid: identity.userUuid });
        return;
      }

      if (action === 'subscribe-reminder') {
        const ip = getClientIp(req);
        if (!checkRateLimit(ipRateMap, `reminder:${ip}`, 15, 60_000)) {
          sendJson(res, 429, { error: 'Muitas tentativas em sequência. Aguarde um minuto.' });
          return;
        }
        try {
          const result = await subscribeVoteReminderInDb({
            email: String(body['email'] || ''),
            voterId: identity.legacyVoterId || identity.voterId,
            userUuid: identity.userUuid,
            phases: body['phases'],
            followUpEnabled: body['followUpEnabled'] !== false,
            followUpHours: body['followUpHours'] ?? 3,
          });
          // Send immediately if a selected phase is already open (no cron needed)
          await maybeAutoDispatchDueReminders({
            appBaseUrl: resolveRequestAppOrigin(req),
            force: true,
            timeoutMs: 4500,
          });
          sendJson(res, 200, { ok: true, ...result });
        } catch (err) {
          sendJson(res, 400, {
            error: err instanceof Error ? err.message : 'Não foi possível salvar seu lembrete.',
          });
        }
        return;
      }

      if (action === 'update-reminder-prefs') {
        try {
          const result = await updateReminderPreferencesInDb({
            userUuid: identity.userUuid,
            phases: body['phases'],
            followUpEnabled: body['followUpEnabled'] !== false,
            followUpHours: body['followUpHours'] ?? 3,
          });
          sendJson(res, 200, { ok: true, ...result });
        } catch (err) {
          sendJson(res, 400, {
            error: err instanceof Error ? err.message : 'Não foi possível atualizar preferências.',
          });
        }
        return;
      }

      if (action === 'unsubscribe-reminder') {
        const result = await unsubscribeDeviceInDb(identity.userUuid);
        sendJson(res, 200, result);
        return;
      }

      if (action === 'submit-feedback') {
        const ip = getClientIp(req);
        if (!checkRateLimit(ipRateMap, `feedback:${ip}`, 8, 60_000)) {
          sendJson(res, 429, { error: 'Muitos envios em sequência. Aguarde um minuto.' });
          return;
        }
        try {
          const item = await submitFeedbackInDb({
            authorName: typeof body['authorName'] === 'string' ? body['authorName'] : '',
            category: body['category'],
            message: String(body['message'] || ''),
            userUuid: identity.userUuid,
            pagePath: typeof body['pagePath'] === 'string' ? body['pagePath'] : '/',
          });
          sendJson(res, 200, { ok: true, id: item.id });
        } catch (err) {
          sendJson(res, 400, {
            error: err instanceof Error ? err.message : 'Não foi possível enviar seu feedback.',
          });
        }
        return;
      }

      sendJson(res, 400, { error: 'Ação de comunidade inválida.' });
      return;
    }

    sendJson(res, 405, { error: 'Método não permitido.' });
  } catch (err) {
    handleCaughtError(res, err, 'Erro ao processar comunidade.');
  }
}

export async function handleAdminEndpoint(req: ApiRequest, res: ApiResponse) {
  try {
    const authStartedAt = Date.now();
    const admin = await requireAdminIdentity(req, res);
    if (!admin) return;
    const authMs = Date.now() - authStartedAt;

    if (req.method === 'GET') {
      res.setHeader('Cache-Control', 'no-store, max-age=0');
      const query = getQueryParams(req);
      if (query.get('view') === 'vote-forensics') {
        const scope = query.get('scope') || 'all';
        const search = query.get('q') || '';
        const report = await getVoteForensicsForAdmin({ scope, search });
        sendJson(res, 200, report);
        return;
      }
      if (query.get('view') === 'dq-dossier') {
        const scope = query.get('scope') || 'all';
        const participantId = query.get('participantId') || '';
        const dossier = await getDqDossierForAdmin({ scope, participantId });
        sendJson(res, 200, dossier);
        return;
      }
      if (query.get('view') === 'reminder-stats') {
        const stats = await getReminderStatsForAdmin();
        sendJson(res, 200, stats);
        return;
      }
      if (query.get('view') === 'feedback') {
        const fb = await listFeedbackForAdmin();
        sendJson(res, 200, fb);
        return;
      }
      if (query.get('view') === 'chat-roles') {
        const roles = await listChatRolesForAdmin();
        sendJson(res, 200, { roles });
        return;
      }
      if (query.get('view') === 'ai-queue') {
        const queue = await listChatModerationQueueForAdmin();
        sendJson(res, 200, queue);
        return;
      }
      if (query.get('view') === 'ai-status') {
        const [queue, summary] = await Promise.all([
          listChatModerationQueueForAdmin(),
          Promise.resolve(getKromaUsageSummary()),
        ]);
        sendJson(res, 200, {
          configured: isGeminiConfigured(),
          localFilterActive: true,
          model: GEMINI_MODEL,
          fallbackModel: GEMINI_FAST_MODEL,
          pendingCount: queue.pendingCount,
          status: summary.status,
          quotaPctDay: summary.usage.quotaPctDay,
          quotaExhausted: summary.usage.quotaExhausted,
          quotaWarning: summary.usage.quotaWarning,
          callsToday: summary.usage.callsToday,
          softDailyLimit: summary.usage.softDailyLimit,
          callsLastMinute: summary.usage.callsLastMinute,
          softMinuteLimit: summary.usage.softMinuteLimit,
        });
        return;
      }
      if (query.get('view') === 'kroma-hq') {
        const [queue, full] = await Promise.all([
          listChatModerationQueueForAdmin(),
          getAdminFullState(),
        ]);
        const summary = getKromaUsageSummary();
        sendJson(res, 200, {
          configured: isGeminiConfigured(),
          localFilterActive: true,
          status: summary.status,
          primaryModel: GEMINI_MODEL,
          fallbackModel: GEMINI_FAST_MODEL,
          lastModelUsed: summary.lastModelUsed,
          usage: summary.usage,
          pendingModerationCount: queue.pendingCount,
          recentModeration: queue.items.slice(0, 15),
          recentActions: summary.recentActions,
          recentErrors: summary.recentErrors,
          memories: full.state.config.kromaMemories || [],
          permissions: {
            ...DEFAULT_KROMA_PERMISSIONS,
            ...(full.state.config.kromaPermissions || {}),
          },
          generatedAt: new Date().toISOString(),
        });
        return;
      }
      const inspectUuid = query.get('userUuid');
      if (inspectUuid) {
        const history = await getUserHistoryForAdmin(inspectUuid);
        sendJson(res, 200, history);
        return;
      }
      const data = await getAdminFullState();
      const fbStatus = getFirebaseAdminStatus();
      const emailStatus = getEmailProviderStatus();
      const systemStatus = {
        dbConfigured: isDatabaseConfigured(),
        firebaseProjectId: fbStatus.projectId,
        firebaseDatabaseId: fbStatus.databaseId,
        firebaseServiceAccountConfigured: fbStatus.hasServiceAccount,
        hmacSecretConfigured: Boolean(process.env['VOTING_HMAC_SECRET']?.trim()),
        adminEmailsConfigured: Boolean(process.env['ADMIN_EMAILS']?.trim()),
        envAdminEmails: admin.role === 'super_admin' ? getEnvAdminEmails() : [],
        appUrlConfigured: Boolean(process.env['APP_URL']?.trim()),
        youtubeApiConfigured: Boolean(process.env['YOUTUBE_API_KEY']?.trim()),
        emailProviderConfigured: emailStatus.providerConfigured,
        emailProvider: emailStatus.provider,
        environment: process.env['VERCEL_ENV'] || 'local',
        vercelRegion: process.env['VERCEL_REGION'] || 'local',
      };
      sendJson(res, 200, { ...data, systemStatus, actorEmail: admin.email, actorRole: admin.role });
      return;
    }

    if (req.method === 'POST') {
      if (!verifySameOriginRequest(req, res)) return;
      const body = await readJsonBody(req, 6_000_000);
      const action = String(body['action'] || '').trim();
      if (!action) {
        sendJson(res, 400, { error: 'Ação administrativa não informada.' });
        return;
      }
      if (action === 'dispatch-reminders') {
        const summary = await dispatchDueVoteReminders({
          appBaseUrl: resolveRequestAppOrigin(req),
          dryRun: body['dryRun'] === true,
        });
        sendJson(res, 200, summary);
        return;
      }
      if (action === 'send-test-reminder') {
        const ip = getClientIp(req);
        if (!checkRateLimit(ipRateMap, `testmail:${ip}`, 8, 60_000)) {
          sendJson(res, 429, { error: 'Muitos testes em sequência. Aguarde um minuto.' });
          return;
        }
        try {
          const rawPhase = String(body['phase'] || '').trim();
          const phase =
            rawPhase === 'round_of_16' ||
            rawPhase === 'quarterfinals' ||
            rawPhase === 'semifinals' ||
            rawPhase === 'final'
              ? rawPhase
              : undefined;
          const kind = body['kind'] === 'followup' ? 'followup' : 'initial';
          const result = await sendTestReminderEmail({
            to: String(body['to'] || admin.email),
            appBaseUrl: resolveRequestAppOrigin(req),
            phase,
            kind,
          });
          sendJson(res, 200, result);
        } catch (err) {
          sendJson(res, 400, {
            error: err instanceof Error ? err.message : 'Falha ao enviar e-mail de teste.',
          });
        }
        return;
      }
      if (action === 'mark-feedback-read') {
        const result = await markFeedbackReadInDb(
          String(body['feedbackId'] || ''),
          body['isRead'] !== false,
        );
        sendJson(res, 200, result);
        return;
      }
      if (action === 'delete-feedback') {
        const result = await deleteFeedbackInDb(String(body['feedbackId'] || ''));
        sendJson(res, 200, result);
        return;
      }
      if (action === 'resolve-ai-queue') {
        const decisionRaw = String(body['decision'] || '').trim();
        const decision =
          decisionRaw === 'approve' || decisionRaw === 'mute' ? decisionRaw : 'reject';
        const durationRaw = Number(body['durationMinutes']);
        const result = await resolveChatModerationItemInDb({
          id: String(body['itemId'] || ''),
          decision,
          actorEmail: admin.email,
          durationMinutes: Number.isFinite(durationRaw) && durationRaw > 0 ? durationRaw : null,
          reason: typeof body['reason'] === 'string' ? body['reason'] : undefined,
        });
        invalidateAiContextCache();
        sendJson(res, 200, result);
        return;
      }
      if (action === 'kroma-ping') {
        const result = await pingKromaModel();
        sendJson(res, 200, result);
        return;
      }
      if (action === 'kroma-clear-errors') {
        clearKromaErrorLogs();
        recordKromaAction({
          kind: 'config',
          summary: 'Log de erros limpo',
          detail: `Limpo manualmente por ${admin.email}`,
        });
        sendJson(res, 200, { ok: true });
        return;
      }
      if (action === 'kroma-dq-evaluate') {
        if (!isGeminiConfigured()) {
          sendJson(res, 503, {
            error:
              'GEMINI_API_KEY não está configurada neste ambiente. Adicione a chave nos segredos do servidor para ativar a avaliação da Kroma.',
          });
          return;
        }
        const ip = getClientIp(req);
        if (!checkRateLimit(ipRateMap, `kroma-dq:${ip}`, 15, 60_000)) {
          sendJson(res, 429, {
            error: 'Muitas avaliações de desclassificação seguidas. Aguarde um minuto.',
            quotaExhausted: true,
          });
          return;
        }
        const scope = typeof body['scope'] === 'string' ? body['scope'] : 'all';
        const participantId =
          typeof body['participantId'] === 'string' ? body['participantId'] : '';
        const focusLabel =
          typeof body['focusLabel'] === 'string' ? body['focusLabel'] : '';
        const notes = typeof body['notes'] === 'string' ? body['notes'] : '';
        const profile = sanitizeKromaOperatorProfile(body['profile']);

        const reqAbort = new AbortController();
        const onClose = () => {
          if (!res.writableEnded) {
            reqAbort.abort();
          }
        };
        req.on('close', onClose);
        try {
          const dossier = await getDqDossierForAdmin({ scope, participantId });
          const verdict = await runKromaDqEvaluation({
            dossier,
            focusLabel,
            notes,
            profile,
            signal: reqAbort.signal,
          });
          sendJson(res, 200, { ok: true, dossier, verdict });
        } catch (err) {
          if (reqAbort.signal.aborted) return;
          if (err instanceof GeminiQuotaError) {
            sendJson(res, 429, { error: err.message, quotaExhausted: true });
            return;
          }
          if (err instanceof GeminiTimeoutError) {
            sendJson(res, 504, { error: err.message });
            return;
          }
          sendJson(res, 500, {
            error:
              err instanceof Error
                ? err.message
                : 'Falha ao avaliar o dossiê de desclassificação.',
          });
        } finally {
          req.off('close', onClose);
        }
        return;
      }
      if (action === 'ai-assist') {
        const handlerStartedAt = Date.now();
        if (!isGeminiConfigured()) {
          sendJson(res, 503, {
            error: 'GEMINI_API_KEY não está configurada neste ambiente. Adicione a chave nos segredos do servidor para ativar o assistente de IA.',
          });
          return;
        }
        const prompt = String(body['prompt'] || '').trim();
        if (prompt.length < 2) {
          sendJson(res, 400, { error: 'Digite uma pergunta ou pedido para o assistente.' });
          return;
        }
        const ip = getClientIp(req);
        if (!checkRateLimit(ipRateMap, `ai-assist:${ip}`, 20, 60_000)) {
          sendJson(res, 429, {
            error: 'Muitos pedidos seguidos para a IA. Aguarde um minuto.',
            quotaExhausted: true,
          });
          return;
        }

        const adminLockKey = admin.email.toLowerCase();
        const existingActive = activeAiByAdmin.get(adminLockKey) || 0;
        if (existingActive >= 1) {
          sendJson(res, 409, {
            error: 'Já existe uma pergunta da Kroma em processamento. Aguarde ou clique em Parar.',
          });
          return;
        }
        activeAiByAdmin.set(adminLockKey, existingActive + 1);

        const wantStream = body['stream'] === true;
        const history = sanitizeAiHistory(body['history']);
        const mode: 'fast' | 'deep' = body['mode'] === 'deep' ? 'deep' : 'fast';

        const abortController = new AbortController();
        let abortedByClient = false;
        const onClientClose = () => {
          if (!res.writableEnded) {
            abortedByClient = true;
            abortController.abort();
          }
        };
        res.on('close', onClientClose);

        let sseOpen = false;
        let logContextMs = 0;
        let logCacheHit = false;
        let logIntent = 'unknown';
        let logModelUsed = GEMINI_MODEL;
        let logFallbackUsed = false;
        let logTtftMs: number | undefined;
        let logAiMs = 0;
        let logStatus = 200;

        try {
          if (wantStream) {
            res.statusCode = 200;
            res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
            res.setHeader('Cache-Control', 'no-cache, no-transform');
            res.setHeader('Connection', 'keep-alive');
            res.setHeader('X-Accel-Buffering', 'no');
            if (typeof (res as ServerResponse & { flushHeaders?: () => void }).flushHeaders === 'function') {
              (res as ServerResponse & { flushHeaders?: () => void }).flushHeaders!();
            }
            sseOpen = true;
            writeSseEvent(res, 'stage', {
              phase: 'context',
              label: 'Lendo estado ao vivo…',
              elapsedMs: Date.now() - handlerStartedAt,
            });
          }

          const payload = await getKromaRuntimePayload();
          logContextMs = payload.contextMs;
          logCacheHit = payload.cacheHit;

          if (abortController.signal.aborted) {
            logStatus = 499;
            return;
          }

          const permissions = {
            ...DEFAULT_KROMA_PERMISSIONS,
            ...(payload.permissions || {}),
          };

          const profile = sanitizeKromaOperatorProfile(body['profile']);

          const aiStartedAt = Date.now();
          const response = await runAdminAiAssistant(
            {
              prompt,
              contextSummary: payload.contextSummary,
              history,
              mode,
              memories: payload.memories,
              permissions,
              profile,
              signal: abortController.signal,
              contextMs: payload.contextMs,
              cacheHit: payload.cacheHit,
              authMs,
            },
            wantStream
              ? (ev) => {
                  if (ev.type === 'stage') {
                    writeSseEvent(res, 'stage', ev);
                  } else if (ev.type === 'delta') {
                    writeSseEvent(res, 'delta', { text: ev.text });
                  } else if (ev.type === 'reset') {
                    writeSseEvent(res, 'reset', {});
                  }
                }
              : undefined,
          );
          logAiMs = Date.now() - aiStartedAt;
          logModelUsed = response.modelUsed || GEMINI_MODEL;
          logFallbackUsed = Boolean(response.fallbackUsed);
          logTtftMs = response.timings?.ttftMs;
          logIntent = response.timings?.intent || 'unknown';

          if (sseOpen) {
            writeSseEvent(res, 'complete', response);
            if (!res.writableEnded) res.end();
          } else {
            sendJson(res, 200, response);
          }
        } catch (aiErr) {
          const isAborted =
            abortedByClient ||
            abortController.signal.aborted ||
            (aiErr instanceof Error && aiErr.message === 'REQUEST_ABORTED');
          if (isAborted) {
            logStatus = 499;
            if (sseOpen && !res.writableEnded) res.end();
            return;
          }

          if (aiErr instanceof GeminiQuotaError) {
            logStatus = 429;
            const errPayload = { error: aiErr.message, quotaExhausted: true, status: 429 };
            if (sseOpen) {
              writeSseEvent(res, 'error', errPayload);
              if (!res.writableEnded) res.end();
            } else {
              sendJson(res, 429, errPayload);
            }
            return;
          }
          if (aiErr instanceof GeminiTimeoutError) {
            logStatus = 504;
            const errPayload = { error: aiErr.message, status: 504 };
            if (sseOpen) {
              writeSseEvent(res, 'error', errPayload);
              if (!res.writableEnded) res.end();
            } else {
              sendJson(res, 504, errPayload);
            }
            return;
          }
          logStatus = 500;
          const message =
            aiErr instanceof Error && aiErr.message
              ? aiErr.message
              : 'Falha ao consultar a Kroma agora.';
          if (sseOpen) {
            writeSseEvent(res, 'error', { error: message, status: 500 });
            if (!res.writableEnded) res.end();
            return;
          }
          throw aiErr;
        } finally {
          res.off('close', onClientClose);
          const count = activeAiByAdmin.get(adminLockKey) || 1;
          if (count <= 1) {
            activeAiByAdmin.delete(adminLockKey);
          } else {
            activeAiByAdmin.set(adminLockKey, count - 1);
          }
          console.info(
            '[KromaTiming]',
            JSON.stringify({
              authMs,
              contextMs: logContextMs,
              cacheHit: logCacheHit,
              intent: logIntent,
              modelUsed: logModelUsed,
              ttftMs: logTtftMs ?? null,
              aiMs: logAiMs,
              totalMs: Date.now() - handlerStartedAt + authMs,
              fallbackUsed: logFallbackUsed,
              stream: wantStream,
              aborted: abortedByClient,
              status: logStatus,
            }),
          );
        }
        return;
      }
      const result = await executeAdminAction(admin.email, action, body, admin.role);
      if (action === 'save-config') {
        const patch =
          (body['config'] as Record<string, unknown>) ||
          (body['patch'] as Record<string, unknown>) ||
          {};
        if ('customThemes' in patch || 'disabledThemeIds' in patch) {
          recordKromaAction({
            kind: 'tema',
            summary: 'Temas do site atualizados',
            detail: `Salvo por ${admin.email}`,
          });
        } else if ('kromaMemories' in patch) {
          recordKromaAction({
            kind: 'memoria',
            summary: 'Memórias da Kroma atualizadas',
            detail: `Salvo por ${admin.email}`,
          });
        } else if ('kromaPermissions' in patch) {
          recordKromaAction({
            kind: 'config',
            summary: 'Permissões da Kroma atualizadas',
            detail: `Salvo por ${admin.email}`,
          });
        } else if ('chatAutoAvatarByHandle' in patch) {
          recordKromaAction({
            kind: 'config',
            summary: `Foto por @ no chat: ${patch['chatAutoAvatarByHandle'] ? 'ATIVADA' : 'DESATIVADA'}`,
            detail: `Alterado por ${admin.email}`,
          });
        }
      }
      invalidateAiContextCache();
      invalidatePublicStateCache();
      // Automatically dispatch due reminders asynchronously without blocking the admin response
      if (
        action.includes('matchup') ||
        action.includes('group') ||
        action.includes('config') ||
        action.includes('voting') ||
        action.includes('bracket') ||
        action.includes('phase')
      ) {
        void maybeAutoDispatchDueReminders({
          appBaseUrl: resolveRequestAppOrigin(req),
          force: true,
          timeoutMs: 5000,
        }).catch(() => undefined);
      }
      sendJson(res, 200, result);
      return;
    }

    sendJson(res, 405, { error: 'Método não permitido.' });
  } catch (err) {
    handleCaughtError(res, err, 'Erro ao processar ação administrativa.');
  }
}

function decodeHtmlAndJsonEscapes(str: string): string {
  return str
    .replace(/\\u0026/gi, '&')
    .replace(/\\\//g, '/')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

function isLikelyGenericPlaceholderUrl(url: string): boolean {
  const lower = url.toLowerCase();
  return (
    lower.includes('youtube.com/img/') ||
    lower.includes('s.ytimg.com/yts/img') ||
    lower.includes('gstatic.com') ||
    lower.includes('default_banner') ||
    lower.includes('desktop_polymer') ||
    lower.includes('/favicon')
  );
}

function normalizeYouTubeAvatarUrl(raw: string | undefined | null): string | null {
  if (!raw) return null;
  let cleaned = decodeHtmlAndJsonEscapes(raw).trim();
  if (cleaned.startsWith('//')) {
    cleaned = `https:${cleaned}`;
  }
  try {
    const u = new URL(cleaned);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    if (u.protocol === 'http:') u.protocol = 'https:';
    const host = u.hostname.toLowerCase();
    const rawUrl = u.toString();
    if (isLikelyGenericPlaceholderUrl(rawUrl)) return null;
    // Normalize yt3 profile avatars to crisp 400x400 under 500 chars
    if (host.includes('yt3.googleusercontent.com') || host.includes('yt3.ggpht.com')) {
      const normalized = rawUrl.replace(/=s\d+[^"'&\s]*/i, '=s400-c-k-c0x00ffffff-no-rj');
      if (normalized.length <= 490) return normalized;
    }
    return rawUrl.length <= 490 ? rawUrl : null;
  } catch {
    return null;
  }
}

function parseSafeYouTubeInputUrl(raw: unknown): URL | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  let candidate = raw.trim();
  if (candidate.startsWith('@') && /^@[a-zA-Z0-9_.-]{2,60}$/.test(candidate)) {
    candidate = `https://www.youtube.com/${candidate}`;
  } else if (/^(www\.|m\.)?(youtube\.com|youtu\.be)\//i.test(candidate)) {
    candidate = `https://${candidate}`;
  }
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    const host = parsed.hostname.toLowerCase();
    const allowedHosts = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be']);
    if (!allowedHosts.has(host)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function normalizeChannelPageTarget(urlObj: URL): string {
  const segs = urlObj.pathname.split('/').filter(Boolean);
  if (segs[0]?.startsWith('@')) {
    return `https://www.youtube.com/${segs[0]}`;
  }
  if ((segs[0] === 'channel' || segs[0] === 'c' || segs[0] === 'user') && segs[1]) {
    return `https://www.youtube.com/${segs[0]}/${segs[1]}`;
  }
  if (segs[0] && /^[a-zA-Z0-9._-]{2,80}$/.test(segs[0]) && !['watch', 'shorts', 'live', 'embed', 'playlist'].includes(segs[0].toLowerCase())) {
    return `https://www.youtube.com/${segs[0]}`;
  }
  return urlObj.toString();
}

function extractYouTubeVideoId(urlObj: URL): string | null {
  const host = urlObj.hostname.toLowerCase();
  if (host === 'youtu.be') {
    const id = urlObj.pathname.slice(1).split('/')[0];
    return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
  }
  if (urlObj.pathname === '/watch') {
    const v = urlObj.searchParams.get('v');
    return v && /^[a-zA-Z0-9_-]{11}$/.test(v) ? v : null;
  }
  const match = urlObj.pathname.match(/^\/(embed|shorts|live)\/([a-zA-Z0-9_-]{11})/);
  return match ? match[2] : null;
}

function extractYouTubeSlug(rawUrl: string | null): string | null {
  if (!rawUrl) return null;
  try {
    const parsed = new URL(rawUrl.startsWith('@') ? `https://www.youtube.com/${rawUrl}` : rawUrl);
    const parts = parsed.pathname.split('/').filter(Boolean);
    if (parts[0]?.startsWith('@') && parts[0].length > 1) {
      return parts[0].slice(1);
    }
    if ((parts[0] === 'c' || parts[0] === 'user') && parts[1]) {
      return parts[1];
    }
    if (
      parts[0] &&
      /^[a-zA-Z0-9._-]{2,80}$/.test(parts[0]) &&
      !['channel', 'watch', 'shorts', 'live', 'embed', 'playlist', 'feed', 'results'].includes(
        parts[0].toLowerCase(),
      )
    ) {
      return parts[0];
    }
  } catch {
    return null;
  }
  return null;
}

function extractMetaTag(html: string, key: string): string | null {
  const p1 = new RegExp(`<meta[^>]+(?:property|name)=["']${key}["'][^>]+content=["']([^"']+)["']`, 'i');
  const p2 = new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${key}["']`, 'i');
  return html.match(p1)?.[1] || html.match(p2)?.[1] || null;
}

function extractChannelFromHtml(html: string): {
  channelName: string | null;
  avatarUrl: string | null;
  channelId: string | null;
  canonicalUrl: string | null;
} {
  const ogTitle = extractMetaTag(html, 'og:title');
  const metadataTitle =
    html.match(/"channelMetadataRenderer"\s*:\s*\{[^}]*?"title"\s*:\s*"([^"]+)"/)?.[1] ||
    html.match(/"c4TabbedHeaderRenderer"\s*:\s*\{[^}]*?"title"\s*:\s*"([^"]+)"/)?.[1];
  const channelNameRaw = metadataTitle || ogTitle;
  const channelName = channelNameRaw
    ? decodeHtmlAndJsonEscapes(channelNameRaw).replace(/\s*-\s*YouTube$/i, '').trim()
    : null;

  const channelId =
    html.match(/"externalId"\s*:\s*"(UC[a-zA-Z0-9_-]{20,})"/)?.[1] ||
    html.match(/<meta[^>]+itemprop=["']channelId["'][^>]+content=["'](UC[a-zA-Z0-9_-]{20,})["']/i)?.[1] ||
    html.match(/"browseId"\s*:\s*"(UC[a-zA-Z0-9_-]{20,})"/)?.[1] ||
    null;

  const canonicalRaw =
    html.match(/<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']+)["']/i)?.[1] ||
    html.match(/"vanityChannelUrl"\s*:\s*"([^"]+)"/)?.[1] ||
    null;

  // Prefer explicit channel avatar JSON blocks before og:image so we pick true yt3 channel photo
  const candidateImageUrls: Array<string | undefined | null> = [];

  const decoratedBlock = html.match(
    /"decoratedAvatarViewModel"[\s\S]{0,800}?"sources"\s*:\s*\[\s*([\s\S]{0,600}?)\]/,
  )?.[1];
  if (decoratedBlock) {
    const urls = [...decoratedBlock.matchAll(/"url"\s*:\s*"([^"]+)"/g)].map((m) => m[1]);
    if (urls.length > 0) candidateImageUrls.push(urls[urls.length - 1]);
  }

  const avatarViewModelBlock = html.match(
    /"avatarViewModel"\s*:\s*\{[\s\S]{0,700}?"sources"\s*:\s*\[\s*([\s\S]{0,500}?)\]/,
  )?.[1];
  if (avatarViewModelBlock) {
    const urls = [...avatarViewModelBlock.matchAll(/"url"\s*:\s*"([^"]+)"/g)].map((m) => m[1]);
    if (urls.length > 0) candidateImageUrls.push(urls[urls.length - 1]);
  }

  const metadataBlock = html.match(
    /"channelMetadataRenderer"\s*:\s*\{[\s\S]{0,2000}?"avatar"\s*:\s*\{\s*"thumbnails"\s*:\s*\[([\s\S]{0,700}?)\]/,
  )?.[1];
  if (metadataBlock) {
    const urls = [...metadataBlock.matchAll(/"url"\s*:\s*"([^"]+)"/g)].map((m) => m[1]);
    if (urls.length > 0) candidateImageUrls.push(urls[urls.length - 1]);
  }

  const avatarThumbBlock = html.match(
    /"avatar"\s*:\s*\{\s*"thumbnails"\s*:\s*\[([\s\S]{0,700}?)\]/,
  )?.[1];
  if (avatarThumbBlock) {
    const urls = [...avatarThumbBlock.matchAll(/"url"\s*:\s*"([^"]+)"/g)].map((m) => m[1]);
    if (urls.length > 0) candidateImageUrls.push(urls[urls.length - 1]);
  }

  candidateImageUrls.push(
    extractMetaTag(html, 'og:image'),
    html.match(/<link[^>]+rel=["']image_src["'][^>]+href=["']([^"']+)["']/i)?.[1],
    extractMetaTag(html, 'twitter:image'),
  );

  // Last-resort yt3 avatar regex scan inside channel JSON payloads
  const yt3Matches = [...html.matchAll(/https:\/\/yt3\.(?:googleusercontent\.com|ggpht\.com)\/[a-zA-Z0-9_\-=]+/g)].map(
    (m) => m[0],
  );
  for (const ytUrl of yt3Matches.slice(0, 6)) {
    candidateImageUrls.push(ytUrl);
  }

  let avatarUrl: string | null = null;
  for (const cand of candidateImageUrls) {
    const norm = normalizeYouTubeAvatarUrl(cand);
    if (norm) {
      avatarUrl = norm;
      break;
    }
  }

  return {
    channelName: channelName || null,
    avatarUrl,
    channelId,
    canonicalUrl: canonicalRaw ? decodeHtmlAndJsonEscapes(canonicalRaw) : null,
  };
}

const YOUTUBE_FETCH_HEADERS: Record<string, string> = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
  'Accept-Language': 'pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  Cookie: 'SOCS=CAESEwgDEgk0ODE3Nzk3MjQaAmVuIAEaBgiA_LyaBg; CONSENT=YES+cb.20240101-01-p0.en+FX+987',
};

interface CachedYouTubeMetadata {
  source: 'youtube_api' | 'oembed_metadata';
  channelName: string | null;
  channelUrl: string | null;
  avatarUrl: string | null;
  bannerUrl: string | null;
  videoTitle: string | null;
  thumbnailUrl: string | null;
  warnings: string[];
  cachedAt: number;
}

const CHANNEL_CACHE_TTL_MS = 12 * 60 * 60 * 1000;
const channelMetadataCache = new Map<string, CachedYouTubeMetadata>();

function readCachedMetadata(key: string): CachedYouTubeMetadata | null {
  const hit = channelMetadataCache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.cachedAt > CHANNEL_CACHE_TTL_MS) {
    channelMetadataCache.delete(key);
    return null;
  }
  return hit;
}

function writeCachedMetadata(key: string, value: Omit<CachedYouTubeMetadata, 'cachedAt'>) {
  if (!value.avatarUrl && !value.channelName) return;
  if (channelMetadataCache.size > 600) {
    const oldestKey = channelMetadataCache.keys().next().value;
    if (oldestKey) channelMetadataCache.delete(oldestKey);
  }
  channelMetadataCache.set(key, { ...value, cachedAt: Date.now() });
}

async function resolveYouTubeChannelAndVideo(params: {
  channelUrlInput?: unknown;
  videoUrlInput?: unknown;
}) {
  const safeVideoUrl = parseSafeYouTubeInputUrl(params.videoUrlInput);
  const safeChannelUrl = parseSafeYouTubeInputUrl(params.channelUrlInput);

  const videoId = safeVideoUrl ? extractYouTubeVideoId(safeVideoUrl) : null;
  const cacheKey = `${safeChannelUrl ? normalizeChannelPageTarget(safeChannelUrl).toLowerCase() : ''}|${videoId || ''}`;
  if (cacheKey !== '|') {
    const cached = readCachedMetadata(cacheKey);
    if (cached && cached.avatarUrl) {
      return {
        source: cached.source,
        channelName: cached.channelName,
        channelUrl: cached.channelUrl,
        avatarUrl: cached.avatarUrl,
        bannerUrl: cached.bannerUrl,
        videoTitle: cached.videoTitle,
        thumbnailUrl: cached.thumbnailUrl,
        warnings: cached.warnings,
      };
    }
  }

  const apiKey = process.env['YOUTUBE_API_KEY']?.trim() || '';
  const warnings: string[] = [];

  let outChannelName: string | null = null;
  let outChannelUrl: string | null = safeChannelUrl ? normalizeChannelPageTarget(safeChannelUrl) : null;
  let outAvatarUrl: string | null = null;
  let outVideoTitle: string | null = null;
  let outThumbnailUrl: string | null = videoId
    ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`
    : null;
  let resolvedChannelId: string | null = null;
  let source: 'youtube_api' | 'oembed_metadata' = apiKey ? 'youtube_api' : 'oembed_metadata';

  if (apiKey) {
    if (videoId) {
      try {
        const vRes = await fetch(
          `https://www.googleapis.com/youtube/v3/videos?part=snippet&id=${encodeURIComponent(videoId)}&key=${encodeURIComponent(apiKey)}`,
          { signal: AbortSignal.timeout(8000) },
        );
        if (vRes.ok) {
          const vJson = (await vRes.json()) as {
            items?: Array<{
              snippet?: {
                title?: string;
                channelId?: string;
                channelTitle?: string;
                thumbnails?: {
                  maxres?: { url?: string };
                  high?: { url?: string };
                  medium?: { url?: string };
                };
              };
            }>;
          };
          const snip = vJson.items?.[0]?.snippet;
          if (snip) {
            outVideoTitle = snip.title || null;
            outChannelName = snip.channelTitle || null;
            resolvedChannelId = snip.channelId || null;
            outThumbnailUrl =
              normalizeYouTubeAvatarUrl(snip.thumbnails?.maxres?.url) ||
              normalizeYouTubeAvatarUrl(snip.thumbnails?.high?.url) ||
              normalizeYouTubeAvatarUrl(snip.thumbnails?.medium?.url) ||
              outThumbnailUrl;
          }
        }
      } catch {
        warnings.push('Falha temporária ao consultar vídeo pela API do YouTube.');
      }
    }

    let channelQueryParam = resolvedChannelId ? `id=${encodeURIComponent(resolvedChannelId)}` : '';
    if (!channelQueryParam && safeChannelUrl) {
      const pathParts = safeChannelUrl.pathname.split('/').filter(Boolean);
      if (pathParts[0] === 'channel' && pathParts[1]) {
        channelQueryParam = `id=${encodeURIComponent(pathParts[1])}`;
      } else if (pathParts[0]?.startsWith('@')) {
        channelQueryParam = `forHandle=${encodeURIComponent(pathParts[0])}`;
      } else if (pathParts[0] === 'user' && pathParts[1]) {
        channelQueryParam = `forUsername=${encodeURIComponent(pathParts[1])}`;
      }
    }

    if (channelQueryParam) {
      try {
        const cRes = await fetch(
          `https://www.googleapis.com/youtube/v3/channels?part=snippet&${channelQueryParam}&key=${encodeURIComponent(apiKey)}`,
          { signal: AbortSignal.timeout(8000) },
        );
        if (cRes.ok) {
          const cJson = (await cRes.json()) as {
            items?: Array<{
              id?: string;
              snippet?: {
                title?: string;
                customUrl?: string;
                thumbnails?: {
                  high?: { url?: string };
                  medium?: { url?: string };
                  default?: { url?: string };
                };
              };
            }>;
          };
          const ch = cJson.items?.[0];
          if (ch) {
            outChannelName = ch.snippet?.title || outChannelName;
            outAvatarUrl =
              normalizeYouTubeAvatarUrl(ch.snippet?.thumbnails?.high?.url) ||
              normalizeYouTubeAvatarUrl(ch.snippet?.thumbnails?.medium?.url) ||
              normalizeYouTubeAvatarUrl(ch.snippet?.thumbnails?.default?.url) ||
              outAvatarUrl;
            if (ch.id) {
              resolvedChannelId = ch.id;
              if (!outChannelUrl) {
                outChannelUrl = ch.snippet?.customUrl
                  ? `https://www.youtube.com/${ch.snippet.customUrl}`
                  : `https://www.youtube.com/channel/${ch.id}`;
              }
            }
          }
        }
      } catch {
        warnings.push('Falha temporária ao consultar canal pela API do YouTube.');
      }
    }
  }

  // oEmbed fallback/supplement for video details & author channel URL
  if (videoId && (!outVideoTitle || !outChannelUrl || !outChannelName)) {
    try {
      const oembedTarget = `https://www.youtube.com/watch?v=${videoId}`;
      const oeRes = await fetch(
        `https://www.youtube.com/oembed?url=${encodeURIComponent(oembedTarget)}&format=json`,
        { signal: AbortSignal.timeout(7000) },
      );
      if (oeRes.ok) {
        const oe = (await oeRes.json()) as {
          title?: string;
          author_name?: string;
          author_url?: string;
          thumbnail_url?: string;
        };
        outVideoTitle = outVideoTitle || oe.title || null;
        outChannelName = outChannelName || oe.author_name || null;
        const parsedAuthorUrl = parseSafeYouTubeInputUrl(oe.author_url);
        outChannelUrl = outChannelUrl || (parsedAuthorUrl ? normalizeChannelPageTarget(parsedAuthorUrl) : null);
        outThumbnailUrl = outThumbnailUrl || normalizeYouTubeAvatarUrl(oe.thumbnail_url);
      }
    } catch {
      // Ignore oEmbed failure and proceed to channel page fetch
    }
  }

  // Tier 2b: Public noembed.com proxy fallback when YouTube oEmbed fails or is blocked
  if (videoId && (!outVideoTitle || !outChannelUrl || !outChannelName)) {
    try {
      const noembedTarget = `https://www.youtube.com/watch?v=${videoId}`;
      const neRes = await fetch(
        `https://noembed.com/embed?url=${encodeURIComponent(noembedTarget)}`,
        { signal: AbortSignal.timeout(6000) },
      );
      if (neRes.ok) {
        const ne = (await neRes.json()) as {
          title?: string;
          author_name?: string;
          author_url?: string;
          thumbnail_url?: string;
        };
        outVideoTitle = outVideoTitle || ne.title || null;
        outChannelName = outChannelName || ne.author_name || null;
        const parsedAuthorUrl = parseSafeYouTubeInputUrl(ne.author_url);
        outChannelUrl = outChannelUrl || (parsedAuthorUrl ? normalizeChannelPageTarget(parsedAuthorUrl) : null);
        outThumbnailUrl = outThumbnailUrl || normalizeYouTubeAvatarUrl(ne.thumbnail_url);
      }
    } catch {
      // Proceed to channel page & independent avatar resolvers
    }
  }

  // Tier 3: Independent channel HTML scrape with consent-bypass cookies
  const tryFetchChannelPage = async (targetUrl: string) => {
    const chPageRes = await fetch(targetUrl, {
      headers: YOUTUBE_FETCH_HEADERS,
      redirect: 'follow',
      signal: AbortSignal.timeout(8500),
    });
    if (!chPageRes.ok) return;
    const html = await chPageRes.text();
    const extracted = extractChannelFromHtml(html);
    outChannelName = outChannelName || extracted.channelName;
    outAvatarUrl = outAvatarUrl || extracted.avatarUrl;
    if (!resolvedChannelId && extracted.channelId) {
      resolvedChannelId = extracted.channelId;
    }
    if (extracted.canonicalUrl && parseSafeYouTubeInputUrl(extracted.canonicalUrl)) {
      outChannelUrl = extracted.canonicalUrl;
    }
  };

  const channelFetchTarget = parseSafeYouTubeInputUrl(outChannelUrl);
  if (channelFetchTarget && (!outAvatarUrl || !outChannelName)) {
    try {
      await tryFetchChannelPage(normalizeChannelPageTarget(channelFetchTarget));
      if (!outAvatarUrl && resolvedChannelId) {
        await tryFetchChannelPage(`https://www.youtube.com/channel/${resolvedChannelId}`);
      }
      if (!outAvatarUrl && outChannelUrl && !outChannelUrl.endsWith('/about')) {
        await tryFetchChannelPage(`${outChannelUrl.replace(/\/+$/, '')}/about`);
      }

      // If HTML returned channelId and apiKey is configured, enrich with crisp Data API avatar
      if (apiKey && resolvedChannelId && !outAvatarUrl) {
        const cRes = await fetch(
          `https://www.googleapis.com/youtube/v3/channels?part=snippet&id=${encodeURIComponent(resolvedChannelId)}&key=${encodeURIComponent(apiKey)}`,
          { signal: AbortSignal.timeout(6000) },
        );
        if (cRes.ok) {
          const cJson = (await cRes.json()) as {
            items?: Array<{
              snippet?: {
                title?: string;
                thumbnails?: { high?: { url?: string }; medium?: { url?: string } };
              };
            }>;
          };
          const snip = cJson.items?.[0]?.snippet;
          if (snip) {
            outChannelName = snip.title || outChannelName;
            outAvatarUrl =
              normalizeYouTubeAvatarUrl(snip.thumbnails?.high?.url) ||
              normalizeYouTubeAvatarUrl(snip.thumbnails?.medium?.url) ||
              outAvatarUrl;
            source = 'youtube_api';
          }
        }
      }
    } catch {
      warnings.push('Não foi possível ler os dados públicos do canal automaticamente.');
    }
  }

  // Tier 4: Public YouTube Atom RSS Feed fallback for UC... channel IDs (never blocked by consent wall)
  if (!resolvedChannelId && outChannelUrl) {
    const cidMatch = outChannelUrl.match(/\/channel\/(UC[a-zA-Z0-9_-]{20,})/);
    if (cidMatch) resolvedChannelId = cidMatch[1];
  }
  if (resolvedChannelId && (!outChannelName || !outChannelUrl)) {
    try {
      const feedRes = await fetch(
        `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(resolvedChannelId)}`,
        { signal: AbortSignal.timeout(5000) },
      );
      if (feedRes.ok) {
        const xml = await feedRes.text();
        const feedAuthor =
          xml.match(/<author>\s*<name>([^<]+)<\/name>/i)?.[1] ||
          xml.match(/<title>([^<]+)<\/title>/i)?.[1];
        if (feedAuthor && !outChannelName) {
          outChannelName = decodeHtmlAndJsonEscapes(feedAuthor).trim();
        }
        if (!outChannelUrl) {
          outChannelUrl = `https://www.youtube.com/channel/${resolvedChannelId}`;
        }
      }
    } catch {
      // Ignore RSS fallback failure
    }
  }

  // Tier 5: Independent unavatar.io/youtube resolver (bypasses datacenter IP HTML bot blocks)
  const slugCandidate = extractYouTubeSlug(outChannelUrl);
  if (!outAvatarUrl && slugCandidate && /^[a-zA-Z0-9._-]{2,80}$/.test(slugCandidate)) {
    try {
      const unavatarJsonRes = await fetch(
        `https://unavatar.io/youtube/${encodeURIComponent(slugCandidate)}?json`,
        { signal: AbortSignal.timeout(5500) },
      );
      if (unavatarJsonRes.ok) {
        const uJson = (await unavatarJsonRes.json()) as { url?: string };
        const normUnavatar = normalizeYouTubeAvatarUrl(uJson?.url);
        if (normUnavatar && !normUnavatar.includes('fallback.png')) {
          outAvatarUrl = normUnavatar;
        }
      }
    } catch {
      // Fallback to verified fallback=false image endpoint check
    }
    if (!outAvatarUrl) {
      try {
        const directEndpoint = `https://unavatar.io/youtube/${encodeURIComponent(slugCandidate)}?fallback=false`;
        const headRes = await fetch(directEndpoint, {
          method: 'HEAD',
          redirect: 'follow',
          signal: AbortSignal.timeout(4500),
        });
        if (headRes.ok) {
          outAvatarUrl = normalizeYouTubeAvatarUrl(headRes.url) || directEndpoint;
        }
      } catch {
        // Leave null if unresolvable
      }
    }
  }

  if (!outAvatarUrl) {
    warnings.push('Foto do canal não retornada automaticamente; você pode colar a URL da imagem manualmente.');
  }

  const result = {
    source,
    channelName: outChannelName,
    channelUrl: outChannelUrl,
    avatarUrl: outAvatarUrl,
    bannerUrl: null,
    videoTitle: outVideoTitle,
    thumbnailUrl: outThumbnailUrl,
    warnings,
  };

  if (cacheKey !== '|') {
    writeCachedMetadata(cacheKey, result);
  }
  return result;
}

export async function handleYouTubeLookup(req: ApiRequest, res: ApiResponse) {
  try {
    if (req.method !== 'POST') {
      sendJson(res, 405, { error: 'Método não permitido.' });
      return;
    }

    const ip = getClientIp(req);
    if (!checkRateLimit(ipRateMap, `ytlookup:${ip}`, 60, 60_000)) {
      sendJson(res, 429, {
        error: 'Muitas consultas ao YouTube em seguida. Aguarde alguns segundos.',
      });
      return;
    }

    const admin = await requireAdminIdentity(req, res);
    if (!admin) return;

    const body = await readJsonBody(req);
    const { channelUrl = '', videoUrl = '' } = body as {
      channelUrl?: unknown;
      videoUrl?: unknown;
    };

    if (!parseSafeYouTubeInputUrl(channelUrl) && !parseSafeYouTubeInputUrl(videoUrl)) {
      sendJson(res, 400, {
        error: 'Informe um link ou @handle válido do YouTube.',
      });
      return;
    }

    try {
      const result = await resolveYouTubeChannelAndVideo({
        channelUrlInput: channelUrl,
        videoUrlInput: videoUrl,
      });
      sendJson(res, 200, result);
    } catch (err) {
      console.error('Erro ao consultar metadados do YouTube:', err);
      sendJson(res, 502, {
        error: 'Erro ao consultar o YouTube. Preencha os campos manualmente.',
      });
    }
  } catch (err) {
    handleCaughtError(res, err, 'Erro ao processar consulta do YouTube.');
  }
}

export async function handlePublicYouTubeChannelPreview(req: ApiRequest, res: ApiResponse) {
  try {
    if (req.method !== 'POST') {
      sendJson(res, 405, { error: 'Método não permitido.' });
      return;
    }

    const ip = getClientIp(req);
    if (!checkRateLimit(ipRateMap, `ytpub:${ip}`, 45, 60_000)) {
      sendJson(res, 429, {
        error: 'Muitas consultas em sequência. Aguarde alguns segundos.',
      });
      return;
    }

    const body = await readJsonBody(req);
    const { channelUrl = '', videoUrl = '' } = body as { channelUrl?: unknown; videoUrl?: unknown };

    const parsedChannel = parseSafeYouTubeInputUrl(channelUrl);
    const parsedVideo = parseSafeYouTubeInputUrl(videoUrl);
    if (!parsedChannel && !parsedVideo) {
      sendJson(res, 400, { error: 'Informe um link ou @ válido de canal ou vídeo do YouTube.' });
      return;
    }

    // If caller provided only channelUrl and it looks like a video link, allow fallback only when videoUrl wasn't separated;
    // for strict channel registration preview, registrationService validates channelUrl format client-side first.
    const channelVideoId = parsedChannel ? extractYouTubeVideoId(parsedChannel) : null;
    const effectiveChannel = channelVideoId ? '' : parsedChannel?.toString() || '';
    const effectiveVideo = parsedVideo?.toString() || (channelVideoId && parsedChannel ? parsedChannel.toString() : '');

    try {
      const result = await resolveYouTubeChannelAndVideo({
        channelUrlInput: effectiveChannel,
        videoUrlInput: effectiveVideo,
      });
      sendJson(res, 200, {
        channelName: result.channelName,
        channelUrl: result.channelUrl,
        avatarUrl: result.avatarUrl,
      });
    } catch {
      sendJson(res, 200, {
        channelName: null,
        channelUrl: parsedChannel?.toString() || null,
        avatarUrl: null,
      });
    }
  } catch (err) {
    handleCaughtError(res, err, 'Erro ao consultar prévia do canal no YouTube.');
  }
}

export async function handlePublicYouTubeAvatarsBatch(req: ApiRequest, res: ApiResponse) {
  try {
    if (req.method !== 'POST') {
      sendJson(res, 405, { error: 'Método não permitido.' });
      return;
    }

    const ip = getClientIp(req);
    if (!checkRateLimit(ipRateMap, `ytbatch:${ip}`, 20, 60_000)) {
      sendJson(res, 429, { error: 'Aguarde alguns segundos antes de sincronizar novas fotos.' });
      return;
    }

    const body = await readJsonBody(req);
    const rawItems = Array.isArray((body as { items?: unknown }).items)
      ? ((body as { items: Array<{ key?: unknown; channelUrl?: unknown; youtubeUrl?: unknown }> }).items).slice(0, 48)
      : [];

    const validItems = rawItems
      .filter(
        (item) =>
          item &&
          typeof item.key === 'string' &&
          item.key.trim().length > 0 &&
          (parseSafeYouTubeInputUrl(item.channelUrl) || parseSafeYouTubeInputUrl(item.youtubeUrl)),
      )
      .map((item) => ({
        key: (item.key as string).trim().slice(0, 120),
        channelUrl: typeof item.channelUrl === 'string' ? item.channelUrl : '',
        youtubeUrl: typeof item.youtubeUrl === 'string' ? item.youtubeUrl : '',
      }));

    const results: Record<
      string,
      { channelName: string | null; channelUrl: string | null; avatarUrl: string | null }
    > = {};

    // Concurrency 6 to resolve all missing avatars cleanly without hammering YouTube
    const queue = [...validItems];
    const workerCount = Math.min(6, queue.length);
    await Promise.all(
      Array.from({ length: workerCount }, async () => {
        while (queue.length > 0) {
          const item = queue.shift();
          if (!item) break;
          try {
            const parsedCh = parseSafeYouTubeInputUrl(item.channelUrl);
            const chIsVideo = parsedCh ? Boolean(extractYouTubeVideoId(parsedCh)) : false;
            const resolved = await resolveYouTubeChannelAndVideo({
              channelUrlInput: chIsVideo ? '' : item.channelUrl,
              videoUrlInput: item.youtubeUrl || (chIsVideo ? item.channelUrl : ''),
            });
            results[item.key] = {
              channelName: resolved.channelName,
              channelUrl: resolved.channelUrl,
              avatarUrl: resolved.avatarUrl,
            };
          } catch {
            results[item.key] = {
              channelName: null,
              channelUrl: null,
              avatarUrl: null,
            };
          }
        }
      }),
    );

    sendJson(res, 200, { results });
  } catch (err) {
    handleCaughtError(res, err, 'Erro ao sincronizar avatares do YouTube.');
  }
}



