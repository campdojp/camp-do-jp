import { doc, getDoc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { OperationType, db, handleFirestoreError } from '../lib/firebase';
import type { ContestTarget, VoterReceipt } from '../types/championship';
import { getVotingStatusInfo } from '../utils/votingRules';

export interface VoterSession {
  voterId: string;
}

const DEVICE_ID_STORAGE_KEY = 'campjp_device_id_v2';
const DEVICE_ID_COOKIE_KEY = 'campjp_device_id';
let cachedVoterId: string | null = null;

function generateDeviceVoterId(): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `v_${hex}`;
}

function readCookieDeviceId(): string | null {
  try {
    const match = document.cookie
      .split(';')
      .map((part) => part.trim())
      .find((part) => part.startsWith(`${DEVICE_ID_COOKIE_KEY}=`));
    if (!match) return null;
    const raw = decodeURIComponent(match.slice(DEVICE_ID_COOKIE_KEY.length + 1));
    return /^v_[a-f0-9]{16,40}$/i.test(raw) ? raw : null;
  } catch {
    return null;
  }
}

function persistDeviceId(voterId: string): void {
  try {
    window.localStorage.setItem(DEVICE_ID_STORAGE_KEY, voterId);
  } catch {
    // Ignore storage quota / privacy mode
  }
  try {
    document.cookie = `${DEVICE_ID_COOKIE_KEY}=${encodeURIComponent(voterId)}; Path=/; Max-Age=31536000; SameSite=Lax`;
  } catch {
    // Ignore cookie restrictions
  }
}

export function getDeviceVoterIdSync(): string {
  if (cachedVoterId) return cachedVoterId;

  let existing: string | null = null;
  try {
    const stored = window.localStorage.getItem(DEVICE_ID_STORAGE_KEY);
    if (stored && /^v_[a-f0-9]{16,40}$/i.test(stored)) {
      existing = stored;
    }
  } catch {
    // Ignore
  }

  if (!existing) {
    existing = readCookieDeviceId();
  }

  const finalId = existing || generateDeviceVoterId();
  cachedVoterId = finalId;
  persistDeviceId(finalId);
  return finalId;
}

export async function getOrInitVoterSession(): Promise<VoterSession> {
  return { voterId: getDeviceVoterIdSync() };
}

export async function fetchVoterReceipt(
  contestId: string,
  voterId: string,
): Promise<VoterReceipt | null> {
  const receiptId = `${contestId}_${voterId}`;
  try {
    const snap = await getDoc(doc(db, 'voterReceipts', receiptId));
    if (!snap.exists()) return null;
    return { id: snap.id, ...snap.data() } as VoterReceipt;
  } catch (error) {
    if (error instanceof Error && error.message.toLowerCase().includes('permission')) {
      return null;
    }
    handleFirestoreError(error, OperationType.GET, `voterReceipts/${receiptId}`);
  }
}

export async function submitDirectVote(params: {
  contest: ContestTarget;
  participantId: string;
  session: VoterSession | null;
  isUpdate: boolean;
}): Promise<VoterReceipt> {
  const { contest, participantId, isUpdate } = params;
  const statusInfo = getVotingStatusInfo(contest);
  if (statusInfo.effectiveStatus !== 'open') {
    throw new Error(
      statusInfo.effectiveStatus === 'scheduled'
        ? 'A votação para este confronto ainda não foi aberta.'
        : 'A votação para este confronto já foi encerrada.',
    );
  }

  const voterId = params.session?.voterId || getDeviceVoterIdSync();
  const docId = `${contest.id}_${voterId}`;
  const voteRef = doc(db, 'votes', docId);
  const receiptRef = doc(db, 'voterReceipts', docId);
  const batch = writeBatch(db);

  if (isUpdate) {
    batch.update(voteRef, {
      participantId,
      updatedAt: serverTimestamp(),
    });
    batch.update(receiptRef, {
      participantId,
      votedAt: serverTimestamp(),
    });
  } else {
    batch.set(voteRef, {
      groupId: contest.id,
      participantId,
      voterId,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(receiptRef, {
      groupId: contest.id,
      participantId,
      voterId,
      votedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    const msg = error instanceof Error ? error.message.toLowerCase() : '';
    if (msg.includes('permission') || msg.includes('already-exists')) {
      throw new Error(
        isUpdate
          ? 'A alteração de voto não está habilitada ou este confronto foi encerrado.'
          : 'Este dispositivo já registrou seu voto neste confronto ou a votação foi encerrada.',
      );
    }
    handleFirestoreError(error, OperationType.WRITE, `votes/${docId}`);
  }

  return {
    id: docId,
    groupId: contest.id,
    participantId,
    voterId,
    votedAt: new Date().toISOString(),
  };
}
