import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_CHAMPIONSHIP_CONFIG,
  buildInitialGroups,
  buildInitialMatchups,
} from '../src/config/constants.js';
import { normalizeAdminDashboardResponse } from '../src/services/adminApiClient.js';
import type {
  AdminAuditLog,
  ChampionshipConfig,
  Group,
  LiveAnnouncement,
  Matchup,
  Participant,
  RegistrationRecord,
  VoteRecord,
} from '../src/types/championship.js';
import {
  buildAdminDiagnostics,
  buildKromaStarterPrompts,
  buildRecentActivityFeed,
  buildUpcomingEvents,
} from '../src/utils/adminDiagnostics.js';
import { analyzeTournamentState } from '../src/utils/smartTournament.js';

function makeParticipant(id: string, name: string, groupId = 'a', slotOrder = 1): Participant {
  return {
    id,
    name,
    channelName: `@${id}`,
    channelUrl: '',
    groupId,
    slotOrder,
    avatarUrl: '',
    youtubeUrl: 'https://youtube.com/watch?v=dQw4w9WgXcQ',
    editTitle: `Edit ${name}`,
    description: '',
    isDemo: false,
    qualified: true,
  };
}

test('buildAdminDiagnostics flags inconsistencies, expired windows, config and sync warnings', () => {
  const nowMs = Date.parse('2026-12-24T12:00:00.000Z');
  const config: ChampionshipConfig = {
    ...DEFAULT_CHAMPIONSHIP_CONFIG,
    title: '',
    edition: '',
    maintenanceMode: true,
    countdownLabel: 'Encerramento da fase',
    countdownEndsAt: '2026-12-24T10:00:00.000Z',
  };
  const groups: Group[] = buildInitialGroups().map((g, idx) =>
    idx === 0
      ? {
          ...g,
          votingStatus: 'scheduled',
          votingClosesAt: '2026-12-24T11:00:00.000Z',
        }
      : g,
  );
  const participants = [
    makeParticipant('p1', 'Alice', 'a', 1),
    makeParticipant('p2', 'Bruno', 'b', 1),
  ];
  const matchups: Matchup[] = buildInitialMatchups().map((m) => {
    if (m.id === 'o1') {
      return {
        ...m,
        participantAId: 'p1',
        participantBId: 'p2',
        winnerId: 'p-invalido',
      };
    }
    if (m.id === 'o2') {
      return {
        ...m,
        participantAId: 'p1',
        participantBId: '',
        votingStatus: 'open',
      };
    }
    if (m.id === 'o3') {
      return {
        ...m,
        participantAId: 'p-orf',
        participantBId: 'p2',
        votingStatus: 'scheduled',
        votingClosesAt: '2026-12-24T09:00:00.000Z',
      };
    }
    return m;
  });

  const smart = analyzeTournamentState({
    config,
    groups,
    matchups,
    participants,
    votesByContest: {},
    pendingRegistrationsCount: 3,
  });

  const alerts = buildAdminDiagnostics({
    config,
    groups,
    matchups,
    participants,
    votesByContest: {},
    smart,
    nowMs,
    pendingRegistrationsCount: 3,
    systemStatus: {
      dbConfigured: false,
      firebaseServiceAccountConfigured: false,
      firebaseProjectId: 'demo',
      firebaseDatabaseId: 'default',
      adminEmailsConfigured: false,
      hmacSecretConfigured: false,
      youtubeApiConfigured: false,
      appUrlConfigured: false,
      emailProviderConfigured: false,
      emailProvider: null,
      environment: 'development',
      vercelRegion: '',
    },
  });

  const ids = new Set(alerts.map((a) => a.id));
  assert.ok(ids.has('inc-winner-o1'), 'should flag incompatible winner');
  assert.ok(ids.has('inc-open-missing-o2'), 'should flag open duel missing participant');
  assert.ok(ids.has('inc-orphan-a-o3'), 'should flag orphan participant reference');
  assert.ok(ids.has('inc-expired-sched-o3'), 'should flag expired scheduled matchup');
  assert.ok(ids.has('inc-grp-expired-a'), 'should flag expired scheduled group');
  assert.ok(ids.has('cfg-maintenance'), 'should flag maintenance mode');
  assert.ok(ids.has('cfg-identity-missing'), 'should flag missing title/edition');
  assert.ok(ids.has('cfg-countdown-past'), 'should flag past countdown');
  assert.ok(ids.has('sync-db-missing'), 'should flag missing DB');
  assert.ok(ids.has('sync-fb-sa-missing'), 'should flag missing Firebase SA');
  assert.ok(ids.has('sync-hmac-missing'), 'should flag missing HMAC secret');
  assert.ok(ids.has('cfg-app-url-missing'), 'should flag missing APP_URL');
  assert.ok(ids.has('pend-regs'), 'should include pending registrations');

  // Must sort critical alerts first
  assert.equal(alerts[0]?.severity, 'critical');
});

