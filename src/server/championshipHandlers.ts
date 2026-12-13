import { FieldValue } from 'firebase-admin/firestore';
import {
  DEFAULT_CHAMPIONSHIP_CONFIG,
  buildDemoParticipants,
  buildInitialGroups,
  buildInitialMatchups,
  getYouTubeThumbnailUrl,
} from '../config/constants.js';
import { getAdminDb } from '../lib/firebase-admin.js';
import type {
  ChampionshipConfig,
  Group,
  Matchup,
  Participant,
  PublishedResult,
} from '../types/championship.js';
import {
  type ApiRequest,
  type ApiResponse,
  cleanOptionalUrl,
  handleServerError,
  readJsonBody,
  requireAdminSession,
  sanitizeId,
  sendJson,
  serializeValue,
} from './serverUtils.js';

function parseIsoMs(iso: unknown): number {
  if (typeof iso !== 'string' || !iso) return 0;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) && ms > 0 ? Math.floor(ms) : 0;
}

function safeStr(val: unknown, maxLen: number): string {
  return typeof val === 'string' ? val.slice(0, maxLen) : String(val ?? '').slice(0, maxLen);
}

function buildServerConfigPayload(config: Partial<ChampionshipConfig>) {
  const reg = config.regulation || DEFAULT_CHAMPIONSHIP_CONFIG.regulation;
  const registrationStatus =
    config.registrationStatus === 'open' ||
    config.registrationStatus === 'paused' ||
    config.registrationStatus === 'finished'
      ? config.registrationStatus
      : config.registrationOpen === false
        ? 'paused'
        : 'open';

  const rawOpensAt = safeStr(config.registrationOpensAt, 40).trim().slice(0, 40);
  const parsedOpensMs = parseIsoMs(rawOpensAt);
  const keepSchedule =
    parsedOpensMs > 0 && (registrationStatus === 'open' || parsedOpensMs > Date.now());
  const registrationOpensAt = keepSchedule ? rawOpensAt : '';
  const registrationOpensAtMs = keepSchedule ? parsedOpensMs : 0;

  const rawPreLimit = Number(config.preRegistrationLimit);
  const preRegistrationLimit = Math.max(
    0,
    Math.min(5000, Math.floor(Number.isFinite(rawPreLimit) ? rawPreLimit : 0)),
  );
  const rawPreCount = Number(config.preRegistrationCount);
  const preRegistrationCount = Math.max(
    0,
    Math.min(10000, Math.floor(Number.isFinite(rawPreCount) ? rawPreCount : 0)),
  );
  const preRegistrationOpen =
    preRegistrationLimit > 0 && preRegistrationCount >= preRegistrationLimit
      ? false
      : Boolean(config.preRegistrationOpen);

  const rawPreOpensAt = safeStr(config.preRegistrationOpensAt, 40).trim().slice(0, 40);
  const parsedPreOpensMs = parseIsoMs(rawPreOpensAt);
  const keepPreSchedule =
    parsedPreOpensMs > 0 && (preRegistrationOpen || parsedPreOpensMs > Date.now());
  const preRegistrationOpensAt = keepPreSchedule ? rawPreOpensAt : '';
  const preRegistrationOpensAtMs = keepPreSchedule ? parsedPreOpensMs : 0;

  const safeStatus =
    config.status === 'draft' ||
    config.status === 'open' ||
    config.status === 'evaluating' ||
    config.status === 'finished'
      ? config.status
      : 'open';

  const normalizedPartners = Array.isArray(config.partnerYoutubers)
    ? config.partnerYoutubers
        .slice(0, 16)
        .filter((p) => p && typeof p.name === 'string' && p.name.trim().length > 0)
        .map((p, idx) => ({
          id: sanitizeId(p.id || `partner_${idx + 1}`, 'partner').slice(0, 64),
          name: p.name.trim().slice(0, 100),
          channelUrl: cleanOptionalUrl(p.channelUrl),
          avatarUrl: cleanOptionalUrl(p.avatarUrl),
          role: safeStr(
            p.role || (p.isOrganizer ? 'Organizador do Camp' : 'YouTuber Parceiro'),
            80,
          )
            .trim()
            .slice(0, 80),
          isOrganizer: Boolean(p.isOrganizer),
          highlightNote: safeStr(p.highlightNote, 120).trim().slice(0, 120),
        }))
    : undefined;

  const rawGroups = Number(config.totalGroups);
  const rawParticipants = Number(config.totalParticipants);

  return {
    title: safeStr(config.title, 80).trim().slice(0, 80) || 'CAMP JP',
    organizer: safeStr(config.organizer, 80).trim().slice(0, 80) || 'JP Edits (@JPEdits00)',
    edition: safeStr(config.edition, 80).trim().slice(0, 80) || 'Temporada Oficial',
    description:
      safeStr(config.description, 1000).trim().slice(0, 1000) ||
      'Campeonato oficial de edição de vídeos CAMP JP.',
    status: safeStatus,
    totalGroups: Math.max(1, Math.min(32, Math.floor(Number.isFinite(rawGroups) ? rawGroups : 8) || 8)),
    totalParticipants: Math.max(
      0,
      Math.min(256, Math.floor(Number.isFinite(rawParticipants) ? rawParticipants : 32)),
    ),
    regulation: {
      generalRules: safeStr(reg.generalRules, 5000),
      participationRules: safeStr(reg.participationRules, 5000),
      evaluationCriteria: safeStr(reg.evaluationCriteria, 5000),
      groupFormat: safeStr(reg.groupFormat, 5000),
      votingFormat: safeStr(reg.votingFormat, 5000),
      tiebreakers: safeStr(reg.tiebreakers, 5000),
      schedule: safeStr(reg.schedule, 5000),
      disqualificationRules: safeStr(reg.disqualificationRules, 5000),
    },
    stageHistory: Array.isArray(config.stageHistory)
      ? config.stageHistory.slice(0, 20).map((s, idx) => ({
          id: safeStr(s?.id || `stage-${idx + 1}`, 40) || `stage-${idx + 1}`,
          name: safeStr(s?.name || `Etapa ${idx + 1}`, 80) || `Etapa ${idx + 1}`,
          dateLabel: safeStr(s?.dateLabel || `Etapa 0${idx + 1}`, 40),
          status:
            s?.status === 'completed' || s?.status === 'active' || s?.status === 'upcoming'
              ? s.status
              : 'upcoming',
          summary: safeStr(s?.summary, 400),
        }))
      : [],
    countdownEndsAt: safeStr(config.countdownEndsAt, 40).trim().slice(0, 40),
    countdownLabel: safeStr(config.countdownLabel, 80).trim().slice(0, 80),
    registrationStatus,
    registrationOpen: registrationStatus === 'open',
    registrationOpensAt,
    registrationOpensAtMs,
    preRegistrationOpen,
    preRegistrationLimit,
    preRegistrationCount,
    preRegistrationOpensAt,
    preRegistrationOpensAtMs,
    preRegistrationHidden: Boolean(config.preRegistrationHidden),
    votingFocusMode: Boolean(config.votingFocusMode ?? config.preRegistrationHidden),
    preRegistrationTitle:
      safeStr(config.preRegistrationTitle || 'Pré-Inscrição · Edição de Ano Novo', 100)
        .trim()
        .slice(0, 100) || 'Pré-Inscrição · Edição de Ano Novo',
    preRegistrationDescription: safeStr(
      config.preRegistrationDescription ??
        'Garanta sua vaga antecipada na Edição de Ano Novo do CAMP JP. Editores que ainda não competiram nesta edição recebem prioridade na lista!',
      400,
    )
      .trim()
      .slice(0, 400),
    knockoutUnlocked: Boolean(config.knockoutUnlocked),
    ...(config.announcement
      ? {
          announcement: {
            enabled: Boolean(config.announcement.enabled),
            badge:
              safeStr(config.announcement.badge || 'Novidade Oficial', 40)
                .trim()
                .slice(0, 40) || 'Novidade Oficial',
            title: safeStr(config.announcement.title, 120).trim().slice(0, 120),
            message: safeStr(config.announcement.message, 500).trim().slice(0, 500),
            ctaLabel: safeStr(config.announcement.ctaLabel, 40).trim().slice(0, 40),
            ctaRoute: safeStr(config.announcement.ctaRoute, 80).trim().slice(0, 80),
            updatedAtIso: safeStr(config.announcement.updatedAtIso, 40).trim().slice(0, 40),
          },
        }
      : {}),
    ...(normalizedPartners ? { partnerYoutubers: normalizedPartners } : {}),
    showPartnersCorner: config.showPartnersCorner !== false,
    liveChatEnabled: config.liveChatEnabled !== false,
    liveChatLocked: Boolean(config.liveChatLocked),
    liveChatSlowModeSeconds: Math.max(
      0,
      Math.min(300, Math.floor(Number(config.liveChatSlowModeSeconds) || 0)),
    ),
    updatedAt: FieldValue.serverTimestamp(),
  };
}

