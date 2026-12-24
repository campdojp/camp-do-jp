import { Sparkles } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { playStudioTone, useTheme } from '../context/ThemeContext';
import { AtmosphereCanvas, triggerCustomAtmosphereBurst } from './AtmosphereCanvas';

const FIREWORKS_EVENT = 'campjp:fireworks-burst';

export function triggerFireworksBurst(count = 2) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(FIREWORKS_EVENT, { detail: { count } }));
}

interface Snowflake {
  x: number;
  y: number;
  r: number;
  vy: number;
  vx: number;
  alpha: number;
  phase: number;
  wobble: number;
  layer: 0 | 1 | 2;
}

interface FireworkRocket {
  x: number;
  y: number;
  vx: number;
  vy: number;
  targetY: number;
  color: string;
  trail: Array<{ x: number; y: number }>;
  doubleBurst: boolean;
}

interface FireworkSpark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  alpha: number;
  decay: number;
  size: number;
  color: string;
  gravity: number;
  drag: number;
  twinkle: boolean;
}

const NEW_YEAR_PALETTES: string[][] = [
  ['#fde047', '#facc15', '#fef9c3', '#f59e0b'],
  ['#f8fafc', '#fde68a', '#cbd5e1', '#fbbf24'],
  ['#fda4af', '#fde047', '#fff1f2', '#fb7185'],
  ['#93c5fd', '#fde047', '#e0f2fe', '#f8fafc'],
  ['#fbbf24', '#fed7aa', '#ffffff', '#f59e0b'],
];

let fireworkAudioCtx: AudioContext | null = null;

function playSubtleFireworkChime(enabled: boolean) {
  if (!enabled || typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    if (!fireworkAudioCtx || fireworkAudioCtx.state === 'closed') {
      fireworkAudioCtx = new AudioCtx();
    }
    const ctx = fireworkAudioCtx;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
    const now = ctx.currentTime;

    [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + i * 0.045);
      gain.gain.setValueAtTime(0.0001, now + i * 0.045);
      gain.gain.exponentialRampToValueAtTime(0.032, now + i * 0.045 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.045 + 0.42);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + i * 0.045);
      osc.stop(now + i * 0.045 + 0.45);
    });
  } catch {
    // Ignore autoplay errors
  }
}

