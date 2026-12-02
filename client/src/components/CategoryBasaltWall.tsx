import { useState, useEffect, useMemo, useRef, useCallback, memo } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  ArrowLeft,
  ArrowUpLeft,
  Check,
  ChevronLeft,
  ChevronRight,
  Heart,
  Home,
  LayoutGrid,
  Plus,
  SlidersHorizontal,
  Sparkles,
  X,
} from "lucide-react";
import { Link, useLocation } from "wouter";
import { cn } from "@/lib/utils";
import { trpc } from "@/lib/trpc";
import { useCart } from "@/contexts/CartContext";
import { useFavorites } from "@/contexts/FavoritesContext";
import { formatEgp, type ProductCardItem } from "@/components/ProductCard";
import { decodeImageImmediately } from "@/lib/instantNavigation";
import {
  getCachedBasaltRuntimeVisual,
  prepareBasaltRuntimeVisual,
  resolvePrebuiltProductCutoutUrl,
  type BasaltRuntimeVisual,
} from "@/lib/studioCutoutEngine";
import {
  formatPackWithFlavor,
  getFlavorStock,
  pickFirstInStockFlavor,
} from "@shared/packPricing";
import {
  extractServingsLabel,
  findServingVariants,
} from "@shared/servingVariants";

export type BasaltWallProduct = ProductCardItem & {
  description: string;
  galleryImages?: string[];
  nicheImageUrl?: string | null;
};

interface CollectionTheme {
  code: string;
  enPrefix: string;
  enItalic: string;
  enSuffix: string;
  arTitle: string;
  arSubtitle: string;
  accentHex: string;
}

const COLLECTION_THEMES: Record<string, CollectionTheme> = {
  كرياتين: {
    code: "SPORTS NUTRITION · COLLECTION N°1",
    enPrefix: "The",
    enItalic: "power",
    enSuffix: "collection",
    arTitle: "مجموعة الكرياتين والقوة النقية",
    arSubtitle: "تركيبات مونوهيدرات وHCL نقية لقوة انفجارية قصوى.",
    accentHex: "#eed2b5",
  },
  بروتين: {
    code: "SPORTS NUTRITION · COLLECTION N°2",
    enPrefix: "The",
    enItalic: "protein",
    enSuffix: "collection",
    arTitle: "مجموعة البروتين والضخامة النخبوية",
    arSubtitle: "أنقى عزلات الواي أيزوليت لبناء عضلي صافي واستشفاء متكامل.",
    accentHex: "#eed2b5",
  },
  "ماس جينر": {
    code: "SPORTS NUTRITION · COLLECTION N°3",
    enPrefix: "The",
    enItalic: "mass",
    enSuffix: "collection",
    arTitle: "مجموعة الماس جينر والضخامة القصوى",
    arSubtitle: "أقوى تركيبات زيادة الوزن والسعرات والضخامة العضلية السريعة.",
    accentHex: "#f5b882",
  },
  "بري وورك أوت وسيترولين": {
    code: "SPORTS NUTRITION · COLLECTION N°3",
    enPrefix: "The",
    enItalic: "night",
    enSuffix: "collection",
    arTitle: "مجموعة الطاقة والتركيز الفائق",
    arSubtitle: "تركيز ذهني حاد، ضخ دم استثنائي، وطاقة متقدة طوال التمرين.",
    accentHex: "#eed2b5",
  },
  "أحماض أمينية واستشفاء": {
    code: "SPORTS NUTRITION · COLLECTION N°4",
    enPrefix: "The",
    enItalic: "recovery",
    enSuffix: "collection",
    arTitle: "مجموعة الأحماض والاستشفاء العضلي",
    arSubtitle: "ترطيب خلوي عميق وتجديد للألياف العضلية بعد أقسى التمارين.",
    accentHex: "#eed2b5",
  },
  "حوارق دهون وطاقة": {
    code: "SPORTS NUTRITION · COLLECTION N°5",
    enPrefix: "The",
    enItalic: "sculpt",
    enSuffix: "collection",
    arTitle: "مجموعة التنشيف والطاقة النظيفة",
    arSubtitle: "تركيبات حرارية متطورة لنحت التفاصيل العضلية بأعلى كفاءة.",
    accentHex: "#eed2b5",
  },
  فيتامينات: {
    code: "SPORTS NUTRITION · COLLECTION N°6",
    enPrefix: "The",
    enItalic: "vitality",
    enSuffix: "collection",
    arTitle: "مجموعة الفيتامينات والمناعة اليومية",
    arSubtitle: "عناصر دقيقة أساسية لدعم المناعة، المفاصل، والنشاط الحيوي.",
    accentHex: "#eed2b5",
  },
  "صحة وعافية": {
    code: "SPORTS NUTRITION · COLLECTION N°7",
    enPrefix: "The",
    enItalic: "longevity",
    enSuffix: "collection",
    arTitle: "مجموعة التوازن والصحة الشاملة",
    arSubtitle: "أوميجا نقية، أشواجندا، ومغنيسيوم لنوم عميق وتوازن مثالي.",
    accentHex: "#eed2b5",
  },
  "إكسسوارات الجيم": {
    code: "SPORTS NUTRITION · COLLECTION N°8",
    enPrefix: "The",
    enItalic: "armoury",
    enSuffix: "collection",
    arTitle: "مجموعة معدات الجيم الاحترافية",
    arSubtitle: "أحزمة جلد طبيعي وشدادات مصممة لتحمل أقصى الأوزان.",
    accentHex: "#eed2b5",
  },
};

const DEFAULT_THEME: CollectionTheme = {
  code: "SPORTS NUTRITION · COLLECTION N°1",
  enPrefix: "The",
  enItalic: "power",
  enSuffix: "collection",
  arTitle: "المعرض الكامل لبوتيك SOLE",
  arSubtitle: "مكملات غذائية أصلية ومعدات احترافية منتقاة بعناية.",
  accentHex: "#eed2b5",
};

const PORTRAIT_WALL_SRC = "/textures/basalt-empty-wall.jpg";
const DESKTOP_WALL_SRC = "/textures/basalt-empty-wall-desktop.jpg";
const PORTRAIT_WALL_W = 768;
const PORTRAIT_WALL_H = 1376;
const DESKTOP_WALL_W = 1376;
const DESKTOP_WALL_H = 768;
const ZOOM_CARD_ASPECT = 0.66; // W / H of close-up zoomed niche card

interface PhotoNicheSlot {
  id: number;
  /** Exact niche hotspot left/top/width/height (% of wall image), centered strictly on the ceiling spotlight axis */
  leftPct: number;
  topPct: number;
  widthPct: number;
  heightPct: number;
  /** Bottom inset (% of slot height) so every bottle sits flush on the carved stone shelf ledge */
  shelfInsetPct: number;
  /** Fixed uniform product box inside the slot (% of slot W/H) so ALL 5 bottles match the exact same visual height! */
  uniformWidthPct: number;
  uniformHeightPct: number;
  tintRgb: string;
  /** Scale multiplier of the full wall inside the 0.66-aspect zoom card */
  zoomScale: number;
}

/**
 * PORTRAIT (Mobile / Vertical, 768x1376) — 2-over-3 carved basalt niches.
 * Every slot is centered strictly on its ceiling spotlight lamp X (`34.68%, 64.84%, 19.90%, 49.97%, 79.56%`)
 * with bold, close-up uniform jar sizing so labels read effortlessly right from the wall!
 */
const PORTRAIT_NICHE_SLOTS: readonly PhotoNicheSlot[] = [
  // 0: Top-Left (Warm Amber Spotlight, center = 34.68%)
  {
    id: 0,
    leftPct: 25.28,
    topPct: 17.5,
    widthPct: 18.8,
    heightPct: 28.0,
    shelfInsetPct: 2.4,
    uniformWidthPct: 93.5,
    uniformHeightPct: 60.5,
    tintRgb: "255, 206, 128",
    zoomScale: 3.15,
  },
  // 1: Top-Right (Cool Ice Silver Spotlight, center = 64.84%)
  {
    id: 1,
    leftPct: 55.44,
    topPct: 17.5,
    widthPct: 18.8,
    heightPct: 28.0,
    shelfInsetPct: 2.4,
    uniformWidthPct: 93.5,
    uniformHeightPct: 60.5,
    tintRgb: "212, 224, 255",
    zoomScale: 3.15,
  },
  // 2: Bottom-Left (Crisp Mineral White Spotlight, center = 19.90%)
  {
    id: 2,
    leftPct: 10.5,
    topPct: 48.2,
    widthPct: 18.8,
    heightPct: 25.0,
    shelfInsetPct: 3.0,
    uniformWidthPct: 93.5,
    uniformHeightPct: 65.5,
    tintRgb: "238, 242, 248",
    zoomScale: 3.45,
  },
  // 3: Bottom-Center (Warm Champagne Gold Spotlight, center = 49.97%)
  {
    id: 3,
    leftPct: 40.57,
    topPct: 48.2,
    widthPct: 18.8,
    heightPct: 25.0,
    shelfInsetPct: 3.0,
    uniformWidthPct: 93.5,
    uniformHeightPct: 65.5,
    tintRgb: "248, 218, 154",
    zoomScale: 3.45,
  },
  // 4: Bottom-Right (Soft Dusty Rose Spotlight, center = 79.56%)
  {
    id: 4,
    leftPct: 70.16,
    topPct: 48.2,
    widthPct: 18.8,
    heightPct: 25.0,
    shelfInsetPct: 3.0,
    uniformWidthPct: 93.5,
    uniformHeightPct: 65.5,
    tintRgb: "242, 186, 204",
    zoomScale: 3.45,
  },
] as const;

/**
 * DESKTOP (Full-Screen Widescreen 16:9, 1376x768) — 5 equal-size niches in one grand museum row.
 * Every slot is centered strictly on its overhead spotlight axis (`16.20%, 33.10%, 50.00%, 67.10%, 84.20%`)
 * with bold, close-up framing so every jar label is crisp & immediately legible!
 */
