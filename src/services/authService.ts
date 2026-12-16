import { onAuthStateChanged, type User } from 'firebase/auth';
import { extractErrorMessageFromResponse, safeParseResponseJson } from '../lib/apiResponse';
import {
  adminAuthFetch,
  auth,
  consumeGoogleRedirectResult,
  logOut,
  signInWithGoogle,
  signInWithGoogleRedirect,
} from '../lib/firebase';
import type { AuthSessionState } from '../types/championship';

export const BOOTSTRAPPED_ADMIN_EMAIL = 'eujotapelima@gmail.com';

export interface AdminVerifyResult {
  isAdmin: boolean;
  isBootstrappedAdmin: boolean;
  actorRole: 'super_admin' | 'admin' | null;
  serverVerifyError: string | null;
}

export async function verifyAdminSession(user: User | null): Promise<AdminVerifyResult> {
  if (!user || !user.email) {
    return {
      isAdmin: false,
      isBootstrappedAdmin: false,
      actorRole: null,
      serverVerifyError: null,
    };
  }

  const emailLower = user.email.toLowerCase();
  const isBootstrapped = emailLower === BOOTSTRAPPED_ADMIN_EMAIL;

  if (!user.emailVerified || isBootstrapped) {
    await user.getIdToken(true).catch(() => undefined);
  }

  if (!user.emailVerified) {
    return {
      isAdmin: false,
      isBootstrappedAdmin: isBootstrapped,
      actorRole: null,
      serverVerifyError: 'O e-mail desta conta Google ainda não foi verificado.',
    };
  }

  try {
    const res = await adminAuthFetch('/api/admin/verify');
    const { data, rawText } = await safeParseResponseJson<{
      authorized?: boolean;
      role?: 'super_admin' | 'admin' | null;
      isBootstrappedAdmin?: boolean;
      error?: string;
    }>(res);

    if (res.ok && data?.authorized) {
      return {
        isAdmin: true,
        isBootstrappedAdmin: Boolean(data.isBootstrappedAdmin ?? isBootstrapped),
        actorRole: data.role || (isBootstrapped ? 'super_admin' : 'admin'),
        serverVerifyError: null,
      };
    }

    const reason = extractErrorMessageFromResponse(
      res.status,
      data,
      rawText,
      'Não foi possível validar a sessão administrativa no servidor.',
    );

    // If the server explicitly rejected with 401/403, surface the exact error and do not mask it.
    if (res.status === 401 || res.status === 403) {
      return {
        isAdmin: false,
        isBootstrappedAdmin: isBootstrapped,
        actorRole: null,
        serverVerifyError: reason,
      };
    }

    // Transient 5xx/503 server error: allow bootstrapped owner to view panel with diagnostic banner.
    return {
      isAdmin: isBootstrapped,
      isBootstrappedAdmin: isBootstrapped,
      actorRole: isBootstrapped ? 'super_admin' : null,
      serverVerifyError: reason,
    };
  } catch (err) {
    const msg =
      err instanceof Error
        ? err.message
        : 'Falha de rede ao verificar permissões administrativas no servidor.';
    return {
      isAdmin: isBootstrapped,
      isBootstrappedAdmin: isBootstrapped,
      actorRole: isBootstrapped ? 'super_admin' : null,
      serverVerifyError: msg,
    };
  }
}

export function subscribeAuthSession(callback: (state: AuthSessionState) => void): () => void {
  void consumeGoogleRedirectResult().catch(() => {
    // Redirect errors are handled gracefully when checking auth state
  });

  return onAuthStateChanged(auth, async (user) => {
    if (!user) {
      callback({
        ready: true,
        user: null,
        isAdmin: false,
        isBootstrappedAdmin: false,
        actorRole: null,
        serverVerifyError: null,
      });
      return;
    }

    const result = await verifyAdminSession(user);
    callback({
      ready: true,
      user: {
        uid: user.uid,
        email: user.email || '',
        displayName: user.displayName,
        emailVerified: user.emailVerified,
      },
      isAdmin: result.isAdmin,
      isBootstrappedAdmin: result.isBootstrappedAdmin,
      actorRole: result.actorRole,
      serverVerifyError: result.serverVerifyError,
    });
  });
}

export async function signInAdmin(): Promise<void> {
  await signInWithGoogle();
}

export async function signInAdminWithRedirect(): Promise<void> {
  await signInWithGoogleRedirect();
}

export async function signOutAdmin(): Promise<void> {
  await logOut();
}
