import { useEffect, useRef } from 'react';
import type { CustomThemeAtmosphere } from '../types/championship';

export const CUSTOM_ATMOSPHERE_BURST_EVENT = 'campjp:atmosphere-burst';

export function triggerCustomAtmosphereBurst(count = 26) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(CUSTOM_ATMOSPHERE_BURST_EVENT, { detail: { count } }));
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  alpha: number;
  baseAlpha: number;
  color: string;
  glyph: string;
  angle: number;
  spinSpeed: number;
  phase: number;
  wobble: number;
  layer: 0 | 1 | 2;
  orbitRadius: number;
  orbitCenterX: number;
  orbitCenterY: number;
  isBurst?: boolean;
  life?: number;
  maxLife?: number;
}

const DEFAULT_FALLBACK_COLORS = ['#fbbf24', '#fef3c7', '#f59e0b'];

function pickSafeColors(colors: string[] | undefined): string[] {
  const valid = (colors || []).filter(
    (c): c is string =>
      typeof c === 'string' && /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(c.trim()),
  );
  return valid.length > 0 ? valid.slice(0, 6) : DEFAULT_FALLBACK_COLORS;
}

function getParticleCount(
  density: CustomThemeAtmosphere['density'],
  width: number,
  embedded: boolean,
): number {
  if (embedded) {
    return density === 'rich' ? 28 : density === 'subtle' ? 12 : 18;
  }
  const mobile = width < 640;
  if (density === 'subtle') return mobile ? 18 : 30;
  if (density === 'rich') return mobile ? 44 : 84;
  return mobile ? 30 : 54;
}

function drawPetal(ctx: CanvasRenderingContext2D, r: number) {
  ctx.beginPath();
  ctx.moveTo(0, -r * 1.15);
  ctx.bezierCurveTo(r * 1.05, -r * 0.65, r * 0.95, r * 0.75, 0, r * 1.15);
  ctx.bezierCurveTo(-r * 0.95, r * 0.75, -r * 1.05, -r * 0.65, 0, -r * 1.15);
  ctx.fill();
}

function drawSpark(ctx: CanvasRenderingContext2D, r: number) {
  ctx.beginPath();
  ctx.moveTo(0, -r * 2.1);
  ctx.lineTo(r * 0.42, -r * 0.42);
  ctx.lineTo(r * 1.75, 0);
  ctx.lineTo(r * 0.42, r * 0.42);
  ctx.lineTo(0, r * 2.1);
  ctx.lineTo(-r * 0.42, r * 0.42);
  ctx.lineTo(-r * 1.75, 0);
  ctx.lineTo(-r * 0.42, -r * 0.42);
  ctx.closePath();
  ctx.fill();
}

function drawDiamond(ctx: CanvasRenderingContext2D, r: number) {
  ctx.beginPath();
  ctx.moveTo(0, -r * 1.35);
  ctx.lineTo(r * 0.9, 0);
  ctx.lineTo(0, r * 1.35);
  ctx.lineTo(-r * 0.9, 0);
  ctx.closePath();
  ctx.fill();
}

function drawHeart(ctx: CanvasRenderingContext2D, r: number) {
  ctx.beginPath();
  const s = r * 0.85;
  ctx.moveTo(0, s * 1.05);
  ctx.bezierCurveTo(-s * 1.45, s * 0.15, -s * 1.3, -s * 1.15, 0, -s * 0.35);
  ctx.bezierCurveTo(s * 1.3, -s * 1.15, s * 1.45, s * 0.15, 0, s * 1.05);
  ctx.fill();
}

interface AtmosphereCanvasProps {
  atmosphere: CustomThemeAtmosphere;
  embedded?: boolean;
  className?: string;
}

