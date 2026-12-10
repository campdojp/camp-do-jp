import { Clapperboard, ExternalLink, Trophy, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useState } from 'react';

interface JpEditsEasterEggProps {
  open: boolean;
  onClose: () => void;
}

const DIRECTOR_TAKES = [
  'A edição certa transforma 10 segundos em uma cena inesquecível.',
  'Ritmo, impacto e sound design decidem o campeão do CAMP JP.',
  'Respeita o corte na batida — bem-vindo aos bastidores do @JPEdits00.',
  'Da fase de grupos até a Grande Final, cada frame conta.',
];

function playSlateClapSound() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(680, now);
    osc.frequency.exponentialRampToValueAtTime(110, now + 0.055);
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.065);
    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 120);
  } catch {
    // Ignore browser audio restrictions
  }
}

export function JpEditsEasterEgg({ open, onClose }: JpEditsEasterEggProps) {
  const [takeNumber, setTakeNumber] = useState(1);
  const [clapping, setClapping] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const handleClap = () => {
    playSlateClapSound();
    setClapping(true);
    setTakeNumber((t) => t + 1);
    window.setTimeout(() => setClapping(false), 240);
  };

  const quote = DIRECTOR_TAKES[(takeNumber - 1) % DIRECTOR_TAKES.length];

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          role="dialog"
          aria-modal="true"
          aria-label="Claquete Secreta @JPEdits00"
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 10 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            className="w-full max-w-md border border-zinc-700/90 bg-[#0b0b0e] rounded-sm overflow-hidden shadow-2xl"
          >
            {/* Interactive Cinema Clapperboard Header */}
            <motion.div
              animate={{ rotate: clapping ? -6 : 0 }}
              transition={{ type: 'spring', stiffness: 520, damping: 24 }}
              style={{ transformOrigin: 'left bottom' }}
              className="border-b-2 border-amber-400/80 bg-[repeating-linear-gradient(-45deg,#18181b,#18181b_14px,#f59e0b_14px,#f59e0b_28px)] h-6 relative flex items-center justify-end px-3"
            >
              <button
                type="button"
                onClick={onClose}
                aria-label="Fechar claquete"
                className="p-0.5 rounded-sm bg-[#0b0b0e]/90 text-zinc-200 hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </motion.div>

            <div className="p-6 space-y-5">
              <div className="flex items-center justify-between border-b border-zinc-800/80 pb-4">
                <div className="space-y-0.5">
                  <p className="font-mono-tabular text-[11px] uppercase tracking-wider text-amber-400">
                    CAMP JP · BASTIDORES
                  </p>
                  <h2 className="font-display text-xl font-bold text-white">
                    Claquete do @JPEdits00
                  </h2>
                </div>
                <div className="text-right font-mono-tabular">
                  <p className="text-[10px] text-zinc-500">TAKE</p>
                  <p className="text-2xl font-bold text-amber-400 leading-none">
                    #{String(takeNumber).padStart(2, '0')}
                  </p>
                </div>
              </div>

              <div className="border border-zinc-800 bg-[#050506] p-4 rounded-sm space-y-2">
                <div className="flex items-center gap-2 text-[11px] font-mono-tabular text-zinc-500">
                  <Trophy className="w-3.5 h-3.5 text-amber-400" />
                  <span>CENA OFICIAL · EDIÇÃO CAMPEÃ</span>
                </div>
                <p className="text-sm text-zinc-100 leading-relaxed font-medium">&ldquo;{quote}&rdquo;</p>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <button
                  type="button"
                  onClick={handleClap}
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-sm transition-colors"
                >
                  <Clapperboard className="w-4 h-4" />
                  <span>Bater Claquete</span>
                </button>

                <a
                  href="https://www.youtube.com/@JPEdits00"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-medium text-zinc-200 border border-zinc-700 hover:border-zinc-500 rounded-sm transition-colors"
                >
                  <span>Canal @JPEdits00</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
