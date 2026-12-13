import { onAuthStateChanged, type User } from 'firebase/auth';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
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
const syncedAdminUids = new Set<string>();

export async function ensureBootstrappedAdminRecord(user: User, emailLower: string): Promise<void> {
  if (syncedAdminUids.has(user.uid)) return;
  syncedAdminUids.add(user.uid);
  try {
    const adminRef = doc(db, 'admins', user.uid);
    const snap = await getDoc(adminRef);
    if (!snap.exists()) {
      await setDoc(adminRef, {
        email: emailLower,
        role: 'super_admin',
        createdAt: serverTimestamp(),
      });
    }
  } catch {
    // Allow fallback to token-based bootstrapped admin check if write is deferred
    syncedAdminUids.delete(user.uid);
  }
}

export async function verifyAdminSession(user: User | null): Promise<{
  isAdmin: boolean;
  isBootstrappedAdmin: boolean;
}> {
  if (!user || !user.email) {
    return { isAdmin: false, isBootstrappedAdmin: false };
  }

  const emailLower = user.email.toLowerCase();
  const isBootstrapped = emailLower === BOOTSTRAPPED_ADMIN_EMAIL;

  // Ensure the ID token has up-to-date email_verified claims before Firestore writes
  if (!user.emailVerified || isBootstrapped) {
    await user.getIdToken(true).catch(() => undefined);
  }

  if (!user.emailVerified) {
    return { isAdmin: false, isBootstrappedAdmin: false };
  }

  if (isBootstrapped) {
    await ensureBootstrappedAdminRecord(user, emailLower).catch(() => undefined);
    return { isAdmin: true, isBootstrappedAdmin: true };
  }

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

  if (serverAuthorized) {
    return { isAdmin: true, isBootstrappedAdmin: false };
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
