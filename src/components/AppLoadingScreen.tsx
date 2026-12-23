import { AnimatePresence, motion } from 'motion/react';
import { CampJpLogo } from './CampJpLogo';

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
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
          role="status"
          aria-live="polite"
          aria-label="Carregando CAMP JP"
          className="fixed inset-0 z-[80] flex flex-col items-center justify-center bg-[#050506]/95 backdrop-blur-sm px-6 select-none"
        >
          <motion.div
            initial={{ opacity: 0.85, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.98 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            className="flex flex-col items-center gap-3.5 text-center"
          >
            <CampJpLogo size={48} className="animate-pulse" />
            <p className="font-display text-sm font-bold tracking-[0.14em] text-zinc-200 uppercase">
              CAMP <span className="text-amber-400">JP</span>
            </p>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
