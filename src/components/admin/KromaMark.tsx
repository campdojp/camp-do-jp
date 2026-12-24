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
  { core: string; ring: string; outer: string; label: string }
> = {
  idle: {
    core: '#fbbf24',
    ring: 'rgba(251, 191, 36, 0.34)',
    outer: 'rgba(251, 191, 36, 0.14)',
    label: 'Kroma pronta',
  },
  thinking: {
    core: '#fde68a',
    ring: 'rgba(251, 191, 36, 0.7)',
    outer: 'rgba(251, 191, 36, 0.25)',
    label: 'Kroma analisando',
  },
  success: {
    core: '#34d399',
    ring: 'rgba(52, 211, 153, 0.65)',
    outer: 'rgba(52, 211, 153, 0.2)',
    label: 'Concluído',
  },
  degraded: {
    core: '#fb923c',
    ring: 'rgba(251, 146, 60, 0.5)',
    outer: 'rgba(251, 146, 60, 0.16)',
    label: 'Instabilidade temporária',
  },
  quota: {
    core: '#f87171',
    ring: 'rgba(248, 113, 113, 0.55)',
    outer: 'rgba(248, 113, 113, 0.18)',
    label: 'Limite de uso atingido',
  },
  unconfigured: {
    core: '#71717a',
    ring: 'rgba(113, 113, 122, 0.45)',
    outer: 'rgba(113, 113, 122, 0.14)',
    label: 'IA não configurada',
  },
};

/**
 * Geometric Kroma brand mark — calm aperture diamond with state-aware ring.
 * Uses only compositor-safe transforms and opacity (respects reduced motion).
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
      {/* Subtle state halo for thinking / success only */}
      {(isThinking || effectiveState === 'success') && (
        <motion.span
          key={effectiveState}
          initial={{ opacity: 0, scale: 0.9 }}
          animate={{
            opacity: isThinking ? [0.22, 0.55, 0.22] : [0.55, 0],
            scale: isThinking ? [0.94, 1.12, 0.94] : [0.95, 1.3],
          }}
          transition={
            isThinking
              ? { duration: 2.2, repeat: Infinity, ease: 'easeInOut' }
              : { duration: 0.7, ease: [0.22, 1, 0.36, 1] }
          }
          className="absolute inset-0 rounded-full pointer-events-none"
          style={{
            background: `radial-gradient(circle, ${colors.outer} 0%, transparent 72%)`,
          }}
        />
      )}

      <svg
        width={size}
        height={size}
        viewBox="0 0 28 28"
        fill="none"
        className="relative z-10 overflow-visible"
      >
        {/* Crisp outer precision ring */}
        <motion.circle
          cx="14"
          cy="14"
          r="11.5"
          stroke={colors.ring}
          strokeWidth={isThinking ? '1.6' : '1.15'}
          strokeDasharray={isThinking ? '18 14 28 12' : '72.25 0'}
          animate={
            isThinking
              ? { rotate: 360 }
              : { rotate: 0 }
          }
          transition={
            isThinking
              ? { duration: 3.4, repeat: Infinity, ease: 'linear' }
              : { duration: 0.45, ease: [0.22, 1, 0.36, 1] }
          }
          style={{ transformOrigin: '14px 14px' }}
        />

        {/* Quiet diagonal compass ticks */}
        <path
          d="M14 4.2v2.1M14 21.7v2.1M4.2 14h2.1M21.7 14h2.1"
          stroke={colors.ring}
          strokeWidth="1.2"
          strokeLinecap="round"
        />

        {/* Faceted Kroma core prism */}
        <motion.path
          d="M14 6.6L16.35 11.65L21.4 14L16.35 16.35L14 21.4L11.65 16.35L6.6 14L11.65 11.65L14 6.6Z"
          fill={colors.core}
          animate={
            isThinking
              ? { rotate: [0, 90, 180], scale: [1, 0.92, 1] }
              : effectiveState === 'success'
                ? { scale: [1, 1.12, 1], rotate: 0 }
                : { rotate: 0, scale: 1 }
          }
          transition={
            isThinking
              ? { duration: 2.8, repeat: Infinity, ease: [0.45, 0, 0.2, 1] }
              : { duration: 0.38, ease: [0.22, 1, 0.36, 1] }
          }
          style={{ transformOrigin: '14px 14px' }}
        />

        {/* Center optical pupil */}
        <circle cx="14" cy="14" r="1.9" fill="#090a0d" opacity="0.88" />
      </svg>
    </span>
  );
}
