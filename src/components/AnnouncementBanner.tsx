import { ArrowRight, Megaphone, X } from 'lucide-react';
import { motion } from 'motion/react';
import { useState } from 'react';
import { useRouter } from '../context/RouterContext';
import type { ChampionshipAnnouncement } from '../types/championship';

interface AnnouncementBannerProps {
  announcement?: ChampionshipAnnouncement;
  previewMode?: boolean;
}

const DISMISS_STORAGE_KEY = 'campjp_dismissed_announcement_sig';

export function AnnouncementBanner({
  announcement,
  previewMode = false,
}: AnnouncementBannerProps) {
  const { navigate } = useRouter();
  const [dismissedSig, setDismissedSig] = useState<string>(() => {
    if (previewMode || typeof window === 'undefined') return '';
    try {
      return window.sessionStorage.getItem(DISMISS_STORAGE_KEY) || '';
    } catch {
      return '';
    }
  });

  if (!announcement) return null;

  const hasContent = Boolean(announcement.title?.trim() || announcement.message?.trim());
  if (!previewMode && (!announcement.enabled || !hasContent)) return null;

  const signature = `${announcement.updatedAtIso || ''}|${announcement.title || ''}|${announcement.message || ''}`;
  if (!previewMode && dismissedSig === signature) return null;

  const handleDismiss = () => {
    if (previewMode) return;
    setDismissedSig(signature);
    try {
      window.sessionStorage.setItem(DISMISS_STORAGE_KEY, signature);
    } catch {
      // Ignore storage errors
    }
  };

  const safeRoute =
    announcement.ctaRoute && announcement.ctaRoute.startsWith('/')
      ? announcement.ctaRoute
      : '';

  return (
    <div className={previewMode ? '' : 'max-w-6xl mx-auto px-4 sm:px-6 pt-4'}>
      <motion.aside
        role="region"
        aria-label="Anúncio oficial do campeonato"
        initial={previewMode ? false : { opacity: 0, y: -6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
        className="relative overflow-hidden rounded-xl border border-amber-400/40 bg-gradient-to-r from-amber-400/[0.1] via-[#100f0d] to-[#0b0b0f] p-4 sm:px-6 sm:py-4"
      >
        {/* Dismiss button pinned cleanly top-right on mobile */}
        {!previewMode && (
          <button
            type="button"
            onClick={handleDismiss}
            aria-label="Dispensar aviso"
            title="Fechar aviso"
            className="absolute top-3 right-3 md:static md:hidden w-8 h-8 rounded-full inline-flex items-center justify-center text-zinc-400 hover:text-white hover:bg-zinc-800/80 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        )}

        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pr-8 md:pr-0">
          <div className="flex items-start gap-3.5 min-w-0">
            <span className="w-9 h-9 rounded-lg bg-amber-400/15 border border-amber-400/35 text-amber-400 inline-flex items-center justify-center shrink-0 mt-0.5">
              <Megaphone className="w-4 h-4" />
            </span>

            <div className="space-y-1 min-w-0">
              <p className="text-[11px] font-semibold text-amber-300 flex flex-wrap items-center gap-2">
                <span>{announcement.badge?.trim() || 'Aviso oficial'}</span>
                {previewMode && !announcement.enabled && (
                  <span className="text-zinc-400 font-normal">(oculto no site)</span>
                )}
              </p>

              {announcement.title?.trim() && (
                <h2 className="font-display text-base sm:text-lg font-bold text-white leading-snug">
                  {announcement.title}
                </h2>
              )}

              {announcement.message?.trim() && (
                <p className="text-xs sm:text-sm text-zinc-300 leading-relaxed max-w-3xl">
                  {announcement.message}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 pl-12 md:pl-0">
            {announcement.ctaLabel?.trim() && safeRoute && (
              <button
                type="button"
                onClick={() => {
                  if (!previewMode) navigate(safeRoute);
                }}
                className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-lg transition-colors whitespace-nowrap"
              >
                <span>{announcement.ctaLabel}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}

            {!previewMode && (
              <button
                type="button"
                onClick={handleDismiss}
                aria-label="Dispensar aviso"
                title="Fechar aviso"
                className="hidden md:inline-flex w-9 h-9 rounded-full items-center justify-center text-zinc-400 hover:text-white hover:bg-zinc-800/80 transition-colors"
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
