import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import * as esbuild from 'esbuild';
import {
  DEFAULT_CHAMPIONSHIP_CONFIG,
  ROUND_OF_16_SEEDS,
  ROUND_OF_32_SEEDS,
  applyParticipantStageVideo,
  buildInitialGroups,
  buildInitialGroups64,
  buildInitialMatchups,
  buildInitialMatchups64,
  extractYouTubeId,
  getKnockoutStagesForFormat,
  getMatchupSeedLabels,
  isSafeHttpUrl,
  resolveParticipantVideoForStage,
} from '../src/config/constants.js';
import { resolveActiveCountdown } from '../src/components/CountdownTimer.js';
import {
  extractErrorMessageFromResponse,
  parseApiJson,
  safeParseResponseJson,
} from '../src/lib/apiResponse.js';
import {
  getCanonicalAuthProjectId,
  isProjectAudienceError,
} from '../src/lib/firebase-admin.js';
import {
  type ApiRequest,
  type ApiResponse,
  classifyAdminTokenError,
  createSignedToken,
  handleAdminVerify,
  signStatelessChallenge,
  signValue,
  verifySameOriginRequest,
  verifySignedToken,
  verifyStatelessChallenge,
  verifySubmittedChallengeProof,
  verifyCronSecretHeader,
} from '../src/server/apiHandlers.js';
import {
  detectExplicitViolation,
  sanitizeAiAnnouncement,
  sanitizeAiConfigPatch,
  sanitizeCustomSiteTheme,
} from '../src/server/geminiService.js';
import {
  buildVoteReminderEmailContent,
  clampFollowUpHours,
  createUnsubscribeToken,
  decryptEmail,
  encryptEmail,
  escapeHtml,
  hashEmail,
  normalizeReminderEmail,
  normalizeReminderPhases,
  verifyUnsubscribeToken,
} from '../src/server/reminderService.js';
import {
  castSandboxVoteInDb,
  deleteSandboxVoteInDb,
  getEnvAdminEmails,
  isEmailAuthorizedAdmin,
  mergeWithDefaultConfig,
  normalizeBeatSyncDifficultyFilter,
  sanitizeBeatSyncPlayerName,
  sanitizeOptionalSafeUrl,
  sanitizePublicConfig,
} from '../src/server/dbService.js';
import {
  applyManualFocusPatch,
  computeAutoFocusCatchUp,
  resolveFocusCandidateIds,
  resolveFocusScope,
  sanitizeVotingFocusIntervalMinutes,
} from '../src/server/votingFocusRotation.js';
import {
  getGroupPublicState,
  getVotingStatusInfo,
  isKnockoutStageUnlocked,
  resolvePreRegistrationSlots,
  resolveRegistrationMode,
} from '../src/utils/votingRules.js';

test('votingFocusRotation: sanitizes intervals and bounds correctly', () => {
  assert.equal(sanitizeVotingFocusIntervalMinutes(10), 10);
  assert.equal(sanitizeVotingFocusIntervalMinutes('20'), 20);
  assert.equal(sanitizeVotingFocusIntervalMinutes(0), 1);
  assert.equal(sanitizeVotingFocusIntervalMinutes(-5), 1);
  assert.equal(sanitizeVotingFocusIntervalMinutes(9999), 1440);
  assert.equal(sanitizeVotingFocusIntervalMinutes('invalid', 15), 15);
});

test('votingFocusRotation: handles enable, switch, pause, resume, and multi-interval catch-up', () => {
  const ordered = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
  const t0 = 1_700_000_000_000;

  // Enable focus with auto-rotate (10 min) on group a
  const enabledCfg = applyManualFocusPatch({
    current: DEFAULT_CHAMPIONSHIP_CONFIG,
    patch: {
      votingFocusEnabled: true,
      votingFocusGroupId: 'a',
      votingFocusAutoRotate: true,
      votingFocusIntervalMinutes: 10,
    },
    orderedGroupIds: ordered,
    nowMs: t0,
  });

  assert.equal(enabledCfg.votingFocusEnabled, true);
  assert.equal(enabledCfg.votingFocusMode, true);
  assert.equal(enabledCfg.votingFocusGroupId, 'a');
  assert.equal(enabledCfg.votingFocusAutoRotate, true);
  assert.equal(enabledCfg.votingFocusAutoPaused, false);
  assert.equal(enabledCfg.votingFocusNextSwitchAtMs, t0 + 10 * 60_000);
  assert.equal(enabledCfg.preRegistrationHidden, true);

  // Pause 3 minutes in -> preserves 7 minutes remaining
  const tPause = t0 + 3 * 60_000;
  const pausedCfg = applyManualFocusPatch({
    current: enabledCfg,
    patch: { votingFocusAutoPaused: true },
    orderedGroupIds: ordered,
    nowMs: tPause,
  });
  assert.equal(pausedCfg.votingFocusAutoPaused, true);
  assert.equal(pausedCfg.votingFocusNextSwitchAtMs, 0);
  assert.equal(pausedCfg.votingFocusRemainingMs, 7 * 60_000);
  assert.equal(
    computeAutoFocusCatchUp({ config: pausedCfg, orderedGroupIds: ordered, nowMs: tPause + 60 * 60_000 }),
    null,
  );

  // Resume 5 minutes later -> keeps 7 minutes remaining from resume time
  const tResume = tPause + 5 * 60_000;
  const resumedCfg = applyManualFocusPatch({
    current: pausedCfg,
    patch: { votingFocusAutoPaused: false },
    orderedGroupIds: ordered,
    nowMs: tResume,
  });
  assert.equal(resumedCfg.votingFocusAutoPaused, false);
  assert.equal(resumedCfg.votingFocusNextSwitchAtMs, tResume + 7 * 60_000);

  // Multi-interval catch-up wrap-around (e.g. from g across 3 intervals -> b)
  const gCfg = applyManualFocusPatch({
    current: resumedCfg,
    patch: { votingFocusGroupId: 'g', votingFocusIntervalMinutes: 20 },
    orderedGroupIds: ordered,
    nowMs: t0,
  });
  // First due at t0 + 20m -> at t0 + 65m, 3 steps elapsed (g -> h -> a -> b)
  const catchUp = computeAutoFocusCatchUp({
    config: gCfg,
    orderedGroupIds: ordered,
    nowMs: t0 + 65 * 60_000,
  });
  assert.ok(catchUp);
  assert.equal(catchUp.switched, true);
  assert.equal(catchUp.elapsedSteps, 3);
  assert.equal(catchUp.nextGroupId, 'b');
  assert.equal(catchUp.nextSwitchAtMs, t0 + 80 * 60_000);
});

