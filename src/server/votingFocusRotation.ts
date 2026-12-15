import type { ChampionshipConfig } from '../types/championship.js';

export const MIN_VOTING_FOCUS_INTERVAL_MINUTES = 1;
export const MAX_VOTING_FOCUS_INTERVAL_MINUTES = 1440;
export const DEFAULT_VOTING_FOCUS_INTERVAL_MINUTES = 10;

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
  nowMs: number;
}): ChampionshipConfig {
  const { current, patch, orderedGroupIds, nowMs } = params;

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

  let nextGroupId = requestedGroupId || currentGroupId || orderedGroupIds[0] || 'a';
  if (orderedGroupIds.length > 0 && !orderedGroupIds.includes(nextGroupId)) {
    nextGroupId = orderedGroupIds[0];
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
    requestedGroupId.length > 0 && requestedGroupId !== currentGroupId;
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
