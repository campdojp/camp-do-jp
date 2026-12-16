import { parseApiJson, safeParseResponseJson } from '../lib/apiResponse';
import type { ContestTarget, VoterReceipt } from '../types/championship';
import { getVotingStatusInfo } from '../utils/votingRules';

export interface VoterSession {
  voterId: string;
  sessionToken?: string;
  userUuid?: string;
  uuidToken?: string;
}

const VOTER_TOKEN_STORAGE_KEY = 'campjp_voter_token_v3';
const UUID_TOKEN_STORAGE_KEY = 'campjp_uuid_token_v3';
const FALLBACK_VOTER_ID_KEY = 'campjp_voter_id_v3';
const LEGACY_DEVICE_ID_KEY = 'campjp_device_id_v2';
const LEGACY_DEVICE_COOKIE_KEY = 'campjp_device_id';
const LEGACY_VOTER_ID_REGEX = /^v_[a-f0-9]{16,40}$/i;

let cachedSession: VoterSession | null = null;
let cachedReceiptsByContest: Record<string, VoterReceipt> = {};

function readStoredString(key: string): string | null {
  try {
    const val = window.localStorage.getItem(key);
    return val && val.trim() ? val.trim() : null;
  } catch {
    return null;
  }
}

function writeStoredString(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Ignore storage quota or restricted iframe storage
  }
}

function readLegacyCookieVoterId(): string | null {
  try {
    const match = document.cookie
      .split(';')
      .map((part) => part.trim())
      .find((part) => part.startsWith(`${LEGACY_DEVICE_COOKIE_KEY}=`));
    if (!match) return null;
    const raw = decodeURIComponent(match.slice(LEGACY_DEVICE_COOKIE_KEY.length + 1)).trim();
    return LEGACY_VOTER_ID_REGEX.test(raw) ? raw : null;
  } catch {
    return null;
  }
}

export function getLegacyDeviceVoterIdSync(): string | null {
  const fromStorage = readStoredString(LEGACY_DEVICE_ID_KEY);
  if (fromStorage && LEGACY_VOTER_ID_REGEX.test(fromStorage)) {
    return fromStorage;
  }
  return readLegacyCookieVoterId();
}

function generateFallbackVoterId(): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `v_${hex}`;
}

export function getDeviceVoterIdSync(): string {
  if (cachedSession?.voterId) return cachedSession.voterId;
  const token = readStoredString(VOTER_TOKEN_STORAGE_KEY);
  if (token) {
    const rawId = token.split('.')[0];
    if (rawId && rawId.startsWith('v_')) return rawId;
  }
  const legacyId = getLegacyDeviceVoterIdSync();
  if (legacyId) return legacyId;

  const existingFallback = readStoredString(FALLBACK_VOTER_ID_KEY);
  if (existingFallback && LEGACY_VOTER_ID_REGEX.test(existingFallback)) {
    return existingFallback;
  }
  const generated = generateFallbackVoterId();
  writeStoredString(FALLBACK_VOTER_ID_KEY, generated);
  return generated;
}

export function getCachedVisitorUuidSync(): string {
  if (cachedSession?.userUuid) return cachedSession.userUuid;
  const token = readStoredString(UUID_TOKEN_STORAGE_KEY);
  if (token) {
    const rawUuid = token.split('.')[0];
    if (rawUuid && rawUuid.startsWith('u_')) return rawUuid;
  }
  return '';
}

export function getVisitorIdentityHeaders(): Record<string, string> {
  const headers: Record<string, string> = {};
  const voterToken = cachedSession?.sessionToken || readStoredString(VOTER_TOKEN_STORAGE_KEY);
  const uuidToken = cachedSession?.uuidToken || readStoredString(UUID_TOKEN_STORAGE_KEY);
  const legacyVoterId = getLegacyDeviceVoterIdSync();
  if (voterToken) headers['x-voter-token'] = voterToken;
  if (uuidToken) headers['x-visitor-token'] = uuidToken;
  if (legacyVoterId) headers['x-legacy-voter-id'] = legacyVoterId;
  return headers;
}

