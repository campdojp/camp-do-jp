import { ArrowRight, Heart, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from '../context/RouterContext';
import { playStudioTone, useTheme } from '../context/ThemeContext';
import {
  likeLiveAnnouncement,
  subscribeCommunityFeed,
} from '../services/communityService';
import type { LiveAnnouncement } from '../types/championship';
import { CampJpLogo } from './CampJpLogo';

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

      // First full server sync establishes the baseline so we don't pop existing announcements on load
      if (!baselineReadyRef.current) {
        if (!snap.hasFullSync) return;
        for (const a of list) {
          seenIdsRef.current.add(a.id);
        }
        saveSeenIds(seenIdsRef.current);
        baselineReadyRef.current = true;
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
          className="fixed top-[max(0.75rem,env(safe-area-inset-top))] sm:top-[4.75rem] inset-x-0 z-[45] px-3 sm:px-4 pointer-events-none flex justify-center sm:justify-end"
        >
          <motion.div
            key={activeNotif.id}
            initial={{ opacity: 0, y: -32, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -24, scale: 0.94 }}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
            className="pointer-events-auto w-full max-w-[390px] rounded-2xl border border-amber-400/50 bg-[#0d0d12]/98 sm:backdrop-blur-sm shadow-[0_22px_60px_-14px_rgba(0,0,0,0.88),0_0_0_1px_rgba(250,204,21,0.12)] overflow-hidden text-zinc-100"
            data-preserve-dark="true"
          >
            <div className="h-[2px] w-full bg-gradient-to-r from-amber-500 via-yellow-300 to-amber-500" />
            <div className="p-3.5 space-y-2.5">
              {/* Top app bar mimicking iOS/Android push notification */}
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <CampJpLogo size={28} />
                  <div className="min-w-0 flex items-center gap-1.5 text-[11px]">
                    <span className="font-display font-extrabold tracking-tight text-white truncate">
                      CAMP <span className="text-amber-300">JP</span>
                    </span>
                    <span className="text-zinc-600">·</span>
                    <span className="text-amber-300 font-semibold truncate">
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
