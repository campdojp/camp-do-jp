import assert from 'node:assert/strict';
import test from 'node:test';
import { prioritizeContextForPrompt } from '../src/server/geminiService.js';
import type {
  ChatIdentitySnapshot,
  Group,
  Matchup,
  Participant,
  VoteRecord,
} from '../src/types/championship.js';
import {
  buildDisqualificationDossier,
  buildVoteForensicsReport,
  computeIpPrefix,
  formatDqDossierForKroma,
  formatVoteForensicsForAiContext,
  normalizeClientIp,
  parseDeviceFingerprint,
  summarizeUserAgent,
} from '../src/utils/voteForensics.js';

function makeParticipant(id: string, name: string): Participant {
  return {
    id,
    name,
    channelName: `@${id}`,
    channelUrl: '',
    groupId: 'a',
    slotOrder: 1,
    avatarUrl: '',
    youtubeUrl: 'https://youtube.com/watch?v=dQw4w9WgXcQ',
    editTitle: `Edit ${name}`,
    description: '',
    isDemo: false,
    qualified: true,
  };
}

function makeQuarterfinal(
  id: string,
  label: string,
  matchOrder: number,
  participantAId: string,
  participantBId: string,
): Matchup {
  return {
    id,
    stage: 'quarterfinals',
    matchOrder,
    label,
    participantAId,
    participantBId,
    votingStatus: 'open',
    votingOpensAt: '',
    votingClosesAt: '',
    allowVoteChange: false,
    resultsPublished: false,
    winnerId: '',
  };
}

test('normalizeClientIp and computeIpPrefix handle IPv4, forwarded chains, ports, and IPv6', () => {
  assert.equal(normalizeClientIp('177.22.45.88, 10.0.0.1'), '177.22.45.88');
  assert.equal(normalizeClientIp('::ffff:192.0.2.55'), '192.0.2.55');
  assert.equal(normalizeClientIp('203.0.113.19:54321'), '203.0.113.19');
  assert.equal(normalizeClientIp('[2001:db8:abcd::1]:443'), '2001:db8:abcd::1');
  assert.equal(normalizeClientIp('unknown'), '');
  assert.equal(normalizeClientIp(undefined), '');

  assert.equal(computeIpPrefix('177.22.45.88'), '177.22.45.0/24');
  assert.equal(computeIpPrefix('2001:db8:abcd:12::5'), '2001:db8:abcd::/48');
});

test('summarizeUserAgent produces readable OS and browser pairs', () => {
  assert.equal(
    summarizeUserAgent(
      'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Mobile Safari/537.36',
    ),
    'Android · Chrome',
  );
  assert.equal(
    summarizeUserAgent(
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
    ),
    'iPhone · Safari',
  );
  assert.equal(
    summarizeUserAgent(
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0.0.0 Safari/537.36 Edg/124.0.0.0',
    ),
    'Windows · Edge',
  );
  assert.equal(summarizeUserAgent('curl/8.4.0'), 'Outro SO · Bot / Script');
});

