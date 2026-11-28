import { useId } from "react";
import { cn } from "@/lib/utils";

type BrandLogoProps = {
  className?: string;
  size?: number;
};

/**
 * Bespoke luxury brushed-gold geometric apex crest emblem.
 */
export function BrandLogo({ className, size = 32 }: BrandLogoProps) {
  const uid = useId();
  const gradId = `gold-crest-${uid}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={cn("shrink-0", className)}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={gradId} x1="6" y1="4" x2="42" y2="44" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFE699" />
          <stop offset="48%" stopColor="#F2CA50" />
          <stop offset="100%" stopColor="#B88918" />
        </linearGradient>
      </defs>
      {/* Outer apex triangle wings */}
      <path
        d="M24 6L8 39H14.5L24 19.2L33.5 39H40L24 6Z"
        fill={`url(#${gradId})`}
      />
      {/* Inner geometric cross-chevrons */}
      <path
        d="M24 24.5L17.5 39H22.2L24 34.8L25.8 39H30.5L24 24.5Z"
        fill={`url(#${gradId})`}
        opacity="0.92"
      />
      {/* Precision gold diamond crown */}
      <path d="M24 12.2L26.2 15.8L24 19.4L21.8 15.8L24 12.2Z" fill="#FFF3C4" />
    </svg>
  );
}
