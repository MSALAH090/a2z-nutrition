import { useId } from "react";
import { cn } from "@/lib/utils";

type BrandLogoProps = {
  className?: string;
  size?: number;
};

/**
 * Bespoke luxury brushed-gold geometric A2Z monogram emblem.
 * Architectural chamfered obsidian-gold hex crest framing an interlocking A-2-Z crest mark.
 */
export function BrandLogo({ className, size = 32 }: BrandLogoProps) {
  const uid = useId();
  const goldGrad = `a2z-gold-${uid}`;
  const shineGrad = `a2z-shine-${uid}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={cn("shrink-0", className)}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={goldGrad} x1="6" y1="4" x2="58" y2="60" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFF2B8" />
          <stop offset="42%" stopColor="#F2CA50" />
          <stop offset="78%" stopColor="#D49E2A" />
          <stop offset="100%" stopColor="#9A6D10" />
        </linearGradient>
        <linearGradient id={shineGrad} x1="16" y1="8" x2="48" y2="56" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.95" />
          <stop offset="50%" stopColor="#F8D878" stopOpacity="0.9" />
          <stop offset="100%" stopColor="#C48F1D" stopOpacity="0.95" />
        </linearGradient>
      </defs>

      {/* Outer chamfered luxury crest frame */}
      <path
        d="M32 3L56 15.5V48.5L32 61L8 48.5V15.5L32 3Z"
        stroke={`url(#${goldGrad})`}
        strokeWidth="2.4"
        fill="#0B0C10"
      />
      <path
        d="M32 7.2L52 17.6V46.4L32 56.8L12 46.4V17.6L32 7.2Z"
        stroke={`url(#${goldGrad})`}
        strokeWidth="0.9"
        strokeOpacity="0.45"
        fill="none"
      />

      {/* Precision top crown diamond */}
      <path d="M32 10.5L35 14L32 17.5L29 14L32 10.5Z" fill="#FFF3C4" />

      {/* Architectural A2Z signature monogram */}
      {/* Sculpted A (left wing) */}
      <path
        d="M14.5 42L21.5 23H25.2L29.6 42H26L25 37.2H19.4L17.9 42H14.5ZM20.5 34H24.3L22.8 27.2L20.5 34Z"
        fill={`url(#${goldGrad})`}
      />
      {/* Sculpted metallic 2 (center kinetic bridge) */}
      <path
        d="M27.6 26.8C28.4 23.9 30.8 22.3 33.9 22.3C37.5 22.3 39.8 24.3 39.8 27.3C39.8 29.8 38.4 31.6 35.1 34.2L31.4 37.1H39.8V40.5H26.9V37.6L32.8 32.8C35.2 30.9 36.1 29.6 36.1 27.8C36.1 26.2 35.1 25.3 33.5 25.3C31.9 25.3 30.9 26.2 30.4 27.7L27.6 26.8Z"
        fill={`url(#${shineGrad})`}
      />
      {/* Sculpted Z (right wing) */}
      <path
        d="M40.8 23H50.8V26L44.6 38.6H51V42H40.2V39L46.5 26.4H40.8V23Z"
        fill={`url(#${goldGrad})`}
      />

      {/* Bottom hairline gold accent bar */}
      <path d="M22 47.5H42" stroke={`url(#${goldGrad})`} strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

type BrandWordmarkProps = {
  storeName?: string;
  size?: "sm" | "md" | "lg";
  className?: string;
  showTagline?: boolean;
};

/**
 * Signature luxury A2Z typographic lockup with Cinzel/Syne metallic gold finish.
 * Renders the iconic sculpted "A 2 Z" treatment whenever the store name is A2Z,
 * and gracefully renders any custom store name in the same luxury display font.
 */
export function BrandWordmark({
  storeName = "A2Z",
  size = "md",
  className,
  showTagline = false,
}: BrandWordmarkProps) {
  const clean = (storeName || "A2Z").trim();
  const isA2Z = /^a2z(?:\s+nutrition)?$/i.test(clean);

  const sizeClass =
    size === "lg"
      ? "text-2xl sm:text-3xl"
      : size === "sm"
        ? "text-base"
        : "text-lg sm:text-xl";

  return (
    <div className={cn("flex flex-col min-w-0", className)}>
      {isA2Z ? (
        <span
          dir="ltr"
          className={cn(
            "a2z-wordmark inline-flex items-baseline gap-0.5 leading-none select-none",
            sizeClass
          )}
        >
          <span className="a2z-letter">A</span>
          <span className="a2z-num">2</span>
          <span className="a2z-letter">Z</span>
          <span className="font-sans ml-1.5 text-[10px] sm:text-[11px] font-extrabold tracking-[0.2em] text-primary uppercase self-center">
            ELITE
          </span>
        </span>
      ) : (
        <span
          className={cn(
            "a2z-wordmark gold-text font-extrabold tracking-wide leading-tight truncate",
            sizeClass
          )}
        >
          {clean}
        </span>
      )}
      {showTagline && (
        <span className="text-[10px] sm:text-[11px] font-medium text-muted-foreground leading-tight truncate mt-0.5">
          بوتيك المكملات الفاخرة
        </span>
      )}
    </div>
  );
}