const DESKTOP_NICHE_SLOTS: readonly PhotoNicheSlot[] = [
  // 0: Far-Left (Warm Golden Amber, center = 16.20%)
  {
    id: 0,
    leftPct: 10.6,
    topPct: 24.4,
    widthPct: 11.2,
    heightPct: 44.0,
    shelfInsetPct: 2.6,
    uniformWidthPct: 90.0,
    uniformHeightPct: 64.0,
    tintRgb: "255, 206, 128",
    zoomScale: 6.0,
  },
  // 1: Mid-Left (Cool Ice Silver, center = 33.10%)
  {
    id: 1,
    leftPct: 27.5,
    topPct: 24.4,
    widthPct: 11.2,
    heightPct: 44.0,
    shelfInsetPct: 2.6,
    uniformWidthPct: 90.0,
    uniformHeightPct: 64.0,
    tintRgb: "212, 224, 255",
    zoomScale: 6.0,
  },
  // 2: Dead-Center (Crisp Mineral White, center = 50.00%)
  {
    id: 2,
    leftPct: 44.4,
    topPct: 24.4,
    widthPct: 11.2,
    heightPct: 44.0,
    shelfInsetPct: 2.6,
    uniformWidthPct: 90.0,
    uniformHeightPct: 64.0,
    tintRgb: "238, 242, 248",
    zoomScale: 6.0,
  },
  // 3: Mid-Right (Warm Champagne Gold, center = 67.10%)
  {
    id: 3,
    leftPct: 61.5,
    topPct: 24.4,
    widthPct: 11.2,
    heightPct: 44.0,
    shelfInsetPct: 2.6,
    uniformWidthPct: 90.0,
    uniformHeightPct: 64.0,
    tintRgb: "248, 218, 154",
    zoomScale: 6.0,
  },
  // 4: Far-Right (Soft Dusty Rose, center = 84.20%)
  {
    id: 4,
    leftPct: 78.6,
    topPct: 24.4,
    widthPct: 11.2,
    heightPct: 44.0,
    shelfInsetPct: 2.6,
    uniformWidthPct: 90.0,
    uniformHeightPct: 64.0,
    tintRgb: "242, 186, 204",
    zoomScale: 6.0,
  },
] as const;

const DESKTOP_WALL_MQ = "(min-width: 768px)";

function useIsDesktopWall(): boolean {
  const [isDesktop, setIsDesktop] = useState<boolean>(() =>
    typeof window !== "undefined" ? window.matchMedia(DESKTOP_WALL_MQ).matches : false
  );

  useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia(DESKTOP_WALL_MQ);
    const update = () => setIsDesktop(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);

  return isDesktop;
}

/** Maps 1..5 products on the active wall page to balanced symmetrical niches */
function pickSlotIndicesForCount(count: number, isDesktop: boolean): number[] {
  if (count <= 0) return [];
  if (isDesktop) {
    if (count === 1) return [2];
    if (count === 2) return [1, 3];
    if (count === 3) return [1, 2, 3];
    if (count === 4) return [0, 1, 3, 4];
    return [0, 1, 2, 3, 4];
  }
  if (count === 1) return [3];
  if (count === 2) return [0, 1];
  if (count === 3) return [2, 3, 4];
  if (count === 4) return [0, 1, 2, 4];
  return [0, 1, 2, 3, 4];
}

function getSlotIndexForGlobalIndex(
  globalIdx: number,
  totalCount: number,
  isDesktop: boolean
): number {
  const pageStart = Math.floor(globalIdx / 5) * 5;
  const countOnPage = Math.min(5, Math.max(1, totalCount - pageStart));
  const localIdx = globalIdx - pageStart;
  const mapping = pickSlotIndicesForCount(countOnPage, isDesktop);
  return mapping[localIdx] ?? localIdx % 5;
}

