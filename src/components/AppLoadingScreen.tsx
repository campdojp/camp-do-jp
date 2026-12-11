import { useEffect, useState } from 'react';

interface AppLoadingScreenProps {
  visible: boolean;
}

export function AppLoadingScreen({ visible }: AppLoadingScreenProps) {
  const [showRecovery, setShowRecovery] = useState(false);

  useEffect(() => {
    if (!visible) {
      setShowRecovery(false);
      return;
    }

    const timeoutId = window.setTimeout(() => setShowRecovery(true), 18000);
    return () => window.clearTimeout(timeoutId);
  }, [visible]);

  if (!visible) return null;

  return (
    <div
      className="camp-loading-screen fixed inset-0 z-[100] flex min-h-[100svh] items-center justify-center overflow-hidden px-6"
      role="status"
      aria-live="polite"
      aria-label="Carregando o CAMP JP"
    >
      <div className="camp-loading-glow camp-loading-glow-one" aria-hidden="true" />
      <div className="camp-loading-glow camp-loading-glow-two" aria-hidden="true" />

      <div className="relative z-10 flex w-full max-w-sm flex-col items-center text-center">
        <div className="mb-9 flex items-center gap-2">
          <span className="font-display text-2xl font-extrabold tracking-[-0.07em] text-white">
            CAMP <span className="text-amber-400">JP</span>
          </span>
          <span className="mt-1 h-1.5 w-1.5 rounded-full bg-amber-400 shadow-[0_0_14px_rgba(251,191,36,0.8)]" />
        </div>

        <div className="camp-loading-orbit mb-7" aria-hidden="true">
          <div className="camp-loading-ring" />
          <div className="camp-loading-core">
            <span className="font-display text-lg font-extrabold tracking-[-0.08em] text-white">
              JP
            </span>
          </div>
        </div>

        <p className="font-display text-lg font-semibold tracking-tight text-white">
          Preparando o campeonato
        </p>
        <p className="mt-2 text-xs leading-relaxed text-zinc-500">
          Carregando os dados e organizando tudo para você.
        </p>

        <div className="mt-7 h-px w-40 overflow-hidden bg-zinc-800">
          <div className="camp-loading-progress h-full w-2/5 bg-amber-400" />
        </div>

        {showRecovery && (
          <div className="mt-7 space-y-3" aria-live="polite">
            <p className="text-xs text-zinc-400">
              Está demorando mais que o normal. Sua conexão pode estar instável.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="rounded-sm border border-zinc-700 px-4 py-2 text-xs font-semibold text-zinc-200 transition-colors hover:border-amber-400/60 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
            >
              Recarregar página
            </button>
          </div>
        )}
      </div>

      <span className="absolute bottom-7 text-[9px] font-medium uppercase tracking-[0.28em] text-zinc-700">
        JP Edits · Campeonato oficial
      </span>
    </div>
  );
}
