import type {
  ChampionshipConfig,
  Matchup,
  VotingFocusScope,
} from '../types/championship.js';

export const MIN_VOTING_FOCUS_INTERVAL_MINUTES = 1;
export const MAX_VOTING_FOCUS_INTERVAL_MINUTES = 1440;
export const DEFAULT_VOTING_FOCUS_INTERVAL_MINUTES = 10;

const VALID_SCOPES: ReadonlySet<VotingFocusScope> = new Set([
  'groups',
  'round_of_32',
  'round_of_16',
  'quarterfinals',
  'semifinals',
  'final',
  'knockout',
]);

export function sanitizeVotingFocusScope(
  raw: unknown,
  fallback: VotingFocusScope = 'groups',
): VotingFocusScope {
  if (typeof raw === 'string') {
    const clean = raw.trim().toLowerCase() as VotingFocusScope;
    if (VALID_SCOPES.has(clean)) return clean;
  }
  return fallback;
}

export function resolveFocusScopeFromTargetId(targetId: string): VotingFocusScope {
  const id = (targetId || '').trim().toLowerCase();
  if (/^t\d+$/.test(id)) return 'round_of_32';
  if (/^o\d+$/.test(id)) return 'round_of_16';
  if (/^q\d+$/.test(id)) return 'quarterfinals';
  if (/^s\d+$/.test(id)) return 'semifinals';
  if (id === 'f1') return 'final';
  return 'groups';
}

export function resolveFocusScope(
  config: Pick<ChampionshipConfig, 'votingFocusScope' | 'votingFocusGroupId'>,
): VotingFocusScope {
  if (config.votingFocusScope && VALID_SCOPES.has(config.votingFocusScope)) {
    return config.votingFocusScope;
  }
  return resolveFocusScopeFromTargetId(config.votingFocusGroupId || '');
}

export function resolveFocusCandidateIds(params: {
  scope: VotingFocusScope;
  orderedGroupIds: string[];
  matchups?: ReadonlyArray<Pick<Matchup, 'id' | 'stage' | 'matchOrder' | 'participantAId' | 'participantBId' | 'votingStatus'>>;
}): string[] {
  const { scope, orderedGroupIds, matchups = [] } = params;
  const sortedMatchups = [...matchups].sort((a, b) => a.matchOrder - b.matchOrder);

  if (scope === 'groups') {
    return orderedGroupIds.length > 0
      ? orderedGroupIds
      : ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
  }

  if (scope === 'round_of_32') {
    const ids = sortedMatchups.filter((m) => m.stage === 'round_of_32').map((m) => m.id);
    return ids.length > 0
      ? ids
      : Array.from({ length: 16 }, (_, i) => `t${i + 1}`);
  }

  if (scope === 'round_of_16') {
    const ids = sortedMatchups.filter((m) => m.stage === 'round_of_16').map((m) => m.id);
    return ids.length > 0
      ? ids
      : Array.from({ length: 8 }, (_, i) => `o${i + 1}`);
  }

  if (scope === 'quarterfinals') {
    const ids = sortedMatchups.filter((m) => m.stage === 'quarterfinals').map((m) => m.id);
    return ids.length > 0 ? ids : ['q1', 'q2', 'q3', 'q4'];
  }

  if (scope === 'semifinals') {
    const ids = sortedMatchups.filter((m) => m.stage === 'semifinals').map((m) => m.id);
    return ids.length > 0 ? ids : ['s1', 's2'];
  }

  if (scope === 'final') {
    const ids = sortedMatchups.filter((m) => m.stage === 'final').map((m) => m.id);
    return ids.length > 0 ? ids : ['f1'];
  }

  // 'knockout': open/populated matchups first, or all non-empty / round_of_16
  const openIds = sortedMatchups.filter((m) => m.votingStatus === 'open').map((m) => m.id);
  if (openIds.length > 0) return openIds;
  const populatedIds = sortedMatchups
    .filter((m) => Boolean(m.participantAId || m.participantBId))
    .map((m) => m.id);
  if (populatedIds.length > 0) return populatedIds;
  const r16Ids = sortedMatchups.filter((m) => m.stage === 'round_of_16').map((m) => m.id);
  return r16Ids.length > 0 ? r16Ids : ['o1', 'o2', 'o3', 'o4', 'o5', 'o6', 'o7', 'o8'];
}

export function sanitizeVotingFocusIntervalMinutes(
  raw: unknown,
  fallback = DEFAULT_VOTING_FOCUS_INTERVAL_MINUTES,
): number {
  const n = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw) : NaN;
  if (!Number.isFinite(n)) return fallback;
  return Math.max(
    MIN_VOTING_FOCUS_INTERVAL_MINUTES,
    Math.min(MAX_VOTING_FOCUS_INTERVAL_MINUTES, Math.round(n)),
  );
}

