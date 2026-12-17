import {
  Clapperboard,
  ExternalLink,
  Film,
  Palette,
  Sparkles,
  Trophy,
  X,
  Zap,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from '../context/RouterContext';
import { playStudioTone, useTheme } from '../context/ThemeContext';

export type EasterEggTab = 'claquete' | 'beatsync' | 'filtros';

interface JpEditsEasterEggProps {
  open: boolean;
  initialTab?: EasterEggTab;
  onClose: () => void;
}

const DIRECTOR_TAKES = [
  'A edição certa transforma 10 segundos em uma cena inesquecível.',
  'Ritmo, impacto e sound design decidem o campeão do CAMP JP.',
  'Respeita o corte na batida — bem-vindo aos bastidores do @JPEdits00.',
  'Da fase de grupos até a Grande Final, cada frame conta.',
  'Edição de Ano Novo vem aí: quem ficou de fora garante prioridade na fila!',
];

const BEST_SCORE_KEY = 'campjp_beatsync_best_v1';

function playBeatTone(
  freqStart: number,
  freqEnd: number,
  duration = 0.065,
  gainPeak = 0.14,
  enabled = true,
) {
  if (!enabled) return;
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
    osc.frequency.setValueAtTime(freqStart, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), now + duration * 0.85);
    gain.gain.setValueAtTime(gainPeak, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.01);
    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, Math.round(duration * 1000) + 80);
  } catch {
    // Ignore browser audio restrictions
  }
}

