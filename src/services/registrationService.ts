import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  DEFAULT_CHAMPIONSHIP_CONFIG,
  isSafeHttpUrl,
} from '../config/constants';
import { OperationType, db, handleFirestoreError } from '../lib/firebase';
import { saveChampionshipConfig } from './championshipService';
import type {
  ChampionshipConfig,
  ChannelRegistryRecord,
  Participant,
  PreRegistrationRecord,
  PreRegistrationStatus,
  RegistrationRecord,
} from '../types/championship';

const LOCAL_REG_RECEIPT_KEY = 'campjp_my_registration_v1';
const LOCAL_PREREG_RECEIPT_KEY = 'campjp_my_prereg_newyear_v1';

export interface LocalRegistrationReceipt {
  id: string;
  name: string;
  channelUrl: string;
  channelHandle: string;
  avatarUrl?: string;
  submittedAtIso: string;
}

export interface LocalPreRegistrationReceipt {
  id: string;
  name: string;
  channelUrl: string;
  channelHandle: string;
  avatarUrl?: string;
  firstTimePriority: boolean;
  editionTag: string;
  submittedAtIso: string;
}

export interface NormalizedChannelResult {
  channelUrl: string;
  channelHandle: string;
}

export function normalizeYouTubeChannelInput(rawInput: string): NormalizedChannelResult {
  const raw = (rawInput || '').trim();
  if (!raw) {
    throw new Error('Informe o link ou @ do seu canal do YouTube.');
  }

  // Allow direct @handle input (e.g., "@JPEdits00" or "JPEdits00")
  if (!raw.includes('/') && !raw.includes('.')) {
    const cleanHandle = raw.startsWith('@') ? raw.slice(1) : raw;
    if (!/^[a-zA-Z0-9._-]{2,60}$/.test(cleanHandle)) {
      throw new Error('Informe um @ válido do YouTube (ex: @SeuCanal) ou cole o link completo do canal.');
    }
    return {
      channelHandle: `@${cleanHandle}`,
      channelUrl: `https://www.youtube.com/@${cleanHandle}`,
    };
  }

  const candidateUrl = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  let parsed: URL;
  try {
    parsed = new URL(candidateUrl);
  } catch {
    throw new Error('Link inválido. Cole o link completo do seu canal do YouTube ou digite @SeuCanal.');
  }

  const host = parsed.hostname.replace(/^www\./, '').toLowerCase();
  if (host === 'youtu.be') {
    throw new Error(
      'Este link é de um vídeo específico. Para a inscrição, cole o link do seu CANAL no YouTube (ou @arroba).',
    );
  }

  if (host !== 'youtube.com' && host !== 'm.youtube.com') {
    throw new Error('Use um link oficial do YouTube (ex: youtube.com/@SeuCanal ou youtube.com/channel/...).');
  }

  const pathname = parsed.pathname.replace(/\/+$/, '') || '/';
  if (
    pathname === '/watch' ||
    pathname.startsWith('/shorts/') ||
    pathname.startsWith('/live/') ||
    pathname.startsWith('/embed/') ||
    pathname.startsWith('/playlist')
  ) {
    throw new Error(
      'Não envie link de vídeo ou playlist aqui — cole o link da página inicial do seu CANAL (ex: youtube.com/@SeuCanal).',
    );
  }

  // Clean tracking parameters while keeping canonical path
  const segments = pathname.split('/').filter(Boolean);
  if (segments.length === 0) {
    throw new Error('Cole o endereço completo do seu canal (ex: youtube.com/@SeuCanal).');
  }

  const firstSeg = segments[0];
  if (firstSeg.startsWith('@')) {
    const clean = firstSeg.slice(1);
    if (clean.length < 2) {
      throw new Error('Arroba do canal muito curta. Verifique o link do seu canal.');
    }
    return {
      channelHandle: `@${clean}`,
      channelUrl: `https://www.youtube.com/@${clean}`,
    };
  }

  if (firstSeg === 'channel' || firstSeg === 'c' || firstSeg === 'user') {
    if (!segments[1]) {
      throw new Error('Endereço do canal incompleto. Verifique o link copiado do YouTube.');
    }
    const cleanPath = `/${firstSeg}/${segments[1]}`;
    return {
      channelHandle: firstSeg === 'channel' ? segments[1] : `@${segments[1]}`,
      channelUrl: `https://www.youtube.com${cleanPath}`,
    };
  }

  // Legacy custom channel slug: youtube.com/NomeDoCanal
  if (/^[a-zA-Z0-9._-]{2,80}$/.test(firstSeg)) {
    return {
      channelHandle: `@${firstSeg}`,
      channelUrl: `https://www.youtube.com/${firstSeg}`,
    };
  }

  throw new Error('Não foi possível reconhecer este link como um canal do YouTube.');
}

