import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import {
  BOOT_CACHE_KEY,
  buildCacheBustedUrl,
  canAttemptAutoRecoverReload,
  clearBrowserCachesOnly,
  stripCacheBusterFromUrl,
} from './lib/cacheRecovery';

declare global {
  interface Window {
    __campjpBooted?: boolean;
    __campjpShowBootError?: (message: string) => void;
    __campjpClearBootWatchdog?: () => void;
  }
}

stripCacheBusterFromUrl();

function showFatalBootFallback(message: string) {
  if (typeof window.__campjpShowBootError === 'function') {
    window.__campjpShowBootError(message);
    return;
  }
  const root = document.getElementById('root');
  if (!root || root.dataset.mounted === '1') return;
  try {
    window.localStorage.removeItem(BOOT_CACHE_KEY);
  } catch {
    // ignore storage errors
  }
  root.textContent = message || 'Não foi possível abrir o site agora. Recarregue a página.';
}

// Auto-recover once with cache-busting when deploy updates chunk hashes while an old index.html is open
window.addEventListener('vite:preloadError', (event) => {
  event.preventDefault();
  if (canAttemptAutoRecoverReload()) {
    const nextUrl = buildCacheBustedUrl();
    void Promise.race([
      clearBrowserCachesOnly(),
      new Promise<void>((resolve) => window.setTimeout(resolve, 300)),
    ]).finally(() => {
      window.location.replace(nextUrl);
    });
    return;
  }
  showFatalBootFallback('Nova versão disponível. Clique para limpar o cache e atualizar.');
});

const rootEl = document.getElementById('root');
if (rootEl) {
  try {
    window.__campjpBooted = true;
    window.__campjpClearBootWatchdog?.();
    const root = createRoot(rootEl);
    rootEl.dataset.mounted = '1';
    root.render(<App />);
  } catch (err) {
    window.__campjpBooted = false;
    delete rootEl.dataset.mounted;
    showFatalBootFallback(err instanceof Error ? err.message : 'Falha ao iniciar o CAMP JP.');
  }
}