export function SeasonalAtmosphere() {
  const { theme, themeMeta, reducedEffects, soundEnabled } = useTheme();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [burstCooldown, setBurstCooldown] = useState(false);
  const [customBurstCooldown, setCustomBurstCooldown] = useState(false);

  const isNatal = theme === 'natal';
  const isAnoNovo = theme === 'anonovo';
  const customAtmosphere =
    !isNatal && !isAnoNovo && themeMeta.isCustom && themeMeta.customData?.atmosphere?.enabled
      ? themeMeta.customData.atmosphere
      : null;
  const active = (isNatal || isAnoNovo) && !reducedEffects;

  const [prefersReduced, setPrefersReduced] = useState(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (e: MediaQueryListEvent) => setPrefersReduced(e.matches);
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    }
    mq.addListener?.(onChange);
    return () => mq.removeListener?.(onChange);
  }, []);

  const enabled = active && !prefersReduced;

  // Natal: clean, silky 3-depth snowfall with pre-rendered bokeh flakes (no accumulation)
  useEffect(() => {
    if (!enabled || !isNatal) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = window.innerWidth;
    let height = window.innerHeight;
    let rafId = 0;
    let disposed = false;
    let windPhase = Math.random() * Math.PI * 2;
    let frameTime = performance.now();

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    const spriteSize = 32;
    const flakeSprite = document.createElement('canvas');
    flakeSprite.width = spriteSize;
    flakeSprite.height = spriteSize;
    const sCtx = flakeSprite.getContext('2d');
    if (sCtx) {
      const half = spriteSize * 0.5;
      const sg = sCtx.createRadialGradient(half, half, 0, half, half, half);
      sg.addColorStop(0, 'rgba(255, 255, 255, 1)');
      sg.addColorStop(0.5, 'rgba(240, 249, 255, 0.48)');
      sg.addColorStop(1, 'rgba(240, 249, 255, 0)');
      sCtx.fillStyle = sg;
      sCtx.beginPath();
      sCtx.arc(half, half, half, 0, Math.PI * 2);
      sCtx.fill();
    }

    const flakeCount = width < 640 ? 38 : 72;
    const makeFlake = (randomY: boolean): Snowflake => {
      const roll = Math.random();
      const layer: 0 | 1 | 2 = roll < 0.45 ? 0 : roll < 0.82 ? 1 : 2;
      return {
        x: Math.random() * width,
        y: randomY ? Math.random() * height : -10 - Math.random() * 40,
        r:
          layer === 0
            ? 0.9 + Math.random() * 1.1
            : layer === 1
              ? 1.7 + Math.random() * 1.4
              : 2.9 + Math.random() * 1.6,
        vy:
          layer === 0
            ? 0.36 + Math.random() * 0.35
            : layer === 1
              ? 0.68 + Math.random() * 0.48
              : 1.05 + Math.random() * 0.55,
        vx: -0.18 + Math.random() * 0.36,
        alpha:
          layer === 0
            ? 0.2 + Math.random() * 0.22
            : layer === 1
              ? 0.44 + Math.random() * 0.3
              : 0.66 + Math.random() * 0.25,
        phase: Math.random() * Math.PI * 2,
        wobble: 0.008 + Math.random() * 0.016,
        layer,
      };
    };

    const flakes: Snowflake[] = Array.from({ length: flakeCount }, () => makeFlake(true));

    const frame = (now: number) => {
      if (disposed) return;
      const dt = Math.min(2.2, Math.max(0.5, (now - frameTime) / 16.67));
      frameTime = now;

      if (document.visibilityState === 'visible') {
        ctx.clearRect(0, 0, width, height);

        windPhase += 0.004 * dt;
        const globalWind = Math.sin(windPhase) * 0.26 + Math.sin(windPhase * 2.3) * 0.1;

        for (const f of flakes) {
          f.phase += f.wobble * dt;
          const depthScale = f.layer === 0 ? 0.5 : f.layer === 1 ? 0.9 : 1.3;
          f.x += (f.vx + Math.sin(f.phase) * 0.42 + globalWind) * depthScale * dt;
          f.y += f.vy * dt;

          if (f.x > width + 14) f.x = -12;
          if (f.x < -14) f.x = width + 12;

          if (f.y > height + 14) {
            Object.assign(f, makeFlake(false));
            continue;
          }

          if (f.layer === 2) {
            const d = f.r * 3.3;
            ctx.globalAlpha = f.alpha;
            ctx.drawImage(flakeSprite, f.x - d * 0.5, f.y - d * 0.5, d, d);
            ctx.globalAlpha = 1;
          } else {
            ctx.beginPath();
            ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
            ctx.fillStyle =
              f.layer === 1
                ? `rgba(248, 250, 252, ${f.alpha})`
                : `rgba(226, 232, 240, ${f.alpha})`;
            ctx.fill();
          }
        }
      }
      if (document.visibilityState !== 'visible') {
        rafId = 0;
        return;
      }
      rafId = window.requestAnimationFrame(frame);
    };

    const startNatalLoop = () => {
      if (disposed || rafId || document.visibilityState !== 'visible') return;
      frameTime = performance.now();
      rafId = window.requestAnimationFrame(frame);
    };

    const handleNatalVisibility = () => {
      if (document.visibilityState === 'visible') {
        startNatalLoop();
      } else if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    window.addEventListener('resize', resize);
    document.addEventListener('visibilitychange', handleNatalVisibility);
    startNatalLoop();

    return () => {
      disposed = true;
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', handleNatalVisibility);
      if (rafId) window.cancelAnimationFrame(rafId);
      ctx.clearRect(0, 0, width, height);
    };
  }, [enabled, isNatal]);

  // Ano Novo: graceful periodic fireworks canvas with manual burst trigger
  useEffect(() => {
    if (!enabled || !isAnoNovo) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = window.innerWidth;
    let height = window.innerHeight;
    let rafId = 0;
    let disposed = false;
    const pendingTimers = new Set<number>();

    const trackTimeout = (fn: () => void, ms: number) => {
      const id = window.setTimeout(() => {
        pendingTimers.delete(id);
        if (!disposed) fn();
      }, ms);
      pendingTimers.add(id);
      return id;
    };

    const rockets: FireworkRocket[] = [];
    const sparks: FireworkSpark[] = [];

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    const spawnBurst = (x: number, y: number, doubleRing: boolean) => {
      const palette = NEW_YEAR_PALETTES[Math.floor(Math.random() * NEW_YEAR_PALETTES.length)];
      const baseCount = width < 640 ? 28 : 44;

      for (let i = 0; i < baseCount; i++) {
        const angle = (Math.PI * 2 * i) / baseCount + (Math.random() - 0.5) * 0.14;
        const speed = 1.6 + Math.random() * 2.8;
        sparks.push({
          x,
          y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          alpha: 0.96,
          decay: 0.011 + Math.random() * 0.008,
          size: 1.4 + Math.random() * 1.4,
          color: palette[i % palette.length],
          gravity: 0.036,
          drag: 0.978,
          twinkle: Math.random() > 0.55,
        });
      }

      if (doubleRing) {
        const innerCount = width < 640 ? 14 : 20;
        const innerColor = palette[0];
        for (let i = 0; i < innerCount; i++) {
          const angle = (Math.PI * 2 * i) / innerCount;
          const speed = 0.8 + Math.random() * 1.1;
          sparks.push({
            x,
            y,
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed,
            alpha: 0.92,
            decay: 0.014 + Math.random() * 0.007,
            size: 1.2 + Math.random() * 0.9,
            color: innerColor,
            gravity: 0.024,
            drag: 0.97,
            twinkle: true,
          });
        }
      }
    };

    const launchRocket = (preferredSide?: 'left' | 'right' | 'center') => {
      if (rockets.length >= 6) return;
      const side =
        preferredSide ||
        (Math.random() < 0.44 ? 'left' : Math.random() < 0.78 ? 'right' : 'center');
      const x =
        side === 'left'
          ? width * (0.08 + Math.random() * 0.24)
          : side === 'right'
            ? width * (0.68 + Math.random() * 0.24)
            : width * (0.34 + Math.random() * 0.32);
      const targetY = height * (0.14 + Math.random() * 0.26);
      const palette = NEW_YEAR_PALETTES[Math.floor(Math.random() * NEW_YEAR_PALETTES.length)];

      rockets.push({
        x,
        y: height + 8,
        vx: (Math.random() - 0.5) * 1.1,
        vy: -(7.2 + Math.random() * 2.1),
        targetY,
        color: palette[0],
        trail: [],
        doubleBurst: Math.random() > 0.42,
      });
      ensureAnimating();
    };

    const scheduleAutoLaunch = () => {
      const delay = 5200 + Math.random() * 5400;
      trackTimeout(() => {
        if (document.visibilityState === 'visible') {
          launchRocket();
          if (Math.random() > 0.62) {
            trackTimeout(() => {
              if (document.visibilityState === 'visible') {
                launchRocket();
              }
            }, 340);
          }
        }
        scheduleAutoLaunch();
      }, delay);
    };

    const handleManualBurst = (ev: Event) => {
      const count = Math.min(
        5,
        Math.max(1, Number((ev as CustomEvent<{ count?: number }>).detail?.count || 2)),
      );
      const sides: Array<'left' | 'right' | 'center'> = ['left', 'right', 'center'];
      for (let i = 0; i < count; i++) {
        trackTimeout(() => {
          launchRocket(sides[i % sides.length]);
        }, i * 240);
      }
    };

    const frame = () => {
      if (disposed) return;
      ctx.clearRect(0, 0, width, height);

      if (document.visibilityState === 'visible') {
        for (let i = rockets.length - 1; i >= 0; i--) {
          const r = rockets[i];
          r.trail.push({ x: r.x, y: r.y });
          if (r.trail.length > 9) r.trail.shift();

          r.x += r.vx;
          r.y += r.vy;
          r.vy += 0.065;

          if (r.trail.length > 1) {
            ctx.beginPath();
            ctx.moveTo(r.trail[0].x, r.trail[0].y);
            for (let t = 1; t < r.trail.length; t++) {
              ctx.lineTo(r.trail[t].x, r.trail[t].y);
            }
            ctx.strokeStyle = 'rgba(254, 240, 138, 0.35)';
            ctx.lineWidth = 1.6;
            ctx.stroke();
          }

          ctx.beginPath();
          ctx.arc(r.x, r.y, 2.2, 0, Math.PI * 2);
          ctx.fillStyle = r.color;
          ctx.fill();

          if (r.y <= r.targetY || r.vy >= -0.6) {
            spawnBurst(r.x, r.y, r.doubleBurst);
            rockets.splice(i, 1);
          }
        }

        for (let i = sparks.length - 1; i >= 0; i--) {
          const s = sparks[i];
          s.vx *= s.drag;
          s.vy *= s.drag;
          s.vy += s.gravity;
          s.x += s.vx;
          s.y += s.vy;
          s.alpha -= s.decay;

          if (s.alpha <= 0.02) {
            sparks.splice(i, 1);
            continue;
          }

          const flicker = s.twinkle && Math.random() > 0.72 ? 0.45 : 1;
          ctx.globalAlpha = Math.max(0, Math.min(1, s.alpha * flicker));
          ctx.beginPath();
          ctx.arc(s.x, s.y, s.size, 0, Math.PI * 2);
          ctx.fillStyle = s.color;
          ctx.fill();
        }
        ctx.globalAlpha = 1;
      }

      if (document.visibilityState === 'visible' && (rockets.length > 0 || sparks.length > 0)) {
        rafId = window.requestAnimationFrame(frame);
      } else {
        rafId = 0;
      }
    };

    function ensureAnimating() {
      if (disposed || rafId || document.visibilityState !== 'visible') return;
      if (rockets.length === 0 && sparks.length === 0) return;
      rafId = window.requestAnimationFrame(frame);
    }

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        ensureAnimating();
      } else if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    trackTimeout(() => {
      if (document.visibilityState === 'visible') {
        launchRocket('left');
        trackTimeout(() => {
          launchRocket('right');
        }, 320);
      }
    }, 350);

    scheduleAutoLaunch();
    window.addEventListener('resize', resize);
    window.addEventListener(FIREWORKS_EVENT, handleManualBurst);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      disposed = true;
      pendingTimers.forEach((id) => window.clearTimeout(id));
      pendingTimers.clear();
      window.removeEventListener('resize', resize);
      window.removeEventListener(FIREWORKS_EVENT, handleManualBurst);
      document.removeEventListener('visibilitychange', handleVisibility);
      if (rafId) window.cancelAnimationFrame(rafId);
      ctx.clearRect(0, 0, width, height);
    };
  }, [enabled, isAnoNovo]);

  const handleLaunchClick = useCallback(() => {
    if (burstCooldown) return;
    setBurstCooldown(true);
    triggerFireworksBurst(3);
    if (soundEnabled) {
      playSubtleFireworkChime(true);
    } else {
      playStudioTone('click', false);
    }
    window.setTimeout(() => setBurstCooldown(false), 900);
  }, [burstCooldown, soundEnabled]);

  const handleCustomBurstClick = useCallback(() => {
    if (customBurstCooldown) return;
    setCustomBurstCooldown(true);
    triggerCustomAtmosphereBurst(28);
    playStudioTone('click', soundEnabled);
    window.setTimeout(() => setCustomBurstCooldown(false), 750);
  }, [customBurstCooldown, soundEnabled]);

  if (!isNatal && !isAnoNovo && !customAtmosphere) return null;

  if (customAtmosphere) {
    const barColors = customAtmosphere.topBarColors || [];
    return (
      <>
        {!reducedEffects && <AtmosphereCanvas atmosphere={customAtmosphere} />}

        {!reducedEffects && barColors.length >= 2 && (
          <div
            aria-hidden="true"
            style={{
              background: `linear-gradient(90deg, transparent, ${barColors.join(', ')}, transparent)`,
            }}
            className="pointer-events-none fixed top-0 inset-x-0 z-[45] h-[2px] opacity-80"
          />
        )}

        <AnimatePresence>
          {customAtmosphere.interactiveBurst && !reducedEffects && (
            <motion.button
              type="button"
              initial={{ opacity: 0, y: 14, scale: 0.92 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 12, scale: 0.92 }}
              whileTap={{ scale: 0.92 }}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
              onClick={handleCustomBurstClick}
              disabled={customBurstCooldown}
              aria-label={customAtmosphere.burstLabel || `Soltar ${customAtmosphere.label}`}
              data-preserve-dark="true"
              style={{
                borderColor: `${customAtmosphere.colors?.[0] || '#fbbf24'}80`,
              }}
              className="fixed right-2.5 sm:right-5 bottom-[calc(7.6rem+env(safe-area-inset-bottom))] md:bottom-[4.5rem] z-40 h-9 sm:h-10 px-3 sm:px-3.5 rounded-full border bg-[#0c0d14]/90 hover:bg-[#151824] text-zinc-100 text-[11px] sm:text-xs font-bold inline-flex items-center gap-1.5 shadow-xl transition-colors touch-manipulation disabled:opacity-75"
            >
              <Sparkles className="w-3.5 h-3.5 shrink-0" style={{ color: customAtmosphere.colors?.[0] || '#fbbf24' }} />
              <span>
                {customBurstCooldown
                  ? 'Soltando…'
                  : customAtmosphere.burstLabel || `Soltar ${customAtmosphere.label}`}
              </span>
            </motion.button>
          )}
        </AnimatePresence>
      </>
    );
  }

  return (
    <>
      {enabled && (
        <canvas
          ref={canvasRef}
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-[5]"
        />
      )}

      {isNatal && !reducedEffects && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed top-0 inset-x-0 z-[45] h-[6px] flex items-center justify-around px-3 overflow-hidden opacity-85"
        >
          {Array.from({ length: 18 }).map((_, idx) => {
            const colors = ['#facc15', '#f43f5e', '#34d399', '#fef3c7'];
            const color = colors[idx % colors.length];
            return (
              <span
                key={idx}
                style={{
                  backgroundColor: color,
                  boxShadow: `0 0 8px 1px ${color}`,
                  animationDelay: `${(idx % 5) * 0.45}s`,
                }}
                className="w-[4px] h-[4px] rounded-full natal-twinkle hidden sm:block first:block last:block [&:nth-child(3n)]:block"
              />
            );
          })}
        </div>
      )}

      {isAnoNovo && !reducedEffects && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed top-0 inset-x-0 z-[45] h-[2px] bg-gradient-to-r from-transparent via-[#fde047] to-transparent opacity-75 shadow-[0_0_14px_rgba(253,224,71,0.55)]"
        />
      )}

      <AnimatePresence>
        {isAnoNovo && !reducedEffects && (
          <motion.button
            type="button"
            initial={{ opacity: 0, y: 14, scale: 0.92 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.92 }}
            whileTap={{ scale: 0.92 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            onClick={handleLaunchClick}
            disabled={burstCooldown}
            aria-label="Soltar fogos de artifício na tela"
            title="Soltar uma salva de fogos de artifício"
            data-preserve-dark="true"
            className="fixed right-2.5 sm:right-5 bottom-[calc(7.6rem+env(safe-area-inset-bottom))] md:bottom-[4.5rem] z-40 h-9 sm:h-10 px-3 sm:px-3.5 rounded-full border border-[#fde047]/55 bg-[#0c1024]/92 hover:bg-[#141a38] text-[#fef08a] text-[11px] sm:text-xs font-bold inline-flex items-center gap-1.5 shadow-[0_10px_28px_-10px_rgba(253,224,71,0.45)] transition-colors touch-manipulation disabled:opacity-75"
          >
            <Sparkles
              className={`w-3.5 h-3.5 text-[#fde047] shrink-0 transition-transform duration-300 ${
                burstCooldown ? 'rotate-45 scale-125' : ''
              }`}
            />
            <span>{burstCooldown ? 'Lançando…' : 'Soltar fogos'}</span>
          </motion.button>
        )}
      </AnimatePresence>
    </>
  );
}
