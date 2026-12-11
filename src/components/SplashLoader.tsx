import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useEffect, useState } from 'react';

interface SplashLoaderProps {
  visible: boolean;
}

const BOOT_PHASES = [
  'Sincronizando chaves A–H',
  'Calibrando cronômetro oficial',
  'Validando registros do campeonato',
];

export function SplashLoader({ visible }: SplashLoaderProps) {
  const prefersReduced = useReducedMotion();
  const [frameTick, setFrameTick] = useState(0);
  const [progress, setProgress] = useState(14);
  const [phaseIdx, setPhaseIdx] = useState(0);

  useEffect(() => {
    if (!visible) return;
    setFrameTick(0);
    setProgress(18);
    setPhaseIdx(0);

    const frameTimer = window.setInterval(() => {
      setFrameTick((prev) => (prev + 1) % 24);
    }, 65);

    const progressTimer = window.setInterval(() => {
      setProgress((prev) => {
        if (prev >= 94) return prev;
        const next = prev + Math.max(2, Math.round((96 - prev) * 0.18));
        if (next >= 70) setPhaseIdx(2);
        else if (next >= 42) setPhaseIdx(1);
        return Math.min(96, next);
      });
    }, 110);

    return () => {
      window.clearInterval(frameTimer);
      window.clearInterval(progressTimer);
    };
  }, [visible]);

  const timecode = `00:00:0${phaseIdx + 1}:${String(frameTick).padStart(2, '0')}`;

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          key="campjp-splash"
          initial={{ opacity: 1 }}
          animate={{ opacity: 1 }}
          exit={{
            opacity: 0,
            transition: { duration: prefersReduced ? 0.12 : 0.35, ease: [0.16, 1, 0.3, 1] },
          }}
          role="status"
          aria-live="polite"
          aria-label="Carregando campeonato CAMP JP"
          className="fixed inset-0 z-[90] bg-[#050506] studio-backdrop flex flex-col justify-between p-5 sm:p-10 select-none overflow-hidden"
        >
          {/* Subtle Architectural Grid & Studio Viewfinder Corners */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 studio-grid-hairline opacity-30"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-4 sm:inset-8 border border-zinc-900/90"
          >
            <span className="absolute -top-px -left-px w-5 h-5 border-t-2 border-l-2 border-amber-400/80" />
            <span className="absolute -top-px -right-px w-5 h-5 border-t-2 border-r-2 border-amber-400/80" />
            <span className="absolute -bottom-px -left-px w-5 h-5 border-b-2 border-l-2 border-amber-400/80" />
            <span className="absolute -bottom-px -right-px w-5 h-5 border-b-2 border-r-2 border-amber-400/80" />
          </div>

          {/* Top Timecode Telemetry Strip */}
          <div className="relative z-10 flex items-center justify-between text-[11px] font-mono-tabular text-zinc-400 px-2 sm:px-4 pt-1">
            <div className="flex items-center gap-3">
              <span className="text-amber-400 font-semibold">@JPEdits00</span>
              <span aria-hidden="true" className="text-zinc-700">
                /
              </span>
              <span className="hidden sm:inline text-zinc-500">ESTÚDIO OFICIAL</span>
            </div>
            <div className="flex items-center gap-3">
              <span className="text-zinc-500">24 FPS</span>
              <span className="text-zinc-200">{timecode}</span>
            </div>
          </div>

          {/* Centered Editorial Wordmark */}
          <motion.div
            initial={prefersReduced ? { opacity: 1 } : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
            className="relative z-10 max-w-xl w-full mx-auto text-center space-y-6 px-4"
          >
            <div className="space-y-3">
              <p className="font-mono-tabular text-[11px] uppercase tracking-[0.26em] text-amber-400">
                Campeonato de Edição de Vídeos
              </p>
              <h1 className="font-display text-5xl sm:text-7xl font-extrabold tracking-tighter text-white leading-none">
                CAMP <span className="text-amber-400">JP</span>
              </h1>
            </div>

            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-xs font-mono-tabular">
                <span className="text-zinc-300">{BOOT_PHASES[phaseIdx]}</span>
                <span className="text-amber-400 font-semibold">{progress}%</span>
              </div>

              {/* NLE Timeline Scrubber Bar */}
              <div className="relative border border-zinc-800/90 bg-[#0b0b0e] p-1.5 rounded-sm">
                <div className="relative h-2 bg-zinc-900 rounded-sm overflow-hidden">
                  <div
                    style={{ width: `${progress}%` }}
                    className="h-full bg-amber-400 transition-all duration-150 ease-out"
                  />
                </div>
              </div>

              <div
                aria-hidden="true"
                className="flex items-center justify-between text-[10px] font-mono-tabular text-zinc-600 pt-0.5"
              >
                <span>00:00</span>
                <span>00:08</span>
                <span>00:16</span>
                <span>00:24</span>
              </div>
            </div>
          </motion.div>

          {/* Bottom Spec Footnote */}
          <div className="relative z-10 flex items-center justify-between text-[11px] font-mono-tabular text-zinc-500 px-2 sm:px-4 pb-1">
            <span>FASE DE GRUPOS (A–H) · MATA-MATA 1º×2º</span>
            <span className="hidden sm:inline text-zinc-400">PRONTO PARA VOTAÇÃO</span>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
