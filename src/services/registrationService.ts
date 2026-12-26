import { isSafeHttpUrl } from '../config/constants';
import { parseApiJson, safeParseResponseJson } from '../lib/apiResponse';
import { adminAction, fetchAdminDashboard } from './adminApiClient';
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

export interface PreRegistrationSubmissionResult extends PreRegistrationRecord {
  autoClosedNow: boolean;
  preRegistrationCount: number;
  preRegistrationLimit: number;
}

export interface SecretInviteValidationResult {
  valid: boolean;
  enabled: boolean;
  full: boolean;
  count: number;
  limit: number;
  title: string;
  description: string;
}

export function normalizeYouTubeChannelInput(rawInput: string): NormalizedChannelResult {
  const raw = (rawInput || '').trim();
  if (!raw) {
    throw new Error('Informe o link ou @ do seu canal do YouTube.');
  }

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
  let normalizedUrl: string;
  try {
    normalizedUrl = normalizeYouTubeChannelInput(trimmed).channelUrl;
  } catch {
    return null;
  }
  try {
    const res = await fetch(
      `/api/registrations?channelUrl=${encodeURIComponent(normalizedUrl)}`,
      { cache: 'no-store' },
    );
    if (!res.ok) return null;
    const { data } = await safeParseResponseJson<{ record?: ChannelRegistryRecord | null }>(res);
    return data?.record || null;
  } catch {
    return null;
  }
}

export async function validateSecretNewYearInvite(
  token: string,
): Promise<SecretInviteValidationResult> {
  const clean = (token || '').trim();
  if (!clean) {
    return {
      valid: false,
      enabled: false,
      full: false,
      count: 0,
      limit: 64,
      title: '',
      description: '',
    };
  }
  const res = await fetch(
    `/api/registrations?validateInvite=${encodeURIComponent(clean)}`,
    { cache: 'no-store' },
  );
  const { data } = await safeParseResponseJson<Partial<SecretInviteValidationResult>>(res);
  return {
    valid: Boolean(data?.valid),
    enabled: Boolean(data?.enabled),
    full: Boolean(data?.full),
    count: Number(data?.count ?? 0),
    limit: Number(data?.limit ?? 64),
    title: data?.title || 'Inscrição Geral · Edição de Ano Novo (64 Vagas)',
    description: data?.description || '',
  };
}

export async function fetchChannelRegistryForAdmin(): Promise<ChannelRegistryRecord[]> {
  const dash = await fetchAdminDashboard();
  return dash.channelRegistry;
}

export async function fetchRegistrationsForAdmin(): Promise<RegistrationRecord[]> {
  const dash = await fetchAdminDashboard();
  return dash.registrations;
}

export async function fetchPreRegistrationsForAdmin(): Promise<PreRegistrationRecord[]> {
  const dash = await fetchAdminDashboard();
  return dash.preRegistrations;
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
  const cleanAvatar =
    input.avatarUrl && isSafeHttpUrl(input.avatarUrl) ? input.avatarUrl.trim().slice(0, 500) : '';

  const res = await fetch('/api/registrations', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      action: 'register',
      name: cleanName,
      channelInput: normalized.channelUrl,
      avatarUrl: cleanAvatar,
      contactInfo: (input.contactInfo || '').trim().slice(0, 120),
      notes: (input.notes || '').trim().slice(0, 400),
      editionTag: (input.editionTag || '').trim().slice(0, 60),
    }),
  });
  const data = await parseApiJson<{
    ok?: boolean;
    record?: RegistrationRecord;
    error?: string;
  }>(res, 'Não foi possível enviar sua inscrição.');
  if (!data.record) {
    throw new Error(data.error || 'Não foi possível enviar sua inscrição.');
  }

  try {
    const receipt: LocalRegistrationReceipt = {
      id: data.record.id,
      name: data.record.name,
      channelUrl: data.record.channelUrl,
      channelHandle: data.record.channelHandle,
      avatarUrl: data.record.avatarUrl,
      submittedAtIso:
        typeof data.record.createdAt === 'string' && data.record.createdAt
          ? data.record.createdAt
          : new Date().toISOString(),
    };
    window.localStorage.setItem(LOCAL_REG_RECEIPT_KEY, JSON.stringify(receipt));
  } catch {
    // Ignore storage error
  }

  return data.record;
}

