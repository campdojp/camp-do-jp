import {
  Flame,
  Heart,
  Play,
  RotateCcw,
  Scissors,
  Sparkles,
  Trophy,
  Volume2,
  VolumeX,
  X,
  Zap,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTheme } from '../context/ThemeContext';

interface FrameRushSecretGameProps {
  open: boolean;
  onClose: () => void;
}

type LaneIndex = 0 | 1 | 2;
type GameState = 'idle' | 'playing' | 'gameover';

interface TimelineCutNode {
  id: number;
  lane: LaneIndex;
  yPct: number; // 0 (top) to 100 (bottom), hit line at 82%
  kind: 'CORTE' | 'FLASH' | 'DROP';
  hit?: boolean;
  missed?: boolean;
}

const LANE_META: Record<
  LaneIndex,
  { keyLabel: string; name: string; accent: string; bg: string; freq: number }
> = {
  0: {
    keyLabel: 'A',
    name: 'CORTE',
    accent: 'border-amber-400 text-amber-300',
    bg: 'bg-amber-400',
    freq: 392,
  },
  1: {
    keyLabel: 'S',
    name: 'FLASH',
    accent: 'border-emerald-400 text-emerald-300',
    bg: 'bg-emerald-400',
    freq: 523.25,
  },
  2: {
    keyLabel: 'D',
    name: 'DROP',
    accent: 'border-rose-400 text-rose-300',
    bg: 'bg-rose-400',
    freq: 659.25,
  },
};

const FRAME_RUSH_BEST_KEY = 'campjp_framerush_best_v1';
const PLAYHEAD_Y_PCT = 82;

