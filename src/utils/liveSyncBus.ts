import type { LiveStageCue, VoterReceipt } from '../types/championship';

export type LiveSyncEvent =
  | { type: 'state-changed'; action?: string; at: number }
  | { type: 'community-changed'; action?: string; at: number }
  | { type: 'receipt-changed'; contestId: string; receipt: VoterReceipt; at: number }
  | { type: 'stage-cue'; cue: LiveStageCue; at: number }
  | { type: 'theme-changed'; themeId: string; at: number };

type Listener = (event: LiveSyncEvent) => void;

const CHANNEL_NAME = 'campjp_live_sync_v1';
const listeners = new Set<Listener>();
const TAB_ID =
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `tab_${Math.random().toString(36).slice(2)}`;

let channel: BroadcastChannel | null = null;

function dispatchLocal(event: LiveSyncEvent) {
  for (const listener of listeners) {
    try {
      listener(event);
    } catch {
      // Ignore individual subscriber errors so bus stays resilient
    }
  }
}

function ensureChannel(): BroadcastChannel | null {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') {
    return null;
  }
  if (channel) return channel;
  try {
    channel = new BroadcastChannel(CHANNEL_NAME);
    channel.onmessage = (ev: MessageEvent<{ sourceTabId?: string; event?: LiveSyncEvent }>) => {
      const payload = ev.data;
      if (!payload || payload.sourceTabId === TAB_ID || !payload.event) return;
      dispatchLocal(payload.event);
    };
  } catch {
    channel = null;
  }
  return channel;
}

export function publishLiveSync(
  event:
    | Omit<Extract<LiveSyncEvent, { type: 'state-changed' }>, 'at'>
    | Omit<Extract<LiveSyncEvent, { type: 'community-changed' }>, 'at'>
    | Omit<Extract<LiveSyncEvent, { type: 'receipt-changed' }>, 'at'>
    | Omit<Extract<LiveSyncEvent, { type: 'stage-cue' }>, 'at'>
    | Omit<Extract<LiveSyncEvent, { type: 'theme-changed' }>, 'at'>,
): void {
  const fullEvent = { ...event, at: Date.now() } as LiveSyncEvent;
  dispatchLocal(fullEvent);
  const ch = ensureChannel();
  if (ch) {
    try {
      ch.postMessage({ sourceTabId: TAB_ID, event: fullEvent });
    } catch {
      // Ignore BroadcastChannel serialization errors
    }
  }
}

export function subscribeLiveSync(listener: Listener): () => void {
  ensureChannel();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
