import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_CHAMPIONSHIP_CONFIG } from '../src/config/constants.js';
import type { Group, Matchup, Participant, PreRegistrationRecord, RegistrationRecord } from '../src/types/championship.js';
import {
  buildPresetGreetingWindow,
  compute64SlotReadiness,
  evaluateSeasonalSlotSchedule,
  mergeSeasonalGreetingsConfig,
  resolveActiveSeasonalGreeting,
} from '../src/utils/seasonalGreetings.js';

test('mergeSeasonalGreetingsConfig merges defaults and partial overrides safely', () => {
  const merged = mergeSeasonalGreetingsConfig({
    christmas: {
      enabled: true,
      badge: 'Natal JP',
      title: 'Feliz Natal!',
      message: 'Boas festas a todos.',
      startsAtIso: '',
      endsAtIso: '',
      ctaLabel: '',
      ctaRoute: '/grupos',
      dismissible: false,
      showSparkles: true,
    },
    autoCelebrateFireworks: false,
  });

  assert.equal(merged.christmas.enabled, true);
  assert.equal(merged.christmas.title, 'Feliz Natal!');
  assert.equal(merged.christmas.dismissible, false);
  assert.equal(merged.newYear.enabled, false);
  assert.equal(merged.autoCelebrateFireworks, false);
});

test('evaluateSeasonalSlotSchedule handles disabled, scheduled, active, and expired windows', () => {
  const tBefore = Date.parse('2026-12-23T12:00:00Z');
  const tDuring = Date.parse('2026-12-25T15:00:00Z');
  const tAfter = Date.parse('2026-12-27T01:00:00Z');

  const slot = {
    enabled: true,
    badge: 'Natal',
    title: 'Feliz Natal!',
    message: 'Boas festas!',
    startsAtIso: '2026-12-24T00:00:00Z',
    endsAtIso: '2026-12-26T23:59:59Z',
    ctaLabel: 'Ver',
    ctaRoute: '/grupos',
    dismissible: true,
    showSparkles: true,
  };

  assert.equal(evaluateSeasonalSlotSchedule(slot, tBefore), 'scheduled');
  assert.equal(evaluateSeasonalSlotSchedule(slot, tDuring), 'active');
  assert.equal(evaluateSeasonalSlotSchedule(slot, tAfter), 'expired');
  assert.equal(evaluateSeasonalSlotSchedule({ ...slot, enabled: false }, tDuring), 'disabled');
});

test('resolveActiveSeasonalGreeting prioritizes active New Year over active Christmas when both overlap', () => {
  const base = mergeSeasonalGreetingsConfig(undefined);
  const now = Date.parse('2026-12-31T23:30:00Z');

  const overlappingConfig = {
    seasonalGreetings: {
      christmas: {
        ...base.christmas,
        enabled: true,
        startsAtIso: '2026-12-24T00:00:00Z',
        endsAtIso: '2027-01-01T06:00:00Z',
      },
      newYear: {
        ...base.newYear,
        enabled: true,
        startsAtIso: '2026-12-31T00:00:00Z',
        endsAtIso: '2027-01-02T23:59:59Z',
      },
      autoCelebrateFireworks: true,
    },
  };

  const resolved = resolveActiveSeasonalGreeting(overlappingConfig, now);
  assert.ok(resolved);
  assert.equal(resolved.kind, 'newYear');
  assert.equal(resolved.autoCelebrateFireworks, true);

  const christmasOnlyNow = Date.parse('2026-12-25T18:00:00Z');
  const resolvedXmas = resolveActiveSeasonalGreeting(overlappingConfig, christmasOnlyNow);
  assert.ok(resolvedXmas);
  assert.equal(resolvedXmas.kind, 'christmas');

  const afterAllNow = Date.parse('2027-01-05T00:00:00Z');
  assert.equal(resolveActiveSeasonalGreeting(overlappingConfig, afterAllNow), null);
});