export function FrameRushSecretGame({ open, onClose }: FrameRushSecretGameProps) {
  const { soundEnabled, setSoundEnabled } = useTheme();
  const [gameState, setGameState] = useState<GameState>('idle');
  const [nodes, setNodes] = useState<TimelineCutNode[]>([]);
  const [score, setScore] = useState(0);
  const [combo, setCombo] = useState(0);
  const [maxCombo, setMaxCombo] = useState(0);
  const [lives, setLives] = useState(4);
  const [level, setLevel] = useState(1);
  const [flashLane, setFlashLane] = useState<LaneIndex | null>(null);
  const [judgeBanner, setJudgeBanner] = useState<string>('Acerte os marcadores na linha dourada (A · S · D ou toque)');
  const [bestScore, setBestScore] = useState<number>(() => {
    try {
      const saved = Number(window.localStorage.getItem(FRAME_RUSH_BEST_KEY) || '0');
      return Number.isFinite(saved) ? saved : 0;
    } catch {
      return 0;
    }
  });

  const nodesRef = useRef<TimelineCutNode[]>([]);
  const nextIdRef = useRef(1);
  const scoreRef = useRef(0);
  const comboRef = useRef(0);
  const livesRef = useRef(4);
  const lastFrameTimeRef = useRef(0);
  const spawnTimerMsRef = useRef(0);
  const rafRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const soundEnabledRef = useRef(soundEnabled);
  soundEnabledRef.current = soundEnabled;

  const playNote = useCallback((freq: number, wave: OscillatorType = 'triangle', duration = 0.08) => {
    if (!soundEnabledRef.current || typeof window === 'undefined') return;
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
        audioCtxRef.current = new AudioCtx();
      }
      const ctx = audioCtxRef.current;
      if (ctx.state === 'suspended') void ctx.resume().catch(() => {});
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = wave;
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.exponentialRampToValueAtTime(Math.max(55, freq * 1.18), now + duration * 0.8);
      gain.gain.setValueAtTime(0.14, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + duration + 0.01);
    } catch {
      // Ignore WebAudio blocks
    }
  }, []);

  const vibrateShort = () => {
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(14);
      }
    } catch {
      // Ignore
    }
  };

  const commitBestScore = useCallback((candidate: number) => {
    setBestScore((prev) => {
      if (candidate > prev) {
        try {
          window.localStorage.setItem(FRAME_RUSH_BEST_KEY, String(candidate));
        } catch {
          // Ignore storage errors
        }
        return candidate;
      }
      return prev;
    });
  }, []);

  const startGame = useCallback(() => {
    nodesRef.current = [];
    nextIdRef.current = 1;
    scoreRef.current = 0;
    comboRef.current = 0;
    livesRef.current = 4;
    lastFrameTimeRef.current = performance.now();
    spawnTimerMsRef.current = 200;
    setNodes([]);
    setScore(0);
    setCombo(0);
    setMaxCombo(0);
    setLives(4);
    setLevel(1);
    setJudgeBanner('VALENDO! Mantenha o ritmo 24FPS!');
    setGameState('playing');
    playNote(660, 'sine', 0.1);
  }, [playNote]);

  const registerMiss = useCallback(
    (msg: string) => {
      comboRef.current = 0;
      setCombo(0);
      livesRef.current = Math.max(0, livesRef.current - 1);
      setLives(livesRef.current);
      setJudgeBanner(msg);
      playNote(130, 'sawtooth', 0.14);
      if (livesRef.current <= 0) {
        commitBestScore(scoreRef.current);
        setGameState('gameover');
      }
    },
    [commitBestScore, playNote],
  );

  const handleTriggerLane = useCallback(
    (lane: LaneIndex) => {
      if (gameState !== 'playing') return;
      setFlashLane(lane);
      window.setTimeout(() => setFlashLane((cur) => (cur === lane ? null : cur)), 130);

      // Find closest unhit node in this lane
      let targetIdx = -1;
      let bestDist = Infinity;
      for (let i = 0; i < nodesRef.current.length; i += 1) {
        const n = nodesRef.current[i];
        if (n.lane !== lane || n.hit || n.missed) continue;
        const d = Math.abs(n.yPct - PLAYHEAD_Y_PCT);
        if (d < bestDist) {
          bestDist = d;
          targetIdx = i;
        }
      }

      if (targetIdx === -1 || bestDist > 16) {
        registerMiss(`ERRO NO TRACK ${LANE_META[lane].name} · Bateu no vazio!`);
        return;
      }

      const target = nodesRef.current[targetIdx];
      target.hit = true;
      nodesRef.current = nodesRef.current.filter((item) => item.id !== target.id);
      setNodes([...nodesRef.current]);

      const isPerfect = bestDist <= 7.5;
      const nextCombo = comboRef.current + 1;
      comboRef.current = nextCombo;
      setCombo(nextCombo);
      setMaxCombo((prev) => Math.max(prev, nextCombo));

      const overdriveMult = nextCombo >= 8 ? 2 : 1;
      const lvl = 1 + Math.floor(scoreRef.current / 900);
      setLevel(lvl);
      const pts = (isPerfect ? 140 : 75) * overdriveMult + Math.min(80, nextCombo * 5);
      scoreRef.current += pts;
      setScore(scoreRef.current);
      commitBestScore(scoreRef.current);

      vibrateShort();
      playNote(LANE_META[lane].freq * (isPerfect ? 1.25 : 1), isPerfect ? 'triangle' : 'sine', 0.085);
      setJudgeBanner(
        isPerfect
          ? `CORTE PERFEITO! +${pts}${overdriveMult > 1 ? ' (2X OVERDRIVE!)' : ''}`
          : `BOM SYNC! +${pts}`,
      );
    },
    [commitBestScore, gameState, playNote, registerMiss],
  );

  // Main 60fps loop when playing
  useEffect(() => {
    if (!open || gameState !== 'playing') {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      return;
    }

    const tick = (now: number) => {
      const dt = Math.min(50, Math.max(4, now - lastFrameTimeRef.current));
      lastFrameTimeRef.current = now;

      const currentLvl = 1 + Math.floor(scoreRef.current / 900);
      setLevel(currentLvl);
      const fallSpeedPerSec = Math.min(68, 34 + currentLvl * 4.5);
      const spawnIntervalMs = Math.max(320, 740 - currentLvl * 52);

      spawnTimerMsRef.current -= dt;
      if (spawnTimerMsRef.current <= 0) {
        spawnTimerMsRef.current = spawnIntervalMs;
        const lane = Math.floor(Math.random() * 3) as LaneIndex;
        const kinds: TimelineCutNode['kind'][] = ['CORTE', 'FLASH', 'DROP'];
        nodesRef.current.push({
          id: nextIdRef.current++,
          lane,
          yPct: -6,
          kind: kinds[lane],
        });
      }

      const dy = (fallSpeedPerSec * dt) / 1000;
      let missedThisFrame = false;
      const surviving: TimelineCutNode[] = [];

      for (const n of nodesRef.current) {
        const nextY = n.yPct + dy;
        if (nextY > 98) {
          missedThisFrame = true;
          continue;
        }
        surviving.push({ ...n, yPct: nextY });
      }

      nodesRef.current = surviving;
      setNodes(surviving);

      if (missedThisFrame) {
        registerMiss('FRAME PERDIDO! Passou da linha de corte.');
      }

      if (livesRef.current > 0) {
        rafRef.current = requestAnimationFrame(tick);
      }
    };

    lastFrameTimeRef.current = performance.now();
    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, [open, gameState, registerMiss]);

  // Keyboard shortcuts A / S / D / Arrows
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
        return;
      }
      if (gameState !== 'playing') return;
      const k = e.key.toLowerCase();
      if (k === 'a' || e.key === 'ArrowLeft') {
        e.preventDefault();
        handleTriggerLane(0);
      } else if (k === 's' || e.key === 'ArrowDown' || e.key === ' ') {
        e.preventDefault();
        handleTriggerLane(1);
      } else if (k === 'd' || e.key === 'ArrowRight') {
        e.preventDefault();
        handleTriggerLane(2);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, gameState, handleTriggerLane, onClose]);

  useEffect(() => {
    if (!open && gameState === 'playing') {
      setGameState('idle');
    }
  }, [open, gameState]);

  const overdriveActive = combo >= 8;

  const modalTree = (
    <AnimatePresence>
      {open && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label="Frame Rush 24FPS — Easter Egg Secreto"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          data-preserve-dark="true"
          className="fixed inset-0 z-[78] bg-black/88 sm:backdrop-blur-sm flex items-center justify-center p-3 sm:p-6 overflow-hidden"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96 }}
            className="w-full max-w-lg border border-amber-400/50 bg-[#09090c] rounded-2xl shadow-2xl overflow-hidden text-zinc-100 max-h-[calc(100dvh-1.5rem)] sm:max-h-[calc(100dvh-3rem)] flex flex-col"
          >
            {/* Header */}
            <div className="shrink-0 px-4 py-3 border-b border-zinc-800 bg-[#0d0d12] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Scissors className="w-4 h-4 text-amber-400 shrink-0" />
                <div className="min-w-0">
                  <p className="text-[10px] font-mono-tabular uppercase tracking-wider text-amber-400">
                    Easter Egg 00:24:00 · Minigame Secreto
                  </p>
                  <h2 className="font-display text-sm sm:text-base font-bold text-white truncate">
                    FRAME RUSH · Timeline 24FPS
                  </h2>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setSoundEnabled(!soundEnabled)}
                  aria-label={soundEnabled ? 'Silenciar áudio' : 'Ativar áudio'}
                  className="w-9 h-9 inline-flex items-center justify-center border border-zinc-800 rounded-full text-zinc-300 hover:text-white"
                >
                  {soundEnabled ? <Volume2 className="w-4 h-4 text-amber-400" /> : <VolumeX className="w-4 h-4" />}
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Fechar minigame Frame Rush"
                  className="w-9 h-9 inline-flex items-center justify-center border border-zinc-800 rounded-full text-zinc-400 hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 space-y-3">
              {/* Telemetry Strip */}
              <div className="grid grid-cols-4 gap-2 text-center font-mono-tabular text-xs border border-zinc-800 bg-[#0c0c10] p-2.5 rounded-sm">
                <div>
                  <p className="text-[10px] text-zinc-500">PONTOS</p>
                  <p className="text-sm font-bold text-white">{score}</p>
                </div>
                <div>
                  <p className="text-[10px] text-zinc-500">COMBO</p>
                  <p className={`text-sm font-bold ${overdriveActive ? 'text-amber-300' : 'text-emerald-400'}`}>
                    {combo}x
                  </p>
                </div>
                <div>
                  <p className="text-[10px] text-zinc-500">RECORDE</p>
                  <p className="text-sm font-bold text-amber-400">{bestScore}</p>
                </div>
                <div>
                  <p className="text-[10px] text-zinc-500">VIDAS</p>
                  <p className="text-sm font-bold text-rose-400 flex items-center justify-center gap-0.5">
                    {Array.from({ length: 4 }).map((_, i) => (
                      <Heart
                        key={i}
                        className={`w-3.5 h-3.5 ${
                          i < lives ? 'fill-rose-500 text-rose-500' : 'text-zinc-700'
                        }`}
                      />
                    ))}
                  </p>
                </div>
              </div>

              {/* Judge Banner */}
              <div
                className={`px-3 py-2 rounded-sm border text-center text-xs font-semibold flex items-center justify-center gap-2 ${
                  overdriveActive
                    ? 'border-amber-400/70 bg-amber-400/15 text-amber-200'
                    : 'border-zinc-800 bg-[#0e0e13] text-zinc-200'
                }`}
              >
                {overdriveActive ? (
                  <Flame className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                ) : (
                  <Zap className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                )}
                <span>
                  Nível {level} · {judgeBanner}
                </span>
              </div>

              {/* 3-Lane 24FPS Timeline Stage */}
              <div className="relative h-64 sm:h-72 border border-zinc-800 bg-[#050507] rounded-sm overflow-hidden select-none">
                {/* 3 Vertical Lanes */}
                <div className="absolute inset-0 grid grid-cols-3 divide-x divide-zinc-800/70">
                  {([0, 1, 2] as LaneIndex[]).map((lane) => (
                    <div
                      key={lane}
                      onClick={() => handleTriggerLane(lane)}
                      className={`relative cursor-pointer transition-colors ${
                        flashLane === lane ? 'bg-amber-400/10' : ''
                      }`}
                    >
                      <span className="absolute top-2 left-2 text-[10px] font-mono-tabular text-zinc-600">
                        TRK 0{lane + 1}
                      </span>
                    </div>
                  ))}
                </div>

                {/* Golden Playhead Cut Zone at 82% */}
                <div
                  style={{ top: `${PLAYHEAD_Y_PCT - 5}%`, height: '12%' }}
                  className="pointer-events-none absolute inset-x-0 border-y border-amber-400/65 bg-amber-400/10 flex items-center justify-between px-2"
                >
                  <span className="text-[9px] font-mono-tabular text-amber-300/80">24FPS</span>
                  <span className="text-[9px] font-mono-tabular text-amber-300/80">PLAYHEAD</span>
                </div>

                {/* Falling Timeline Markers */}
                {nodes.map((node) => {
                  const meta = LANE_META[node.lane];
                  return (
                    <div
                      key={node.id}
                      style={{
                        left: `${node.lane * 33.333 + 3.5}%`,
                        width: '26.3%',
                        top: `${node.yPct}%`,
                      }}
                      className={`pointer-events-none absolute -translate-y-1/2 h-8 rounded-sm border ${meta.accent} bg-[#121218] shadow-lg flex items-center justify-center gap-1.5 text-[11px] font-mono-tabular font-bold`}
                    >
                      <span className={`w-2 h-2 rounded-full ${meta.bg}`} />
                      <span>{meta.name}</span>
                    </div>
                  );
                })}

                {/* Idle / Gameover Overlay */}
                {gameState !== 'playing' && (
                  <div className="absolute inset-0 bg-black/80 backdrop-blur-[2px] flex flex-col items-center justify-center p-5 text-center space-y-3">
                    {gameState === 'gameover' ? (
                      <>
                        <Trophy className="w-8 h-8 text-amber-400" />
                        <div className="space-y-1">
                          <h3 className="font-display text-lg font-extrabold text-white">
                            Render Finalizado! · {score} pts
                          </h3>
                          <p className="text-xs text-zinc-300 font-mono-tabular">
                            Combo Máximo: {maxCombo}x · Recorde Pessoal: {bestScore}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={startGame}
                          className="min-h-[46px] inline-flex items-center gap-2 px-6 py-2.5 text-xs font-bold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-sm"
                        >
                          <RotateCcw className="w-4 h-4" />
                          <span>Cortar Novamente</span>
                        </button>
                      </>
                    ) : (
                      <>
                        <Sparkles className="w-8 h-8 text-amber-400" />
                        <div className="space-y-1">
                          <h3 className="font-display text-lg font-extrabold text-white">
                            Você achou o Minigame Secreto 00:24:00!
                          </h3>
                          <p className="text-xs text-zinc-300 max-w-xs mx-auto">
                            Toque nos botões abaixo (ou use <strong>A · S · D</strong>) quando cada
                            marcador cruzar a faixa dourada. 8 acertos ativam 2X!
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={startGame}
                          className="min-h-[46px] inline-flex items-center gap-2 px-6 py-2.5 text-xs font-bold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-sm"
                        >
                          <Play className="w-4 h-4" />
                          <span>Iniciar Timeline 24FPS</span>
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>

              {/* Mobile & Desktop Big Tactile Cut Pads */}
              <div className="grid grid-cols-3 gap-2.5">
                {([0, 1, 2] as LaneIndex[]).map((lane) => {
                  const meta = LANE_META[lane];
                  const flashing = flashLane === lane;
                  return (
                    <button
                      key={lane}
                      type="button"
                      onPointerDown={(e) => {
                        e.preventDefault();
                        handleTriggerLane(lane);
                      }}
                      className={`min-h-[58px] rounded-sm border font-display font-bold text-xs sm:text-sm flex flex-col items-center justify-center gap-0.5 transition-transform active:scale-95 select-none touch-manipulation ${
                        flashing
                          ? 'bg-amber-400 text-zinc-950 border-amber-300'
                          : `${meta.accent} bg-[#121216] hover:bg-[#191920]`
                      }`}
                    >
                      <span>{meta.name}</span>
                      <span className="text-[10px] font-mono-tabular opacity-75">
                        Tecla {meta.keyLabel}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );

  return typeof document !== 'undefined' ? createPortal(modalTree, document.body) : modalTree;
}
