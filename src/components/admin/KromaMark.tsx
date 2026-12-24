import { motion } from 'motion/react';

export type KromaVisualState =
  | 'idle'
  | 'thinking'
  | 'success'
  | 'degraded'
  | 'quota'
  | 'unconfigured';

const STATE_PALETTE: Record<
  KromaVisualState,
  { core: string; stroke: string; muted: string; label: string }
> = {
  idle: {
    core: '#fbbf24',
    stroke: 'rgba(251, 191, 36, 0.55)',
    muted: 'rgba(255, 255, 255, 0.22)',
    label: 'Pronta',
  },
  thinking: {
    core: '#fde68a',
    stroke: 'rgba(251, 191, 36, 0.92)',
    muted: 'rgba(251, 191, 36, 0.35)',
    label: 'Analisando',
  },
  success: {
    core: '#34d399',
    stroke: 'rgba(52, 211, 153, 0.85)',
    muted: 'rgba(52, 211, 153, 0.28)',
    label: 'Concluído',
  },
  degraded: {
    core: '#fb923c',
    stroke: 'rgba(251, 146, 60, 0.78)',
    muted: 'rgba(251, 146, 60, 0.25)',
    label: 'Instabilidade',
  },
  quota: {
    core: '#f87171',
    stroke: 'rgba(248, 113, 113, 0.82)',
    muted: 'rgba(248, 113, 113, 0.25)',
    label: 'Limite atingido',
  },
  unconfigured: {
    core: '#71717a',
    stroke: 'rgba(113, 113, 122, 0.65)',
    muted: 'rgba(113, 113, 122, 0.25)',
    label: 'Não configurada',
  },
};

/**
 * Kroma architectural mark — optical broadcast aperture with precision reticle
 * and faceted octagonal core. Zero sparkle clichés; animates strictly via
 * GPU-composited transform/opacity when actively thinking.
 */
export function KromaMark({
  size = 24,
  spinning = false,
  state,
  className = '',
}: {
  size?: number;
  spinning?: boolean;
  state?: KromaVisualState;
  className?: string;
}) {
  const effectiveState: KromaVisualState = state ?? (spinning ? 'thinking' : 'idle');
  const isThinking = effectiveState === 'thinking' || spinning;
  const colors = STATE_PALETTE[effectiveState];

  return (
    <span
      className={`relative inline-flex items-center justify-center shrink-0 select-none ${className}`}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <svg
        width={size}
        height={size}
        viewBox="0 0 32 32"
        fill="none"
        className="overflow-visible"
      >
        {/* Outer precision broadcast frame (octagonal hairline) */}
        <path
          d="M11 3.5h10L28.5 11v10L21 28.5H11L3.5 21V11L11 3.5Z"
          stroke={colors.muted}
          strokeWidth="1.25"
          strokeLinejoin="round"
        />

        {/* Rotating aperture blades (active only while thinking) */}
        <motion.g
          animate={isThinking ? { rotate: 360 } : { rotate: 0 }}
          transition={
            isThinking
              ? { duration: 4.5, repeat: Infinity, ease: 'linear' }
              : { duration: 0.45, ease: [0.22, 1, 0.36, 1] }
          }
          style={{ transformOrigin: '16px 16px' }}
        >
          <path
            d="M16 5.6A10.4 10.4 0 0 1 25.1 11"
            stroke={colors.stroke}
            strokeWidth="1.6"
            strokeLinecap="round"
          />
          <path
            d="M26.4 16A10.4 10.4 0 0 1 21 25.1"
            stroke={colors.stroke}
            strokeWidth="1.6"
            strokeLinecap="round"
          />
          <path
            d="M16 26.4A10.4 10.4 0 0 1 6.9 21"
            stroke={colors.stroke}
            strokeWidth="1.6"
            strokeLinecap="round"
          />
          <path
            d="M5.6 16A10.4 10.4 0 0 1 11 6.9"
            stroke={colors.stroke}
            strokeWidth="1.6"
            strokeLinecap="round"
          />
        </motion.g>

        {/* Crosshair registration ticks */}
        <path
          d="M16 2v2.4M16 27.6V30M2 16h2.4M27.6 16H30"
          stroke={colors.muted}
          strokeWidth="1.15"
          strokeLinecap="round"
        />

        {/* Faceted optical prism core (split diamond planes) */}
        <motion.g
          animate={
            isThinking
              ? { scale: [1, 0.88, 1], opacity: [1, 0.82, 1] }
              : effectiveState === 'success'
                ? { scale: [1, 1.12, 1] }
                : { scale: 1, opacity: 1 }
          }
          transition={
            isThinking
              ? { duration: 1.9, repeat: Infinity, ease: 'easeInOut' }
              : { duration: 0.35, ease: [0.22, 1, 0.36, 1] }
          }
          style={{ transformOrigin: '16px 16px' }}
        >
          <path d="M16 9.5L22.5 16L16 16V9.5Z" fill={colors.core} />
          <path d="M16 9.5L9.5 16L16 16V9.5Z" fill={colors.core} opacity="0.62" />
          <path d="M16 22.5L22.5 16L16 16V22.5Z" fill={colors.core} opacity="0.72" />
          <path d="M16 22.5L9.5 16L16 16V22.5Z" fill={colors.core} opacity="0.44" />
          <circle cx="16" cy="16" r="1.5" fill="#07080b" />
        </motion.g>
      </svg>
    </span>
  );
}
