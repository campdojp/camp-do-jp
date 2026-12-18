import {
  Award,
  Clapperboard,
  ExternalLink,
  Film,
  Flame,
  Heart,
  Palette,
  RotateCcw,
  Send,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Trophy,
  Volume2,
  VolumeX,
  X,
  Zap,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from '../context/RouterContext';
import { playStudioTone, useTheme } from '../context/ThemeContext';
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

const DIRECTOR_TAKES = [
  'A edição certa transforma 10 segundos em uma cena inesquecível.',
  'Ritmo, impacto e sound design decidem o campeão do CAMP JP.',
  'Respeita o corte na batida — bem-vindo aos bastidores do @JPEdits00.',
  'Da fase de grupos até a Grande Final, cada frame conta.',
  'Grandes novidades estão sendo preparadas nos bastidores do estúdio!',
];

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
  normal: { label: 'Normal', zoneWidth: 14, baseSpeed: 0.9, maxSpeed: 2.15, speedStep: 0.06, mult: 1 },
  pro: { label: 'Pro', zoneWidth: 10.5, baseSpeed: 1.18, maxSpeed: 2.8, speedStep: 0.085, mult: 1.35 },
  insane: { label: 'Insano', zoneWidth: 7.8, baseSpeed: 1.48, maxSpeed: 3.4, speedStep: 0.11, mult: 1.85 },
};

const BEST_SCORE_KEY = 'campjp_beatsync_best_v2';
const PLAYER_NAME_KEY = 'campjp_beatsync_player_v1';
const GAME_PREFS_KEY = 'campjp_beatsync_prefs_v1';

interface BeatSyncPrefs {
  metronomeOn: boolean;
  hapticsOn: boolean;
  bigPad: boolean;
  offsetMs: number;
}

const DEFAULT_GAME_PREFS: BeatSyncPrefs = {
  metronomeOn: true,
  hapticsOn: true,
  bigPad: true,
  offsetMs: 0,
};

function readInitialGamePrefs(): BeatSyncPrefs {
  if (typeof window === 'undefined') return DEFAULT_GAME_PREFS;
  try {
    const raw = window.localStorage.getItem(GAME_PREFS_KEY);
    if (!raw) return DEFAULT_GAME_PREFS;
    const parsed = JSON.parse(raw) as Partial<BeatSyncPrefs>;
    return {
      metronomeOn: parsed.metronomeOn !== false,
      hapticsOn: parsed.hapticsOn !== false,
      bigPad: parsed.bigPad !== false,
      offsetMs: Math.max(-40, Math.min(40, Math.round(Number(parsed.offsetMs) || 0))),
    };
  } catch {
    return DEFAULT_GAME_PREFS;
  }
}

