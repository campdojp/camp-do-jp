import { getApp, getApps, initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  type User,
  getAuth,
  getRedirectResult,
  signInWithPopup,
  signInWithRedirect,
  signOut,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const googleAuthProvider = new GoogleAuthProvider();
googleAuthProvider.setCustomParameters({ prompt: 'select_account' });

export const signInWithGoogle = () => signInWithPopup(auth, googleAuthProvider);
export const signInWithGoogleRedirect = () => signInWithRedirect(auth, googleAuthProvider);
export const consumeGoogleRedirectResult = () => getRedirectResult(auth);
export const logOut = () => signOut(auth);

/**
 * Lazy-load Firestore ONLY when running the manual Firestore -> PostgreSQL migration wizard
 * in the Admin Dashboard. Normal runtime never opens Firestore connections.
 */
export async function getMigrationFirestoreDb() {
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Autenticação administrativa necessária para ler o Firestore.');
  }
  await user.getIdToken(true);
  if (!user.emailVerified) {
    throw new Error('E-mail da conta administrativa não está verificado no Firebase Auth.');
  }

  const { doc, getDocFromServer, getFirestore } = await import('firebase/firestore');
  const firestoreDb = getFirestore(app, firebaseConfig.firestoreDatabaseId);
  try {
    await getDocFromServer(doc(firestoreDb, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
  return firestoreDb;
}

export async function adminAuthFetch(
  input: string,
  init: RequestInit = {},
  explicitUser?: User | null,
): Promise<Response> {
  if (!explicitUser) {
    await auth.authStateReady();
  }
  const user = explicitUser || auth.currentUser;
  if (!user) {
    throw new Error('Autenticação administrativa necessária.');
  }

  const sendWithToken = async (forceRefresh: boolean) => {
    const token = await user.getIdToken(forceRefresh);
    const headers = new Headers(init.headers);
    headers.set('Authorization', `Bearer ${token}`);
    if (typeof init.body === 'string' && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    return fetch(input, { ...init, headers });
  };

  const firstResponse = await sendWithToken(false);
  if (firstResponse.status === 401) {
    return sendWithToken(true);
  }
  return firstResponse;
}
