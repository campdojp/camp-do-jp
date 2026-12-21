import {
  ArrowRight,
  Clapperboard,
  Flame,
  Sparkles,
  Trophy,
  Vote,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useState } from 'react';
import { isSafeHttpUrl } from '../config/constants';
import { useRouter } from '../context/RouterContext';
import { playStudioTone, useTheme } from '../context/ThemeContext';
import type { LiveStageCue, StageCueTheme } from '../types/championship';

interface LiveBroadcastStageOverlayProps {
  cue: LiveStageCue | undefined;
  localPreviewCue?: LiveStageCue | null;
  onDismissLocalPreview?: () => void;
}

const DISMISSED_CUE_STORAGE_KEY = 'campjp_dismissed_stage_cue_v1';

const THEME_PALETTES: Record<
  StageCueTheme,
  {
    bgGradient: string;
    border: string;
    badge: string;
    accentBar: string;
    ctaBg: string;
    glow: string;
  }
> = {
  gold: {
    bgGradient: 'from-[#1a1406] via-[#0c0a05] to-[#060608]',
    border: 'border-amber-400/75',
    badge: 'text-amber-300 border-amber-400/50 bg-amber-400/10',
    accentBar: 'from-amber-200 via-amber-400 to-amber-600',
    ctaBg: 'bg-amber-400 hover:bg-amber-300 text-zinc-950',
    glow: 'rgba(251, 191, 36, 0.25)',
  },
  crimson: {
    bgGradient: 'from-[#1d070c] via-[#0d0507] to-[#060608]',
    border: 'border-rose-500/75',
    badge: 'text-rose-200 border-rose-500/50 bg-rose-500/15',
    accentBar: 'from-rose-300 via-rose-500 to-amber-400',
    ctaBg: 'bg-rose-500 hover:bg-rose-400 text-white',
    glow: 'rgba(244, 63, 94, 0.24)',
  },
  emerald: {
    bgGradient: 'from-[#061b12] via-[#050d09] to-[#050608]',
    border: 'border-emerald-400/75',
    badge: 'text-emerald-200 border-emerald-400/50 bg-emerald-400/10',
    accentBar: 'from-emerald-200 via-emerald-400 to-teal-300',
    ctaBg: 'bg-emerald-400 hover:bg-emerald-300 text-zinc-950',
    glow: 'rgba(52, 211, 153, 0.24)',
  },
  cinema: {
    bgGradient: 'from-[#15151a] via-[#0b0b0e] to-[#050506]',
    border: 'border-zinc-300/70',
    badge: 'text-zinc-100 border-zinc-400/50 bg-zinc-200/10',
    accentBar: 'from-white via-zinc-300 to-zinc-500',
    ctaBg: 'bg-white hover:bg-zinc-200 text-zinc-950',
    glow: 'rgba(244, 244, 245, 0.16)',
  },
  newyear: {
    bgGradient: 'from-[#140e24] via-[#0b0a14] to-[#050508]',
    border: 'border-amber-300/80',
    badge: 'text-amber-200 border-amber-300/50 bg-amber-400/15',
    accentBar: 'from-amber-200 via-yellow-300 to-violet-400',
    ctaBg: 'bg-amber-300 hover:bg-amber-200 text-zinc-950',
    glow: 'rgba(253, 224, 71, 0.22)',
  },
};

function CueIcon({ preset }: { preset: LiveStageCue['preset'] }) {
  if (preset === 'final_start') return <Trophy className="w-7 h-7 sm:w-9 sm:h-9 text-amber-300" />;
  if (preset === 'voting_open') return <Vote className="w-7 h-7 sm:w-9 sm:h-9 text-emerald-300" />;
  if (preset === 'semis_start') return <Flame className="w-7 h-7 sm:w-9 sm:h-9 text-rose-300" />;
  if (preset === 'ny_teaser') return <Sparkles className="w-7 h-7 sm:w-9 sm:h-9 text-amber-200" />;
  return <Clapperboard className="w-7 h-7 sm:w-9 sm:h-9 text-amber-300" />;
}

