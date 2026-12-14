import { onAuthStateChanged, type User } from 'firebase/auth';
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

export async function verifyAdminSession(user: User | null): Promise<{
  isAdmin: boolean;
  isBootstrappedAdmin: boolean;
}> {
  if (!user || !user.email) {
    return { isAdmin: false, isBootstrappedAdmin: false };
  }

  const emailLower = user.email.toLowerCase();
  const isBootstrapped = emailLower === BOOTSTRAPPED_ADMIN_EMAIL;

  if (!user.emailVerified || isBootstrapped) {
    await user.getIdToken(true).catch(() => undefined);
  }

  if (!user.emailVerified) {
    return { isAdmin: false, isBootstrappedAdmin: false };
  }

  if (isBootstrapped) {
    return { isAdmin: true, isBootstrappedAdmin: true };
  }

  try {
    const res = await adminAuthFetch('/api/admin/verify');
    if (res.ok) {
      const data = (await res.json()) as { authorized?: boolean };
      if (data.authorized) {
        return { isAdmin: true, isBootstrappedAdmin: false };
      }
    }
  } catch {
    // Non-admin or server offline
  }

  return { isAdmin: false, isBootstrappedAdmin: false };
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
      });
      return;
    }

    const { isAdmin, isBootstrappedAdmin } = await verifyAdminSession(user);
    callback({
      ready: true,
      user: {
        uid: user.uid,
        email: user.email || '',
        displayName: user.displayName,
        emailVerified: user.emailVerified,
      },
      isAdmin,
      isBootstrappedAdmin,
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
