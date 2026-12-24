export const BOOT_CACHE_KEY = 'campjp_public_boot_cache_v1';
export const PRELOAD_RELOAD_KEY = 'campjp_preload_reload_ts';

export function buildCacheBustedUrl(): string {
  const url = new URL(window.location.href);
  url.searchParams.set('_cb', String(Date.now()));
  return url.toString();
}

export function stripCacheBusterFromUrl(): void {
  if (typeof window === 'undefined') return;
  try {
    const url = new URL(window.location.href);
    if (!url.searchParams.has('_cb')) return;
    url.searchParams.delete('_cb');
    const clean = `${url.pathname}${url.search}${url.hash}` || '/';
    window.history.replaceState(window.history.state, '', clean);
  } catch {
    // ignore history errors
  }
}

export async function clearBrowserCachesOnly(): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    if ('caches' in window && window.caches?.keys) {
      const keys = await window.caches.keys();
      await Promise.all(keys.map((k) => window.caches.delete(k).catch(() => false)));
    }
  } catch {
    // ignore cache storage errors
  }
}

export function hardResetCacheAndReload(options?: { clearBootCache?: boolean }): void {
  if (typeof window === 'undefined') return;
  const clearBoot = options?.clearBootCache !== false;
  try {
    if (clearBoot) {
      window.localStorage.removeItem(BOOT_CACHE_KEY);
    }
    window.sessionStorage.removeItem(PRELOAD_RELOAD_KEY);
    window.sessionStorage.removeItem('campjp_boot_auto_recover_ts');
  } catch {
    // ignore storage errors
  }

  const targetUrl = buildCacheBustedUrl();
  void Promise.race([
    clearBrowserCachesOnly(),
    new Promise<void>((resolve) => window.setTimeout(resolve, 350)),
  ]).finally(() => {
    window.location.replace(targetUrl);
  });
}

export function canAttemptAutoRecoverReload(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const last = Number(window.sessionStorage.getItem(PRELOAD_RELOAD_KEY) || '0');
    if (Date.now() - last <= 15_000) return false;
    window.sessionStorage.setItem(PRELOAD_RELOAD_KEY, String(Date.now()));
    return true;
  } catch {
    return false;
  }
}
