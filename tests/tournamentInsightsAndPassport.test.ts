import assert from 'node:assert/strict';
import test from 'node:test';
import type {
  Group,
  Matchup,
  Participant,
  PublishedResult,
  StandingEntry,
  VoterReceipt,
} from '../src/types/championship';
import {
  computeFanProgress,
  toggleFavoriteParticipantId,
} from '../src/utils/fanPassport';
import {
  computeTournamentHighlights,
  getParticipantJourney,
  matchesParticipantSearch,
} from '../src/utils/tournamentInsights';

function makeGroup(id: string, name: string, votingStatus: Group['votingStatus']): Group {
  return {
    id,
    letter: id.toUpperCase(),
    name,
    order: 1,
    votingStatus,
    votingOpensAt: '',
    votingClosesAt: '',
    allowVoteChange: false,
    resultsPublished: false,
    qualifiedCount: 2,
  };
}

function makeParticipant(id: string, name: string, groupId: string, qualified = false): Participant {
  return {
    id,
    name,
    channelName: `${name} Edits`,
    groupId,
    slotOrder: 1,
    avatarUrl: '',
    editTitle: `Edit de ${name}`,
    description: '',
    youtubeUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    isDemo: false,
    qualified,
  };
}

function makeMatchup(overrides: Partial<Matchup>): Matchup {
  return {
    id: 'o1',
    stage: 'round_of_16',
    matchOrder: 1,
    label: 'Oitava 1',
    participantAId: 'p1',
    participantBId: 'p2',
    winnerId: '',
    votingStatus: 'closed',
    votingOpensAt: '',
    votingClosesAt: '',
    allowVoteChange: false,
    resultsPublished: false,
    ...overrides,
  };
}

function makeStanding(
  participantId: string,
  participantName: string,
  rank: number,
  percentage: number,
  qualified: boolean,
): StandingEntry {
  return {
    participantId,
    participantName,
    editTitle: `Edit de ${participantName}`,
    votes: 0,
    percentage,
    qualified,
    rank,
  };
}

function makePublished(groupId: string, standings: StandingEntry[]): PublishedResult {
  return {
    id: groupId,
    groupId,
    published: true,
    totalVotes: 0,
    standings,
  };
}

test('computeTournamentHighlights retorna estado honesto quando nada foi publicado', () => {
  const highlights = computeTournamentHighlights({
    groups: [makeGroup('a', 'Grupo A', 'open')],
    matchups: [makeMatchup({ id: 'o1', resultsPublished: false })],
    participants: [makeParticipant('p1', 'Alice', 'a'), makeParticipant('p2', 'Bruno', 'a')],
    publishedResults: [],
  });

  assert.equal(highlights.hasAnyPublishedData, false);
  assert.equal(highlights.closestDuel, null);
  assert.equal(highlights.biggestVictory, null);
  assert.equal(highlights.strongestGroupLeader, null);
  assert.equal(highlights.champion, null);
  assert.equal(highlights.openContestsCount, 1);
});

test('computeTournamentHighlights calcula duelo mais acirrado, maior vitória e líder de grupo só por %', () => {
  const groups = [makeGroup('a', 'Grupo A', 'closed'), makeGroup('b', 'Grupo B', 'closed')];
  const matchups = [
    makeMatchup({
      id: 'o1',
      label: 'Oitava 1',
      participantAId: 'p1',
      participantBId: 'p2',
      winnerId: 'p1',
      resultsPublished: true,
    }),
    makeMatchup({
      id: 'q1',
      stage: 'quarterfinals',
      label: 'Quarta 1',
      participantAId: 'p1',
      participantBId: 'p3',
      winnerId: 'p1',
      resultsPublished: true,
    }),
    makeMatchup({
      id: 'f1',
      stage: 'final',
      label: 'Grande Final',
      participantAId: 'p1',
      participantBId: 'p4',
      winnerId: 'p1',
      resultsPublished: true,
    }),
  ];

  const publishedResults: PublishedResult[] = [
    makePublished('a', [
      makeStanding('p1', 'Alice', 1, 46.5, true),
      makeStanding('p2', 'Bruno', 2, 30.0, true),
    ]),
    makePublished('b', [makeStanding('p3', 'Carla', 1, 52.3, true)]),
    makePublished('o1', [
      makeStanding('p1', 'Alice', 1, 51.2, true),
      makeStanding('p2', 'Bruno', 2, 48.8, false),
    ]),
    makePublished('q1', [
      makeStanding('p1', 'Alice', 1, 74.0, true),
      makeStanding('p3', 'Carla', 2, 26.0, false),
    ]),
    makePublished('f1', [
      makeStanding('p1', 'Alice', 1, 61.5, true),
      makeStanding('p4', 'Diego', 2, 38.5, false),
    ]),
  ];

  const h = computeTournamentHighlights({
    groups,
    matchups,
    participants: [
      makeParticipant('p1', 'Alice', 'a', true),
      makeParticipant('p2', 'Bruno', 'a', true),
      makeParticipant('p3', 'Carla', 'b', true),
      makeParticipant('p4', 'Diego', 'b', true),
    ],
    publishedResults,
  });

  assert.equal(h.hasAnyPublishedData, true);
  assert.equal(h.closestDuel?.matchupId, 'o1');
  assert.equal(h.closestDuel?.marginPct, 2.4);
  assert.equal(h.biggestVictory?.matchupId, 'q1');
  assert.equal(h.biggestVictory?.winnerPct, 74);
  assert.equal(h.strongestGroupLeader?.groupId, 'b');
  assert.equal(h.strongestGroupLeader?.leaderName, 'Carla');
  assert.equal(h.champion?.name, 'Alice');
  assert.equal(h.champion?.percentage, 61.5);
});

