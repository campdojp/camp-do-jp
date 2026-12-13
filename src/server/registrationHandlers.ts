import { FieldValue } from 'firebase-admin/firestore';
import { getAdminDb } from '../lib/firebase-admin.js';
import type {
  ChannelRegistryRecord,
  PreRegistrationStatus,
  RegistrationRecord,
} from '../types/championship.js';
import { getModerationStatusForCaller } from './moderationStore.js';
import {
  type ApiRequest,
  type ApiResponse,
  cleanOptionalUrl,
  handleServerError,
  optionalUserSession,
  readJsonBody,
  requireAdminSession,
  sanitizeId,
  sendJson,
  serializeValue,
} from './serverUtils.js';

function safeStr(val: unknown, maxLen: number): string {
  return typeof val === 'string' ? val.trim().slice(0, maxLen) : String(val ?? '').trim().slice(0, maxLen);
}

export async function handleRegistrationsManage(req: ApiRequest, res: ApiResponse): Promise<void> {
  try {
    const db = getAdminDb();

    if (req.method === 'GET') {
      const admin = await requireAdminSession(req, res);
      if (!admin) return;

      const [regsSnap, preSnap, registrySnap] = await Promise.all([
        db.collection('registrations').orderBy('createdAt', 'desc').limit(300).get(),
        db.collection('preRegistrations').orderBy('createdAt', 'desc').limit(400).get(),
        db.collection('channelRegistry').limit(400).get(),
      ]);

      sendJson(res, 200, {
        registrations: regsSnap.docs.map((d) => serializeValue({ id: d.id, ...d.data() })),
        preRegistrations: preSnap.docs.map((d) => serializeValue({ id: d.id, ...d.data() })),
        channelRegistry: registrySnap.docs.map((d) => serializeValue({ id: d.id, ...d.data() })),
      });
      return;
    }

    if (req.method !== 'POST') {
      sendJson(res, 405, { error: 'Método não permitido.' });
      return;
    }

    const body = await readJsonBody(req);
    const action = typeof body['action'] === 'string' ? body['action'] : '';

    if (action === 'submitRegistration') {
      const userSession = await optionalUserSession(req);
      const deviceId = sanitizeId(body['deviceId'], '');
      const name = safeStr(body['name'], 100);
      const channelUrl = cleanOptionalUrl(body['channelUrl'], 500);
      const channelHandle = safeStr(body['channelHandle'], 100);
      const avatarUrl = cleanOptionalUrl(body['avatarUrl'], 500);
      const contactInfo = safeStr(body['contactInfo'], 120);
      const notes = safeStr(body['notes'], 400);
      const channelKey = sanitizeId(body['channelKey'], 'ch').slice(0, 96);
      const editionTag = safeStr(body['editionTag'] || 'CAMP JP', 60);

      if (!name || !channelUrl) {
        sendJson(res, 400, { error: 'Nome e link do canal são obrigatórios.' });
        return;
      }

      const modStatus = await getModerationStatusForCaller({
        senderDeviceId: deviceId,
        senderUid: userSession?.uid,
        channelName: channelHandle || name,
      });
      if (modStatus.banned && modStatus.banRecord) {
        sendJson(res, 403, {
          error: `Você está banido de enviar inscrições. Motivo: ${modStatus.banRecord.reason}`,
        });
        return;
      }

      const regId = `reg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
      const batch = db.batch();
      batch.set(db.collection('registrations').doc(regId), {
        name,
        channelUrl,
        channelHandle,
        ...(avatarUrl ? { avatarUrl } : {}),
        contactInfo,
        notes,
        status: 'pending',
        assignedGroupId: '',
        assignedParticipantId: '',
        reviewedBy: '',
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });

      if (channelKey) {
        const regRef = db.collection('channelRegistry').doc(channelKey);
        const existingReg = await regRef.get();
        if (existingReg.exists) {
          const prev = existingReg.data() as Partial<ChannelRegistryRecord>;
          const editions = Array.from(new Set([...(prev.editions || []), editionTag])).slice(0, 30);
          batch.set(
            regRef,
            {
              editorName: name,
              ...(avatarUrl ? { avatarUrl } : {}),
              editions,
              registeredCount: Math.min(1000, (prev.registeredCount || 0) + 1),
              updatedAt: FieldValue.serverTimestamp(),
            },
            { merge: true },
          );
        } else {
          batch.set(regRef, {
            channelKey,
            channelUrl,
            channelHandle,
            editorName: name,
            avatarUrl,
            editions: [editionTag],
            hasCompeted: false,
            registeredCount: 1,
            firstRegisteredAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          });
        }
      }

      await batch.commit();
      sendJson(res, 200, { ok: true, id: regId, savedAt: new Date().toISOString() });
      return;
    }

    if (action === 'submitPreRegistration') {
      const userSession = await optionalUserSession(req);
      const deviceId = sanitizeId(body['deviceId'], '');
      const name = safeStr(body['name'], 100);
      const channelUrl = cleanOptionalUrl(body['channelUrl'], 500);
      const channelHandle = safeStr(body['channelHandle'], 100);
      const avatarUrl = cleanOptionalUrl(body['avatarUrl'], 500);
      const notes = safeStr(body['notes'], 400);
      const editionTag = safeStr(body['editionTag'] || 'Edição de Ano Novo', 60);
      const firstTimePriority = Boolean(body['firstTimePriority']);

      if (!name || !channelUrl) {
        sendJson(res, 400, { error: 'Nome e link do canal são obrigatórios.' });
        return;
      }

      const modStatus = await getModerationStatusForCaller({
        senderDeviceId: deviceId,
        senderUid: userSession?.uid,
        channelName: channelHandle || name,
      });
      if (modStatus.banned && modStatus.banRecord) {
        sendJson(res, 403, {
          error: `Você está banido de enviar pré-inscrições. Motivo: ${modStatus.banRecord.reason}`,
        });
        return;
      }

      const preId = `pre_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
      await db.runTransaction(async (tx) => {
        const cfgRef = db.collection('championshipConfig').doc('main');
        const cfgSnap = await tx.get(cfgRef);
        const cfg = cfgSnap.exists ? (cfgSnap.data() as Record<string, unknown>) : {};
        const currentCount = Number(cfg['preRegistrationCount'] || 0);
        const limit = Number(cfg['preRegistrationLimit'] || 0);
        if (limit > 0 && currentCount >= limit) {
          throw new Error('As vagas de pré-inscrição foram preenchidas.');
        }

        tx.set(db.collection('preRegistrations').doc(preId), {
          name,
          channelUrl,
          channelHandle,
          avatarUrl,
          notes,
          firstTimePriority,
          editionTag,
          status: 'waiting',
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });

        if (cfgSnap.exists) {
          tx.set(
            cfgRef,
            {
              preRegistrationCount: currentCount + 1,
              updatedAt: FieldValue.serverTimestamp(),
            },
            { merge: true },
          );
        }
      });

      sendJson(res, 200, { ok: true, id: preId, savedAt: new Date().toISOString() });
      return;
    }

    // Admin-only actions
    const admin = await requireAdminSession(req, res);
    if (!admin) return;

    switch (action) {
      case 'updateRegistration': {
        const regId = sanitizeId(body['id'], '');
        if (!regId) {
          sendJson(res, 400, { error: 'ID da inscrição inválido.' });
          return;
        }
        const patch = (body['patch'] || {}) as Partial<RegistrationRecord>;
        await db.collection('registrations').doc(regId).set(
          {
            ...(patch.status ? { status: patch.status } : {}),
            ...(patch.assignedGroupId !== undefined ? { assignedGroupId: safeStr(patch.assignedGroupId, 32) } : {}),
            ...(patch.assignedParticipantId !== undefined
              ? { assignedParticipantId: safeStr(patch.assignedParticipantId, 64) }
              : {}),
            reviewedBy: safeStr(patch.reviewedBy || admin.email, 200),
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true },
        );
        sendJson(res, 200, { ok: true });
        return;
      }

      case 'deleteRegistration': {
        const regId = sanitizeId(body['id'], '');
        if (!regId) {
          sendJson(res, 400, { error: 'ID inválido.' });
          return;
        }
        await db.collection('registrations').doc(regId).delete();
        sendJson(res, 200, { ok: true });
        return;
      }

      case 'updatePreRegistrationStatus': {
        const preId = sanitizeId(body['id'], '');
        const status = body['status'] as PreRegistrationStatus;
        if (!preId || !['waiting', 'prioritized', 'confirmed', 'invited', 'archived'].includes(status)) {
          sendJson(res, 400, { error: 'Dados de pré-inscrição inválidos.' });
          return;
        }
        await db.collection('preRegistrations').doc(preId).set(
          {
            status,
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true },
        );
        sendJson(res, 200, { ok: true });
        return;
      }

      case 'deletePreRegistration': {
        const preId = sanitizeId(body['id'], '');
        if (!preId) {
          sendJson(res, 400, { error: 'ID inválido.' });
          return;
        }
        await db.collection('preRegistrations').doc(preId).delete();
        sendJson(res, 200, { ok: true });
        return;
      }

      case 'batchUpdateRegistrationAvatars': {
        const updates = Array.isArray(body['updates'])
          ? (body['updates'] as Array<{ id: string; avatarUrl: string; channelHandle?: string; channelUrl?: string }>)
          : [];
        const collectionName = body['collection'] === 'preRegistrations' ? 'preRegistrations' : 'registrations';
        const batch = db.batch();
        let count = 0;
        for (const u of updates) {
          const cleanId = sanitizeId(u.id, '');
          const cleanAvatar = cleanOptionalUrl(u.avatarUrl);
          if (!cleanId || !cleanAvatar) continue;
          batch.set(
            db.collection(collectionName).doc(cleanId),
            {
              avatarUrl: cleanAvatar,
              ...(u.channelHandle ? { channelHandle: safeStr(u.channelHandle, 100) } : {}),
              ...(u.channelUrl ? { channelUrl: cleanOptionalUrl(u.channelUrl) } : {}),
              updatedAt: FieldValue.serverTimestamp(),
            },
            { merge: true },
          );
          count += 1;
        }
        await batch.commit();
        sendJson(res, 200, { ok: true, count });
        return;
      }

      case 'upsertChannelRegistry': {
        const channelKey = sanitizeId(body['channelKey'], '');
        if (!channelKey) {
          sendJson(res, 400, { error: 'channelKey inválido.' });
          return;
        }
        const record = (body['record'] || {}) as Partial<ChannelRegistryRecord>;
        await db.collection('channelRegistry').doc(channelKey).set(
          {
            ...record,
            channelKey,
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true },
        );
        sendJson(res, 200, { ok: true });
        return;
      }

      default:
        sendJson(res, 400, { error: `Ação desconhecida: ${action}` });
    }
  } catch (err) {
    handleServerError(res, err, 'Erro no endpoint /api/registrations/manage');
  }
}