export function updateCachedVisitorTokens(payload: {
  voterId?: string;
  sessionToken?: string;
  userUuid?: string;
  uuidToken?: string;
}): void {
  const nextVoterId = payload.voterId || cachedSession?.voterId || getDeviceVoterIdSync();
  const nextSessionToken = payload.sessionToken || cachedSession?.sessionToken || readStoredString(VOTER_TOKEN_STORAGE_KEY) || undefined;
  const nextUuid = payload.userUuid || cachedSession?.userUuid || getCachedVisitorUuidSync() || undefined;
  const nextUuidToken = payload.uuidToken || cachedSession?.uuidToken || readStoredString(UUID_TOKEN_STORAGE_KEY) || undefined;

  cachedSession = {
    voterId: nextVoterId,
    sessionToken: nextSessionToken,
    userUuid: nextUuid,
    uuidToken: nextUuidToken,
  };
  if (nextSessionToken) writeStoredString(VOTER_TOKEN_STORAGE_KEY, nextSessionToken);
  if (nextUuidToken) writeStoredString(UUID_TOKEN_STORAGE_KEY, nextUuidToken);
  if (nextVoterId) writeStoredString(FALLBACK_VOTER_ID_KEY, nextVoterId);
}

export async function getOrInitVoterSession(): Promise<VoterSession> {
  try {
    const res = await fetch('/api/voter/session?receipts=1', {
      method: 'GET',
      credentials: 'include',
      cache: 'no-store',
      headers: getVisitorIdentityHeaders(),
    });
    if (res.ok) {
      const { data } = await safeParseResponseJson<{
        voterId?: string;
        sessionToken?: string;
        userUuid?: string;
        uuidToken?: string;
        receiptsByContest?: Record<string, VoterReceipt>;
      }>(res);
      if (data) {
        updateCachedVisitorTokens(data);
        if (data.receiptsByContest && typeof data.receiptsByContest === 'object') {
          cachedReceiptsByContest = { ...data.receiptsByContest };
        }
        if (cachedSession) return cachedSession;
      }
    }
  } catch {
    // Fallback below if offline temporarily
  }

  return {
    voterId: getDeviceVoterIdSync(),
    sessionToken: readStoredString(VOTER_TOKEN_STORAGE_KEY) || undefined,
    userUuid: getCachedVisitorUuidSync() || undefined,
    uuidToken: readStoredString(UUID_TOKEN_STORAGE_KEY) || undefined,
  };
}

export async function fetchAllVoterReceipts(voterId?: string): Promise<Record<string, VoterReceipt>> {
  try {
    const qs = new URLSearchParams({ receipts: '1' });
    if (voterId) qs.set('voterId', voterId);
    const res = await fetch(`/api/voter/session?${qs.toString()}`, {
      method: 'GET',
      credentials: 'include',
      cache: 'no-store',
      headers: getVisitorIdentityHeaders(),
    });
    if (!res.ok) return { ...cachedReceiptsByContest };
    const { data } = await safeParseResponseJson<{
      voterId?: string;
      sessionToken?: string;
      userUuid?: string;
      uuidToken?: string;
      receiptsByContest?: Record<string, VoterReceipt>;
    }>(res);
    if (data) {
      updateCachedVisitorTokens(data);
      if (data.receiptsByContest && typeof data.receiptsByContest === 'object') {
        cachedReceiptsByContest = { ...data.receiptsByContest };
      }
    }
    return { ...cachedReceiptsByContest };
  } catch {
    return { ...cachedReceiptsByContest };
  }
}

export async function fetchVoterReceipt(
  contestId: string,
  voterId?: string,
): Promise<VoterReceipt | null> {
  try {
    const qs = new URLSearchParams({ contestId, receipts: '1' });
    if (voterId) qs.set('voterId', voterId);
    const res = await fetch(`/api/voter/session?${qs.toString()}`, {
      method: 'GET',
      credentials: 'include',
      cache: 'no-store',
      headers: getVisitorIdentityHeaders(),
    });
    if (!res.ok) return cachedReceiptsByContest[contestId] || null;
    const { data } = await safeParseResponseJson<{
      voterId?: string;
      sessionToken?: string;
      userUuid?: string;
      uuidToken?: string;
      receipt?: VoterReceipt | null;
      receiptsByContest?: Record<string, VoterReceipt>;
    }>(res);
    if (data) {
      updateCachedVisitorTokens(data);
      if (data.receiptsByContest) {
        cachedReceiptsByContest = { ...cachedReceiptsByContest, ...data.receiptsByContest };
      }
      return data.receipt || cachedReceiptsByContest[contestId] || null;
    }
    return cachedReceiptsByContest[contestId] || null;
  } catch {
    return cachedReceiptsByContest[contestId] || null;
  }
}