test('votingRules: status transitions, registration schedules, pre-reg capacity, and knockout unlock', () => {
  const now = Date.UTC(2026, 11, 16, 12, 0, 0);
  const future = new Date(now + 3600_000).toISOString();
  const past = new Date(now - 3600_000).toISOString();

  assert.equal(
    getVotingStatusInfo({ votingStatus: 'open', votingOpensAt: '', votingClosesAt: '' }, now).effectiveStatus,
    'open',
  );
  assert.equal(
    getVotingStatusInfo({ votingStatus: 'open', votingOpensAt: future, votingClosesAt: '' }, now).effectiveStatus,
    'scheduled',
  );
  assert.equal(
    getVotingStatusInfo({ votingStatus: 'open', votingOpensAt: '', votingClosesAt: past }, now).effectiveStatus,
    'closed',
  );
  assert.equal(
    getVotingStatusInfo({ votingStatus: 'scheduled', votingOpensAt: past, votingClosesAt: future }, now).effectiveStatus,
    'open',
  );

  // Pre-registration auto-closes when capacity is reached
  const preOpen = resolvePreRegistrationSlots(
    {
      preRegistrationOpen: true,
      preRegistrationLimit: 32,
      preRegistrationCount: 12,
      preRegistrationOpensAt: '',
      preRegistrationOpensAtMs: 0,
      preRegistrationHidden: false,
    },
    now,
  );
  assert.equal(preOpen.open, true);
  assert.equal(preOpen.remaining, 20);

  const preFull = resolvePreRegistrationSlots(
    {
      preRegistrationOpen: true,
      preRegistrationLimit: 32,
      preRegistrationCount: 32,
      preRegistrationOpensAt: '',
      preRegistrationOpensAtMs: 0,
      preRegistrationHidden: false,
    },
    now,
  );
  assert.equal(preFull.isFull, true);
  assert.equal(preFull.open, false);

  assert.equal(
    resolveRegistrationMode(
      {
        registrationOpen: false,
        registrationStatus: 'paused',
        registrationOpensAt: past,
        registrationOpensAtMs: now - 1000,
        status: 'open',
      },
      now,
    ),
    'open',
  );

  const groups = buildInitialGroups().map((g) => ({
    ...g,
    votingStatus: 'closed' as const,
    resultsPublished: true,
  }));
  const matchups = buildInitialMatchups();
  assert.equal(isKnockoutStageUnlocked({ knockoutUnlocked: false, status: 'open' }, groups, matchups, false, now), true);
  assert.equal(isKnockoutStageUnlocked({ knockoutUnlocked: false, status: 'open' }, groups, matchups, true, now), false);
  assert.equal(getGroupPublicState(groups[0], false, now).kind, 'published');
});

