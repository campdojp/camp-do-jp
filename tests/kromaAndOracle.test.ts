import assert from 'node:assert/strict';
import test from 'node:test';
import {
  compactAiHistory,
  detectAiRequestIntent,
  sanitizeCustomSiteTheme,
  sanitizeCustomThemeAtmosphere,
} from '../src/server/geminiService.js';
import type { Matchup } from '../src/types/championship.js';
import {
  applyOraclePick,
  compareOraclePicks,
  decodeOracleShareToken,
  encodeOracleShareToken,
  resolveOracleMatchSlots,
  scoreOraclePredictions,
} from '../src/utils/bracketOracle.js';

test('sanitizeCustomThemeAtmosphere preserves valid emoji glyphs and strips control chars', () => {
  const res = sanitizeCustomThemeAtmosphere(
    {
      enabled: true,
      label: 'Halloween\u0000 Oficial\u0007',
      shape: 'glyph',
      glyphs: ['🎃', '🦇', '  ', '🕸️', 'a\u0000b', '👻', '1', '2', '3', '4'],
      colors: ['#ff7518', 'not-a-color', '#a855f7'],
      motion: 'diagonal',
      density: 'rich',
      speed: 99,
      size: 0.05,
      sway: -5,
      wind: 5,
      opacity: 2,
      glow: true,
      twinkle: false,
      spin: true,
      topBarColors: ['#ff7518', '#a855f7', 'bad'],
      interactiveBurst: true,
      burstLabel: 'Soltar sustos\u001b',
    },
    '#fbbf24',
  );

  assert.ok(res);
  assert.equal(res.enabled, true);
  assert.equal(res.label, 'Halloween Oficial');
  assert.equal(res.shape, 'glyph');
  assert.deepEqual(res.glyphs?.slice(0, 3), ['🎃', '🦇', '🕸️']);
  assert.ok((res.glyphs?.length || 0) <= 8);
  assert.equal(res.glyphs?.some((g) => g.includes('\u0000')), false);
  assert.deepEqual(res.colors, ['#ff7518', '#a855f7']);
  assert.equal(res.motion, 'diagonal');
  assert.equal(res.density, 'rich');
  assert.equal(res.speed, 2.4);
  assert.equal(res.size, 0.6);
  assert.equal(res.sway, 0);
  assert.equal(res.wind, 1.2);
  assert.equal(res.opacity, 0.95);
  assert.deepEqual(res.topBarColors, ['#ff7518', '#a855f7']);
  assert.equal(res.burstLabel, 'Soltar sustos');
});

test('sanitizeCustomThemeAtmosphere falls back cleanly when colors are invalid', () => {
  const res = sanitizeCustomThemeAtmosphere(
    {
      enabled: true,
      label: 'Neve',
      shape: 'unknown_shape',
      colors: ['javascript:alert(1)', 'red'],
      motion: 'explode',
      density: 'extreme',
    },
    '#38bdf8',
  );
  assert.ok(res);
  assert.equal(res.shape, 'orb');
  assert.equal(res.motion, 'fall');
  assert.equal(res.density, 'balanced');
  assert.ok(res.colors.includes('#38bdf8'));
});

test('sanitizeCustomSiteTheme preserves atmosphere for custom- and custom_ IDs', () => {
  for (const id of ['custom-sakura-01', 'custom_cyberpunk_9x']) {
    const theme = sanitizeCustomSiteTheme({
      id,
      name: 'Sakura Glow',
      subtitle: 'Pétalas rosas suaves',
      badge: 'IA',
      mode: 'dark',
      bg: '#120812',
      surface: '#201022',
      accent: '#f472b6',
      text: '#fdf2f8',
      atmosphere: {
        enabled: true,
        label: 'Pétalas',
        shape: 'petal',
        colors: ['#f472b6', '#fbcfe8'],
        motion: 'fall',
        density: 'balanced',
      },
    });
    assert.ok(theme, `Expected theme for id ${id}`);
    assert.equal(theme.id, id);
    assert.equal(theme.atmosphere?.shape, 'petal');
    assert.equal(theme.atmosphere?.enabled, true);
  }
});