export function LiveBroadcastStageOverlay({
  cue,
  localPreviewCue,
  onDismissLocalPreview,
}: LiveBroadcastStageOverlayProps) {
  const { navigate } = useRouter();
  const { soundEnabled, reducedEffects } = useTheme();
  const [dismissedKey, setDismissedKey] = useState<string>(() => {
    try {
      return window.sessionStorage.getItem(DISMISSED_CUE_STORAGE_KEY) || '';
    } catch {
      return '';
    }
  });
  const [remainingSec, setRemainingSec] = useState<number>(0);

  const effectiveCue = localPreviewCue || (cue?.active ? cue : null);
  const cueSignature = effectiveCue ? `${effectiveCue.id}:${effectiveCue.triggeredAtMs}` : '';
  const isDismissed =
    !localPreviewCue && Boolean(cueSignature && dismissedKey === cueSignature);

  const visible = Boolean(effectiveCue && !isDismissed);

  useEffect(() => {
    if (!visible || !effectiveCue) return;
    playStudioTone('theme', soundEnabled);
    if (effectiveCue.pinned) {
      setRemainingSec(0);
      return;
    }

    const totalSec = Math.max(4, Math.min(60, effectiveCue.durationSec || 12));
    const startedMs = effectiveCue.triggeredAtMs || Date.now();
    const updateRemaining = () => {
      const elapsedSec = Math.floor((Date.now() - startedMs) / 1000);
      const left = localPreviewCue
        ? totalSec - Math.floor((Date.now() - startedMs) / 1000)
        : totalSec - elapsedSec;
      if (left <= 0) {
        if (localPreviewCue) {
          onDismissLocalPreview?.();
        } else if (cueSignature) {
          try {
            window.sessionStorage.setItem(DISMISSED_CUE_STORAGE_KEY, cueSignature);
          } catch {
            // Ignore storage errors
          }
          setDismissedKey(cueSignature);
        }
        return false;
      }
      setRemainingSec(left);
      return true;
    };

    if (!updateRemaining()) return;
    const id = window.setInterval(() => {
      if (!updateRemaining()) window.clearInterval(id);
    }, 500);
    return () => window.clearInterval(id);
  }, [
    visible,
    cueSignature,
    effectiveCue,
    localPreviewCue,
    onDismissLocalPreview,
    soundEnabled,
  ]);

  const handleClose = () => {
    if (localPreviewCue) {
      onDismissLocalPreview?.();
      return;
    }
    if (cueSignature) {
      try {
        window.sessionStorage.setItem(DISMISSED_CUE_STORAGE_KEY, cueSignature);
      } catch {
        // Ignore storage errors
      }
      setDismissedKey(cueSignature);
    }
  };

  const handleCta = () => {
    if (!effectiveCue?.ctaRoute) {
      handleClose();
      return;
    }
    const route = effectiveCue.ctaRoute.trim();
    handleClose();
    if (route.startsWith('/')) {
      navigate(route);
    } else if (isSafeHttpUrl(route)) {
      window.location.assign(route);
    }
  };

  const palette = THEME_PALETTES[effectiveCue?.theme || 'gold'] || THEME_PALETTES.gold;

  return (
    <AnimatePresence>
      {visible && effectiveCue && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label={effectiveCue.title}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: reducedEffects ? 0.1 : 0.28 }}
          data-preserve-dark="true"
          className="fixed inset-0 z-[75] flex items-center justify-center p-4 sm:p-6 bg-black/88 sm:backdrop-blur-sm overflow-y-auto"
        >
          {/* Ambient radial glow + subtle scanning filmstrip lines */}
          <div
            aria-hidden="true"
            style={{
              background: `radial-gradient(circle at 50% 45%, ${palette.glow} 0%, transparent 65%)`,
            }}
            className="pointer-events-none fixed inset-0"
          />

          <motion.div
            initial={{ opacity: 0, scale: reducedEffects ? 1 : 0.9, y: reducedEffects ? 0 : 18 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: reducedEffects ? 1 : 0.94, y: reducedEffects ? 0 : 10 }}
            transition={{ type: 'spring', stiffness: 280, damping: 24 }}
            className={`relative w-full max-w-xl rounded-sm border ${palette.border} bg-gradient-to-b ${palette.bgGradient} shadow-2xl overflow-hidden text-zinc-100`}
          >
            {/* Top animated broadcast progress hairline */}
            <div className="h-1.5 w-full bg-zinc-900 overflow-hidden">
              <motion.div
                initial={{ scaleX: 0 }}
                animate={{ scaleX: 1 }}
                transition={{
                  duration: effectiveCue.pinned ? 0.6 : Math.max(4, effectiveCue.durationSec || 12),
                  ease: 'linear',
                }}
                style={{ transformOrigin: 'left' }}
                className={`h-full w-full bg-gradient-to-r ${palette.accentBar}`}
              />
            </div>

            {/* Film sprocket accents */}
            <div
              aria-hidden="true"
              className="flex items-center justify-between px-4 py-2 border-b border-white/10 text-[10px] font-mono-tabular uppercase tracking-widest text-zinc-400"
            >
              <span>
                {localPreviewCue ? 'PRÉVIA LOCAL DO TELÃO' : 'TRANSMISSÃO AO VIVO · CAMP JP'}
              </span>
              <div className="flex items-center gap-3">
                {!effectiveCue.pinned && remainingSec > 0 && (
                  <span className="text-amber-300">{remainingSec}s</span>
                )}
                <button
                  type="button"
                  onClick={handleClose}
                  aria-label="Fechar tela de transmissão"
                  className="p-1.5 -m-1 text-zinc-400 hover:text-white rounded-sm min-w-[36px] min-h-[36px] inline-flex items-center justify-center"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="p-6 sm:p-9 text-center space-y-5">
              {/* Animated Emblem */}
              <motion.div
                initial={reducedEffects ? undefined : { rotate: -8, scale: 0.8 }}
                animate={reducedEffects ? undefined : { rotate: 0, scale: 1 }}
                transition={{ type: 'spring', stiffness: 320, damping: 18, delay: 0.08 }}
                className="mx-auto w-16 h-16 sm:w-20 sm:h-20 rounded-sm border border-white/15 bg-white/[0.04] flex items-center justify-center shadow-lg"
              >
                <CueIcon preset={effectiveCue.preset} />
              </motion.div>

              {/* Stage Badge */}
              <div className="flex justify-center">
                <span
                  className={`inline-flex items-center gap-2 px-3 py-1 rounded-sm border text-[11px] font-mono-tabular font-semibold tracking-wider uppercase ${palette.badge}`}
                >
                  {effectiveCue.badge}
                </span>
              </div>

              {/* Main Headline */}
              <motion.h2
                initial={reducedEffects ? undefined : { opacity: 0, y: 10 }}
                animate={reducedEffects ? undefined : { opacity: 1, y: 0 }}
                transition={{ duration: 0.25, delay: 0.1 }}
                className="font-display text-2xl sm:text-4xl font-extrabold tracking-tight text-white text-balance leading-tight"
              >
                {effectiveCue.title}
              </motion.h2>

              {/* Subtitle */}
              {effectiveCue.subtitle && (
                <p className="text-sm sm:text-base text-zinc-300 leading-relaxed max-w-md mx-auto">
                  {effectiveCue.subtitle}
                </p>
              )}

              {/* Actions */}
              <div className="pt-2 flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-2.5">
                {effectiveCue.ctaLabel && (
                  <button
                    type="button"
                    onClick={handleCta}
                    className={`min-h-[46px] inline-flex items-center justify-center gap-2 px-6 py-3 text-xs sm:text-sm font-bold rounded-sm transition-colors ${palette.ctaBg}`}
                  >
                    <span>{effectiveCue.ctaLabel}</span>
                    <ArrowRight className="w-4 h-4 shrink-0" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleClose}
                  className="min-h-[46px] inline-flex items-center justify-center px-5 py-3 text-xs font-medium text-zinc-300 hover:text-white border border-white/15 bg-white/[0.04] hover:bg-white/[0.08] rounded-sm transition-colors"
                >
                  Continuar no Site
                </button>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
