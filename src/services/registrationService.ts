import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { isSafeHttpUrl } from '../config/constants';
import { OperationType, db, handleFirestoreError } from '../lib/firebase';
import type { Participant, RegistrationRecord } from '../types/championship';

const LOCAL_REG_RECEIPT_KEY = 'campjp_my_registration_v1';

export interface LocalRegistrationReceipt {
  id: string;
  name: string;
  channelUrl: string;
  channelHandle: string;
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

export async function submitRegistration(input: {
  name: string;
  channelInput: string;
  contactInfo?: string;
  notes?: string;
}): Promise<RegistrationRecord> {
  const cleanName = input.name.trim().slice(0, 100);
  if (!cleanName || cleanName.length < 2) {
    throw new Error('Informe seu nome ou vulgo de editor.');
  }

  const normalized = normalizeYouTubeChannelInput(input.channelInput);
  const cleanContact = (input.contactInfo || '').trim().slice(0, 120);
  const cleanNotes = (input.notes || '').trim().slice(0, 400);

  const randSuffix = Math.random().toString(36).slice(2, 8);
  const regId = `reg_${Date.now().toString(36)}_${randSuffix}`;

  const payload = {
    name: cleanName,
    channelUrl: normalized.channelUrl.slice(0, 500),
    channelHandle: normalized.channelHandle.slice(0, 100),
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

export async function approveRegistrationOnly(regId: string, adminEmail: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'registrations', regId), {
      status: 'approved',
      assignedGroupId: '',
      assignedParticipantId: '',
      reviewedBy: adminEmail.slice(0, 200),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `registrations/${regId}`);
  }
}

export async function placeApprovedRegistrationInGroup(params: {
  reg: RegistrationRecord;
  groupId: string;
  participants: Participant[];
  adminEmail: string;
  verifiedChannelName?: string | null;
  verifiedAvatarUrl?: string | null;
  verifiedChannelUrl?: string | null;
}): Promise<Participant> {
  if (params.reg.status !== 'approved') {
    throw new Error('A inscrição precisa estar aprovada antes de entrar no sorteio.');
  }
  if (params.reg.assignedParticipantId || params.reg.assignedGroupId) {
    throw new Error('Esta inscrição já foi incluída nos participantes do campeonato.');
  }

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
      assignedGroupId: cleanGroupId,
      assignedParticipantId: participantId,
      reviewedBy: params.adminEmail.slice(0, 200),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `registrations/${params.reg.id}`);
  }

  return {
    id: participantId,
    ...participantPayload,
  };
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
  linkedParticipant?: Participant;
}): Promise<void> {
  const cleanName = params.name.trim().slice(0, 100);
  if (!cleanName || cleanName.length < 2) {
    throw new Error('Informe o nome do editor (mínimo 2 caracteres).');
  }
  const normalized = normalizeYouTubeChannelInput(params.channelInput);
  const cleanNotes = params.notes.trim().slice(0, 400);

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'registrations', params.regId), {
      name: cleanName,
      channelUrl: normalized.channelUrl.slice(0, 500),
      channelHandle: normalized.channelHandle.slice(0, 100),
      notes: cleanNotes,
      updatedAt: serverTimestamp(),
    });
    if (params.linkedParticipant) {
      batch.update(doc(db, 'participants', params.linkedParticipant.id), {
        name: cleanName,
        channelUrl: normalized.channelUrl.slice(0, 500),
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
