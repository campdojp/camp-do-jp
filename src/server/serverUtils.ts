import type { IncomingMessage, ServerResponse } from 'node:http';
import { Timestamp } from 'firebase-admin/firestore';
import {
  AdminCredentialsMissingError,
  adminAuth,
  getAdminDb,
  hasAdminDbCredentials,
} from '../lib/firebase-admin.js';

export interface ApiRequest extends IncomingMessage {
  body?: unknown;
  ip?: string;
}

export interface ApiResponse extends ServerResponse {
  status?: (code: number) => ApiResponse;
  json?: (payload: unknown) => void;
}

export interface VerifiedAdminSession {
  uid: string;
  email: string;
  isBootstrappedAdmin: boolean;
}

export interface OptionalUserSession {
  uid: string;
  email: string;
  emailVerified: boolean;
  isAdmin: boolean;
  isBootstrappedAdmin: boolean;
}

export const BOOTSTRAPPED_ADMIN_EMAIL = 'eujotapelima@gmail.com';

export function getExtraAdminEmails(): string[] {
  return (process.env['ADMIN_EMAILS'] || '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

export function sendJson(res: ApiResponse, statusCode: number, payload: unknown): void {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

export async function readJsonBody(req: ApiRequest): Promise<Record<string, unknown>> {
  if (req.body && typeof req.body === 'object' && !Array.isArray(req.body)) {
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
      if (totalBytes <= 512_000) {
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

export function getClientIp(req: ApiRequest): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    return forwarded.split(',')[0].trim();
  }
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

export function isValidId(val: unknown): val is string {
  return (
    typeof val === 'string' &&
    val.length >= 1 &&
    val.length <= 128 &&
    /^[a-zA-Z0-9_\-]+$/.test(val)
  );
}

export function sanitizeId(val: unknown, fallbackPrefix = 'item'): string {
  const cleaned =
    typeof val === 'string'
      ? val.replace(/[^a-zA-Z0-9_\-]/g, '').slice(0, 120)
      : '';
  if (cleaned.length >= 1) return cleaned;
  return `${fallbackPrefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function normalizeTargetKey(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_.\-@]/g, '')
    .slice(0, 120);
}

export function isSafeHttpUrl(raw: unknown): boolean {
  if (typeof raw !== 'string' || !raw.trim()) return false;
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function cleanOptionalUrl(raw: unknown, maxLen = 500): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim().slice(0, maxLen);
  return isSafeHttpUrl(trimmed) ? trimmed : '';
}

export function serializeValue(val: unknown): unknown {
  if (val === null || val === undefined) return val;
  if (val instanceof Timestamp) {
    return val.toDate().toISOString();
  }
  if (
    typeof val === 'object' &&
    'toDate' in val &&
    typeof (val as { toDate: () => Date }).toDate === 'function'
  ) {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  if (Array.isArray(val)) {
    return val.map(serializeValue);
  }
  if (typeof val === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      out[k] = serializeValue(v);
    }
    return out;
  }
  return val;
}

export async function optionalUserSession(req: ApiRequest): Promise<OptionalUserSession | null> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) return null;

  try {
    const decoded = await adminAuth.verifyIdToken(token);
    const email = (decoded.email || '').toLowerCase();
    const emailVerified = decoded.email_verified === true;
    const isBootstrappedAdmin = emailVerified && email === BOOTSTRAPPED_ADMIN_EMAIL;
    let isAdmin =
      isBootstrappedAdmin || (emailVerified && getExtraAdminEmails().includes(email));

    if (!isAdmin && emailVerified && hasAdminDbCredentials()) {
      try {
        const db = getAdminDb();
        const snap = await db.collection('admins').doc(decoded.uid).get();
        if (snap.exists) {
          isAdmin = true;
        }
      } catch {
        // Ignore admin lookup failure here
      }
    }

    return {
      uid: decoded.uid,
      email,
      emailVerified,
      isAdmin,
      isBootstrappedAdmin,
    };
  } catch {
    return null;
  }
}

export async function requireAdminSession(
  req: ApiRequest,
  res: ApiResponse,
): Promise<VerifiedAdminSession | null> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    sendJson(res, 401, { error: 'Autenticação administrativa necessária (token ausente).' });
    return null;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    sendJson(res, 401, { error: 'Token de autenticação inválido.' });
    return null;
  }

  try {
    const decoded = await adminAuth.verifyIdToken(token);
    const email = (decoded.email || '').toLowerCase();
    const verified = decoded.email_verified === true;
    if (!verified) {
      sendJson(res, 403, { error: 'E-mail administrativo não verificado.' });
      return null;
    }

    const isBootstrappedAdmin = email === BOOTSTRAPPED_ADMIN_EMAIL;
    let authorized = isBootstrappedAdmin || getExtraAdminEmails().includes(email);

    if (!authorized && hasAdminDbCredentials()) {
      const db = getAdminDb();
      const adminSnap = await db.collection('admins').doc(decoded.uid).get();
      if (adminSnap.exists) {
        authorized = true;
      }
    }

    if (!authorized) {
      sendJson(res, 403, { error: 'Permissão administrativa negada para esta conta.' });
      return null;
    }

    return {
      uid: decoded.uid,
      email,
      isBootstrappedAdmin,
    };
  } catch (err) {
    console.error('Erro ao validar token admin:', err);
    sendJson(res, 401, { error: 'Sessão administrativa expirada ou inválida. Faça login novamente.' });
    return null;
  }
}

export function handleServerError(res: ApiResponse, err: unknown, fallbackMessage: string): void {
  if (err instanceof AdminCredentialsMissingError) {
    sendJson(res, 503, {
      error: err.message,
      code: err.code,
    });
    return;
  }
  console.error(fallbackMessage, err);
  const message = err instanceof Error ? err.message : fallbackMessage;
  sendJson(res, 500, { error: message || fallbackMessage });
}