test('constants: YouTube URL extraction, 32/64 structures, and 16-avos lineage integrity', () => {
  assert.equal(buildInitialGroups().length, 8);
  assert.equal(buildInitialMatchups().length, 15);
  assert.equal(buildInitialGroups64().every((g) => g.qualifiedCount === 4), true);
  const m64 = buildInitialMatchups64();
  assert.equal(m64.length, 31);
  assert.equal(m64.filter((m) => m.stage === 'round_of_32').length, 16);
  assert.equal(m64.filter((m) => m.stage === 'round_of_16').length, 8);
  assert.equal(Object.keys(ROUND_OF_32_SEEDS).length, 16);
  assert.equal(Object.keys(ROUND_OF_16_SEEDS).length, 8);
  assert.equal(getKnockoutStagesForFormat('32_8x4', []).length, 4);
  assert.equal(getKnockoutStagesForFormat('64_8x8', []).length, 5);
  assert.deepEqual(getMatchupSeedLabels('t1', true), { seedA: '1º Grupo A', seedB: '4º Grupo B' });
  assert.deepEqual(getMatchupSeedLabels('o1', true), { seedA: 'Venc. 16-avos 01', seedB: 'Venc. 16-avos 02' });
  assert.deepEqual(getMatchupSeedLabels('o1', false), { seedA: '1º Grupo A', seedB: '2º Grupo B' });
  assert.equal(extractYouTubeId('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(extractYouTubeId('https://youtu.be/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(extractYouTubeId('https://www.youtube.com/shorts/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(extractYouTubeId('javascript:alert(1)'), null);
  assert.equal(isSafeHttpUrl('https://camp-do-jp.vercel.app'), true);
  assert.equal(isSafeHttpUrl('javascript:alert(1)'), false);
});

test('votingFocusRotation: supports round_of_16 (Oitavas) and round_of_32 (16-avos) focus rotation', () => {
  const ordered = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
  const matchups64 = buildInitialMatchups64();
  const t0 = 1_700_000_000_000;

  const oitavasCfg = applyManualFocusPatch({
    current: DEFAULT_CHAMPIONSHIP_CONFIG,
    patch: {
      votingFocusEnabled: true,
      votingFocusScope: 'round_of_16',
      votingFocusAutoRotate: true,
      votingFocusIntervalMinutes: 15,
    },
    orderedGroupIds: ordered,
    matchups: matchups64,
    nowMs: t0,
  });

  assert.equal(resolveFocusScope(oitavasCfg), 'round_of_16');
  assert.equal(oitavasCfg.votingFocusGroupId, 'o1');
  const oitavasCandidates = resolveFocusCandidateIds({
    scope: 'round_of_16',
    orderedGroupIds: ordered,
    matchups: matchups64,
  });
  assert.deepEqual(oitavasCandidates, ['o1', 'o2', 'o3', 'o4', 'o5', 'o6', 'o7', 'o8']);

  const catchUpOitavas = computeAutoFocusCatchUp({
    config: oitavasCfg,
    orderedGroupIds: oitavasCandidates,
    nowMs: t0 + 35 * 60_000,
  });
  assert.ok(catchUpOitavas);
  assert.equal(catchUpOitavas.nextGroupId, 'o3');

  const r32Candidates = resolveFocusCandidateIds({
    scope: 'round_of_32',
    orderedGroupIds: ordered,
    matchups: matchups64,
  });
  assert.equal(r32Candidates.length, 16);
  assert.equal(r32Candidates[0], 't1');
  assert.equal(r32Candidates[15], 't16');
});

test('apiResponse: handles JSON, HTML 502 error bodies, and empty 500 bodies safely', async () => {
  const okRes = new Response(JSON.stringify({ ok: true, count: 32 }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
  const parsed = await parseApiJson<{ ok: boolean; count: number }>(okRes, 'Fallback');
  assert.deepEqual(parsed, { ok: true, count: 32 });

  const html502Res = new Response('<html><body>Bad Gateway</body></html>', {
    status: 502,
    headers: { 'Content-Type': 'text/html' },
  });
  await assert.rejects(
    () => parseApiJson(html502Res, 'Falha no servidor'),
    (err: Error) => err.message.includes('Falha no servidor (HTTP 502)'),
  );

  const empty500 = new Response('', { status: 500 });
  const safeEmpty = await safeParseResponseJson(empty500);
  assert.equal(safeEmpty.data, null);
  assert.equal(
    extractErrorMessageFromResponse(500, safeEmpty.data, safeEmpty.rawText, 'Erro interno'),
    'Erro interno (HTTP 500)',
  );
});

test('server security & auth helpers: HMAC tokens, stateless challenges, proofs, and Firebase error classification', () => {
  const secret = 'test_secret_with_sufficient_length_12345';
  const voterId = 'v_abcdef1234567890';
  const token = createSignedToken(voterId, secret);
  assert.equal(verifySignedToken(token, secret), voterId);
  assert.equal(verifySignedToken(`${voterId}.tampered`, secret), null);
  assert.equal(verifySignedToken(token, 'wrong_secret_1234567890'), null);

  const challengePayload = {
    nonce: '0123456789abcdef0123456789abcdef',
    voterId,
    groupId: 'c',
    expiresAt: Date.now() + 60_000,
  };
  const challengeToken = signStatelessChallenge(challengePayload, secret);
  const decodedChallenge = verifyStatelessChallenge(challengeToken, secret);
  assert.deepEqual(decodedChallenge, challengePayload);
  assert.equal(verifyStatelessChallenge(`${challengeToken}x`, secret), null);

  const nowTs = Date.now().toString();
  const proofSig = signValue(`${voterId}:c:p123:${nowTs}`, secret);
  const proof = `${nowTs}.${proofSig}`;
  assert.equal(
    verifySubmittedChallengeProof({
      challengeProof: proof,
      contestId: 'c',
      participantId: 'p123',
      candidateVoterIds: [voterId],
      secret,
    }),
    true,
  );
  assert.equal(
    verifySubmittedChallengeProof({
      challengeProof: proof,
      contestId: 'd',
      participantId: 'p123',
      candidateVoterIds: [voterId],
      secret,
    }),
    false,
  );

  assert.equal(classifyAdminTokenError({ code: 'auth/id-token-expired' }).statusCode, 401);
  assert.equal(classifyAdminTokenError({ code: 'auth/argument-error' }).statusCode, 401);
  const audMismatch = classifyAdminTokenError({
    code: 'auth/argument-error',
    message: 'Firebase ID token has incorrect "aud" (audience) claim.',
  });
  assert.equal(audMismatch.statusCode, 401);
  assert.ok(audMismatch.message.includes('FIREBASE_PROJECT_ID'));
  assert.equal(classifyAdminTokenError(new Error('network timeout')).statusCode, 503);
  assert.equal(getCanonicalAuthProjectId(), 'gen-lang-client-0974544160');
  assert.equal(
    isProjectAudienceError({ message: 'Firebase ID token has incorrect "aud" (audience) claim.' }),
    true,
  );
  assert.equal(isProjectAudienceError({ message: 'Token expired' }), false);
});

test('Vercel Hobby CJS bundling: <= 12 API functions and clean esbuild CJS output without import.meta.url crashes', async () => {
  const apiDir = path.resolve(process.cwd(), 'api');
  const collectTsFiles = async (dir: string): Promise<string[]> => {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    const files: string[] = [];
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        files.push(...(await collectTsFiles(fullPath)));
      } else if (entry.isFile() && entry.name.endsWith('.ts')) {
        files.push(fullPath);
      }
    }
    return files;
  };

  const apiFiles = await collectTsFiles(apiDir);
  assert.ok(apiFiles.length > 0 && apiFiles.length <= 12, `Expected 1..12 API functions, got ${apiFiles.length}`);

  const buildRes = await esbuild.build({
    entryPoints: apiFiles,
    bundle: true,
    write: false,
    platform: 'node',
    format: 'cjs',
    target: 'node20',
    outdir: 'tmp-vercel-check',
    external: ['pg-native'],
    logLevel: 'silent',
  });

  assert.equal(buildRes.errors.length, 0);
  assert.equal(buildRes.outputFiles.length, apiFiles.length);

  for (const out of buildRes.outputFiles) {
    assert.ok(
      !out.text.includes('import.meta.url'),
      `Bundle ${out.path} contains unsafe import.meta.url for Vercel CJS runtime`,
    );
  }

  // Also verify pure ESM bundling for Vercel NodeNext runtime ("type": "module")
  const esmRes = await esbuild.build({
    entryPoints: apiFiles,
    bundle: true,
    write: false,
    platform: 'node',
    format: 'esm',
    target: 'node20',
    outdir: 'tmp-vercel-esm-check',
    packages: 'external',
    logLevel: 'silent',
  });
  assert.equal(esmRes.errors.length, 0);
  assert.equal(esmRes.outputFiles.length, apiFiles.length);

  // Verify firebase-admin/auth loads cleanly via CommonJS require (no ERR_REQUIRE_ESM on jose/jwks-rsa)
  const { createRequire } = await import('node:module');
  const req = createRequire(import.meta.url);
  const firebaseAuthCjs = req('firebase-admin/auth') as { getAuth?: unknown };
  assert.equal(typeof firebaseAuthCjs.getAuth, 'function');
});

test('Release readiness: vercel.json headers, robots.txt, and .gitignore secret/archive exclusions', async () => {
  const vercelRaw = await fs.readFile(path.resolve(process.cwd(), 'vercel.json'), 'utf8');
  const vercelJson = JSON.parse(vercelRaw) as {
    functions?: Record<string, { maxDuration?: number; includeFiles?: string }>;
    headers?: Array<{ source: string; headers: Array<{ key: string; value: string }> }>;
    rewrites?: Array<{ source: string; destination: string }>;
  };

  assert.equal(vercelJson.functions?.['api/**/*.ts']?.includeFiles, 'firebase-applet-config.json');
  assert.ok(Array.isArray(vercelJson.headers) && vercelJson.headers.length >= 4);
  assert.ok(
    vercelJson.headers.some((h) => h.source === '/api/(.*)' && h.headers.some((x) => x.value.includes('no-store'))),
  );
  assert.ok(
    vercelJson.headers.some(
      (h) => h.source === '/assets/(.*)' && h.headers.some((x) => x.value.includes('immutable')),
    ),
  );
  assert.ok(Array.isArray(vercelJson.rewrites) && vercelJson.rewrites.length > 0);

  const robots = await fs.readFile(path.resolve(process.cwd(), 'public/robots.txt'), 'utf8');
  assert.ok(robots.includes('Disallow: /admin'));
  assert.ok(robots.includes('Disallow: /api/'));

  const gitignore = await fs.readFile(path.resolve(process.cwd(), '.gitignore'), 'utf8');
  assert.ok(gitignore.includes('.env*'));
  assert.ok(gitignore.includes('*.zip'));
});

test('Security fail-closed PoC: strict admin email checks, HTTP 401 verify guard, CSRF Origin/Sec-Fetch-Site, and URL sanitization', async () => {
  const prevAdminEmails = process.env['ADMIN_EMAILS'];
  try {
    process.env['ADMIN_EMAILS'] = ' *, *@gmail.com, invalid-email , CoAdmin@Example.com ';
    assert.deepEqual(getEnvAdminEmails(), ['coadmin@example.com']);

    const randomAuth = await isEmailAuthorizedAdmin('invasor@gmail.com');
    assert.equal(randomAuth.authorized, false);
    assert.equal(randomAuth.role, null);

    const wildcardProbe = await isEmailAuthorizedAdmin('*');
    assert.equal(wildcardProbe.authorized, false);

    const ownerAuth = await isEmailAuthorizedAdmin('EuJotaPeLima@gmail.com');
    assert.equal(ownerAuth.authorized, true);
    assert.equal(ownerAuth.role, 'super_admin');
    assert.equal(ownerAuth.isBootstrapped, true);
  } finally {
    if (prevAdminEmails === undefined) {
      delete process.env['ADMIN_EMAILS'];
    } else {
      process.env['ADMIN_EMAILS'] = prevAdminEmails;
    }
  }

  const createMockRes = () => {
    const headers: Record<string, string | string[]> = {};
    const state = {
      statusCode: 200,
      headers,
      body: '',
      writableEnded: false,
      setHeader(name: string, value: string | string[]) {
        headers[name.toLowerCase()] = value;
      },
      end(chunk?: string) {
        if (chunk) state.body += chunk;
        state.writableEnded = true;
      },
    };
    return state;
  };

  // Unauthenticated /api/admin/verify must fail closed with HTTP 401
  const mockReqNoAuth = { headers: {} } as unknown as ApiRequest;
  const mockResNoAuth = createMockRes();
  await handleAdminVerify(mockReqNoAuth, mockResNoAuth as unknown as ApiResponse);
  assert.equal(mockResNoAuth.statusCode, 401);
  assert.equal(JSON.parse(mockResNoAuth.body).authorized, false);

  // Cross-site request via Sec-Fetch-Site or foreign Origin must fail closed with HTTP 403
  const mockReqCrossSite = {
    headers: { host: 'camp-do-jp.vercel.app', 'sec-fetch-site': 'cross-site' },
  } as unknown as ApiRequest;
  const mockResCrossSite = createMockRes();
  assert.equal(
    verifySameOriginRequest(mockReqCrossSite, mockResCrossSite as unknown as ApiResponse),
    false,
  );
  assert.equal(mockResCrossSite.statusCode, 403);

  const mockReqForeignOrigin = {
    headers: { host: 'camp-do-jp.vercel.app', origin: 'https://evil.example' },
  } as unknown as ApiRequest;
  const mockResForeignOrigin = createMockRes();
  assert.equal(
    verifySameOriginRequest(mockReqForeignOrigin, mockResForeignOrigin as unknown as ApiResponse),
    false,
  );
  assert.equal(mockResForeignOrigin.statusCode, 403);

  const mockReqSameOrigin = {
    headers: {
      host: 'camp-do-jp.vercel.app',
      origin: 'https://camp-do-jp.vercel.app',
      'sec-fetch-site': 'same-origin',
    },
  } as unknown as ApiRequest;
  const mockResSameOrigin = createMockRes();
  assert.equal(
    verifySameOriginRequest(mockReqSameOrigin, mockResSameOrigin as unknown as ApiResponse),
    true,
  );

  // Unsafe URLs must be stripped on server sanitization
  assert.equal(sanitizeOptionalSafeUrl('javascript:alert(1)'), '');
  assert.equal(sanitizeOptionalSafeUrl('data:text/html,<script>alert(1)</script>'), '');
  assert.equal(
    sanitizeOptionalSafeUrl(' https://youtube.com/@JPEdits00 '),
    'https://youtube.com/@JPEdits00',
  );
});

test('Beat-Sync leaderboard sanitization & 5s isolated sandbox vote lifecycle', async () => {
  assert.equal(sanitizeBeatSyncPlayerName('  <script>  JP   Pro  </script> '), 'script JP Pro script');
  assert.ok(sanitizeBeatSyncPlayerName('   @JPEdits00_TopPlayer_ExtraLongName12345  ').length <= 24);
  assert.ok(!sanitizeBeatSyncPlayerName('<img src=x onerror=alert(1)>').includes('<'));

  await assert.rejects(
    () => castSandboxVoteInDb({ contestId: '!!!', participantId: 'p1', ttlSeconds: 5 }),
    /inválido/i,
  );

  const vote = await castSandboxVoteInDb({
    contestId: '__unit_test_o1',
    participantId: '__unit_test_p1',
    voterLabel: 'Unit Test 5s',
    ttlSeconds: 5,
  });
  try {
    assert.ok(vote.id.startsWith('sbx_'));
    assert.equal(vote.contestId, '__unit_test_o1');
    assert.equal(vote.participantId, '__unit_test_p1');
    assert.equal(vote.remainingMs, 5000);
    const deltaMs = Date.parse(vote.expiresAt) - Date.parse(vote.createdAt);
    assert.equal(deltaMs, 5000);
  } finally {
    await deleteSandboxVoteInDb(vote.id);
  }
});

test('Public config zero-leak guard (64 vagas sigilo) & liveStageCue / newYearTeaser normalization', () => {
  const merged = mergeWithDefaultConfig({
    tournamentFormat: '32_8x4',
    secretNewYearRegEnabled: true,
    secretNewYearRegToken: 'TOP_SECRET_TOKEN_64',
    secretNewYearRegLimit: 64,
    secretNewYearRegCount: 19,
    secretNewYearRegTitle: 'Edição Especial · 64 Vagas e 16-avos',
    secretNewYearRegDescription: '8 grupos de 8 editores',
    liveStageCue: {
      active: true,
      preset: 'oitavas_start',
      badge: 'TRANSMISSÃO',
      title: 'Início das Oitavas!',
      subtitle: 'Votação liberada.',
      theme: 'gold',
      ctaRoute: 'javascript:alert(1)',
      durationSec: 999,
      pinned: true,
    },
    newYearTeaser: {
      enabled: true,
      level: 'enigma',
      title: 'Temporada Especial',
      clueCode: 'SIGNO // 2026',
    },
  });

  // Bounds & safe route sanitization on stage cue
  assert.equal(merged.liveStageCue?.durationSec, 60);
  assert.equal(merged.liveStageCue?.ctaRoute, '/chaveamento');
  assert.equal(merged.liveStageCue?.pinned, true);
  assert.equal(merged.newYearTeaser?.level, 'enigma');

  // Public serialization MUST strip token and zero out 64-slot metadata while in 32_8x4 mode
  const pub = sanitizePublicConfig(merged);
  assert.equal(pub.secretNewYearRegToken, '');
  assert.equal(pub.secretNewYearRegEnabled, true);
  assert.equal(pub.secretNewYearRegLimit, 0);
  assert.equal(pub.secretNewYearRegCount, 0);
  assert.equal((pub.secretNewYearRegTitle || '').includes('64'), false);
  assert.equal((pub.secretNewYearRegTitle || '').includes('16-avos'), false);
  assert.equal((pub.secretNewYearRegDescription || '').includes('8 grupos de 8'), false);
});

test('Stage video swaps (Oitavas -> Quartas/Semis inheritance -> Final) & Home showcase fairness defaults', () => {
  const baseParticipant = {
    id: 'p_stage_1',
    name: 'Editor Alpha',
    channelName: '@alpha',
    channelUrl: 'https://youtube.com/@alpha',
    groupId: 'a',
    slotOrder: 1,
    avatarUrl: '',
    bannerUrl: '',
    youtubeUrl: 'https://www.youtube.com/watch?v=AAAAAAAAAAA',
    thumbnailUrl: 'https://i.ytimg.com/vi/AAAAAAAAAAA/hqdefault.jpg',
    editTitle: 'Edit Grupos',
    description: '',
    isDemo: false,
    qualified: true,
  };

  const merged = mergeWithDefaultConfig({
    stageVideoRules: {
      allowStageVideoSwaps: true,
      requireNewEditInOitavas: true,
      requireNewEditInFinal: true,
      inheritPreviousStageEdit: true,
    },
    participantStageVideos: {
      [baseParticipant.id]: {
        round_of_16: {
          youtubeUrl: 'https://www.youtube.com/watch?v=BBBBBBBBBBB',
          editTitle: 'Edit Oitavas',
        },
        final: {
          youtubeUrl: 'https://www.youtube.com/watch?v=CCCCCCCCCCC',
          editTitle: 'Edit Grande Final',
        },
        // Unsafe URL should be sanitized/dropped
        quarterfinals: {
          youtubeUrl: 'javascript:alert(1)',
          editTitle: 'Bad',
        },
      },
    },
  });

  // Home videos showcase is hidden by default to prevent favoring Group A
  assert.equal(merged.hideHomeVideosShowcase, true);
  assert.equal(merged.shuffleHomeVideosShowcase, true);

  // Sanitization strips unsafe stage override URLs
  assert.equal(merged.participantStageVideos?.[baseParticipant.id]?.quarterfinals, undefined);
  assert.equal(
    merged.participantStageVideos?.[baseParticipant.id]?.round_of_16?.youtubeUrl,
    'https://www.youtube.com/watch?v=BBBBBBBBBBB',
  );

  // Groups keeps base video
  const grp = resolveParticipantVideoForStage(baseParticipant, 'groups', merged);
  assert.equal(grp.isStageSwap, false);
  assert.equal(grp.youtubeUrl, baseParticipant.youtubeUrl);

  // Oitavas uses explicit Oitavas edit
  const oit = resolveParticipantVideoForStage(baseParticipant, 'round_of_16', merged);
  assert.equal(oit.isStageSwap, true);
  assert.equal(oit.isInherited, false);
  assert.equal(oit.activeStage, 'round_of_16');
  assert.equal(oit.editTitle, 'Edit Oitavas');

  // Quartas & Semis inherit Oitavas edit automatically
  const qrt = resolveParticipantVideoForStage(baseParticipant, 'quarterfinals', merged);
  assert.equal(qrt.isStageSwap, true);
  assert.equal(qrt.isInherited, true);
  assert.equal(qrt.activeStage, 'round_of_16');
  assert.equal(qrt.youtubeUrl, 'https://www.youtube.com/watch?v=BBBBBBBBBBB');

  // Final uses explicit Final edit
  const fin = applyParticipantStageVideo(baseParticipant, 'final', merged);
  assert.equal(fin.youtubeUrl, 'https://www.youtube.com/watch?v=CCCCCCCCCCC');
  assert.equal(fin.editTitle, 'Edit Grande Final');

  // Disabling swaps globally falls back cleanly to base edit
  const disabledRes = resolveParticipantVideoForStage(baseParticipant, 'final', {
    ...merged,
    stageVideoRules: { ...merged.stageVideoRules!, allowStageVideoSwaps: false },
  });
  assert.equal(disabledRes.isStageSwap, false);
  assert.equal(disabledRes.youtubeUrl, baseParticipant.youtubeUrl);
});

test('Pre-Oitavas: mode keep decision and scheduledStageCues normalization & sanitization', () => {
  const baseParticipant = {
    id: 'p_keep_test',
    name: 'Editor Keep',
    channelName: '@keep',
    channelUrl: 'https://youtube.com/@keep',
    groupId: 'b',
    slotOrder: 1,
    avatarUrl: '',
    bannerUrl: '',
    youtubeUrl: 'https://www.youtube.com/watch?v=11111111111',
    thumbnailUrl: 'https://i.ytimg.com/vi/11111111111/hqdefault.jpg',
    editTitle: 'Edit Base',
    description: '',
    isDemo: false,
    qualified: true,
  };

  const merged = mergeWithDefaultConfig({
    preRegistrationHidden: true,
    participantStageVideos: {
      [baseParticipant.id]: {
        round_of_16: {
          mode: 'keep',
          youtubeUrl: '',
          editTitle: '',
        },
        final: {
          mode: 'swap',
          youtubeUrl: 'https://www.youtube.com/watch?v=22222222222',
          editTitle: 'Edit Final',
        },
      },
    },
    scheduledStageCues: [
      {
        id: 'cue_oitavas_1',
        enabled: true,
        preset: 'oitavas_start',
        label: 'Abertura das Oitavas',
        badge: 'OITAVAS',
        title: 'As Oitavas Vão Começar!',
        subtitle: 'Preparem os votos.',
        theme: 'gold',
        ctaLabel: 'Ir para Oitavas',
        ctaRoute: '/chaveamento',
        scheduledAtIso: '2026-12-20T22:00:00.000Z',
        scheduledAtMs: Date.parse('2026-12-20T22:00:00.000Z'),
        durationSec: 120, // clamped to 60
        pinned: false,
        showCountdownBanner: true,
        autoLaunchAtTime: true,
        showPreAlertMinutes: -5, // clamped to 0
      },
      {
        id: 'cue_unsafe',
        enabled: true,
        preset: 'custom',
        label: 'Unsafe',
        badge: 'TEST',
        title: 'Bad Route',
        subtitle: 'Check route sanitization',
        theme: 'crimson',
        ctaLabel: 'Bad',
        ctaRoute: 'javascript:alert(1)',
        scheduledAtIso: '2026-12-21T22:00:00.000Z',
        scheduledAtMs: Date.parse('2026-12-21T22:00:00.000Z'),
        durationSec: 2, // clamped to 4
        pinned: true,
        showCountdownBanner: false,
        autoLaunchAtTime: false,
      },
    ],
  });

  // preRegistrationHidden preserved cleanly
  assert.equal(merged.preRegistrationHidden, true);

  // mode: 'keep' preserved in config normalization and resolves to base video with decision: 'keep'
  assert.equal(merged.participantStageVideos?.[baseParticipant.id]?.round_of_16?.mode, 'keep');
  const oitRes = resolveParticipantVideoForStage(baseParticipant, 'round_of_16', merged);
  assert.equal(oitRes.decision, 'keep');
  assert.equal(oitRes.isStageSwap, false);
  assert.equal(oitRes.youtubeUrl, baseParticipant.youtubeUrl);

  // Final resolves to swap
  const finRes = resolveParticipantVideoForStage(baseParticipant, 'final', merged);
  assert.equal(finRes.decision, 'swap');
  assert.equal(finRes.isStageSwap, true);
  assert.equal(finRes.youtubeUrl, 'https://www.youtube.com/watch?v=22222222222');

  // scheduledStageCues bounds and unsafe route sanitization
  assert.equal(merged.scheduledStageCues?.length, 2);
  const firstCue = merged.scheduledStageCues?.[0];
  assert.ok(firstCue);
  assert.equal(firstCue.durationSec, 60);
  assert.equal(firstCue.showPreAlertMinutes, 0);
  assert.equal(firstCue.ctaRoute, '/chaveamento');

  const secondCue = merged.scheduledStageCues?.[1];
  assert.ok(secondCue);
  assert.equal(secondCue.durationSec, 4);
  assert.equal(secondCue.ctaRoute, '/chaveamento');

  // Watch-before-vote timer defaults to 15s and clamps cleanly 0..120
  assert.equal(merged.minWatchSecondsBeforeVote, 15);
  assert.equal(
    mergeWithDefaultConfig({ minWatchSecondsBeforeVote: -10 }).minWatchSecondsBeforeVote,
    0,
  );
  assert.equal(
    mergeWithDefaultConfig({ minWatchSecondsBeforeVote: 500 }).minWatchSecondsBeforeVote,
    120,
  );
  assert.equal(
    mergeWithDefaultConfig({ minWatchSecondsBeforeVote: 22 }).minWatchSecondsBeforeVote,
    22,
  );
});

test('Beat-Sync leaderboard difficulty filter normalizes strictly to normal, pro, insane, or all', () => {
  assert.equal(normalizeBeatSyncDifficultyFilter('normal'), 'normal');
  assert.equal(normalizeBeatSyncDifficultyFilter('NORMAL'), 'normal');
  assert.equal(normalizeBeatSyncDifficultyFilter(' pro '), 'pro');
  assert.equal(normalizeBeatSyncDifficultyFilter('insane'), 'insane');
  assert.equal(normalizeBeatSyncDifficultyFilter('all'), 'all');
  assert.equal(normalizeBeatSyncDifficultyFilter(''), 'all');
  assert.equal(normalizeBeatSyncDifficultyFilter(null), 'all');
  assert.equal(normalizeBeatSyncDifficultyFilter(undefined), 'all');
  assert.equal(normalizeBeatSyncDifficultyFilter("insane' OR 1=1--"), 'all');
});

test('Vote reminder encryption, HMAC dedup, unsubscribe tokens, HTML escaping, and CRON auth', () => {
  const testSecret = 'campjp_reminder_unit_test_secret_987654321';
  const email = 'fa@exemplo.com';

  // AES-256-GCM encryption roundtrip & uniqueness (random IV)
  const enc1 = encryptEmail(email, testSecret);
  const enc2 = encryptEmail(email, testSecret);
  assert.notEqual(enc1, enc2);
  assert.ok(!enc1.includes(email));
  assert.ok(!enc1.includes('exemplo.com'));
  assert.equal(decryptEmail(enc1, testSecret), email);
  assert.equal(decryptEmail(enc2, testSecret), email);
  assert.throws(() => decryptEmail(enc1, 'wrong_secret_key_value_123'));

  // Deterministic HMAC email hash for deduplication
  assert.equal(hashEmail('FA@Exemplo.com ', testSecret), hashEmail(email, testSecret));
  assert.notEqual(hashEmail('outro@exemplo.com', testSecret), hashEmail(email, testSecret));

  // Unsubscribe HMAC token verification & tamper rejection
  const remId = 'rem_abc123XYZ789';
  const unsubToken = createUnsubscribeToken(remId, testSecret);
  assert.equal(verifyUnsubscribeToken(unsubToken, testSecret), remId);
  assert.equal(verifyUnsubscribeToken(`${unsubToken}tamper`, testSecret), null);
  assert.equal(verifyUnsubscribeToken(unsubToken, 'wrong_secret_key_value_123'), null);

  // Email validation & phase/hours normalization
  assert.equal(normalizeReminderEmail('  Teste@Gmail.COM  '), 'teste@gmail.com');
  assert.equal(normalizeReminderEmail('invalido'), null);
  assert.equal(normalizeReminderEmail('a@b'), null);
  assert.deepEqual(normalizeReminderPhases(['final', 'invalid_stage', 'quarterfinals']), [
    'final',
    'quarterfinals',
  ]);
  assert.equal(clampFollowUpHours(0), 1);
  assert.equal(clampFollowUpHours(99), 24);
  assert.equal(clampFollowUpHours(3), 3);

  // HTML escaping prevents XSS inside interactive email templates
  const xssPayload = '<script>alert("xss")</script>';
  assert.ok(!escapeHtml(xssPayload).includes('<script>'));
  const content = buildVoteReminderEmailContent({
    phase: 'final',
    contestLabel: xssPayload,
    duelText: 'Editor <A> × "B"',
    kind: 'followup',
    voteUrl: 'https://camp-jp.vercel.app/chaveamento?stage=final',
    unsubscribeUrl: 'https://camp-jp.vercel.app/api/community?view=reminder-unsubscribe&token=abc',
    followUpHours: 3,
  });
  assert.ok(!content.html.includes('<script>'));
  assert.ok(content.html.includes('&lt;script&gt;'));
  assert.ok(content.html.includes('campdojp@gmail.com'));
  assert.ok(content.html.includes('Sua decisão ainda pode mudar o campeão'));
  assert.ok(content.html.includes('Editor &lt;A&gt;'));
  assert.ok(content.html.includes('&quot;B&quot;'));
  assert.ok(content.html.includes('>VS<'));

  // CRON_SECRET verification
  const prevCron = process.env['CRON_SECRET'];
  try {
    process.env['CRON_SECRET'] = 'super_secret_cron_token_2026';
    assert.equal(
      verifyCronSecretHeader({ headers: { authorization: 'Bearer super_secret_cron_token_2026' } } as unknown as ApiRequest),
      true,
    );
    assert.equal(
      verifyCronSecretHeader({ headers: { 'x-cron-secret': 'super_secret_cron_token_2026' } } as unknown as ApiRequest),
      true,
    );
    assert.equal(
      verifyCronSecretHeader({ headers: { authorization: 'Bearer wrong' } } as unknown as ApiRequest),
      false,
    );
    assert.equal(verifyCronSecretHeader({ headers: {} } as unknown as ApiRequest), false);
  } finally {
    if (prevCron === undefined) delete process.env['CRON_SECRET'];
    else process.env['CRON_SECRET'] = prevCron;
  }
});

test('resolveActiveCountdown: groups simultaneous stage matchups instead of showing Confronto 1', () => {
  const now = Date.UTC(2026, 11, 20, 18, 0, 0);
  const closesAt = new Date(now + 2 * 3600_000).toISOString();
  const opensAtFuture = new Date(now + 24 * 3600_000).toISOString();

  const openMatchups = buildInitialMatchups().map((m) =>
    m.stage === 'round_of_16'
      ? {
          ...m,
          votingStatus: 'open' as const,
          votingOpensAt: new Date(now - 3600_000).toISOString(),
          votingClosesAt: closesAt,
        }
      : m,
  );

  const closingCd = resolveActiveCountdown(
    { ...DEFAULT_CHAMPIONSHIP_CONFIG, countdownEndsAt: '' },
    [],
    openMatchups,
    now,
  );
  assert.equal(closingCd.phase, 'until_end');
  assert.equal(closingCd.label, 'Encerramento · Oitavas de Final');
  assert.equal(closingCd.targetIso, closesAt);

  const scheduledMatchups = buildInitialMatchups().map((m) =>
    m.stage === 'quarterfinals'
      ? {
          ...m,
          votingStatus: 'scheduled' as const,
          votingOpensAt: opensAtFuture,
          votingClosesAt: '',
        }
      : { ...m, votingStatus: 'closed' as const, votingOpensAt: '', votingClosesAt: '' },
  );

  const openingCd = resolveActiveCountdown(
    { ...DEFAULT_CHAMPIONSHIP_CONFIG, countdownEndsAt: '' },
    [],
    scheduledMatchups,
    now,
  );
  assert.equal(openingCd.phase, 'until_start');
  assert.equal(openingCd.label, 'Início · Quartas de Final');
  assert.equal(openingCd.targetIso, opensAtFuture);
});

test('No bogus Sunday fallback countdown & strict AI config/announcement sanitization', () => {
  const emptyCd = resolveActiveCountdown(
    { ...DEFAULT_CHAMPIONSHIP_CONFIG, countdownEndsAt: '' },
    [],
    [],
    Date.now(),
  );
  assert.equal(emptyCd.isDefaultCycle, true);
  assert.equal(emptyCd.targetIso, '');

  const patch = sanitizeAiConfigPatch({
    minWatchSecondsBeforeVote: 999,
    liveChatSlowModeSeconds: -5,
    liveChatLocked: true,
    evilField: 'drop table',
    admins: ['hacker@evil.com'],
  });
  assert.ok(patch);
  assert.equal(patch?.minWatchSecondsBeforeVote, 120);
  assert.equal(patch?.liveChatSlowModeSeconds, 0);
  assert.equal(patch?.liveChatLocked, true);
  assert.equal((patch as Record<string, unknown>)['evilField'], undefined);
  assert.equal((patch as Record<string, unknown>)['admins'], undefined);

  const ann = sanitizeAiAnnouncement({
    title: 'Oitavas abertas!',
    message: 'Venha votar nas edits.',
    ctaRoute: 'javascript:alert(1)',
  });
  assert.ok(ann);
  assert.equal(ann?.ctaRoute, '/chaveamento');
});

test('detectExplicitViolation: holds Portuguese profanity & leet-speak bypasses while allowing hype', () => {
  // Explicit profanity & obfuscations must ALWAYS be held locally in < 1ms
  const badMessages = [
    'porra isso ai',
    'p0rr@ mano',
    'v t n c',
    'p.o.r.r.a',
    'vai tomar no cu',
    'filho da p',
    'lixo do caralho',
    'seu arrombado',
  ];
  for (const msg of badMessages) {
    const verdict = detectExplicitViolation(msg);
    assert.ok(verdict, `Deveria reter: "${msg}"`);
    assert.equal(verdict?.action, 'hold');
  }

  // Normal community hype must pass untouched
  const safeMessages = [
    'amassou demais nessa edit!',
    'brabo demais, mereceu ganhar',
    'edit insana no beat',
    'kkkkk muito bom',
    'salve jp, live top',
    'votei no grupo A',
  ];
  for (const msg of safeMessages) {
    const verdict = detectExplicitViolation(msg);
    assert.equal(verdict, null, `Não deveria reter mensagem segura: "${msg}"`);
  }
});

test('sanitizeCustomSiteTheme: validates hex colors, fills safe defaults, and rejects malformed themes', () => {
  assert.equal(sanitizeCustomSiteTheme(null), undefined);
  assert.equal(sanitizeCustomSiteTheme({}), undefined);

  const fallback = sanitizeCustomSiteTheme({ name: 'Fallback', bg: 'not-a-hex' });
  assert.ok(fallback);
  assert.equal(fallback?.bg, '#08090d');
  assert.equal(fallback?.mode, 'dark');

  const valid = sanitizeCustomSiteTheme({
    id: 'custom_neon_blue',
    name: 'Azul Neon Live',
    subtitle: 'Paleta escura vibrante',
    badge: 'Live',
    mode: 'dark',
    bg: '#050a14',
    surface: '#0e1729',
    accent: '#38bdf8',
    text: '#f8fafc',
  });
  assert.ok(valid);
  assert.equal(valid?.name, 'Azul Neon Live');
  assert.equal(valid?.accent, '#38bdf8');
  assert.equal(valid?.mode, 'dark');
  assert.ok(valid?.surfaceAlt?.startsWith('#'));

  const withShortHex = sanitizeCustomSiteTheme({
    name: 'Solar',
    mode: 'light',
    bg: '#fff',
    surface: '#eee',
    accent: '#f50',
    text: '#111',
  });
  assert.ok(withShortHex);
  assert.equal(withShortHex?.mode, 'light');
  assert.ok(withShortHex?.bg?.startsWith('#'));
});