export interface AutoFocusCatchUpResult {
  nextGroupId: string;
  nextSwitchAtMs: number;
  nextSwitchAt: string;
  lastSwitchedAtMs: number;
  switched: boolean;
  elapsedSteps: number;
}

export function computeAutoFocusCatchUp(params: {
  config: ChampionshipConfig;
  orderedGroupIds: string[];
  nowMs: number;
}): AutoFocusCatchUpResult | null {
  const { config, orderedGroupIds, nowMs } = params;
  if (orderedGroupIds.length === 0) return null;

  const focusEnabled = Boolean(config.votingFocusEnabled ?? config.votingFocusMode);
  if (!focusEnabled || !config.votingFocusAutoRotate || config.votingFocusAutoPaused) {
    return null;
  }

  const intervalMinutes = sanitizeVotingFocusIntervalMinutes(
    config.votingFocusIntervalMinutes,
    DEFAULT_VOTING_FOCUS_INTERVAL_MINUTES,
  );
  const intervalMs = intervalMinutes * 60_000;

  const currentId = (config.votingFocusGroupId || '').trim().toLowerCase();
  const rawIdx = orderedGroupIds.findIndex((id) => id.toLowerCase() === currentId);
  const currentIdx = rawIdx >= 0 ? rawIdx : 0;

  const currentNextMs =
    typeof config.votingFocusNextSwitchAtMs === 'number' && config.votingFocusNextSwitchAtMs > 0
      ? config.votingFocusNextSwitchAtMs
      : 0;

  // If auto-rotate is active without a scheduled timestamp yet, initialize one from now
  if (currentNextMs <= 0) {
    const nextSwitchAtMs = nowMs + intervalMs;
    return {
      nextGroupId: orderedGroupIds[currentIdx],
      nextSwitchAtMs,
      nextSwitchAt: new Date(nextSwitchAtMs).toISOString(),
      lastSwitchedAtMs: config.votingFocusLastSwitchedAtMs || nowMs,
      switched: false,
      elapsedSteps: 0,
    };
  }

  if (nowMs < currentNextMs) {
    return null;
  }

  const overdueMs = nowMs - currentNextMs;
  const elapsedSteps = Math.floor(overdueMs / intervalMs) + 1;
  const nextIdx = (currentIdx + elapsedSteps) % orderedGroupIds.length;
  const nextGroupId = orderedGroupIds[nextIdx];
  const nextSwitchAtMs = currentNextMs + elapsedSteps * intervalMs;
  const lastSwitchedAtMs = nextSwitchAtMs - intervalMs;

  return {
    nextGroupId,
    nextSwitchAtMs,
    nextSwitchAt: new Date(nextSwitchAtMs).toISOString(),
    lastSwitchedAtMs,
    switched: true,
    elapsedSteps,
  };
}

