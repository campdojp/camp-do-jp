import { FieldValue } from 'firebase-admin/firestore';
import { getAdminDb } from '../lib/firebase-admin.js';
import type { LiveChatMessage } from '../types/championship.js';
import {
  applyBanRecord,
  applyMuteRecord,
  deleteChatRole,
  getModerationStatusForCaller,
  listChatRolesAndAssignments,
  listModerationRecords,
  removeBanRecord,
  removeMuteRecord,
  setUserChatRoles,
  upsertChatRole,
} from './moderationStore.js';
import {
  type ApiRequest,
  type ApiResponse,
  cleanOptionalUrl,
  handleServerError,
  normalizeTargetKey,
  optionalUserSession,
  readJsonBody,
  requireAdminSession,
  sanitizeId,
  sendJson,
  serializeValue,
} from './serverUtils.js';

function formatRemainingDuration(expiresAtMs: number): string {
  const diffMs = Math.max(0, expiresAtMs - Date.now());
  const mins = Math.ceil(diffMs / 60_000);
  if (mins < 60) return `${mins} min`;
  const hours = Math.ceil(mins / 60);
  if (hours < 48) return `${hours}h`;
  const days = Math.ceil(hours / 24);
  return `${days} dia(s)`;
}

export async function handleCommunityChat(req: ApiRequest, res: ApiResponse): Promise<void> {
  try {
    const db = getAdminDb();

    if (req.method === 'GET') {
      const url = new URL(req.url || '/', 'http://localhost');
      const senderDeviceId = sanitizeId(url.searchParams.get('deviceId') || '', '');
      const channelName = (url.searchParams.get('channelName') || '').trim().slice(0, 50);
      const userSession = await optionalUserSession(req);

      const [cfgSnap, msgsSnap, rolesData, modStatus] = await Promise.all([
        db.collection('championshipConfig').doc('main').get(),
        db.collection('liveChatMessages').orderBy('createdAt', 'desc').limit(80).get(),
        listChatRolesAndAssignments(),
        getModerationStatusForCaller({
          senderDeviceId,
          senderUid: userSession?.uid,
          channelName,
        }),
      ]);

      const cfgData = cfgSnap.exists ? (cfgSnap.data() as Record<string, unknown>) : {};
      const messages = msgsSnap.docs
        .map((d) => serializeValue({ id: d.id, ...d.data() }) as LiveChatMessage)
        .reverse();

      sendJson(res, 200, {
        messages,
        chatConfig: {
          liveChatEnabled: cfgData['liveChatEnabled'] !== false,
          liveChatLocked: Boolean(cfgData['liveChatLocked']),
          liveChatSlowModeSeconds: Math.max(
            0,
            Math.min(300, Number(cfgData['liveChatSlowModeSeconds'] ?? 10)),
          ),
        },
        roles: rolesData.roles,
        userRoles: rolesData.userRoles,
        moderation: modStatus,
      });
      return;
    }

    if (req.method === 'POST') {
      const body = await readJsonBody(req);
      const userSession = await optionalUserSession(req);
      const isAdmin = Boolean(userSession?.isAdmin);

      const channelName =
        typeof body['channelName'] === 'string' ? body['channelName'].trim().slice(0, 50) : '';
      if (channelName.length < 2) {
        sendJson(res, 400, {
          error: 'Informe o nome do seu canal (mínimo 2 caracteres) para falar no chat.',
        });
        return;
      }

      const message =
        typeof body['message'] === 'string' ? body['message'].trim().slice(0, 280) : '';
      if (!message) {
        sendJson(res, 400, { error: 'Escreva uma mensagem antes de enviar.' });
        return;
      }

      const senderDeviceId = sanitizeId(body['senderDeviceId'], 'dev').slice(0, 64);
      const channelKey = normalizeTargetKey(`ch:${channelName}`);
      const clientMessageId = sanitizeId(body['clientMessageId'], '').slice(0, 64);

      if (!isAdmin) {
        const [cfgSnap, modStatus] = await Promise.all([
          db.collection('championshipConfig').doc('main').get(),
          getModerationStatusForCaller({
            senderDeviceId,
            senderUid: userSession?.uid,
            channelName,
          }),
        ]);

        const cfgData = cfgSnap.exists ? (cfgSnap.data() as Record<string, unknown>) : {};
        if (cfgData['liveChatEnabled'] === false) {
          sendJson(res, 403, { error: 'O chat ao vivo está desativado no momento pela organização.' });
          return;
        }
        if (cfgData['liveChatLocked'] === true) {
          sendJson(res, 403, {
            error: 'O chat está travado em modo somente leitura pelo organizador.',
          });
          return;
        }
        if (modStatus.banned && modStatus.banRecord) {
          const expiryLabel = modStatus.banRecord.permanent
            ? 'Permanente'
            : `Expira em ${formatRemainingDuration(modStatus.banRecord.expiresAtMs)}`;
          sendJson(res, 403, {
            error: `Você está banido (${expiryLabel}). Motivo: ${modStatus.banRecord.reason}`,
            code: 'USER_BANNED',
            banRecord: modStatus.banRecord,
          });
          return;
        }
        if (modStatus.muted && modStatus.muteRecord) {
          const expiryLabel = modStatus.muteRecord.permanent
            ? 'Permanente'
            : `Restam ${formatRemainingDuration(modStatus.muteRecord.expiresAtMs)}`;
          sendJson(res, 403, {
            error: `Você está silenciado no chat (${expiryLabel}). Motivo: ${modStatus.muteRecord.reason}`,
            code: 'USER_MUTED',
            muteRecord: modStatus.muteRecord,
          });
          return;
        }

        // Server-side slow mode + duplicate check
        const slowModeSeconds = Math.max(
          0,
          Math.min(300, Number(cfgData['liveChatSlowModeSeconds'] ?? 10)),
        );
        const recentSnap = await db
          .collection('liveChatMessages')
          .orderBy('createdAt', 'desc')
          .limit(20)
          .get();
        const nowMs = Date.now();
        for (const d of recentSnap.docs) {
          const prev = d.data() as Partial<LiveChatMessage> & { createdAtMs?: number };
          if (prev.senderDeviceId === senderDeviceId || (userSession?.uid && prev.senderUid === userSession.uid)) {
            const prevMs =
              typeof prev.createdAtMs === 'number' && prev.createdAtMs > 0
                ? prev.createdAtMs
                : 0;
            if (prevMs > 0) {
              const elapsedSec = (nowMs - prevMs) / 1000;
              if (prev.message === message && elapsedSec < 5) {
                sendJson(res, 200, { ok: true, id: d.id, deduplicated: true });
                return;
              }
              if (slowModeSeconds > 0 && elapsedSec < slowModeSeconds) {
                const waitSec = Math.ceil(slowModeSeconds - elapsedSec);
                sendJson(res, 429, {
                  error: `Modo lento ativo: aguarde ${waitSec}s para enviar outra mensagem.`,
                });
                return;
              }
            }
            break;
          }
        }
      }

      const msgId = clientMessageId
        ? sanitizeId(clientMessageId, 'msg')
        : `msg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

      const existingDoc = await db.collection('liveChatMessages').doc(msgId).get();
      if (existingDoc.exists) {
        sendJson(res, 200, { ok: true, id: msgId, deduplicated: true });
        return;
      }

      const cleanChannelUrl = cleanOptionalUrl(body['channelUrl']);
      const cleanAvatarUrl = cleanOptionalUrl(body['avatarUrl']);
      const nowMs = Date.now();

      const payload: Record<string, unknown> = {
        channelName,
        channelKey,
        ...(cleanChannelUrl ? { channelUrl: cleanChannelUrl } : {}),
        ...(cleanAvatarUrl ? { avatarUrl: cleanAvatarUrl } : {}),
        message,
        senderDeviceId,
        ...(userSession?.uid ? { senderUid: userSession.uid } : {}),
        isAdminBadge: isAdmin,
        createdAtMs: nowMs,
        createdAt: FieldValue.serverTimestamp(),
      };

      await db.collection('liveChatMessages').doc(msgId).set(payload);
      sendJson(res, 200, {
        ok: true,
        id: msgId,
        createdAtMs: nowMs,
        isAdminBadge: isAdmin,
      });
      return;
    }

    if (req.method === 'DELETE') {
      const admin = await requireAdminSession(req, res);
      if (!admin) return;

      const body = await readJsonBody(req);
      const url = new URL(req.url || '/', 'http://localhost');
      const action = typeof body['action'] === 'string' ? body['action'] : url.searchParams.get('action') || '';

      if (action === 'clearAll') {
        const snap = await db.collection('liveChatMessages').limit(400).get();
        if (snap.empty) {
          sendJson(res, 200, { ok: true, deletedCount: 0 });
          return;
        }
        const batch = db.batch();
        for (const d of snap.docs) {
          batch.delete(d.ref);
        }
        await batch.commit();
        sendJson(res, 200, { ok: true, deletedCount: snap.size });
        return;
      }

      const messageId = sanitizeId(body['messageId'] || url.searchParams.get('id') || '', '');
      if (!messageId) {
        sendJson(res, 400, { error: 'ID da mensagem inválido.' });
        return;
      }
      await db.collection('liveChatMessages').doc(messageId).delete();
      sendJson(res, 200, { ok: true, id: messageId });
      return;
    }

    sendJson(res, 405, { error: 'Método não permitido.' });
  } catch (err) {
    handleServerError(res, err, 'Erro no endpoint /api/community/chat');
  }
}

export async function handleCommunityModeration(req: ApiRequest, res: ApiResponse): Promise<void> {
  try {
    const db = getAdminDb();

    if (req.method === 'GET') {
      const userSession = await optionalUserSession(req);
      const { roles, userRoles } = await listChatRolesAndAssignments();

      if (!userSession?.isAdmin) {
        sendJson(res, 200, { roles, userRoles });
        return;
      }

      const [{ mutes, bans }, msgsSnap, regsSnap, partsSnap] = await Promise.all([
        listModerationRecords(),
        db.collection('liveChatMessages').orderBy('createdAt', 'desc').limit(120).get(),
        db.collection('registrations').limit(150).get(),
        db.collection('participants').limit(150).get(),
      ]);

      const knownMap = new Map<
        string,
        {
          targetKey: string;
          label: string;
          source: string;
          deviceId?: string;
          uid?: string;
          channelName?: string;
        }
      >();

      for (const d of msgsSnap.docs) {
        const m = d.data() as Partial<LiveChatMessage>;
        const label = (m.channelName || '').trim();
        if (!label) continue;
        const devKey = m.senderDeviceId ? normalizeTargetKey(`dev:${m.senderDeviceId}`) : '';
        const chKey = normalizeTargetKey(`ch:${label}`);
        const key = devKey || chKey;
        if (key && !knownMap.has(key)) {
          knownMap.set(key, {
            targetKey: key,
            label,
            source: 'Chat ao Vivo',
            deviceId: m.senderDeviceId,
            uid: m.senderUid,
            channelName: label,
          });
        }
      }

      for (const d of partsSnap.docs) {
        const p = d.data() as { name?: string; channelName?: string; isDemo?: boolean };
        if (p.isDemo) continue;
        const label = (p.channelName || p.name || '').trim();
        const key = normalizeTargetKey(`ch:${label}`);
        if (label && key && !knownMap.has(key)) {
          knownMap.set(key, {
            targetKey: key,
            label,
            source: 'Participante',
            channelName: label,
          });
        }
      }

      for (const d of regsSnap.docs) {
        const r = d.data() as { name?: string; channelHandle?: string };
        const label = (r.channelHandle || r.name || '').trim();
        const key = normalizeTargetKey(`ch:${label}`);
        if (label && key && !knownMap.has(key)) {
          knownMap.set(key, {
            targetKey: key,
            label,
            source: 'Inscrição',
            channelName: label,
          });
        }
      }

      sendJson(res, 200, {
        roles,
        userRoles,
        mutes,
        bans,
        knownUsers: Array.from(knownMap.values()),
      });
      return;
    }

    if (req.method !== 'POST') {
      sendJson(res, 405, { error: 'Método não permitido.' });
      return;
    }

    const body = await readJsonBody(req);
    const action = typeof body['action'] === 'string' ? body['action'] : '';

    // Public action: like announcement
    if (action === 'likeAnnouncement') {
      const announcementId = sanitizeId(body['announcementId'], '');
      const visitorId = sanitizeId(body['visitorId'], '');
      if (!announcementId || visitorId.length < 8) {
        sendJson(res, 400, { error: 'Anúncio ou visitante inválido.' });
        return;
      }

      const likeId = `${announcementId}_${visitorId}`;
      const likeRef = db.collection('liveAnnouncementLikes').doc(likeId);
      const annRef = db.collection('liveAnnouncements').doc(announcementId);

      const status = await db.runTransaction(async (tx) => {
        const [likeSnap, annSnap] = await Promise.all([tx.get(likeRef), tx.get(annRef)]);
        if (!annSnap.exists) {
          throw new Error('Anúncio não encontrado.');
        }
        if (likeSnap.exists) {
          return 'already_liked' as const;
        }
        tx.set(likeRef, {
          announcementId,
          visitorId,
          likedAt: FieldValue.serverTimestamp(),
        });
        tx.update(annRef, {
          likesCount: FieldValue.increment(1),
          lastLikerId: visitorId,
          updatedAt: FieldValue.serverTimestamp(),
        });
        return 'liked' as const;
      });

      sendJson(res, 200, { ok: true, status });
      return;
    }

    // All remaining actions require verified admin!
    const admin = await requireAdminSession(req, res);
    if (!admin) return;

    switch (action) {
      case 'createAnnouncement': {
        const title = typeof body['title'] === 'string' ? body['title'].trim().slice(0, 120) : '';
        if (!title) {
          sendJson(res, 400, { error: 'Informe o título do anúncio ao vivo.' });
          return;
        }
        const annId = `ann_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
        await db.collection('liveAnnouncements').doc(annId).set({
          badge: (typeof body['badge'] === 'string' ? body['badge'].trim().slice(0, 40) : '') || 'Ao Vivo',
          title,
          message: typeof body['message'] === 'string' ? body['message'].trim().slice(0, 600) : '',
          ctaLabel: typeof body['ctaLabel'] === 'string' ? body['ctaLabel'].trim().slice(0, 40) : '',
          ctaRoute: typeof body['ctaRoute'] === 'string' ? body['ctaRoute'].trim().slice(0, 80) : '',
          pinned: Boolean(body['pinned']),
          likesCount: 0,
          authorName:
            (typeof body['authorName'] === 'string' ? body['authorName'].trim().slice(0, 80) : '') ||
            'JP Edits (@JPEdits00)',
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
        sendJson(res, 200, { ok: true, id: annId });
        return;
      }

      case 'togglePinAnnouncement': {
        const annId = sanitizeId(body['announcementId'], '');
        if (!annId) {
          sendJson(res, 400, { error: 'ID do anúncio inválido.' });
          return;
        }
        await db.collection('liveAnnouncements').doc(annId).set(
          {
            pinned: Boolean(body['pinned']),
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true },
        );
        sendJson(res, 200, { ok: true });
        return;
      }

      case 'deleteAnnouncement': {
        const annId = sanitizeId(body['announcementId'], '');
        if (!annId) {
          sendJson(res, 400, { error: 'ID do anúncio inválido.' });
          return;
        }
        await db.collection('liveAnnouncements').doc(annId).delete();
        sendJson(res, 200, { ok: true });
        return;
      }

      case 'muteUser': {
        const record = await applyMuteRecord({
          targetKey: String(body['targetKey'] || ''),
          targetLabel: String(body['targetLabel'] || ''),
          reason: String(body['reason'] || ''),
          permanent: Boolean(body['permanent']),
          durationMinutes: Number(body['durationMinutes'] || 15),
          moderatorUid: admin.uid,
          moderatorEmail: admin.email,
        });
        sendJson(res, 200, { ok: true, mute: record });
        return;
      }

      case 'unmuteUser': {
        await removeMuteRecord({
          id: typeof body['id'] === 'string' ? body['id'] : undefined,
          targetKey: typeof body['targetKey'] === 'string' ? body['targetKey'] : undefined,
        });
        sendJson(res, 200, { ok: true });
        return;
      }

      case 'banUser': {
        const record = await applyBanRecord({
          targetKey: String(body['targetKey'] || ''),
          targetLabel: String(body['targetLabel'] || ''),
          reason: String(body['reason'] || ''),
          permanent: Boolean(body['permanent']),
          durationMinutes: Number(body['durationMinutes'] || 1440),
          moderatorUid: admin.uid,
          moderatorEmail: admin.email,
        });
        sendJson(res, 200, { ok: true, ban: record });
        return;
      }

      case 'unbanUser': {
        await removeBanRecord({
          id: typeof body['id'] === 'string' ? body['id'] : undefined,
          targetKey: typeof body['targetKey'] === 'string' ? body['targetKey'] : undefined,
        });
        sendJson(res, 200, { ok: true });
        return;
      }

      case 'upsertRole': {
        const role = await upsertChatRole({
          id: typeof body['id'] === 'string' ? body['id'] : undefined,
          name: String(body['name'] || ''),
          color: String(body['color'] || '#f59e0b'),
          displayOrder: Number(body['displayOrder'] ?? 10),
          createdBy: admin.email,
        });
        sendJson(res, 200, { ok: true, role });
        return;
      }

      case 'deleteRole': {
        const roleId = sanitizeId(body['roleId'], '');
        if (!roleId) {
          sendJson(res, 400, { error: 'ID do cargo inválido.' });
          return;
        }
        await deleteChatRole(roleId);
        sendJson(res, 200, { ok: true });
        return;
      }

      case 'setUserRoles': {
        const assignment = await setUserChatRoles({
          targetKey: String(body['targetKey'] || ''),
          targetLabel: String(body['targetLabel'] || ''),
          roleIds: Array.isArray(body['roleIds']) ? (body['roleIds'] as string[]) : [],
          updatedBy: admin.email,
        });
        sendJson(res, 200, { ok: true, assignment });
        return;
      }

      default:
        sendJson(res, 400, { error: `Ação desconhecida: ${action}` });
    }
  } catch (err) {
    handleServerError(res, err, 'Erro no endpoint /api/community/moderation');
  }
}
