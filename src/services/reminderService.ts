import { parseApiJson } from '../lib/apiResponse';

export type ReminderPhaseKey = 'round_of_16' | 'quarterfinals' | 'semifinals' | 'final';

export interface ReminderPhaseMeta {
  key: ReminderPhaseKey;
  label: string;
  shortLabel: string;
  highlight?: boolean;
}

export const REMINDER_PHASE_OPTIONS: ReminderPhaseMeta[] = [
  { key: 'round_of_16', label: 'Oitavas de Final', shortLabel: 'Oitavas' },
  { key: 'quarterfinals', label: 'Quartas de Final', shortLabel: 'Quartas' },
  { key: 'semifinals', label: 'Semifinais', shortLabel: 'Semis' },
  { key: 'final', label: 'Grande Final', shortLabel: 'Final', highlight: true },
];

export interface ReminderClientStatus {
  subscribed: boolean;
  phases: ReminderPhaseKey[];
  followUpEnabled: boolean;
  followUpHours: number;
  providerConfigured: boolean;
  provider: 'resend' | 'brevo' | 'gmail' | null;
}

export interface LocalReminderPrefs {
  phases: ReminderPhaseKey[];
  followUpEnabled: boolean;
  followUpHours: number;
  browserNotifiedIds: string[];
}

const LOCAL_PREFS_KEY = 'campjp_reminder_prefs_v1';

export function readLocalReminderPrefs(): LocalReminderPrefs {
  if (typeof window === 'undefined') {
    return {
      phases: ['round_of_16', 'quarterfinals', 'semifinals', 'final'],
      followUpEnabled: true,
      followUpHours: 3,
      browserNotifiedIds: [],
    };
  }
  try {
    const raw = window.localStorage.getItem(LOCAL_PREFS_KEY);
    if (!raw) {
      return {
        phases: ['round_of_16', 'quarterfinals', 'semifinals', 'final'],
        followUpEnabled: true,
        followUpHours: 3,
        browserNotifiedIds: [],
      };
    }
    const parsed = JSON.parse(raw) as Partial<LocalReminderPrefs>;
    const valid = new Set<ReminderPhaseKey>([
      'round_of_16',
      'quarterfinals',
      'semifinals',
      'final',
    ]);
    const phases = Array.isArray(parsed.phases)
      ? parsed.phases.filter((p): p is ReminderPhaseKey => valid.has(p as ReminderPhaseKey))
      : [];
    return {
      phases: phases.length > 0 ? phases : ['round_of_16', 'quarterfinals', 'semifinals', 'final'],
      followUpEnabled: parsed.followUpEnabled !== false,
      followUpHours:
        typeof parsed.followUpHours === 'number' && parsed.followUpHours >= 1 && parsed.followUpHours <= 24
          ? Math.round(parsed.followUpHours)
          : 3,
      browserNotifiedIds: Array.isArray(parsed.browserNotifiedIds)
        ? parsed.browserNotifiedIds.slice(-60)
        : [],
    };
  } catch {
    return {
      phases: ['round_of_16', 'quarterfinals', 'semifinals', 'final'],
      followUpEnabled: true,
      followUpHours: 3,
      browserNotifiedIds: [],
    };
  }
}

export function writeLocalReminderPrefs(prefs: LocalReminderPrefs): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      LOCAL_PREFS_KEY,
      JSON.stringify({
        ...prefs,
        browserNotifiedIds: prefs.browserNotifiedIds.slice(-60),
      }),
    );
  } catch {
    // Ignore storage errors
  }
}

export function getBrowserNotificationSupport(): {
  supported: boolean;
  permission: NotificationPermission | 'unsupported';
} {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return { supported: false, permission: 'unsupported' };
  }
  return { supported: true, permission: Notification.permission };
}

export async function registerReminderServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return null;
  try {
    const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
    return reg;
  } catch {
    return null;
  }
}

export async function requestBrowserNotificationPermission(): Promise<{
  granted: boolean;
  permission: NotificationPermission | 'unsupported';
}> {
  const support = getBrowserNotificationSupport();
  if (!support.supported) {
    return { granted: false, permission: 'unsupported' };
  }
  const permission =
    Notification.permission === 'granted'
      ? 'granted'
      : await Notification.requestPermission();
  if (permission === 'granted') {
    await registerReminderServiceWorker();
  }
  return { granted: permission === 'granted', permission };
}

export async function showLocalVoteReminderNotification(params: {
  title: string;
  body: string;
  url?: string;
  tag?: string;
}): Promise<boolean> {
  const support = getBrowserNotificationSupport();
  if (!support.supported || Notification.permission !== 'granted') return false;
  const targetUrl = params.url || '/chaveamento';
  const tag = params.tag || 'campjp-vote-reminder';
  try {
    const reg = await registerReminderServiceWorker();
    if (reg && 'showNotification' in reg) {
      await reg.showNotification(params.title, {
        body: params.body,
        tag,
        data: { url: targetUrl },
        badge: '/favicon.svg',
        icon: '/favicon.svg',
        requireInteraction: false,
      });
      return true;
    }
  } catch {
    // Fallback to window Notification below
  }
  try {
    const notification = new Notification(params.title, {
      body: params.body,
      icon: '/favicon.svg',
      badge: '/favicon.svg',
      tag,
    });
    notification.onclick = () => {
      window.focus();
      window.location.href = targetUrl;
    };
    return true;
  } catch {
    return false;
  }
}

export async function fetchReminderStatus(): Promise<ReminderClientStatus> {
  const res = await fetch('/api/community?view=reminder-status', {
    method: 'GET',
    credentials: 'include',
    cache: 'no-store',
  });
  return parseApiJson<ReminderClientStatus>(res, 'Não foi possível verificar seu lembrete.');
}

export async function subscribeVoteReminder(payload: {
  email: string;
  phases: ReminderPhaseKey[];
  followUpEnabled: boolean;
  followUpHours: number;
}): Promise<ReminderClientStatus> {
  const res = await fetch('/api/community', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      action: 'subscribe-reminder',
      ...payload,
    }),
  });
  const data = await parseApiJson<ReminderClientStatus & { ok?: boolean }>(
    res,
    'Não foi possível ativar o lembrete por e-mail.',
  );
  writeLocalReminderPrefs({
    ...readLocalReminderPrefs(),
    phases: data.phases,
    followUpEnabled: data.followUpEnabled,
    followUpHours: data.followUpHours,
  });
  return data;
}

export async function updateVoteReminderPreferences(payload: {
  phases: ReminderPhaseKey[];
  followUpEnabled: boolean;
  followUpHours: number;
}): Promise<ReminderClientStatus> {
  const res = await fetch('/api/community', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      action: 'update-reminder-prefs',
      ...payload,
    }),
  });
  const data = await parseApiJson<ReminderClientStatus & { ok?: boolean }>(
    res,
    'Não foi possível atualizar suas preferências.',
  );
  writeLocalReminderPrefs({
    ...readLocalReminderPrefs(),
    phases: data.phases,
    followUpEnabled: data.followUpEnabled,
    followUpHours: data.followUpHours,
  });
  return data;
}

export async function unsubscribeVoteReminder(): Promise<void> {
  const res = await fetch('/api/community', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'unsubscribe-reminder' }),
  });
  await parseApiJson<{ ok: boolean }>(res, 'Não foi possível cancelar o lembrete.');
}
