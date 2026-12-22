import { useId } from 'react';

/**
 * Kroma signature emblem: sculpted 4-point aperture star with warm amber
 * spectrum light and smooth GPU breathing / orbital pulse when thinking.
 */
export function KromaMark({
  size = 28,
  spinning = false,
  className = '',
}: {
  size?: number;
  spinning?: boolean;
  className?: string;
}) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const gradId = `kroma-grad-${uid}`;
  const coreId = `kroma-core-${uid}`;
  const ringId = `kroma-ring-${uid}`;

  return (
    <span
      style={{ width: size, height: size }}
      className={`relative inline-flex items-center justify-center shrink-0 select-none ${className}`}
      aria-hidden="true"
    >
      {spinning && (
        <>
          <span
            className="absolute -inset-1.5 rounded-full bg-amber-400/20 blur-md animate-pulse pointer-events-none"
            style={{ animationDuration: '1.8s' }}
          />
          <svg
            viewBox="0 0 48 48"
            className="absolute -inset-1 w-[calc(100%+8px)] h-[calc(100%+8px)] animate-[spin_2.6s_linear_infinite] pointer-events-none"
            fill="none"
          >
            <defs>
              <linearGradient id={ringId} x1="0" y1="0" x2="48" y2="48" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#fde68a" stopOpacity="0.95" />
                <stop offset="45%" stopColor="#f59e0b" stopOpacity="0.25" />
                <stop offset="100%" stopColor="#f59e0b" stopOpacity="0" />
              </linearGradient>
            </defs>
            <circle
              cx="24"
              cy="24"
              r="21"
              stroke={`url(#${ringId})`}
              strokeWidth="1.75"
              strokeLinecap="round"
            />
          </svg>
        </>
      )}
      <svg
        viewBox="0 0 40 40"
        className={`relative w-full h-full transition-transform duration-500 ${
          spinning ? 'animate-[spin_5.2s_ease-in-out_infinite] scale-[0.94]' : ''
        }`}
        fill="none"
      >
        <defs>
          <linearGradient id={gradId} x1="4" y1="4" x2="36" y2="36" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#fef08a" />
            <stop offset="48%" stopColor="#f59e0b" />
            <stop offset="100%" stopColor="#ea580c" />
          </linearGradient>
          <radialGradient id={coreId} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.95" />
            <stop offset="55%" stopColor="#fef08a" stopOpacity="0.38" />
            <stop offset="100%" stopColor="#f59e0b" stopOpacity="0" />
          </radialGradient>
        </defs>
        <path
          d="M20 2C20 12.2 27.8 20 38 20C27.8 20 20 27.8 20 38C20 27.8 12.2 20 2 20C12.2 20 20 12.2 20 2Z"
          fill={`url(#${gradId})`}
        />
        <path
          d="M20 9.5C21.2 15.6 24.4 18.8 30.5 20C24.4 21.2 21.2 24.4 20 30.5C18.8 24.4 15.6 21.2 9.5 20C15.6 18.8 18.8 15.6 20 9.5Z"
          fill={`url(#${coreId})`}
        />
        <circle cx="20" cy="20" r="2.1" fill="#09090d" opacity="0.22" />
        <circle cx="20" cy="20" r="1.35" fill="#fffbeb" />
      </svg>
    </span>
  );
}