export async function submitDirectVote(params: {
  contest: ContestTarget;
  participantId: string;
  session: VoterSession | null;
  isUpdate: boolean;
}): Promise<VoterReceipt> {
  const { contest, participantId } = params;
  const statusInfo = getVotingStatusInfo(contest);
  if (statusInfo.effectiveStatus !== 'open') {
    throw new Error(
      statusInfo.effectiveStatus === 'scheduled'
        ? 'A votação para este confronto ainda não foi aberta.'
        : 'A votação para este confronto já foi encerrada.',
    );
  }

  let activeSession = params.session;
  if (!activeSession?.sessionToken) {
    activeSession = await getOrInitVoterSession();
  }

  const identityHeaders = {
    'Content-Type': 'application/json',
    ...getVisitorIdentityHeaders(),
  };

  // Step 1: Request challenge nonce
  const challengeRes = await fetch('/api/voting/challenge', {
    method: 'POST',
    credentials: 'include',
    headers: identityHeaders,
    body: JSON.stringify({
      groupId: contest.id,
      sessionToken: activeSession.sessionToken,
    }),
  });
  const challengeJson = await parseApiJson<{
    nonce?: string;
    voterId?: string;
    sessionToken?: string;
    challengeToken?: string;
    error?: string;
  }>(challengeRes, 'Não foi possível iniciar a validação do voto.');
  if (!challengeJson.nonce) {
    throw new Error(challengeJson.error || 'Não foi possível iniciar a validação do voto.');
  }

  // Sync minted/promoted voter sessionToken before verify & submit (essential when cookies are blocked in iframes)
  if (challengeJson.sessionToken || challengeJson.voterId) {
    updateCachedVisitorTokens({
      voterId: challengeJson.voterId || activeSession.voterId,
      sessionToken: challengeJson.sessionToken || activeSession.sessionToken,
    });
    activeSession = {
      ...activeSession,
      voterId: challengeJson.voterId || activeSession.voterId,
      sessionToken: challengeJson.sessionToken || activeSession.sessionToken,
    };
  }

  const syncedHeaders = {
    'Content-Type': 'application/json',
    ...getVisitorIdentityHeaders(),
  };

  // Step 2: Verify challenge and get HMAC proof
  const verifyRes = await fetch('/api/voting/verify', {
    method: 'POST',
    credentials: 'include',
    headers: syncedHeaders,
    body: JSON.stringify({
      nonce: challengeJson.nonce,
      groupId: contest.id,
      participantId,
      sessionToken: activeSession.sessionToken,
      challengeToken: challengeJson.challengeToken,
      votingOpensAt: contest.votingOpensAt || '',
      votingClosesAt: contest.votingClosesAt || '',
    }),
  });
  const verifyJson = await parseApiJson<{
    voterId?: string;
    challengeProof?: string;
    error?: string;
  }>(verifyRes, 'Não foi possível validar o voto deste dispositivo.');
  if (!verifyJson.challengeProof) {
    throw new Error(verifyJson.error || 'Não foi possível validar o voto deste dispositivo.');
  }

  // Step 3: Persist vote atomically in PostgreSQL
  const submitRes = await fetch('/api/voter/session', {
    method: 'POST',
    credentials: 'include',
    headers: syncedHeaders,
    body: JSON.stringify({
      contestId: contest.id,
      participantId,
      challengeProof: verifyJson.challengeProof,
      sessionToken: activeSession.sessionToken,
    }),
  });
  const submitJson = await parseApiJson<{
    ok?: boolean;
    voterId?: string;
    userUuid?: string;
    receipt?: VoterReceipt;
    error?: string;
  }>(
    submitRes,
    params.isUpdate
      ? 'A alteração de voto não está habilitada ou este confronto foi encerrado.'
      : 'Não foi possível registrar seu voto no servidor.',
  );

  if (!submitJson.receipt) {
    throw new Error(
      submitJson.error ||
        (params.isUpdate
          ? 'A alteração de voto não está habilitada ou este confronto foi encerrado.'
          : 'Não foi possível registrar seu voto no servidor.'),
    );
  }

  updateCachedVisitorTokens({
    voterId: submitJson.voterId || verifyJson.voterId || activeSession.voterId,
    sessionToken: activeSession.sessionToken,
    userUuid: submitJson.userUuid,
  });
  cachedReceiptsByContest[contest.id] = submitJson.receipt;
  return submitJson.receipt;
}
