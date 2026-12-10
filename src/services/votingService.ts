import { doc, getDoc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { OperationType, db, handleFirestoreError } from '../lib/firebase';
import type { ContestTarget, VoterReceipt } from '../types/championship';

export interface VoterSession {
  voterId: string;
  sessionToken: string;
}

export interface VotingChallenge {
  nonce: string;
  prompt: string;
  voterId: string;
  expiresInSeconds: number;
  challengeToken?: string;
}

const VOTER_TOKEN_STORAGE_KEY = 'campjp_voter_token_v1';
let cachedSession: VoterSession | null = null;

function readStoredToken(): string | null {
  try {
    return window.localStorage.getItem(VOTER_TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

function saveStoredToken(token: string) {
  try {
    window.localStorage.setItem(VOTER_TOKEN_STORAGE_KEY, token);
  } catch {
    // Ignore storage quota / private mode restrictions
  }
}

export async function getOrInitVoterSession(): Promise<VoterSession> {
  if (cachedSession) return cachedSession;
  const storedToken = readStoredToken();
  const headers: Record<string, string> = {};
  if (storedToken) {
    headers['x-voter-token'] = storedToken;
  }

  const res = await fetch('/api/voter/session', {
    method: 'GET',
    credentials: 'include',
    headers,
  });
  if (!res.ok) {
    throw new Error('Não foi possível inicializar a sessão de votação.');
  }
  const data = (await res.json()) as VoterSession;
  cachedSession = data;
  if (data.sessionToken) {
    saveStoredToken(data.sessionToken);
  }
  return data;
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

export async function requestChallenge(
  contestId: string,
  sessionToken: string,
): Promise<VotingChallenge> {
  const res = await fetch('/api/voting/challenge', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ groupId: contestId, sessionToken }),
  });
  const payload = await res.json();
  if (!res.ok) {
    throw new Error(payload.error || 'Erro ao gerar verificação humana.');
  }
  return payload as VotingChallenge;
}

export async function submitVerifiedVote(params: {
  contest: ContestTarget;
  participantId: string;
  nonce: string;
  challengeToken?: string;
  answer: string;
  session: VoterSession;
  isUpdate: boolean;
}): Promise<VoterReceipt> {
  const { contest, participantId, nonce, challengeToken, answer, session, isUpdate } = params;

  // 1. Server-side validation, rate limit, schedule window check & cryptographic proof
  const verifyRes = await fetch('/api/voting/verify', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      nonce,
      challengeToken,
      answer: Number(answer),
      groupId: contest.id,
      participantId,
      sessionToken: session.sessionToken,
      votingOpensAt: contest.votingOpensAt,
      votingClosesAt: contest.votingClosesAt,
    }),
  });

  const verifyPayload = await verifyRes.json();
  if (!verifyRes.ok) {
    throw new Error(verifyPayload.error || 'Falha na validação do voto no servidor.');
  }

  const { voterId, challengeProof } = verifyPayload as {
    voterId: string;
    challengeProof: string;
  };

  const docId = `${contest.id}_${voterId}`;
  const voteRef = doc(db, 'votes', docId);
  const receiptRef = doc(db, 'voterReceipts', docId);
  const batch = writeBatch(db);

  if (isUpdate) {
    batch.update(voteRef, {
      participantId,
      challengeProof,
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
      challengeProof,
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
          : 'Este navegador já registrou seu voto único neste confronto ou a votação foi encerrada.',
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