test('buildVoteForensicsReport detects same-IP duplicates, bursts on legacy votes, and cross-matchup overlap', () => {
  const groups: Group[] = [];
  const participants: Participant[] = [
    makeParticipant('p_tavin', 'Tavin'),
    makeParticipant('p_tz', 'TZ'),
    makeParticipant('p_fenja', 'Fenja'),
    makeParticipant('p_rival', 'Rival'),
  ];
  const matchups: Matchup[] = [
    makeQuarterfinal('q1', 'Quartas 1 — Tavin vs TZ', 1, 'p_tavin', 'p_tz'),
    makeQuarterfinal('q2', 'Quartas 2 — Fenja vs Rival', 2, 'p_fenja', 'p_rival'),
  ];

  const baseMs = Date.parse('2026-07-01T20:00:00.000Z');
  const votes: VoteRecord[] = [
    // Burst of 4 legacy votes without IP within 30s on Tavin (isolated 1-contest voters)
    {
      id: 'q1_v_iso1',
      groupId: 'q1',
      participantId: 'p_tavin',
      voterId: 'v_iso1',
      createdAt: new Date(baseMs).toISOString(),
      updatedAt: new Date(baseMs).toISOString(),
    },
    {
      id: 'q1_v_iso2',
      groupId: 'q1',
      participantId: 'p_tavin',
      voterId: 'v_iso2',
      createdAt: new Date(baseMs + 8_000).toISOString(),
      updatedAt: new Date(baseMs + 8_000).toISOString(),
    },
    {
      id: 'q1_v_iso3',
      groupId: 'q1',
      participantId: 'p_tavin',
      voterId: 'v_iso3',
      createdAt: new Date(baseMs + 18_000).toISOString(),
      updatedAt: new Date(baseMs + 18_000).toISOString(),
    },
    {
      id: 'q1_v_iso4',
      groupId: 'q1',
      participantId: 'p_tavin',
      voterId: 'v_iso4',
      createdAt: new Date(baseMs + 28_000).toISOString(),
      updatedAt: new Date(baseMs + 28_000).toISOString(),
    },

    // Multi-contest voters voting for TZ in q1 AND Fenja in q2, including 3 votes from the SAME IP in q1!
    {
      id: 'q1_v_shared1',
      groupId: 'q1',
      participantId: 'p_tz',
      voterId: 'v_shared1',
      voterIp: '187.44.10.22',
      voterUserAgent: 'Mozilla/5.0 (Linux; Android 14) Chrome/125.0',
      createdAt: new Date(baseMs + 120_000).toISOString(),
      updatedAt: new Date(baseMs + 120_000).toISOString(),
    },
    {
      id: 'q1_v_shared2',
      groupId: 'q1',
      participantId: 'p_tz',
      voterId: 'v_shared2',
      voterIp: '187.44.10.22',
      voterUserAgent: 'Mozilla/5.0 (Linux; Android 14) Chrome/125.0',
      createdAt: new Date(baseMs + 135_000).toISOString(),
      updatedAt: new Date(baseMs + 135_000).toISOString(),
    },
    {
      id: 'q1_v_shared3',
      groupId: 'q1',
      participantId: 'p_tz',
      voterId: 'v_shared3',
      voterIp: '187.44.10.22',
      voterUserAgent: 'Mozilla/5.0 (Windows NT 10.0) Chrome/125.0',
      createdAt: new Date(baseMs + 260_000).toISOString(),
      updatedAt: new Date(baseMs + 260_000).toISOString(),
    },
    {
      id: 'q2_v_shared1',
      groupId: 'q2',
      participantId: 'p_fenja',
      voterId: 'v_shared1',
      voterIp: '187.44.10.22',
      createdAt: new Date(baseMs + 300_000).toISOString(),
      updatedAt: new Date(baseMs + 300_000).toISOString(),
    },
    {
      id: 'q2_v_shared2',
      groupId: 'q2',
      participantId: 'p_fenja',
      voterId: 'v_shared2',
      voterIp: '187.44.10.99',
      createdAt: new Date(baseMs + 420_000).toISOString(),
      updatedAt: new Date(baseMs + 420_000).toISOString(),
    },
  ];

  const report = buildVoteForensicsReport({
    votes,
    groups,
    matchups,
    participants,
    scope: 'quarterfinals',
  });

  assert.equal(report.totalVotesInDb, 9);
  assert.equal(report.scopeVotesCount, 9);
  assert.equal(report.votesWithIpCount, 5);
  assert.equal(report.legacyVotesWithoutIpCount, 4);
  assert.equal(report.sameContestIpDuplicateVotes, 3);
  assert.equal(report.isolatedVotersCount, 5);

  // Burst detection picked up Tavin's 4-vote 28s burst even though those votes lacked IP
  assert.equal(report.burstEvents.length, 1);
  assert.equal(report.burstEvents[0].participantId, 'p_tavin');
  assert.equal(report.burstEvents[0].voteCount, 4);
  assert.equal(report.burstEvents[0].isolatedVotersInBurst, 4);

  // IP cluster picked up 187.44.10.22 with 4 total votes (3 in q1, 1 in q2) and high risk
  assert.equal(report.ipClusters.length, 1);
  assert.equal(report.ipClusters[0].ip, '187.44.10.22');
  assert.equal(report.ipClusters[0].riskLevel, 'high');
  assert.equal(report.ipClusters[0].sameContestDuplicates, 2);
  assert.equal(report.ipClusters[0].distinctVoterIds, 3);

  // Cross-matchup overlap detects TZ (q1) <-> Fenja (q2) sharing 2 voterIds + 1 IP
  const tzToFenja = report.crossMatchupLinks.find(
    (l) => l.sourceParticipantId === 'p_tz' && l.targetParticipantId === 'p_fenja',
  );
  assert.ok(tzToFenja);
  assert.equal(tzToFenja.sharedVoterIds, 2);
  assert.equal(tzToFenja.sharedIps, 1);

  // Search filter isolates by IP cleanly
  const filteredReport = buildVoteForensicsReport({
    votes,
    groups,
    matchups,
    participants,
    scope: 'quarterfinals',
    search: '187.44.10.22',
  });
  assert.equal(filteredReport.matchedLedgerTotal, 4);
  assert.ok(filteredReport.ledger.every((r) => r.voterIp === '187.44.10.22'));

  // AI context formatter includes IP clusters, bursts, and cross-matchup links
  const aiBlock = formatVoteForensicsForAiContext(report);
  assert.ok(aiBlock.includes('IP=187.44.10.22'));
  assert.ok(aiBlock.includes('RAJADAS_RAPIDAS'));
  assert.ok(aiBlock.includes('CORRELACAO_ENTRE_CONFRONTOS'));
});

