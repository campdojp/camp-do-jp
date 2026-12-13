import crypto from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { adminAuth, getFirebaseAdminStatus, hasAdminDbCredentials } from '../lib/firebase-admin.js';
import { getModerationStatusForCaller } from './moderationStore.js';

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

const BOOTSTRAPPED_ADMIN_EMAIL = 'eujotapelima@gmail.com';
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

function getExtraAdminEmails(): string[] {
  return (process.env['ADMIN_EMAILS'] || '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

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
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

async function readJsonBody(req: ApiRequest): Promise<Record<string, unknown>> {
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
  return await new Promise<Record<string, unknown>>((resolve) => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    req.on('data', (chunk: Buffer) => {
      totalBytes += chunk.length;
      if (totalBytes <= 102_400) {
        chunks.push(chunk);
      }
    });
    req.on('end', () => {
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
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    return forwarded.split(',')[0].trim();
  }
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

function signValue(payload: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(payload).digest('hex');
}

function verifySignedToken(token: string, secret: string): string | null {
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

function signStatelessChallenge(payload: StatelessChallengePayload, secret: string): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = signValue(encoded, secret);
  return `${encoded}.${sig}`;
}

function verifyStatelessChallenge(token: string, secret: string): StatelessChallengePayload | null {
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

export function handleHealth(_req: ApiRequest, res: ApiResponse) {
  const adminStatus = getFirebaseAdminStatus();
  sendJson(res, 200, {
    status: 'ok',
    service: 'camp-jp',
    adminDbConfigured: adminStatus.hasServiceAccount,
    projectId: adminStatus.projectId,
    databaseId: adminStatus.databaseId,
  });
}

export function handleVoterSession(req: ApiRequest, res: ApiResponse) {
  const secret = resolveHmacSecret();
  const cookies = parseCookies(req.headers.cookie);
  const cookieToken = cookies['campjp_voter'];
  const headerToken =
    typeof req.headers['x-voter-token'] === 'string' ? req.headers['x-voter-token'] : undefined;

  let voterId =
    (cookieToken ? verifySignedToken(cookieToken, secret) : null) ||
    (headerToken ? verifySignedToken(headerToken, secret) : null);

  if (!voterId) {
    voterId = `v_${crypto.randomBytes(16).toString('hex')}`;
  }

  const signed = `${voterId}.${signValue(voterId, secret)}`;
  setVoterCookie(res, signed);

  sendJson(res, 200, {
    voterId,
    sessionToken: signed,
  });
}

export async function handleVotingChallenge(req: ApiRequest, res: ApiResponse) {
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
  const voterFromBody =
    typeof sessionToken === 'string' ? verifySignedToken(sessionToken, secret) : null;
  let voterId = voterFromCookie || voterFromBody;

  if (!voterId) {
    voterId = `v_${crypto.randomBytes(16).toString('hex')}`;
    setVoterCookie(res, `${voterId}.${signValue(voterId, secret)}`);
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
    expiresInSeconds: 600,
    challengeToken,
  });
}

export async function handleVotingVerify(req: ApiRequest, res: ApiResponse) {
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

  const effectiveVoterId = voterFromCookie || voterFromBody || challengeVoterId;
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

  if (hasAdminDbCredentials()) {
    try {
      const modStatus = await getModerationStatusForCaller({
        senderDeviceId: effectiveVoterId,
      });
      if (modStatus.banned && modStatus.banRecord) {
        sendJson(res, 403, {
          error: `Este dispositivo/usuário está banido da votação. Motivo: ${modStatus.banRecord.reason}`,
        });
        return;
      }
    } catch {
      // Do not block voting if moderation lookup fails transiently
    }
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
  const challengeProof = signValue(
    `${effectiveVoterId}:${groupId}:${participantId}:${timestamp}`,
    secret,
  );

  sendJson(res, 200, {
    voterId: effectiveVoterId,
    challengeProof,
    verifiedAt: nowMs,
  });
}

export async function handleAdminVerify(req: ApiRequest, res: ApiResponse) {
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

  try {
    const decoded = await adminAuth.verifyIdToken(token);
    const email = (decoded.email || '').toLowerCase();
    const verified = decoded.email_verified === true;
    const isAllowedByEnv =
      email === BOOTSTRAPPED_ADMIN_EMAIL || getExtraAdminEmails().includes(email);

    if (!verified) {
      sendJson(res, 403, { authorized: false, error: 'E-mail administrativo não verificado.' });
      return;
    }

    sendJson(res, 200, {
      authorized: isAllowedByEnv,
      uid: decoded.uid,
      email,
      emailVerified: verified,
      isBootstrappedAdmin: email === BOOTSTRAPPED_ADMIN_EMAIL,
    });
  } catch (error) {
    console.error('Erro ao validar token administrativo:', error);
    sendJson(res, 401, { authorized: false, error: 'Sessão administrativa expirada ou inválida.' });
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

  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    sendJson(res, 401, { error: 'Autenticação administrativa necessária.' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    if (decoded.email_verified !== true) {
      sendJson(res, 403, { error: 'E-mail administrativo não verificado.' });
      return;
    }
  } catch {
    sendJson(res, 401, { error: 'Sessão administrativa inválida.' });
    return;
  }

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
}

export async function handlePublicYouTubeChannelPreview(req: ApiRequest, res: ApiResponse) {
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
}

export async function handlePublicYouTubeAvatarsBatch(req: ApiRequest, res: ApiResponse) {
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
}



