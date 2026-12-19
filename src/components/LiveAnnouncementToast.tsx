import { ArrowRight, Bell, Heart, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from '../context/RouterContext';
import { playStudioTone, useTheme } from '../context/ThemeContext';
import {
  likeLiveAnnouncement,
  subscribeCommunityFeed,
} from '../services/communityService';
import type { LiveAnnouncement } from '../types/championship';

const DISMISSED_STORAGE_KEY = 'campjp_seen_live_push_ids_v1';

function readSeenIds(): Set<string> {
  if (typeof window === 'undefined') return new Set();
  try {
    const raw = window.sessionStorage.getItem(DISMISSED_STORAGE_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw) as unknown;
    return Array.isArray(arr) ? new Set(arr.filter((v): v is string => typeof v === 'string')) : new Set();
  } catch {
    return new Set();
  }
}

function saveSeenIds(ids: Set<string>) {
  try {
    window.sessionStorage.setItem(DISMISSED_STORAGE_KEY, JSON.stringify(Array.from(ids).slice(-80)));
  } catch {
    // Ignore storage restrictions
  }
}

export function LiveAnnouncementToast() {
  const { navigate, pathname } = useRouter();
  const { soundEnabled } = useTheme();
  const [activeNotif, setActiveNotif] = useState<LiveAnnouncement | null>(null);
  const [likedLocal, setLikedLocal] = useState(false);

  const baselineReadyRef = useRef(false);
  const seenIdsRef = useRef<Set<string>>(readSeenIds());
  const autoDismissTimerRef = useRef<number | null>(null);
  const soundEnabledRef = useRef(soundEnabled);
  soundEnabledRef.current = soundEnabled;

  useEffect(() => {
    const clearAuto = () => {
      if (autoDismissTimerRef.current !== null) {
        window.clearTimeout(autoDismissTimerRef.current);
        autoDismissTimerRef.current = null;
      }
    };

    const unsub = subscribeCommunityFeed((snap) => {
      // Never pop notifications on the admin editor screen
      const cleanPath = (pathname || '/').replace(/\/+$/, '') || '/';
      if (cleanPath === '/admin') return;

      const list = snap.announcements || [];

      // First non-empty or settled sync establishes the baseline so we don't spam on load
      if (!baselineReadyRef.current) {
        for (const a of list) {
          seenIdsRef.current.add(a.id);
        }
        saveSeenIds(seenIdsRef.current);
        if (list.length > 0 || snap.serverTimeMs > 0) {
          baselineReadyRef.current = true;
        }
        return;
      }

      // Detect newly published live announcements
      const fresh = list.find((a) => !seenIdsRef.current.has(a.id));
      if (fresh) {
        seenIdsRef.current.add(fresh.id);
        saveSeenIds(seenIdsRef.current);

        setLikedLocal(snap.likedAnnouncementIds.includes(fresh.id));
        setActiveNotif(fresh);
        playStudioTone('egg', soundEnabledRef.current);

        clearAuto();
        autoDismissTimerRef.current = window.setTimeout(() => {
          setActiveNotif((cur) => (cur?.id === fresh.id ? null : cur));
        }, 8500);
      }
    });

    return () => {
      clearAuto();
      unsub();
    };
  }, [pathname]);

  const handleDismiss = () => {
    if (autoDismissTimerRef.current !== null) {
      window.clearTimeout(autoDismissTimerRef.current);
      autoDismissTimerRef.current = null;
    }
    setActiveNotif(null);
  };

  const handleAction = () => {
    if (!activeNotif) return;
    const route = activeNotif.ctaRoute?.trim();
    handleDismiss();
    if (route && route.startsWith('/')) {
      navigate(route);
      return;
    }
    // Jump cleanly to home chat/announcements section
    if ((pathname || '/') !== '/') {
      navigate('/');
      window.setTimeout(() => {
        document.getElementById('campjp-live-community')?.scrollIntoView({ behavior: 'smooth' });
      }, 280);
    } else {
      document.getElementById('campjp-live-community')?.scrollIntoView({ behavior: 'smooth' });
    }
  };

  const handleQuickLike = () => {
    if (!activeNotif) return;
    const id = activeNotif.id;
    setLikedLocal((prev) => !prev);
    void likeLiveAnnouncement(id).catch(() => {
      setLikedLocal((prev) => !prev);
    });
  };

  return (
    <AnimatePresence>
      {activeNotif && (
        <div
          aria-live="assertive"
          role="status"
          className="fixed top-[max(0.75rem,env(safe-area-inset-top))] inset-x-0 z-[70] px-3 sm:px-4 pointer-events-none flex justify-center sm:justify-end"
        >
          <motion.div
            key={activeNotif.id}
            initial={{ opacity: 0, y: -28, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -24, scale: 0.96 }}
            transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
            className="pointer-events-auto w-full max-w-[390px] rounded-2xl border border-amber-400/45 bg-[#121216]/95 backdrop-blur-md shadow-[0_18px_48px_-12px_rgba(0,0,0,0.8)] overflow-hidden text-zinc-100"
            data-preserve-dark="true"
          >
            <div className="p-3.5 space-y-2.5">
              {/* Top app bar mimicking iOS/Android push notification */}
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="w-6 h-6 rounded-lg bg-amber-400 text-zinc-950 inline-flex items-center justify-center shrink-0">
                    <Bell className="w-3.5 h-3.5" />
                  </span>
                  <div className="min-w-0 flex items-center gap-1.5 text-[11px]">
                    <span className="font-bold text-white truncate">CAMP JP</span>
                    <span className="text-zinc-500">·</span>
                    <span className="text-amber-300 font-medium truncate">
                      {activeNotif.badge || 'Ao Vivo'}
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <span className="text-[10px] font-mono-tabular text-zinc-400">agora</span>
                  <button
                    type="button"
                    onClick={handleDismiss}
                    aria-label="Fechar notificação"
                    className="w-8 h-8 rounded-full bg-zinc-800/80 hover:bg-zinc-700 inline-flex items-center justify-center text-zinc-300 transition-colors"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Message Content */}
              <div className="space-y-0.5 pl-0.5">
                <p className="font-display text-sm font-bold text-white leading-snug line-clamp-1">
                  {activeNotif.title}
                </p>
                {activeNotif.message && (
                  <p className="text-xs text-zinc-300 leading-relaxed line-clamp-2">
                    {activeNotif.message}
                  </p>
                )}
              </div>

              {/* Quick Actions */}
              <div className="flex items-center justify-between gap-2 pt-0.5">
                <button
                  type="button"
                  onClick={handleQuickLike}
                  className={`min-h-[34px] inline-flex items-center gap-1.5 px-3 rounded-xl text-xs font-semibold transition-all active:scale-95 ${
                    likedLocal
                      ? 'bg-amber-400/20 text-amber-300 border border-amber-400/50'
                      : 'bg-zinc-800/75 text-zinc-200 border border-zinc-700/70 hover:bg-zinc-700/75'
                  }`}
                >
                  <Heart
                    className={`w-3.5 h-3.5 ${likedLocal ? 'fill-amber-400 text-amber-400' : ''}`}
                  />
                  <span>{likedLocal ? 'Curtido' : 'Curtir'}</span>
                </button>

                <button
                  type="button"
                  onClick={handleAction}
                  className="min-h-[34px] inline-flex items-center gap-1.5 px-3.5 rounded-xl text-xs font-bold bg-amber-400 hover:bg-amber-300 text-zinc-950 transition-colors"
                >
                  <span>{activeNotif.ctaLabel || 'Ver no site'}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Auto-dismiss timeline bar */}
            <motion.div
              initial={{ scaleX: 1 }}
              animate={{ scaleX: 0 }}
              transition={{ duration: 8.5, ease: 'linear' }}
              style={{ transformOrigin: 'left center' }}
              className="h-0.5 w-full bg-amber-400/90"
            />
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
