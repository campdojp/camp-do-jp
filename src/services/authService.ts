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

function formatFirebaseAuthError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('popup-blocked')) {
    return 'O navegador bloqueou o pop-up de login. Clique em "Entrar por redirecionamento" abaixo.';
  }
  if (msg.includes('unauthorized-domain')) {
    return 'Este domínio ainda não está autorizado no Firebase Auth (Authentication → Settings → Authorized domains).';
  }
  if (msg.includes('popup-closed-by-user')) {
    return 'Login cancelado antes da conclusão.';
  }
  if (msg.includes('operation-not-supported-in-this-environment')) {
    return 'Este navegador bloqueou cookies/armazenamento necessários para o login por redirecionamento. Tente "Entrar com Google" (pop-up).';
  }
  return `Não foi possível entrar: ${msg}`;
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
    const res = await adminAuthFetch('/api/admin/verify', {}, user);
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

let activeSubscriber: ((state: AuthSessionState) => void) | null = null;
let authEventSeq = 0;

export function subscribeAuthSession(callback: (state: AuthSessionState) => void): () => void {
  activeSubscriber = callback;
  let disposed = false;
  let pendingRedirectError: string | null = null;

  const emitForUser = async (user: User | null) => {
    const mySeq = ++authEventSeq;
    if (!user) {
      if (disposed || mySeq !== authEventSeq) return;
      callback({
        ready: true,
        user: null,
        isAdmin: false,
        isBootstrappedAdmin: false,
        actorRole: null,
        serverVerifyError: null,
        authError: pendingRedirectError,
      });
      return;
    }

    pendingRedirectError = null;
    const result = await verifyAdminSession(user);
    if (disposed || mySeq !== authEventSeq) return;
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
      authError: null,
    });
  };

  void consumeGoogleRedirectResult()
    .then((cred) => {
      if (cred?.user && !disposed) {
        void emitForUser(cred.user);
      }
    })
    .catch((err) => {
      pendingRedirectError = formatFirebaseAuthError(err);
      if (!disposed && !auth.currentUser) {
        callback({
          ready: true,
          user: null,
          isAdmin: false,
          isBootstrappedAdmin: false,
          actorRole: null,
          serverVerifyError: null,
          authError: pendingRedirectError,
        });
      }
    });

  const unsubscribe = onAuthStateChanged(auth, (user) => {
    void emitForUser(user);
  });

  return () => {
    disposed = true;
    if (activeSubscriber === callback) {
      activeSubscriber = null;
    }
    unsubscribe();
  };
}

export async function revalidateAdminSession(): Promise<void> {
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user) {
    activeSubscriber?.({
      ready: true,
      user: null,
      isAdmin: false,
      isBootstrappedAdmin: false,
      actorRole: null,
      serverVerifyError: null,
      authError: null,
    });
    return;
  }
  await user.getIdToken(true).catch(() => undefined);
  const result = await verifyAdminSession(user);
  activeSubscriber?.({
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
    authError: null,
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