function buildGroupPayload(group: Partial<Group> & { id?: string }) {
  const cleanId = sanitizeId((group.id || 'a').toLowerCase(), 'grp').slice(0, 32);
  const cleanLetter =
    (group.letter || cleanId || 'A')
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 4) || 'A';
  const opensAt = safeStr(group.votingOpensAt, 40).trim();
  const closesAt = safeStr(group.votingClosesAt, 40).trim();
  const votingStatus =
    group.votingStatus === 'scheduled' || group.votingStatus === 'open' || group.votingStatus === 'closed'
      ? group.votingStatus
      : 'open';

  return {
    cleanId,
    payload: {
      letter: cleanLetter,
      name: safeStr(group.name, 60).trim() || `Grupo ${cleanLetter}`,
      order: Math.max(1, Math.min(64, Math.floor(Number(group.order) || 1))),
      votingStatus,
      votingOpensAt: opensAt,
      votingClosesAt: closesAt,
      votingOpensAtMs: parseIsoMs(opensAt),
      votingClosesAtMs: parseIsoMs(closesAt),
      allowVoteChange: Boolean(group.allowVoteChange),
      resultsPublished: Boolean(group.resultsPublished),
      qualifiedCount: Math.max(1, Math.min(16, Math.floor(Number(group.qualifiedCount) || 2))),
      updatedAt: FieldValue.serverTimestamp(),
    },
  };
}

