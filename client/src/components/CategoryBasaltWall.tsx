import { useState, useEffect, useMemo, useRef, useCallback, memo } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpLeft,
  Check,
  ChevronLeft,
  ChevronRight,
  Heart,
  Home,
  LayoutGrid,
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
  enItalic: "night",
  enSuffix: "collection",
  arTitle: "المعرض الكامل لبوتيك A2Z",
  arSubtitle: "مكملات غذائية أصلية ومعدات احترافية منتقاة بعناية.",
  accentHex: "#eed2b5",
};

const PORTRAIT_WALL_SRC = "/textures/basalt-empty-wall.jpg";
const DESKTOP_WALL_SRC = "/textures/basalt-empty-wall-desktop.jpg";
const PORTRAIT_WALL_W = 768;
const PORTRAIT_WALL_H = 1376;
const DESKTOP_WALL_W = 1376;
const DESKTOP_WALL_H = 768;

/** Luxury exponential-out cinema dolly curve (zero bounce, silky long deceleration) */
const CINEMA_EASE = [0.19, 1, 0.22, 1] as const;
const SILK_EASE = [0.22, 1, 0.36, 1] as const;

interface PhotoNicheSlot {
  id: number;
  leftPct: number;
  topPct: number;
  widthPct: number;
  heightPct: number;
  shelfInsetPct: number;
  uniformWidthPct: number;
  uniformHeightPct: number;
  tintRgb: string;
}

/**
 * PORTRAIT (Mobile / Vertical, 768x1376) — 2-over-3 carved basalt niches.
 * Every slot is locked strictly to its overhead spotlight lamp axis.
 */
const PORTRAIT_NICHE_SLOTS: readonly PhotoNicheSlot[] = [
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
  },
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
  },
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
  },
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
  },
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
  },
] as const;

/**
 * DESKTOP (Full-Screen Widescreen 16:9, 1376x768) — 5 equal-size carved niches in one museum row.
 */
const DESKTOP_NICHE_SLOTS: readonly PhotoNicheSlot[] = [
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
  },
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
  },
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
  },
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
  },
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
  },
] as const;

const DESKTOP_WALL_MQ = "(min-width: 768px)";

function useViewportMetrics(): { vw: number; vh: number; isDesktopWall: boolean } {
  const readMetrics = () => {
    if (typeof window === "undefined") {
      return { vw: 390, vh: 844, isDesktopWall: false };
    }
    const vw = window.visualViewport?.width ?? window.innerWidth;
    const vh = window.visualViewport?.height ?? window.innerHeight;
    const isDesktopWall = window.matchMedia(DESKTOP_WALL_MQ).matches;
    return { vw: Math.round(vw), vh: Math.round(vh), isDesktopWall };
  };

  const [metrics, setMetrics] = useState(readMetrics);

  useEffect(() => {
    if (typeof window === "undefined") return;
    let rafId = 0;
    const handleResize = () => {
      window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(() => {
        const next = readMetrics();
        setMetrics((prev) =>
          prev.vw === next.vw && prev.vh === next.vh && prev.isDesktopWall === next.isDesktopWall
            ? prev
            : next
        );
      });
    };
    window.addEventListener("resize", handleResize);
    window.visualViewport?.addEventListener("resize", handleResize);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener("resize", handleResize);
      window.visualViewport?.removeEventListener("resize", handleResize);
    };
  }, []);

  return metrics;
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

/* ============================================================================
 * PRODUCT INSIDE CARVED PHOTOGRAPHIC NICHE LAYER
 * Rendered directly inside the single continuous basalt wall — never duplicated!
 * ============================================================================ */
interface NicheProductContentProps {
  product: BasaltWallProduct;
  slot: PhotoNicheSlot;
  isOos?: boolean;
}

