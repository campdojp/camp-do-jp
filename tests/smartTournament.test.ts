import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_CHAMPIONSHIP_CONFIG,
  buildInitialGroups,
  buildInitialMatchups,
} from '../src/config/constants.js';
import { sanitizeAiTournamentAction } from '../src/server/geminiService.js';
import type { Matchup, Participant } from '../src/types/championship.js';
import { analyzeTournamentState, pickSmartBracketStage } from '../src/utils/smartTournament.js';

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

test('analyzeTournamentState detects pending winner inferences and ready auto-advances', () => {
  const groups = buildInitialGroups().map((g) => ({
    ...g,
    votingStatus: 'closed' as const,
    resultsPublished: true,
  }));
  const participants = [
    makeParticipant('p1', 'Alice', 'a', 1),
    makeParticipant('p2', 'Bruno', 'b', 1),
    makeParticipant('p3', 'Caio', 'c', 1),
    makeParticipant('p4', 'Duda', 'd', 1),
  ];
  const matchups: Matchup[] = buildInitialMatchups().map((m) => {
    if (m.id === 'o1') {
      return {
        ...m,
        participantAId: 'p1',
        participantBId: 'p2',
        votingStatus: 'closed',
        resultsPublished: true,
        winnerId: 'p1',
      };
    }
    if (m.id === 'o2') {
      return {
        ...m,
        participantAId: 'p3',
        participantBId: 'p4',
        votingStatus: 'closed',
        resultsPublished: false,
        winnerId: '',
      };
    }
    return m;
  });

  const analysis = analyzeTournamentState({
    config: {
      ...DEFAULT_CHAMPIONSHIP_CONFIG,
      votingFocusEnabled: true,
      votingFocusScope: 'groups',
      votingFocusGroupId: 'a',
    },
    groups,
    matchups,
    participants,
    votesByContest: {
      o2: { p3: 14, p4: 9 },
    },
  });

  assert.equal(analysis.pendingWinnerInferences.length, 1);
  assert.equal(analysis.pendingWinnerInferences[0].matchupId, 'o2');
  assert.equal(analysis.pendingWinnerInferences[0].winnerId, 'p3');

  assert.ok(analysis.pendingAutoAdvances.some((a) => a.fromMatchupId === 'o1' && a.toMatchupId === 'q1' && a.slot === 'A' && a.winnerId === 'p1'));
  assert.ok(analysis.pendingAutoAdvances.some((a) => a.fromMatchupId === 'o2' && a.toMatchupId === 'q1' && a.slot === 'B' && a.winnerId === 'p3'));
  assert.equal(analysis.focusOutOfSync, true);
});

test('analyzeTournamentState never infers winner on exact tie and matches resolvable tiebreaker', () => {
  const groups = buildInitialGroups().map((g) => ({
    ...g,
    votingStatus: 'closed' as const,
    resultsPublished: true,
  }));
  const participants = [
    makeParticipant('p1', 'Alice', 'a', 1),
    makeParticipant('p2', 'Bruno', 'b', 1),
  ];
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
  matchups.push({
    id: 'tb-o1',
    stage: 'tiebreaker',
    matchOrder: 99,
    label: 'Desempate: Alice x Bruno',
    participantAId: 'p1',
    participantBId: 'p2',
    votingStatus: 'closed',
    votingOpensAt: '2026-12-01T12:00:00.000Z',
    votingClosesAt: '2026-12-01T12:05:00.000Z',
    allowVoteChange: false,
    resultsPublished: false,
    winnerId: '',
  });

  const analysis = analyzeTournamentState({
    config: DEFAULT_CHAMPIONSHIP_CONFIG,
    groups,
    matchups,
    participants,
    votesByContest: {
      o1: { p1: 12, p2: 12 },
      'tb-o1': { p1: 8, p2: 15 },
    },
  });

  assert.equal(analysis.pendingWinnerInferences.length, 0);
  assert.equal(analysis.pendingAutoAdvances.length, 0);
  assert.equal(analysis.exactTies.length, 1);
  assert.equal(analysis.exactTies[0].contestId, 'o1');
  assert.equal(analysis.resolvableTiebreakers.length, 1);
  assert.equal(analysis.resolvableTiebreakers[0].tiebreakerId, 'tb-o1');
  assert.equal(analysis.resolvableTiebreakers[0].sourceMatchupId, 'o1');
  assert.equal(analysis.resolvableTiebreakers[0].winnerId, 'p2');
});

