import { parseApiJson, safeParseResponseJson } from '../lib/apiResponse';
import type { ContestTarget, VoterReceipt } from '../types/championship';
import { publishLiveSync, subscribeLiveSync } from '../utils/liveSyncBus';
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
const RECEIPT_FRESH_WINDOW_MS = 2_500;

let cachedSession: VoterSession | null = null;
let cachedReceiptsByContest: Record<string, VoterReceipt> = {};
let lastReceiptsSyncAt = 0;
let hasSyncedReceiptsOnce = false;
let inFlightSessionWithReceipts: Promise<VoterSession> | null = null;
const inFlightContestQueries = new Map<string, Promise<VoterReceipt | null>>();

export interface VoterStoreSnapshot {
  session: VoterSession | null;
  receipts: Record<string, VoterReceipt>;
  synced: boolean;
}

const voterStoreListeners = new Set<(snap: VoterStoreSnapshot) => void>();
let syncBusBound = false;

function emitVoterStore() {
  const snapshot: VoterStoreSnapshot = {
    session: cachedSession,
    receipts: { ...cachedReceiptsByContest },
    synced: hasSyncedReceiptsOnce,
  };
  for (const listener of voterStoreListeners) {
    listener(snapshot);
  }
}

function ensureSyncBusBound() {
  if (syncBusBound) return;
  syncBusBound = true;
  subscribeLiveSync((event) => {
    if (event.type === 'receipt-changed' && event.contestId && event.receipt) {
      cachedReceiptsByContest = {
        ...cachedReceiptsByContest,
        [event.contestId]: event.receipt,
      };
      hasSyncedReceiptsOnce = true;
      emitVoterStore();
    }
  });
}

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

export function getCachedVoterSessionSync(): VoterSession | null {
  if (cachedSession) return cachedSession;
  const sessionToken = readStoredString(VOTER_TOKEN_STORAGE_KEY) || undefined;
  const uuidToken = readStoredString(UUID_TOKEN_STORAGE_KEY) || undefined;
  if (!sessionToken) return null;
  return {
    voterId: getDeviceVoterIdSync(),
    sessionToken,
    userUuid: getCachedVisitorUuidSync() || undefined,
    uuidToken,
  };
}

export function getVoterReceiptsSnapshot(): Record<string, VoterReceipt> {
  return { ...cachedReceiptsByContest };
}

export function subscribeVoterReceipts(
  listener: (snap: VoterStoreSnapshot) => void,
): () => void {
  ensureSyncBusBound();
  voterStoreListeners.add(listener);
  listener({
    session: getCachedVoterSessionSync(),
    receipts: { ...cachedReceiptsByContest },
    synced: hasSyncedReceiptsOnce,
  });
  return () => {
    voterStoreListeners.delete(listener);
  };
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
  const nextSessionToken =
    payload.sessionToken ||
    cachedSession?.sessionToken ||
    readStoredString(VOTER_TOKEN_STORAGE_KEY) ||
    undefined;
  const nextUuid =
    payload.userUuid || cachedSession?.userUuid || getCachedVisitorUuidSync() || undefined;
  const nextUuidToken =
    payload.uuidToken ||
    cachedSession?.uuidToken ||
    readStoredString(UUID_TOKEN_STORAGE_KEY) ||
    undefined;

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

export async function getOrInitVoterSession(options?: { force?: boolean }): Promise<VoterSession> {
  ensureSyncBusBound();
  const now = Date.now();
  if (
    !options?.force &&
    cachedSession?.sessionToken &&
    hasSyncedReceiptsOnce &&
    now - lastReceiptsSyncAt < RECEIPT_FRESH_WINDOW_MS
  ) {
    return cachedSession;
  }

  if (inFlightSessionWithReceipts) {
    return inFlightSessionWithReceipts;
  }

  inFlightSessionWithReceipts = (async () => {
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
            cachedReceiptsByContest = { ...cachedReceiptsByContest, ...data.receiptsByContest };
            lastReceiptsSyncAt = Date.now();
            hasSyncedReceiptsOnce = true;
          }
          emitVoterStore();
          if (cachedSession) return cachedSession;
        }
      }
    } catch {
      // Fallback below if offline temporarily
    }

    const fallback: VoterSession = {
      voterId: getDeviceVoterIdSync(),
      sessionToken: readStoredString(VOTER_TOKEN_STORAGE_KEY) || undefined,
      userUuid: getCachedVisitorUuidSync() || undefined,
      uuidToken: readStoredString(UUID_TOKEN_STORAGE_KEY) || undefined,
    };
    return fallback;
  })();

  try {
    return await inFlightSessionWithReceipts;
  } finally {
    inFlightSessionWithReceipts = null;
  }
}

export function prewarmVoterSession(): void {
  if (typeof window === 'undefined') return;
  if (hasSyncedReceiptsOnce && cachedSession?.sessionToken) return;
  void getOrInitVoterSession();
}

export async function fetchAllVoterReceipts(
  _voterId?: string,
  options?: { force?: boolean },
): Promise<Record<string, VoterReceipt>> {
  const now = Date.now();
  if (!options?.force && hasSyncedReceiptsOnce && now - lastReceiptsSyncAt < RECEIPT_FRESH_WINDOW_MS) {
    return { ...cachedReceiptsByContest };
  }
  await getOrInitVoterSession(options);
  return { ...cachedReceiptsByContest };
}

export async function fetchVoterReceipt(
  contestId: string,
  voterId?: string,
): Promise<VoterReceipt | null> {
  ensureSyncBusBound();
  const now = Date.now();
  if (hasSyncedReceiptsOnce && now - lastReceiptsSyncAt < RECEIPT_FRESH_WINDOW_MS) {
    return cachedReceiptsByContest[contestId] || null;
  }

  if (inFlightSessionWithReceipts) {
    await inFlightSessionWithReceipts;
    if (cachedReceiptsByContest[contestId]) {
      return cachedReceiptsByContest[contestId];
    }
  }

  const existingQuery = inFlightContestQueries.get(contestId);
  if (existingQuery) {
    return existingQuery;
  }

  const queryPromise = (async () => {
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
        emitVoterStore();
        return data.receipt || cachedReceiptsByContest[contestId] || null;
      }
      return cachedReceiptsByContest[contestId] || null;
    } catch {
      return cachedReceiptsByContest[contestId] || null;
    } finally {
      inFlightContestQueries.delete(contestId);
    }
  })();

  inFlightContestQueries.set(contestId, queryPromise);
  return queryPromise;
}

export async function submitDirectVote(params: {
  contest: ContestTarget;
  participantId: string;
  session: VoterSession | null;
  isUpdate: boolean;
}): Promise<VoterReceipt> {
  ensureSyncBusBound();
  const { contest, participantId } = params;
  const statusInfo = getVotingStatusInfo(contest);
  if (statusInfo.effectiveStatus !== 'open') {
    throw new Error(
      statusInfo.effectiveStatus === 'scheduled'
        ? 'A votação para este confronto ainda não foi aberta.'
        : 'A votação para este confronto já foi encerrada.',
    );
  }

  let activeSession = params.session || getCachedVoterSessionSync();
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
  cachedReceiptsByContest = {
    ...cachedReceiptsByContest,
    [contest.id]: submitJson.receipt,
  };
  hasSyncedReceiptsOnce = true;
  lastReceiptsSyncAt = Date.now();
  emitVoterStore();
  publishLiveSync({
    type: 'receipt-changed',
    contestId: contest.id,
    receipt: submitJson.receipt,
  });
  return submitJson.receipt;
}
