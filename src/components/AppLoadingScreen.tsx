import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { RotateCcw } from 'lucide-react';
import { CampJpLogo } from './CampJpLogo';

export type BootPhase = 'connecting' | 'syncing' | 'ready';

export interface AppLoadingScreenProps {
  visible: boolean;
  phase?: BootPhase;
  progress?: number;
  slow?: boolean;
  error?: string | null;
  canSkip?: boolean;
  onRetry?: () => void;
  onEnterNow?: () => void;
  onResetCache?: () => void;
}

const PHASE_COPY: Record<BootPhase, string> = {
  connecting: 'Preparando arena do campeonato',
  syncing: 'Sincronizando chaves e placares',
  ready: 'Tudo pronto',
};

export function AppLoadingScreen({
  visible,
  phase = 'connecting',
  progress = 28,
  slow = false,
  error = null,
  canSkip = false,
  onRetry,
  onEnterNow,
  onResetCache,
}: AppLoadingScreenProps) {
  const prefersReducedMotion = useReducedMotion();
  const safeProgress = Math.max(8, Math.min(100, Math.round(error ? 100 : progress)));
  const statusText = error ? 'Não foi possível concluir a sincronização' : PHASE_COPY[phase];

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          key="camp-app-loading"
          initial={{ opacity: 1 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, transition: { duration: prefersReducedMotion ? 0.08 : 0.18, ease: [0.22, 1, 0.36, 1] } }}
          role={error ? 'alert' : 'status'}
          aria-live={error ? 'assertive' : 'polite'}
          aria-label="Carregando CAMP JP"
          className="camp-loading-screen fixed inset-0 z-[80] flex flex-col items-center justify-center px-6 py-8 select-none overflow-hidden"
        >
          {/* Ambient warm studio key light */}
          <div aria-hidden="true" className="camp-loading-keylight pointer-events-none" />

          {/* Architectural monitor safe-frame registration corners */}
          <div aria-hidden="true" className="pointer-events-none absolute inset-4 sm:inset-7 max-w-6xl mx-auto">
            <span className="camp-frame-corner camp-frame-corner-tl" />
            <span className="camp-frame-corner camp-frame-corner-tr" />
            <span className="camp-frame-corner camp-frame-corner-bl" />
            <span className="camp-frame-corner camp-frame-corner-br" />
          </div>

          <motion.div
            initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0.65, scale: 0.97, y: 4 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 1.01, y: -3 }}
            transition={{ duration: prefersReducedMotion ? 0.08 : 0.2, ease: [0.22, 1, 0.36, 1] }}
            className="relative z-10 flex w-full max-w-sm flex-col items-center text-center"
          >
            {/* Cinema Aperture Ring & Brand Mark */}
            <div className="relative mb-6 flex h-28 w-28 items-center justify-center">
              {/* Outer precision aperture arc */}
              <motion.svg
                aria-hidden="true"
                viewBox="0 0 112 112"
                className="absolute inset-0 h-full w-full"
                animate={
                  prefersReducedMotion || error
                    ? undefined
                    : { rotate: 360 }
                }
                transition={
                  prefersReducedMotion || error
                    ? undefined
                    : { duration: 10, repeat: Infinity, ease: 'linear' }
                }
              >
                <circle
                  cx="56"
                  cy="56"
                  r="52"
                  fill="none"
                  stroke="currentColor"
                  className="text-[var(--camp-border,rgba(251,191,36,0.22))]"
                  strokeWidth="1"
                />
                <circle
                  cx="56"
                  cy="56"
                  r="52"
                  fill="none"
                  stroke="var(--camp-accent,#fbbf24)"
                  strokeWidth="1.75"
                  strokeLinecap="round"
                  strokeDasharray="74 252"
                />
              </motion.svg>

              {/* Inner counter-rotating editorial calibration ring */}
              <motion.svg
                aria-hidden="true"
                viewBox="0 0 112 112"
                className="absolute inset-0 h-full w-full"
                animate={
                  prefersReducedMotion || error
                    ? undefined
                    : { rotate: -360 }
                }
                transition={
                  prefersReducedMotion || error
                    ? undefined
                    : { duration: 16, repeat: Infinity, ease: 'linear' }
                }
              >
                <circle
                  cx="56"
                  cy="56"
                  r="43"
                  fill="none"
                  stroke="var(--camp-accent,#fbbf24)"
                  strokeOpacity="0.4"
                  strokeWidth="1"
                  strokeLinecap="round"
                  strokeDasharray="24 44 10 44"
                />
              </motion.svg>

              {/* Central emblem medallion */}
              <div className="camp-loading-medallion relative flex h-[70px] w-[70px] items-center justify-center rounded-2xl">
                <CampJpLogo size={48} showShadow={false} />
              </div>
            </div>

            {/* Editorial Lockup */}
            <h1 className="font-display text-2xl sm:text-[1.75rem] font-extrabold tracking-tight text-[var(--camp-text,#f5f3ee)]">
              CAMP <span className="text-[var(--camp-accent,#fbbf24)]">JP</span>
            </h1>
            <p className="mt-1 text-xs font-medium text-[var(--camp-text-muted,#a8a29e)]">
              Campeonato Oficial de Edição
            </p>

            {/* NLE Timeline Progress Beam */}
            <div className="mt-6 w-full max-w-[260px]">
              <div
                aria-hidden="true"
                className="relative h-[3px] w-full overflow-hidden rounded-full bg-[var(--camp-border,rgba(255,255,255,0.14))]"
              >
                <motion.div
                  initial={{ scaleX: 0.12 }}
                  animate={{ scaleX: safeProgress / 100 }}
                  transition={{
                    duration: prefersReducedMotion ? 0.1 : 0.48,
                    ease: [0.22, 1, 0.36, 1],
                  }}
                  style={{
                    transformOrigin: 'left center',
                    backgroundColor: error ? '#ef4444' : 'var(--camp-accent, #fbbf24)',
                  }}
                  className="h-full w-full rounded-full"
                />
              </div>

              <p className="mt-3 text-xs text-[var(--camp-text-muted,#a8a29e)] flex items-center justify-center gap-1.5">
                <span className={error ? 'text-red-400 font-medium' : undefined}>{statusText}</span>
                {!error && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums text-[var(--camp-text,#f5f3ee)]">
                      {safeProgress}%
                    </span>
                  </>
                )}
              </p>
            </div>

            {/* Recovery & Escape Controls (never trap the user) */}
            <AnimatePresence>
              {(slow || error) && (
                <motion.div
                  initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 4 }}
                  transition={{ duration: 0.2 }}
                  className="mt-6 w-full rounded-xl border border-[var(--camp-border,rgba(251,191,36,0.22))] bg-[var(--camp-surface,#0b0b0e)]/95 p-4 text-center shadow-xl"
                >
                  <p className="text-xs leading-relaxed text-[var(--camp-text-muted,#a8a29e)] break-words">
                    {error
                      ? error
                      : 'A conexão está demorando um pouco mais que o habitual. Você pode aguardar ou entrar agora.'}
                  </p>

                  <div className="mt-3.5 flex flex-wrap items-center justify-center gap-2">
                    {onRetry && (
                      <button
                        type="button"
                        onClick={onRetry}
                        className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg bg-[var(--camp-accent,#fbbf24)] px-4 py-2 text-xs font-bold text-[var(--camp-accent-contrast,#09090b)] transition-opacity hover:opacity-90"
                      >
                        <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                        Tentar novamente
                      </button>
                    )}

                    {canSkip && onEnterNow && (
                      <button
                        type="button"
                        onClick={onEnterNow}
                        className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-[var(--camp-border-strong,rgba(251,191,36,0.45))] px-4 py-2 text-xs font-semibold text-[var(--camp-text,#f5f3ee)] transition-colors hover:bg-[var(--camp-accent-bg-1,rgba(251,191,36,0.1))]"
                      >
                        Entrar agora
                      </button>
                    )}

                    {error && onResetCache && (
                      <button
                        type="button"
                        onClick={onResetCache}
                        className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-[var(--camp-border,rgba(255,255,255,0.18))] px-3.5 py-2 text-xs font-medium text-[var(--camp-text-muted,#a8a29e)] transition-colors hover:text-[var(--camp-text,#f5f3ee)]"
                      >
                        Limpar cache
                      </button>
                    )}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