test('analyzeTournamentState detects champion when final matchup is decided', () => {
  const groups = buildInitialGroups().map((g) => ({
    ...g,
    votingStatus: 'closed' as const,
    resultsPublished: true,
  }));
  const participants = [
    makeParticipant('p1', 'Alice', 'a', 1),
    makeParticipant('p2', 'Bruno', 'b', 1),
  ];
  const matchups: Matchup[] = buildInitialMatchups().map((m) =>
    m.id === 'f1'
      ? {
          ...m,
          participantAId: 'p1',
          participantBId: 'p2',
          votingStatus: 'closed',
          resultsPublished: true,
          winnerId: 'p2',
        }
      : m,
  );

  const analysis = analyzeTournamentState({
    config: DEFAULT_CHAMPIONSHIP_CONFIG,
    groups,
    matchups,
    participants,
    votesByContest: {},
  });

  assert.equal(analysis.activePhase, 'completed');
  assert.equal(analysis.champion?.id, 'p2');
  assert.equal(analysis.champion?.name, 'Bruno');
});

test('pickSmartBracketStage prioritizes open stage, then undecided filled stage, then latest populated stage', () => {
  const base = buildInitialMatchups();

  // Case 1: Oitavas decided, Quartas populated & undecided -> lands on quarterfinals
  const withQuartasReady = base.map((m) => {
    if (m.stage === 'round_of_16') {
      return { ...m, participantAId: 'a', participantBId: 'b', votingStatus: 'closed' as const, winnerId: 'a' };
    }
    if (m.id === 'q1') {
      return { ...m, participantAId: 'a', participantBId: 'c', votingStatus: 'scheduled' as const };
    }
    return m;
  });
  assert.equal(pickSmartBracketStage({ matchups: withQuartasReady, hasRoundOf32: false }), 'quarterfinals');

  // Case 2: Semifinals open -> lands on semifinals
  const withSemiOpen = withQuartasReady.map((m) =>
    m.id === 's1'
      ? { ...m, participantAId: 'a', participantBId: 'd', votingStatus: 'open' as const }
      : m,
  );
  assert.equal(pickSmartBracketStage({ matchups: withSemiOpen, hasRoundOf32: false }), 'semifinals');

  // Case 3: Everything decided up to Final -> lands on final
  const allDecided = base.map((m) => ({
    ...m,
    participantAId: 'a',
    participantBId: 'b',
    votingStatus: 'closed' as const,
    winnerId: 'a',
  }));
  assert.equal(pickSmartBracketStage({ matchups: allDecided, hasRoundOf32: false }), 'final');
});

test('sanitizeAiTournamentAction validates actions and strips invalid payloads', () => {
  assert.deepEqual(
    sanitizeAiTournamentAction({
      action: 'auto_advance',
      stage: 'quarterfinals',
      reason: 'Avançar vencedores decididos.',
    }),
    {
      action: 'auto_advance',
      stage: 'quarterfinals',
      reason: 'Avançar vencedores decididos.',
    },
  );
  assert.equal(sanitizeAiTournamentAction({ action: 'delete_everything' }), undefined);
  assert.equal(sanitizeAiTournamentAction(null), undefined);
  assert.deepEqual(
    sanitizeAiTournamentAction({ action: 'publish_knockout', stage: 'invalid_stage' }),
    { action: 'publish_knockout', stage: undefined, reason: undefined },
  );
});