export function JpEditsEasterEgg({
  open,
  initialTab = 'claquete',
  onClose,
}: JpEditsEasterEggProps) {
  const { navigate } = useRouter();
  const { theme, setTheme, soundEnabled, setSoundEnabled, studioRecHud, setStudioRecHud } =
    useTheme();

  const [activeTab, setActiveTab] = useState<EasterEggTab>(initialTab);
  const [takeNumber, setTakeNumber] = useState(1);
  const [clapping, setClapping] = useState(false);

  // Beat-Sync Pro State
  const [difficulty, setDifficulty] = useState<SyncDifficulty>('pro');
  const [phase, setPhase] = useState<GamePhase>('idle');
  const [lives, setLives] = useState(3);
  const [playheadPct, setPlayheadPct] = useState(12);
  const [targetStartPct, setTargetStartPct] = useState(44);
  const [zoneWidthPct, setZoneWidthPct] = useState(DIFFICULTY_CFG.pro.zoneWidth);
  const [score, setScore] = useState(0);
  const [combo, setCombo] = useState(0);
  const [maxCombo, setMaxCombo] = useState(0);
  const [totalHits, setTotalHits] = useState(0);
  const [totalAttempts, setTotalAttempts] = useState(0);
  const [perfectCount, setPerfectCount] = useState(0);
  const [judgeType, setJudgeType] = useState<'idle' | 'perfect' | 'good' | 'miss'>('idle');
  const [lastJudge, setLastJudge] = useState(
    'Toque no botão abaixo (ou na faixa) quando a agulha passar na zona dourada!',
  );
  const [missPulse, setMissPulse] = useState(false);
  const [showGameConfig, setShowGameConfig] = useState(false);
  const [gamePrefs, setGamePrefs] = useState<BeatSyncPrefs>(readInitialGamePrefs);
  const [bestScore, setBestScore] = useState<number>(() => {
    try {
      const saved = Number(window.localStorage.getItem(BEST_SCORE_KEY) || '0');
      return Number.isFinite(saved) ? saved : 0;
    } catch {
      return 0;
    }
  });

  // Leaderboard State
  const [leaderboard, setLeaderboard] = useState<BeatSyncLeaderboardEntry[]>([]);
  const [loadingBoard, setLoadingBoard] = useState(false);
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

  const rafRef = useRef<number | null>(null);
  const dirRef = useRef<1 | -1>(1);
  const posRef = useRef<number>(12);
  const speedRef = useRef<number>(DIFFICULTY_CFG.pro.baseSpeed);
  const phaseRef = useRef<GamePhase>('idle');
  phaseRef.current = phase;
  const targetCenterRef = useRef<number>(targetStartPct + zoneWidthPct / 2);
  targetCenterRef.current = targetStartPct + zoneWidthPct / 2;
  const metronomeOnRef = useRef<boolean>(gamePrefs.metronomeOn);
  metronomeOnRef.current = gamePrefs.metronomeOn;
  const soundEnabledRef = useRef<boolean>(soundEnabled);
  soundEnabledRef.current = soundEnabled;

  // Persistent AudioContext prevents iOS/Android WebAudio lag during fast hits
  const audioCtxRef = useRef<AudioContext | null>(null);
  const wasOpenRef = useRef<boolean>(false);

  const triggerSynth = useCallback(
    (
      freqStart: number,
      freqEnd: number,
      duration = 0.065,
      gainPeak = 0.13,
      wave: OscillatorType = 'triangle',
    ) => {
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
        if (ctx.state === 'suspended') {
          void ctx.resume().catch(() => {});
        }
        const now = ctx.currentTime;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = wave;
        osc.frequency.setValueAtTime(freqStart, now);
        osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), now + duration * 0.85);
        gain.gain.setValueAtTime(gainPeak, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + duration + 0.01);
      } catch {
        // Ignore browser audio block
      }
    },
    [],
  );

  const triggerHaptic = useCallback(
    (pattern: number | number[]) => {
      if (!gamePrefs.hapticsOn || typeof navigator === 'undefined') return;
      try {
        if (typeof navigator.vibrate === 'function') {
          navigator.vibrate(pattern);
        }
      } catch {
        // Ignore unsupported devices
      }
    },
    [gamePrefs.hapticsOn],
  );

  const updateGamePrefs = (patch: Partial<BeatSyncPrefs>) => {
    setGamePrefs((prev) => {
      const next = { ...prev, ...patch };
      try {
        window.localStorage.setItem(GAME_PREFS_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  const loadLeaderboard = useCallback(async () => {
    setLoadingBoard(true);
    try {
      const list = await fetchSyncLeaderboard(15);
      setLeaderboard(list);
    } catch {
      // Non-fatal in preview mode
    } finally {
      setLoadingBoard(false);
    }
  }, []);

  // Sync activeTab ONLY on closed -> open transition (never mid-game when `phase` changes!)
  useEffect(() => {
    if (open && !wasOpenRef.current) {
      setActiveTab(initialTab);
      void loadLeaderboard();
    } else if (!open && wasOpenRef.current) {
      setPhase((prev) => (prev === 'playing' ? 'idle' : prev));
    }
    wasOpenRef.current = open;
  }, [open, initialTab, loadLeaderboard]);

  // Animation loop for Beat-Sync Pro
  useEffect(() => {
    if (!open || activeTab !== 'beatsync' || phase !== 'playing') {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      return;
    }

    let lastTime = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(40, now - lastTime);
      lastTime = now;

      const prevPos = posRef.current;
      let next = prevPos + dirRef.current * speedRef.current * (dt / 16.67);
      let bounced = false;
      if (next >= 96) {
        next = 96;
        dirRef.current = -1;
        bounced = true;
      } else if (next <= 4) {
        next = 4;
        dirRef.current = 1;
        bounced = true;
      }

      if (metronomeOnRef.current) {
        if (bounced) {
          triggerSynth(190, 120, 0.035, 0.045, 'sine');
        } else {
          const center = targetCenterRef.current;
          const crossedCenter =
            (prevPos < center && next >= center) || (prevPos > center && next <= center);
          if (crossedCenter) {
            triggerSynth(460, 400, 0.028, 0.04, 'sine');
          }
        }
      }

      posRef.current = next;
      setPlayheadPct(next);
      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [open, activeTab, phase, triggerSynth]);

  const startNewRun = useCallback(
    (diff: SyncDifficulty = difficulty) => {
      const cfg = DIFFICULTY_CFG[diff];
      posRef.current = 8;
      dirRef.current = 1;
      speedRef.current = cfg.baseSpeed;
      setPlayheadPct(8);
      setZoneWidthPct(cfg.zoneWidth);
      setTargetStartPct(38 + Math.floor(Math.random() * 28));
      setLives(3);
      setScore(0);
      setCombo(0);
      setMaxCombo(0);
      setTotalHits(0);
      setTotalAttempts(0);
      setPerfectCount(0);
      setScoreSubmitted(false);
      setBoardMessage(null);
      setJudgeType('idle');
      setMissPulse(false);
      setShowGameConfig(false);
      setLastJudge('Timeline rodando! Acerte dentro da faixa dourada.');
      setPhase('playing');
      triggerSynth(520, 780, 0.08, 0.12);
    },
    [difficulty, triggerSynth],
  );

  const handleBeatHit = useCallback(() => {
    if (phaseRef.current !== 'playing') {
      startNewRun(difficulty);
      return;
    }

    const cfg = DIFFICULTY_CFG[difficulty];
    // Apply player's ms latency compensation along movement vector
    const offsetDelta = (gamePrefs.offsetMs / 16.67) * speedRef.current * dirRef.current;
    const adjustedPos = Math.max(4, Math.min(96, posRef.current - offsetDelta));
    const targetCenter = targetStartPct + zoneWidthPct / 2;
    const distance = Math.abs(adjustedPos - targetCenter);
    const perfectThreshold = Math.max(2.2, zoneWidthPct * 0.3);
    const goodThreshold = zoneWidthPct * 0.64;

    setTotalAttempts((n) => n + 1);

    if (distance <= perfectThreshold) {
      triggerSynth(920, 1480, 0.09, 0.15);
      triggerHaptic(12);
      const nextCombo = combo + 1;
      const feverMult = nextCombo >= 10 ? 3 : nextCombo >= 5 ? 2 : 1;
      const gained = Math.round((120 + nextCombo * 28) * cfg.mult * feverMult);
      const nextScore = score + gained;
      setCombo(nextCombo);
      setMaxCombo((prev) => Math.max(prev, nextCombo));
      setTotalHits((n) => n + 1);
      setPerfectCount((n) => n + 1);
      setScore(nextScore);
      setJudgeType('perfect');
      setLastJudge(
        `FRAME PERFEITO! +${gained} pts${feverMult > 1 ? ` · FEVER ${feverMult}×` : ''}`,
      );

      const dynamicWidth = Math.max(5.4, cfg.zoneWidth - nextCombo * 0.2);
      setZoneWidthPct(dynamicWidth);
      speedRef.current = Math.min(cfg.maxSpeed, cfg.baseSpeed + nextCombo * cfg.speedStep);
      setTargetStartPct(
        10 + Math.floor(Math.random() * Math.max(38, Math.floor(78 - dynamicWidth))),
      );

      if (nextScore > bestScore) {
        setBestScore(nextScore);
        try {
          window.localStorage.setItem(BEST_SCORE_KEY, String(nextScore));
        } catch {
          // Ignore storage
        }
      }
    } else if (distance <= goodThreshold) {
      triggerSynth(620, 480, 0.07, 0.12);
      triggerHaptic(8);
      const nextCombo = combo + 1;
      const feverMult = nextCombo >= 10 ? 2 : 1;
      const gained = Math.round((65 + nextCombo * 14) * cfg.mult * feverMult);
      const nextScore = score + gained;
      setCombo(nextCombo);
      setMaxCombo((prev) => Math.max(prev, nextCombo));
      setTotalHits((n) => n + 1);
      setScore(nextScore);
      setJudgeType('good');
      setLastJudge(`BOM CORTE! +${gained} pts (Combo ${nextCombo}×)`);
      speedRef.current = Math.min(
        cfg.maxSpeed,
        cfg.baseSpeed + nextCombo * (cfg.speedStep * 0.75),
      );
      setTargetStartPct(
        10 + Math.floor(Math.random() * Math.max(38, Math.floor(78 - zoneWidthPct))),
      );

      if (nextScore > bestScore) {
        setBestScore(nextScore);
        try {
          window.localStorage.setItem(BEST_SCORE_KEY, String(nextScore));
        } catch {
          // Ignore storage
        }
      }
    } else {
      triggerSynth(165, 78, 0.14, 0.15);
      triggerHaptic([24, 30, 24]);
      const nextLives = lives - 1;
      setLives(nextLives);
      setCombo(0);
      setMissPulse(true);
      window.setTimeout(() => setMissPulse(false), 260);
      setJudgeType('miss');
      speedRef.current = cfg.baseSpeed;
      setZoneWidthPct(cfg.zoneWidth);

      if (nextLives <= 0) {
        setPhase('gameover');
        setLastJudge('FIM DE TAKE! Salve sua pontuação no ranking global.');
      } else {
        setLastJudge(`FORA DO BEAT! -1 vida (${nextLives} restante${nextLives > 1 ? 's' : ''})`);
      }
    }
  }, [
    bestScore,
    combo,
    difficulty,
    gamePrefs.offsetMs,
    lives,
    score,
    startNewRun,
    targetStartPct,
    triggerHaptic,
    triggerSynth,
    zoneWidthPct,
  ]);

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
        handleBeatHit();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose, activeTab, handleBeatHit]);

  const handleClap = () => {
    triggerSynth(680, 110, 0.065, 0.15);
    setClapping(true);
    setTakeNumber((t) => t + 1);
    window.setTimeout(() => setClapping(false), 240);
  };

  const accuracyPct =
    totalAttempts > 0 ? Math.min(100, Math.round((totalHits / totalAttempts) * 100)) : 0;

  const handleSaveScore = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingScore || scoreSubmitted || score <= 0) return;
    setSubmittingScore(true);
    setBoardMessage(null);
    try {
      const cleanName = playerNameInput.trim().slice(0, 24);
      if (cleanName.length < 2) {
        setBoardMessage('Digite seu nome ou @ com pelo menos 2 caracteres.');
        return;
      }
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
      setLeaderboard(saved.leaderboard);
      setScoreSubmitted(true);
      setBoardMessage(`"${saved.entry.playerName}" salvo no Ranking Global!`);
      triggerSynth(740, 1180, 0.1, 0.14);
    } catch (err) {
      setBoardMessage(err instanceof Error ? err.message : 'Erro ao enviar pontuação.');
    } finally {
      setSubmittingScore(false);
    }
  };

  const quote = DIRECTOR_TAKES[(takeNumber - 1) % DIRECTOR_TAKES.length];
  const feverLevel = combo >= 10 ? 3 : combo >= 5 ? 2 : 1;
  const nextFeverProgress =
    combo >= 10 ? 100 : combo >= 5 ? ((combo - 5) / 5) * 100 : (combo / 5) * 100;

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
          className="fixed inset-0 z-50 bg-black/88 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.97, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 12 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            className="w-full max-w-2xl border border-zinc-700/90 bg-[#0b0b0e] rounded-t-2xl sm:rounded-sm overflow-hidden shadow-2xl max-h-[94dvh] flex flex-col"
          >
            {/* Interactive Cinema Clapperboard Header */}
            <motion.div
              animate={{ rotate: clapping ? -5 : 0 }}
              transition={{ type: 'spring', stiffness: 520, damping: 24 }}
              style={{ transformOrigin: 'left bottom' }}
              className="border-b-2 border-amber-400/80 bg-[repeating-linear-gradient(-45deg,#18181b,#18181b_14px,#f59e0b_14px,#f59e0b_28px)] h-8 relative flex items-center justify-end px-3 shrink-0"
            >
              <button
                type="button"
                onClick={onClose}
                aria-label="Fechar bastidores"
                className="min-w-[38px] min-h-[26px] inline-flex items-center justify-center rounded-sm bg-[#0b0b0e]/95 text-zinc-200 hover:text-white touch-manipulation"
              >
                <X className="w-4 h-4" />
              </button>
            </motion.div>

            {/* Touch-Friendly Sub-Tabs */}
            <div className="px-4 sm:px-6 pt-3 pb-3 flex items-center gap-1.5 border-b border-zinc-800/80 overflow-x-auto shrink-0">
              {(
                [
                  { id: 'beatsync', label: 'Beat-Sync Pro', icon: Zap },
                  { id: 'ranking', label: 'Top 15', icon: Award },
                  { id: 'claquete', label: 'Claquete @JP', icon: Clapperboard },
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
                    className={`min-h-[42px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-sm border transition-colors whitespace-nowrap shrink-0 touch-manipulation ${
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

            <div className="overflow-y-auto flex-1 pb-[env(safe-area-inset-bottom)]">
              {activeTab === 'claquete' && (
                <div className="p-5 sm:p-6 space-y-5">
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
                      className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-sm transition-colors touch-manipulation"
                    >
                      <Clapperboard className="w-4 h-4" />
                      <span>Bater Claquete</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setActiveTab('beatsync')}
                      className="min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold border border-amber-400/50 text-amber-300 hover:bg-amber-400/10 rounded-sm transition-colors touch-manipulation"
                    >
                      <Zap className="w-3.5 h-3.5" />
                      <span>Abrir Beat-Sync Pro</span>
                    </button>

                    <a
                      href="https://www.youtube.com/@JPEdits00"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-medium text-zinc-200 border border-zinc-700 hover:border-zinc-500 rounded-sm transition-colors"
                    >
                      <span>Canal @JPEdits00</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  </div>
                </div>
              )}

              {activeTab === 'beatsync' && (
                <div className="p-4 sm:p-6 space-y-4 touch-manipulation select-none">
                  {/* Top HUD */}
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800/80 pb-3">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <p className="font-mono-tabular text-[11px] uppercase tracking-wider text-amber-400">
                          DESAFIO DO EDITOR
                        </p>
                        {feverLevel > 1 && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-mono-tabular font-bold bg-amber-400/20 border border-amber-400/60 text-amber-300 rounded-sm">
                            <Flame className="w-3 h-3" />
                            <span>FEVER {feverLevel}×</span>
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5" aria-label={`Vidas: ${lives}`}>
                        {Array.from({ length: 3 }).map((_, idx) => (
                          <Heart
                            key={idx}
                            className={`w-4 h-4 transition-all ${
                              idx < lives
                                ? 'text-red-500 fill-red-500 scale-100'
                                : 'text-zinc-700 scale-90'
                            }`}
                          />
                        ))}
                        <span className="font-mono-tabular text-[11px] text-zinc-400 ml-1">
                          Precisão {accuracyPct}%
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-3.5 sm:gap-4 text-right font-mono-tabular">
                      <div>
                        <p className="text-[10px] text-zinc-500">COMBO</p>
                        <p className="text-base font-bold text-zinc-100">{combo}×</p>
                      </div>
                      <div>
                        <p className="text-[10px] text-zinc-500">PONTOS</p>
                        <p className="text-lg font-bold text-white">{score}</p>
                      </div>
                      <div>
                        <p className="text-[10px] text-zinc-500">RECORDE</p>
                        <p className="text-base font-bold text-amber-400">{bestScore}</p>
                      </div>
                    </div>
                  </div>

                  {/* Difficulty Picker + In-Game Settings Toggle */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="grid grid-cols-3 gap-1.5 flex-1 sm:flex-none">
                      {(['normal', 'pro', 'insane'] as const).map((d) => {
                        const active = difficulty === d;
                        return (
                          <button
                            key={d}
                            type="button"
                            disabled={phase === 'playing'}
                            onClick={() => {
                              setDifficulty(d);
                              setZoneWidthPct(DIFFICULTY_CFG[d].zoneWidth);
                            }}
                            className={`min-h-[40px] px-3 py-1.5 text-xs font-semibold rounded-sm border transition-colors ${
                              active
                                ? 'bg-zinc-100 text-zinc-950 border-zinc-100'
                                : 'bg-[#08080a] text-zinc-400 border-zinc-800 hover:text-white disabled:opacity-45'
                            }`}
                          >
                            {DIFFICULTY_CFG[d].label}
                          </button>
                        );
                      })}
                    </div>

                    <button
                      type="button"
                      onClick={() => setShowGameConfig((prev) => !prev)}
                      className={`min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-sm border transition-colors ${
                        showGameConfig
                          ? 'border-amber-400/70 bg-amber-400/15 text-amber-300'
                          : 'border-zinc-800 bg-[#08080a] text-zinc-300 hover:border-zinc-600'
                      }`}
                    >
                      <SlidersHorizontal className="w-3.5 h-3.5" />
                      <span>Ajustes</span>
                    </button>
                  </div>

                  {/* Expandable Game Settings Panel */}
                  {showGameConfig && (
                    <div className="border border-zinc-800 bg-[#08080a] p-3.5 rounded-sm space-y-3 text-xs">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => updateGamePrefs({ metronomeOn: !gamePrefs.metronomeOn })}
                          className={`min-h-[42px] px-3 py-2 rounded-sm border flex items-center justify-between gap-2 ${
                            gamePrefs.metronomeOn
                              ? 'border-amber-400/60 bg-amber-400/10 text-white'
                              : 'border-zinc-800 bg-[#0b0b0e] text-zinc-400'
                          }`}
                        >
                          <span className="inline-flex items-center gap-2">
                            {gamePrefs.metronomeOn ? (
                              <Volume2 className="w-3.5 h-3.5 text-amber-400" />
                            ) : (
                              <VolumeX className="w-3.5 h-3.5" />
                            )}
                            <span>Metrônomo no Beat</span>
                          </span>
                          <span className="font-mono-tabular font-bold text-amber-400">
                            {gamePrefs.metronomeOn ? 'ON' : 'OFF'}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => updateGamePrefs({ hapticsOn: !gamePrefs.hapticsOn })}
                          className={`min-h-[42px] px-3 py-2 rounded-sm border flex items-center justify-between gap-2 ${
                            gamePrefs.hapticsOn
                              ? 'border-amber-400/60 bg-amber-400/10 text-white'
                              : 'border-zinc-800 bg-[#0b0b0e] text-zinc-400'
                          }`}
                        >
                          <span className="inline-flex items-center gap-2">
                            <Smartphone className="w-3.5 h-3.5 text-amber-400" />
                            <span>Vibração no Celular</span>
                          </span>
                          <span className="font-mono-tabular font-bold text-amber-400">
                            {gamePrefs.hapticsOn ? 'ON' : 'OFF'}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => updateGamePrefs({ bigPad: !gamePrefs.bigPad })}
                          className={`min-h-[42px] px-3 py-2 rounded-sm border flex items-center justify-between gap-2 ${
                            gamePrefs.bigPad
                              ? 'border-amber-400/60 bg-amber-400/10 text-white'
                              : 'border-zinc-800 bg-[#0b0b0e] text-zinc-400'
                          }`}
                        >
                          <span>Botão Mobile XL</span>
                          <span className="font-mono-tabular font-bold text-amber-400">
                            {gamePrefs.bigPad ? 'XL' : 'PADRÃO'}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setSoundEnabled(!soundEnabled)}
                          className={`min-h-[42px] px-3 py-2 rounded-sm border flex items-center justify-between gap-2 ${
                            soundEnabled
                              ? 'border-amber-400/60 bg-amber-400/10 text-white'
                              : 'border-zinc-800 bg-[#0b0b0e] text-zinc-400'
                          }`}
                        >
                          <span>Áudio do Jogo</span>
                          <span className="font-mono-tabular font-bold text-amber-400">
                            {soundEnabled ? 'ON' : 'MUDO'}
                          </span>
                        </button>
                      </div>

                      <div className="pt-1 space-y-1.5">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-zinc-300">
                            Calibração de Latência (útil p/ fone Bluetooth/touch)
                          </span>
                          <span className="font-mono-tabular font-bold text-amber-400">
                            {gamePrefs.offsetMs > 0
                              ? `+${gamePrefs.offsetMs}ms`
                              : `${gamePrefs.offsetMs}ms`}
                          </span>
                        </div>
                        <input
                          type="range"
                          min={-40}
                          max={40}
                          step={5}
                          value={gamePrefs.offsetMs}
                          onChange={(e) => updateGamePrefs({ offsetMs: Number(e.target.value) })}
                          aria-label="Calibração de latência em milissegundos"
                          className="w-full accent-amber-400"
                        />
                      </div>
                    </div>
                  )}

                  {/* Visual Waveform + Interactive Gold Beat Track */}
                  <motion.div
                    animate={missPulse ? { x: [0, -5, 5, -3, 3, 0] } : { x: 0 }}
                    transition={{ duration: 0.22 }}
                    className={`border rounded-sm p-3.5 space-y-3 bg-[#050506] ${
                      missPulse ? 'border-red-500/70' : 'border-zinc-800'
                    }`}
                  >
                    {/* Fever Progress Strip */}
                    <div className="flex items-center gap-2 text-[10px] font-mono-tabular text-zinc-500">
                      <span>{combo >= 10 ? 'FEVER MÁX 3×' : combo >= 5 ? 'FEVER 2×' : 'FEVER'}</span>
                      <div className="flex-1 h-1 bg-zinc-900 rounded-sm overflow-hidden">
                        <div
                          style={{ width: `${Math.min(100, Math.max(4, nextFeverProgress))}%` }}
                          className="h-full bg-amber-400 transition-all duration-150"
                        />
                      </div>
                      <span className="text-zinc-400">{combo}/10</span>
                    </div>

                    {/* Reactive Edit Bars */}
                    <div className="flex items-end justify-between gap-1 h-8 px-1" aria-hidden="true">
                      {Array.from({ length: 24 }).map((_, i) => {
                        const centerIdx = Math.round((playheadPct / 100) * 23);
                        const dist = Math.abs(i - centerIdx);
                        const hPct =
                          phase === 'playing'
                            ? Math.max(22, 95 - dist * 16)
                            : 28 + ((i * 17) % 45);
                        const insideZone =
                          (i / 23) * 100 >= targetStartPct &&
                          (i / 23) * 100 <= targetStartPct + zoneWidthPct;
                        return (
                          <div
                            key={i}
                            style={{ height: `${hPct}%` }}
                            className={`flex-1 rounded-t-sm transition-all duration-75 ${
                              insideZone ? 'bg-amber-400/75' : 'bg-zinc-700/70'
                            }`}
                          />
                        );
                      })}
                    </div>

                    {/* Timeline Track (also tappable directly on mobile/desktop!) */}
                    <div
                      role="button"
                      tabIndex={-1}
                      aria-label="Timeline de corte — toque também aqui para acertar o beat"
                      onPointerDown={(e) => {
                        e.preventDefault();
                        handleBeatHit();
                      }}
                      className="relative h-20 sm:h-16 border border-zinc-800 bg-[#09090d] rounded-sm overflow-hidden select-none cursor-pointer touch-manipulation"
                    >
                      <div
                        style={{ left: `${targetStartPct}%`, width: `${zoneWidthPct}%` }}
                        className="absolute top-0 bottom-0 bg-amber-400/20 border-x-2 border-amber-400/90 transition-all duration-100"
                      >
                        <div className="absolute inset-y-0 left-1/2 -translate-x-1/2 w-[32%] bg-amber-300/50" />
                      </div>

                      <div className="absolute inset-0 flex justify-between px-2 items-end pb-1 pointer-events-none">
                        {Array.from({ length: 17 }).map((_, idx) => (
                          <span key={idx} className="w-px h-2.5 bg-zinc-800" />
                        ))}
                      </div>

                      <div
                        style={{ left: `${playheadPct}%` }}
                        className="absolute top-0 bottom-0 w-1 -ml-[2px] bg-white shadow-[0_0_14px_rgba(255,255,255,0.95)] pointer-events-none"
                      >
                        <div className="w-3 h-3 -ml-[4px] bg-amber-400 rounded-b-sm" />
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 text-xs font-mono-tabular">
                      <span
                        className={
                          judgeType === 'perfect'
                            ? 'text-amber-300 font-bold'
                            : judgeType === 'good'
                              ? 'text-emerald-400 font-semibold'
                              : judgeType === 'miss'
                                ? 'text-red-400 font-semibold'
                                : 'text-zinc-300'
                        }
                      >
                        {lastJudge}
                      </span>
                      <span className="text-[11px] text-zinc-500 shrink-0">
                        Perf: {perfectCount}
                      </span>
                    </div>
                  </motion.div>

                  {/* Game Over Screen + Global Leaderboard Name Submit */}
                  {phase === 'gameover' ? (
                    <div className="border border-amber-400/45 bg-amber-400/5 p-4 rounded-sm space-y-4">
                      <div className="grid grid-cols-3 gap-2 text-center font-mono-tabular">
                        <div className="border border-zinc-800 bg-[#08080a] p-2.5 rounded-sm">
                          <p className="text-[10px] text-zinc-500">FINAL</p>
                          <p className="text-lg font-bold text-amber-400">{score}</p>
                        </div>
                        <div className="border border-zinc-800 bg-[#08080a] p-2.5 rounded-sm">
                          <p className="text-[10px] text-zinc-500">COMBO MÁX</p>
                          <p className="text-lg font-bold text-white">{maxCombo}×</p>
                        </div>
                        <div className="border border-zinc-800 bg-[#08080a] p-2.5 rounded-sm">
                          <p className="text-[10px] text-zinc-500">PRECISÃO</p>
                          <p className="text-lg font-bold text-emerald-400">{accuracyPct}%</p>
                        </div>
                      </div>

                      {score > 0 && !scoreSubmitted && (
                        <form onSubmit={(e) => void handleSaveScore(e)} className="space-y-2.5">
                          <label
                            htmlFor="beatsync-player-name"
                            className="block text-xs font-semibold text-white"
                          >
                            Coloque seu nome para entrar no Ranking Global Top 15:
                          </label>
                          <div className="flex flex-col sm:flex-row gap-2">
                            <input
                              id="beatsync-player-name"
                              type="text"
                              maxLength={24}
                              value={playerNameInput}
                              onChange={(e) => setPlayerNameInput(e.target.value)}
                              placeholder="Seu nome ou @canal"
                              className="flex-1 min-h-[44px] px-3.5 py-2 text-sm bg-[#08080a] border border-zinc-700 focus:border-amber-400 rounded-sm text-white placeholder:text-zinc-500 focus:outline-none select-text"
                            />
                            <button
                              type="submit"
                              disabled={submittingScore}
                              className="min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2 text-xs font-bold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-sm transition-colors disabled:opacity-50 whitespace-nowrap"
                            >
                              <Send className="w-3.5 h-3.5" />
                              <span>{submittingScore ? 'Enviando...' : 'Entrar no Top'}</span>
                            </button>
                          </div>
                        </form>
                      )}

                      {boardMessage && (
                        <p className="text-xs text-amber-200 font-medium">{boardMessage}</p>
                      )}

                      <div className="flex flex-wrap items-center gap-2.5 pt-1">
                        <button
                          type="button"
                          onClick={() => startNewRun(difficulty)}
                          className="flex-1 min-h-[48px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-bold bg-zinc-100 hover:bg-white text-zinc-950 rounded-sm transition-colors"
                        >
                          <RotateCcw className="w-4 h-4" />
                          <span>Jogar Novamente</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setActiveTab('ranking')}
                          className="min-h-[48px] inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-semibold border border-amber-400/50 text-amber-300 hover:bg-amber-400/10 rounded-sm transition-colors"
                        >
                          <Trophy className="w-4 h-4" />
                          <span>Ver Ranking</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    /* Big Touch-First Hit Pad (Mobile + Desktop) */
                    <div className="space-y-2.5">
                      <button
                        type="button"
                        onPointerDown={(e) => {
                          e.preventDefault();
                          e.currentTarget.blur();
                          handleBeatHit();
                        }}
                        className={`w-full ${
                          gamePrefs.bigPad ? 'min-h-[84px] sm:min-h-[70px]' : 'min-h-[58px]'
                        } touch-manipulation select-none inline-flex flex-col items-center justify-center gap-1 px-5 py-3 rounded-sm font-bold transition-transform active:scale-[0.98] ${
                          phase === 'playing'
                            ? 'bg-amber-400 hover:bg-amber-300 text-zinc-950 shadow-[0_0_24px_-6px_rgba(251,191,36,0.65)]'
                            : 'bg-zinc-100 hover:bg-white text-zinc-950'
                        }`}
                      >
                        <span className="inline-flex items-center gap-2 text-sm sm:text-base">
                          <Zap className="w-4 h-4" />
                          <span>
                            {phase === 'playing' ? 'CORTAR NA BATIDA!' : 'INICIAR TIMELINE'}
                          </span>
                        </span>
                        <span className="text-[11px] font-medium opacity-80">
                          {phase === 'playing'
                            ? 'Toque no botão, na timeline ou aperte Espaço'
                            : `3 vidas · Dificuldade ${DIFFICULTY_CFG[difficulty].label}`}
                        </span>
                      </button>

                      {phase === 'playing' && (
                        <button
                          type="button"
                          onClick={() => setPhase('idle')}
                          className="w-full min-h-[42px] text-xs text-zinc-400 hover:text-white border border-zinc-800 rounded-sm"
                        >
                          Encerrar / Trocar dificuldade
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}

              {activeTab === 'ranking' && (
                <div className="p-5 sm:p-6 space-y-4">
                  <div className="flex items-center justify-between border-b border-zinc-800/80 pb-3">
                    <div>
                      <p className="font-mono-tabular text-[11px] uppercase tracking-wider text-amber-400">
                        HALL DA FAMA · BEAT-SYNC
                      </p>
                      <h2 className="font-display text-lg font-bold text-white">
                        Ranking Global Top 15
                      </h2>
                    </div>
                    <button
                      type="button"
                      disabled={loadingBoard}
                      onClick={() => void loadLeaderboard()}
                      className="min-h-[40px] px-3 py-1.5 text-xs font-medium border border-zinc-800 hover:border-zinc-600 text-zinc-300 rounded-sm"
                    >
                      {loadingBoard ? 'Atualizando...' : 'Atualizar'}
                    </button>
                  </div>

                  {leaderboard.length === 0 ? (
                    <div className="border border-zinc-800/80 bg-[#08080a] p-8 rounded-sm text-center space-y-3">
                      <Trophy className="w-8 h-8 text-amber-400 mx-auto opacity-80" />
                      <p className="text-sm text-zinc-200 font-medium">
                        Nenhuma pontuação registrada ainda neste ranking.
                      </p>
                      <button
                        type="button"
                        onClick={() => setActiveTab('beatsync')}
                        className="min-h-[44px] px-4 py-2 text-xs font-semibold bg-amber-400 text-zinc-950 rounded-sm"
                      >
                        Jogar Beat-Sync Agora
                      </button>
                    </div>
                  ) : (
                    <div className="divide-y divide-zinc-800/80 border border-zinc-800/80 bg-[#08080a] rounded-sm overflow-hidden">
                      {leaderboard.map((row, idx) => (
                        <div
                          key={row.id}
                          className={`px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs ${
                            idx === 0
                              ? 'bg-amber-400/10'
                              : idx === 1
                                ? 'bg-zinc-200/[0.04]'
                                : ''
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <span
                              className={`w-6 text-center font-mono-tabular font-bold shrink-0 ${
                                idx === 0
                                  ? 'text-amber-400'
                                  : idx === 1
                                    ? 'text-zinc-200'
                                    : idx === 2
                                      ? 'text-amber-600'
                                      : 'text-zinc-500'
                              }`}
                            >
                              #{idx + 1}
                            </span>
                            <div className="min-w-0">
                              <p className="font-semibold text-white truncate">{row.playerName}</p>
                              <p className="text-[10px] font-mono-tabular text-zinc-400">
                                {row.difficulty.toUpperCase()} · Combo {row.maxCombo}× ·{' '}
                                {row.accuracyPct}%
                              </p>
                            </div>
                          </div>
                          <span className="font-mono-tabular text-sm font-bold text-amber-400 shrink-0">
                            {row.score.toLocaleString('pt-BR')}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {activeTab === 'filtros' && (
                <div className="p-5 sm:p-6 space-y-4">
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
                      className={`w-full min-h-[56px] p-3.5 border rounded-sm flex items-center justify-between gap-3 text-left transition-colors ${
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
                      className={`w-full min-h-[56px] p-3.5 border rounded-sm flex items-center justify-between gap-3 text-left transition-colors ${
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
                            Alterna entre cinema monocromático P&amp;B e Ouro Imperial.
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
                      className="w-full min-h-[56px] p-3.5 border border-amber-400/40 bg-amber-400/10 hover:bg-amber-400/20 rounded-sm flex items-center justify-between gap-3 text-left transition-colors text-amber-200"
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
