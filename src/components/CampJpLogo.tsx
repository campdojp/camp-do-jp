interface CampJpLogoProps {
  size?: number;
  className?: string;
  showShadow?: boolean;
}

/**
 * Emblema oficial do CAMP JP (coroa + C metálico anexado pelo organizador).
 */
export function CampJpLogo({ size = 32, className = '', showShadow = true }: CampJpLogoProps) {
  return (
    <img
      src="/favicon.png"
      alt="CAMP JP"
      width={size}
      height={size}
      draggable={false}
      data-preserve-color="true"
      style={{ width: size, height: size }}
      className={`shrink-0 rounded-[22%] object-cover border border-white/10 ${
        showShadow ? 'shadow-[0_4px_14px_rgba(0,0,0,0.45)]' : ''
      } ${className}`}
    />
  );
}
