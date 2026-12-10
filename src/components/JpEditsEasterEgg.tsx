import { ExternalLink, Film, Palette, Scissors, Sparkles, Volume2, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useState } from 'react';

export type StudioLut = 'obsidian' | 'amber' | 'mono';

interface JpEditsEasterEggProps {
  open: boolean;
  timelineMode: boolean;
  colorLut: StudioLut;
  fpsOverlay: 0 | 24 | 60;
  konamiUnlocked: boolean;
  onClose: () => void;
  onToggleTimelineMode: () => void;
  onChangeLut: (lut: StudioLut) => void;
  onCycleFps: () => void;
}

function playCutBeatSound(step: number) {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = step % 4 === 0 ? 'triangle' : 'sine';
    const freqs = [520, 660, 784, 880];
    osc.frequency.setValueAtTime(freqs[step % freqs.length], now);
    osc.frequency.exponentialRampToValueAtTime(140, now + 0.065);
    gain.gain.setValueAtTime(0.11, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.075);
    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 140);
  } catch {
    // Ignore audio context restrictions
  }
}

export function JpEditsEasterEgg({
  open,
  timelineMode,
  colorLut,
  fpsOverlay,
  konamiUnlocked,
  onClose,
  onToggleTimelineMode,
  onChangeLut,
  onCycleFps,
}: JpEditsEasterEggProps) {
  const [cutCount, setCutCount] = useState(0);
  const [frameOffset, setFrameOffset] = useState(24);
  const [soundEnabled, setSoundEnabled] = useState(true);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!timelineMode && fpsOverlay === 0) return;
    const rate = fpsOverlay === 60 ? 12 : 8;
    const id = window.setInterval(() => {
      setFrameOffset((prev) => (prev + 1) % (fpsOverlay === 60 ? 60 : 24));
    }, 1000 / rate);
    return () => window.clearInterval(id);
  }, [timelineMode, fpsOverlay]);

  const effectiveFps = fpsOverlay === 60 ? 60 : 24;
  const formattedTimecode = `00:${effectiveFps}:${String(cutCount % 60).padStart(2, '0')}:${String(
    frameOffset % effectiveFps,
  ).padStart(2, '0')}`;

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
              className="w-full max-w-xl border border-zinc-700/90 bg-[#0b0b0e] rounded-sm overflow-hidden shadow-2xl max-h-[92vh] overflow-y-auto"
            >
              <div className="px-6 py-4 border-b border-zinc-800 flex items-center justify-between">
                <div className="flex items-center gap-2.5 text-xs text-zinc-300 font-mono-tabular">
                  <Film className="w-4 h-4 text-amber-400" />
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
                  <p className="font-mono-tabular text-[11px] text-amber-400">
                    {konamiUnlocked
                      ? 'KONAMI SHOWREEL DESBLOQUEADO · MASTER 4K'
                      : `SEQUÊNCIA SECRETA DESBLOQUEADA · ${effectiveFps}FPS`}
                  </p>
                  <h2 className="font-display text-xl font-bold text-white">
                    Bastidores da Edição — JP Edits
                  </h2>
                  <p className="text-xs text-zinc-400 leading-relaxed">
                    Cada corte no ritmo certo muda o jogo. Ajuste a coloração do estúdio, dispare
                    cortes na batida ou ative o visor de timecode enquanto navega pelo CAMP JP.
                  </p>
                </div>

                {/* Interactive Timeline & Beat Cut */}
                <div className="border border-zinc-800 bg-[#08080a] p-4 rounded-sm space-y-3">
                  <div className="flex items-center justify-between text-[11px] font-mono-tabular text-zinc-400">
                    <span>TIMELINE · MASTER_CAMP_JP.prproj</span>
                    <span className="text-amber-400">{formattedTimecode}</span>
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
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          const next = cutCount + 1;
                          setCutCount(next);
                          if (soundEnabled) playCutBeatSound(next);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-zinc-200 border border-zinc-700 hover:border-amber-400/70 bg-[#121216] rounded-sm transition-colors"
                      >
                        <Scissors className="w-3.5 h-3.5 text-amber-400" />
                        <span>Adicionar corte ({cutCount})</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setSoundEnabled((s) => !s)}
                        title={soundEnabled ? 'Silenciar clique de corte' : 'Ativar som do corte'}
                        className={`p-1.5 rounded-sm border transition-colors ${
                          soundEnabled
                            ? 'border-zinc-700 text-zinc-200 bg-[#121216]'
                            : 'border-zinc-800 text-zinc-500'
                        }`}
                      >
                        <Volume2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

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
                      <span>{timelineMode ? 'Timecode HUD: On' : 'Ativar Timecode HUD'}</span>
                    </button>
                  </div>
                </div>

                {/* Color Grading / LUT + FPS Overlay Controls */}
                <div className="border border-zinc-800 bg-[#08080a] p-4 rounded-sm space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="inline-flex items-center gap-1.5 text-zinc-300 font-medium">
                      <Palette className="w-3.5 h-3.5 text-amber-400" />
                      <span>Color Grading (LUT do Site)</span>
                    </span>
                    <button
                      type="button"
                      onClick={onCycleFps}
                      className="font-mono-tabular text-[11px] px-2.5 py-1 border border-zinc-700 hover:border-zinc-500 rounded-sm text-zinc-200"
                    >
                      FPS Overlay: {fpsOverlay === 0 ? 'Off' : `${fpsOverlay}fps`}
                    </button>
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-xs">
                    {(
                      [
                        { id: 'obsidian', label: 'Obsidian (Padrão)' },
                        { id: 'amber', label: 'Cinema Amber' },
                        { id: 'mono', label: '16mm Mono' },
                      ] as const
                    ).map((lut) => (
                      <button
                        key={lut.id}
                        type="button"
                        onClick={() => onChangeLut(lut.id)}
                        className={`px-3 py-2 rounded-sm border text-center transition-colors ${
                          colorLut === lut.id
                            ? 'bg-amber-400 border-amber-400 text-zinc-950 font-semibold'
                            : 'border-zinc-800 bg-[#121216] text-zinc-300 hover:border-zinc-600'
                        }`}
                      >
                        {lut.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Easter Eggs Map */}
                <div className="border border-zinc-800/80 bg-[#050506] p-3.5 rounded-sm text-[11px] text-zinc-400 space-y-1.5">
                  <p className="font-mono-tabular text-zinc-200">SEGREDOS ESCONDIDOS NO SITE:</p>
                  <p>· Clique 5x seguidas em &quot;CAMP JP&quot; no topo ou em &quot;00:24:00&quot; no rodapé.</p>
                  <p>· Digite &quot;jp00&quot;, &quot;jpedits&quot;, &quot;24fps&quot; ou &quot;60fps&quot; em qualquer página.</p>
                  <p>· Código Konami (↑ ↑ ↓ ↓ ← → ← → B A) desbloqueia Showreel +24 cuts.</p>
                  <p>· No Mata-Mata (/chaveamento), clique 3x no selo &quot;VS&quot; de qualquer duelo.</p>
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
                  <span className="text-[11px] font-mono-tabular text-zinc-500">ESC para fechar</span>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Subtle Floating Timeline Mode Viewfinder & FPS HUD */}
      {(timelineMode || fpsOverlay > 0) && (
        <>
          <div
            aria-hidden="true"
            className="pointer-events-none fixed inset-3 z-20 border border-zinc-800/40 rounded-sm"
          />
          <button
            type="button"
            onClick={() => {
              if (timelineMode) onToggleTimelineMode();
              if (fpsOverlay > 0) onCycleFps();
            }}
            title="Clique para alternar ou desativar o visor @JPEdits00"
            className="fixed bottom-4 right-4 z-30 border border-zinc-700/80 bg-[#0b0b0e]/95 backdrop-blur-sm px-3 py-1.5 rounded-sm font-mono-tabular text-[11px] text-zinc-300 hover:text-white hover:border-zinc-500 transition-colors flex items-center gap-2 shadow-lg"
          >
            <Film className="w-3 h-3 text-amber-400" />
            <span>
              @JPEdits00 · {effectiveFps}.00 FPS · {formattedTimecode}
            </span>
          </button>
        </>
      )}
    </>
  );
}