export function applyManualFocusPatch(params: {
  current: ChampionshipConfig;
  patch: Partial<ChampionshipConfig>;
  orderedGroupIds: string[];
  matchups?: ReadonlyArray<Pick<Matchup, 'id' | 'stage' | 'matchOrder' | 'participantAId' | 'participantBId' | 'votingStatus'>>;
  nowMs: number;
}): ChampionshipConfig {
  const { current, patch, orderedGroupIds, matchups = [], nowMs } = params;

  const prevEnabled = Boolean(current.votingFocusEnabled ?? current.votingFocusMode);
  const nextEnabled =
    typeof patch.votingFocusEnabled === 'boolean'
      ? patch.votingFocusEnabled
      : typeof patch.votingFocusMode === 'boolean'
        ? patch.votingFocusMode
        : prevEnabled;

  const requestedGroupId =
    typeof patch.votingFocusGroupId === 'string' && patch.votingFocusGroupId.trim()
      ? patch.votingFocusGroupId.trim().toLowerCase()
      : '';
  const currentGroupId = (current.votingFocusGroupId || '').trim().toLowerCase();

  const prevScope = resolveFocusScope(current);
  const nextScope: VotingFocusScope =
    patch.votingFocusScope !== undefined
      ? sanitizeVotingFocusScope(patch.votingFocusScope, prevScope)
      : requestedGroupId
        ? resolveFocusScopeFromTargetId(requestedGroupId)
        : prevScope;

  const candidateIds =
    nextScope === 'groups'
      ? orderedGroupIds
      : resolveFocusCandidateIds({
          scope: nextScope,
          orderedGroupIds,
          matchups,
        });

  let nextGroupId = requestedGroupId || currentGroupId || candidateIds[0] || 'a';
  if (candidateIds.length > 0 && !candidateIds.includes(nextGroupId)) {
    nextGroupId = candidateIds[0];
  }

  const prevAutoRotate = Boolean(current.votingFocusAutoRotate);
  const nextAutoRotate =
    typeof patch.votingFocusAutoRotate === 'boolean'
      ? patch.votingFocusAutoRotate
      : prevAutoRotate;

  const prevInterval = sanitizeVotingFocusIntervalMinutes(
    current.votingFocusIntervalMinutes,
    DEFAULT_VOTING_FOCUS_INTERVAL_MINUTES,
  );
  const nextInterval = sanitizeVotingFocusIntervalMinutes(
    patch.votingFocusIntervalMinutes ?? prevInterval,
    prevInterval,
  );
  const intervalMs = nextInterval * 60_000;

  const prevPaused = Boolean(current.votingFocusAutoPaused);
  const prevNextMs =
    typeof current.votingFocusNextSwitchAtMs === 'number' && current.votingFocusNextSwitchAtMs > 0
      ? current.votingFocusNextSwitchAtMs
      : 0;
  const prevRemainingMs =
    typeof current.votingFocusRemainingMs === 'number' && current.votingFocusRemainingMs > 0
      ? current.votingFocusRemainingMs
      : 0;

  const groupChangedManually =
    (requestedGroupId.length > 0 && requestedGroupId !== currentGroupId) ||
    nextGroupId !== currentGroupId ||
    nextScope !== prevScope;
  const intervalChanged =
    patch.votingFocusIntervalMinutes !== undefined && nextInterval !== prevInterval;
  const focusJustEnabled = nextEnabled && !prevEnabled;
  const autoRotateJustEnabled = nextAutoRotate && !prevAutoRotate;

  let nextAutoPaused =
    typeof patch.votingFocusAutoPaused === 'boolean'
      ? patch.votingFocusAutoPaused
      : prevPaused;
  let nextSwitchAtMs = prevNextMs;
  let nextRemainingMs = prevRemainingMs;
  let lastSwitchedAtMs = current.votingFocusLastSwitchedAtMs || 0;

  if (groupChangedManually) {
    lastSwitchedAtMs = nowMs;
  }

  if (!nextEnabled || !nextAutoRotate) {
    nextAutoPaused = false;
    nextSwitchAtMs = 0;
    nextRemainingMs = 0;
  } else if (nextAutoPaused) {
    if (!prevPaused || patch.votingFocusAutoPaused === true) {
      if (intervalChanged || groupChangedManually) {
        nextRemainingMs = intervalMs;
      } else if (prevNextMs > nowMs) {
        nextRemainingMs = Math.max(1000, prevNextMs - nowMs);
      } else {
        nextRemainingMs = nextRemainingMs > 0 ? nextRemainingMs : intervalMs;
      }
    } else if (intervalChanged || groupChangedManually) {
      nextRemainingMs = intervalMs;
    }
    nextSwitchAtMs = 0;
  } else {
    // Active and unpaused
    const resumingFromPause = prevPaused && patch.votingFocusAutoPaused === false;
    if (
      focusJustEnabled ||
      autoRotateJustEnabled ||
      groupChangedManually ||
      intervalChanged
    ) {
      nextSwitchAtMs = nowMs + intervalMs;
      nextRemainingMs = 0;
    } else if (resumingFromPause) {
      const resumeDuration =
        prevRemainingMs > 0 ? Math.min(intervalMs, prevRemainingMs) : intervalMs;
      nextSwitchAtMs = nowMs + resumeDuration;
      nextRemainingMs = 0;
    } else if (prevNextMs <= nowMs) {
      nextSwitchAtMs = nowMs + intervalMs;
      nextRemainingMs = 0;
    }
  }

  const nextConfig: ChampionshipConfig = {
    ...current,
    votingFocusEnabled: nextEnabled,
    votingFocusMode: nextEnabled,
    votingFocusScope: nextScope,
    votingFocusGroupId: nextGroupId,
    votingFocusAutoRotate: nextAutoRotate,
    votingFocusAutoPaused: nextAutoPaused,
    votingFocusIntervalMinutes: nextInterval,
    votingFocusNextSwitchAtMs: nextSwitchAtMs,
    votingFocusNextSwitchAt: nextSwitchAtMs > 0 ? new Date(nextSwitchAtMs).toISOString() : '',
    votingFocusRemainingMs: nextRemainingMs,
    votingFocusLastSwitchedAtMs: lastSwitchedAtMs,
  };

  if (typeof patch.votingFocusEnabled === 'boolean' || typeof patch.votingFocusMode === 'boolean') {
    nextConfig.preRegistrationHidden = nextEnabled;
  }

  return nextConfig;
}