export function getLocalRegistrationReceipt(): LocalRegistrationReceipt | null {
  try {
    const raw = window.localStorage.getItem(LOCAL_REG_RECEIPT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LocalRegistrationReceipt;
    if (!parsed?.id || !parsed?.channelUrl) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function clearLocalRegistrationReceipt(): void {
  try {
    window.localStorage.removeItem(LOCAL_REG_RECEIPT_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function getLocalPreRegistrationReceipt(): LocalPreRegistrationReceipt | null {
  try {
    const raw = window.localStorage.getItem(LOCAL_PREREG_RECEIPT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LocalPreRegistrationReceipt;
    if (!parsed?.id || !parsed?.channelUrl) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function clearLocalPreRegistrationReceipt(): void {
  try {
    window.localStorage.removeItem(LOCAL_PREREG_RECEIPT_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function toChannelRegistryKey(channelUrlOrHandle: string): string {
  const raw = (channelUrlOrHandle || '').trim();
  if (!raw) return 'ch_unknown';

  let slug = '';
  try {
    const normalized = normalizeYouTubeChannelInput(raw);
    const urlObj = new URL(normalized.channelUrl);
    const segs = urlObj.pathname.split('/').filter(Boolean);
    if (segs[0]?.startsWith('@')) {
      slug = segs[0].slice(1);
    } else if ((segs[0] === 'channel' || segs[0] === 'c' || segs[0] === 'user') && segs[1]) {
      slug = `${segs[0]}_${segs[1]}`;
    } else if (segs[0]) {
      slug = segs[0];
    }
  } catch {
    slug = raw.replace(/^@/, '');
  }

  const sanitized = slug
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 84);

  return `ch_${sanitized || 'canal'}`;
}

export async function checkChannelInRegistry(
  channelInput: string,
): Promise<ChannelRegistryRecord | null> {
  const trimmed = (channelInput || '').trim();
  if (!trimmed) return null;
  let key: string;
  try {
    const normalized = normalizeYouTubeChannelInput(trimmed);
    key = toChannelRegistryKey(normalized.channelUrl);
  } catch {
    return null;
  }
  try {
    const snap = await getDoc(doc(db, 'channelRegistry', key));
    if (!snap.exists()) return null;
    return { id: snap.id, ...(snap.data() as Omit<ChannelRegistryRecord, 'id'>) };
  } catch {
    return null;
  }
}

export async function fetchChannelRegistryForAdmin(): Promise<ChannelRegistryRecord[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'channelRegistry'), orderBy('updatedAt', 'desc'), limit(500)),
    );
    return snap.docs.map(
      (d) => ({ id: d.id, ...(d.data() as Omit<ChannelRegistryRecord, 'id'>) }),
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'channelRegistry');
  }
}

async function markChannelCompetedSafe(params: {
  channelInput: string;
  editorName: string;
  avatarUrl?: string;
  editionTag?: string;
}): Promise<void> {
  if (!params.channelInput?.trim()) return;
  let normalized: NormalizedChannelResult;
  try {
    normalized = normalizeYouTubeChannelInput(params.channelInput);
  } catch {
    return;
  }
  const channelKey = toChannelRegistryKey(normalized.channelUrl);
  const regRef = doc(db, 'channelRegistry', channelKey);
  const cleanAvatar =
    params.avatarUrl && isSafeHttpUrl(params.avatarUrl) ? params.avatarUrl.trim().slice(0, 500) : '';
  const edition = (params.editionTag || 'Temporada Oficial').trim().slice(0, 60) || 'Temporada Oficial';

  try {
    const snap = await getDoc(regRef);
    if (snap.exists()) {
      const existing = snap.data() as Partial<ChannelRegistryRecord>;
      const prevEditions = Array.isArray(existing.editions) ? existing.editions : [];
      const editions = prevEditions.includes(edition)
        ? prevEditions.slice(0, 30)
        : [...prevEditions, edition].slice(-30);
      await updateDoc(regRef, {
        editorName: params.editorName.trim().slice(0, 100) || existing.editorName || 'Editor',
        avatarUrl: cleanAvatar || existing.avatarUrl || '',
        editions,
        hasCompeted: true,
        updatedAt: serverTimestamp(),
      });
    } else {
      const batch = writeBatch(db);
      batch.set(regRef, {
        channelKey,
        channelUrl: normalized.channelUrl.slice(0, 500),
        channelHandle: normalized.channelHandle.slice(0, 100),
        editorName: params.editorName.trim().slice(0, 100) || 'Editor',
        avatarUrl: cleanAvatar,
        editions: [edition],
        hasCompeted: true,
        registeredCount: 1,
        firstRegisteredAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
    }
  } catch {
    // Non-fatal if registry metadata sync fails on secondary call
  }
}

export async function syncChannelRegistryFromCurrentData(params: {
  participants: Participant[];
  registrations: RegistrationRecord[];
  preRegistrations: PreRegistrationRecord[];
  edition: string;
}): Promise<{ syncedCount: number; totalChannels: number }> {
  const existing = await fetchChannelRegistryForAdmin();
  const existingMap = new Map<string, ChannelRegistryRecord>();
  for (const rec of existing) {
    existingMap.set(rec.channelKey || rec.id, rec);
  }

  const editionLabel = (params.edition || 'Temporada Oficial').trim().slice(0, 60) || 'Temporada Oficial';

  type PendingEntry = {
    channelKey: string;
    channelUrl: string;
    channelHandle: string;
    editorName: string;
    avatarUrl: string;
    editions: Set<string>;
    hasCompeted: boolean;
    registeredCount: number;
    isExisting: boolean;
  };

  const merged = new Map<string, PendingEntry>();

  const ensureEntry = (
    rawInput: string,
    editorName: string,
    avatarUrl: string,
    editionTag: string,
    competed: boolean,
  ) => {
    if (!rawInput?.trim()) return;
    let normalized: NormalizedChannelResult;
    try {
      normalized = normalizeYouTubeChannelInput(rawInput);
    } catch {
      return;
    }
    const key = toChannelRegistryKey(normalized.channelUrl);
    const prevDb = existingMap.get(key);
    const cur = merged.get(key) || {
      channelKey: key,
      channelUrl: prevDb?.channelUrl || normalized.channelUrl.slice(0, 500),
      channelHandle: prevDb?.channelHandle || normalized.channelHandle.slice(0, 100),
      editorName: prevDb?.editorName || editorName.trim().slice(0, 100) || 'Editor',
      avatarUrl: prevDb?.avatarUrl || '',
      editions: new Set<string>(Array.isArray(prevDb?.editions) ? prevDb.editions : []),
      hasCompeted: Boolean(prevDb?.hasCompeted),
      registeredCount: Math.max(1, prevDb?.registeredCount || 1),
      isExisting: Boolean(prevDb),
    };

    if (editorName.trim()) {
      cur.editorName = editorName.trim().slice(0, 100);
    }
    if (avatarUrl && isSafeHttpUrl(avatarUrl)) {
      cur.avatarUrl = avatarUrl.trim().slice(0, 500);
    }
    if (editionTag.trim()) {
      cur.editions.add(editionTag.trim().slice(0, 60));
    }
    if (competed) {
      cur.hasCompeted = true;
    }
    merged.set(key, cur);
  };

  for (const p of params.participants) {
    if (p.isDemo || !p.channelUrl) continue;
    ensureEntry(p.channelUrl, p.name, p.avatarUrl, editionLabel, true);
  }
  for (const reg of params.registrations) {
    ensureEntry(
      reg.channelUrl,
      reg.name,
      reg.avatarUrl || '',
      editionLabel,
      reg.status === 'approved',
    );
  }
  for (const pre of params.preRegistrations) {
    ensureEntry(
      pre.channelUrl,
      pre.name,
      pre.avatarUrl || '',
      pre.editionTag || 'Pré-Inscrição',
      false,
    );
  }

  const entries = Array.from(merged.values());
  let syncedCount = 0;

  for (let i = 0; i < entries.length; i += 400) {
    const chunk = entries.slice(i, i + 400);
    const batch = writeBatch(db);
    for (const item of chunk) {
      const ref = doc(db, 'channelRegistry', item.channelKey);
      const editionsList = Array.from(item.editions).slice(0, 30);
      if (item.isExisting) {
        batch.update(ref, {
          editorName: item.editorName,
          avatarUrl: item.avatarUrl,
          editions: editionsList,
          hasCompeted: item.hasCompeted,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(ref, {
          channelKey: item.channelKey,
          channelUrl: item.channelUrl,
          channelHandle: item.channelHandle,
          editorName: item.editorName,
          avatarUrl: item.avatarUrl,
          editions: editionsList,
          hasCompeted: item.hasCompeted,
          registeredCount: item.registeredCount,
          firstRegisteredAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      syncedCount += 1;
    }
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'channelRegistry/*');
    }
  }

  return { syncedCount, totalChannels: existingMap.size + entries.filter((e) => !e.isExisting).length };
}

export async function archiveClosedRegistrationsToRegistry(params: {
  registrations: RegistrationRecord[];
  edition: string;
}): Promise<{ archivedCount: number }> {
  if (params.registrations.length === 0) return { archivedCount: 0 };
  await syncChannelRegistryFromCurrentData({
    participants: [],
    registrations: params.registrations,
    preRegistrations: [],
    edition: params.edition,
  });

  for (let i = 0; i < params.registrations.length; i += 400) {
    const chunk = params.registrations.slice(i, i + 400);
    const batch = writeBatch(db);
    for (const r of chunk) {
      batch.delete(doc(db, 'registrations', r.id));
    }
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, 'registrations/*');
    }
  }

  return { archivedCount: params.registrations.length };
}

export async function submitRegistration(input: {
  name: string;
  channelInput: string;
  avatarUrl?: string;
  contactInfo?: string;
  notes?: string;
  editionTag?: string;
}): Promise<RegistrationRecord> {
  const cleanName = input.name.trim().slice(0, 100);
  if (!cleanName || cleanName.length < 2) {
    throw new Error('Informe seu nome ou vulgo de editor.');
  }

  const normalized = normalizeYouTubeChannelInput(input.channelInput);
  const cleanContact = (input.contactInfo || '').trim().slice(0, 120);
  const cleanNotes = (input.notes || '').trim().slice(0, 400);
  const cleanAvatar =
    input.avatarUrl && isSafeHttpUrl(input.avatarUrl) ? input.avatarUrl.trim().slice(0, 500) : '';
  const editionTag = (input.editionTag || 'Temporada Oficial').trim().slice(0, 60) || 'Temporada Oficial';

  const randSuffix = Math.random().toString(36).slice(2, 8);
  const regId = `reg_${Date.now().toString(36)}_${randSuffix}`;
  const channelKey = toChannelRegistryKey(normalized.channelUrl);

  let existingRegSnap = null;
  try {
    existingRegSnap = await getDoc(doc(db, 'channelRegistry', channelKey));
  } catch {
    existingRegSnap = null;
  }

  const payload = {
    name: cleanName,
    channelUrl: normalized.channelUrl.slice(0, 500),
    channelHandle: normalized.channelHandle.slice(0, 100),
    ...(cleanAvatar ? { avatarUrl: cleanAvatar } : {}),
    contactInfo: cleanContact,
    notes: cleanNotes,
    status: 'pending' as const,
    assignedGroupId: '',
    assignedParticipantId: '',
    reviewedBy: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'registrations', regId), payload);
    const registryRef = doc(db, 'channelRegistry', channelKey);
    if (existingRegSnap?.exists()) {
      const prev = existingRegSnap.data() as Partial<ChannelRegistryRecord>;
      const prevEditions = Array.isArray(prev.editions) ? prev.editions : [];
      const nextEditions = prevEditions.includes(editionTag)
        ? prevEditions.slice(0, 30)
        : [...prevEditions, editionTag].slice(-30);
      const nextCount = Math.min(1000, (Number(prev.registeredCount) || 1) + 1);
      if (nextCount > (Number(prev.registeredCount) || 1)) {
        batch.update(registryRef, {
          editorName: cleanName,
          avatarUrl: cleanAvatar || prev.avatarUrl || '',
          editions: nextEditions,
          registeredCount: nextCount,
          updatedAt: serverTimestamp(),
        });
      }
    } else {
      batch.set(registryRef, {
        channelKey,
        channelUrl: normalized.channelUrl.slice(0, 500),
        channelHandle: normalized.channelHandle.slice(0, 100),
        editorName: cleanName,
        avatarUrl: cleanAvatar,
        editions: [editionTag],
        hasCompeted: false,
        registeredCount: 1,
        firstRegisteredAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `registrations/${regId}`);
  }

  try {
    const receipt: LocalRegistrationReceipt = {
      id: regId,
      name: cleanName,
      channelUrl: normalized.channelUrl,
      channelHandle: normalized.channelHandle,
      avatarUrl: cleanAvatar,
      submittedAtIso: new Date().toISOString(),
    };
    window.localStorage.setItem(LOCAL_REG_RECEIPT_KEY, JSON.stringify(receipt));
  } catch {
    // Ignore storage error
  }

  return {
    id: regId,
    name: cleanName,
    channelUrl: normalized.channelUrl,
    channelHandle: normalized.channelHandle,
    avatarUrl: cleanAvatar,
    contactInfo: cleanContact,
    notes: cleanNotes,
    status: 'pending',
    assignedGroupId: '',
    assignedParticipantId: '',
    reviewedBy: '',
  };
}

export async function fetchRegistrationsForAdmin(): Promise<RegistrationRecord[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'registrations'), orderBy('createdAt', 'desc'), limit(200)),
    );
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }) as RegistrationRecord);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'registrations');
  }
}

export function pickRandomAvailableGroupId(
  groups: { id: string; order: number }[],
  participants: Participant[],
): string {
  if (groups.length === 0) return 'a';

  // Prefer groups that still have example placeholder slots
  const withExamples = groups.filter((g) =>
    participants.some((p) => p.groupId === g.id && p.isDemo),
  );
  const candidatePool =
    withExamples.length > 0
      ? withExamples
      : (() => {
          const minReal = Math.min(
            ...groups.map((g) => participants.filter((p) => p.groupId === g.id).length),
          );
          return groups.filter(
            (g) => participants.filter((p) => p.groupId === g.id).length === minReal,
          );
        })();

  const rand = new Uint32Array(1);
  crypto.getRandomValues(rand);
  const idx = rand[0] % candidatePool.length;
  return candidatePool[idx].id;
}

export async function approveRegistrationOnly(params: {
  reg: RegistrationRecord;
  adminEmail: string;
  verifiedChannelName?: string | null;
  verifiedAvatarUrl?: string | null;
  verifiedChannelUrl?: string | null;
  editionTag?: string;
}): Promise<void> {
  const channelUrl =
    params.verifiedChannelUrl && isSafeHttpUrl(params.verifiedChannelUrl)
      ? params.verifiedChannelUrl.slice(0, 500)
      : params.reg.channelUrl.slice(0, 500);
  const avatarUrl =
    params.verifiedAvatarUrl && isSafeHttpUrl(params.verifiedAvatarUrl)
      ? params.verifiedAvatarUrl.slice(0, 500)
      : (params.reg.avatarUrl || '').slice(0, 500);
  const channelHandle = (
    params.verifiedChannelName ||
    params.reg.channelHandle ||
    params.reg.name
  )
    .trim()
    .slice(0, 100);

  try {
    await updateDoc(doc(db, 'registrations', params.reg.id), {
      status: 'approved',
      channelUrl,
      channelHandle,
      ...(avatarUrl ? { avatarUrl } : {}),
      assignedGroupId: '',
      assignedParticipantId: '',
      reviewedBy: params.adminEmail.slice(0, 200),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `registrations/${params.reg.id}`);
  }

  await markChannelCompetedSafe({
    channelInput: channelUrl,
    editorName: params.reg.name,
    avatarUrl,
    editionTag: params.editionTag,
  });
}

export async function approveRegistrationToGroup(params: {
  reg: RegistrationRecord;
  groupId: string;
  participants: Participant[];
  adminEmail: string;
  verifiedChannelName?: string | null;
  verifiedAvatarUrl?: string | null;
  verifiedChannelUrl?: string | null;
}): Promise<Participant> {
  const cleanGroupId = params.groupId.trim().toLowerCase();
  if (!cleanGroupId) {
    throw new Error('Selecione o grupo de destino.');
  }

  const groupParticipants = params.participants
    .filter((p) => p.groupId === cleanGroupId)
    .sort((a, b) => a.slotOrder - b.slotOrder);

  // If there is an example slot (isDemo === true), replace it directly
  const exampleToReplace = groupParticipants.find((p) => p.isDemo);
  const maxSlot = groupParticipants.reduce((acc, p) => Math.max(acc, p.slotOrder || 0), 0);
  const assignedSlot = exampleToReplace
    ? exampleToReplace.slotOrder
    : Math.min(16, maxSlot + 1);

  const participantId = `ed_${cleanGroupId}_${Date.now().toString(36)}`;
  const channelUrl =
    params.verifiedChannelUrl && isSafeHttpUrl(params.verifiedChannelUrl)
      ? params.verifiedChannelUrl
      : params.reg.channelUrl;
  const avatarUrl =
    params.verifiedAvatarUrl && isSafeHttpUrl(params.verifiedAvatarUrl)
      ? params.verifiedAvatarUrl
      : params.reg.avatarUrl && isSafeHttpUrl(params.reg.avatarUrl)
        ? params.reg.avatarUrl
        : '';
  const channelName = (
    params.verifiedChannelName ||
    params.reg.channelHandle ||
    params.reg.name
  )
    .trim()
    .slice(0, 100);

  const participantPayload = {
    name: params.reg.name.trim().slice(0, 100),
    channelName,
    channelUrl: channelUrl.slice(0, 500),
    groupId: cleanGroupId,
    slotOrder: assignedSlot,
    avatarUrl: avatarUrl.slice(0, 500),
    bannerUrl: '',
    youtubeUrl: '',
    thumbnailUrl: '',
    editTitle: `Canal Confirmado — ${params.reg.name}`.slice(0, 140),
    description: (
      params.reg.notes ||
      'Inscrição aprovada pela organização @JPEdits00. Vídeo oficial do campeonato será adicionado na abertura da chave.'
    )
      .trim()
      .slice(0, 1200),
    isDemo: false,
    qualified: false,
    updatedAt: serverTimestamp(),
  };

  try {
    const batch = writeBatch(db);
    if (exampleToReplace) {
      batch.delete(doc(db, 'participants', exampleToReplace.id));
    }
    batch.set(doc(db, 'participants', participantId), participantPayload);
    batch.update(doc(db, 'registrations', params.reg.id), {
      status: 'approved',
      ...(avatarUrl ? { avatarUrl: avatarUrl.slice(0, 500) } : {}),
      assignedGroupId: cleanGroupId,
      assignedParticipantId: participantId,
      reviewedBy: params.adminEmail.slice(0, 200),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `registrations/${params.reg.id}`);
  }

  await markChannelCompetedSafe({
    channelInput: channelUrl,
    editorName: params.reg.name,
    avatarUrl,
  });

  return {
    id: participantId,
    ...participantPayload,
  };
}

export async function batchAssignApprovedDrawToGroups(params: {
  assignments: Array<{
    reg: RegistrationRecord;
    groupId: string;
    slotOrder: number;
    avatarUrl?: string;
    channelName?: string;
  }>;
  replaceDemoParticipantIds: string[];
  adminEmail: string;
}): Promise<void> {
  if (params.assignments.length === 0) return;

  try {
    const batch = writeBatch(db);
    for (const demoId of params.replaceDemoParticipantIds) {
      batch.delete(doc(db, 'participants', demoId));
    }

    params.assignments.forEach((item, idx) => {
      const cleanGroupId = item.groupId.trim().toLowerCase();
      const participantId = `ed_${cleanGroupId}_${Date.now().toString(36)}_${idx}`;
      const avatarUrl =
        item.avatarUrl && isSafeHttpUrl(item.avatarUrl)
          ? item.avatarUrl.slice(0, 500)
          : item.reg.avatarUrl && isSafeHttpUrl(item.reg.avatarUrl)
            ? item.reg.avatarUrl.slice(0, 500)
            : '';
      const channelName = (
        item.channelName ||
        item.reg.channelHandle ||
        item.reg.name
      )
        .trim()
        .slice(0, 100);

      batch.set(doc(db, 'participants', participantId), {
        name: item.reg.name.trim().slice(0, 100),
        channelName,
        channelUrl: item.reg.channelUrl.slice(0, 500),
        groupId: cleanGroupId,
        slotOrder: Math.max(1, Math.min(16, item.slotOrder)),
        avatarUrl,
        bannerUrl: '',
        youtubeUrl: '',
        thumbnailUrl: '',
        editTitle: `Canal Sorteado — ${item.reg.name}`.slice(0, 140),
        description: (
          item.reg.notes ||
          'Editor aprovado e sorteado oficialmente na Fase de Grupos do CAMP JP (@JPEdits00).'
        )
          .trim()
          .slice(0, 1200),
        isDemo: false,
        qualified: false,
        updatedAt: serverTimestamp(),
      });

      batch.update(doc(db, 'registrations', item.reg.id), {
        status: 'approved',
        ...(avatarUrl ? { avatarUrl } : {}),
        assignedGroupId: cleanGroupId,
        assignedParticipantId: participantId,
        reviewedBy: params.adminEmail.slice(0, 200),
        updatedAt: serverTimestamp(),
      });
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'registrations/*');
  }

  for (const item of params.assignments) {
    await markChannelCompetedSafe({
      channelInput: item.reg.channelUrl,
      editorName: item.reg.name,
      avatarUrl: item.avatarUrl || item.reg.avatarUrl,
    });
  }
}

export async function rejectRegistration(regId: string, adminEmail: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'registrations', regId), {
      status: 'rejected',
      reviewedBy: adminEmail.slice(0, 200),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `registrations/${regId}`);
  }
}

export async function reopenRegistrationAsPending(regId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'registrations', regId), {
      status: 'pending',
      reviewedBy: '',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `registrations/${regId}`);
  }
}

export async function updateRegistrationDetails(params: {
  regId: string;
  name: string;
  channelInput: string;
  notes: string;
  avatarUrl?: string;
  linkedParticipant?: Participant;
}): Promise<void> {
  const cleanName = params.name.trim().slice(0, 100);
  if (!cleanName || cleanName.length < 2) {
    throw new Error('Informe o nome do editor (mínimo 2 caracteres).');
  }
  const normalized = normalizeYouTubeChannelInput(params.channelInput);
  const cleanNotes = params.notes.trim().slice(0, 400);
  const cleanAvatar =
    params.avatarUrl && isSafeHttpUrl(params.avatarUrl) ? params.avatarUrl.trim().slice(0, 500) : '';

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'registrations', params.regId), {
      name: cleanName,
      channelUrl: normalized.channelUrl.slice(0, 500),
      channelHandle: normalized.channelHandle.slice(0, 100),
      ...(cleanAvatar ? { avatarUrl: cleanAvatar } : {}),
      notes: cleanNotes,
      updatedAt: serverTimestamp(),
    });
    if (params.linkedParticipant) {
      batch.update(doc(db, 'participants', params.linkedParticipant.id), {
        name: cleanName,
        channelUrl: normalized.channelUrl.slice(0, 500),
        ...(cleanAvatar ? { avatarUrl: cleanAvatar } : {}),
        description: cleanNotes || params.linkedParticipant.description,
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `registrations/${params.regId}`);
  }
}