const NicheProductContent = memo(function NicheProductContent({
  product,
  slot,
  isOos = false,
}: NicheProductContentProps) {
  const runtimeVisual = useBasaltRuntimeVisual(product, slot.tintRgb);
  const isWideLandscape = runtimeVisual.aspectRatio > 1.25;

  return (
    <div className="pointer-events-none relative h-full w-full overflow-clip">
      {runtimeVisual.mode === "cutout" ? (
        <>
          {/* 1A) Honed-Basalt Shelf Light Pool & Subtle Reflection */}
          <div
            aria-hidden="true"
            style={{
              bottom: `${Math.max(0.4, slot.shelfInsetPct - 1.4)}%`,
              background: `radial-gradient(ellipse 68% 100% at 50% 50%, rgba(${slot.tintRgb}, 0.24) 0%, rgba(${slot.tintRgb}, 0.06) 54%, transparent 82%)`,
            }}
            className="absolute left-1/2 h-[3.8%] w-[78%] -translate-x-1/2 rounded-full"
          />
          <div
            aria-hidden="true"
            style={{
              bottom: "0%",
              height: `${Math.max(4.8, slot.shelfInsetPct + 2.8)}%`,
            }}
            className="basalt-shelf-reflection absolute inset-x-0 flex items-start justify-center overflow-clip opacity-32"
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

          {/* 1B) Lightweight Radial Contact AO Shadow on Carved Stone Shelf */}
          <div
            aria-hidden="true"
            style={{
              bottom: `${Math.max(0.4, slot.shelfInsetPct - 1.4)}%`,
              background:
                "radial-gradient(ellipse 50% 50% at 50% 50%, rgba(0,0,0,0.96) 0%, rgba(0,0,0,0.78) 44%, transparent 100%)",
            }}
            className="absolute left-1/2 h-[6.4%] w-[84%] -translate-x-1/2"
          />

          {/* 2) Deep Back-Wall Cast Shadow Behind the Bottle */}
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

          {/* 3) High-Res Museum-Relit Product Cutout Seated Flush on Stone Ledge */}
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

          {/* 4) Recessed Stone Alcove Edge Vignette */}
          <div
            aria-hidden="true"
            style={{
              background:
                "linear-gradient(90deg, rgba(2,3,5,0.58) 0%, rgba(2,3,5,0.14) 13%, transparent 24%, transparent 76%, rgba(2,3,5,0.14) 87%, rgba(2,3,5,0.58) 100%), linear-gradient(180deg, transparent 74%, rgba(2,3,5,0.26) 92%, rgba(2,3,5,0.58) 100%)",
            }}
            className="pointer-events-none absolute inset-0"
          />
        </>
      ) : (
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
              fetchPriority="high"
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

      {/* 5) Soft Overhead Volumetric Pin-Spotlight Haze */}
      <div
        aria-hidden="true"
        style={{
          background: `radial-gradient(ellipse 62% 48% at 50% 8%, rgba(${slot.tintRgb}, 0.24) 0%, rgba(${slot.tintRgb}, 0.07) 46%, transparent 80%), radial-gradient(ellipse 68% 32% at 50% 52%, rgba(${slot.tintRgb}, 0.13) 0%, rgba(${slot.tintRgb}, 0.03) 56%, transparent 84%)`,
          mixBlendMode: "screen",
        }}
        className="pointer-events-none absolute inset-0"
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
  const { vw, vh, isDesktopWall } = useViewportMetrics();
  const [, setLocation] = useLocation();
  const utils = trpc.useUtils();
  const { addItem, isAdding, count: cartCount, openCart, isOpen: isCartOpen } = useCart();
  const { isFavorite, toggleFavorite } = useFavorites();

  const [wallPage, setWallPage] = useState(0);
  const [focusedIndex, setFocusedIndex] = useState<number | null>(null);
  const [slideDir, setSlideDir] = useState<number>(0);
  const [collectionPanelOpen, setCollectionPanelOpen] = useState(false);
  const [selectedFlavor, setSelectedFlavor] = useState("");
  const [justAddedId, setJustAddedId] = useState<number | null>(null);
  const [isHoldingWall, setIsHoldingWall] = useState(false);

  const nicheRefs = useRef<Map<number, HTMLButtonElement>>(new Map());
  const focusedHeadingRef = useRef<HTMLHeadingElement>(null);
  const wallHeadingRef = useRef<HTMLHeadingElement>(null);
  const panelHeadingRef = useRef<HTMLHeadingElement>(null);
  const lastFocusedIdRef = useRef<number | null>(null);
  const wasZoomedRef = useRef<boolean>(false);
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
  const isZoomed = focusedProduct !== null && focusedIndex !== null;

  // Track whether previous render was already zoomed (for niche-to-niche pan vs initial dolly-in timing)
  const isPanningBetweenNiches = isZoomed && wasZoomedRef.current;
  useEffect(() => {
    wasZoomedRef.current = isZoomed;
  }, [isZoomed]);

  // Exact pixel-locked wall dimensions centered inside the fixed viewport
  const wallGeometry = useMemo(() => {
    const wallRatio = activeWallW / activeWallH;
    const baseW = isDesktopWall
      ? Math.min(Math.max(vw, vh * wallRatio), vw * 1.18)
      : Math.min(Math.max(vw, vh * wallRatio), vw / 0.82);
    const baseH = baseW / wallRatio;
    return { baseW, baseH };
  }, [vw, vh, isDesktopWall, activeWallW, activeWallH]);

  /**
   * TRUE BASALTE SINGLE-WALL CAMERA MATRIX
   * Computes exact GPU translate3d(x, y, 0) scale(S) so the real photographic wall
   * physically flies into the tapped carved stone alcove with 0px drift on every device!
   */
  const cameraTarget = useMemo(() => {
    if (!isZoomed || !focusedSlot) {
      return {
        x: 0,
        y: 0,
        scale: isHoldingWall && !prefersReducedMotion ? 1.028 : 1,
      };
    }

    const { baseW, baseH } = wallGeometry;
    const nicheW = (focusedSlot.widthPct / 100) * baseW;
    const nicheH = (focusedSlot.heightPct / 100) * baseH;
    const bottleH = nicheH * (focusedSlot.uniformHeightPct / 100);

    const cxFromCenter =
      ((focusedSlot.leftPct + focusedSlot.widthPct * 0.5) / 100 - 0.5) * baseW;
    const shelfYFromCenter =
      ((focusedSlot.topPct + focusedSlot.heightPct) / 100 - 0.5) * baseH;

    if (!isDesktopWall) {
      // Portrait / Phone: carved alcove commands ~64% of width, bottle sits cleanly between header & bottom copy
      const targetNicheW = vw * 0.65;
      const targetBottleH = vh * 0.405;
      const scale = Math.max(
        1.85,
        Math.min(3.35, targetNicheW / Math.max(1, nicheW), targetBottleH / Math.max(1, bottleH))
      );
      const targetShelfY = vh * 0.575;
      const x = -cxFromCenter * scale;
      const y = targetShelfY - vh * 0.5 - shelfYFromCenter * scale;
      return { x, y, scale };
    }

    // Desktop / Widescreen: grand carved alcove on the left, clean editorial copy on the right
    const targetNicheW = vw * 0.34;
    const targetBottleH = vh * 0.54;
    const scale = Math.max(
      1.5,
      Math.min(2.75, targetNicheW / Math.max(1, nicheW), targetBottleH / Math.max(1, bottleH))
    );
    const targetCenterX = vw * 0.29;
    const targetShelfY = vh * 0.805;
    const x = targetCenterX - vw * 0.5 - cxFromCenter * scale;
    const y = targetShelfY - vh * 0.5 - shelfYFromCenter * scale;
    return { x, y, scale };
  }, [isZoomed, focusedSlot, wallGeometry, vw, vh, isDesktopWall, isHoldingWall, prefersReducedMotion]);

  const cameraDuration = prefersReducedMotion
    ? 0.14
    : isPanningBetweenNiches
      ? 0.72
      : 0.84;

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

  // Preload current & next wall page cutouts smoothly into GPU decode cache
  useEffect(() => {
    pageItems.forEach(({ product }) => {
      const { src } = resolveWallProductSource(product);
      if (src) decodeImageImmediately(src);
    });
    if (totalPages <= 1) return;
    const nextStart = ((safePage + 1) % totalPages) * 5;
    products.slice(nextStart, nextStart + 5).forEach((p) => {
      const { src } = resolveWallProductSource(p);
      if (src) decodeImageImmediately(src);
    });
  }, [pageItems, products, safePage, totalPages]);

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

  // Sync flavor, preload neighbors, and route focus smoothly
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

    if (focusedIndex !== null && products.length > 1) {
      const prevProd = products[(focusedIndex - 1 + products.length) % products.length];
      const nextProd = products[(focusedIndex + 1) % products.length];
      [prevProd, nextProd].forEach((p) => {
        if (!p) return;
        const { src } = resolveWallProductSource(p);
        if (src) decodeImageImmediately(src);
      });
    }

    const focusTimer = window.setTimeout(() => {
      focusedHeadingRef.current?.focus({ preventScroll: true });
    }, 260);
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
      const targetPage = Math.floor(idx / 5);
      if (targetPage !== wallPage) setWallPage(targetPage);
      setCollectionPanelOpen(false);
      setSlideDir(0);
      setFocusedIndex(idx);
    },
    [products, wallPage, utils]
  );

  const closeNiche = useCallback(() => {
    const activeId = focusedProduct?.id ?? lastFocusedIdRef.current;
    setFocusedIndex(null);
    window.setTimeout(() => {
      if (activeId !== null && nicheRefs.current.has(activeId)) {
        nicheRefs.current.get(activeId)?.focus({ preventScroll: true });
      } else {
        wallHeadingRef.current?.focus({ preventScroll: true });
      }
    }, 220);
  }, [focusedProduct?.id]);

  const stepFocused = useCallback(
    (delta: 1 | -1) => {
      if (focusedIndex === null || products.length <= 1) return;
      const next = (focusedIndex + delta + products.length) % products.length;
      const nextProd = products[next];
      if (nextProd) {
        const { src } = resolveWallProductSource(nextProd);
        if (src) decodeImageImmediately(src);
      }
      const targetPage = Math.floor(next / 5);
      if (targetPage !== wallPage) setWallPage(targetPage);
      setSlideDir(delta);
      setFocusedIndex(next);
    },
    [focusedIndex, products, wallPage]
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

  useEffect(() => {
    return () => {
      if (holdTimerRef.current !== null) window.clearTimeout(holdTimerRef.current);
    };
  }, []);

  const startHoldCloser = () => {
    if (products.length === 0) return;
    setIsHoldingWall(true);
    holdTimerRef.current = window.setTimeout(() => {
      setIsHoldingWall(false);
      openNiche(safePage * 5);
    }, 340);
  };

  const cancelHoldCloser = () => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    setIsHoldingWall(false);
  };

  // Swipe left/right to glide between niches, or swipe down to pull back out to the wall!
  const handleDetailTouchStart = (e: React.TouchEvent) => {
    const t = e.touches[0];
    if (!t) return;
    swipeStartRef.current = { x: t.clientX, y: t.clientY, t: Date.now() };
  };

  const handleDetailTouchEnd = (e: React.TouchEvent) => {
    const start = swipeStartRef.current;
    swipeStartRef.current = null;
    if (!start) return;
    const t = e.changedTouches[0];
    if (!t) return;
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    const dt = Date.now() - start.t;
    if (dt < 550 && Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.4 && products.length > 1) {
      stepFocused(dx < 0 ? 1 : -1);
    } else if (dt < 550 && dy > 78 && dy > Math.abs(dx) * 1.5) {
      closeNiche();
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

  if (typeof document === "undefined") return null;

  return createPortal(
    <div
      style={cssVars}
      className="basalt-photo-viewport fixed inset-0 z-[55] h-dvh w-screen overflow-hidden text-[#f5f3ef]"
    >
      {/* =====================================================================
       * 1. SINGLE CONTINUOUS PHYSICAL BASALT WALL CAMERA CANVAS
       * The entire carved wall + all 5 niches travel together on the GPU
       * (pure translate3d + scale) straight into the tapped niche & back out!
       * ===================================================================== */}
      <div className="relative flex h-full w-full items-center justify-center overflow-hidden">
        <motion.main
          aria-label="معرض جدار A2Z الصخري"
          style={{
            width: `${wallGeometry.baseW}px`,
            height: `${wallGeometry.baseH}px`,
          }}
          initial={false}
          animate={{
            x: cameraTarget.x,
            y: cameraTarget.y,
            scale: cameraTarget.scale,
          }}
          transition={{
            duration: cameraDuration,
            ease: CINEMA_EASE,
          }}
          className="basalt-camera-layer shrink-0"
        >
          {/* THE REAL EMPTY CARVED VOLCANIC ROCK WALL PHOTOGRAPH */}
          <img
            src={activeWallSrc}
            alt="جدار صخري داكن بخمسة تجاويف مضاءة لعرض منتجات A2Z"
            width={activeWallW}
            height={activeWallH}
            fetchPriority="high"
            decoding="sync"
            draggable={false}
            className="pointer-events-none block h-full w-full select-none object-fill"
          />

          {/* 5 PIXEL-LOCKED CARVED NICHE PRODUCT SLOTS */}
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
              <div className="absolute left-1/2 top-[44%] z-20 flex w-[min(86%,380px)] -translate-x-1/2 -translate-y-1/2 flex-col items-center rounded-2xl border border-white/12 bg-black/80 px-5 py-6 text-center backdrop-blur-md">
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
              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={`wall-page-${safePage}-${isDesktopWall ? "d" : "p"}`}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: prefersReducedMotion ? 0.1 : 0.24, ease: SILK_EASE }}
                  className="absolute inset-0"
                >
                  {pageItems.map(({ product, globalIdx, slot }) => {
                    const isOos = typeof product.stock === "number" && product.stock <= 0;
                    const isActiveHero = isZoomed && focusedIndex === globalIdx;
                    const isNeighborWhileZoomed = isZoomed && focusedIndex !== globalIdx;
                    const { src: prefetchSrc } = resolveWallProductSource(product);

                    return (
                      <button
                        key={product.id}
                        ref={(el) => registerRef(product.id, el)}
                        type="button"
                        tabIndex={isZoomed ? -1 : 0}
                        onClick={() => {
                          if (!isZoomed) openNiche(globalIdx);
                        }}
                        onPointerEnter={() => decodeImageImmediately(prefetchSrc)}
                        aria-label={`استعراض ${product.name} — ${formatEgp(product.price)}`}
                        style={{
                          left: `${slot.leftPct}%`,
                          top: `${slot.topPct}%`,
                          width: `${slot.widthPct}%`,
                          height: `${slot.heightPct}%`,
                          opacity: isNeighborWhileZoomed ? 0.55 : 1,
                        }}
                        className={cn(
                          "basalt-niche-hotspot group",
                          isZoomed && "pointer-events-none",
                          isActiveHero && "z-20"
                        )}
                      >
                        <NicheProductContent product={product} slot={slot} isOos={isOos} />

                        {isOos && !isZoomed && (
                          <span className="pointer-events-none absolute right-[8%] top-[10%] z-20 rounded-full border border-red-400/35 bg-black/82 px-1.5 py-0.5 text-[8px] font-bold text-red-300">
                            نفذت
                          </span>
                        )}
                      </button>
                    );
                  })}
                </motion.div>
              </AnimatePresence>
            )}
          </div>
        </motion.main>
      </div>

      {/* =====================================================================
       * 2. PERSISTENT TOP HEADER (Locked identically across Wall & Zoom views!)
       * ===================================================================== */}
      <header
        dir="ltr"
        className="pointer-events-none fixed inset-x-0 top-0 z-30 flex items-start justify-between bg-gradient-to-b from-[#040406]/80 via-[#040406]/28 to-transparent px-5 pb-6 pt-[max(1rem,env(safe-area-inset-top))] md:px-10 md:pt-6 xl:px-14"
      >
        <button
          type="button"
          onClick={() => setLocation("/")}
          aria-label="العودة للرئيسية"
          className="pointer-events-auto group flex flex-col items-start text-left focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--basalt-accent)]"
        >
          <span
            lang="en"
            className="font-editorial text-[22px] sm:text-[26px] md:text-[30px] font-semibold leading-[0.92] tracking-[0.24em] text-[#f7f4ee] uppercase transition-colors group-hover:text-[var(--basalt-accent)]"
          >
            A2Z
          </span>
          <span
            lang="en"
            className="mt-1 text-[8px] sm:text-[9px] md:text-[10px] font-medium tracking-[0.24em] text-[#b4b9c2] uppercase"
          >
            SPORTS NUTRITION
          </span>
        </button>

        <div className="basalt-nav-pill pointer-events-auto inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-[11.5px] sm:text-[12.5px] md:px-4 md:py-2 md:text-[13px] text-[#eceef2]">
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
            className="inline-flex min-h-[24px] items-center gap-1.5 font-normal transition-colors hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--basalt-accent)]"
          >
            <span lang="en">Bag</span>
            <span className="tabular-price inline-flex h-[19px] min-w-[19px] items-center justify-center rounded-full bg-[#f5f3ee] px-1 text-[10px] font-bold text-[#07080a]">
              {cartCount}
            </span>
          </button>
        </div>
      </header>

      {/* =====================================================================
       * 3. WALL OVERVIEW FOOTER ("The night collection" / "TOUCH A NICHE...")
       * Fades out immediately on zoom-in, and glides back softly on zoom-out!
       * ===================================================================== */}
      <AnimatePresence>
        {!isZoomed && (
          <motion.footer
            key="wall-overview-footer"
            dir="ltr"
            initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 14 }}
            animate={{
              opacity: 1,
              y: 0,
              transition: {
                duration: prefersReducedMotion ? 0.12 : 0.44,
                delay: !prefersReducedMotion && wasZoomedRef.current ? 0.34 : 0,
                ease: SILK_EASE,
              },
            }}
            exit={
              prefersReducedMotion
                ? { opacity: 0, transition: { duration: 0.1 } }
                : { opacity: 0, y: 12, transition: { duration: 0.24, delay: 0, ease: SILK_EASE } }
            }
            className="pointer-events-none fixed inset-x-0 bottom-0 z-20 flex flex-col justify-end bg-gradient-to-t from-[#040406]/96 via-[#050507]/70 to-transparent px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-14 md:flex-row md:items-end md:justify-between md:gap-8 md:px-10 md:pb-7 xl:px-14"
          >
            <div className="min-w-0">
              {totalPages > 1 && !isDesktopWall && (
                <div className="pointer-events-auto mb-3 flex items-center justify-between gap-2">
                  <div className="inline-flex items-center gap-1.5 rounded-full border border-white/12 bg-black/55 px-2 py-1 backdrop-blur-md">
                    <button
                      type="button"
                      onClick={() => setWallPage((p) => (p - 1 + totalPages) % totalPages)}
                      aria-label="الجدار السابق"
                      className="flex size-6 items-center justify-center rounded-full text-white/75 transition-colors hover:bg-white/12 hover:text-white"
                    >
                      <ChevronLeft className="size-3.5" />
                    </button>
                    <span className="tabular-price px-1 text-[10.5px] font-medium tracking-[0.14em] text-[#e7e2d9]">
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
                className="text-[9.5px] sm:text-[10.5px] font-medium tracking-[0.22em] text-[#d5d8df] uppercase"
              >
                {theme.code}
              </p>

              <h1
                ref={wallHeadingRef}
                tabIndex={-1}
                lang="en"
                className="mt-1 font-editorial text-[2.2rem] sm:text-[2.75rem] xl:text-[3.35rem] font-medium leading-[0.98] tracking-[-0.015em] text-[#faf8f4] outline-none"
              >
                <span>{theme.enPrefix} </span>
                <em className="italic font-semibold text-[var(--basalt-accent)]">
                  {theme.enItalic}
                </em>
                <span> {theme.enSuffix}</span>
              </h1>

              <p
                dir="rtl"
                className="mt-1.5 text-left text-[12px] sm:text-[13.5px] leading-snug text-[#dedce0] line-clamp-1"
              >
                {theme.arTitle} — {theme.arSubtitle}
              </p>

              {!isDesktopWall && (
                <button
                  type="button"
                  onClick={() => products.length > 0 && openNiche(safePage * 5)}
                  onPointerDown={startHoldCloser}
                  onPointerUp={cancelHoldCloser}
                  onPointerLeave={cancelHoldCloser}
                  onPointerCancel={cancelHoldCloser}
                  className="pointer-events-auto mt-3.5 w-fit text-left text-[9.5px] sm:text-[10.5px] font-medium tracking-[0.2em] text-[#9b9fa8] uppercase transition-colors hover:text-[#e8e3d9]"
                >
                  <span lang="en">TOUCH A NICHE TO COME CLOSER</span>{" "}
                  <span dir="rtl" lang="ar" className="tracking-normal text-[#adb1ba]">
                    · المس أي منتج للاقتراب
                  </span>
                </button>
              )}
            </div>

            {isDesktopWall && (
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
                  className="text-right text-[10.5px] font-medium tracking-[0.2em] text-[#9b9fa8] uppercase transition-colors hover:text-[#e8e3d9]"
                >
                  <span lang="en">TOUCH A NICHE TO COME CLOSER</span>{" "}
                  <span dir="rtl" lang="ar" className="tracking-normal text-[#adb1ba]">
                    · اضغط على أي منتج للاقتراب
                  </span>
                </button>
              </div>
            )}
          </motion.footer>
        )}
      </AnimatePresence>

      {/* =====================================================================
       * 4. SEAMLESS BASALTE EDITORIAL DETAIL OVERLAY (No Popup Card!)
       * Soft obsidian gradient veil reveals beneath/beside the real zoomed
       * stone alcove, with staggered editorial typography & smooth swipe/arrows.
       * ===================================================================== */}
      <AnimatePresence>
        {focusedProduct && focusedIndex !== null && (
          <motion.div
            key="basalt-focused-layer"
            role="dialog"
            aria-modal="true"
            aria-labelledby="basalt-focused-title"
            initial={{ opacity: 0 }}
            animate={{
              opacity: 1,
              transition: { duration: prefersReducedMotion ? 0.12 : 0.36, ease: SILK_EASE },
            }}
            exit={{
              opacity: 0,
              transition: { duration: prefersReducedMotion ? 0.1 : 0.22, delay: 0, ease: SILK_EASE },
            }}
            onTouchStart={handleDetailTouchStart}
            onTouchEnd={handleDetailTouchEnd}
            className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-end md:flex-row md:items-center md:justify-end"
          >
            {/* Seamless Gradient Vignette Veil — keeps zoomed rock alcove 100% pure & un-blurred */}
            <motion.div
              aria-hidden="true"
              initial={{ opacity: 0 }}
              animate={{
                opacity: 1,
                transition: {
                  duration: prefersReducedMotion ? 0.12 : 0.52,
                  delay: prefersReducedMotion ? 0 : 0.12,
                  ease: SILK_EASE,
                },
              }}
              exit={{
                opacity: 0,
                transition: { duration: prefersReducedMotion ? 0.1 : 0.22, delay: 0, ease: SILK_EASE },
              }}
              style={{
                background: isDesktopWall
                  ? "linear-gradient(270deg, #040406 0%, rgba(4,4,6,0.96) 38%, rgba(4,4,6,0.74) 52%, rgba(4,4,6,0.16) 66%, transparent 78%)"
                  : "linear-gradient(0deg, #040406 0%, #040406 37%, rgba(4,4,6,0.94) 41.5%, rgba(4,4,6,0.22) 48%, transparent 56%)",
              }}
              className="pointer-events-none fixed inset-0"
            />

            {/* Tap Zone over the zoomed alcove itself to smoothly pull back to the wall */}
            <button
              type="button"
              aria-label="العودة للجدار الصخري"
              onClick={closeNiche}
              className="pointer-events-auto fixed inset-x-0 top-[76px] bottom-[43%] md:inset-y-[76px] md:left-0 md:right-[48%] cursor-zoom-out bg-transparent border-0"
            />

            {/* Editorial Product Copy & Controls (Bottom on Phone, Right on Desktop) */}
            <div
              dir="ltr"
              className="pointer-events-auto relative z-10 flex w-full max-h-[47dvh] flex-col justify-between overflow-y-auto overscroll-y-contain px-6 pb-[max(1.15rem,env(safe-area-inset-bottom))] pt-2 md:max-h-[82dvh] md:w-[48%] md:max-w-[540px] md:px-10 md:py-8 xl:px-14"
            >
              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={`detail-copy-${focusedProduct.id}`}
                  initial={
                    prefersReducedMotion
                      ? { opacity: 0 }
                      : isPanningBetweenNiches
                        ? { opacity: 0, x: slideDir >= 0 ? 18 : -18 }
                        : { opacity: 0, y: 16 }
                  }
                  animate={{ opacity: 1, x: 0, y: 0 }}
                  exit={
                    prefersReducedMotion
                      ? { opacity: 0 }
                      : { opacity: 0, y: 8, transition: { duration: 0.18, ease: SILK_EASE } }
                  }
                  transition={{
                    duration: prefersReducedMotion ? 0.12 : 0.44,
                    delay: prefersReducedMotion ? 0 : isPanningBetweenNiches ? 0.08 : 0.28,
                    ease: CINEMA_EASE,
                  }}
                  className="space-y-2 sm:space-y-3"
                >
                  {/* Eyebrow: N°02 · BRAND */}
                  <p
                    lang="en"
                    className="text-[10px] sm:text-[11px] font-medium tracking-[0.22em] text-[#cbb69b] uppercase"
                  >
                    N°{pad2(focusedIndex + 1)} · {focusedProduct.brand}
                  </p>

                  {/* Editorial Serif Name ("Rose Lune" aesthetic) */}
                  <h2
                    id="basalt-focused-title"
                    ref={focusedHeadingRef}
                    tabIndex={-1}
                    dir={hasArabicScript(focusedProduct.name) ? "rtl" : "ltr"}
                    className={cn(
                      "font-editorial text-[2rem] sm:text-[2.55rem] md:text-[3rem] leading-[1.02] tracking-[-0.015em] text-[#faf7f2] outline-none text-left",
                      hasArabicScript(focusedProduct.name) ? "font-semibold" : "font-normal"
                    )}
                  >
                    {renderEditorialProductName(focusedProduct.name)}
                  </h2>

                  {/* Crisp 2-line Editorial Description */}
                  <p
                    dir={hasArabicScript(focusedProduct.description) ? "rtl" : "ltr"}
                    className="text-left text-[12px] sm:text-[13.5px] leading-relaxed text-[#cfc9bf] line-clamp-2 md:line-clamp-3"
                  >
                    {focusedProduct.description}
                  </p>

                  {/* Price + Servings / Variants Row */}
                  {(() => {
                    const catalogPool =
                      (utils.products.all.getData() as BasaltWallProduct[] | undefined) ?? products;
                    const focusedServings = extractServingsLabel(focusedProduct);
                    const focusedVariants = findServingVariants(focusedProduct, catalogPool);
                    return (
                      <>
                        <div className="flex flex-wrap items-baseline gap-2.5 pt-0.5">
                          <span className="tabular-price font-sans text-[1.25rem] sm:text-[1.45rem] font-semibold tracking-tight text-white">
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
                              className="inline-flex items-center rounded-full border border-[#f2ca50]/45 bg-[#f2ca50]/12 px-2 py-0.5 text-[10.5px] font-bold text-[#f5d471] tabular-price"
                            >
                              {focusedServings}
                            </span>
                          )}
                          <span className="text-[10px] font-medium tracking-[0.16em] text-[#a99e90] uppercase">
                            ·{" "}
                            {focusedProduct.colorway
                              ? `${focusedProduct.category} · ${focusedProduct.colorway}`
                              : focusedProduct.category}
                          </span>
                        </div>

                        {focusedVariants.length > 1 && (
                          <div dir="rtl" className="flex flex-wrap items-center gap-1.5 pt-0.5">
                            <span className="text-[10.5px] font-semibold text-[#b9b0a1] ml-1">
                              السيرفات:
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
                                    const targetIdx = products.findIndex(
                                      (p) => p.id === variant.product.id
                                    );
                                    if (targetIdx >= 0) {
                                      const targetPage = Math.floor(targetIdx / 5);
                                      if (targetPage !== wallPage) setWallPage(targetPage);
                                      setSlideDir(targetIdx < focusedIndex ? -1 : 1);
                                      setFocusedIndex(targetIdx);
                                    } else {
                                      setLocation(`/products/${variant.product.slug}`);
                                    }
                                  }}
                                  className={cn(
                                    "inline-flex min-h-[27px] items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10.5px] font-bold tabular-price transition-all active:scale-95",
                                    isCurrent
                                      ? "border-[#f2ca50] bg-[#f2ca50] text-[#110d02]"
                                      : "border-[#f2ca50]/35 bg-[#f2ca50]/10 text-[#f5d471] hover:border-[#f2ca50]/70"
                                  )}
                                >
                                  <span>{variant.servingsLabel}</span>
                                  {!isCurrent && (
                                    <span className="text-[9.5px] opacity-80">
                                      · {formatEgp(variant.product.price)}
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

                  {/* Compact Scrollable Flavor Pills (when product has flavors) */}
                  {Array.isArray(focusedProduct.flavors) &&
                    focusedProduct.flavors.filter(Boolean).length > 0 && (
                      <div
                        dir="rtl"
                        className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pt-0.5"
                      >
                        {focusedProduct.flavors.filter(Boolean).map((fl) => {
                          const flStock = getFlavorStock(
                            typeof focusedProduct.stock === "number" ? focusedProduct.stock : 10,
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
                                "shrink-0 min-h-[26px] rounded-full border px-2.5 py-0.5 text-[10.5px] font-medium transition-colors",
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

                  {/* Signature BASALTE Editorial CTA ("ADD TO BAG →") + Favorite + Details */}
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
                      <div className="flex flex-wrap items-center justify-between gap-3 pt-1.5">
                        <div className="flex items-center gap-3">
                          <button
                            type="button"
                            disabled={isAdding || isOos}
                            onClick={handleFocusedAddToBag}
                            className={cn(
                              "group inline-flex min-h-[38px] items-center gap-2.5 border-b pb-1.5 text-[12px] font-semibold tracking-[0.2em] uppercase transition-all",
                              isOos
                                ? "cursor-not-allowed border-red-400/30 text-red-300/70"
                                : added
                                  ? "border-emerald-400 text-emerald-300"
                                  : "border-white/65 text-[#faf7f2] hover:border-[var(--basalt-accent)] hover:text-[var(--basalt-accent)] active:scale-[0.98]"
                            )}
                          >
                            {isOos ? (
                              <span dir="rtl" className="tracking-normal">
                                نفذت الكمية
                              </span>
                            ) : added ? (
                              <>
                                <Check className="size-3.5" />
                                <span dir="rtl" className="tracking-normal">
                                  تمت الإضافة للسلة
                                </span>
                              </>
                            ) : (
                              <>
                                <span lang="en">ADD TO BAG</span>
                                <ArrowRight className="size-3.5 transition-transform duration-300 group-hover:translate-x-1" />
                              </>
                            )}
                          </button>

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
                              "flex size-8 items-center justify-center rounded-full border transition-colors",
                              isFavorite(focusedProduct.id)
                                ? "border-[var(--basalt-accent)]/75 bg-[var(--basalt-accent)]/15 text-[var(--basalt-accent)]"
                                : "border-white/15 bg-white/[0.04] text-white/70 hover:border-white/35 hover:text-white"
                            )}
                          >
                            <Heart
                              className={cn(
                                "size-3.5",
                                isFavorite(focusedProduct.id) && "fill-current"
                              )}
                            />
                          </button>
                        </div>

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
                          className="inline-flex min-h-[34px] items-center gap-1 text-[11px] font-medium text-[#b2ada5] transition-colors hover:text-white"
                        >
                          <span>التفاصيل والباقات</span>
                          <ArrowUpLeft className="size-3.5" />
                        </Link>
                      </div>
                    );
                  })()}
                </motion.div>
              </AnimatePresence>

              {/* Bottom Bar: ← BACK TO THE WALL  |  02 / 05   (<) (>) */}
              <motion.div
                initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 6, transition: { duration: 0.16 } }}
                transition={{
                  duration: prefersReducedMotion ? 0.12 : 0.4,
                  delay: prefersReducedMotion ? 0 : 0.32,
                  ease: CINEMA_EASE,
                }}
                className="mt-3 flex items-center justify-between border-t border-white/[0.1] pt-3"
              >
                <button
                  type="button"
                  onClick={closeNiche}
                  className="group inline-flex min-h-[36px] items-center gap-2 text-[10px] font-medium tracking-[0.2em] text-[#b4afa7] uppercase transition-colors hover:text-white"
                >
                  <ArrowLeft className="size-3.5 transition-transform duration-300 group-hover:-translate-x-1" />
                  <span lang="en">BACK TO THE WALL</span>
                </button>

                <div className="flex items-center gap-2">
                  <span className="tabular-price mr-1 text-[10.5px] font-medium tracking-[0.16em] text-[#c2bdb5]">
                    {pad2(focusedIndex + 1)} / {pad2(products.length)}
                  </span>

                  <button
                    type="button"
                    disabled={products.length <= 1}
                    onClick={() => stepFocused(-1)}
                    aria-label="المنتج السابق"
                    className="flex size-8 items-center justify-center rounded-full border border-white/18 bg-white/[0.04] text-[#edeae4] transition-colors hover:border-white/45 hover:bg-white/[0.12] active:scale-95 disabled:opacity-30"
                  >
                    <ChevronLeft className="size-3.5" />
                  </button>

                  <button
                    type="button"
                    disabled={products.length <= 1}
                    onClick={() => stepFocused(1)}
                    aria-label="المنتج التالي"
                    className="flex size-8 items-center justify-center rounded-full border border-white/18 bg-white/[0.04] text-[#edeae4] transition-colors hover:border-white/45 hover:bg-white/[0.12] active:scale-95 disabled:opacity-30"
                  >
                    <ChevronRight className="size-3.5" />
                  </button>
                </div>
              </motion.div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* =====================================================================
       * 5. SLIDE-OVER COLLECTION PANEL
       * ===================================================================== */}
      <AnimatePresence>
        {collectionPanelOpen && (
          <>
            <motion.div
              key="panel-scrim"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.22 }}
              onClick={() => setCollectionPanelOpen(false)}
              className="fixed inset-0 z-40 bg-black/70"
            />

            <motion.aside
              key="collection-panel"
              role="dialog"
              aria-modal="true"
              aria-labelledby="basalt-panel-title"
              initial={prefersReducedMotion ? { opacity: 0 } : { x: "100%", opacity: 0.6 }}
              animate={{ x: 0, opacity: 1 }}
              exit={prefersReducedMotion ? { opacity: 0 } : { x: "100%", opacity: 0.6 }}
              transition={{ duration: prefersReducedMotion ? 0.14 : 0.36, ease: CINEMA_EASE }}
              className="basalt-collection-panel fixed inset-y-0 right-0 z-50 flex w-full max-w-[440px] flex-col overflow-y-auto overscroll-y-contain border-l border-white/10 px-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-[max(1.25rem,env(safe-area-inset-top))] text-[#f5efe6] shadow-[-20px_0_60px_rgba(0,0,0,0.85)]"
            >
              <div dir="ltr" className="flex items-start justify-between gap-4">
                <div>
                  <p
                    lang="en"
                    className="text-[10.5px] font-medium tracking-[0.22em] text-[#b8a58e] uppercase"
                  >
                    A2Z / {selectedCategories[0] ? "CURATED WALL" : "COLLECTION N°1"}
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
    </div>,
    document.body
  );
}