test('getParticipantJourney monta timeline real e detecta duelo aberto para Arena', () => {
  const groups = [makeGroup('a', 'Grupo A', 'closed')];
  const participants = [
    makeParticipant('p1', 'Alice', 'a', true),
    makeParticipant('p2', 'Bruno', 'a', true),
    makeParticipant('p3', 'Carla', 'a', true),
  ];
  const matchups = [
    makeMatchup({
      id: 'o1',
      label: 'Oitava 1',
      participantAId: 'p1',
      participantBId: 'p2',
      winnerId: 'p1',
      resultsPublished: true,
    }),
    makeMatchup({
      id: 'q1',
      stage: 'quarterfinals',
      label: 'Quarta 1',
      participantAId: 'p1',
      participantBId: 'p3',
      votingStatus: 'open',
      resultsPublished: false,
    }),
  ];
  const publishedResults: PublishedResult[] = [
    makePublished('o1', [
      makeStanding('p1', 'Alice', 1, 58.2, true),
      makeStanding('p2', 'Bruno', 2, 41.8, false),
    ]),
  ];

  const journey = getParticipantJourney({
    participantId: 'p1',
    groups,
    matchups,
    participants,
    publishedResults,
  });

  assert.equal(journey.steps.length, 3);
  assert.equal(journey.steps[0].kind, 'group');
  assert.equal(journey.steps[1].percentage, 58.2);
  assert.equal(journey.steps[1].outcome, 'won');
  assert.equal(journey.steps[2].percentage, null);
  assert.equal(journey.steps[2].outcome, 'open');
  assert.equal(journey.activeOpenMatchup?.id, 'q1');
  assert.equal(journey.activeOpponent?.id, 'p3');
  assert.equal(journey.winsCount, 1);
  assert.equal(journey.isChampion, false);
});

test('fanPassport gerencia favoritos sem duplicatas e calcula progresso só em disputas abertas', () => {
  const step1 = toggleFavoriteParticipantId([], 'p1');
  assert.deepEqual(step1.ids, ['p1']);
  assert.equal(step1.added, true);

  const step2 = toggleFavoriteParticipantId(step1.ids, 'p2');
  assert.deepEqual(step2.ids, ['p2', 'p1']);

  const step3 = toggleFavoriteParticipantId(step2.ids, 'p1');
  assert.deepEqual(step3.ids, ['p2']);
  assert.equal(step3.added, false);

  const groups = [makeGroup('a', 'Grupo A', 'open'), makeGroup('b', 'Grupo B', 'closed')];
  const matchups = [
    makeMatchup({ id: 'o1', label: 'Oitava 1', votingStatus: 'open' }),
    makeMatchup({
      id: 'o2',
      label: 'Oitava 2',
      participantAId: '',
      participantBId: '',
      votingStatus: 'open',
    }),
  ];
  const receipt: VoterReceipt = {
    id: 'r1',
    groupId: 'a',
    participantId: 'p1',
    voterId: 'v1',
    votedAt: '2026-12-01T00:00:00Z',
  };

  const progress = computeFanProgress({
    groups,
    matchups,
    receipts: { a: receipt },
  });

  assert.equal(progress.totalOpenContests, 2);
  assert.equal(progress.votedOpenContests, 1);
  assert.equal(progress.pendingOpenContests.length, 1);
  assert.equal(progress.pendingOpenContests[0].id, 'o1');
  assert.equal(progress.completionPct, 50);
  assert.equal(progress.totalReceiptsCount, 1);
});

test('matchesParticipantSearch busca sem diferenciar acentos por nome, canal e edit', () => {
  const editor: Participant = {
    ...makeParticipant('p1', 'João Pedro', 'a', false),
    channelName: 'Épica Edições',
    editTitle: 'Transição Futurista AMV',
  };

  assert.equal(matchesParticipantSearch(editor, ''), true);
  assert.equal(matchesParticipantSearch(editor, 'joao'), true);
  assert.equal(matchesParticipantSearch(editor, 'epica'), true);
  assert.equal(matchesParticipantSearch(editor, 'transicao amv'), true);
  assert.equal(matchesParticipantSearch(editor, 'inexistente'), false);
});
