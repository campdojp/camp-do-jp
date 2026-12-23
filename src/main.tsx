import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

const PRELOAD_RELOAD_KEY = 'campjp_preload_reload_ts';
const BOOT_CACHE_KEY = 'campjp_public_boot_cache_v1';

declare global {
  interface Window {
    __campjpBooted?: boolean;
    __campjpShowBootError?: (message: string) => void;
    __campjpClearBootWatchdog?: () => void;
  }
}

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

// Auto-recover once when deploy updates chunk hashes while an old index.html is open
window.addEventListener('vite:preloadError', (event) => {
  event.preventDefault();
  try {
    const last = Number(window.sessionStorage.getItem(PRELOAD_RELOAD_KEY) || '0');
    if (Date.now() - last > 15_000) {
      window.sessionStorage.setItem(PRELOAD_RELOAD_KEY, String(Date.now()));
      window.location.reload();
      return;
    }
  } catch {
    // ignore storage errors
  }
  showFatalBootFallback('Nova versão disponível. Recarregue para atualizar o site.');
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
