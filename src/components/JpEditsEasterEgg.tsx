import {
  Award,
  Clapperboard,
  ExternalLink,
  Heart,
  RotateCcw,
  Send,
  SlidersHorizontal,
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
import { fetchSyncLeaderboard, submitSyncScore } from '../services/communityService';
import type { BeatSyncLeaderboardEntry } from '../types/championship';

export type EasterEggTab = 'claquete' | 'beatsync' | 'ranking' | 'filtros';

type SyncDifficulty = 'normal' | 'pro' | 'insane';
type GamePhase = 'idle' | 'playing' | 'gameover';

interface JpEditsEasterEggProps {
  open: boolean;
  initialTab?: EasterEggTab;
  onClose: () => void;
}

const DIFFICULTY_CFG: Record<
  SyncDifficulty,
  {
    label: string;
    zoneWidth: number;
    baseSpeed: number;
    maxSpeed: number;
    speedStep: number;
    mult: number;
  }
> = {
  normal: { label: 'Normal', zoneWidth: 16, baseSpeed: 0.78, maxSpeed: 1.9, speedStep: 0.05, mult: 1 },
  pro: { label: 'Pro', zoneWidth: 11.5, baseSpeed: 1.08, maxSpeed: 2.5, speedStep: 0.075, mult: 1.4 },
  insane: { label: 'Insano', zoneWidth: 8.2, baseSpeed: 1.38, maxSpeed: 3.1, speedStep: 0.1, mult: 2 },
};

const BEST_BY_DIFF_KEY = 'campjp_beatsync_best_by_diff_v3';
const PLAYER_NAME_KEY = 'campjp_beatsync_player_v1';

function readBestByDifficulty(): Record<SyncDifficulty, number> {
  const fallback: Record<SyncDifficulty, number> = { normal: 0, pro: 0, insane: 0 };
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(BEST_BY_DIFF_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<Record<SyncDifficulty, number>>;
    return {
      normal: Math.max(0, Number(parsed.normal) || 0),
      pro: Math.max(0, Number(parsed.pro) || 0),
      insane: Math.max(0, Number(parsed.insane) || 0),
    };
  } catch {
    return fallback;
  }
}

export function JpEditsEasterEgg({
  open,
  initialTab = 'beatsync',
  onClose,
}: JpEditsEasterEggProps) {
  const { soundEnabled, setSoundEnabled } = useTheme();
  const normalizedInitial: 'beatsync' | 'ranking' | 'claquete' =
    initialTab === 'ranking' ? 'ranking' : initialTab === 'claquete' ? 'claquete' : 'beatsync';

  const [activeTab, setActiveTab] = useState<'beatsync' | 'ranking' | 'claquete'>(normalizedInitial);
  const [difficulty, setDifficulty] = useState<SyncDifficulty>('pro');
  const [phase, setPhase] = useState<GamePhase>('idle');
  const [lives, setLives] = useState(3);
  const [targetStartPct, setTargetStartPct] = useState(42);
  const [zoneWidthPct, setZoneWidthPct] = useState(DIFFICULTY_CFG.pro.zoneWidth);
  const [score, setScore] = useState(0);
  const [combo, setCombo] = useState(0);
  const [maxCombo, setMaxCombo] = useState(0);
  const [totalHits, setTotalHits] = useState(0);
  const [totalAttempts, setTotalAttempts] = useState(0);
  const [judgeType, setJudgeType] = useState<'idle' | 'perfect' | 'good' | 'miss'>('idle');
  const [judgeText, setJudgeText] = useState('Acerte a agulha na faixa dourada.');
  const [showOffset, setShowOffset] = useState(false);
  const [offsetMs, setOffsetMs] = useState(0);
  const [bestByDiff, setBestByDiff] =
    useState<Record<SyncDifficulty, number>>(readBestByDifficulty);

  // Per-difficulty Ranking
  const [rankingDiff, setRankingDiff] = useState<SyncDifficulty>('pro');
  const [boards, setBoards] = useState<Record<SyncDifficulty, BeatSyncLeaderboardEntry[]>>({
    normal: [],
    pro: [],
    insane: [],
  });
  const [loadingBoard, setLoadingBoard] = useState(false);
  const [lastSubmittedEntryId, setLastSubmittedEntryId] = useState<string | null>(null);
  const [playerNameInput, setPlayerNameInput] = useState(() => {
    try {
      return window.localStorage.getItem(PLAYER_NAME_KEY) || '';
    } catch {
      return '';
    }
  });
  const [submittingScore, setSubmittingScore] = useState(false);
  const [scoreSubmitted, setScoreSubmitted] = useState(false);
  const [boardMessage, setBoardMessage] = useState<string | null>(null);

  // Hardware-accelerated playhead refs (zero React re-renders per frame)
  const trackElRef = useRef<HTMLDivElement | null>(null);
  const playheadElRef = useRef<HTMLDivElement | null>(null);
  const trackWidthRef = useRef<number>(300);
  const rafRef = useRef<number | null>(null);
  const dirRef = useRef<1 | -1>(1);
  const posRef = useRef<number>(8);
  const speedRef = useRef<number>(DIFFICULTY_CFG.pro.baseSpeed);
  const phaseRef = useRef<GamePhase>('idle');
  phaseRef.current = phase;
  const difficultyRef = useRef<SyncDifficulty>(difficulty);
  difficultyRef.current = difficulty;
  const targetStartRef = useRef<number>(targetStartPct);
  targetStartRef.current = targetStartPct;
  const zoneWidthRef = useRef<number>(zoneWidthPct);
  zoneWidthRef.current = zoneWidthPct;
  const scoreRef = useRef<number>(score);
  scoreRef.current = score;
  const comboRef = useRef<number>(combo);
  comboRef.current = combo;
  const livesRef = useRef<number>(lives);
  livesRef.current = lives;
  const offsetRef = useRef<number>(offsetMs);
  offsetRef.current = offsetMs;
  const soundEnabledRef = useRef<boolean>(soundEnabled);
  soundEnabledRef.current = soundEnabled;
  const audioCtxRef = useRef<AudioContext | null>(null);
  const wasOpenRef = useRef(false);
  const lastTapRef = useRef(0);

  const paintPlayhead = useCallback((pct: number) => {
    const el = playheadElRef.current;
    if (!el) return;
    const width =
      trackWidthRef.current > 40
        ? trackWidthRef.current
        : trackElRef.current?.getBoundingClientRect().width || 300;
    if (width > 40) trackWidthRef.current = width;
    const x = (pct / 100) * width;
    el.style.transform = `translate3d(${x.toFixed(1)}px, 0, 0)`;
  }, []);

  // Lock background scroll on mobile while Beat-Sync modal is open
  useEffect(() => {
    if (!open || typeof document === 'undefined') return;
    const prevOverflow = document.body.style.overflow;
    const prevOverscroll = document.body.style.overscrollBehavior;
    document.body.style.overflow = 'hidden';
    document.body.style.overscrollBehavior = 'none';
    return () => {
      document.body.style.overflow = prevOverflow;
      document.body.style.overscrollBehavior = prevOverscroll;
    };
  }, [open]);

  useEffect(() => {
    if (!open || activeTab !== 'beatsync') return;
    const measure = () => {
      if (trackElRef.current) {
        const w = trackElRef.current.getBoundingClientRect().width;
        if (w > 40) {
          trackWidthRef.current = w;
          paintPlayhead(posRef.current);
        }
      }
    };
    measure();
    const rafMeasure = window.requestAnimationFrame(measure);
    const tMeasure = window.setTimeout(measure, 220);
    const ro =
      typeof ResizeObserver !== 'undefined' && trackElRef.current
        ? new ResizeObserver(measure)
        : null;
    if (ro && trackElRef.current) ro.observe(trackElRef.current);
    window.addEventListener('resize', measure);
    return () => {
      window.cancelAnimationFrame(rafMeasure);
      window.clearTimeout(tMeasure);
      ro?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [open, activeTab, paintPlayhead]);

  const playTone = useCallback((freqStart: number, freqEnd: number, duration = 0.06, gain = 0.11) => {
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
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freqStart, now);
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), now + duration * 0.85);
      g.gain.setValueAtTime(gain, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + duration);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + duration + 0.01);
    } catch {
      // Ignore audio block
    }
  }, []);

  const loadLeaderboard = useCallback(async (tier: SyncDifficulty) => {
    setLoadingBoard(true);
    try {
      const list = await fetchSyncLeaderboard(15, tier);
      setBoards((prev) => ({ ...prev, [tier]: list }));
    } catch {
      // Keep previous state
    } finally {
      setLoadingBoard(false);
    }
  }, []);

  useEffect(() => {
    if (open && !wasOpenRef.current) {
      setActiveTab(
        initialTab === 'ranking' ? 'ranking' : initialTab === 'claquete' ? 'claquete' : 'beatsync',
      );
      void loadLeaderboard(rankingDiff);
    } else if (!open && wasOpenRef.current) {
      setPhase((prev) => (prev === 'playing' ? 'idle' : prev));
    }
    wasOpenRef.current = open;
  }, [open, initialTab, loadLeaderboard, rankingDiff]);

  useEffect(() => {
    if (open && activeTab === 'ranking') {
      void loadLeaderboard(rankingDiff);
    }
  }, [open, activeTab, rankingDiff, loadLeaderboard]);

  useEffect(() => {
    if (!open || activeTab !== 'beatsync' || phase !== 'playing') {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      return;
    }
    if (trackElRef.current) {
      const w = trackElRef.current.getBoundingClientRect().width;
      if (w > 40) trackWidthRef.current = w;
    }
    let lastTime = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(48, Math.max(1, now - lastTime));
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
      paintPlayhead(next);
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [open, activeTab, phase, paintPlayhead]);

  const startNewRun = useCallback(
    (diff: SyncDifficulty = difficultyRef.current) => {
      const cfg = DIFFICULTY_CFG[diff];
      posRef.current = 8;
      dirRef.current = 1;
      speedRef.current = cfg.baseSpeed;
      const startTarget = 38 + Math.floor(Math.random() * 26);
      targetStartRef.current = startTarget;
      zoneWidthRef.current = cfg.zoneWidth;
      scoreRef.current = 0;
      comboRef.current = 0;
      livesRef.current = 3;
      phaseRef.current = 'playing';

      setZoneWidthPct(cfg.zoneWidth);
      setTargetStartPct(startTarget);
      setLives(3);
      setScore(0);
      setCombo(0);
      setMaxCombo(0);
      setTotalHits(0);
      setTotalAttempts(0);
      setScoreSubmitted(false);
      setBoardMessage(null);
      setLastSubmittedEntryId(null);
      setJudgeType('idle');
      setJudgeText('Corte exatamente na faixa dourada.');
      setPhase('playing');
      paintPlayhead(8);
      playTone(540, 780, 0.06, 0.1);
    },
    [paintPlayhead, playTone],
  );

  const persistBest = useCallback((diff: SyncDifficulty, val: number) => {
    setBestByDiff((prev) => {
      if (val <= prev[diff]) return prev;
      const next = { ...prev, [diff]: val };
      try {
        window.localStorage.setItem(BEST_BY_DIFF_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage error
      }
      return next;
    });
  }, []);

  const handleHit = useCallback(() => {
    const now = performance.now();
    if (now - lastTapRef.current < 70) return;
    lastTapRef.current = now;

    if (phaseRef.current !== 'playing') {
      startNewRun(difficultyRef.current);
      return;
    }

    const diff = difficultyRef.current;
    const cfg = DIFFICULTY_CFG[diff];
    const offsetDelta = (offsetRef.current / 16.67) * speedRef.current * dirRef.current;
    const adjustedPos = Math.max(4, Math.min(96, posRef.current - offsetDelta));
    const width = zoneWidthRef.current;
    const center = targetStartRef.current + width / 2;
    const dist = Math.abs(adjustedPos - center);
    const perfectTol = Math.max(2.6, width * 0.35);
    const goodTol = width * 0.72;

    setTotalAttempts((n) => n + 1);

    if (dist <= perfectTol || dist <= goodTol) {
      const isPerfect = dist <= perfectTol;
      const nextCombo = comboRef.current + 1;
      const mult = nextCombo >= 10 ? 3 : nextCombo >= 5 ? 2 : 1;
      const base = isPerfect ? 120 + nextCombo * 28 : 65 + nextCombo * 14;
      const gained = Math.round(base * cfg.mult * mult);
      const nextScore = scoreRef.current + gained;

      comboRef.current = nextCombo;
      scoreRef.current = nextScore;
      setCombo(nextCombo);
      setMaxCombo((prev) => Math.max(prev, nextCombo));
      setTotalHits((n) => n + 1);
      setScore(nextScore);
      setJudgeType(isPerfect ? 'perfect' : 'good');
      setJudgeText(isPerfect ? `Perfeito +${gained}` : `No tempo +${gained}`);
      playTone(isPerfect ? 920 : 640, isPerfect ? 1420 : 500, 0.07, 0.12);
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(isPerfect ? 16 : 8);
      }

      const nextW = isPerfect ? Math.max(5.8, cfg.zoneWidth - nextCombo * 0.18) : width;
      const nextStart = 10 + Math.floor(Math.random() * Math.max(36, Math.floor(78 - nextW)));
      zoneWidthRef.current = nextW;
      targetStartRef.current = nextStart;
      setZoneWidthPct(nextW);
      setTargetStartPct(nextStart);
      speedRef.current = Math.min(cfg.maxSpeed, cfg.baseSpeed + nextCombo * cfg.speedStep);
      persistBest(diff, nextScore);
    } else {
      playTone(170, 80, 0.12, 0.12);
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate([25, 25, 25]);
      }
      const nextLives = livesRef.current - 1;
      livesRef.current = nextLives;
      comboRef.current = 0;
      zoneWidthRef.current = cfg.zoneWidth;
      speedRef.current = cfg.baseSpeed;
      setLives(Math.max(0, nextLives));
      setCombo(0);
      setZoneWidthPct(cfg.zoneWidth);
      setJudgeType('miss');
      if (nextLives <= 0) {
        phaseRef.current = 'gameover';
        setPhase('gameover');
        setJudgeText('Fim de rodada.');
      } else {
        setJudgeText('Fora do beat (-1 vida).');
      }
    }
  }, [persistBest, playTone, startNewRun]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (
        activeTab === 'beatsync' &&
        e.code === 'Space' &&
        !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)
      ) {
        e.preventDefault();
        handleHit();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose, activeTab, handleHit]);

  const accuracyPct =
    totalAttempts > 0 ? Math.min(100, Math.round((totalHits / totalAttempts) * 100)) : 0;

  const handleSaveScore = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingScore || scoreSubmitted || score <= 0) return;
    const cleanName = playerNameInput.trim().slice(0, 24);
    if (cleanName.length < 2) {
      setBoardMessage('Coloque seu @ ou nome (mínimo 2 letras).');
      return;
    }
    setSubmittingScore(true);
    setBoardMessage(null);
    try {
      try {
        window.localStorage.setItem(PLAYER_NAME_KEY, cleanName);
      } catch {
        // Ignore storage error
      }
      const saved = await submitSyncScore({
        playerName: cleanName,
        score,
        maxCombo,
        accuracyPct,
        difficulty,
      });
      setBoards((prev) => ({ ...prev, [difficulty]: saved.leaderboard }));
      setRankingDiff(difficulty);
      setLastSubmittedEntryId(saved.entry.id);
      setScoreSubmitted(true);
      setBoardMessage(`Salvo no ranking ${DIFFICULTY_CFG[difficulty].label}!`);
    } catch (err) {
      setBoardMessage(err instanceof Error ? err.message : 'Erro ao salvar pontuação.');
    } finally {
      setSubmittingScore(false);
    }
  };

  const list = boards[rankingDiff] || [];
  const top1 = list[0];

  const modalTree = (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.14 }}
          role="dialog"
          aria-modal="true"
          aria-label="Beat-Sync @JPEdits00"
          className="fixed inset-0 z-[72] min-h-[100dvh] bg-black/85 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6 overflow-y-auto overscroll-contain"
        >
          <motion.div
            initial={{ opacity: 0, y: 12, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.97 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            className="w-full max-w-lg rounded-2xl border border-zinc-800 bg-[#0b0b0f] shadow-2xl max-h-[calc(100dvh-2rem)] flex flex-col overflow-hidden my-auto"
            data-preserve-dark="true"
          >
            {/* Minimal Header */}
            <div className="px-4 min-h-[52px] border-b border-zinc-800/80 flex items-center justify-between gap-2 shrink-0 bg-[#0f0f15]">
              <div className="flex items-center gap-2 min-w-0">
                <Zap className="w-4 h-4 text-amber-400 shrink-0" />
                <span className="font-display text-sm font-bold text-white truncate">
                  Beat-Sync · @JPEdits00
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setSoundEnabled(!soundEnabled)}
                  aria-label={soundEnabled ? 'Silenciar' : 'Ativar som'}
                  className="w-9 h-9 rounded-full inline-flex items-center justify-center text-zinc-400 hover:text-white hover:bg-zinc-800/80 transition-colors"
                >
                  {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Fechar"
                  className="w-9 h-9 rounded-full inline-flex items-center justify-center text-zinc-400 hover:text-white hover:bg-zinc-800/80 transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Clean 3-Tab Switcher */}
            <div className="px-4 py-2.5 border-b border-zinc-800/70 shrink-0">
              <div className="grid grid-cols-3 gap-1 p-1 rounded-md bg-[#060608] border border-zinc-800/80">
                {(
                  [
                    { id: 'beatsync', label: 'Jogar', icon: Zap },
                    { id: 'ranking', label: 'Ranking', icon: Award },
                    { id: 'claquete', label: 'Canal JP', icon: Clapperboard },
                  ] as const
                ).map((t) => {
                  const Icon = t.icon;
                  const active = activeTab === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setActiveTab(t.id)}
                      className={`min-h-[38px] inline-flex items-center justify-center gap-1.5 text-xs font-semibold rounded-sm transition-colors touch-manipulation ${
                        active
                          ? 'bg-amber-400 text-zinc-950'
                          : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{t.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Scrollable Body */}
            <div className="overflow-y-auto overscroll-contain flex-1 pb-[max(1rem,env(safe-area-inset-bottom))]">
              {activeTab === 'beatsync' && (
                <div className="p-4 sm:p-5 space-y-5 select-none">
                  {/* Difficulty Pills + Calibrate */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="grid grid-cols-3 gap-1 p-1 bg-[#060608] border border-zinc-800/80 rounded-md flex-1">
                      {(['normal', 'pro', 'insane'] as const).map((d) => (
                        <button
                          key={d}
                          type="button"
                          disabled={phase === 'playing'}
                          onClick={() => {
                            setDifficulty(d);
                            difficultyRef.current = d;
                            zoneWidthRef.current = DIFFICULTY_CFG[d].zoneWidth;
                            setZoneWidthPct(DIFFICULTY_CFG[d].zoneWidth);
                          }}
                          className={`min-h-[34px] text-xs font-semibold rounded-sm transition-colors disabled:opacity-45 ${
                            difficulty === d
                              ? 'bg-zinc-100 text-zinc-950'
                              : 'text-zinc-400 hover:text-white'
                          }`}
                        >
                          {DIFFICULTY_CFG[d].label}
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowOffset((v) => !v)}
                      aria-label="Calibrar toque"
                      className={`w-10 h-10 rounded-md border inline-flex items-center justify-center shrink-0 ${
                        showOffset
                          ? 'border-amber-400/60 text-amber-300 bg-amber-400/10'
                          : 'border-zinc-800 text-zinc-400 hover:text-white'
                      }`}
                    >
                      <SlidersHorizontal className="w-4 h-4" />
                    </button>
                  </div>

                  {showOffset && (
                    <div className="rounded-md bg-[#060608] border border-zinc-800 px-3.5 py-2.5 space-y-1">
                      <div className="flex justify-between text-[11px] font-mono-tabular">
                        <span className="text-zinc-400">Calibrar atraso Bluetooth/touch</span>
                        <span className="text-amber-400 font-bold">
                          {offsetMs > 0 ? `+${offsetMs}ms` : `${offsetMs}ms`}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={-40}
                        max={40}
                        step={5}
                        value={offsetMs}
                        onChange={(e) => setOffsetMs(Number(e.target.value))}
                        className="w-full accent-amber-400 h-5"
                      />
                    </div>
                  )}

                  {/* Minimal Score HUD */}
                  <div className="flex items-end justify-between gap-4">
                    <div>
                      <p className="text-[11px] text-zinc-500">Pontos</p>
                      <p className="font-mono-tabular text-4xl font-extrabold text-white leading-none tracking-tight">
                        {score.toLocaleString('pt-BR')}
                      </p>
                    </div>
                    <div className="flex items-center gap-4 font-mono-tabular text-right">
                      <div>
                        <p className="text-[10px] text-zinc-500">Combo</p>
                        <p className="text-base font-bold text-amber-400">{combo}×</p>
                      </div>
                      <div>
                        <p className="text-[10px] text-zinc-500">Vidas</p>
                        <div className="flex items-center gap-0.5 mt-0.5">
                          {Array.from({ length: 3 }).map((_, idx) => (
                            <Heart
                              key={idx}
                              className={`w-4 h-4 ${
                                idx < lives ? 'text-rose-500 fill-rose-500' : 'text-zinc-700'
                              }`}
                            />
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Sleek Timeline Track */}
                  <div
                    ref={trackElRef}
                    role="button"
                    tabIndex={-1}
                    aria-label="Toque na pista para cortar na batida"
                    onPointerDown={(e) => {
                      if (phaseRef.current !== 'playing') return;
                      e.preventDefault();
                      handleHit();
                    }}
                    className={`relative h-24 sm:h-22 rounded-xl border bg-[#050507] overflow-hidden cursor-pointer touch-none select-none transition-colors duration-100 ${
                      judgeType === 'perfect'
                        ? 'border-amber-400 shadow-[0_0_24px_-6px_rgba(251,191,36,0.5)]'
                        : judgeType === 'good'
                          ? 'border-emerald-400/80'
                          : judgeType === 'miss'
                            ? 'border-rose-500/80'
                            : 'border-zinc-800'
                    }`}
                  >
                    {/* Subtle waveform background */}
                    <div className="absolute inset-0 flex items-center justify-between px-2 pointer-events-none opacity-25">
                      {Array.from({ length: 28 }).map((_, i) => (
                        <span
                          key={i}
                          style={{ height: `${24 + ((i * 23) % 48)}%` }}
                          className="w-1 rounded-full bg-zinc-500"
                        />
                      ))}
                    </div>

                    {/* Target Beat Zone */}
                    <div
                      style={{ left: `${targetStartPct}%`, width: `${zoneWidthPct}%` }}
                      className="absolute inset-y-0 bg-amber-400/25 border-x-2 border-amber-400 pointer-events-none"
                    >
                      <div className="absolute inset-y-0 left-1/2 -translate-x-1/2 w-[35%] bg-amber-300/45" />
                    </div>

                    {/* Playhead */}
                    <div
                      ref={playheadElRef}
                      style={{ transform: 'translate3d(24px, 0, 0)', willChange: 'transform' }}
                      className="absolute inset-y-0 left-0 w-1 -ml-[2px] bg-white shadow-[0_0_14px_rgba(255,255,255,0.9)] pointer-events-none"
                    />
                  </div>

                  <div className="flex items-center justify-between text-xs">
                    <span
                      className={`font-semibold ${
                        judgeType === 'perfect'
                          ? 'text-amber-300'
                          : judgeType === 'good'
                            ? 'text-emerald-400'
                            : judgeType === 'miss'
                              ? 'text-rose-400'
                              : 'text-zinc-400'
                      }`}
                    >
                      {judgeText}
                    </span>
                    <span className="font-mono-tabular text-zinc-500">
                      Recorde: {bestByDiff[difficulty].toLocaleString('pt-BR')}
                    </span>
                  </div>

                  {phase === 'gameover' ? (
                    <div className="space-y-3 pt-2 border-t border-zinc-800/80">
                      {score > 0 && !scoreSubmitted && (
                        <form onSubmit={(e) => void handleSaveScore(e)} className="flex gap-2">
                          <input
                            type="text"
                            maxLength={24}
                            value={playerNameInput}
                            onChange={(e) => setPlayerNameInput(e.target.value)}
                            placeholder="Seu @ ou nome"
                            className="flex-1 min-w-0 min-h-[46px] px-3.5 rounded-md bg-[#060608] border border-zinc-700 focus:border-amber-400 text-base sm:text-sm text-white placeholder:text-zinc-500 focus:outline-none select-text"
                          />
                          <button
                            type="submit"
                            disabled={submittingScore}
                            className="min-h-[44px] px-4 rounded-md bg-amber-400 hover:bg-amber-300 text-zinc-950 text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
                          >
                            <Send className="w-3.5 h-3.5" />
                            <span>{submittingScore ? '...' : 'Salvar'}</span>
                          </button>
                        </form>
                      )}
                      {boardMessage && (
                        <p className="text-xs text-amber-300 font-medium">{boardMessage}</p>
                      )}
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => startNewRun(difficulty)}
                          className="min-h-[46px] rounded-md bg-zinc-100 hover:bg-white text-zinc-950 text-xs font-bold inline-flex items-center justify-center gap-1.5"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>Jogar de novo</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setRankingDiff(difficulty);
                            setActiveTab('ranking');
                          }}
                          className="min-h-[46px] rounded-md border border-zinc-700 hover:border-amber-400/60 text-zinc-100 text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                        >
                          <Trophy className="w-3.5 h-3.5 text-amber-400" />
                          <span>Ver Ranking</span>
                        </button>
                      </div>
                    </div>
                  ) : phase === 'playing' ? (
                    <button
                      type="button"
                      onPointerDown={(e) => {
                        e.preventDefault();
                        handleHit();
                      }}
                      className="w-full min-h-[82px] sm:min-h-[74px] rounded-xl font-display text-lg sm:text-base font-extrabold bg-amber-400 active:bg-amber-300 text-zinc-950 transition-transform active:scale-[0.97] touch-none select-none shadow-[0_8px_28px_-10px_rgba(251,191,36,0.55)]"
                    >
                      Cortar na batida
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => startNewRun(difficulty)}
                      className="w-full min-h-[68px] rounded-xl font-display text-base font-extrabold bg-zinc-100 hover:bg-white text-zinc-950 transition-transform active:scale-[0.98] touch-manipulation"
                    >
                      Começar
                    </button>
                  )}
                </div>
              )}

              {activeTab === 'ranking' && (
                <div className="p-5 space-y-4">
                  {/* Fair League Switcher */}
                  <div className="grid grid-cols-3 gap-1 p-1 rounded-md bg-[#060608] border border-zinc-800/80">
                    {(['normal', 'pro', 'insane'] as const).map((tier) => (
                      <button
                        key={tier}
                        type="button"
                        onClick={() => setRankingDiff(tier)}
                        className={`min-h-[38px] rounded-sm text-xs font-bold transition-colors touch-manipulation ${
                          rankingDiff === tier
                            ? 'bg-amber-400 text-zinc-950'
                            : 'text-zinc-400 hover:text-white'
                        }`}
                      >
                        {DIFFICULTY_CFG[tier].label}
                      </button>
                    ))}
                  </div>

                  <AnimatePresence mode="wait">
                    <motion.div
                      key={rankingDiff}
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -6 }}
                      transition={{ duration: 0.16 }}
                      className="space-y-3"
                    >
                      {list.length === 0 ? (
                        <div className="py-12 text-center space-y-3 border border-dashed border-zinc-800 rounded-lg bg-[#08080b]">
                          <Trophy className="w-7 h-7 text-amber-400/80 mx-auto" />
                          <p className="text-sm text-zinc-300 font-medium">
                            {loadingBoard
                              ? 'Carregando ranking...'
                              : `Ninguém pontuou no modo ${DIFFICULTY_CFG[rankingDiff].label} ainda.`}
                          </p>
                          <button
                            type="button"
                            onClick={() => {
                              setDifficulty(rankingDiff);
                              difficultyRef.current = rankingDiff;
                              setActiveTab('beatsync');
                            }}
                            className="min-h-[40px] px-5 rounded-md bg-amber-400 hover:bg-amber-300 text-zinc-950 text-xs font-bold transition-colors"
                          >
                            Ser o #1 agora
                          </button>
                        </div>
                      ) : (
                        <>
                          {/* #1 Leader Spotlight */}
                          {top1 && (
                            <div className="rounded-lg border border-amber-400/45 bg-gradient-to-br from-amber-400/12 via-[#12110c] to-[#0a0a0d] p-4 flex items-center justify-between gap-4">
                              <div className="flex items-center gap-3.5 min-w-0">
                                <span className="w-10 h-10 rounded-full bg-amber-400/20 border border-amber-400/60 text-amber-300 inline-flex items-center justify-center shrink-0">
                                  <Trophy className="w-5 h-5" />
                                </span>
                                <div className="min-w-0">
                                  <p className="text-[11px] font-mono-tabular text-amber-400 font-semibold">
                                    Líder · {DIFFICULTY_CFG[rankingDiff].label}
                                  </p>
                                  <p className="font-display text-base font-extrabold text-white truncate">
                                    {top1.playerName}
                                    {lastSubmittedEntryId === top1.id ? ' (Você)' : ''}
                                  </p>
                                  <p className="text-[11px] font-mono-tabular text-zinc-400">
                                    Combo {top1.maxCombo}× · Precisão {top1.accuracyPct}%
                                  </p>
                                </div>
                              </div>
                              <div className="text-right shrink-0">
                                <p className="text-[10px] text-zinc-400">Pontos</p>
                                <p className="font-mono-tabular text-2xl font-extrabold text-amber-400 leading-none">
                                  {top1.score.toLocaleString('pt-BR')}
                                </p>
                              </div>
                            </div>
                          )}

                          {/* Clean Hairline Leaderboard Table */}
                          {list.length > 1 && (
                            <div className="rounded-lg border border-zinc-800/80 bg-[#08080b] overflow-hidden divide-y divide-zinc-800/70">
                              <div className="px-3.5 py-2 flex items-center justify-between text-[10px] font-mono-tabular text-zinc-500 bg-[#0d0d12]">
                                <span>Posição / Jogador</span>
                                <span>Pontos</span>
                              </div>
                              {list.slice(1).map((row, idx) => {
                                const place = idx + 2;
                                const isMine = lastSubmittedEntryId === row.id;
                                return (
                                  <div
                                    key={row.id}
                                    className={`px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs transition-colors ${
                                      isMine
                                        ? 'bg-amber-400/12'
                                        : 'hover:bg-white/[0.02]'
                                    }`}
                                  >
                                    <div className="flex items-center gap-3 min-w-0">
                                      <span
                                        className={`w-6 font-mono-tabular text-xs font-extrabold shrink-0 ${
                                          place === 2
                                            ? 'text-zinc-200'
                                            : place === 3
                                              ? 'text-amber-500'
                                              : 'text-zinc-500'
                                        }`}
                                      >
                                        #{place}
                                      </span>
                                      <div className="min-w-0">
                                        <p className="font-semibold text-white truncate">
                                          {row.playerName}
                                          {isMine ? ' (Você)' : ''}
                                        </p>
                                        <p className="text-[10px] font-mono-tabular text-zinc-500">
                                          Combo {row.maxCombo}× · {row.accuracyPct}%
                                        </p>
                                      </div>
                                    </div>
                                    <span className="font-mono-tabular text-sm font-bold text-amber-400 shrink-0">
                                      {row.score.toLocaleString('pt-BR')}
                                    </span>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </>
                      )}
                    </motion.div>
                  </AnimatePresence>
                </div>
              )}

              {activeTab === 'claquete' && (
                <div className="p-6 text-center space-y-4">
                  <div className="w-14 h-14 rounded-full bg-amber-400 text-zinc-950 font-display text-xl font-extrabold inline-flex items-center justify-center mx-auto">
                    JP
                  </div>
                  <div className="space-y-1">
                    <h3 className="font-display text-xl font-bold text-white">@JPEdits00</h3>
                    <p className="text-xs text-zinc-400 max-w-xs mx-auto leading-relaxed">
                      Organizador oficial do CAMP JP. Acompanhe as votações, os confrontos e as
                      próximas edições diretamente pelo canal.
                    </p>
                  </div>
                  <a
                    href="https://www.youtube.com/@JPEdits00"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[44px] inline-flex items-center justify-center gap-2 px-5 rounded-md bg-amber-400 hover:bg-amber-300 text-zinc-950 text-xs font-bold transition-colors"
                  >
                    <span>Abrir canal no YouTube</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );

  return typeof document !== 'undefined' ? createPortal(modalTree, document.body) : modalTree;
}