export async function submitPreRegistration(input: {
  name: string;
  channelInput: string;
  avatarUrl?: string;
  notes?: string;
  firstTimePriority: boolean;
  editionTag?: string;
  inviteToken?: string;
}): Promise<PreRegistrationSubmissionResult> {
  const cleanName = input.name.trim().slice(0, 100);
  if (!cleanName || cleanName.length < 2) {
    throw new Error('Informe seu nome ou vulgo de editor.');
  }
  const normalized = normalizeYouTubeChannelInput(input.channelInput);
  const cleanAvatar =
    input.avatarUrl && isSafeHttpUrl(input.avatarUrl) ? input.avatarUrl.trim().slice(0, 500) : '';

  const res = await fetch('/api/registrations', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      action: 'pre-register',
      name: cleanName,
      channelInput: normalized.channelUrl,
      avatarUrl: cleanAvatar,
      notes: (input.notes || '').trim().slice(0, 400),
      firstTimePriority: input.firstTimePriority,
      editionTag: (input.editionTag || 'Edição de Ano Novo').trim().slice(0, 60),
      inviteToken: (input.inviteToken || '').trim().slice(0, 120),
    }),
  });
  const data = await parseApiJson<{
    ok?: boolean;
    record?: PreRegistrationRecord & { autoClosedNow?: boolean };
    preRegistrationCount?: number;
    preRegistrationLimit?: number;
    error?: string;
  }>(res, 'Não foi possível confirmar sua pré-inscrição.');
  if (!data.record) {
    throw new Error(data.error || 'Não foi possível confirmar sua pré-inscrição.');
  }

  try {
    const receipt: LocalPreRegistrationReceipt = {
      id: data.record.id,
      name: data.record.name,
      channelUrl: data.record.channelUrl,
      channelHandle: data.record.channelHandle,
      avatarUrl: data.record.avatarUrl,
      firstTimePriority: Boolean(data.record.firstTimePriority),
      editionTag: data.record.editionTag,
      submittedAtIso:
        typeof data.record.createdAt === 'string' && data.record.createdAt
          ? data.record.createdAt
          : new Date().toISOString(),
    };
    window.localStorage.setItem(LOCAL_PREREG_RECEIPT_KEY, JSON.stringify(receipt));
  } catch {
    // Ignore storage error
  }

  return {
    ...data.record,
    autoClosedNow: Boolean(data.record.autoClosedNow),
    preRegistrationCount: Number(data.preRegistrationCount ?? 0),
    preRegistrationLimit: Number(data.preRegistrationLimit ?? 0),
  };
}