test('buildUpcomingEvents sorts future events chronologically and skips disabled/past items', () => {
  const nowMs = Date.parse('2026-12-24T12:00:00.000Z');
  const config: ChampionshipConfig = {
    ...DEFAULT_CHAMPIONSHIP_CONFIG,
    countdownLabel: 'Grande Final',
    countdownEndsAt: '2026-12-25T20:00:00.000Z',
    scheduledStageCues: [
      {
        id: 'cue-on',
        enabled: true,
        preset: 'voting_open',
        label: 'Abertura',
        badge: 'AO VIVO',
        title: 'Abertura Oficial',
        subtitle: '',
        theme: 'gold',
        scheduledAtIso: '2026-12-24T13:00:00.000Z',
        scheduledAtMs: Date.parse('2026-12-24T13:00:00.000Z'),
        durationSec: 30,
        showCountdownBanner: true,
        autoLaunchAtTime: false,
      },
      {
        id: 'cue-off',
        enabled: false,
        preset: 'voting_open',
        label: 'Desativado',
        badge: '',
        title: 'Desativado',
        subtitle: '',
        theme: 'gold',
        scheduledAtIso: '2026-12-24T12:30:00.000Z',
        scheduledAtMs: Date.parse('2026-12-24T12:30:00.000Z'),
        durationSec: 30,
        showCountdownBanner: false,
        autoLaunchAtTime: false,
      },
      {
        id: 'cue-past',
        enabled: true,
        preset: 'voting_open',
        label: 'Passado',
        badge: '',
        title: 'Já passou',
        subtitle: '',
        theme: 'gold',
        scheduledAtIso: '2026-12-24T11:00:00.000Z',
        scheduledAtMs: Date.parse('2026-12-24T11:00:00.000Z'),
        durationSec: 30,
        showCountdownBanner: false,
        autoLaunchAtTime: false,
      },
    ],
  };

  const groups: Group[] = buildInitialGroups().map((g, idx) =>
    idx === 0
      ? { ...g, votingStatus: 'open', votingClosesAt: '2026-12-24T14:00:00.000Z' }
      : g,
  );
  const matchups: Matchup[] = buildInitialMatchups().map((m) =>
    m.id === 'o1'
      ? { ...m, votingStatus: 'scheduled', votingOpensAt: '2026-12-24T12:45:00.000Z' }
      : m,
  );

  const events = buildUpcomingEvents({ config, groups, matchups, nowMs, limit: 10 });
  assert.equal(events.length, 4);
  assert.deepEqual(
    events.map((e) => e.id),
    ['m-open-o1', 'cue-cue-on', 'grp-close-a', 'global-countdown'],
  );
});