test('prioritizeContextForPrompt keeps Block 7 Vote IP Forensics ahead of large middle blocks when asked about IPs', () => {
  const filler = 'x'.repeat(2500);
  const rawContext = [
    'ESTADO INTELIGENTE: faseAtual=Quartas de Final',
    '',
    '[1. DADOS PUBLICADOS — confirmados]',
    filler,
    '',
    '[4. DADOS ADMINISTRATIVOS]',
    filler,
    '',
    '[7. AUDITORIA FORENSE DE VOTOS & IPS]',
    'RESUMO_IP_FORENSE: votos=50 | comIP=12 | semIPHistorico=38',
    'IPS_REPETIDOS:',
    '- IP=187.44.10.22 (187.44.10.0/24) [HIGH]: 4 votos',
  ].join('\n');

  const prioritized = prioritizeContextForPrompt(
    rawContext,
    'quais IPs estão suspeitos nas quartas do tavin e fenja?',
    900,
  );
  assert.ok(prioritized.includes('[7. AUDITORIA FORENSE DE VOTOS & IPS]'));
  assert.ok(prioritized.includes('IP=187.44.10.22'));
});

test('parseDeviceFingerprint extracts OS version and distinct browser families', () => {
  const chromeAndroid = parseDeviceFingerprint(
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/125.0.0.0 Mobile Safari/537.36',
  );
  assert.equal(chromeAndroid.os, 'Android');
  assert.equal(chromeAndroid.osVersion, 'Android 14');
  assert.equal(chromeAndroid.browserFamily, 'Chrome');

  const samsungAndroid = parseDeviceFingerprint(
    'Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 SamsungBrowser/25.0 Chrome/121.0.0.0 Mobile Safari/537.36',
  );
  assert.equal(samsungAndroid.os, 'Android');
  assert.equal(samsungAndroid.osVersion, 'Android 14');
  assert.equal(samsungAndroid.browserFamily, 'Samsung Internet');

  const edgeWin = parseDeviceFingerprint(
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0.0.0 Safari/537.36 Edg/124.0.0.0',
  );
  assert.equal(edgeWin.os, 'Windows');
  assert.equal(edgeWin.osVersion, 'Win10/11');
  assert.equal(edgeWin.browserFamily, 'Edge');
});

