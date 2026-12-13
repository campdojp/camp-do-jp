import { FieldValue } from 'firebase-admin/firestore';
import { getAdminDb } from '../lib/firebase-admin.js';
import type {
  ChatBanRecord,
  ChatMuteRecord,
  ChatRole,
  ChatUserRoleAssignment,
  ModerationStatusSummary,
} from '../types/championship.js';
import { normalizeTargetKey, sanitizeId } from './serverUtils.js';

export function buildCandidateTargetKeys(params: {
  senderDeviceId?: string;
  senderUid?: string;
  channelName?: string;
}): string[] {
  const keys = new Set<string>();
  if (params.senderUid) {
    const k = normalizeTargetKey(`uid:${params.senderUid}`);
    if (k) keys.add(k);
    const raw = normalizeTargetKey(params.senderUid);
    if (raw) keys.add(raw);
  }
  if (params.senderDeviceId) {
    const k = normalizeTargetKey(`dev:${params.senderDeviceId}`);
    if (k) keys.add(k);
    const raw = normalizeTargetKey(params.senderDeviceId);
    if (raw) keys.add(raw);
  }
  if (params.channelName) {
    const k = normalizeTargetKey(`ch:${params.channelName}`);
    if (k) keys.add(k);
    const raw = normalizeTargetKey(params.channelName);
    if (raw) keys.add(raw);
  }
  return Array.from(keys);
}

function isRecordActive(rec: { active?: boolean; permanent?: boolean; expiresAtMs?: number }, nowMs: number): boolean {
  if (!rec.active) return false;
  if (rec.permanent) return true;
  if (!rec.expiresAtMs || rec.expiresAtMs <= 0) return false;
  return rec.expiresAtMs > nowMs;
}

export async function getModerationStatusForCaller(params: {
  senderDeviceId?: string;
  senderUid?: string;
  channelName?: string;
}): Promise<ModerationStatusSummary> {
  const keys = buildCandidateTargetKeys(params);
  if (keys.length === 0) {
    return { muted: false, muteRecord: null, banned: false, banRecord: null };
  }

  const db = getAdminDb();
  const nowMs = Date.now();
  const keySet = new Set(keys);

  const [mutesSnap, bansSnap] = await Promise.all([
    db.collection('chatMutes').where('active', '==', true).limit(200).get(),
    db.collection('chatBans').where('active', '==', true).limit(200).get(),
  ]);

  let activeMute: ChatMuteRecord | null = null;
  for (const d of mutesSnap.docs) {
    const data = { id: d.id, ...(d.data() as Omit<ChatMuteRecord, 'id'>) };
    if (isRecordActive(data, nowMs) && keySet.has(normalizeTargetKey(data.targetKey))) {
      activeMute = data;
      break;
    }
  }

  let activeBan: ChatBanRecord | null = null;
  for (const d of bansSnap.docs) {
    const data = { id: d.id, ...(d.data() as Omit<ChatBanRecord, 'id'>) };
    if (isRecordActive(data, nowMs) && keySet.has(normalizeTargetKey(data.targetKey))) {
      activeBan = data;
      break;
    }
  }

  return {
    muted: Boolean(activeMute),
    muteRecord: activeMute,
    banned: Boolean(activeBan),
    banRecord: activeBan,
  };
}

export async function listChatRolesAndAssignments(): Promise<{
  roles: ChatRole[];
  userRoles: ChatUserRoleAssignment[];
}> {
  const db = getAdminDb();
  const [rolesSnap, userRolesSnap] = await Promise.all([
    db.collection('chatRoles').limit(100).get(),
    db.collection('chatUserRoles').limit(500).get(),
  ]);

  const roles: ChatRole[] = rolesSnap.docs
    .map((d) => ({ id: d.id, ...(d.data() as Omit<ChatRole, 'id'>) }))
    .sort((a, b) => (a.displayOrder ?? 100) - (b.displayOrder ?? 100) || a.name.localeCompare(b.name));

  const userRoles: ChatUserRoleAssignment[] = userRolesSnap.docs.map((d) => ({
    id: d.id,
    ...(d.data() as Omit<ChatUserRoleAssignment, 'id'>),
  }));

  return { roles, userRoles };
}