function buildMatchupPayload(m: Partial<Matchup> & { id?: string }) {
  const cleanId = sanitizeId((m.id || 'm_1').toLowerCase(), 'm').slice(0, 40);
  const opensAt = safeStr(m.votingOpensAt, 40).trim();
  const closesAt = safeStr(m.votingClosesAt, 40).trim();
  const stage =
    m.stage === 'round_of_16' ||
    m.stage === 'quarterfinals' ||
    m.stage === 'semifinals' ||
    m.stage === 'final'
      ? m.stage
      : 'round_of_16';
  const votingStatus =
    m.votingStatus === 'scheduled' || m.votingStatus === 'open' || m.votingStatus === 'closed'
      ? m.votingStatus
      : 'closed';

  return {
    cleanId,
    payload: {
      stage,
      matchOrder: Math.max(1, Math.min(32, Math.floor(Number(m.matchOrder) || 1))),
      label: safeStr(m.label, 60).trim() || `Confronto ${m.matchOrder || 1}`,
      participantAId: safeStr(m.participantAId, 64).trim(),
      participantBId: safeStr(m.participantBId, 64).trim(),
      votingStatus,
      votingOpensAt: opensAt,
      votingClosesAt: closesAt,
      votingOpensAtMs: parseIsoMs(opensAt),
      votingClosesAtMs: parseIsoMs(closesAt),
      allowVoteChange: Boolean(m.allowVoteChange),
      resultsPublished: Boolean(m.resultsPublished),
      winnerId: safeStr(m.winnerId, 64).trim(),
      updatedAt: FieldValue.serverTimestamp(),
    },
  };
}

function buildParticipantPayload(p: Partial<Participant> & { id?: string }) {
  const cleanId = sanitizeId(p.id, 'part').slice(0, 64);
  const cleanName = safeStr(p.name, 100).trim() || 'Editor';
  const cleanVideo = cleanOptionalUrl(p.youtubeUrl);
  const cleanThumb =
    cleanOptionalUrl(p.thumbnailUrl) || (cleanVideo ? getYouTubeThumbnailUrl(cleanVideo) || '' : '');

  return {
    cleanId,
    payload: {
      name: cleanName,
      channelName: safeStr(p.channelName || cleanName, 100).trim().slice(0, 100),
      channelUrl: cleanOptionalUrl(p.channelUrl),
      groupId: sanitizeId((p.groupId || 'a').toLowerCase(), 'a').slice(0, 32),
      slotOrder: Math.max(1, Math.min(16, Math.floor(Number(p.slotOrder) || 1))),
      avatarUrl: cleanOptionalUrl(p.avatarUrl),
      bannerUrl: cleanOptionalUrl(p.bannerUrl),
      youtubeUrl: cleanVideo,
      thumbnailUrl: cleanThumb,
      editTitle: safeStr(p.editTitle, 140).trim() || `Edição — ${cleanName}`.slice(0, 140),
      description: safeStr(p.description, 1200).trim(),
      isDemo: Boolean(p.isDemo),
      qualified: Boolean(p.qualified),
      updatedAt: FieldValue.serverTimestamp(),
    },
  };
}

