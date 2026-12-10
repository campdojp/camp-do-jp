import { onAuthStateChanged, type User } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import {
  OperationType,
  adminAuthFetch,
  auth,
  consumeGoogleRedirectResult,
  db,
  handleFirestoreError,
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
  if (!user || !user.email || !user.emailVerified) {
    return { isAdmin: false, isBootstrappedAdmin: false };
  }

  const emailLower = user.email.toLowerCase();
  const isBootstrapped = emailLower === BOOTSTRAPPED_ADMIN_EMAIL;

  // 1. Server-side token verification (verifies cryptographic signature + email_verified + allowlist)
  let serverAuthorized = false;
  try {
    const res = await adminAuthFetch('/api/admin/verify');
    if (res.ok) {
      const data = await res.json();
      serverAuthorized = Boolean(data.authorized);
    }
  } catch (err) {
    console.warn('Verificação de token no servidor indisponível no momento:', err);
  }

  if (isBootstrapped || serverAuthorized) {
    return { isAdmin: true, isBootstrappedAdmin: isBootstrapped };
  }

  // 2. Check /admins/{uid} collection in Firestore
  try {
    const adminSnap = await getDoc(doc(db, 'admins', user.uid));
    if (adminSnap.exists()) {
      return { isAdmin: true, isBootstrappedAdmin: false };
    }
  } catch (error) {
    // Expected permission denial if non-admin checks another doc, safe fallback
    if (error instanceof Error && !error.message.toLowerCase().includes('permission')) {
      handleFirestoreError(error, OperationType.GET, `admins/${user.uid}`);
    }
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
