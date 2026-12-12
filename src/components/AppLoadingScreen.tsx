import { AnimatePresence, motion } from 'motion/react';

interface AppLoadingScreenProps {
  visible: boolean;
}

export function AppLoadingScreen({ visible }: AppLoadingScreenProps) {
  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          key="camp-app-loading"
          initial={{ opacity: 1 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, scale: 1.02 }}
          transition={{ duration: 0.56, ease: [0.22, 1, 0.36, 1] }}
          role="status"
          aria-live="polite"
          aria-label="Carregando CAMP JP"
          className="camp-loading-screen fixed inset-0 z-[80] flex flex-col items-center justify-center overflow-hidden px-6 select-none"
        >
          <div aria-hidden="true" className="camp-loading-glow camp-loading-glow-one" />
          <div aria-hidden="true" className="camp-loading-glow camp-loading-glow-two" />

          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
            transition={{ duration: 0.36, ease: [0.22, 1, 0.36, 1] }}
            className="relative flex flex-col items-center gap-6 text-center"
          >
            <div className="camp-loading-orbit">
              <div className="camp-loading-ring" />
              <div className="camp-loading-core">
                <span className="font-display text-sm font-extrabold tracking-wider text-amber-300">
                  JP
                </span>
              </div>
            </div>

            <div className="space-y-1.5">
              <p className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
                CAMP JP
              </p>
              <p className="font-mono-tabular text-[11px] uppercase tracking-[0.18em] text-zinc-400">
                Preparando grupos e edições · @JPEdits00
              </p>
            </div>

            <div className="w-52 h-1 bg-zinc-900/90 border border-zinc-800/80 rounded-full overflow-hidden">
              <div className="camp-loading-progress h-full w-24 bg-gradient-to-r from-amber-500/40 via-amber-400 to-amber-200 rounded-full" />
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