test('detectAiRequestIntent classifies chat, theme, action, and analysis', () => {
  assert.equal(detectAiRequestIntent('oi'), 'chat');
  assert.equal(detectAiRequestIntent('valeu!'), 'chat');
  assert.equal(detectAiRequestIntent('/tema sakura com pétalas rosas'), 'theme');
  assert.equal(detectAiRequestIntent('crie um tema cyberpunk com chuva neon roxa'), 'theme');
  assert.equal(detectAiRequestIntent('publique os resultados do mata-mata agora'), 'action');
  assert.equal(detectAiRequestIntent('ative o modo manutenção'), 'action');
  assert.equal(detectAiRequestIntent('qual grupo está mais disputado?'), 'analysis');
});

test('compactAiHistory prioritizes newest turns within budget', () => {
  const history = Array.from({ length: 12 }, (_, i) => ({
    role: (i % 2 === 0 ? 'user' : 'assistant') as 'user' | 'assistant',
    text: `MSG_${i}_` + 'x'.repeat(500),
  }));
  const compacted = compactAiHistory(history, 1400);
  const totalChars = compacted.reduce((acc, t) => acc + t.text.length, 0);
  assert.ok(compacted.length >= 2);
  assert.ok(totalChars <= 1600);
  assert.ok(compacted[compacted.length - 1].text.startsWith('MSG_11_'));
});

test('bracketOracle share token round-trips and rejects malformed input', () => {
  const picks = { o1: 'p1', o2: 'p3', q1: 'p1', s1: 'p1', f1: 'p1' };
  const token = encodeOracleShareToken(picks);
  assert.ok(token.length > 0);
  const decoded = decodeOracleShareToken(token);
  assert.deepEqual(decoded, picks);

  assert.equal(decodeOracleShareToken(''), null);
  assert.equal(decodeOracleShareToken('!!!invalid!!!'), null);
  assert.equal(decodeOracleShareToken(encodeURIComponent('no-equals')), null);
});

test('bracketOracle propagates picks, clears stale downstream winners, grades accuracy, and compares', () => {
  const matchups: Matchup[] = [
    {
      id: 'o1',
      stage: 'round_of_16',
      matchOrder: 1,
      label: 'O1',
      participantAId: 'p1',
      participantBId: 'p2',
      votingStatus: 'closed',
      votingOpensAt: '',
      votingClosesAt: '',
      allowVoteChange: false,
      resultsPublished: true,
      winnerId: 'p1',
    },
    {
      id: 'o2',
      stage: 'round_of_16',
      matchOrder: 2,
      label: 'O2',
      participantAId: 'p3',
      participantBId: 'p4',
      votingStatus: 'closed',
      votingOpensAt: '',
      votingClosesAt: '',
      allowVoteChange: false,
      resultsPublished: true,
      winnerId: 'p4',
    },
    {
      id: 'q1',
      stage: 'quarterfinals',
      matchOrder: 1,
      label: 'Q1',
      participantAId: '',
      participantBId: '',
      votingStatus: 'scheduled',
      votingOpensAt: '',
      votingClosesAt: '',
      allowVoteChange: false,
      resultsPublished: false,
      winnerId: '',
    },
  ];
  const byId = new Map(matchups.map((m) => [m.id, m]));

  let picks = applyOraclePick({}, 'o1', 'p1');
  picks = applyOraclePick(picks, 'o2', 'p3');
  picks = applyOraclePick(picks, 'q1', 'p1');
  const slots = resolveOracleMatchSlots('q1', byId, picks);
  assert.deepEqual(slots, { participantAId: 'p1', participantBId: 'p3' });

  // Changing o1 winner from p1 -> p2 must clear stale q1 pick of p1
  const switched = applyOraclePick(picks, 'o1', 'p2');
  assert.equal(switched['q1'], undefined);

  const score = scoreOraclePredictions(picks, matchups);
  assert.equal(score.correct, 1);
  assert.equal(score.wrong, 1);
  assert.equal(score.decidedPicks, 2);
  assert.equal(score.accuracyPct, 50);
  assert.equal(score.pending, 1);

  const cmp = compareOraclePicks(picks, { o1: 'p1', o2: 'p4', q1: 'p1' });
  assert.equal(cmp.comparableCount, 3);
  assert.equal(cmp.sameCount, 2);
  assert.deepEqual(cmp.divergentMatchIds, ['o2']);
});