export async function deleteRegistration(regId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'registrations', regId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `registrations/${regId}`);
  }
}

// =====================================================================
// New Year Pre-Registration (Pré-Inscrição · Edição de Ano Novo)
// =====================================================================

export interface PreRegistrationSubmissionResult extends PreRegistrationRecord {
  autoClosedNow: boolean;
  preRegistrationCount: number;
  preRegistrationLimit: number;
}

export async function submitPreRegistration(input: {
  name: string;
  channelInput: string;
  avatarUrl?: string;
  notes?: string;
  firstTimePriority: boolean;
  editionTag?: string;
}): Promise<PreRegistrationSubmissionResult> {
  const cleanName = input.name.trim().slice(0, 100);
  if (!cleanName || cleanName.length < 2) {
    throw new Error('Informe seu nome ou vulgo de editor.');
  }

  const normalized = normalizeYouTubeChannelInput(input.channelInput);
  const cleanNotes = (input.notes || '').trim().slice(0, 400);
  const cleanAvatar =
    input.avatarUrl && isSafeHttpUrl(input.avatarUrl) ? input.avatarUrl.trim().slice(0, 500) : '';
  const editionTag = (input.editionTag || 'Edição de Ano Novo').trim().slice(0, 60);
  const channelKey = toChannelRegistryKey(normalized.channelUrl);

  const [configSnap, existingRegSnap] = await Promise.all([
    getDoc(doc(db, 'championshipConfig', 'main')),
    getDoc(doc(db, 'channelRegistry', channelKey)).catch(() => null),
  ]);

  if (!configSnap.exists()) {
    throw new Error('A pré-inscrição ainda não foi ativada pela organização.');
  }
  const cfg = configSnap.data() as ChampionshipConfig;
  if (cfg.preRegistrationHidden) {
    throw new Error('A pré-inscrição está temporariamente oculta enquanto o foco está na votação.');
  }

  const opensAtMs =
    typeof cfg.preRegistrationOpensAtMs === 'number' && cfg.preRegistrationOpensAtMs > 0
      ? cfg.preRegistrationOpensAtMs
      : cfg.preRegistrationOpensAt
        ? Date.parse(cfg.preRegistrationOpensAt)
        : 0;
  const isOpenBySchedule = Number.isFinite(opensAtMs) && opensAtMs > 0 && Date.now() >= opensAtMs;

  if (!cfg.preRegistrationOpen && !isOpenBySchedule) {
    throw new Error('A pré-inscrição já atingiu o limite ou foi encerrada pelo organizador.');
  }

  const limitCount = Math.max(0, Number(cfg.preRegistrationLimit) || 0);
  const confirmedCount = Math.max(0, Number(cfg.preRegistrationCount) || 0);
  if (limitCount > 0 && confirmedCount >= limitCount) {
    throw new Error('As vagas confirmadas para esta pré-inscrição já atingiram o limite.');
  }

  const existingRegistry = existingRegSnap?.exists()
    ? (existingRegSnap.data() as Partial<ChannelRegistryRecord>)
    : null;
  const computedFirstTimePriority = existingRegistry?.hasCompeted
    ? false
    : Boolean(input.firstTimePriority);

  const randSuffix = Math.random().toString(36).slice(2, 8);
  const preRegId = `pre_${Date.now().toString(36)}_${randSuffix}`;

  const payload = {
    name: cleanName,
    channelUrl: normalized.channelUrl.slice(0, 500),
    channelHandle: normalized.channelHandle.slice(0, 100),
    avatarUrl: cleanAvatar,
    notes: cleanNotes,
    firstTimePriority: computedFirstTimePriority,
    editionTag,
    status: 'waiting' as const,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'preRegistrations', preRegId), payload);

    const registryRef = doc(db, 'channelRegistry', channelKey);
    if (existingRegSnap?.exists()) {
      const prev = existingRegSnap.data() as Partial<ChannelRegistryRecord>;
      const prevEditions = Array.isArray(prev.editions) ? prev.editions : [];
      const nextEditions = prevEditions.includes(editionTag)
        ? prevEditions.slice(0, 30)
        : [...prevEditions, editionTag].slice(-30);
      const nextRegCount = Math.min(1000, (Number(prev.registeredCount) || 1) + 1);
      if (nextRegCount > (Number(prev.registeredCount) || 1)) {
        batch.update(registryRef, {
          editorName: cleanName,
          avatarUrl: cleanAvatar || prev.avatarUrl || '',
          editions: nextEditions,
          registeredCount: nextRegCount,
          updatedAt: serverTimestamp(),
        });
      }
    } else {
      batch.set(registryRef, {
        channelKey,
        channelUrl: normalized.channelUrl.slice(0, 500),
        channelHandle: normalized.channelHandle.slice(0, 100),
        editorName: cleanName,
        avatarUrl: cleanAvatar,
        editions: [editionTag],
        hasCompeted: false,
        registeredCount: 1,
        firstRegisteredAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `preRegistrations/${preRegId}`);
  }

  try {
    const receipt: LocalPreRegistrationReceipt = {
      id: preRegId,
      name: cleanName,
      channelUrl: normalized.channelUrl,
      channelHandle: normalized.channelHandle,
      avatarUrl: cleanAvatar,
      firstTimePriority: computedFirstTimePriority,
      editionTag,
      submittedAtIso: new Date().toISOString(),
    };
    window.localStorage.setItem(LOCAL_PREREG_RECEIPT_KEY, JSON.stringify(receipt));
  } catch {
    // Ignore storage error
  }

  return {
    id: preRegId,
    name: cleanName,
    channelUrl: normalized.channelUrl,
    channelHandle: normalized.channelHandle,
    avatarUrl: cleanAvatar,
    notes: cleanNotes,
    firstTimePriority: computedFirstTimePriority,
    editionTag,
    status: 'waiting',
    autoClosedNow: false,
    preRegistrationCount: confirmedCount,
    preRegistrationLimit: limitCount,
  };
}