export async function listModerationRecords(): Promise<{
  mutes: ChatMuteRecord[];
  bans: ChatBanRecord[];
}> {
  const db = getAdminDb();
  const nowMs = Date.now();
  const [mutesSnap, bansSnap] = await Promise.all([
    db.collection('chatMutes').limit(300).get(),
    db.collection('chatBans').limit(300).get(),
  ]);

  const mutes: ChatMuteRecord[] = mutesSnap.docs
    .map((d) => ({ id: d.id, ...(d.data() as Omit<ChatMuteRecord, 'id'>) }))
    .filter((m) => isRecordActive(m, nowMs))
    .sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));

  const bans: ChatBanRecord[] = bansSnap.docs
    .map((d) => ({ id: d.id, ...(d.data() as Omit<ChatBanRecord, 'id'>) }))
    .filter((b) => isRecordActive(b, nowMs))
    .sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));

  return { mutes, bans };
}

export async function applyMuteRecord(params: {
  targetKey: string;
  targetLabel: string;
  reason: string;
  permanent: boolean;
  durationMinutes: number;
  moderatorUid: string;
  moderatorEmail: string;
}): Promise<ChatMuteRecord> {
  const cleanKey = normalizeTargetKey(params.targetKey);
  if (!cleanKey) {
    throw new Error('Identificador do usuário para silenciamento é inválido.');
  }
  const db = getAdminDb();
  const nowMs = Date.now();
  const durationMinutes = params.permanent
    ? 0
    : Math.max(1, Math.min(525600, Math.floor(params.durationMinutes || 15)));
  const expiresAtMs = params.permanent ? 0 : nowMs + durationMinutes * 60_000;
  const docId = sanitizeId(`mute_${cleanKey}`, 'mute');

  const record: ChatMuteRecord = {
    id: docId,
    targetKey: cleanKey,
    targetLabel: (params.targetLabel || cleanKey).trim().slice(0, 100),
    reason: (params.reason || 'Violação das regras do chat').trim().slice(0, 300),
    permanent: Boolean(params.permanent),
    durationMinutes,
    expiresAtMs,
    moderatorUid: params.moderatorUid,
    moderatorEmail: params.moderatorEmail,
    createdAtMs: nowMs,
    active: true,
  };

  await db.collection('chatMutes').doc(docId).set({
    ...record,
    updatedAt: FieldValue.serverTimestamp(),
  });
  return record;
}

