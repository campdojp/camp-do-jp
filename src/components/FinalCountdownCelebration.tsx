import { ArrowRight, Clock, Heart, Sparkles, Trophy, X } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useRouter } from '../context/RouterContext';
import type { CountdownPhase } from './CountdownTimer';

interface FinalCountdownCelebrationProps {
  targetIso: string;
  phase: CountdownPhase;
  isDefaultCycle?: boolean;
  contestLabel?: string;
  /** Incrementing this triggers a local 10s -> 0s thank-you test animation without altering Firestore */
  testTriggerKey?: number;
}

type StageMode = 'hidden' | 'counting' | 'thankyou';

export function FinalCountdownCelebration({
  targetIso,
  phase,
  isDefaultCycle = false,
  contestLabel = 'Votação CAMP JP',
  testTriggerKey = 0,
}: FinalCountdownCelebrationProps) {
  const { navigate } = useRouter();
  const shouldReduceMotion = useReducedMotion();

  const [mode, setMode] = useState<StageMode>('hidden');
  const [secondsLeft, setSecondsLeft] = useState<number>(10);
  const [progressFraction, setProgressFraction] = useState<number>(1);
  const [isTestSession, setIsTestSession] = useState<boolean>(false);

  const dismissedTargetRef = useRef<string | null>(null);
  const seenWindowCountingRef = useRef<string | null>(null);
  const lastTestKeyRef = useRef<number>(testTriggerKey);
  const testEndsAtRef = useRef<number>(0);

  // Trigger local preview simulation when Admin clicks "Testar Animação dos 10s"
  useEffect(() => {
    if (testTriggerKey > 0 && testTriggerKey !== lastTestKeyRef.current) {
      lastTestKeyRef.current = testTriggerKey;
      testEndsAtRef.current = Date.now() + 10_000;
      setIsTestSession(true);
      setSecondsLeft(10);
      setProgressFraction(1);
      setMode('counting');
    }
  }, [testTriggerKey]);

  // Monitor real closing countdown OR active test countdown
  useEffect(() => {
    if (isTestSession) {
      const interval = window.setInterval(() => {
        const diff = Math.max(0, testEndsAtRef.current - Date.now());
        if (diff <= 0) {
          setSecondsLeft(0);
          setProgressFraction(0);
          setMode('thankyou');
          window.clearInterval(interval);
        } else {
          setSecondsLeft(Math.min(10, Math.max(1, Math.ceil(diff / 1000))));
          setProgressFraction(Math.max(0, Math.min(1, diff / 10_000)));
        }
      }, 100);
      return () => window.clearInterval(interval);
    }

    if (isDefaultCycle || phase !== 'until_end' || !targetIso) {
      return;
    }

    const targetMs = Date.parse(targetIso);
    if (Number.isNaN(targetMs)) return;

    const evaluate = () => {
      if (dismissedTargetRef.current === targetIso) return;
      const diff = targetMs - Date.now();

      if (diff > 0 && diff <= 10_000) {
        seenWindowCountingRef.current = targetIso;
        setSecondsLeft(Math.min(10, Math.max(1, Math.ceil(diff / 1000))));
        setProgressFraction(Math.max(0, Math.min(1, diff / 10_000)));
        setMode('counting');
        return;
      }

      // Transition from counting -> thankyou right when the real deadline expires,
      // or show thankyou briefly if user arrived within 8 seconds after expiry.
      if (diff <= 0 && diff > -8_000) {
        if (seenWindowCountingRef.current === targetIso || diff > -4_000) {
          seenWindowCountingRef.current = targetIso;
          setSecondsLeft(0);
          setProgressFraction(0);
          setMode('thankyou');
          return;
        }
      }

      if (diff > 10_000 && mode !== 'hidden') {
        setMode('hidden');
      }
    };

    evaluate();
    const initialDiff = targetMs - Date.now();
    const tickMs = initialDiff <= 25_000 && initialDiff >= -10_000 ? 120 : 1000;
    const interval = window.setInterval(evaluate, tickMs);
    return () => window.clearInterval(interval);
  }, [targetIso, phase, isDefaultCycle, isTestSession, mode]);

  // Allow dismissing with Escape key
  useEffect(() => {
    if (mode === 'hidden') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        handleDismiss();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, targetIso, isTestSession]);

  const handleDismiss = () => {
    if (isTestSession) {
      setIsTestSession(false);
    } else if (targetIso) {
      dismissedTargetRef.current = targetIso;
    }
    setMode('hidden');
  };

  // Ring math for 140px SVG circle (r=58 -> C ≈ 364.42)
  const radius = 58;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - progressFraction);

  const modalTree = (
    <AnimatePresence>
      {mode !== 'hidden' && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-live="polite"
          aria-label={
            mode === 'counting'
              ? `Últimos ${secondsLeft} segundos de votação`
              : 'Votação encerrada — obrigado por virem votar'
          }
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          className="fixed inset-0 z-[78] bg-black/84 sm:backdrop-blur-sm flex items-center justify-center p-3 sm:p-6 overflow-hidden"
        >
          <motion.div
            data-preserve-dark="true"
            initial={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.94, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.95, y: 8 }}
            transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
            className="relative w-full max-w-lg max-h-[calc(100dvh-1.5rem)] sm:max-h-[calc(100dvh-3rem)] flex flex-col border border-amber-400/55 bg-[#09090c] text-zinc-100 rounded-2xl shadow-[0_0_70px_-15px_rgba(245,158,11,0.45)] overflow-hidden"
          >
            {/* Subtle radial broadcast glow */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 w-80 h-80 rounded-full bg-amber-400/15 blur-3xl"
            />

            {/* Top bar */}
            <div className="relative flex items-center justify-between gap-3 px-5 py-3.5 border-b border-zinc-800/80 bg-[#050507]">
              <div className="flex items-center gap-2 text-[11px] font-mono-tabular uppercase tracking-wider text-amber-400 font-semibold min-w-0">
                <Clock className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">
                  {isTestSession ? 'Simulação · ' : ''}
                  {contestLabel}
                </span>
              </div>
              <button
                type="button"
                onClick={handleDismiss}
                aria-label="Fechar aviso final"
                className="p-1.5 min-w-[36px] min-h-[36px] inline-flex items-center justify-center text-zinc-400 hover:text-white rounded-sm transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {mode === 'counting' ? (
              <div className="relative p-6 sm:p-8 text-center space-y-6">
                <p className="inline-flex items-center gap-1.5 text-xs font-mono-tabular uppercase tracking-widest text-amber-300 font-semibold">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Reta Final da Votação</span>
                </p>

                {/* Animated Countdown Ring + Spring Digits */}
                <div className="relative mx-auto w-40 h-40 flex items-center justify-center">
                  <svg
                    viewBox="0 0 140 140"
                    className="w-full h-full -rotate-90"
                    aria-hidden="true"
                  >
                    <circle
                      cx="70"
                      cy="70"
                      r={radius}
                      fill="none"
                      stroke="#18181b"
                      strokeWidth="6"
                    />
                    <circle
                      cx="70"
                      cy="70"
                      r={radius}
                      fill="none"
                      stroke="#fbbf24"
                      strokeWidth="6"
                      strokeLinecap="round"
                      strokeDasharray={circumference}
                      strokeDashoffset={dashOffset}
                      className="transition-[stroke-dashoffset] duration-100 ease-linear"
                    />
                  </svg>

                  <div className="absolute inset-0 flex flex-col items-center justify-center">
                    <AnimatePresence mode="popLayout">
                      <motion.span
                        key={secondsLeft}
                        initial={
                          shouldReduceMotion
                            ? { opacity: 0.6 }
                            : { opacity: 0, scale: 1.38 }
                        }
                        animate={{ opacity: 1, scale: 1 }}
                        exit={
                          shouldReduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.72 }
                        }
                        transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
                        className="font-display font-mono-tabular text-6xl font-extrabold text-amber-400 leading-none tracking-tight"
                      >
                        {secondsLeft}
                      </motion.span>
                    </AnimatePresence>
                    <span className="text-[10px] font-mono-tabular uppercase tracking-widest text-zinc-400 mt-1">
                      {secondsLeft === 1 ? 'segundo' : 'segundos'}
                    </span>
                  </div>
                </div>

                <div className="space-y-2">
                  <h2 className="font-display text-xl sm:text-2xl font-extrabold text-white text-balance">
                    Obrigado por virem votar!
                  </h2>
                  <p className="text-xs sm:text-sm text-zinc-300 leading-relaxed max-w-sm mx-auto">
                    Estamos nos últimos segundos desta janela. Valeu demais pela presença e apoio
                    aos editores do <span className="text-amber-300 font-semibold">CAMP JP</span>!
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={handleDismiss}
                    className="min-h-[44px] px-5 py-2.5 text-xs font-semibold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-sm whitespace-nowrap transition-colors"
                  >
                    Continuar Votando
                  </button>
                </div>
              </div>
            ) : (
              <div className="relative p-6 sm:p-8 text-center space-y-6">
                {/* Animated Victory / Gratitude Emblem */}
                <motion.div
                  initial={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.75 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{ type: 'spring', stiffness: 280, damping: 20 }}
                  className="relative mx-auto w-20 h-20 rounded-full border border-amber-400/70 bg-amber-400/15 flex items-center justify-center"
                >
                  <Trophy className="w-9 h-9 text-amber-400" />
                  <motion.span
                    initial={shouldReduceMotion ? undefined : { scale: 0.85, opacity: 0.7 }}
                    animate={shouldReduceMotion ? undefined : { scale: 1.45, opacity: 0 }}
                    transition={{ duration: 1.4, repeat: Infinity, ease: 'easeOut' }}
                    aria-hidden="true"
                    className="absolute inset-0 rounded-full border border-amber-400/50"
                  />
                </motion.div>

                <div className="space-y-2.5">
                  <div className="inline-flex items-center gap-1.5 text-xs font-mono-tabular uppercase tracking-wider text-amber-300 font-semibold">
                    <Heart className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                    <span>Tempo Encerrado</span>
                  </div>
                  <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-white text-balance">
                    Muito obrigado por virem votar!
                  </h2>
                  <p className="text-sm text-zinc-300 leading-relaxed max-w-md mx-auto">
                    A contagem desta etapa foi finalizada. Obrigado por assistir às edições,
                    apoiar os criadores e fazer parte do{' '}
                    <span className="text-amber-300 font-semibold">CAMP JP</span>!
                  </p>
                </div>

                <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      handleDismiss();
                      navigate('/resultados');
                    }}
                    className="min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs font-bold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-sm whitespace-nowrap transition-colors"
                  >
                    <span>Ver Resultados</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={handleDismiss}
                    className="min-h-[44px] px-5 py-2.5 text-xs font-medium text-zinc-200 border border-zinc-700 hover:border-zinc-500 bg-[#121216] rounded-sm whitespace-nowrap transition-colors"
                  >
                    Continuar no Site
                  </button>
                </div>
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );

  return typeof document !== 'undefined' ? createPortal(modalTree, document.body) : modalTree;
}
