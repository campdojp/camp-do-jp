import { ExternalLink, Film, Scissors, Sparkles, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useState } from 'react';

interface JpEditsEasterEggProps {
  open: boolean;
  timelineMode: boolean;
  onClose: () => void;
  onToggleTimelineMode: () => void;
}

export function JpEditsEasterEgg({
  open,
  timelineMode,
  onClose,
  onToggleTimelineMode,
}: JpEditsEasterEggProps) {
  const [cutCount, setCutCount] = useState(0);
  const [frameOffset, setFrameOffset] = useState(24);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!timelineMode) return;
    const id = window.setInterval(() => {
      setFrameOffset((prev) => (prev + 1) % 24);
    }, 1000 / 8);
    return () => window.clearInterval(id);
  }, [timelineMode]);

  const formattedTimecode = `00:24:${String(cutCount % 60).padStart(2, '0')}:${String(frameOffset).padStart(2, '0')}`;

  return (
    <>
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            role="dialog"
            aria-modal="true"
            aria-label="Modo Diretor @JPEdits00"
            className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.97, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.97, y: 8 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              className="w-full max-w-lg border border-zinc-700/90 bg-[#0b0b0e] rounded-sm overflow-hidden shadow-2xl"
            >
              <div className="px-6 py-4 border-b border-zinc-800 flex items-center justify-between">
                <div className="flex items-center gap-2.5 text-xs text-zinc-300 font-mono-tabular">
                  <Film className="w-4 h-4 text-zinc-200" />
                  <span>DIRECTOR&apos;S CUT · @JPEdits00</span>
                </div>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Fechar easter egg"
                  className="p-1.5 text-zinc-400 hover:text-white rounded-sm transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-6 space-y-5">
                <div className="space-y-2">
                  <p className="font-mono-tabular text-[11px] text-zinc-500">
                    SEQUÊNCIA SECRETA DESBLOQUEADA · 24FPS
                  </p>
                  <h2 className="font-display text-xl font-bold text-white">
                    Bastidores da Edição — JP Edits
                  </h2>
                  <p className="text-xs text-zinc-400 leading-relaxed">
                    Cada corte no ritmo certo muda o jogo. O CAMP JP nasceu para reunir os editores
                    mais afiados da comunidade em torno do canal oficial{' '}
                    <span className="text-zinc-200 font-medium">@JPEdits00</span>.
                  </p>
                </div>

                {/* Animated Mini Timeline Bar */}
                <div className="border border-zinc-800 bg-[#08080a] p-4 rounded-sm space-y-3">
                  <div className="flex items-center justify-between text-[11px] font-mono-tabular text-zinc-400">
                    <span>TIMELINE · MASTER_CAMP_JP.prproj</span>
                    <span className="text-zinc-200">{formattedTimecode}</span>
                  </div>
                  <div className="grid grid-cols-12 gap-1 h-7 items-center">
                    {[
                      'col-span-3',
                      'col-span-2',
                      'col-span-4',
                      'col-span-1',
                      'col-span-2',
                    ].map((span, idx) => (
                      <motion.div
                        key={idx}
                        animate={{ opacity: [0.55, 0.95, 0.55] }}
                        transition={{
                          duration: 2.2,
                          repeat: Infinity,
                          delay: idx * 0.25,
                        }}
                        className={`${span} h-5 rounded-sm border border-zinc-700/80 bg-[#141419] flex items-center px-1.5`}
                      >
                        <span className="font-mono-tabular text-[9px] text-zinc-500 truncate">
                          CUT_{String(idx + 1 + cutCount).padStart(2, '0')}
                        </span>
                      </motion.div>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setCutCount((c) => c + 1)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-zinc-200 border border-zinc-700 hover:border-zinc-500 bg-[#121216] rounded-sm transition-colors"
                    >
                      <Scissors className="w-3.5 h-3.5" />
                      <span>Adicionar corte na batida ({cutCount})</span>
                    </button>

                    <button
                      type="button"
                      onClick={onToggleTimelineMode}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-sm border transition-colors ${
                        timelineMode
                          ? 'bg-zinc-100 border-zinc-100 text-zinc-950'
                          : 'border-zinc-800 text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>{timelineMode ? 'Modo Timecode: Ativo' : 'Ativar Modo Timecode'}</span>
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-zinc-800/80">
                  <a
                    href="https://www.youtube.com/@JPEdits00"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-zinc-100 hover:bg-white text-zinc-950 rounded-sm transition-colors"
                  >
                    <span>Visitar @JPEdits00 no YouTube</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                  <span className="text-[11px] font-mono-tabular text-zinc-500">
                    Dica: digite jp00 / jpedits ou clique 5x em CAMP JP
                  </span>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Subtle Floating Timeline Mode Viewfinder & HUD when toggled on */}
      {timelineMode && (
        <>
          <div
            aria-hidden="true"
            className="pointer-events-none fixed inset-3 z-20 border border-zinc-800/35 rounded-sm"
          />
          <button
            type="button"
            onClick={onToggleTimelineMode}
            title="Clique para desativar Modo Timecode @JPEdits00"
            className="fixed bottom-4 right-4 z-30 border border-zinc-700/80 bg-[#0b0b0e]/95 backdrop-blur-sm px-3 py-1.5 rounded-sm font-mono-tabular text-[11px] text-zinc-300 hover:text-white hover:border-zinc-500 transition-colors flex items-center gap-2 shadow-lg"
          >
            <Film className="w-3 h-3 text-zinc-200" />
            <span>@JPEdits00 · {formattedTimecode}</span>
          </button>
        </>
      )}
    </>
  );
}