export async function removeMuteRecord(params: { id?: string; targetKey?: string }): Promise<void> {
  const db = getAdminDb();
  if (params.id) {
    await db.collection('chatMutes').doc(sanitizeId(params.id)).set(
      { active: false, updatedAt: FieldValue.serverTimestamp() },
      { merge: true },
    );
    return;
  }
  const cleanKey = normalizeTargetKey(params.targetKey);
  if (!cleanKey) throw new Error('Informe o usuário ou ID do silenciamento.');
  const snap = await db.collection('chatMutes').where('targetKey', '==', cleanKey).get();
  const batch = db.batch();
  for (const d of snap.docs) {
    batch.set(d.ref, { active: false, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  }
  await batch.commit();
}

export async function applyBanRecord(params: {
  targetKey: string;
  targetLabel: string;
  reason: string;
  permanent: boolean;
  durationMinutes: number;
  moderatorUid: string;
  moderatorEmail: string;
}): Promise<ChatBanRecord> {
  const cleanKey = normalizeTargetKey(params.targetKey);
  if (!cleanKey) {
    throw new Error('Identificador do usuário para banimento é inválido.');
  }
  const db = getAdminDb();
  const nowMs = Date.now();
  const durationMinutes = params.permanent
    ? 0
    : Math.max(1, Math.min(5256000, Math.floor(params.durationMinutes || 1440)));
  const expiresAtMs = params.permanent ? 0 : nowMs + durationMinutes * 60_000;
  const docId = sanitizeId(`ban_${cleanKey}`, 'ban');

  const record: ChatBanRecord = {
    id: docId,
    targetKey: cleanKey,
    targetLabel: (params.targetLabel || cleanKey).trim().slice(0, 100),
    reason: (params.reason || 'Banimento aplicado pela organização').trim().slice(0, 300),
    permanent: Boolean(params.permanent),
    durationMinutes,
    expiresAtMs,
    moderatorUid: params.moderatorUid,
    moderatorEmail: params.moderatorEmail,
    createdAtMs: nowMs,
    active: true,
  };

  await db.collection('chatBans').doc(docId).set({
    ...record,
    updatedAt: FieldValue.serverTimestamp(),
  });
  return record;
}

export async function removeBanRecord(params: { id?: string; targetKey?: string }): Promise<void> {
  const db = getAdminDb();
  if (params.id) {
    await db.collection('chatBans').doc(sanitizeId(params.id)).set(
      { active: false, updatedAt: FieldValue.serverTimestamp() },
      { merge: true },
    );
    return;
  }
  const cleanKey = normalizeTargetKey(params.targetKey);
  if (!cleanKey) throw new Error('Informe o usuário ou ID do banimento.');
  const snap = await db.collection('chatBans').where('targetKey', '==', cleanKey).get();
  const batch = db.batch();
  for (const d of snap.docs) {
    batch.set(d.ref, { active: false, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  }
  await batch.commit();
}

function sanitizeHexColor(raw: unknown): string {
  if (typeof raw === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw.trim())) {
    return raw.trim().toLowerCase();
  }
  return '#f59e0b';
}

export async function upsertChatRole(params: {
  id?: string;
  name: string;
  color: string;
  displayOrder: number;
  createdBy: string;
}): Promise<ChatRole> {
  const cleanName = params.name.trim().slice(0, 32);
  if (cleanName.length < 2) {
    throw new Error('O nome do cargo deve ter pelo menos 2 caracteres.');
  }
  if (cleanName.toLowerCase() === 'organizador') {
    throw new Error('O nome "Organizador" é reservado ao cargo oficial administrativo.');
  }
  const db = getAdminDb();
  const nowMs = Date.now();
  const roleId = params.id ? sanitizeId(params.id, 'role') : sanitizeId(`role_${nowMs.toString(36)}_${Math.random().toString(36).slice(2, 6)}`, 'role');
  const existing = await db.collection('chatRoles').doc(roleId).get();
  const existingData = existing.exists ? (existing.data() as Partial<ChatRole>) : null;

  const role: ChatRole = {
    id: roleId,
    name: cleanName,
    color: sanitizeHexColor(params.color),
    displayOrder: Math.max(1, Math.min(999, Math.floor(Number(params.displayOrder) || 10))),
    createdAtMs: existingData?.createdAtMs || nowMs,
    updatedAtMs: nowMs,
    createdBy: existingData?.createdBy || params.createdBy,
  };

  await db.collection('chatRoles').doc(roleId).set({
    ...role,
    updatedAt: FieldValue.serverTimestamp(),
  });

  return role;
}

export async function deleteChatRole(roleId: string): Promise<void> {
  const cleanId = sanitizeId(roleId);
  const db = getAdminDb();
  await db.collection('chatRoles').doc(cleanId).delete();

  // Remove role from any user assignments
  const snap = await db.collection('chatUserRoles').where('roleIds', 'array-contains', cleanId).get();
  if (!snap.empty) {
    const batch = db.batch();
    for (const d of snap.docs) {
      const prev = (d.data()?.roleIds as string[]) || [];
      batch.set(
        d.ref,
        {
          roleIds: prev.filter((id) => id !== cleanId),
          updatedAtMs: Date.now(),
        },
        { merge: true },
      );
    }
    await batch.commit();
  }
}

export async function setUserChatRoles(params: {
  targetKey: string;
  targetLabel: string;
  roleIds: string[];
  updatedBy: string;
}): Promise<ChatUserRoleAssignment> {
  const cleanKey = normalizeTargetKey(params.targetKey);
  if (!cleanKey) {
    throw new Error('Identificador de usuário inválido para atribuir cargos.');
  }
  const db = getAdminDb();
  const uniqueRoleIds = Array.from(
    new Set(
      (Array.isArray(params.roleIds) ? params.roleIds : [])
        .map((id) => (typeof id === 'string' ? sanitizeId(id, '') : ''))
        .filter(Boolean),
    ),
  ).slice(0, 12);

  const docId = sanitizeId(`ur_${cleanKey}`, 'ur');
  const assignment: ChatUserRoleAssignment = {
    id: docId,
    targetKey: cleanKey,
    targetLabel: (params.targetLabel || cleanKey).trim().slice(0, 100),
    roleIds: uniqueRoleIds,
    updatedAtMs: Date.now(),
    updatedBy: params.updatedBy,
  };

  await db.collection('chatUserRoles').doc(docId).set({
    ...assignment,
    updatedAt: FieldValue.serverTimestamp(),
  });
  return assignment;
}
