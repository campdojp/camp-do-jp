import { auth } from '../lib/firebase';

export class ApiClientError extends Error {
  readonly status: number;
  readonly code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
  }
}

export async function apiFetchJson<T = Record<string, unknown>>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
    body?: unknown;
    requireAuth?: boolean;
    includeAuthIfSignedIn?: boolean;
  } = {},
): Promise<T> {
  const method = options.method || 'GET';
  const headers = new Headers();

  if (options.requireAuth || options.includeAuthIfSignedIn !== false) {
    await auth.authStateReady();
    const user = auth.currentUser;
    if (options.requireAuth && !user) {
      throw new ApiClientError('Autenticação administrativa necessária.', 401);
    }
    if (user) {
      const token = await user.getIdToken();
      headers.set('Authorization', `Bearer ${token}`);
    }
  }

  let bodyStr: string | undefined;
  if (options.body !== undefined) {
    headers.set('Content-Type', 'application/json');
    bodyStr = JSON.stringify(options.body);
  }

  const res = await fetch(path, {
    method,
    headers,
    body: bodyStr,
    credentials: 'include',
  });

  const text = await res.text();
  let parsed: Record<string, unknown> = {};
  try {
    parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    parsed = {};
  }

  if (!res.ok) {
    const message =
      (typeof parsed['error'] === 'string' && parsed['error']) ||
      `Erro de servidor (${res.status}).`;
    const code = typeof parsed['code'] === 'string' ? parsed['code'] : undefined;
    throw new ApiClientError(message, res.status, code);
  }

  return parsed as T;
}