export async function fetchPreRegistrationsForAdmin(): Promise<PreRegistrationRecord[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'preRegistrations'), orderBy('createdAt', 'desc'), limit(300)),
    );
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }) as PreRegistrationRecord);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'preRegistrations');
  }
}

export async function updatePreRegistrationStatus(
  preRegId: string,
  status: PreRegistrationStatus,
): Promise<void> {
  try {
    await updateDoc(doc(db, 'preRegistrations', preRegId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `preRegistrations/${preRegId}`);
  }
}

export async function setPreRegistrationConfirmationAndSyncCount(params: {
  preRegId: string;
  status: PreRegistrationStatus;
  allPreRegistrations: PreRegistrationRecord[];
  config: ChampionshipConfig;
}): Promise<{ confirmedCount: number; autoClosedNow: boolean }> {
  await updatePreRegistrationStatus(params.preRegId, params.status);

  const updatedList = params.allPreRegistrations.map((item) =>
    item.id === params.preRegId ? { ...item, status: params.status } : item,
  );
  const confirmedCount = updatedList.filter((item) => item.status === 'confirmed').length;
  const limitCount = Math.max(0, Number(params.config.preRegistrationLimit) || 0);
  const autoClosedNow = limitCount > 0 && confirmedCount >= limitCount;
  const nextOpen = autoClosedNow ? false : Boolean(params.config.preRegistrationOpen);

  await saveChampionshipConfig({
    ...DEFAULT_CHAMPIONSHIP_CONFIG,
    ...params.config,
    preRegistrationCount: confirmedCount,
    preRegistrationOpen: nextOpen,
  });

  return { confirmedCount, autoClosedNow };
}

export async function deletePreRegistration(
  preRegId: string,
  options?: { allPreRegistrations?: PreRegistrationRecord[]; config?: ChampionshipConfig },
): Promise<void> {
  const deletedItem = options?.allPreRegistrations?.find((p) => p.id === preRegId);
  try {
    await deleteDoc(doc(db, 'preRegistrations', preRegId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `preRegistrations/${preRegId}`);
  }

  if (options?.allPreRegistrations && options?.config && deletedItem?.status === 'confirmed') {
    const remaining = options.allPreRegistrations.filter((p) => p.id !== preRegId);
    const confirmedCount = remaining.filter((p) => p.status === 'confirmed').length;
    await saveChampionshipConfig({
      ...DEFAULT_CHAMPIONSHIP_CONFIG,
      ...options.config,
      preRegistrationCount: confirmedCount,
    });
  }
}

export async function batchUpdateRegistrationAvatars(
  updates: Array<{ id: string; avatarUrl: string; channelHandle?: string; channelUrl?: string }>,
): Promise<number> {
  const clean = updates.filter((u) => u.id && u.avatarUrl && isSafeHttpUrl(u.avatarUrl));
  if (clean.length === 0) return 0;
  let updated = 0;
  for (let i = 0; i < clean.length; i += 8) {
    const chunk = clean.slice(i, i + 8);
    await Promise.all(
      chunk.map(async (u) => {
        try {
          const patch: Record<string, unknown> = {
            avatarUrl: u.avatarUrl.trim().slice(0, 500),
            updatedAt: serverTimestamp(),
          };
          if (u.channelHandle?.trim()) patch.channelHandle = u.channelHandle.trim().slice(0, 100);
          if (u.channelUrl && isSafeHttpUrl(u.channelUrl)) {
            patch.channelUrl = u.channelUrl.trim().slice(0, 500);
          }
          await updateDoc(doc(db, 'registrations', u.id), patch);
          updated += 1;
        } catch (err) {
          console.warn(`Falha pontual ao atualizar avatar da inscrição ${u.id}:`, err);
        }
      }),
    );
  }
  return updated;
}

export async function batchUpdatePreRegistrationAvatars(
  updates: Array<{ id: string; avatarUrl: string; channelHandle?: string; channelUrl?: string }>,
): Promise<number> {
  const clean = updates.filter((u) => u.id && u.avatarUrl && isSafeHttpUrl(u.avatarUrl));
  if (clean.length === 0) return 0;
  let updated = 0;
  for (let i = 0; i < clean.length; i += 8) {
    const chunk = clean.slice(i, i + 8);
    await Promise.all(
      chunk.map(async (u) => {
        try {
          const patch: Record<string, unknown> = {
            avatarUrl: u.avatarUrl.trim().slice(0, 500),
            updatedAt: serverTimestamp(),
          };
          if (u.channelHandle?.trim()) patch.channelHandle = u.channelHandle.trim().slice(0, 100);
          if (u.channelUrl && isSafeHttpUrl(u.channelUrl)) {
            patch.channelUrl = u.channelUrl.trim().slice(0, 500);
          }
          await updateDoc(doc(db, 'preRegistrations', u.id), patch);
          updated += 1;
        } catch (err) {
          console.warn(`Falha pontual ao atualizar avatar da pré-inscrição ${u.id}:`, err);
        }
      }),
    );
  }
  return updated;
}