export function pickRandomAvailableGroupId(
  groups: { id: string; order: number }[],
  participants: Participant[],
): string {
  if (groups.length === 0) return 'a';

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
  await adminAction('approve-registration-only', {
    registrationId: params.reg.id,
    verifiedChannelName: params.verifiedChannelName || '',
    verifiedAvatarUrl: params.verifiedAvatarUrl || '',
    verifiedChannelUrl: params.verifiedChannelUrl || '',
    editionTag: params.editionTag || '',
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

  const res = await adminAction<{ ok: boolean; participantId: string; groupId: string }>(
    'review-registration',
    {
      registrationId: params.reg.id,
      decision: 'approved',
      groupId: cleanGroupId,
    },
  );

  return {
    id: res.participantId,
    name: params.reg.name,
    channelName: params.verifiedChannelName || params.reg.channelHandle || params.reg.name,
    channelUrl: params.verifiedChannelUrl || params.reg.channelUrl,
    groupId: res.groupId || cleanGroupId,
    slotOrder: 1,
    avatarUrl: params.verifiedAvatarUrl || params.reg.avatarUrl || '',
    bannerUrl: '',
    youtubeUrl: '',
    thumbnailUrl: '',
    editTitle: `Canal Confirmado — ${params.reg.name}`,
    description: params.reg.notes || '',
    isDemo: false,
    qualified: false,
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
  await adminAction('approve-registration-draw-batch', {
    assignments: params.assignments.map((a) => ({
      registrationId: a.reg.id,
      groupId: a.groupId,
    })),
  });
}

export async function rejectRegistration(regId: string, _adminEmail: string): Promise<void> {
  await adminAction('review-registration', {
    registrationId: regId,
    decision: 'rejected',
  });
}

export async function reopenRegistrationAsPending(regId: string): Promise<void> {
  await adminAction('reopen-registration', { registrationId: regId });
}

export async function updateRegistrationDetails(params: {
  regId: string;
  name: string;
  channelInput: string;
  notes: string;
  avatarUrl?: string;
  linkedParticipant?: Participant;
}): Promise<void> {
  await adminAction('update-registration', {
    registrationId: params.regId,
    name: params.name,
    channelInput: params.channelInput,
    notes: params.notes,
    avatarUrl: params.avatarUrl || '',
  });
}

export async function deleteRegistration(regId: string): Promise<void> {
  await adminAction('delete-registration', { registrationId: regId });
}

export async function syncChannelRegistryFromCurrentData(params: {
  participants: Participant[];
  registrations: RegistrationRecord[];
  preRegistrations: PreRegistrationRecord[];
  edition: string;
}): Promise<{ syncedCount: number; totalChannels: number }> {
  const res = await adminAction<{ ok: boolean; count: number }>('sync-channel-registry', {
    edition: params.edition,
  });
  return { syncedCount: res.count || 0, totalChannels: res.count || 0 };
}

export async function archiveClosedRegistrationsToRegistry(params: {
  registrations: RegistrationRecord[];
  edition: string;
}): Promise<{ archivedCount: number }> {
  if (params.registrations.length === 0) return { archivedCount: 0 };
  await adminAction('archive-closed-registrations', { edition: params.edition });
  return { archivedCount: params.registrations.length };
}

export async function updatePreRegistrationStatus(
  preRegId: string,
  status: PreRegistrationStatus,
): Promise<void> {
  await adminAction('update-pre-registration', {
    preRegistrationId: preRegId,
    status,
  });
}

export async function setPreRegistrationConfirmationAndSyncCount(params: {
  preRegId: string;
  status: PreRegistrationStatus;
  allPreRegistrations: PreRegistrationRecord[];
  config: ChampionshipConfig;
}): Promise<{ confirmedCount: number; autoClosedNow: boolean }> {
  const res = await adminAction<{ ok: boolean; confirmedCount: number }>(
    'set-prereg-status-and-sync',
    {
      preRegistrationId: params.preRegId,
      status: params.status,
    },
  );
  const confirmedCount = res.confirmedCount ?? 0;
  const limitCount = Math.max(0, Number(params.config.preRegistrationLimit) || 0);
  return {
    confirmedCount,
    autoClosedNow: limitCount > 0 && confirmedCount >= limitCount,
  };
}

export async function deletePreRegistration(
  preRegId: string,
  _options?: { allPreRegistrations?: PreRegistrationRecord[]; config?: ChampionshipConfig },
): Promise<void> {
  await adminAction('delete-prereg-and-sync', { preRegistrationId: preRegId });
}

export async function batchUpdateRegistrationAvatars(
  updates: Array<{ id: string; avatarUrl: string; channelHandle?: string; channelUrl?: string }>,
): Promise<number> {
  if (updates.length === 0) return 0;
  await adminAction('update-avatars-batch', { registrationUpdates: updates });
  return updates.length;
}

export async function batchUpdatePreRegistrationAvatars(
  updates: Array<{ id: string; avatarUrl: string; channelHandle?: string; channelUrl?: string }>,
): Promise<number> {
  if (updates.length === 0) return 0;
  await adminAction('update-avatars-batch', { preRegistrationUpdates: updates });
  return updates.length;
}

export async function prepare64SlotsSafely(): Promise<{
  config: ChampionshipConfig;
  syncedRegistryCount: number;
}> {
  const res = await adminAction<{
    ok: boolean;
    config: ChampionshipConfig;
    syncedRegistryCount: number;
  }>('prepare-64-slots-safe', {});
  return {
    config: res.config,
    syncedRegistryCount: Number(res.syncedRegistryCount || 0),
  };
}

export async function batchReviewRegistrations(params: {
  registrationIds: string[];
  decision: 'approved_waiting' | 'approved_auto_group' | 'rejected' | 'pending' | 'delete';
}): Promise<{ affectedCount: number; decision: string }> {
  const res = await adminAction<{ ok: boolean; affectedCount: number; decision: string }>(
    'batch-review-registrations',
    params,
  );
  return {
    affectedCount: Number(res.affectedCount || 0),
    decision: res.decision || params.decision,
  };
}

export async function batchPreRegistrationAction(params: {
  preRegistrationIds: string[];
  action:
    | 'confirm'
    | 'prioritize'
    | 'invite'
    | 'wait'
    | 'archive'
    | 'promote_to_registration'
    | 'delete';
}): Promise<{
  affectedCount: number;
  promotedCount: number;
  skippedDuplicates: number;
  confirmedCount: number;
}> {
  const res = await adminAction<{
    ok: boolean;
    affectedCount: number;
    promotedCount: number;
    skippedDuplicates: number;
    confirmedCount: number;
  }>('batch-prereg-action', params);
  return {
    affectedCount: Number(res.affectedCount || 0),
    promotedCount: Number(res.promotedCount || 0),
    skippedDuplicates: Number(res.skippedDuplicates || 0),
    confirmedCount: Number(res.confirmedCount || 0),
  };
}