test('buildDisqualificationDossier identifies same-OS multi-browser collisions, chat UUID matches, and high false-positive Wi-Fi cases', () => {
  const participants: Participant[] = [
    makeParticipant('p_tavin', 'Tavin'),
    makeParticipant('p_tz', 'TZ'),
    makeParticipant('p_fenja', 'Fenja'),
    makeParticipant('p_rival', 'Rival'),
  ];
  const matchups: Matchup[] = [
    makeQuarterfinal('q1', 'Quartas 1 — Tavin vs TZ', 1, 'p_tavin', 'p_tz'),
    makeQuarterfinal('q2', 'Quartas 2 — Fenja vs Rival', 2, 'p_fenja', 'p_rival'),
  ];
  const chatUsers: ChatIdentitySnapshot[] = [
    {
      userUuid: 'uuid_tavin_chat',
      currentName: 'Tavin',
      channelUrl: 'https://youtube.com/@tavin',
      previousNames: ['Tavin Old'],
    },
  ];

  const baseMs = Date.parse('2026-07-02T21:00:00.000Z');
  const votes: VoteRecord[] = [
    // Case A: Same IP + Android 14 + Chrome & Samsung Internet voting twice for Tavin in q1 + matching chat UUID
    {
      id: 'q1_v_multi1',
      groupId: 'q1',
      participantId: 'p_tavin',
      voterId: 'v_multi1',
      voterIp: '190.10.20.30',
      voterUserAgent: 'Mozilla/5.0 (Linux; Android 14; SM-S918B) Chrome/125.0 Mobile Safari/537.36',
      userUuid: 'uuid_tavin_chat',
      createdAt: new Date(baseMs).toISOString(),
      updatedAt: new Date(baseMs).toISOString(),
    },
    {
      id: 'q1_v_multi2',
      groupId: 'q1',
      participantId: 'p_tavin',
      voterId: 'v_multi2',
      voterIp: '190.10.20.30',
      voterUserAgent: 'Mozilla/5.0 (Linux; Android 14; SM-S918B) SamsungBrowser/25.0 Chrome/121.0 Mobile Safari/537.36',
      userUuid: 'uuid_other_browser',
      createdAt: new Date(baseMs + 20_000).toISOString(),
      updatedAt: new Date(baseMs + 20_000).toISOString(),
    },

    // Case B: Shared Wi-Fi / household (iPhone in q1 for TZ + Windows in q2 for Fenja -> 0 same-contest duplicates)
    {
      id: 'q1_v_wifi1',
      groupId: 'q1',
      participantId: 'p_tz',
      voterId: 'v_wifi1',
      voterIp: '200.50.60.70',
      voterUserAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) Version/17.5 Mobile Safari/604.1',
      userUuid: 'uuid_fan_1',
      createdAt: new Date(baseMs + 60_000).toISOString(),
      updatedAt: new Date(baseMs + 60_000).toISOString(),
    },
    {
      id: 'q2_v_wifi2',
      groupId: 'q2',
      participantId: 'p_fenja',
      voterId: 'v_wifi2',
      voterIp: '200.50.60.70',
      voterUserAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/124.0 Safari/537.36 Edg/124.0',
      userUuid: 'uuid_fan_2',
      createdAt: new Date(baseMs + 300_000).toISOString(),
      updatedAt: new Date(baseMs + 300_000).toISOString(),
    },
  ];

  const dossier = buildDisqualificationDossier({
    votes,
    groups: [],
    matchups,
    participants,
    chatUsers,
    scope: 'quarterfinals',
  });

  const multiCluster = dossier.browserCollisionClusters.find((c) => c.ip === '190.10.20.30');
  assert.ok(multiCluster);
  assert.equal(multiCluster.sameOsDifferentBrowser, true);
  assert.equal(multiCluster.sameOsVersionMatch, true);
  assert.equal(multiCluster.sameContestDuplicates, 1);
  assert.equal(multiCluster.falsePositiveRisk, 'baixo');
  assert.equal(multiCluster.possibleEditorMatch?.participantId, 'p_tavin');
  assert.equal(multiCluster.linkedChatIdentities.length, 1);
  assert.equal(multiCluster.linkedChatIdentities[0].matchedParticipantName, 'Tavin');

  const wifiCluster = dossier.browserCollisionClusters.find((c) => c.ip === '200.50.60.70');
  assert.ok(wifiCluster);
  assert.equal(wifiCluster.sameOsDifferentBrowser, false);
  assert.equal(wifiCluster.sameContestDuplicates, 0);
  assert.equal(wifiCluster.falsePositiveRisk, 'alto');

  const tavinAssessment = dossier.editorAssessments.find((e) => e.participantId === 'p_tavin');
  assert.ok(tavinAssessment);
  assert.equal(tavinAssessment.multiBrowserCollisionVotes, 2);
  assert.equal(tavinAssessment.linkedChatUserVotes, 1);
  assert.ok(tavinAssessment.fairnessProtections.some((p) => p.includes('anti-injustiça')));

  const formatted = formatDqDossierForKroma(dossier);
  assert.ok(formatted.includes('[COLISOES DE IP + DISPOSITIVO SEMELHANTE / NAVEGADOR DIFERENTE]'));
  assert.ok(formatted.includes('190.10.20.30'));
  assert.ok(formatted.includes('mesmoSODifNav=true'));
  assert.ok(formatted.includes('Tavin=EDITOR:Tavin'));
});