export function AtmosphereCanvas({
  atmosphere,
  embedded = false,
  className = '',
}: AtmosphereCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const shape = atmosphere.shape || 'orb';
  const motion = atmosphere.motion || 'fall';
  const density = atmosphere.density || 'balanced';
  const speedScale = Math.max(0.35, Math.min(2.4, Number(atmosphere.speed) || 1));
  const sizeScale = Math.max(0.6, Math.min(2.0, Number(atmosphere.size) || 1));
  const swayScale = Math.max(0, Math.min(1.6, Number(atmosphere.sway) ?? 0.65));
  const wind = Math.max(-1.2, Math.min(1.2, Number(atmosphere.wind) || 0));
  const baseOpacity = Math.max(0.18, Math.min(0.95, Number(atmosphere.opacity) || 0.72));
  const glow = Boolean(atmosphere.glow);
  const twinkle = Boolean(atmosphere.twinkle);
  const spin = Boolean(atmosphere.spin);
  const colorsKey = pickSafeColors(atmosphere.colors).join('|');
  const glyphsKey = (atmosphere.glyphs || []).slice(0, 8).join('\u0001');

  useEffect(() => {
    if (!atmosphere.enabled) return;
    if (
      !embedded &&
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const palette = colorsKey.split('|').filter(Boolean);
    const glyphs = glyphsKey ? glyphsKey.split('\u0001').filter(Boolean) : ['✦'];

    const expandHexToRgba = (hexColor: string, alpha: number) => {
      const clean = hexColor.replace('#', '').trim();
      const full =
        clean.length === 3
          ? `${clean[0]}${clean[0]}${clean[1]}${clean[1]}${clean[2]}${clean[2]}`
          : clean.padEnd(6, 'f').slice(0, 6);
      const r = parseInt(full.slice(0, 2), 16) || 251;
      const g = parseInt(full.slice(2, 4), 16) || 191;
      const b = parseInt(full.slice(4, 6), 16) || 36;
      return `rgba(${r}, ${g}, ${b}, ${alpha})`;
    };

    const glowSprites = new Map<string, HTMLCanvasElement>();
    if (glow) {
      const spriteDim = 48;
      const half = spriteDim * 0.5;
      for (const hex of palette) {
        if (glowSprites.has(hex)) continue;
        const off = document.createElement('canvas');
        off.width = spriteDim;
        off.height = spriteDim;
        const oCtx = off.getContext('2d');
        if (oCtx) {
          const grad = oCtx.createRadialGradient(half, half, 0, half, half, half);
          grad.addColorStop(0, expandHexToRgba(hex, 0.95));
          grad.addColorStop(0.38, expandHexToRgba(hex, 0.42));
          grad.addColorStop(1, expandHexToRgba(hex, 0));
          oCtx.fillStyle = grad;
          oCtx.beginPath();
          oCtx.arc(half, half, half, 0, Math.PI * 2);
          oCtx.fill();
          glowSprites.set(hex, off);
        }
      }
    }

    let width = embedded ? canvas.parentElement?.clientWidth || 320 : window.innerWidth;
    let height = embedded ? canvas.parentElement?.clientHeight || 180 : window.innerHeight;
    let rafId = 0;
    let disposed = false;
    let frameTime = performance.now();
    let globalPhase = Math.random() * Math.PI * 2;

    const resize = () => {
      if (embedded) {
        const parent = canvas.parentElement;
        width = Math.max(120, parent?.clientWidth || 320);
        height = Math.max(80, parent?.clientHeight || 180);
      } else {
        width = window.innerWidth;
        height = window.innerHeight;
      }
      const dpr = Math.min(window.devicePixelRatio || 1, embedded ? 1.5 : 1.5);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    const targetCount = getParticleCount(density, width, embedded);

    const spawnParticle = (initial: boolean, burst = false, originX?: number, originY?: number): Particle => {
      const roll = Math.random();
      const layer: 0 | 1 | 2 = roll < 0.4 ? 0 : roll < 0.78 ? 1 : 2;
      const depth = layer === 0 ? 0.6 : layer === 1 ? 0.95 : 1.28;
      const color = palette[Math.floor(Math.random() * palette.length)] || '#fbbf24';
      const glyph = glyphs[Math.floor(Math.random() * glyphs.length)] || '✦';
      const sizeBase =
        shape === 'glyph'
          ? (embedded ? 10 : 12) + Math.random() * (embedded ? 6 : 11)
          : shape === 'spark'
            ? 2.2 + Math.random() * 2.8
            : shape === 'petal'
              ? 4.2 + Math.random() * 3.8
              : shape === 'ring'
                ? 4.5 + Math.random() * 6
                : 2.1 + Math.random() * 3.6;

      let x = Math.random() * width;
      let y = Math.random() * height;
      let vx = (Math.random() - 0.5) * 0.45 * speedScale;
      let vy = (0.45 + Math.random() * 0.75) * speedScale * depth;

      if (burst && originX !== undefined && originY !== undefined) {
        x = originX;
        y = originY;
        const theta = Math.random() * Math.PI * 2;
        const power = 2.2 + Math.random() * 4.6;
        vx = Math.cos(theta) * power;
        vy = Math.sin(theta) * power - 1.2;
      } else if (!initial) {
        if (motion === 'fall') {
          x = Math.random() * width;
          y = -24 - Math.random() * 36;
          vy = (0.55 + Math.random() * 0.85) * speedScale * depth;
        } else if (motion === 'rise') {
          x = Math.random() * width;
          y = height + 24 + Math.random() * 36;
          vy = -(0.55 + Math.random() * 0.9) * speedScale * depth;
        } else if (motion === 'diagonal') {
          if (Math.random() < 0.65) {
            x = Math.random() * width;
            y = -24;
          } else {
            x = wind >= 0 ? -24 : width + 24;
            y = Math.random() * height * 0.8;
          }
          const dir = wind === 0 ? 1 : Math.sign(wind);
          vx = dir * (0.9 + Math.random() * 1.4) * speedScale * depth;
          vy = (1.1 + Math.random() * 1.6) * speedScale * depth;
        } else if (motion === 'drift') {
          x = wind >= 0 ? -24 : width + 24;
          y = Math.random() * height;
          vx = (wind === 0 ? 0.5 : wind) * (0.7 + Math.random() * 0.8) * speedScale * depth;
          vy = (Math.random() - 0.5) * 0.35 * speedScale;
        }
      } else {
        if (motion === 'rise') {
          vy = -(0.55 + Math.random() * 0.9) * speedScale * depth;
        } else if (motion === 'diagonal') {
          const dir = wind === 0 ? 1 : Math.sign(wind);
          vx = dir * (0.9 + Math.random() * 1.4) * speedScale * depth;
          vy = (1.1 + Math.random() * 1.6) * speedScale * depth;
        } else if (motion === 'drift') {
          vx = (wind === 0 ? 0.45 : wind) * (0.65 + Math.random() * 0.8) * speedScale * depth;
          vy = (Math.random() - 0.5) * 0.3 * speedScale;
        }
      }

      const alphaFactor = layer === 0 ? 0.52 : layer === 1 ? 0.78 : 1;
      const pAlpha = baseOpacity * alphaFactor;

      return {
        x,
        y,
        vx,
        vy,
        size: sizeBase * sizeScale * (embedded ? 0.85 : 1) * (layer === 0 ? 0.76 : layer === 1 ? 0.98 : 1.18),
        alpha: pAlpha,
        baseAlpha: pAlpha,
        color,
        glyph,
        angle: Math.random() * Math.PI * 2,
        spinSpeed: (spin ? (Math.random() < 0.5 ? -1 : 1) * (0.01 + Math.random() * 0.025) : 0) * speedScale,
        phase: Math.random() * Math.PI * 2,
        wobble: 0.012 + Math.random() * 0.022,
        layer,
        orbitRadius: 16 + Math.random() * (embedded ? 36 : 84),
        orbitCenterX: Math.random() * width,
        orbitCenterY: Math.random() * height,
        isBurst: burst,
        life: burst ? 0 : undefined,
        maxLife: burst ? 65 + Math.random() * 50 : undefined,
      };
    };

    const particles: Particle[] = Array.from({ length: targetCount }, () => spawnParticle(true));

    const handleBurst = (ev: Event) => {
      if (embedded) return;
      const count = Math.min(48, Math.max(8, Number((ev as CustomEvent<{ count?: number }>).detail?.count || 26)));
      const originX = width * (0.28 + Math.random() * 0.44);
      const originY = height * (0.35 + Math.random() * 0.3);
      for (let i = 0; i < count; i++) {
        if (particles.length >= targetCount + 72) break;
        particles.push(spawnParticle(false, true, originX, originY));
      }
    };

    let resizeObserver: ResizeObserver | null = null;
    if (embedded && typeof ResizeObserver !== 'undefined' && canvas.parentElement) {
      resizeObserver = new ResizeObserver(resize);
      resizeObserver.observe(canvas.parentElement);
    } else {
      window.addEventListener('resize', resize);
      window.addEventListener(CUSTOM_ATMOSPHERE_BURST_EVENT, handleBurst);
    }

    const render = (now: number) => {
      if (disposed) return;
      const dt = Math.min(2.2, Math.max(0.5, (now - frameTime) / 16.67));
      frameTime = now;

      if (embedded || document.visibilityState === 'visible') {
        ctx.clearRect(0, 0, width, height);
        globalPhase += 0.008 * dt * speedScale;
        const globalWind = wind * 0.55 + Math.sin(globalPhase) * swayScale * 0.25;

        for (let i = particles.length - 1; i >= 0; i--) {
          const p = particles[i];
          p.phase += p.wobble * dt * speedScale;
          p.angle += p.spinSpeed * dt;

          if (p.isBurst) {
            p.life = (p.life || 0) + dt;
            p.vx *= 0.985;
            p.vy = p.vy * 0.985 + 0.055 * dt;
            p.x += p.vx * dt;
            p.y += p.vy * dt;
            const ratio = Math.max(0, 1 - (p.life || 0) / (p.maxLife || 90));
            p.alpha = p.baseAlpha * ratio;
            if ((p.life || 0) >= (p.maxLife || 90)) {
              particles.splice(i, 1);
              continue;
            }
          } else if (motion === 'orbit') {
            p.x = p.orbitCenterX + Math.cos(p.phase) * p.orbitRadius;
            p.y = p.orbitCenterY + Math.sin(p.phase * 1.15) * (p.orbitRadius * 0.62);
          } else if (motion === 'pulse') {
            p.x += Math.sin(p.phase * 0.7) * swayScale * 0.22 * dt;
            p.y += Math.cos(p.phase * 0.6) * swayScale * 0.18 * dt;
          } else {
            const swayX = Math.sin(p.phase) * swayScale * 0.48;
            p.x += (p.vx + swayX + globalWind) * dt;
            p.y += p.vy * dt;

            const pad = Math.max(30, p.size * 2.2);
            if (p.y > height + pad || p.y < -pad || p.x > width + pad * 2 || p.x < -pad * 2) {
              Object.assign(p, spawnParticle(false));
              continue;
            }
          }

          let drawAlpha = p.alpha;
          if (twinkle || motion === 'pulse') {
            const pulse = 0.55 + 0.45 * Math.sin(p.phase * 2.1);
            drawAlpha = p.alpha * (motion === 'pulse' ? 0.35 + pulse * 0.65 : 0.6 + pulse * 0.4);
          }

          ctx.save();
          ctx.translate(p.x, p.y);
          const safeAlpha = Math.max(0.05, Math.min(1, drawAlpha));
          if (glow && shape !== 'ring') {
            const glowSprite = glowSprites.get(p.color);
            if (glowSprite) {
              const haloRadius = Math.max(8, p.size * (shape === 'glyph' ? 1.55 : 2.6));
              ctx.globalAlpha = safeAlpha * 0.45;
              ctx.drawImage(glowSprite, -haloRadius, -haloRadius, haloRadius * 2, haloRadius * 2);
            }
          }
          if (p.angle !== 0 && shape !== 'orb' && shape !== 'ring') {
            ctx.rotate(p.angle);
          }
          ctx.globalAlpha = safeAlpha;
          ctx.fillStyle = p.color;
          ctx.strokeStyle = p.color;

          if (shape === 'glyph') {
            ctx.font = `${Math.round(p.size)}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(p.glyph, 0, 0);
          } else if (shape === 'petal') {
            drawPetal(ctx, p.size);
          } else if (shape === 'spark') {
            drawSpark(ctx, p.size);
          } else if (shape === 'diamond') {
            drawDiamond(ctx, p.size);
          } else if (shape === 'heart') {
            drawHeart(ctx, p.size);
          } else if (shape === 'ring') {
            ctx.lineWidth = Math.max(1.2, p.size * 0.16);
            ctx.beginPath();
            ctx.arc(0, 0, p.size, 0, Math.PI * 2);
            ctx.stroke();
          } else {
            ctx.beginPath();
            ctx.arc(0, 0, p.size, 0, Math.PI * 2);
            ctx.fill();
          }

          ctx.restore();
        }
      }

      if (!embedded && document.visibilityState !== 'visible') {
        rafId = 0;
        return;
      }
      rafId = window.requestAnimationFrame(render);
    };

    const startLoop = () => {
      if (disposed || rafId) return;
      if (!embedded && document.visibilityState !== 'visible') return;
      frameTime = performance.now();
      rafId = window.requestAnimationFrame(render);
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        startLoop();
      } else if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    if (!embedded) {
      document.addEventListener('visibilitychange', handleVisibility);
    }
    startLoop();

    return () => {
      disposed = true;
      if (resizeObserver) resizeObserver.disconnect();
      if (!embedded) {
        window.removeEventListener('resize', resize);
        window.removeEventListener(CUSTOM_ATMOSPHERE_BURST_EVENT, handleBurst);
        document.removeEventListener('visibilitychange', handleVisibility);
      }
      if (rafId) window.cancelAnimationFrame(rafId);
      ctx.clearRect(0, 0, width, height);
    };
  }, [
    atmosphere.enabled,
    embedded,
    shape,
    motion,
    density,
    speedScale,
    sizeScale,
    swayScale,
    wind,
    baseOpacity,
    glow,
    twinkle,
    spin,
    colorsKey,
    glyphsKey,
  ]);

  if (!atmosphere.enabled) return null;

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={
        embedded
          ? `pointer-events-none absolute inset-0 w-full h-full ${className}`
          : `pointer-events-none fixed inset-0 z-[5] ${className}`
      }
    />
  );
}
