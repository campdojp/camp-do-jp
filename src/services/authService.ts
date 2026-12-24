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

  const verifyController = new AbortController();
  const verifyTimer =
    typeof window !== 'undefined'
      ? window.setTimeout(() => verifyController.abort(), 7500)
      : null;

  try {
    const res = await adminAuthFetch(
      '/api/admin/verify',
      { signal: verifyController.signal },
      user,
    );
    const { data, rawText } = await safeParseResponseJson<{
      authorized?: boolean;
      role?: 'super_admin' | 'admin' | null;
      isBootstrappedAdmin?: boolean;
      error?: string;
    }>(res);

    if (res.ok && data?.authorized === true) {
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

    return {
      isAdmin: false,
      isBootstrappedAdmin: false,
      actorRole: null,
      serverVerifyError: reason,
    };
  } catch (err) {
    const msg = verifyController.signal.aborted
      ? 'Tempo limite ao verificar permissões administrativas no servidor.'
      : err instanceof Error
        ? err.message
        : 'Falha de rede ao verificar permissões administrativas no servidor.';
    return {
      isAdmin: false,
      isBootstrappedAdmin: false,
      actorRole: null,
      serverVerifyError: msg,
    };
  } finally {
    if (verifyTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(verifyTimer);
    }
  }
}

let activeSubscriber: ((state: AuthSessionState) => void) | null = null;
let authEventSeq = 0;

export function subscribeAuthSession(callback: (state: AuthSessionState) => void): () => void {
  activeSubscriber = callback;
  let disposed = false;
  let pendingRedirectError: string | null = null;
  let lastVerifiedUid: string | null = null;
  let verifyPromise: Promise<void> | null = null;

  const emitForUser = async (user: User | null, force = false) => {
    const mySeq = ++authEventSeq;
    if (!user) {
      lastVerifiedUid = null;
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

    if (!force && verifyPromise && lastVerifiedUid === user.uid) {
      return;
    }

    pendingRedirectError = null;
    lastVerifiedUid = user.uid;

    const runVerify = async () => {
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

    const currentVerify = runVerify().finally(() => {
      if (verifyPromise === currentVerify) {
        verifyPromise = null;
      }
    });
    verifyPromise = currentVerify;
    await currentVerify;
  };

  void consumeGoogleRedirectResult()
    .then((cred) => {
      if (cred?.user && !disposed) {
        void emitForUser(cred.user, true);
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
  await Promise.race([
    auth.authStateReady(),
    new Promise((resolve) => setTimeout(resolve, 4000)),
  ]);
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