test('buildRecentActivityFeed merges logs, registrations, announcements and batched votes', () => {
  const participants = [makeParticipant('p1', 'Alice'), makeParticipant('p2', 'Bruno')];
  const groups = buildInitialGroups();
  const matchups = buildInitialMatchups();

  const auditLogs: AdminAuditLog[] = [
    {
      id: 1,
      action: 'publish-all-matchups',
      entityType: 'stage',
      entityId: 'round_of_16',
      summary: 'Resultados das oitavas publicados',
      actorEmail: 'eujotapelima@gmail.com',
      createdAt: '2026-12-24T12:10:00.000Z',
    },
  ];
  const registrations: RegistrationRecord[] = [
    {
      id: 'reg-1',
      name: 'Lucas Editz',
      channelHandle: '@lucas',
      channelUrl: 'https://youtube.com/@lucas',
      contactInfo: '',
      notes: '',
      status: 'pending',
      assignedGroupId: '',
      assignedParticipantId: '',
      reviewedBy: '',
      createdAt: '2026-12-24T12:05:00.000Z',
      updatedAt: '2026-12-24T12:05:00.000Z',
    },
  ];
  const announcements: LiveAnnouncement[] = [
    {
      id: 'ann-1',
      title: 'Semi-final liberada',
      message: 'Vote agora',
      badge: 'OFICIAL',
      ctaLabel: 'Votar',
      ctaRoute: '/vote',
      pinned: false,
      likesCount: 0,
      authorName: 'JP',
      status: 'active',
      createdAt: '2026-12-24T12:08:00.000Z',
    },
  ];
  const votes: VoteRecord[] = [
    {
      id: 'v1',
      groupId: 'o1',
      participantId: 'p1',
      voterId: 'u1',
      createdAt: '2026-12-24T12:01:00.000Z',
      updatedAt: '2026-12-24T12:01:00.000Z',
    },
    {
      id: 'v2',
      groupId: 'o1',
      participantId: 'p2',
      voterId: 'u2',
      createdAt: '2026-12-24T12:12:00.000Z',
      updatedAt: '2026-12-24T12:12:00.000Z',
    },
  ];

  const feed = buildRecentActivityFeed({
    auditLogs,
    registrations,
    announcements,
    votes,
    participants,
    groups,
    matchups,
    limit: 10,
  });

  assert.equal(feed.length, 4);
  assert.equal(feed[0]?.kind, 'vote');
  assert.ok(feed[0]?.title.startsWith('2 votos recentes'));
  assert.equal(feed[1]?.kind, 'audit');
  assert.equal(feed[2]?.kind, 'announcement');
  assert.equal(feed[3]?.kind, 'registration');
});

test('buildKromaStarterPrompts prioritizes exact ties and caps list at 4 items', () => {
  const groups = buildInitialGroups().map((g) => ({
    ...g,
    votingStatus: 'closed' as const,
    resultsPublished: true,
  }));
  const participants = [makeParticipant('p1', 'Alice', 'a', 1), makeParticipant('p2', 'Bruno', 'b', 1)];
  const matchups: Matchup[] = buildInitialMatchups().map((m) =>
    m.id === 'o1'
      ? {
          ...m,
          participantAId: 'p1',
          participantBId: 'p2',
          votingStatus: 'closed',
          resultsPublished: false,
          winnerId: '',
        }
      : m,
  );
  const smart = analyzeTournamentState({
    config: DEFAULT_CHAMPIONSHIP_CONFIG,
    groups,
    matchups,
    participants,
    votesByContest: { o1: { p1: 12, p2: 12 } },
    pendingRegistrationsCount: 2,
  });

  const prompts = buildKromaStarterPrompts({
    smart,
    pendingRegistrationsCount: 2,
    missingVideosCount: 1,
    inconsistencyCount: 3,
  });

  assert.equal(prompts.length, 4);
  assert.equal(prompts[0]?.id, 'ties');
});

test('normalizeAdminDashboardResponse preserves emailProviderConfigured and emailProvider', () => {
  const normalized = normalizeAdminDashboardResponse({
    systemStatus: {
      dbConfigured: true,
      firebaseServiceAccountConfigured: true,
      firebaseProjectId: 'camp-jp',
      hmacSecretConfigured: true,
      appUrlConfigured: true,
      emailProviderConfigured: true,
      emailProvider: 'smtp',
    },
  });

  assert.equal(normalized.systemStatus?.emailProviderConfigured, true);
  assert.equal(normalized.systemStatus?.emailProvider, 'smtp');
});
