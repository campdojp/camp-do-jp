import { ArrowRight, PartyPopper, Snowflake, Sparkles, TreePine, X } from 'lucide-react';
import { motion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { isSafeHttpUrl } from '../config/constants';
import { useRouter } from '../context/RouterContext';
import type { ChampionshipConfig, SeasonalGreetingSlot } from '../types/championship';
import {
  resolveActiveSeasonalGreeting,
  type SeasonalGreetingKind,
} from '../utils/seasonalGreetings';
import { triggerFireworksBurst } from './SeasonalAtmosphere';

interface SeasonalHolidayBannerProps {
  config?: ChampionshipConfig;
  nowMs?: number;
  previewMode?: boolean;
  previewKind?: SeasonalGreetingKind;
  previewSlot?: SeasonalGreetingSlot;
}

const DISMISS_KEY_PREFIX = 'campjp_holiday_banner_dismissed_v1';

export function SeasonalHolidayBanner({
  config,
  nowMs = Date.now(),
  previewMode = false,
  previewKind,
  previewSlot,
}: SeasonalHolidayBannerProps) {
  const { navigate } = useRouter();
  const fireworksFiredSigRef = useRef<string>('');
  const [dismissedSig, setDismissedSig] = useState<string>(() => {
    if (previewMode || typeof window === 'undefined') return '';
    try {
      return window.localStorage.getItem(DISMISS_KEY_PREFIX) || '';
    } catch {
      return '';
    }
  });

  const active =
    previewMode && previewKind && previewSlot
      ? {
          kind: previewKind,
          slot: previewSlot,
          signature: `${previewKind}|preview|${previewSlot.title}|${previewSlot.message}`,
          autoCelebrateFireworks: Boolean(config?.seasonalGreetings?.autoCelebrateFireworks ?? true),
        }
      : resolveActiveSeasonalGreeting(config, nowMs);

  useEffect(() => {
    if (!active || previewMode) return;
    if (active.kind !== 'newYear' || !active.autoCelebrateFireworks) return;
    if (dismissedSig === active.signature) return;
    if (fireworksFiredSigRef.current === active.signature) return;
    fireworksFiredSigRef.current = active.signature;
    const timer = window.setTimeout(() => {
      triggerFireworksBurst(3);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [active, dismissedSig, previewMode]);

  if (!active) return null;
  if (!previewMode && active.slot.dismissible && dismissedSig === active.signature) {
    return null;
  }

  const isChristmas = active.kind === 'christmas';
  const slot = active.slot;

  const handleDismiss = () => {
    if (previewMode) return;
    setDismissedSig(active.signature);
    try {
      window.localStorage.setItem(DISMISS_KEY_PREFIX, active.signature);
    } catch {
      // Ignore storage quota errors
    }
  };

  const handleAction = () => {
    if (previewMode) return;
    const route = (slot.ctaRoute || '').trim();
    if (!route) return;
    if (route.startsWith('/')) {
      navigate(route);
    } else if (isSafeHttpUrl(route)) {
      window.location.assign(route);
    }
  };

  const containerBorder = isChristmas
    ? 'border-emerald-400/35 bg-gradient-to-r from-[#130b0e] via-[#0c1412] to-[#0c0e13]'
    : 'border-amber-400/40 bg-gradient-to-r from-[#151209] via-[#0f1018] to-[#0c0e13]';

  const iconWrapClass = isChristmas
    ? 'bg-emerald-400/15 border-emerald-400/35 text-emerald-300'
    : 'bg-amber-400/15 border-amber-400/35 text-amber-300';

  const badgeTextClass = isChristmas ? 'text-rose-300' : 'text-amber-300';
  const ctaBtnClass = isChristmas
    ? 'bg-emerald-400 hover:bg-emerald-300 text-zinc-950'
    : 'bg-amber-400 hover:bg-amber-300 text-zinc-950';

  return (
    <div className={previewMode ? '' : 'max-w-6xl mx-auto px-4 sm:px-6 pt-3'}>
      <motion.aside
        role="region"
        aria-label={isChristmas ? 'Mensagem especial de Natal' : 'Mensagem especial de Ano Novo'}
        initial={previewMode ? false : { opacity: 0, y: -6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
        className={`relative overflow-hidden rounded-xl border ${containerBorder} p-4 sm:px-6 sm:py-4`}
      >
        {slot.showSparkles && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-10 hidden sm:flex items-center gap-3 opacity-15"
          >
            {isChristmas ? (
              <>
                <Snowflake className="w-10 h-10 text-emerald-200" />
                <TreePine className="w-12 h-12 text-rose-300" />
              </>
            ) : (
              <>
                <Sparkles className="w-10 h-10 text-amber-200" />
                <PartyPopper className="w-12 h-12 text-amber-400" />
              </>
            )}
          </div>
        )}

        <div className="relative flex flex-col md:flex-row md:items-center justify-between gap-4 pr-8 md:pr-0">
          <div className="flex items-start gap-3.5 min-w-0">
            <span
              className={`w-10 h-10 rounded-xl border inline-flex items-center justify-center shrink-0 mt-0.5 ${iconWrapClass}`}
            >
              {isChristmas ? <TreePine className="w-5 h-5" /> : <PartyPopper className="w-5 h-5" />}
            </span>

            <div className="space-y-1 min-w-0">
              <p className={`text-[11px] font-mono-tabular font-semibold ${badgeTextClass}`}>
                {slot.badge?.trim() || (isChristmas ? 'Boas Festas · Natal' : 'Feliz Ano Novo')}
                {previewMode && !slot.enabled && (
                  <span className="ml-2 text-zinc-400 font-normal">(oculto no site)</span>
                )}
              </p>

              {slot.title?.trim() && (
                <h2 className="font-display text-base sm:text-lg font-bold text-white leading-snug">
                  {slot.title}
                </h2>
              )}

              {slot.message?.trim() && (
                <p className="text-xs sm:text-sm text-zinc-300 leading-relaxed max-w-3xl">
                  {slot.message}
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0 pl-13 md:pl-0">
            {!isChristmas && active.autoCelebrateFireworks && (
              <button
                type="button"
                onClick={() => triggerFireworksBurst(3)}
                className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-amber-400/35 bg-amber-400/10 text-amber-200 hover:bg-amber-400/20 transition-colors whitespace-nowrap"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Celebrar</span>
              </button>
            )}

            {slot.ctaLabel?.trim() && slot.ctaRoute?.trim() && (
              <button
                type="button"
                onClick={handleAction}
                className={`min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold rounded-lg transition-colors whitespace-nowrap ${ctaBtnClass}`}
              >
                <span>{slot.ctaLabel}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}

            {!previewMode && slot.dismissible && (
              <button
                type="button"
                onClick={handleDismiss}
                aria-label="Fechar mensagem comemorativa"
                title="Fechar mensagem"
                className="absolute top-3 right-3 md:static w-9 h-9 rounded-full inline-flex items-center justify-center text-zinc-400 hover:text-white hover:bg-white/[0.08] transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </motion.aside>
    </div>
  );
}
