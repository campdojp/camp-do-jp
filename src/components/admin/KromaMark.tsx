import { useId } from 'react';

/**
 * Kroma signature emblem: sculpted 4-point aperture star inspired by
 * precision editing lenses and warm golden spectrum light.
 * Extracted into its own lightweight module to prevent pulling the full
 * chat workspace into unrelated admin views.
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

  return (
    <span
      style={{ width: size, height: size }}
      className={`relative inline-flex items-center justify-center shrink-0 select-none ${className}`}
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 40 40"
        className={`w-full h-full ${spinning ? 'animate-[spin_4.5s_linear_infinite]' : ''}`}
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
            <stop offset="55%" stopColor="#fef08a" stopOpacity="0.35" />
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
        <circle cx="20" cy="20" r="2.1" fill="#09090d" opacity="0.24" />
        <circle cx="20" cy="20" r="1.35" fill="#fffbeb" />
      </svg>
    </span>
  );
}
