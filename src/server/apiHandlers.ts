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
  answer: number;
  voterId: string;
  groupId: string;
  expiresAt: number;
}

interface StatelessChallengePayload {
  nonce: string;
  voterId: string;
  groupId: string;
  answerHash: string;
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

function resolveHmacSecret(): string | null {
  const envSecret = process.env['VOTING_HMAC_SECRET']?.trim();
  if (envSecret && envSecret.length >= 16) {
    return envSecret;
  }
  if (process.env['VERCEL'] === '1') {
    return null;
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
      typeof parsed?.answerHash !== 'string' ||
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
  if (!secret) {
    sendJson(res, 500, {
      error: 'Configure a variável VOTING_HMAC_SECRET (mín. 16 caracteres) nas variáveis de ambiente da Vercel.',
    });
    return;
  }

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
  if (!secret) {
    sendJson(res, 500, {
      error: 'Configure a variável VOTING_HMAC_SECRET (mín. 16 caracteres) nas variáveis de ambiente da Vercel.',
    });
    return;
  }

  const ip = getClientIp(req);
  if (!checkRateLimit(ipRateMap, `challenge:${ip}`, 20, 60_000)) {
    sendJson(res, 429, {
      error: 'Muitas solicitações de verificação. Aguarde alguns segundos e tente novamente.',
    });
    return;
  }

  const body = await readJsonBody(req);
  const { groupId, sessionToken } = body;
  if (!isValidId(groupId)) {
    sendJson(res, 400, { error: 'Identificador de grupo inválido.' });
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

  const a = crypto.randomInt(3, 18);
  const b = crypto.randomInt(2, 14);
  const useSubtraction = crypto.randomInt(0, 2) === 1 && a > b;
  const answer = useSubtraction ? a - b : a + b;
  const prompt = useSubtraction ? `${a} − ${b}` : `${a} + ${b}`;
  const nonce = crypto.randomBytes(16).toString('hex');
  const expiresAt = Date.now() + 180_000;

  pendingChallenges.set(nonce, {
    nonce,
    answer,
    voterId,
    groupId,
    expiresAt,
  });

  const challengeToken = signStatelessChallenge(
    {
      nonce,
      voterId,
      groupId,
      answerHash: signValue(`${nonce}:${voterId}:${groupId}:${answer}`, secret),
      expiresAt,
    },
    secret,
  );

  sendJson(res, 200, {
    nonce,
    prompt,
    voterId,
    expiresInSeconds: 180,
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
  if (!secret) {
    sendJson(res, 500, {
      error: 'Configure a variável VOTING_HMAC_SECRET (mín. 16 caracteres) nas variáveis de ambiente da Vercel.',
    });
    return;
  }

  const ip = getClientIp(req);
  if (!checkRateLimit(ipRateMap, `verify:${ip}`, 12, 60_000)) {
    sendJson(res, 429, {
      error: 'Limite de envios por minuto atingido. Aguarde antes de votar novamente.',
    });
    return;
  }

  const body = await readJsonBody(req);
  const {
    nonce,
    answer,
    groupId,
    participantId,
    sessionToken,
    challengeToken,
    votingOpensAt,
    votingClosesAt,
  } = body;

  if (typeof nonce !== 'string' || !/^[a-f0-9]{32}$/.test(nonce)) {
    sendJson(res, 400, { error: 'Token de verificação inválido.' });
    return;
  }

  if (!isValidId(groupId) || !isValidId(participantId)) {
    sendJson(res, 400, { error: 'Dados de grupo ou participante inválidos.' });
    return;
  }

  if (usedChallengeNonces.has(nonce)) {
    sendJson(res, 409, { error: 'Esta verificação já foi utilizada. Solicite uma nova.' });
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
  let answerMatches = false;
  const numericAnswer = Number(answer);

  if (memoryRecord) {
    if (memoryRecord.expiresAt <= nowMs) {
      pendingChallenges.delete(nonce);
      sendJson(res, 410, { error: 'Verificação expirada. Gere um novo desafio.' });
      return;
    }
    challengeVoterId = memoryRecord.voterId;
    challengeGroupId = memoryRecord.groupId;
    answerMatches = Number.isFinite(numericAnswer) && numericAnswer === memoryRecord.answer;
  } else if (statelessRecord && statelessRecord.nonce === nonce) {
    if (statelessRecord.expiresAt <= nowMs) {
      sendJson(res, 410, { error: 'Verificação expirada. Gere um novo desafio.' });
      return;
    }
    challengeVoterId = statelessRecord.voterId;
    challengeGroupId = statelessRecord.groupId;
    if (Number.isFinite(numericAnswer)) {
      const candidateHash = signValue(
        `${nonce}:${statelessRecord.voterId}:${statelessRecord.groupId}:${numericAnswer}`,
        secret,
      );
      const aBuf = Buffer.from(candidateHash);
      const bBuf = Buffer.from(statelessRecord.answerHash);
      answerMatches = aBuf.length === bBuf.length && crypto.timingSafeEqual(aBuf, bBuf);
    }
  } else {
    sendJson(res, 410, { error: 'Verificação expirada. Gere um novo desafio.' });
    return;
  }

  const effectiveVoterId = voterFromCookie || voterFromBody || challengeVoterId;
  if (!effectiveVoterId || effectiveVoterId !== challengeVoterId || groupId !== challengeGroupId) {
    sendJson(res, 403, { error: 'Sessão de votação incompatível com o desafio gerado.' });
    return;
  }

  if (!checkRateLimit(voterRateMap, `voter:${effectiveVoterId}`, 6, 60_000)) {
    sendJson(res, 429, {
      error: 'Muitas tentativas seguidas neste navegador. Aguarde um instante.',
    });
    return;
  }

  if (!answerMatches) {
    sendJson(res, 422, { error: 'Resposta da verificação humana incorreta.' });
    return;
  }

  if (typeof votingOpensAt === 'string' && votingOpensAt.trim().length > 0) {
    const opensMs = Date.parse(votingOpensAt);
    if (!Number.isNaN(opensMs) && nowMs < opensMs) {
      sendJson(res, 403, { error: 'A janela de votação deste grupo ainda não foi aberta.' });
      return;
    }
  }
  if (typeof votingClosesAt === 'string' && votingClosesAt.trim().length > 0) {
    const closesMs = Date.parse(votingClosesAt);
    if (!Number.isNaN(closesMs) && nowMs > closesMs) {
      sendJson(res, 403, { error: 'O prazo oficial de votação deste grupo foi encerrado.' });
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
  if (!checkRateLimit(ipRateMap, `ytlookup:${ip}`, 30, 60_000)) {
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
      error: 'Informe ao menos uma URL válida do YouTube (youtube.com ou youtu.be).',
    });
    return;
  }

  const videoId = safeVideoUrl ? extractVideoId(safeVideoUrl) : null;
  const apiKey = process.env['YOUTUBE_API_KEY']?.trim() || '';
  const warnings: string[] = [];

  let outChannelName: string | null = null;
  let outChannelUrl: string | null = safeChannelUrl ? safeChannelUrl.toString() : null;
  let outAvatarUrl: string | null = null;
  let outBannerUrl: string | null = null;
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
          `https://www.googleapis.com/youtube/v3/channels?part=snippet,brandingSettings&${channelQueryParam}&key=${encodeURIComponent(apiKey)}`,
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
              brandingSettings?: {
                image?: { bannerExternalUrl?: string };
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
            outBannerUrl = isSafeHttpsImageUrl(ch.brandingSettings?.image?.bannerExternalUrl);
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
        bannerUrl: outBannerUrl,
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
      } else {
        warnings.push('Não foi possível obter o título via oEmbed do YouTube.');
      }
    }

    const channelFetchTarget = parseSafeYouTubeUrl(outChannelUrl);
    if (channelFetchTarget) {
      try {
        const chPageRes = await fetch(channelFetchTarget.toString(), {
          headers: { 'User-Agent': 'Mozilla/5.0 (compatible; CAMPJP/1.0)' },
          signal: AbortSignal.timeout(8000),
        });
        if (chPageRes.ok) {
          const html = await chPageRes.text();
          const ogTitleMatch = html.match(/<meta\s+property="og:title"\s+content="([^"]+)"/i);
          const ogImageMatch = html.match(/<meta\s+property="og:image"\s+content="([^"]+)"/i);
          const bannerMatch = html.match(/"banner":\{"thumbnails":\[\{"url":"([^"]+)"/);

          if (ogTitleMatch?.[1] && !outChannelName) {
            outChannelName = decodeHtmlEntities(ogTitleMatch[1]);
          }
          if (ogImageMatch?.[1]) {
            outAvatarUrl = isSafeHttpsImageUrl(decodeHtmlEntities(ogImageMatch[1]));
          }
          if (bannerMatch?.[1]) {
            outBannerUrl = isSafeHttpsImageUrl(bannerMatch[1].replace(/\\u0026/g, '&'));
          }
        }
      } catch {
        warnings.push('Não foi possível ler os metadados públicos da página do canal.');
      }
    }

    if (!outAvatarUrl) {
      warnings.push(
        'Foto do canal não retornada automaticamente; adicione manualmente ou configure YOUTUBE_API_KEY no servidor.',
      );
    }

    sendJson(res, 200, {
      source: 'oembed_metadata',
      channelName: outChannelName,
      channelUrl: outChannelUrl,
      avatarUrl: outAvatarUrl,
      bannerUrl: outBannerUrl,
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
