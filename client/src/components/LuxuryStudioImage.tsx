import { memo, useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { resolveStorefrontTransparentCutoutUrl } from "@/lib/studioCutoutEngine";

interface LuxuryStudioImageProps {
  imageUrl: string;
  nicheImageUrl?: string | null;
  alt: string;
  eager?: boolean;
  isOutOfStock?: boolean;
  /** "card" for 2-col/4-col storefront cards, "hero" for ProductDetail large showcase */
  variant?: "card" | "hero";
  className?: string;
}

/**
 * Renders any storefront product inside SOLE's unified 2K Commercial Luxury Dark-Obsidian
 * Studio Stage (matching the 2048x2048 AI Studio renderer 1:1):
 * - When a clean transparent bottle cutout exists (`nicheImageUrl` PNG/WebP or `/products-cutout/*.png`),
 *   composes the razor-sharp bottle on a wet-obsidian reflective stage with feathered softbox
 *   lighting, blurred mirror reflection, and three-tier physical contact AO shadows (zero fake pedestal!).
 * - Automatically falls back cleanly to `imageUrl` if no transparent cutout exists or if loading fails.
 */
export const LuxuryStudioImage = memo(function LuxuryStudioImage({
  imageUrl,
  nicheImageUrl,
  alt,
  eager = false,
  isOutOfStock = false,
  variant = "card",
  className,
}: LuxuryStudioImageProps) {
  const cutoutUrl = resolveStorefrontTransparentCutoutUrl(imageUrl, nicheImageUrl);
  const [cutoutFailed, setCutoutFailed] = useState(false);

  useEffect(() => {
    setCutoutFailed(false);
  }, [cutoutUrl]);

  const useCutoutStage = Boolean(cutoutUrl) && !cutoutFailed;
  const isHero = variant === "hero";

  if (!useCutoutStage) {
    return (
      <div className={cn("relative h-full w-full overflow-hidden bg-[#06080c]", className)}>
        <img
          src={imageUrl}
          alt={alt}
          width={isHero ? 960 : 480}
          height={isHero ? 960 : 480}
          loading={eager ? "eager" : "lazy"}
          fetchPriority={isHero ? "high" : undefined}
          decoding="async"
          className={cn(
            "h-full w-full object-cover contrast-[1.05] saturate-[1.04] transition-transform duration-300 group-hover:scale-[1.04]",
            isOutOfStock && "opacity-55 grayscale-[35%]"
          )}
        />
        {/* Subtle luxury overhead studio sheen + dark optical corner vignette */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              "radial-gradient(ellipse 72% 42% at 50% 0%, rgba(255,236,188,0.08) 0%, transparent 72%), radial-gradient(circle at 50% 48%, transparent 56%, rgba(2,3,5,0.46) 100%)",
          }}
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 shadow-[inset_0_1px_0_rgba(255,244,214,0.12)]"
        />
      </div>
    );
  }

  return (
    <div
      className={cn(
        "relative h-full w-full overflow-hidden bg-[#040508] select-none",
        className
      )}
    >
      {/* 1. Seamless Architectural Dark-Obsidian Studio Cyclorama (Zero Hard Lines) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "radial-gradient(ellipse 84% 72% at 50% 34%, #1e222d 0%, #10131a 42%, #07090d 76%, #030406 100%)",
        }}
      />

      {/* 2. Feathered Overhead Softbox Dome + Champagne Key Back-Glow + Cool Titanium Counter-Rim */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "radial-gradient(ellipse 76% 52% at 50% 8%, rgba(255,238,198,0.14) 0%, rgba(232,194,110,0.055) 48%, transparent 80%), radial-gradient(circle 44% at 50% 48%, rgba(245,205,112,0.17) 0%, rgba(206,162,64,0.045) 55%, transparent 85%), radial-gradient(circle 42% at 86% 22%, rgba(142,174,218,0.11) 0%, transparent 72%)",
          mixBlendMode: "screen",
        }}
      />

      {/* 3. Wet Honed-Obsidian Architectural Studio Table + Subtle Champagne Floor Pool */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-[28%]"
        style={{
          background:
            "linear-gradient(180deg, rgba(14,16,22,0) 0%, rgba(15,18,24,0.86) 24%, #0a0c12 52%, #040508 100%)",
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute left-1/2 bottom-[7%] h-[16%] w-[78%] -translate-x-1/2 rounded-full"
        style={{
          background:
            "radial-gradient(ellipse 68% 60% at 50% 50%, rgba(246,212,132,0.16) 0%, rgba(200,158,72,0.05) 54%, transparent 84%)",
        }}
      />
      {/* Whisper-subtle horizon specular sheen */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-[10%] bottom-[25.5%] h-px"
        style={{
          background:
            "linear-gradient(90deg, transparent 0%, rgba(245,214,142,0.14) 32%, rgba(255,240,198,0.28) 50%, rgba(245,214,142,0.14) 68%, transparent 100%)",
        }}
      />

      {/* 4. Perspective-Blurred Wet-Obsidian Mirror Reflection Beneath the Base */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 flex h-[17%] items-start justify-center overflow-hidden opacity-35"
        style={{
          WebkitMaskImage:
            "linear-gradient(180deg, rgba(0,0,0,0.62) 0%, rgba(0,0,0,0.18) 46%, transparent 100%)",
          maskImage:
            "linear-gradient(180deg, rgba(0,0,0,0.62) 0%, rgba(0,0,0,0.18) 46%, transparent 100%)",
          filter: "blur(2.5px) brightness(0.76)",
        }}
      >
        <div className="flex h-[320%] w-[78%] -scale-y-100 items-end justify-center">
          <img
            src={cutoutUrl!}
            alt=""
            width={280}
            height={280}
            loading="lazy"
            decoding="async"
            className="block h-full w-full object-contain object-bottom"
          />
        </div>
      </div>

      {/* 5. Three-Tier Physical Contact AO Shadow Grounding the Product */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute left-1/2 bottom-[10.5%] h-[8%] w-[64%] -translate-x-1/2 rounded-full bg-black/80 blur-[8px]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute left-1/2 bottom-[12%] h-[4.5%] w-[52%] -translate-x-1/2 rounded-full bg-black/95 blur-[3.5px]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute left-1/2 bottom-[13%] h-[2.2%] w-[42%] -translate-x-1/2 rounded-full bg-black blur-[1.2px]"
      />

      {/* 6. Tack-Sharp 2K Hero Product Cutout With Subtle Studio Clarity & Hover Lift */}
      <div className="relative z-10 flex h-full w-full items-end justify-center px-[7%] pb-[13.5%] pt-[7%]">
        <img
          src={cutoutUrl!}
          alt={alt}
          width={isHero ? 960 : 520}
          height={isHero ? 960 : 520}
          loading={eager ? "eager" : "lazy"}
          fetchPriority={isHero ? "high" : undefined}
          decoding="async"
          onError={() => setCutoutFailed(true)}
          className={cn(
            "block h-full w-full object-contain object-bottom transition-transform duration-300 will-change-transform group-hover:-translate-y-1 group-hover:scale-[1.045]",
            isOutOfStock
              ? "opacity-55 [filter:grayscale(40%)_contrast(1.02)_drop-shadow(0_10px_14px_rgba(0,0,0,0.82))]"
              : "[filter:contrast(1.07)_saturate(1.06)_drop-shadow(0_14px_18px_rgba(0,0,0,0.84))_drop-shadow(0_3px_5px_rgba(0,0,0,0.92))]"
          )}
        />
      </div>

      {/* 7. Subtle 85mm Prime Optical Vignette + Luxury Top Rim Glint */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "radial-gradient(circle at 50% 46%, transparent 54%, rgba(2,3,6,0.48) 100%)",
          boxShadow: "inset 0 1px 0 rgba(255,244,214,0.12)",
        }}
      />
    </div>
  );
});