export async function handleChampionshipState(req: ApiRequest, res: ApiResponse): Promise<void> {
  try {
    if (req.method === 'GET') {
      const db = getAdminDb();
      const url = new URL(req.url || '/', 'http://localhost');
      const includeUnpublished = url.searchParams.get('admin') === '1';

      const [configSnap, groupsSnap, participantsSnap, matchupsSnap, resultsSnap] =
        await Promise.all([
          db.collection('championshipConfig').doc('main').get(),
          db.collection('groups').orderBy('order', 'asc').limit(32).get(),
          db.collection('participants').orderBy('slotOrder', 'asc').limit(256).get(),
          db.collection('matchups').orderBy('matchOrder', 'asc').limit(32).get(),
          includeUnpublished
            ? db.collection('publishedResults').limit(64).get()
            : db.collection('publishedResults').where('published', '==', true).limit(64).get(),
        ]);

      if (!configSnap.exists && groupsSnap.empty) {
        sendJson(res, 200, {
          isPreviewDemo: true,
          matchupsPersisted: false,
          config: DEFAULT_CHAMPIONSHIP_CONFIG,
          groups: buildInitialGroups(),
          matchups: buildInitialMatchups(),
          participants: buildDemoParticipants(),
          publishedResults: [],
        });
        return;
      }

      const config = configSnap.exists
        ? (serializeValue({ id: configSnap.id, ...configSnap.data() }) as ChampionshipConfig)
        : DEFAULT_CHAMPIONSHIP_CONFIG;
      const groups = groupsSnap.docs
        .map((d) => serializeValue({ id: d.id, ...d.data() }) as Group)
        .sort((a, b) => (a.order || 0) - (b.order || 0));
      const matchupsPersisted = !matchupsSnap.empty;
      const matchups = matchupsPersisted
        ? matchupsSnap.docs
            .map((d) => serializeValue({ id: d.id, ...d.data() }) as Matchup)
            .sort((a, b) => (a.matchOrder || 0) - (b.matchOrder || 0))
        : buildInitialMatchups();
      const participants = participantsSnap.docs
        .map((d) => serializeValue({ id: d.id, ...d.data() }) as Participant)
        .sort((a, b) => (a.slotOrder || 0) - (b.slotOrder || 0));
      const publishedResults = resultsSnap.docs.map(
        (d) => serializeValue({ id: d.id, ...d.data() }) as PublishedResult,
      );

      sendJson(res, 200, {
        isPreviewDemo: false,
        matchupsPersisted,
        config,
        groups,
        matchups,
        participants,
        publishedResults,
      });
      return;
    }

    if (req.method !== 'POST') {
      sendJson(res, 405, { error: 'Método não permitido.' });
      return;
    }

    const admin = await requireAdminSession(req, res);
    if (!admin) return;

    const db = getAdminDb();
    const body = await readJsonBody(req);
    const action = typeof body['action'] === 'string' ? body['action'] : '';

    switch (action) {
      case 'saveConfig': {
        const config = body['config'] as Partial<ChampionshipConfig> | undefined;
        if (!config || typeof config !== 'object') {
          sendJson(res, 400, { error: 'Dados de configuração inválidos.' });
          return;
        }
        const payload = buildServerConfigPayload(config);
        await db.collection('championshipConfig').doc('main').set(payload);
        sendJson(res, 200, { ok: true, savedAt: new Date().toISOString() });
        return;
      }

      case 'initChampionship': {
        const withDemo = Boolean(body['withDemo']);
        const overrideConfig = body['config'] as Partial<ChampionshipConfig> | undefined;
        const overwriteExisting = Boolean(body['overwriteExisting']);

        const configRef = db.collection('championshipConfig').doc('main');
        const [existingConfig, existingGroups] = await Promise.all([
          configRef.get(),
          db.collection('groups').limit(1).get(),
        ]);

        if (existingConfig.exists && !existingGroups.empty && !overwriteExisting) {
          sendJson(res, 200, { ok: true, skipped: true, savedAt: new Date().toISOString() });
          return;
        }

        const configPayload = buildServerConfigPayload(overrideConfig || DEFAULT_CHAMPIONSHIP_CONFIG);
        await configRef.set(configPayload);

        const batch = db.batch();
        for (const grp of buildInitialGroups()) {
          const { cleanId, payload } = buildGroupPayload(grp);
          batch.set(db.collection('groups').doc(cleanId), payload);
        }
        for (const m of buildInitialMatchups()) {
          const { cleanId, payload } = buildMatchupPayload(m);
          batch.set(db.collection('matchups').doc(cleanId), payload);
        }
        if (withDemo) {
          for (const p of buildDemoParticipants()) {
            const { cleanId, payload } = buildParticipantPayload(p);
            batch.set(db.collection('participants').doc(cleanId), payload);
          }
        }
        await batch.commit();
        sendJson(res, 200, { ok: true, savedAt: new Date().toISOString() });
        return;
      }

      case 'upsertGroup': {
        const group = body['group'] as Partial<Group> | undefined;
        if (!group || typeof group !== 'object') {
          sendJson(res, 400, { error: 'Dados do grupo inválidos.' });
          return;
        }
        const { cleanId, payload } = buildGroupPayload(group);
        await db.collection('groups').doc(cleanId).set(payload);
        sendJson(res, 200, { ok: true, id: cleanId, savedAt: new Date().toISOString() });
        return;
      }

      case 'deleteGroup': {
        const groupId = sanitizeId(body['groupId'], '');
        if (!groupId) {
          sendJson(res, 400, { error: 'ID do grupo inválido.' });
          return;
        }
        await db.collection('groups').doc(groupId).delete();
        sendJson(res, 200, { ok: true, savedAt: new Date().toISOString() });
        return;
      }

      case 'batchUpdateGroups': {
        const groups = Array.isArray(body['groups']) ? (body['groups'] as Partial<Group>[]) : [];
        if (groups.length === 0) {
          sendJson(res, 200, { ok: true, count: 0 });
          return;
        }
        const batch = db.batch();
        for (const grp of groups) {
          const { cleanId, payload } = buildGroupPayload(grp);
          batch.set(db.collection('groups').doc(cleanId), payload);
        }
        await batch.commit();
        sendJson(res, 200, { ok: true, count: groups.length, savedAt: new Date().toISOString() });
        return;
      }

      case 'upsertMatchup': {
        const matchup = body['matchup'] as Partial<Matchup> | undefined;
        if (!matchup || typeof matchup !== 'object') {
          sendJson(res, 400, { error: 'Dados do confronto inválidos.' });
          return;
        }
        const { cleanId, payload } = buildMatchupPayload(matchup);
        await db.collection('matchups').doc(cleanId).set(payload);
        sendJson(res, 200, { ok: true, id: cleanId, savedAt: new Date().toISOString() });
        return;
      }

      case 'batchSaveMatchups': {
        const matchups = Array.isArray(body['matchups']) ? (body['matchups'] as Partial<Matchup>[]) : [];
        if (matchups.length === 0) {
          sendJson(res, 200, { ok: true, count: 0 });
          return;
        }
        const batch = db.batch();
        for (const m of matchups) {
          const { cleanId, payload } = buildMatchupPayload(m);
          batch.set(db.collection('matchups').doc(cleanId), payload);
        }
        await batch.commit();
        sendJson(res, 200, { ok: true, count: matchups.length, savedAt: new Date().toISOString() });
        return;
      }

      case 'upsertParticipant': {
        const participant = body['participant'] as Partial<Participant> | undefined;
        if (!participant || typeof participant !== 'object') {
          sendJson(res, 400, { error: 'Dados do participante inválidos.' });
          return;
        }
        const { cleanId, payload } = buildParticipantPayload(participant);
        const groupRef = db.collection('groups').doc(payload.groupId);
        const groupSnap = await groupRef.get();
        if (!groupSnap.exists) {
          const letter = payload.groupId.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4) || 'A';
          const fallbackGroup = buildGroupPayload({
            id: payload.groupId,
            letter,
            name: `Grupo ${letter}`,
            order: Math.max(1, letter.charCodeAt(0) - 64),
          });
          await groupRef.set(fallbackGroup.payload);
        }
        await db.collection('participants').doc(cleanId).set(payload);
        sendJson(res, 200, { ok: true, id: cleanId, savedAt: new Date().toISOString() });
        return;
      }

      case 'deleteParticipant': {
        const participantId = sanitizeId(body['participantId'], '');
        if (!participantId) {
          sendJson(res, 400, { error: 'ID do participante inválido.' });
          return;
        }
        await db.collection('participants').doc(participantId).delete();
        sendJson(res, 200, { ok: true, savedAt: new Date().toISOString() });
        return;
      }

      case 'batchUpdateParticipants': {
        const participants = Array.isArray(body['participants'])
          ? (body['participants'] as Partial<Participant>[])
          : [];
        const deleteIds = Array.isArray(body['deleteIds'])
          ? (body['deleteIds'] as string[])
          : [];

        const batch = db.batch();
        for (const p of participants) {
          const { cleanId, payload } = buildParticipantPayload(p);
          batch.set(db.collection('participants').doc(cleanId), payload);
        }
        for (const delId of deleteIds) {
          const cleanDel = sanitizeId(delId, '');
          if (cleanDel) {
            batch.delete(db.collection('participants').doc(cleanDel));
          }
        }
        await batch.commit();
        sendJson(res, 200, { ok: true, savedAt: new Date().toISOString() });
        return;
      }

      case 'batchUpdateVideos': {
        // Non-destructive video metadata update: preserves all existing participant fields!
        const updates = Array.isArray(body['updates'])
          ? (body['updates'] as Array<{
              id: string;
              youtubeUrl: string;
              editTitle: string;
              thumbnailUrl?: string;
              avatarUrl?: string;
              description?: string;
            }>)
          : [];
        if (updates.length === 0) {
          sendJson(res, 200, { ok: true, updatedCount: 0 });
          return;
        }

        let updatedCount = 0;
        const batch = db.batch();
        for (const u of updates) {
          const cleanId = sanitizeId(u.id, '');
          if (!cleanId) continue;
          const ref = db.collection('participants').doc(cleanId);
          const snap = await ref.get();
          if (!snap.exists) continue;
          const current = snap.data() as Partial<Participant>;

          const cleanVideo = cleanOptionalUrl(u.youtubeUrl);
          const derivedThumb = cleanVideo ? getYouTubeThumbnailUrl(cleanVideo) || '' : '';
          const cleanThumb =
            cleanOptionalUrl(u.thumbnailUrl) ||
            derivedThumb ||
            cleanOptionalUrl(current.thumbnailUrl);
          const cleanName = safeStr(current.name || 'Editor', 100).trim() || 'Editor';
          const cleanTitle =
            safeStr(u.editTitle || current.editTitle || '', 140).trim() ||
            `Edição — ${cleanName}`.slice(0, 140);

          batch.set(
            ref,
            {
              youtubeUrl: cleanVideo,
              thumbnailUrl: cleanVideo ? cleanThumb : cleanOptionalUrl(u.thumbnailUrl),
              editTitle: cleanTitle,
              ...(u.avatarUrl !== undefined ? { avatarUrl: cleanOptionalUrl(u.avatarUrl) || cleanOptionalUrl(current.avatarUrl) } : {}),
              ...(u.description !== undefined ? { description: safeStr(u.description, 1200).trim() } : {}),
              isDemo: cleanVideo ? false : Boolean(current.isDemo),
              updatedAt: FieldValue.serverTimestamp(),
            },
            { merge: true },
          );
          updatedCount += 1;
        }
        await batch.commit();
        sendJson(res, 200, { ok: true, updatedCount, savedAt: new Date().toISOString() });
        return;
      }

      case 'publishResult': {
        const result = body['result'] as Partial<PublishedResult> | undefined;
        if (!result || !result.groupId) {
          sendJson(res, 400, { error: 'Dados do resultado inválidos.' });
          return;
        }
        const groupId = sanitizeId(result.groupId, '');
        await db.collection('publishedResults').doc(groupId).set({
          groupId,
          published: Boolean(result.published),
          totalVotes: Math.max(0, Number(result.totalVotes) || 0),
          standings: Array.isArray(result.standings) ? result.standings.slice(0, 16) : [],
          publishedAt: FieldValue.serverTimestamp(),
        });
        await db.collection('groups').doc(groupId).set(
          {
            resultsPublished: Boolean(result.published),
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true },
        );
        sendJson(res, 200, { ok: true, savedAt: new Date().toISOString() });
        return;
      }

      case 'listVotes': {
        const snap = await db.collection('votes').limit(5000).get();
        const votes = snap.docs.map((d) => serializeValue({ id: d.id, ...d.data() }));
        sendJson(res, 200, { ok: true, votes });
        return;
      }

      case 'unpublishAllResults': {
        const groupIds = Array.isArray(body['groupIds']) ? (body['groupIds'] as string[]) : [];
        const batch = db.batch();
        for (const gid of groupIds) {
          const cleanId = sanitizeId(gid, '');
          if (!cleanId) continue;
          batch.set(
            db.collection('groups').doc(cleanId),
            { resultsPublished: false, updatedAt: FieldValue.serverTimestamp() },
            { merge: true },
          );
          batch.set(
            db.collection('publishedResults').doc(cleanId),
            { published: false, publishedAt: FieldValue.serverTimestamp() },
            { merge: true },
          );
        }
        await batch.commit();
        sendJson(res, 200, { ok: true });
        return;
      }

      case 'clearVotes': {
        const rawContestIds = body['contestIds'];
        const isAll = rawContestIds === 'all';
        const contestIds = Array.isArray(rawContestIds) ? (rawContestIds as string[]) : [];
        const targetSet = new Set(contestIds.map((id) => sanitizeId(id, '')).filter(Boolean));
        if (!isAll && targetSet.size === 0) {
          sendJson(res, 200, { ok: true, deletedVotes: 0, deletedReceipts: 0 });
          return;
        }
        const [votesSnap, receiptsSnap] = await Promise.all([
          db.collection('votes').limit(5000).get(),
          db.collection('voterReceipts').limit(5000).get(),
        ]);
        const batch = db.batch();
        let deletedVotes = 0;
        let deletedReceipts = 0;
        for (const d of votesSnap.docs) {
          const gid = String(d.data()?.groupId || '');
          if (isAll || targetSet.has(gid)) {
            batch.delete(d.ref);
            deletedVotes += 1;
          }
        }
        for (const d of receiptsSnap.docs) {
          const gid = String(d.data()?.groupId || '');
          if (isAll || targetSet.has(gid)) {
            batch.delete(d.ref);
            deletedReceipts += 1;
          }
        }
        await batch.commit();
        sendJson(res, 200, { ok: true, deletedVotes, deletedReceipts });
        return;
      }

      case 'listAdmins': {
        const snap = await db.collection('admins').limit(50).get();
        const admins = snap.docs.map((d) =>
          serializeValue({ uid: d.id, ...d.data() }),
        );
        sendJson(res, 200, { ok: true, admins });
        return;
      }

      case 'addAdmin': {
        if (!admin.isBootstrappedAdmin) {
          sendJson(res, 403, { error: 'Apenas o super-administrador pode gerenciar admins.' });
          return;
        }
        const uid = sanitizeId(body['uid'], '');
        const email = safeStr(body['email'], 200).trim().toLowerCase();
        const role = body['role'] === 'super_admin' ? 'super_admin' : 'admin';
        if (!uid || !email) {
          sendJson(res, 400, { error: 'UID e e-mail do administrador são obrigatórios.' });
          return;
        }
        await db.collection('admins').doc(uid).set({
          email,
          role,
          createdAt: FieldValue.serverTimestamp(),
        });
        sendJson(res, 200, { ok: true, savedAt: new Date().toISOString() });
        return;
      }

      case 'removeAdmin': {
        if (!admin.isBootstrappedAdmin) {
          sendJson(res, 403, { error: 'Apenas o super-administrador pode remover admins.' });
          return;
        }
        const uid = sanitizeId(body['uid'], '');
        if (!uid) {
          sendJson(res, 400, { error: 'UID inválido.' });
          return;
        }
        await db.collection('admins').doc(uid).delete();
        sendJson(res, 200, { ok: true, savedAt: new Date().toISOString() });
        return;
      }

      default:
        sendJson(res, 400, { error: `Ação desconhecida: ${action}` });
    }
  } catch (err) {
    handleServerError(res, err, 'Erro no endpoint /api/championship/state');
  }
}
