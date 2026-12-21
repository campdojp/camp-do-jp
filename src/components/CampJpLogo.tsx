import { useId } from 'react';

interface CampJpLogoProps {
  size?: number;
  className?: string;
  showShadow?: boolean;
}

/**
 * Emblema oficial simplificado do CAMP JP: troféu dourado limpo com profundidade
 * sutil, estrela no topo e ícone de play vazado na taça (legível até em 16px).
 */
export function CampJpLogo({ size = 32, className = '', showShadow = true }: CampJpLogoProps) {
  const uid = useId().replace(/:/g, '');
  const id = (name: string) => `cj-${uid}-${name}`;

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 128 128"
      width={size}
      height={size}
      data-preserve-color="true"
      aria-hidden="true"
      className={`shrink-0 ${showShadow ? 'drop-shadow-[0_4px_12px_rgba(250,204,21,0.28)]' : ''} ${className}`}
    >
      <defs>
        <linearGradient id={id('bg')} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#191612" />
          <stop offset="100%" stopColor="#070709" />
        </linearGradient>
        <radialGradient id={id('glow')} cx="50%" cy="44%" r="48%">
          <stop offset="0%" stopColor="#facc15" stopOpacity="0.28" />
          <stop offset="100%" stopColor="#070709" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={id('gold')} x1="0.15" y1="0" x2="0.85" y2="1">
          <stop offset="0%" stopColor="#fef08a" />
          <stop offset="48%" stopColor="#f59e0b" />
          <stop offset="100%" stopColor="#b45309" />
        </linearGradient>
        <linearGradient id={id('rim')} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#d97706" />
          <stop offset="35%" stopColor="#fef9c3" />
          <stop offset="100%" stopColor="#b45309" />
        </linearGradient>
      </defs>

      <rect x="4" y="4" width="120" height="120" rx="28" fill={`url(#${id('bg')})`} />
      <rect x="4" y="4" width="120" height="120" rx="28" fill={`url(#${id('glow')})`} />
      <rect
        x="5"
        y="5"
        width="118"
        height="118"
        rx="27"
        fill="none"
        stroke={`url(#${id('gold')})`}
        strokeWidth="3.5"
        strokeOpacity="0.85"
      />

      <path
        d="M64 13 L67.2 20.8 L75 24 L67.2 27.2 L64 35 L60.8 27.2 L53 24 L60.8 20.8 Z"
        fill="#fef08a"
      />

      <path
        d="M36 44 C19 44, 19 68, 40 69"
        fill="none"
        stroke={`url(#${id('gold')})`}
        strokeWidth="8.5"
        strokeLinecap="round"
      />
      <path
        d="M92 44 C109 44, 109 68, 88 69"
        fill="none"
        stroke={`url(#${id('gold')})`}
        strokeWidth="8.5"
        strokeLinecap="round"
      />

      <rect x="57" y="80" width="14" height="17" rx="3" fill={`url(#${id('gold')})`} />
      <rect x="40" y="95" width="48" height="12" rx="5" fill={`url(#${id('gold')})`} />
      <rect x="48" y="99.5" width="32" height="3.2" rx="1.6" fill="#451a03" fillOpacity="0.45" />

      <path
        d="M35 39 H93 L89 60 C86.5 76, 76.8 85, 64 85 C51.2 85, 41.5 76, 39 60 Z"
        fill={`url(#${id('gold')})`}
      />
      <path
        d="M43 44 H51 L49.5 60 C49 67.5, 51 74, 55.5 78.5 C46.8 75.5, 42.8 68, 42 60 Z"
        fill="#fef9c3"
        fillOpacity="0.38"
      />

      <rect x="31" y="34.5" width="66" height="8" rx="4" fill={`url(#${id('rim')})`} />

      <path d="M56.5 49 L75 59.5 L56.5 70 Z" fill="#181006" />
    </svg>
  );
}
