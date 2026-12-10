import crypto from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { adminAuth } from '../lib/firebase-admin.ts';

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
  sendJson(res, 200, { status: 'ok', service: 'camp-jp' });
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

export async function handleYouTubeLookup(req: ApiRequest, res: ApiResponse) {
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Método não permitido.' });
    return;
  }
  if (!verifySameOriginRequest(req, res)) return;

  const ip = getClientIp(req);
  if (!checkRateLimit(ipRateMap, `ytlookup:${ip}`, 40, 60_000)) {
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

  const parseSafeYouTubeUrl = (raw: unknown): URL | null => {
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
  };

  const isSafeHttpsImageUrl = (raw: string | undefined | null): string | null => {
    if (!raw) return null;
    try {
      const u = new URL(raw.trim());
      return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : null;
    } catch {
      return null;
    }
  };

  const decodeHtmlEntities = (str: string): string =>
    str
      .replace(/&amp;/g, '&')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>');

  const extractMetaContent = (html: string, key: string): string | null => {
    const p1 = new RegExp(`<meta[^>]+(?:property|name)=["']${key}["'][^>]+content=["']([^"']+)["']`, 'i');
    const p2 = new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${key}["']`, 'i');
    return html.match(p1)?.[1] || html.match(p2)?.[1] || null;
  };

  const extractVideoId = (urlObj: URL): string | null => {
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
  };

  const safeVideoUrl = parseSafeYouTubeUrl(videoUrl);
  const safeChannelUrl = parseSafeYouTubeUrl(channelUrl);

  if (!safeVideoUrl && !safeChannelUrl) {
    sendJson(res, 400, {
      error: 'Informe um link ou @handle válido do YouTube.',
    });
    return;
  }

  const videoId = safeVideoUrl ? extractVideoId(safeVideoUrl) : null;
  const apiKey = process.env['YOUTUBE_API_KEY']?.trim() || '';
  const warnings: string[] = [];

  let outChannelName: string | null = null;
  let outChannelUrl: string | null = safeChannelUrl ? safeChannelUrl.toString() : null;
  let outAvatarUrl: string | null = null;
  let outVideoTitle: string | null = null;
  let outThumbnailUrl: string | null = videoId
    ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`
    : null;
  let resolvedChannelId: string | null = null;

  try {
    if (apiKey) {
      if (videoId) {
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
              isSafeHttpsImageUrl(snip.thumbnails?.maxres?.url) ||
              isSafeHttpsImageUrl(snip.thumbnails?.high?.url) ||
              isSafeHttpsImageUrl(snip.thumbnails?.medium?.url) ||
              outThumbnailUrl;
          }
        }
      }

      let channelQueryParam = resolvedChannelId
        ? `id=${encodeURIComponent(resolvedChannelId)}`
        : '';
      if (!channelQueryParam && safeChannelUrl) {
        const pathParts = safeChannelUrl.pathname.split('/').filter(Boolean);
        if (pathParts[0] === 'channel' && pathParts[1]) {
          channelQueryParam = `id=${encodeURIComponent(pathParts[1])}`;
        } else if (pathParts[0]?.startsWith('@')) {
          channelQueryParam = `forHandle=${encodeURIComponent(pathParts[0])}`;
        }
      }

      if (channelQueryParam) {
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
              isSafeHttpsImageUrl(ch.snippet?.thumbnails?.high?.url) ||
              isSafeHttpsImageUrl(ch.snippet?.thumbnails?.medium?.url) ||
              isSafeHttpsImageUrl(ch.snippet?.thumbnails?.default?.url) ||
              outAvatarUrl;
            if (!outChannelUrl && ch.id) {
              outChannelUrl = ch.snippet?.customUrl
                ? `https://www.youtube.com/${ch.snippet.customUrl}`
                : `https://www.youtube.com/channel/${ch.id}`;
            }
          }
        }
      }

      sendJson(res, 200, {
        source: 'youtube_api',
        channelName: outChannelName,
        channelUrl: outChannelUrl,
        avatarUrl: outAvatarUrl,
        bannerUrl: null,
        videoTitle: outVideoTitle,
        thumbnailUrl: outThumbnailUrl,
        warnings,
      });
      return;
    }

    if (videoId) {
      const oembedTarget = `https://www.youtube.com/watch?v=${videoId}`;
      const oeRes = await fetch(
        `https://www.youtube.com/oembed?url=${encodeURIComponent(oembedTarget)}&format=json`,
        { signal: AbortSignal.timeout(8000) },
      );
      if (oeRes.ok) {
        const oe = (await oeRes.json()) as {
          title?: string;
          author_name?: string;
          author_url?: string;
          thumbnail_url?: string;
        };
        outVideoTitle = oe.title || null;
        outChannelName = oe.author_name || null;
        outChannelUrl = outChannelUrl || parseSafeYouTubeUrl(oe.author_url)?.toString() || null;
        outThumbnailUrl = isSafeHttpsImageUrl(oe.thumbnail_url) || outThumbnailUrl;
      }
    }

    const channelFetchTarget = parseSafeYouTubeUrl(outChannelUrl);
    if (channelFetchTarget) {
      try {
        const chPageRes = await fetch(channelFetchTarget.toString(), {
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
            'Accept-Language': 'pt-BR,pt;q=0.9,en;q=0.8',
          },
          signal: AbortSignal.timeout(8000),
        });
        if (chPageRes.ok) {
          const html = await chPageRes.text();
          const ogTitle = extractMetaContent(html, 'og:title');
          const ogImage = extractMetaContent(html, 'og:image');
          const linkImage = html.match(/<link[^>]+rel=["']image_src["'][^>]+href=["']([^"']+)["']/i)?.[1];
          const twImage = extractMetaContent(html, 'twitter:image');

          if (ogTitle && !outChannelName) {
            outChannelName = decodeHtmlEntities(ogTitle);
          }
          const rawImg = ogImage || linkImage || twImage;
          if (rawImg) {
            outAvatarUrl = isSafeHttpsImageUrl(decodeHtmlEntities(rawImg));
          }
        }
      } catch {
        warnings.push('Não foi possível ler os dados públicos do canal automaticamente.');
      }
    }

    if (!outAvatarUrl) {
      warnings.push('Foto do canal não retornada; você pode colar a URL da imagem manualmente.');
    }

    sendJson(res, 200, {
      source: 'oembed_metadata',
      channelName: outChannelName,
      channelUrl: outChannelUrl,
      avatarUrl: outAvatarUrl,
      bannerUrl: null,
      videoTitle: outVideoTitle,
      thumbnailUrl: outThumbnailUrl,
      warnings,
    });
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
  if (!verifySameOriginRequest(req, res)) return;

  const ip = getClientIp(req);
  if (!checkRateLimit(ipRateMap, `ytpub:${ip}`, 15, 60_000)) {
    sendJson(res, 429, {
      error: 'Muitas consultas em sequência. Aguarde alguns segundos.',
    });
    return;
  }

  const body = await readJsonBody(req);
  const { channelUrl = '' } = body as { channelUrl?: unknown };

  if (typeof channelUrl !== 'string' || !channelUrl.trim()) {
    sendJson(res, 400, { error: 'Informe o link ou @ do canal do YouTube.' });
    return;
  }

  let candidate = channelUrl.trim();
  if (candidate.startsWith('@') && /^@[a-zA-Z0-9_.-]{2,60}$/.test(candidate)) {
    candidate = `https://www.youtube.com/${candidate}`;
  } else if (/^(www\.|m\.)?youtube\.com\//i.test(candidate)) {
    candidate = `https://${candidate}`;
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      throw new Error('Protocolo inválido.');
    }
    const host = parsed.hostname.toLowerCase();
    if (!['youtube.com', 'www.youtube.com', 'm.youtube.com'].includes(host)) {
      throw new Error('Domínio inválido.');
    }
    const pathLower = parsed.pathname.toLowerCase();
    if (
      pathLower === '/' ||
      pathLower === '/watch' ||
      pathLower.startsWith('/shorts/') ||
      pathLower.startsWith('/live/') ||
      pathLower.startsWith('/embed/') ||
      pathLower.startsWith('/playlist')
    ) {
      throw new Error('Link não é de canal.');
    }
  } catch {
    sendJson(res, 400, { error: 'Informe um link ou @ válido de canal do YouTube.' });
    return;
  }

  const decodeEntities = (str: string): string =>
    str
      .replace(/&amp;/g, '&')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>');

  const extractMeta = (html: string, key: string): string | null => {
    const p1 = new RegExp(`<meta[^>]+(?:property|name)=["']${key}["'][^>]+content=["']([^"']+)["']`, 'i');
    const p2 = new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${key}["']`, 'i');
    return html.match(p1)?.[1] || html.match(p2)?.[1] || null;
  };

  let outChannelName: string | null = null;
  const outChannelUrl = parsed.toString();
  let outAvatarUrl: string | null = null;

  try {
    const apiKey = process.env['YOUTUBE_API_KEY']?.trim() || '';
    if (apiKey) {
      const pathParts = parsed.pathname.split('/').filter(Boolean);
      let queryParam = '';
      if (pathParts[0] === 'channel' && pathParts[1]) {
        queryParam = `id=${encodeURIComponent(pathParts[1])}`;
      } else if (pathParts[0]?.startsWith('@')) {
        queryParam = `forHandle=${encodeURIComponent(pathParts[0])}`;
      }
      if (queryParam) {
        const cRes = await fetch(
          `https://www.googleapis.com/youtube/v3/channels?part=snippet&${queryParam}&key=${encodeURIComponent(apiKey)}`,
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
          const ch = cJson.items?.[0];
          if (ch?.snippet) {
            outChannelName = ch.snippet.title || null;
            outAvatarUrl =
              ch.snippet.thumbnails?.high?.url || ch.snippet.thumbnails?.medium?.url || null;
          }
        }
      }
    }

    if (!outAvatarUrl || !outChannelName) {
      const chPageRes = await fetch(outChannelUrl, {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
          'Accept-Language': 'pt-BR,pt;q=0.9,en;q=0.8',
        },
        signal: AbortSignal.timeout(7000),
      });
      if (chPageRes.ok) {
        const html = await chPageRes.text();
        const ogTitle = extractMeta(html, 'og:title');
        const ogImage = extractMeta(html, 'og:image');
        const linkImg = html.match(/<link[^>]+rel=["']image_src["'][^>]+href=["']([^"']+)["']/i)?.[1];
        const twImage = extractMeta(html, 'twitter:image');
        if (ogTitle && !outChannelName) {
          outChannelName = decodeEntities(ogTitle);
        }
        const rawImg = ogImage || linkImg || twImage;
        if (rawImg && /^https?:\/\//i.test(rawImg)) {
          outAvatarUrl = decodeEntities(rawImg);
        }
      }
    }

    sendJson(res, 200, {
      channelName: outChannelName,
      channelUrl: outChannelUrl,
      avatarUrl: outAvatarUrl,
    });
  } catch {
    sendJson(res, 200, {
      channelName: outChannelName,
      channelUrl: outChannelUrl,
      avatarUrl: outAvatarUrl,
    });
  }
}