function resolveTheme(selectedCategories: string[]): CollectionTheme {
  if (selectedCategories.length === 1 && COLLECTION_THEMES[selectedCategories[0]]) {
    return COLLECTION_THEMES[selectedCategories[0]];
  }
  if (selectedCategories.length > 1) {
    const first = selectedCategories.find((c) => COLLECTION_THEMES[c]);
    if (first) {
      return {
        ...COLLECTION_THEMES[first],
        arTitle: selectedCategories.join(" • "),
      };
    }
  }
  return DEFAULT_THEME;
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function hasArabicScript(text: string): boolean {
  return /[\u0600-\u06FF]/.test(text);
}

function renderEditorialProductName(name: string) {
  const trimmed = name.trim();
  if (!trimmed || hasArabicScript(trimmed)) {
    return <span>{trimmed}</span>;
  }
  const words = trimmed.split(/\s+/);
  if (words.length === 1) {
    return <em className="italic font-normal text-[var(--basalt-accent)]">{words[0]}</em>;
  }
  const last = words[words.length - 1];
  const leading = words.slice(0, -1).join(" ");
  return (
    <>
      <span className="font-normal">{leading} </span>
      <em className="italic font-normal text-[var(--basalt-accent)]">{last}</em>
    </>
  );
}

/**
 * Resolves the cleanest transparent bottle source for a product on the photographic rock wall:
 * 1) Admin AI-generated or uploaded transparent PNG/WebP cutout (`nicheImageUrl`) -> highest priority (0ms!)
 * 2) Built-in catalog prebuilt pedestal-free PNG cutout (`/products-cutout/<stem>.png`) -> 0ms!
 * 3) Main `imageUrl` (runtime cutout extractor automatically handles transparent/white/solid backgrounds)
 */
function resolveWallProductSource(product: BasaltWallProduct): {
  src: string;
  isDirectTransparentCutout: boolean;
} {
  const niche = product.nicheImageUrl?.trim() || "";
  const cleanNiche = niche.split("?")[0]?.split("#")[0] || "";
  const nicheIsTransparentFormat =
    niche.startsWith("data:image/png") ||
    niche.startsWith("data:image/webp") ||
    cleanNiche.toLowerCase().endsWith(".png") ||
    cleanNiche.toLowerCase().endsWith(".webp");

  if (niche && nicheIsTransparentFormat) {
    return { src: niche, isDirectTransparentCutout: true };
  }

  const prebuilt = resolvePrebuiltProductCutoutUrl(product.imageUrl);
  if (prebuilt) {
    return { src: prebuilt, isDirectTransparentCutout: true };
  }

  return { src: product.imageUrl, isDirectTransparentCutout: false };
}

/**
 * Resolves any product image into a museum-relit, pedestal-free transparent PNG cutout
 * color-harmonized to the exact basalt niche spotlight tint (`tintRgb`):
 * - Frame 0: renders synchronously from cache (or direct PNG cutout immediately -> zero flicker!)
 * - Within ~8ms: upgrades to the pixel-exact cylindrical chiaroscuro + adaptive exposure museum PNG
 */
function useBasaltRuntimeVisual(
  product: BasaltWallProduct,
  tintRgb: string
): BasaltRuntimeVisual {
  const resolvedSource = resolveWallProductSource(product);
  const [visual, setVisual] = useState<BasaltRuntimeVisual>(() => {
    const syncCached = getCachedBasaltRuntimeVisual(resolvedSource.src, tintRgb);
    if (syncCached) return syncCached;
    if (resolvedSource.isDirectTransparentCutout) {
      return { mode: "cutout", src: resolvedSource.src, aspectRatio: 0.78 };
    }
    return { mode: "staged", src: resolvedSource.src, aspectRatio: 1 };
  });

  useEffect(() => {
    const next = resolveWallProductSource(product);
    if (!next.src) {
      setVisual({ mode: "staged", src: "", aspectRatio: 1 });
      return;
    }
    const syncCached = getCachedBasaltRuntimeVisual(next.src, tintRgb);
    if (syncCached) {
      setVisual(syncCached);
      return;
    }
    let cancelled = false;
    setVisual(
      next.isDirectTransparentCutout
        ? { mode: "cutout", src: next.src, aspectRatio: 0.78 }
        : { mode: "staged", src: next.src, aspectRatio: 1 }
    );
    void prepareBasaltRuntimeVisual(next.src, tintRgb).then((resolved) => {
      if (!cancelled) setVisual(resolved);
    });
    return () => {
      cancelled = true;
    };
  }, [product.imageUrl, product.nicheImageUrl, tintRgb]);

  return visual;
}

interface ZoomOrigin {
  dx: number;
  dy: number;
  scale: number;
}

const SILK_EASE = [0.22, 1, 0.36, 1] as const;

/* ============================================================================
 * PRODUCT INSIDE CARVED PHOTOGRAPHIC NICHE LAYER
 * Shared between the full 5-niche photographic wall AND the zoomed close-up
 * card so every product sits on the exact same pixel of the carved rock shelf!
 * ============================================================================ */
interface NicheProductContentProps {
  product: BasaltWallProduct;
  slot: PhotoNicheSlot;
  isCloseUp?: boolean;
  isOos?: boolean;
}

const NicheProductContent = memo(function NicheProductContent({
  product,
  slot,
  isCloseUp = false,
  isOos = false,
}: NicheProductContentProps) {
  const runtimeVisual = useBasaltRuntimeVisual(product, slot.tintRgb);
  const isWideLandscape = runtimeVisual.aspectRatio > 1.25;

  return (
    <div className="pointer-events-none relative h-full w-full overflow-clip">
      {runtimeVisual.mode === "cutout" ? (
        <>
          {/* 1A) Subtle Honed-Basalt Shelf Light Pool & Mirror Reflection Beneath the Base */}
          <div
            aria-hidden="true"
            style={{
              bottom: `${Math.max(0.4, slot.shelfInsetPct - 1.4)}%`,
              background: `radial-gradient(ellipse 66% 100% at 50% 50%, rgba(${slot.tintRgb}, 0.24) 0%, rgba(${slot.tintRgb}, 0.06) 54%, transparent 82%)`,
            }}
            className="absolute left-1/2 h-[3.6%] w-[76%] -translate-x-1/2 rounded-full blur-[3px]"
          />
          <div
            aria-hidden="true"
            style={{
              bottom: "0%",
              height: `${Math.max(4.8, slot.shelfInsetPct + 2.8)}%`,
            }}
            className="basalt-shelf-reflection absolute inset-x-0 flex items-start justify-center overflow-clip opacity-35"
          >
            <div
              style={{
                width: `${slot.uniformWidthPct}%`,
                height: "240%",
              }}
              className="flex items-end justify-center -scale-y-100"
            >
              <img
                src={runtimeVisual.src}
                alt=""
                width={320}
                height={320}
                loading="eager"
                fetchPriority="low"
                decoding="async"
                className="block h-full w-full object-contain object-bottom"
              />
            </div>
          </div>

          {/* 1B) Three-Tier Architectural Contact AO Shadow (Ambient Pool + Footprint + Pitch-Black Seal) */}
          <div
            aria-hidden="true"
            style={{ bottom: `${Math.max(0.5, slot.shelfInsetPct - 1.5)}%` }}
            className="absolute left-1/2 h-[6.2%] w-[82%] -translate-x-1/2 rounded-full bg-black/80 blur-[7px]"
          />
          <div
            aria-hidden="true"
            style={{ bottom: `${Math.max(0.8, slot.shelfInsetPct - 0.8)}%` }}
            className="absolute left-1/2 h-[3.4%] w-[68%] -translate-x-1/2 rounded-full bg-black/92 blur-[3px]"
          />
          <div
            aria-hidden="true"
            style={{ bottom: `${Math.max(1.0, slot.shelfInsetPct - 0.35)}%` }}
            className="absolute left-1/2 h-[1.6%] w-[56%] -translate-x-1/2 rounded-full bg-black blur-[1px]"
          />

          {/* 2) Deep Back-Wall Cast Shadow Projected Behind the Bottle Onto Rough Carved Basalt */}
          <div
            aria-hidden="true"
            style={{ paddingBottom: `${slot.shelfInsetPct + 0.4}%` }}
            className="absolute inset-0 flex items-end justify-center"
          >
            <div
              style={{
                width: `${slot.uniformWidthPct}%`,
                height: `${slot.uniformHeightPct}%`,
              }}
              className="flex items-end justify-center"
            >
              <img
                src={runtimeVisual.src}
                alt=""
                width={640}
                height={640}
                loading="eager"
                fetchPriority="low"
                decoding="async"
                className="basalt-product-depth-shadow block h-full w-full object-contain object-bottom"
              />
            </div>
          </div>

          {/* 3) Museum-Relit Uniform-Scale Product Seated With Poised Breathing Room Inside Alcove */}
          <div
            style={{ paddingBottom: `${slot.shelfInsetPct}%` }}
            className="absolute inset-0 flex items-end justify-center"
          >
            <div
              style={{
                width: `${slot.uniformWidthPct}%`,
                height: `${slot.uniformHeightPct}%`,
              }}
              className="flex items-end justify-center"
            >
              <img
                src={runtimeVisual.src}
                alt={product.name}
                width={640}
                height={640}
                loading="eager"
                fetchPriority="high"
                decoding="sync"
                className={cn(
                  "basalt-product-cutout-img relative block h-full w-full object-contain object-bottom",
                  isOos && "opacity-45 grayscale-[45%]"
                )}
              />
            </div>
          </div>

          {/* 4) Recessed Stone Side-Wall & Floor-Ledge Ambient Vignette Wrapping Over Edges */}
          <div
            aria-hidden="true"
            style={{
              background:
                "linear-gradient(90deg, rgba(2,3,5,0.62) 0%, rgba(2,3,5,0.16) 13%, transparent 24%, transparent 76%, rgba(2,3,5,0.16) 87%, rgba(2,3,5,0.62) 100%), linear-gradient(180deg, transparent 74%, rgba(2,3,5,0.28) 92%, rgba(2,3,5,0.62) 100%)",
            }}
            className="pointer-events-none absolute inset-0"
          />
        </>
      ) : (
        /* Graceful Optical-Feather Fallback for Opaque / Pedestal Studio URLs — zooms onto the jar itself */
        <div
          style={{ paddingBottom: `${slot.shelfInsetPct}%` }}
          className="absolute inset-0 flex items-end justify-center px-[2%]"
        >
          <div className="basalt-staged-mask relative aspect-square w-[98%] max-h-[70%] overflow-clip">
            <img
              src={runtimeVisual.src}
              alt={product.name}
              width={640}
              height={640}
              loading="eager"
              fetchPriority={isCloseUp ? "high" : undefined}
              decoding="async"
              className={cn(
                "basalt-product-cutout-img block h-full w-full object-cover",
                isWideLandscape ? "scale-[1.36] object-center" : "scale-[1.32] object-[center_42%]",
                isOos && "opacity-45 grayscale-[45%]"
              )}
            />
          </div>
        </div>
      )}

      {/* 5) Foreground Volumetric Overhead Pin-Spotlight Haze Wrapping Gently Over the Cap & Shoulders */}
      <div
        aria-hidden="true"
        style={{
          background: `radial-gradient(ellipse 62% 48% at 50% 8%, rgba(${slot.tintRgb}, 0.24) 0%, rgba(${slot.tintRgb}, 0.08) 46%, transparent 80%), radial-gradient(ellipse 68% 32% at 50% 52%, rgba(${slot.tintRgb}, 0.14) 0%, rgba(${slot.tintRgb}, 0.03) 56%, transparent 84%)`,
          mixBlendMode: "screen",
        }}
        className="pointer-events-none absolute inset-0"
      />
    </div>
  );
});

/* ============================================================================
 * PHOTOGRAPHIC ZOOMED NICHE CARD
 * Renders the EXACT zoomed crop of `/textures/basalt-empty-wall.jpg` around
 * the clicked niche, with the razor-sharp product cutout at the identical
 * slot coordinates so zero alignment drift can ever occur!
 * ============================================================================ */
interface PhotographicZoomCardProps {
  product: BasaltWallProduct;
  slot: PhotoNicheSlot;
  isDesktopWall: boolean;
  isOos: boolean;
}

const PhotographicZoomCard = memo(function PhotographicZoomCard({
  product,
  slot,
  isDesktopWall,
  isOos,
}: PhotographicZoomCardProps) {
  const wallSrc = isDesktopWall ? DESKTOP_WALL_SRC : PORTRAIT_WALL_SRC;
  const wallW = isDesktopWall ? DESKTOP_WALL_W : PORTRAIT_WALL_W;
  const wallH = isDesktopWall ? DESKTOP_WALL_H : PORTRAIT_WALL_H;
  const wallAspectInv = wallH / wallW;

  const S = slot.zoomScale;
  const cx = (slot.leftPct + slot.widthPct * 0.5) / 100;
  const cy = (slot.topPct + slot.heightPct * 0.5) / 100;
  const wallHeightInCardPct = S * wallAspectInv * ZOOM_CARD_ASPECT * 100;
  const innerLeftPct = 50 - cx * S * 100;
  const innerTopPct = 50 - cy * wallHeightInCardPct;

  return (
    <div
      style={{ aspectRatio: `${ZOOM_CARD_ASPECT}` }}
      className="relative h-full max-h-full w-auto max-w-full overflow-clip rounded-[14px] border border-white/[0.12] bg-[#08090c] shadow-[0_28px_72px_rgba(0,0,0,0.82)]"
    >
      {/* Mathematically-Locked Zoomed Photographic Wall + Exact Product Slot */}
      <div
        style={{
          width: `${S * 100}%`,
          aspectRatio: `${wallW} / ${wallH}`,
          left: `${innerLeftPct}%`,
          top: `${innerTopPct}%`,
        }}
        className="pointer-events-none absolute"
      >
        <img
          src={wallSrc}
          alt=""
          width={wallW}
          height={wallH}
          loading="eager"
          decoding="async"
          className="block h-full w-full select-none"
        />

        <div
          style={{
            left: `${slot.leftPct}%`,
            top: `${slot.topPct}%`,
            width: `${slot.widthPct}%`,
            height: `${slot.heightPct}%`,
          }}
          className="absolute"
        >
          <NicheProductContent product={product} slot={slot} isCloseUp isOos={isOos} />
        </div>
      </div>

      {/* Subtle Gallery Frame Edge Glint */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-[14px] shadow-[inset_0_1px_0_rgba(255,255,255,0.14),inset_0_-24px_38px_rgba(0,0,0,0.42)]"
      />
    </div>
  );
});

interface CategoryBasaltWallProps {
  products: BasaltWallProduct[];
  isLoading: boolean;
  categories: string[];
  selectedCategories: string[];
  onSelectCategory: (cat: string | null) => void;
  onSwitchToGrid: () => void;
  onOpenFilters: () => void;
  isFilterOpen?: boolean;
  activeFiltersCount: number;
  totalCatalogCount: number;
  onResetFilters: () => void;
}

export function CategoryBasaltWall({
  products,
  isLoading,
  categories,
  selectedCategories,
  onSelectCategory,
  onSwitchToGrid,
  onOpenFilters,
  isFilterOpen = false,
  activeFiltersCount,
  totalCatalogCount,
  onResetFilters,
}: CategoryBasaltWallProps) {
  const prefersReducedMotion = useReducedMotion();
  const isDesktopWall = useIsDesktopWall();
  const [, setLocation] = useLocation();
  const utils = trpc.useUtils();
  const { addItem, isAdding, count: cartCount, openCart, isOpen: isCartOpen } = useCart();
  const { isFavorite, toggleFavorite } = useFavorites();

  const [wallPage, setWallPage] = useState(0);
  const [focusedIndex, setFocusedIndex] = useState<number | null>(null);
  const [zoomOrigin, setZoomOrigin] = useState<ZoomOrigin | null>(null);
  const [slideDir, setSlideDir] = useState<number>(0);
  const [collectionPanelOpen, setCollectionPanelOpen] = useState(false);
  const [selectedFlavor, setSelectedFlavor] = useState("");
  const [justAddedId, setJustAddedId] = useState<number | null>(null);
  const [isHoldingWall, setIsHoldingWall] = useState(false);

  const stageRef = useRef<HTMLDivElement>(null);
  const nicheRefs = useRef<Map<number, HTMLButtonElement>>(new Map());
  const focusedHeadingRef = useRef<HTMLHeadingElement>(null);
  const wallHeadingRef = useRef<HTMLHeadingElement>(null);
  const panelHeadingRef = useRef<HTMLHeadingElement>(null);
  const lastFocusedIdRef = useRef<number | null>(null);
  const swipeStartRef = useRef<{ x: number; y: number; t: number } | null>(null);
  const holdTimerRef = useRef<number | null>(null);

  const activeSlots = isDesktopWall ? DESKTOP_NICHE_SLOTS : PORTRAIT_NICHE_SLOTS;
  const activeWallSrc = isDesktopWall ? DESKTOP_WALL_SRC : PORTRAIT_WALL_SRC;
  const activeWallW = isDesktopWall ? DESKTOP_WALL_W : PORTRAIT_WALL_W;
  const activeWallH = isDesktopWall ? DESKTOP_WALL_H : PORTRAIT_WALL_H;

  const theme = useMemo(() => resolveTheme(selectedCategories), [selectedCategories]);
  const totalPages = Math.max(1, Math.ceil(products.length / 5));
  const safePage = Math.min(wallPage, totalPages - 1);

  const pageItems = useMemo(() => {
    const start = safePage * 5;
    const slice = products.slice(start, start + 5);
    const slotIndices = pickSlotIndicesForCount(slice.length, isDesktopWall);
    return slice.map((product, localIdx) => ({
      product,
      globalIdx: start + localIdx,
      slotIdx: slotIndices[localIdx] ?? localIdx,
      slot: activeSlots[slotIndices[localIdx] ?? localIdx],
    }));
  }, [products, safePage, isDesktopWall, activeSlots]);

  const registerRef = useCallback((id: number, el: HTMLButtonElement | null) => {
    if (el) nicheRefs.current.set(id, el);
    else nicheRefs.current.delete(id);
  }, []);

  const focusedProduct =
    focusedIndex !== null && products[focusedIndex] ? products[focusedIndex] : null;
  const focusedSlotIdx =
    focusedIndex !== null
      ? getSlotIndexForGlobalIndex(focusedIndex, products.length, isDesktopWall)
      : 0;
  const focusedSlot = activeSlots[focusedSlotIdx] ?? activeSlots[0];

  // Reset pagination and focus when category changes
  useEffect(() => {
    setWallPage(0);
    setFocusedIndex(null);
  }, [selectedCategories.join(",")]);

  // Keep page & focusedIndex valid when filtered product list shrinks
  useEffect(() => {
    if (wallPage >= totalPages) setWallPage(Math.max(0, totalPages - 1));
    if (focusedIndex !== null && !products[focusedIndex]) {
      setFocusedIndex(null);
    }
  }, [products, focusedIndex, wallPage, totalPages]);

  // Preload next wall page cutouts smoothly so page turns feel instant
  useEffect(() => {
    if (totalPages <= 1) return;
    const nextStart = ((safePage + 1) % totalPages) * 5;
    products.slice(nextStart, nextStart + 5).forEach((p) => {
      const { src } = resolveWallProductSource(p);
      if (src) decodeImageImmediately(src);
    });
  }, [products, safePage, totalPages]);

  // Inert background root when Basalt portal is open (unless Cart/Filter sheet is open above us)
  useEffect(() => {
    const rootEl = document.getElementById("root") as (HTMLElement & { inert: boolean }) | null;
    if (rootEl && !isCartOpen && !isFilterOpen) {
      rootEl.inert = true;
    }
    return () => {
      if (rootEl) rootEl.inert = false;
    };
  }, [isCartOpen, isFilterOpen]);

  // Sync flavor, preload neighbors, and route focus to detail heading
  useEffect(() => {
    if (!focusedProduct) {
      setSelectedFlavor("");
      return;
    }
    const flavors = Array.isArray(focusedProduct.flavors)
      ? focusedProduct.flavors.filter(Boolean)
      : [];
    setSelectedFlavor(
      pickFirstInStockFlavor(flavors, focusedProduct.flavorStocks) || flavors[0] || ""
    );
    lastFocusedIdRef.current = focusedProduct.id;

    if (focusedIndex !== null) {
      const targetPage = Math.floor(focusedIndex / 5);
      if (targetPage !== wallPage) setWallPage(targetPage);

      if (products.length > 1) {
        const prevProd = products[(focusedIndex - 1 + products.length) % products.length];
        const nextProd = products[(focusedIndex + 1) % products.length];
        [prevProd, nextProd].forEach((p) => {
          if (!p) return;
          const { src } = resolveWallProductSource(p);
          if (src) decodeImageImmediately(src);
        });
      }
    }

    const focusTimer = window.setTimeout(() => {
      focusedHeadingRef.current?.focus({ preventScroll: true });
    }, 90);
    return () => window.clearTimeout(focusTimer);
  }, [focusedProduct?.id]);

  // Route focus into Collection Panel heading when opened
  useEffect(() => {
    if (!collectionPanelOpen) return;
    const t = window.setTimeout(() => {
      panelHeadingRef.current?.focus({ preventScroll: true });
    }, 80);
    return () => window.clearTimeout(t);
  }, [collectionPanelOpen]);

  const measureOriginForProduct = useCallback((productId: number): ZoomOrigin | null => {
    if (typeof window === "undefined") return null;
    const el = nicheRefs.current.get(productId);
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const isDesktop = vw >= 1024;

    const targetH = isDesktop ? Math.min(vh * 0.72, 560) : Math.min(vh * 0.44, 380);
    const targetW = targetH * ZOOM_CARD_ASPECT;
    const targetCx = isDesktop ? vw * 0.5 - Math.min(vw * 0.22, 230) : vw * 0.5;
    const targetCy = isDesktop ? vh * 0.5 : vh * 0.28;

    const srcCx = rect.left + rect.width * 0.5;
    const srcCy = rect.top + rect.height * 0.5;
    const scale = Math.min(0.88, Math.max(0.24, rect.width / Math.max(100, targetW)));

    return {
      dx: srcCx - targetCx,
      dy: srcCy - targetCy,
      scale,
    };
  }, []);

  const openNiche = useCallback(
    (idx: number) => {
      const target = products[idx];
      if (!target) return;
      const { src: cutout } = resolveWallProductSource(target);
      if (cutout) decodeImageImmediately(cutout);
      const full = utils.products.all.getData()?.find((p) => p.id === target.id);
      if (full && !utils.products.bySlug.getData({ slug: target.slug })) {
        utils.products.bySlug.setData({ slug: target.slug }, full);
      }
      setCollectionPanelOpen(false);
      setZoomOrigin(measureOriginForProduct(target.id));
      setSlideDir(0);
      setFocusedIndex(idx);
    },
    [products, measureOriginForProduct, utils]
  );

  const closeNiche = useCallback(() => {
    const activeId = focusedProduct?.id ?? lastFocusedIdRef.current;
    if (activeId !== null) {
      const nextOrigin = measureOriginForProduct(activeId);
      if (nextOrigin) setZoomOrigin(nextOrigin);
    }
    setFocusedIndex(null);
    window.setTimeout(() => {
      if (activeId !== null && nicheRefs.current.has(activeId)) {
        nicheRefs.current.get(activeId)?.focus({ preventScroll: true });
      } else {
        wallHeadingRef.current?.focus({ preventScroll: true });
      }
    }, 70);
  }, [focusedProduct?.id, measureOriginForProduct]);

  const stepFocused = useCallback(
    (delta: 1 | -1) => {
      if (focusedIndex === null || products.length <= 1) return;
      const next = (focusedIndex + delta + products.length) % products.length;
      const nextProd = products[next];
      if (nextProd) {
        const { src } = resolveWallProductSource(nextProd);
        if (src) decodeImageImmediately(src);
      }
      setSlideDir(delta);
      setFocusedIndex(next);
    },
    [focusedIndex, products]
  );

  const selectCollectionWithTransition = useCallback(
    (cat: string | null) => {
      setCollectionPanelOpen(false);
      setFocusedIndex(null);
      const apply = () => onSelectCategory(cat);
      const docWithVt = document as Document & {
        startViewTransition?: (cb: () => void) => { finished: Promise<void> };
      };
      if (!prefersReducedMotion && typeof docWithVt.startViewTransition === "function") {
        const vt = docWithVt.startViewTransition(apply);
        vt.finished.finally(() => {
          wallHeadingRef.current?.focus({ preventScroll: true });
        });
      } else {
        apply();
        window.setTimeout(() => {
          wallHeadingRef.current?.focus({ preventScroll: true });
        }, 40);
      }
    },
    [onSelectCategory, prefersReducedMotion]
  );

  // Keyboard navigation (Escape, Left/Right arrows)
  useEffect(() => {
    if (isCartOpen || isFilterOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (collectionPanelOpen) {
          e.preventDefault();
          setCollectionPanelOpen(false);
        } else if (focusedIndex !== null) {
          e.preventDefault();
          closeNiche();
        }
      } else if (focusedIndex !== null && e.key === "ArrowRight") {
        e.preventDefault();
        stepFocused(1);
      } else if (focusedIndex !== null && e.key === "ArrowLeft") {
        e.preventDefault();
        stepFocused(-1);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [focusedIndex, collectionPanelOpen, isCartOpen, isFilterOpen, closeNiche, stepFocused]);

  // Clean up hold timer on unmount
  useEffect(() => {
    return () => {
      if (holdTimerRef.current !== null) window.clearTimeout(holdTimerRef.current);
    };
  }, []);

  // Touch & Hold "Come Closer" on the bottom editorial hint
  const startHoldCloser = () => {
    if (products.length === 0) return;
    setIsHoldingWall(true);
    holdTimerRef.current = window.setTimeout(() => {
      setIsHoldingWall(false);
      openNiche(safePage * 5);
    }, 360);
  };

  const cancelHoldCloser = () => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    setIsHoldingWall(false);
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    const t = e.touches[0];
    if (!t) return;
    swipeStartRef.current = { x: t.clientX, y: t.clientY, t: Date.now() };
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    const start = swipeStartRef.current;
    swipeStartRef.current = null;
    if (!start || products.length <= 1) return;
    const t = e.changedTouches[0];
    if (!t) return;
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    if (Date.now() - start.t < 550 && Math.abs(dx) > 46 && Math.abs(dx) > Math.abs(dy) * 1.4) {
      stepFocused(dx < 0 ? 1 : -1);
    }
  };

  const handleFocusedAddToBag = () => {
    if (!focusedProduct) return;
    const flavors = Array.isArray(focusedProduct.flavors)
      ? focusedProduct.flavors.filter(Boolean)
      : [];
    const activeFlavor =
      flavors.length > 0
        ? flavors.includes(selectedFlavor)
          ? selectedFlavor
          : pickFirstInStockFlavor(flavors, focusedProduct.flavorStocks) || flavors[0]
        : "";
    const totalStock = typeof focusedProduct.stock === "number" ? focusedProduct.stock : 10;
    const activeStock = getFlavorStock(totalStock, activeFlavor, focusedProduct.flavorStocks);
    if (totalStock <= 0 || activeStock <= 0) return;

    addItem(focusedProduct.id, formatPackWithFlavor("عبوة واحدة", activeFlavor), 1);
    setJustAddedId(focusedProduct.id);
    window.setTimeout(() => {
      setJustAddedId((curr) => (curr === focusedProduct.id ? null : curr));
    }, 1500);
  };

  const cssVars = {
    "--basalt-accent": theme.accentHex,
  } as React.CSSProperties;

  const isZoomed = focusedIndex !== null;

  if (typeof document === "undefined") return null;

  return createPortal(
    <div
      style={cssVars}
      className={cn(
        "basalt-photo-viewport fixed inset-0 z-[55] flex h-full w-full flex-col text-[#f5f3ef]",
        isDesktopWall ? "overflow-clip" : "overflow-y-auto overflow-x-clip"
      )}
    >
      {/* 1. PHOTOGRAPHIC ROCK WALL STAGE (Full-Screen Widescreen on Desktop, Portrait Edge-to-Edge on Phone) */}
      <div
        className={cn(
          "relative flex w-full items-center justify-center",
          isDesktopWall ? "h-dvh overflow-clip" : "my-auto flex-col"
        )}
      >
        <motion.main
          ref={stageRef}
          aria-label="معرض جدار SOLE الصخري"
          animate={
            isHoldingWall && !prefersReducedMotion
              ? { scale: 1.03 }
              : isZoomed && !prefersReducedMotion
                ? { scale: 1.07, opacity: 0.25 }
                : { scale: 1, opacity: 1 }
          }
          transition={{ duration: prefersReducedMotion ? 0.12 : 0.42, ease: SILK_EASE }}
          className={isDesktopWall ? "basalt-photo-stage-desktop" : "basalt-photo-stage-portrait"}
        >
          {/* PIXEL-LOCKED PHOTOGRAPHIC ROCK WALL + 5 NICHE SLOTS (Closer 1.11x Mobile Framing with 0px Drift!) */}
          <div
            className={cn(
              "absolute inset-0",
              !isDesktopWall && "origin-[50%_45%] scale-[1.11]"
            )}
          >
            {/* THE REAL EMPTY CARVED ROCK WALL PHOTOGRAPH (1376x768 Desktop / 768x1376 Phone, LCP image) */}
            <img
              src={activeWallSrc}
              alt="جدار صخري داكن بخمسة تجاويف مضاءة لعرض منتجات SOLE"
              width={activeWallW}
              height={activeWallH}
              fetchPriority="high"
              decoding="async"
              draggable={false}
              className="pointer-events-none block h-full w-full select-none object-fill"
            />

            {/* 5 PIXEL-LOCKED CARVED NICHE PRODUCT SLOTS (Centered Strictly on Each Ceiling Lamp Axis!) */}
            <div className="absolute inset-0 z-10" aria-label="منتجات الجدار الصخري">
              {isLoading ? (
                activeSlots.map((slot) => (
                  <div
                    key={`skel-${slot.id}`}
                    style={{
                      left: `${slot.leftPct}%`,
                      top: `${slot.topPct}%`,
                      width: `${slot.widthPct}%`,
                      height: `${slot.heightPct}%`,
                    }}
                    className="pointer-events-none absolute flex items-end justify-center pb-[3%]"
                  >
                    <div
                      style={{
                        width: `${slot.uniformWidthPct * 0.72}%`,
                        height: `${slot.uniformHeightPct}%`,
                      }}
                      className="animate-pulse rounded-lg bg-white/[0.06]"
                    />
                  </div>
                ))
              ) : products.length === 0 ? (
                <div className="absolute left-1/2 top-[42%] z-20 flex w-[min(86%,380px)] -translate-x-1/2 -translate-y-1/2 flex-col items-center rounded-2xl border border-white/12 bg-black/80 px-5 py-6 text-center backdrop-blur-md">
                  <Sparkles className="mb-2.5 size-8 text-[var(--basalt-accent)]/75" />
                  <p className="font-serif text-base font-bold text-[#f5efe4]">
                    لا توجد منتجات مطابقة حالياً
                  </p>
                  <p className="mt-1 text-xs text-[#9c9487]">
                    اختر قسماً آخر من Collection بالأعلى أو أعد ضبط الفلاتر
                  </p>
                  <button
                    type="button"
                    onClick={onResetFilters}
                    className="mt-4 rounded-full border border-white/20 bg-white/[0.08] px-5 py-2 text-xs font-bold text-[#f5efe4] transition-colors hover:bg-white/[0.15]"
                  >
                    عرض كل المجموعات
                  </button>
                </div>
              ) : (
                pageItems.map(({ product, globalIdx, slot }) => {
                  const isOos = typeof product.stock === "number" && product.stock <= 0;
                  const { src: prefetchSrc } = resolveWallProductSource(product);

                  return (
                    <button
                      key={`${isDesktopWall ? "d" : "p"}-${safePage}-${product.id}`}
                      ref={(el) => registerRef(product.id, el)}
                      type="button"
                      onClick={() => openNiche(globalIdx)}
                      onPointerEnter={() => decodeImageImmediately(prefetchSrc)}
                      aria-label={`استعراض ${product.name} — ${formatEgp(product.price)}`}
                      style={{
                        left: `${slot.leftPct}%`,
                        top: `${slot.topPct}%`,
                        width: `${slot.widthPct}%`,
                        height: `${slot.heightPct}%`,
                      }}
                      className="basalt-niche-hotspot group"
                    >
                      <NicheProductContent product={product} slot={slot} isOos={isOos} />

                      {isOos && (
                        <span className="pointer-events-none absolute right-[8%] top-[10%] z-20 rounded-full border border-red-400/35 bg-black/82 px-1.5 py-0.5 text-[8px] font-bold text-red-300">
                          نفذت
                        </span>
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* PORTRAIT-SCOPED HEADER & FOOTER (Locked Inside Portrait Frame) */}
          {!isDesktopWall && (
            <>
              <header
                dir="ltr"
                className="pointer-events-none absolute inset-x-0 top-0 z-20 flex items-start justify-between px-[5.4%] pt-[4.1%]"
              >
                <button
                  type="button"
                  onClick={() => setLocation("/")}
                  aria-label="العودة للرئيسية"
                  className="pointer-events-auto group flex flex-col items-start text-left focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--basalt-accent)]"
                >
                  <span
                    lang="en"
                    style={{ fontSize: "clamp(1.2rem, 6.2cqw, 2.1rem)" }}
                    className="font-editorial font-semibold leading-[0.95] tracking-[0.22em] text-[#f7f4ee] uppercase transition-colors group-hover:text-[var(--basalt-accent)]"
                  >
                    SOLE
                  </span>
                  <span
                    lang="en"
                    style={{ fontSize: "clamp(0.48rem, 2.05cqw, 0.72rem)" }}
                    className="mt-[0.35em] font-medium tracking-[0.22em] text-[#b4b9c2] uppercase"
                  >
                    SPORTS NUTRITION
                  </span>
                </button>

                <div
                  style={{ fontSize: "clamp(0.65rem, 2.75cqw, 0.88rem)" }}
                  className="basalt-nav-pill pointer-events-auto inline-flex items-center gap-[0.55em] rounded-full px-[1.05em] py-[0.42em] text-[#eceef2]"
                >
                  <button
                    type="button"
                    onClick={() => setCollectionPanelOpen(true)}
                    aria-expanded={collectionPanelOpen}
                    aria-label="فتح قائمة المجموعات والمنتجات"
                    className="inline-flex min-h-[24px] items-center font-normal transition-colors hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--basalt-accent)]"
                  >
                    <span lang="en">Collection</span>
                  </button>

                  <span aria-hidden="true" className="text-white/40 text-[0.85em]">
                    •
                  </span>

                  <button
                    type="button"
                    onClick={openCart}
                    aria-label={`سلة المشتريات (${cartCount})`}
                    className="inline-flex min-h-[24px] items-center gap-[0.45em] font-normal transition-colors hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--basalt-accent)]"
                  >
                    <span lang="en">Bag</span>
                    <span className="tabular-price inline-flex h-[1.55em] min-w-[1.55em] items-center justify-center rounded-full bg-[#f5f3ee] px-[0.32em] text-[0.85em] font-bold text-[#07080a]">
                      {cartCount}
                    </span>
                  </button>
                </div>
              </header>

              <footer
                dir="ltr"
                className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex flex-col justify-end bg-gradient-to-t from-[#050507]/92 via-[#050507]/45 to-transparent px-[5.6%] pb-[3.8%] pt-[6%]"
              >
                {totalPages > 1 && (
                  <div className="pointer-events-auto mb-[2.2cqw] flex items-center justify-between gap-2">
                    <div className="inline-flex items-center gap-1.5 rounded-full border border-white/12 bg-black/55 px-2 py-1 backdrop-blur-md">
                      <button
                        type="button"
                        onClick={() => setWallPage((p) => (p - 1 + totalPages) % totalPages)}
                        aria-label="الجدار السابق"
                        className="flex size-6 items-center justify-center rounded-full text-white/75 transition-colors hover:bg-white/12 hover:text-white"
                      >
                        <ChevronLeft className="size-3.5" />
                      </button>

                      <span
                        style={{ fontSize: "clamp(0.58rem, 2.2cqw, 0.72rem)" }}
                        className="tabular-price px-1 font-medium tracking-[0.14em] text-[#e7e2d9]"
                      >
                        {pad2(safePage * 5 + 1)}–{pad2(Math.min((safePage + 1) * 5, products.length))} /{" "}
                        {pad2(products.length)}
                      </span>

                      <button
                        type="button"
                        onClick={() => setWallPage((p) => (p + 1) % totalPages)}
                        aria-label="الجدار التالي"
                        className="flex size-6 items-center justify-center rounded-full text-white/75 transition-colors hover:bg-white/12 hover:text-white"
                      >
                        <ChevronRight className="size-3.5" />
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5" role="tablist" aria-label="صفحات الجدار">
                      {Array.from({ length: totalPages }).map((_, idx) => (
                        <button
                          key={idx}
                          type="button"
                          role="tab"
                          aria-selected={idx === safePage}
                          aria-label={`مجموعة التجويفات ${idx + 1}`}
                          onClick={() => setWallPage(idx)}
                          className={cn(
                            "h-1.5 rounded-full transition-all",
                            idx === safePage
                              ? "w-5 bg-[var(--basalt-accent)]"
                              : "w-1.5 bg-white/30 hover:bg-white/55"
                          )}
                        />
                      ))}
                    </div>
                  </div>
                )}

                <p
                  lang="en"
                  style={{ fontSize: "clamp(0.52rem, 2.35cqw, 0.78rem)" }}
                  className="font-medium tracking-[0.2em] text-[#d5d8df] uppercase"
                >
                  {theme.code}
                </p>

                <h1
                  ref={wallHeadingRef}
                  tabIndex={-1}
                  lang="en"
                  style={{ fontSize: "clamp(1.75rem, 9.6cqw, 3.35rem)" }}
                  className="mt-[0.14em] font-editorial font-medium leading-[0.98] tracking-[-0.015em] text-[#faf8f4] outline-none"
                >
                  <span>{theme.enPrefix} </span>
                  <em className="italic font-semibold text-[var(--basalt-accent)]">
                    {theme.enItalic}
                  </em>
                  <span> {theme.enSuffix}</span>
                </h1>

                <p
                  dir="rtl"
                  style={{ fontSize: "clamp(0.68rem, 2.85cqw, 0.94rem)" }}
                  className="mt-[0.42em] text-left leading-snug text-[#dedce0] line-clamp-1"
                >
                  {theme.arTitle} — {theme.arSubtitle}
                </p>

                <button
                  type="button"
                  onClick={() => products.length > 0 && openNiche(safePage * 5)}
                  onPointerDown={startHoldCloser}
                  onPointerUp={cancelHoldCloser}
                  onPointerLeave={cancelHoldCloser}
                  onPointerCancel={cancelHoldCloser}
                  style={{ fontSize: "clamp(0.5rem, 2.15cqw, 0.72rem)" }}
                  className="pointer-events-auto mt-[0.95em] w-fit text-left font-medium tracking-[0.18em] text-[#9b9fa8] uppercase transition-colors hover:text-[#e8e3d9] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--basalt-accent)]"
                >
                  <span lang="en">TOUCH &amp; HOLD TO COME CLOSER</span>{" "}
                  <span dir="rtl" lang="ar" className="tracking-normal text-[#adb1ba]">
                    · المس أي منتج للاقتراب
                  </span>
                </button>
              </footer>
            </>
          )}
        </motion.main>

        {/* FULL-SCREEN DESKTOP FLOATING HEADER & EDITORIAL FOOTER (Always Safe on 16:9, 16:10, Ultrawide!) */}
        {isDesktopWall && (
          <>
            <header
              dir="ltr"
              className="pointer-events-none fixed inset-x-0 top-0 z-20 flex items-start justify-between bg-gradient-to-b from-[#050507]/75 via-[#050507]/25 to-transparent px-10 pb-8 pt-6 xl:px-14 xl:pt-7"
            >
              <button
                type="button"
                onClick={() => setLocation("/")}
                aria-label="العودة للرئيسية"
                className="pointer-events-auto group flex flex-col items-start text-left focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--basalt-accent)]"
              >
                <span
                  lang="en"
                  className="font-editorial text-[28px] xl:text-[32px] font-semibold leading-[0.95] tracking-[0.24em] text-[#f7f4ee] uppercase transition-colors group-hover:text-[var(--basalt-accent)]"
                >
                  SOLE
                </span>
                <span
                  lang="en"
                  className="mt-1.5 text-[9.5px] xl:text-[10.5px] font-medium tracking-[0.26em] text-[#b4b9c2] uppercase"
                >
                  SPORTS NUTRITION
                </span>
              </button>

              <div className="basalt-nav-pill pointer-events-auto inline-flex items-center gap-2.5 rounded-full px-4 py-2 text-[13px] text-[#eceef2]">
                <button
                  type="button"
                  onClick={() => setCollectionPanelOpen(true)}
                  aria-expanded={collectionPanelOpen}
                  aria-label="فتح قائمة المجموعات والمنتجات"
                  className="inline-flex min-h-[24px] items-center font-normal transition-colors hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--basalt-accent)]"
                >
                  <span lang="en">Collection</span>
                </button>

                <span aria-hidden="true" className="text-white/40 text-xs">
                  •
                </span>

                <button
                  type="button"
                  onClick={openCart}
                  aria-label={`سلة المشتريات (${cartCount})`}
                  className="inline-flex min-h-[24px] items-center gap-2 font-normal transition-colors hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--basalt-accent)]"
                >
                  <span lang="en">Bag</span>
                  <span className="tabular-price inline-flex h-[20px] min-w-[20px] items-center justify-center rounded-full bg-[#f5f3ee] px-1.5 text-[11px] font-bold text-[#07080a]">
                    {cartCount}
                  </span>
                </button>
              </div>
            </header>

            <footer
              dir="ltr"
              className="pointer-events-none fixed inset-x-0 bottom-0 z-20 flex items-end justify-between gap-8 bg-gradient-to-t from-[#040406]/95 via-[#050507]/62 to-transparent px-10 pb-6 pt-12 xl:px-14 xl:pb-8"
            >
              <div className="min-w-0">
                <p
                  lang="en"
                  className="text-[10px] xl:text-[11px] font-medium tracking-[0.24em] text-[#d5d8df] uppercase"
                >
                  {theme.code}
                </p>

                <h1
                  ref={wallHeadingRef}
                  tabIndex={-1}
                  lang="en"
                  className="mt-1 font-editorial text-[2.5rem] xl:text-[3.35rem] font-medium leading-[0.98] tracking-[-0.015em] text-[#faf8f4] outline-none"
                >
                  <span>{theme.enPrefix} </span>
                  <em className="italic font-semibold text-[var(--basalt-accent)]">
                    {theme.enItalic}
                  </em>
                  <span> {theme.enSuffix}</span>
                </h1>

                <p
                  dir="rtl"
                  className="mt-1.5 text-left text-[13px] xl:text-[14.5px] leading-snug text-[#dedce0] line-clamp-1"
                >
                  {theme.arTitle} — {theme.arSubtitle}
                </p>
              </div>

              <div className="pointer-events-auto flex shrink-0 flex-col items-end gap-3">
                {totalPages > 1 && (
                  <div className="flex items-center gap-3">
                    <div className="flex items-center gap-1.5" role="tablist" aria-label="صفحات الجدار">
                      {Array.from({ length: totalPages }).map((_, idx) => (
                        <button
                          key={idx}
                          type="button"
                          role="tab"
                          aria-selected={idx === safePage}
                          aria-label={`مجموعة التجويفات ${idx + 1}`}
                          onClick={() => setWallPage(idx)}
                          className={cn(
                            "h-1.5 rounded-full transition-all",
                            idx === safePage
                              ? "w-6 bg-[var(--basalt-accent)]"
                              : "w-1.5 bg-white/30 hover:bg-white/55"
                          )}
                        />
                      ))}
                    </div>

                    <div className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-black/60 px-2.5 py-1 backdrop-blur-md">
                      <button
                        type="button"
                        onClick={() => setWallPage((p) => (p - 1 + totalPages) % totalPages)}
                        aria-label="الجدار السابق"
                        className="flex size-7 items-center justify-center rounded-full text-white/75 transition-colors hover:bg-white/14 hover:text-white"
                      >
                        <ChevronLeft className="size-4" />
                      </button>

                      <span className="tabular-price px-1.5 text-xs font-medium tracking-[0.14em] text-[#e7e2d9]">
                        {pad2(safePage * 5 + 1)}–{pad2(Math.min((safePage + 1) * 5, products.length))} /{" "}
                        {pad2(products.length)}
                      </span>

                      <button
                        type="button"
                        onClick={() => setWallPage((p) => (p + 1) % totalPages)}
                        aria-label="الجدار التالي"
                        className="flex size-7 items-center justify-center rounded-full text-white/75 transition-colors hover:bg-white/14 hover:text-white"
                      >
                        <ChevronRight className="size-4" />
                      </button>
                    </div>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => products.length > 0 && openNiche(safePage * 5)}
                  onPointerDown={startHoldCloser}
                  onPointerUp={cancelHoldCloser}
                  onPointerLeave={cancelHoldCloser}
                  onPointerCancel={cancelHoldCloser}
                  className="text-right text-[10.5px] font-medium tracking-[0.2em] text-[#9b9fa8] uppercase transition-colors hover:text-[#e8e3d9] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--basalt-accent)]"
                >
                  <span lang="en">CLICK ANY NICHE TO COME CLOSER</span>{" "}
                  <span dir="rtl" lang="ar" className="tracking-normal text-[#adb1ba]">
                    · اضغط على أي منتج للاقتراب
                  </span>
                </button>
              </div>
            </footer>
          </>
        )}
      </div>

      {/* 2. SLIDE-OVER COLLECTION PANEL (Matching Reference Panel + Full Store Controls) */}
      <AnimatePresence>
        {collectionPanelOpen && (
          <>
            <motion.div
              key="panel-scrim"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              onClick={() => setCollectionPanelOpen(false)}
              className="fixed inset-0 z-30 bg-black/70"
            />

            <motion.aside
              key="collection-panel"
              role="dialog"
              aria-modal="true"
              aria-labelledby="basalt-panel-title"
              initial={prefersReducedMotion ? { opacity: 0 } : { x: "100%", opacity: 0.6 }}
              animate={{ x: 0, opacity: 1 }}
              exit={prefersReducedMotion ? { opacity: 0 } : { x: "100%", opacity: 0.6 }}
              transition={{ duration: prefersReducedMotion ? 0.14 : 0.34, ease: SILK_EASE }}
              className="basalt-collection-panel fixed inset-y-0 right-0 z-40 flex w-full max-w-[440px] flex-col overflow-y-auto overscroll-y-contain border-l border-white/10 px-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-[max(1.25rem,env(safe-area-inset-top))] text-[#f5efe6] shadow-[-20px_0_60px_rgba(0,0,0,0.85)]"
            >
              <div dir="ltr" className="flex items-start justify-between gap-4">
                <div>
                  <p
                    lang="en"
                    className="text-[10.5px] font-medium tracking-[0.22em] text-[#b8a58e] uppercase"
                  >
                    SOLE / {selectedCategories[0] ? "CURATED WALL" : "COLLECTION N°1"}
                  </p>
                  <h2
                    id="basalt-panel-title"
                    ref={panelHeadingRef}
                    tabIndex={-1}
                    lang="en"
                    className="mt-2 font-editorial text-[2.6rem] font-normal leading-[0.94] tracking-[-0.02em] text-[#f8f4ed] outline-none"
                  >
                    Find your
                    <br />
                    <em className="italic text-[var(--basalt-accent)]">{theme.enItalic}.</em>
                  </h2>
                </div>

                <button
                  type="button"
                  onClick={() => setCollectionPanelOpen(false)}
                  aria-label="إغلاق القائمة"
                  className="flex size-10 shrink-0 items-center justify-center rounded-full border border-white/18 bg-white/[0.04] text-[#f5efe6] transition-colors hover:border-white/40 hover:bg-white/[0.1]"
                >
                  <X className="size-4" />
                </button>
              </div>

              {/* Category Switcher Pills */}
              <div dir="rtl" className="mt-6">
                <p className="mb-2.5 text-[11px] font-semibold text-[#b8b0a3]">أقسام المعرض</p>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => selectCollectionWithTransition(null)}
                    className={cn(
                      "rounded-full border px-3 py-1.5 text-[11px] font-semibold transition-colors",
                      selectedCategories.length === 0
                        ? "border-[var(--basalt-accent)]/75 bg-[var(--basalt-accent)]/15 text-[var(--basalt-accent)]"
                        : "border-white/12 bg-white/[0.03] text-[#d4cec3] hover:border-white/30 hover:text-white"
                    )}
                  >
                    الكل ({totalCatalogCount})
                  </button>
                  {categories.map((cat) => {
                    const active = selectedCategories.includes(cat);
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => selectCollectionWithTransition(cat)}
                        className={cn(
                          "rounded-full border px-3 py-1.5 text-[11px] font-semibold transition-colors",
                          active
                            ? "border-[var(--basalt-accent)]/75 bg-[var(--basalt-accent)]/15 text-[var(--basalt-accent)]"
                            : "border-white/12 bg-white/[0.03] text-[#d4cec3] hover:border-white/30 hover:text-white"
                        )}
                      >
                        {cat}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Numbered Quick-Jump List for ALL Products in Current Collection */}
              <div dir="ltr" className="mt-6 flex-1">
                <p className="mb-2 text-[10px] font-medium tracking-[0.2em] text-[#9b9488] uppercase">
                  PRODUCTS IN THIS COLLECTION ({products.length})
                </p>
                <div className="grid divide-y divide-white/[0.1] border-y border-white/[0.1]">
                  {products.map((prod, idx) => (
                    <button
                      key={prod.id}
                      type="button"
                      onClick={() => openNiche(idx)}
                      className="group flex items-center justify-between gap-3 py-3 text-left transition-colors hover:text-[var(--basalt-accent)]"
                    >
                      <span className="flex min-w-0 items-baseline gap-3">
                        <span className="tabular-price shrink-0 text-[11px] font-semibold tracking-[0.14em] text-[#c5ad90]">
                          {pad2(idx + 1)}
                        </span>
                        <span className="truncate font-editorial text-[1.22rem] leading-tight text-[#f7f4ee] group-hover:text-[var(--basalt-accent)]">
                          {prod.name}
                        </span>
                      </span>
                      <span className="tabular-price shrink-0 text-[11px] font-medium text-[#b8b3aa]">
                        {formatEgp(prod.price)}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Store Quick Actions Footer */}
              <div dir="rtl" className="mt-5 grid grid-cols-3 gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => {
                    setCollectionPanelOpen(false);
                    onOpenFilters();
                  }}
                  className="flex min-h-[40px] items-center justify-center gap-1.5 rounded-full border border-white/15 bg-white/[0.04] px-2 text-[11px] font-semibold text-[#e5dfd3] transition-colors hover:bg-white/[0.1]"
                >
                  <SlidersHorizontal className="size-3.5 text-[var(--basalt-accent)]" />
                  <span>فلترة</span>
                  {activeFiltersCount > 0 && (
                    <span className="tabular-price text-[10px] text-[var(--basalt-accent)]">
                      ({activeFiltersCount})
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setCollectionPanelOpen(false);
                    onSwitchToGrid();
                  }}
                  className="flex min-h-[40px] items-center justify-center gap-1.5 rounded-full border border-white/15 bg-white/[0.04] px-2 text-[11px] font-semibold text-[#e5dfd3] transition-colors hover:bg-white/[0.1]"
                >
                  <LayoutGrid className="size-3.5" />
                  <span>عرض شبكي</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setCollectionPanelOpen(false);
                    setLocation("/");
                  }}
                  className="flex min-h-[40px] items-center justify-center gap-1.5 rounded-full border border-white/15 bg-white/[0.04] px-2 text-[11px] font-semibold text-[#e5dfd3] transition-colors hover:bg-white/[0.1]"
                >
                  <Home className="size-3.5" />
                  <span>الرئيسية</span>
                </button>
              </div>
            </motion.aside>
          </>
        )}
      </AnimatePresence>

      {/* 3. PHOTOGRAPHIC ZOOM DETAIL VIEW (Zooms Straight Into the Clicked Rock Hole!) */}
      <AnimatePresence>
        {focusedProduct && focusedIndex !== null && (
          <motion.div
            key="basalt-detail-overlay"
            role="dialog"
            aria-modal="true"
            aria-labelledby="basalt-focused-title"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: prefersReducedMotion ? 0.14 : 0.28, ease: "easeOut" }}
            onTouchStart={handleTouchStart}
            onTouchEnd={handleTouchEnd}
            style={{ touchAction: "pan-y", WebkitOverflowScrolling: "touch" }}
            className="fixed inset-0 z-30 flex flex-col overflow-y-auto overscroll-y-contain bg-[#060607]"
          >
            {/* Blurred Photographic Basalt Wall Ambient Backdrop */}
            <div
              aria-hidden="true"
              className="basalt-detail-backdrop pointer-events-none fixed inset-0 z-0"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none fixed inset-0 z-0 bg-gradient-to-b from-black/45 via-black/35 to-[#050507]/90"
            />

            {/* Top Navigation Bar Inside Detail View */}
            <div
              dir="ltr"
              className="relative z-20 mx-auto flex w-full max-w-[520px] items-center justify-between px-5 pb-2 pt-[max(0.95rem,env(safe-area-inset-top))] lg:max-w-5xl lg:px-10 lg:pt-6"
            >
              <button
                type="button"
                onClick={closeNiche}
                className="group inline-flex min-h-[38px] items-center gap-2 rounded-full border border-white/18 bg-black/45 px-4 py-1.5 text-xs font-medium text-[#f5efe6] backdrop-blur-md transition-colors hover:border-white/35 hover:bg-black/65"
              >
                <ArrowLeft className="size-3.5 transition-transform duration-200 group-hover:-translate-x-0.5" />
                <span lang="en">Collection</span>
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => toggleFavorite(focusedProduct.id, focusedProduct.name)}
                  aria-label={
                    isFavorite(focusedProduct.id)
                      ? `إزالة ${focusedProduct.name} من المفضلة`
                      : `إضافة ${focusedProduct.name} للمفضلة`
                  }
                  aria-pressed={isFavorite(focusedProduct.id)}
                  className={cn(
                    "flex size-9 items-center justify-center rounded-full border backdrop-blur-md transition-colors",
                    isFavorite(focusedProduct.id)
                      ? "border-[var(--basalt-accent)]/75 bg-[var(--basalt-accent)]/15 text-[var(--basalt-accent)]"
                      : "border-white/18 bg-black/45 text-white/75 hover:border-white/38 hover:text-white"
                  )}
                >
                  <Heart
                    className={cn(
                      "size-4",
                      isFavorite(focusedProduct.id) && "fill-current"
                    )}
                  />
                </button>

                <button
                  type="button"
                  onClick={openCart}
                  aria-label={`سلة المشتريات (${cartCount})`}
                  className="basalt-nav-pill inline-flex min-h-[36px] items-center gap-1.5 rounded-full px-3 py-1 text-xs text-[#eceef2]"
                >
                  <span lang="en">Bag</span>
                  <span className="tabular-price inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[#f5f3ee] px-1 text-[10px] font-bold text-[#07080a]">
                    {cartCount}
                  </span>
                </button>
              </div>
            </div>

            {/* Main Detail Body: Photographic Zoomed Niche + Editorial Product Copy */}
            <div
              dir="ltr"
              className="relative z-10 mx-auto my-auto flex w-full max-w-[460px] flex-1 flex-col justify-between gap-4 px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-2 lg:max-w-5xl lg:grid lg:grid-cols-[0.95fr_1.05fr] lg:items-center lg:gap-12 lg:px-10 lg:pb-8"
            >
              {/* UPPER / LEFT: ZOOMED PHOTOGRAPHIC ROCK NICHE WITH REAL PRODUCT CUTOUT */}
              <div className="flex h-[48dvh] min-h-[280px] max-h-[450px] w-full items-center justify-center lg:h-[min(76dvh,590px)] lg:max-h-none">
                <motion.div
                  initial={
                    prefersReducedMotion || !zoomOrigin
                      ? { opacity: 0, scale: 0.94 }
                      : {
                        x: zoomOrigin.dx,
                        y: zoomOrigin.dy,
                        scale: zoomOrigin.scale,
                        opacity: 0.72,
                      }
                  }
                  animate={{ x: 0, y: 0, scale: 1, opacity: 1 }}
                  exit={
                    prefersReducedMotion || !zoomOrigin
                      ? { opacity: 0 }
                      : {
                        x: zoomOrigin.dx,
                        y: zoomOrigin.dy,
                        scale: zoomOrigin.scale,
                        opacity: 0.12,
                      }
                  }
                  transition={
                    prefersReducedMotion
                      ? { duration: 0.14 }
                      : { duration: 0.48, ease: SILK_EASE }
                  }
                  className="flex h-full w-full items-center justify-center will-change-transform"
                >
                  <AnimatePresence mode="wait" initial={false}>
                    <motion.div
                      key={focusedProduct.id}
                      initial={
                        prefersReducedMotion
                          ? { opacity: 0 }
                          : {
                            opacity: 0,
                            x: slideDir === 0 ? 0 : slideDir > 0 ? 28 : -28,
                          }
                      }
                      animate={{ opacity: 1, x: 0 }}
                      exit={
                        prefersReducedMotion
                          ? { opacity: 0 }
                          : {
                            opacity: 0,
                            x: slideDir >= 0 ? -28 : 28,
                          }
                      }
                      transition={{
                        duration: prefersReducedMotion ? 0.12 : 0.25,
                        ease: SILK_EASE,
                      }}
                      className="flex h-full w-full items-center justify-center"
                    >
                      <PhotographicZoomCard
                        product={focusedProduct}
                        slot={focusedSlot}
                        isDesktopWall={isDesktopWall}
                        isOos={
                          typeof focusedProduct.stock === "number" &&
                          focusedProduct.stock <= 0
                        }
                      />
                    </motion.div>
                  </AnimatePresence>
                </motion.div>
              </div>

              {/* LOWER / RIGHT: EDITORIAL PRODUCT DETAILS & ADD TO BAG */}
              <div className="flex flex-col justify-between gap-4">
                <motion.div
                  key={`copy-${focusedProduct.id}`}
                  initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{
                    duration: prefersReducedMotion ? 0.12 : 0.34,
                    delay: slideDir === 0 && !prefersReducedMotion ? 0.1 : 0.02,
                    ease: SILK_EASE,
                  }}
                  className="space-y-2.5 sm:space-y-3.5"
                >
                  <p
                    lang="en"
                    className="text-[10.5px] font-medium tracking-[0.22em] text-[#cbb69b] uppercase"
                  >
                    {pad2(focusedIndex + 1)} / {focusedProduct.brand}
                  </p>

                  <h2
                    id="basalt-focused-title"
                    ref={focusedHeadingRef}
                    tabIndex={-1}
                    dir={hasArabicScript(focusedProduct.name) ? "rtl" : "ltr"}
                    className={cn(
                      "font-editorial text-[2.2rem] sm:text-[2.9rem] leading-[1.02] tracking-[-0.015em] text-[#faf7f2] outline-none text-left",
                      hasArabicScript(focusedProduct.name) ? "font-semibold" : "font-normal"
                    )}
                  >
                    {renderEditorialProductName(focusedProduct.name)}
                  </h2>

                  <p
                    dir={hasArabicScript(focusedProduct.description) ? "rtl" : "ltr"}
                    className="text-left text-[12.5px] sm:text-[14px] leading-relaxed text-[#cfc9bf] line-clamp-2 sm:line-clamp-3"
                  >
                    {focusedProduct.description}
                  </p>

                  {/* Price & Meta Row + Servings Count / Variants */}
                  {(() => {
                    const catalogPool = (utils.products.all.getData() as BasaltWallProduct[] | undefined) ?? products;
                    const focusedServings = extractServingsLabel(focusedProduct);
                    const focusedVariants = findServingVariants(focusedProduct, catalogPool);
                    return (
                      <>
                        <div className="flex flex-wrap items-center gap-2.5 pt-0.5">
                          <span className="tabular-price font-sans text-[1.3rem] sm:text-[1.5rem] font-semibold tracking-tight text-white">
                            {formatEgp(focusedProduct.price)}
                          </span>
                          {focusedProduct.compareAtPrice &&
                            focusedProduct.compareAtPrice > focusedProduct.price && (
                              <span className="tabular-price text-xs text-[#8b877f] line-through">
                                {formatEgp(focusedProduct.compareAtPrice)}
                              </span>
                            )}
                          {focusedServings && focusedVariants.length <= 1 && (
                            <span
                              dir="rtl"
                              className="inline-flex items-center rounded-full border border-[#f2ca50]/45 bg-[#f2ca50]/15 px-2.5 py-0.5 text-[11px] font-extrabold text-[#f5d471] tabular-price"
                            >
                              {focusedServings}
                            </span>
                          )}
                          <span className="text-[10px] font-medium tracking-[0.18em] text-[#a99e90] uppercase">
                            •{" "}
                            {focusedProduct.colorway
                              ? `${focusedProduct.category} · ${focusedProduct.colorway}`
                              : focusedProduct.category}
                          </span>
                        </div>

                        {focusedVariants.length > 1 && (
                          <div dir="rtl" className="flex flex-wrap items-center gap-1.5 pt-1">
                            <span className="text-[11px] font-semibold text-[#b9b0a1] ml-1">
                              السيرفات المتاحة:
                            </span>
                            {focusedVariants.map((variant) => {
                              const isCurrent = variant.product.id === focusedProduct.id;
                              return (
                                <button
                                  key={variant.product.id}
                                  type="button"
                                  aria-pressed={isCurrent}
                                  onClick={() => {
                                    if (isCurrent) return;
                                    const targetIdx = products.findIndex((p) => p.id === variant.product.id);
                                    if (targetIdx >= 0) {
                                      const { src } = resolveWallProductSource(products[targetIdx]);
                                      if (src) decodeImageImmediately(src);
                                      setSlideDir(focusedIndex !== null && targetIdx < focusedIndex ? -1 : 1);
                                      setFocusedIndex(targetIdx);
                                    } else {
                                      setLocation(`/products/${variant.product.slug}`);
                                    }
                                  }}
                                  className={cn(
                                    "inline-flex min-h-[30px] items-center gap-1.5 rounded-full border px-3 py-0.5 text-[11px] font-extrabold tabular-price transition-all active:scale-95",
                                    isCurrent
                                      ? "border-[#f2ca50] bg-[#f2ca50] text-[#110d02] shadow-[0_0_14px_rgba(242,202,80,0.4)]"
                                      : "border-[#f2ca50]/35 bg-[#f2ca50]/10 text-[#f5d471] hover:border-[#f2ca50]/75 hover:bg-[#f2ca50]/20"
                                  )}
                                >
                                  <span>{variant.servingsLabel}</span>
                                  {!isCurrent && (
                                    <span className="text-[10px] font-semibold opacity-80">
                                      • {formatEgp(variant.product.price)}
                                    </span>
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </>
                    );
                  })()}

                  {/* Flavor Selector Pills (when product has flavors) */}
                  {Array.isArray(focusedProduct.flavors) &&
                    focusedProduct.flavors.filter(Boolean).length > 0 && (
                      <div
                        dir="rtl"
                        className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pt-0.5"
                      >
                        {focusedProduct.flavors.filter(Boolean).map((fl) => {
                          const flStock = getFlavorStock(
                            typeof focusedProduct.stock === "number"
                              ? focusedProduct.stock
                              : 10,
                            fl,
                            focusedProduct.flavorStocks
                          );
                          const active = selectedFlavor === fl;
                          const disabled = flStock <= 0;
                          return (
                            <button
                              key={fl}
                              type="button"
                              disabled={disabled}
                              aria-pressed={active}
                              onClick={() => setSelectedFlavor(fl)}
                              className={cn(
                                "shrink-0 min-h-[28px] rounded-full border px-3 py-0.5 text-[11px] font-medium transition-colors",
                                active
                                  ? "border-[var(--basalt-accent)]/85 bg-[var(--basalt-accent)]/16 text-white"
                                  : disabled
                                    ? "cursor-not-allowed border-white/10 text-white/25 line-through"
                                    : "border-white/15 bg-white/[0.04] text-[#d5d0c8] hover:border-white/38 hover:text-white"
                              )}
                            >
                              {fl}
                            </button>
                          );
                        })}
                      </div>
                    )}

                  {/* Signature Champagne-Ivory Pill "Add to bag +" + Full Details Link */}
                  {(() => {
                    const totalStock =
                      typeof focusedProduct.stock === "number" ? focusedProduct.stock : 10;
                    const activeStock = getFlavorStock(
                      totalStock,
                      selectedFlavor,
                      focusedProduct.flavorStocks
                    );
                    const isOos = totalStock <= 0 || activeStock <= 0;
                    const added = justAddedId === focusedProduct.id;

                    return (
                      <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                        <button
                          type="button"
                          disabled={isAdding || isOos}
                          onClick={handleFocusedAddToBag}
                          className={cn(
                            "inline-flex min-h-[44px] items-center gap-3 rounded-full px-5 py-2.5 text-[13px] font-semibold transition-all",
                            isOos
                              ? "cursor-not-allowed border border-red-400/25 bg-red-950/35 text-red-300/75"
                              : added
                                ? "bg-emerald-300 text-[#07140d]"
                                : "bg-[#eee0cf] text-[#0c0a08] hover:bg-[#f7ece0] active:scale-[0.98]"
                          )}
                        >
                          {isOos ? (
                            <span dir="rtl">نفذت الكمية</span>
                          ) : added ? (
                            <>
                              <Check className="size-4" />
                              <span dir="rtl">تمت الإضافة للسلة</span>
                            </>
                          ) : (
                            <>
                              <span lang="en">Add to bag</span>
                              <Plus className="size-4" />
                            </>
                          )}
                        </button>

                        <Link
                          href={`/products/${focusedProduct.slug}`}
                          onClick={() => {
                            const rootEl = document.getElementById("root") as
                              | (HTMLElement & { inert: boolean })
                              | null;
                            if (rootEl) rootEl.inert = false;
                            setFocusedIndex(null);
                          }}
                          dir="rtl"
                          className="inline-flex min-h-[38px] items-center gap-1 text-[11.5px] font-medium text-[#b2ada5] transition-colors hover:text-white"
                        >
                          <span>التفاصيل والباقات</span>
                          <ArrowUpLeft className="size-3.5" />
                        </Link>
                      </div>
                    );
                  })()}
                </motion.div>

                {/* Bottom Controls: Back to Wall + Previous / Next Counter */}
                <div className="flex items-center justify-between border-t border-white/[0.1] pt-3">
                  <button
                    type="button"
                    onClick={closeNiche}
                    className="group inline-flex min-h-[38px] items-center gap-2 text-[10px] font-medium tracking-[0.2em] text-[#aba7a0] uppercase transition-colors hover:text-white"
                  >
                    <ArrowLeft className="size-3.5 transition-transform duration-200 group-hover:-translate-x-1" />
                    <span lang="en">BACK TO THE WALL</span>
                  </button>

                  <div className="flex items-center gap-2">
                    <span className="tabular-price mr-1 text-[11px] font-medium tracking-[0.16em] text-[#c2bdb5]">
                      {pad2(focusedIndex + 1)} / {pad2(products.length)}
                    </span>

                    <button
                      type="button"
                      disabled={products.length <= 1}
                      onClick={() => stepFocused(-1)}
                      aria-label="المنتج السابق"
                      className="flex size-8 sm:size-9 items-center justify-center rounded-full border border-white/18 bg-white/[0.04] text-[#edeae4] transition-colors hover:border-white/42 hover:bg-white/[0.12] disabled:opacity-30"
                    >
                      <ChevronLeft className="size-3.5" />
                    </button>

                    <button
                      type="button"
                      disabled={products.length <= 1}
                      onClick={() => stepFocused(1)}
                      aria-label="المنتج التالي"
                      className="flex size-8 sm:size-9 items-center justify-center rounded-full border border-white/18 bg-white/[0.04] text-[#edeae4] transition-colors hover:border-white/42 hover:bg-white/[0.12] disabled:opacity-30"
                    >
                      <ChevronRight className="size-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>,
    document.body
  );
}