test('buildPresetGreetingWindow builds valid ranges for christmas, newYear, and test_now', () => {
  const ref = Date.parse('2026-12-20T12:00:00Z');
  const xmas = buildPresetGreetingWindow('christmas', ref);
  assert.ok(Date.parse(xmas.startsAtIso) < Date.parse(xmas.endsAtIso));

  const ny = buildPresetGreetingWindow('newYear', ref);
  assert.ok(Date.parse(ny.startsAtIso) < Date.parse(ny.endsAtIso));
  assert.ok(Date.parse(ny.endsAtIso) > Date.parse(xmas.endsAtIso));

  const testNow = buildPresetGreetingWindow('test_now', ref);
  assert.ok(Date.parse(testNow.startsAtIso) < ref);
  assert.ok(Date.parse(testNow.endsAtIso) > ref);
});

test('compute64SlotReadiness reports live protection and calculates projected 64-slot pool', () => {
  const groups: Group[] = [
    {
      id: 'a',
      letter: 'A',
      name: 'Grupo A',
      order: 1,
      votingStatus: 'open',
      votingOpensAt: '',
      votingClosesAt: '',
      allowVoteChange: true,
      resultsPublished: false,
      qualifiedCount: 2,
    },
  ];
  const participants: Participant[] = Array.from({ length: 8 }, (_, idx) => ({
    id: `p_${idx}`,
    name: `Editor ${idx}`,
    channelName: `@ed${idx}`,
    channelUrl: `https://youtube.com/@ed${idx}`,
    groupId: 'a',
    slotOrder: idx + 1,
    avatarUrl: '',
    bannerUrl: '',
    youtubeUrl: '',
    thumbnailUrl: '',
    editTitle: `Edit ${idx}`,
    description: '',
    isDemo: false,
    qualified: false,
  }));
  const matchups: Matchup[] = [
    {
      id: 'm1',
      stage: 'quarterfinals',
      label: 'QF 1',
      matchOrder: 1,
      participantAId: 'p_0',
      participantBId: 'p_1',
      votingStatus: 'open',
      votingOpensAt: '',
      votingClosesAt: '',
      allowVoteChange: true,
      resultsPublished: false,
      winnerId: '',
    },
  ];
  const registrations: RegistrationRecord[] = [
    {
      id: 'r1',
      name: 'Novo 1',
      channelUrl: 'https://youtube.com/@novo1',
      channelHandle: '@novo1',
      avatarUrl: '',
      contactInfo: '',
      notes: '',
      status: 'pending',
      assignedGroupId: '',
      assignedParticipantId: '',
      reviewedBy: '',
      createdAt: '2026-12-25T10:00:00Z',
    },
  ];
  const preRegistrations: PreRegistrationRecord[] = [
    {
      id: 'pre1',
      name: 'Pre 1',
      channelUrl: 'https://youtube.com/@pre1',
      channelHandle: '@pre1',
      avatarUrl: '',
      notes: '',
      firstTimePriority: true,
      status: 'confirmed',
      editionTag: 'Ano Novo · 64 Vagas (Geral Secreta)',
      createdAt: '2026-12-25T11:00:00Z',
    },
  ];

  const report = compute64SlotReadiness({
    config: {
      ...DEFAULT_CHAMPIONSHIP_CONFIG,
      prep64Staged: true,
      secretNewYearRegToken: 'tok_abc',
      secretNewYearRegCount: 20,
      secretNewYearRegLimit: 64,
    },
    groups,
    participants,
    matchups,
    registrations,
    preRegistrations,
  });

  assert.equal(report.isStaged, true);
  assert.equal(report.is64Active, false);
  assert.equal(report.activeRealParticipants, 8);
  assert.equal(report.activeMatchupsLiveCount, 1);
  assert.equal(report.hasSecretToken, true);
  assert.ok(report.projectedPoolFor64 >= 21);
  assert.equal(report.progressPct64, Math.min(100, Math.round((report.projectedPoolFor64 / 64) * 100)));
  const liveProtected = report.checklist.find((item) => item.id === 'live_protected');
  assert.equal(liveProtected?.done, true);
  const stagedItem = report.checklist.find((item) => item.id === 'staged_mode');
  assert.equal(stagedItem?.done, true);
});