export function JpEditsEasterEgg({
  open,
  initialTab = 'claquete',
  onClose,
}: JpEditsEasterEggProps) {
  const { navigate } = useRouter();
  const {
    theme,
    setTheme,
    soundEnabled,
    studioRecHud,
    setStudioRecHud,
  } = useTheme();

  const [activeTab, setActiveTab] = useState<EasterEggTab>(initialTab);
  const [takeNumber, setTakeNumber] = useState(1);
  const [clapping, setClapping] = useState(false);

  // Beat-Sync Mini-Game State
  const [isPlayingBeat, setIsPlayingBeat] = useState(false);
  const [playheadPct, setPlayheadPct] = useState(15);
  const [targetStartPct, setTargetStartPct] = useState(44);
  const [score, setScore] = useState(0);
  const [combo, setCombo] = useState(0);
  const [lastJudge, setLastJudge] = useState<string>(
    'Clique em Iniciar ou aperte Espaço na zona dourada!',
  );
  const [bestScore, setBestScore] = useState<number>(() => {
    try {
      const saved = Number(window.localStorage.getItem(BEST_SCORE_KEY) || '0');
      return Number.isFinite(saved) ? saved : 0;
    } catch {
      return 0;
    }
  });

  const rafRef = useRef<number | null>(null);
  const dirRef = useRef<1 | -1>(1);
  const posRef = useRef<number>(15);
  const speedRef = useRef<number>(0.78);

  useEffect(() => {
    if (open) {
      setActiveTab(initialTab);
    } else {
      setIsPlayingBeat(false);
    }
  }, [open, initialTab]);

  useEffect(() => {
    if (!open || activeTab !== 'beatsync' || !isPlayingBeat) {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      return;
    }

    let lastTime = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(40, now - lastTime);
      lastTime = now;

      let next = posRef.current + dirRef.current * speedRef.current * (dt / 16.67);
      if (next >= 96) {
        next = 96;
        dirRef.current = -1;
      } else if (next <= 4) {
        next = 4;
        dirRef.current = 1;
      }
      posRef.current = next;
      setPlayheadPct(next);
      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [open, activeTab, isPlayingBeat]);

  const handleBeatHit = () => {
    if (!isPlayingBeat) {
      posRef.current = 10;
      dirRef.current = 1;
      speedRef.current = 0.85;
      setScore(0);
      setCombo(0);
      setIsPlayingBeat(true);
      setLastJudge('Corte na batida iniciado! Acerte dentro da faixa dourada.');
      return;
    }

    const targetCenter = targetStartPct + 6;
    const distance = Math.abs(posRef.current - targetCenter);

    if (distance <= 3.5) {
      playBeatTone(880, 1320, 0.09, 0.16, soundEnabled);
      const nextCombo = combo + 1;
      const gained = 100 + nextCombo * 25;
      const nextScore = score + gained;
      setCombo(nextCombo);
      setScore(nextScore);
      setLastJudge(`FRAME PERFEITO! +${gained} pts (Combo ${nextCombo}x)`);
      speedRef.current = Math.min(2.15, 0.85 + nextCombo * 0.08);
      setTargetStartPct(14 + Math.floor(Math.random() * 68));
      if (nextScore > bestScore) {
        setBestScore(nextScore);
        try {
          window.localStorage.setItem(BEST_SCORE_KEY, String(nextScore));
        } catch {
          // Ignore storage
        }
      }
    } else if (distance <= 8.5) {
      playBeatTone(620, 480, 0.07, 0.12, soundEnabled);
      const nextCombo = combo + 1;
      const gained = 50 + nextCombo * 10;
      const nextScore = score + gained;
      setCombo(nextCombo);
      setScore(nextScore);
      setLastJudge(`BOM CORTE! +${gained} pts (Combo ${nextCombo}x)`);
      setTargetStartPct(14 + Math.floor(Math.random() * 68));
      if (nextScore > bestScore) {
        setBestScore(nextScore);
        try {
          window.localStorage.setItem(BEST_SCORE_KEY, String(nextScore));
        } catch {
          // Ignore storage
        }
      }
    } else {
      playBeatTone(180, 90, 0.12, 0.14, soundEnabled);
      setCombo(0);
      speedRef.current = 0.85;
      setLastJudge('Fora do beat! Combo zerado — tente acertar o centro dourado.');
    }
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (activeTab === 'beatsync' && e.code === 'Space') {
        e.preventDefault();
        handleBeatHit();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, onClose, activeTab, isPlayingBeat, combo, score, targetStartPct, bestScore, soundEnabled]);

  const handleClap = () => {
    playBeatTone(680, 110, 0.065, 0.15, soundEnabled);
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
          aria-label="Bastidores @JPEdits00"
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 10 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            className="w-full max-w-xl border border-zinc-700/90 bg-[#0b0b0e] rounded-sm overflow-hidden shadow-2xl max-h-[90vh] flex flex-col"
          >
            {/* Interactive Cinema Clapperboard Header */}
            <motion.div
              animate={{ rotate: clapping ? -6 : 0 }}
              transition={{ type: 'spring', stiffness: 520, damping: 24 }}
              style={{ transformOrigin: 'left bottom' }}
              className="border-b-2 border-amber-400/80 bg-[repeating-linear-gradient(-45deg,#18181b,#18181b_14px,#f59e0b_14px,#f59e0b_28px)] h-6 relative flex items-center justify-end px-3 shrink-0"
            >
              <button
                type="button"
                onClick={onClose}
                aria-label="Fechar bastidores"
                className="p-0.5 rounded-sm bg-[#0b0b0e]/90 text-zinc-200 hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </motion.div>

            {/* Sub-Tabs */}
            <div className="px-6 pt-4 flex flex-wrap items-center gap-1.5 border-b border-zinc-800/80 pb-3 shrink-0">
              {(
                [
                  { id: 'claquete', label: 'Claquete @JP', icon: Clapperboard },
                  { id: 'beatsync', label: 'Beat-Sync', icon: Zap },
                  { id: 'filtros', label: 'Estúdio', icon: Sparkles },
                ] as const
              ).map((t) => {
                const Icon = t.icon;
                const active = activeTab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setActiveTab(t.id)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-sm border transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-amber-400 border-amber-400 text-zinc-950 font-semibold'
                        : 'border-zinc-800 bg-[#08080a] text-zinc-400 hover:text-white'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{t.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="overflow-y-auto">
              {activeTab === 'claquete' && (
                <div className="p-6 space-y-5">
                  <div className="flex items-center justify-between border-b border-zinc-800/80 pb-4">
                    <div className="space-y-0.5">
                      <p className="font-mono-tabular text-[11px] uppercase tracking-wider text-amber-400">
                        CAMP JP · DIREÇÃO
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
                    <p className="text-sm text-zinc-100 leading-relaxed font-medium">
                      &ldquo;{quote}&rdquo;
                    </p>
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
              )}

              {activeTab === 'beatsync' && (
                <div className="p-6 space-y-5">
                  <div className="flex items-center justify-between border-b border-zinc-800/80 pb-3">
                    <div>
                      <p className="font-mono-tabular text-[11px] uppercase tracking-wider text-amber-400">
                        DESAFIO DO EDITOR
                      </p>
                      <h2 className="font-display text-lg font-bold text-white">
                        Corte na Batida (Beat-Sync)
                      </h2>
                    </div>
                    <div className="flex items-center gap-4 text-right font-mono-tabular">
                      <div>
                        <p className="text-[10px] text-zinc-500">PONTOS</p>
                        <p className="text-base font-bold text-white">{score}</p>
                      </div>
                      <div>
                        <p className="text-[10px] text-zinc-500">RECORDE</p>
                        <p className="text-base font-bold text-amber-400">{bestScore}</p>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div className="relative h-12 border border-zinc-800 bg-[#050506] rounded-sm overflow-hidden">
                      <div
                        style={{ left: `${targetStartPct}%`, width: '12%' }}
                        className="absolute top-0 bottom-0 bg-amber-400/20 border-x border-amber-400/80"
                      />
                      <div className="absolute inset-0 flex justify-between px-2 items-end pb-1 pointer-events-none">
                        {Array.from({ length: 13 }).map((_, idx) => (
                          <span key={idx} className="w-px h-2 bg-zinc-800" />
                        ))}
                      </div>
                      <div
                        style={{ left: `${playheadPct}%` }}
                        className="absolute top-0 bottom-0 w-0.5 bg-white shadow-[0_0_10px_#fff]"
                      >
                        <div className="w-2.5 h-2.5 -ml-[4px] bg-amber-400 rounded-b-sm" />
                      </div>
                    </div>
                    <p className="text-xs font-mono-tabular text-zinc-300 min-h-[18px]">
                      {lastJudge}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={handleBeatHit}
                      className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-sm transition-colors"
                    >
                      <Zap className="w-4 h-4" />
                      <span>{isPlayingBeat ? 'CORTAR AGORA (Espaço)' : 'Iniciar Timeline'}</span>
                    </button>
                    {isPlayingBeat && (
                      <button
                        type="button"
                        onClick={() => setIsPlayingBeat(false)}
                        className="px-3.5 py-2 text-xs text-zinc-400 hover:text-white border border-zinc-800 rounded-sm"
                      >
                        Pausar
                      </button>
                    )}
                  </div>
                </div>
              )}

              {activeTab === 'filtros' && (
                <div className="p-6 space-y-4">
                  <div className="space-y-1 border-b border-zinc-800/80 pb-3">
                    <p className="font-mono-tabular text-[11px] uppercase tracking-wider text-amber-400">
                      CABINE DE MONTAGEM
                    </p>
                    <h2 className="font-display text-lg font-bold text-white">
                      Filtros Rápidos de Visualização
                    </h2>
                  </div>

                  <div className="space-y-2.5 text-xs">
                    <button
                      type="button"
                      onClick={() => {
                        const next = !studioRecHud;
                        setStudioRecHud(next);
                        playStudioTone('click', soundEnabled);
                      }}
                      className={`w-full p-3.5 border rounded-sm flex items-center justify-between gap-3 text-left transition-colors ${
                        studioRecHud
                          ? 'border-amber-400/70 bg-amber-400/10 text-white'
                          : 'border-zinc-800 bg-[#08080a] text-zinc-300 hover:border-zinc-600'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <Film className="w-4 h-4 text-amber-400 shrink-0" />
                        <div>
                          <p className="font-semibold">Selo Câmera 24FPS · REC</p>
                          <p className="text-[11px] text-zinc-400">
                            Exibe indicador discreto no canto inferior esquerdo.
                          </p>
                        </div>
                      </div>
                      <span className="font-mono-tabular text-[11px] uppercase">
                        {studioRecHud ? 'ON' : 'OFF'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        const nextTheme = theme === 'pb' ? 'dourado' : 'pb';
                        setTheme(nextTheme);
                      }}
                      className={`w-full p-3.5 border rounded-sm flex items-center justify-between gap-3 text-left transition-colors ${
                        theme === 'pb'
                          ? 'border-amber-400/70 bg-amber-400/10 text-white'
                          : 'border-zinc-800 bg-[#08080a] text-zinc-300 hover:border-zinc-600'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <Sparkles className="w-4 h-4 text-amber-400 shrink-0" />
                        <div>
                          <p className="font-semibold">Película 35mm (Preto e Branco)</p>
                          <p className="text-[11px] text-zinc-400">
                            Alterna entre cinema monocromático P&B e Ouro Imperial.
                          </p>
                        </div>
                      </div>
                      <span className="font-mono-tabular text-[11px] uppercase">
                        {theme === 'pb' ? '35MM ON' : 'ATIVAR'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        navigate('/configuracoes');
                      }}
                      className="w-full p-3.5 border border-amber-400/40 bg-amber-400/10 hover:bg-amber-400/20 rounded-sm flex items-center justify-between gap-3 text-left transition-colors text-amber-200"
                    >
                      <div className="flex items-center gap-3">
                        <Palette className="w-4 h-4 text-amber-400 shrink-0" />
                        <div>
                          <p className="font-semibold">Abrir Configurações de Aparência</p>
                          <p className="text-[11px] text-zinc-300">
                            Gerencie todos os 6 temas e preferências de leitura.
                          </p>
                        </div>
                      </div>
                      <span className="font-mono-tabular text-[11px] font-bold">ABRIR →</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
