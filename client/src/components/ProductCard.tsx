import { memo, useEffect, useMemo, useState } from "react";
import { Star, Heart, Plus, Check } from "lucide-react";
import { Link } from "wouter";
import { cn } from "@/lib/utils";
import { trpc } from "@/lib/trpc";
import { useCart } from "@/contexts/CartContext";
import { useFavorites } from "@/contexts/FavoritesContext";
import { decodeImageImmediately } from "@/lib/instantNavigation";
import { formatPackWithFlavor, pickFirstInStockFlavor } from "@shared/packPricing";
import {
  extractServingsCount,
  extractServingsLabel,
  findServingVariants,
} from "@shared/servingVariants";
import { LuxuryStudioImage } from "@/components/LuxuryStudioImage";
import { resolveStorefrontTransparentCutoutUrl } from "@/lib/studioCutoutEngine";

export { extractServingsCount, extractServingsLabel, findServingVariants };

export type ProductCardItem = {
  id: number;
  name: string;
  brand: string;
  slug: string;
  price: number;
  compareAtPrice: number | null;
  imageUrl: string;
  nicheImageUrl?: string | null;
  category: string;
  colorway: string | null;
  rating: number;
  reviewCount: number;
  isNew: number;
  isBestSeller: number;
  nutritionFacts?: string | null;
  stock?: number;
  flavors?: string[];
  flavorStocks?: Record<string, number>;
  allowPackDiscount?: boolean;
};

const egpFormatter = new Intl.NumberFormat("ar-EG", {
  maximumFractionDigits: 0,
});

export function formatEgp(value: number) {
  return `${egpFormatter.format(value)} ج.م`;
}

function getSpecPills(product: ProductCardItem, hasServings: boolean): string[] {
  const pills: string[] = [];
  if (product.colorway) {
    const parts = product.colorway
      .split(/[—–\-•|]/)
      .map((s) => s.trim())
      .filter(Boolean);
    const chosen = hasServings
      ? parts.find((p) => !/(?:حصة|حصص|سيرف|سرف|servings?)/i.test(p))
      : parts[0];
    if (chosen) pills.push(chosen.slice(0, 18));
  }
  if (product.category && pills.length < 2) {
    pills.push(product.category);
  }
  if (pills.length < 2 && !hasServings) {
    pills.push("أصلي 100%");
  }
  return pills.slice(0, 2);
}

export const ProductCard = memo(function ProductCard({
  product,
  eager = false,
}: {
  product: ProductCardItem;
  eager?: boolean;
}) {
  const utils = trpc.useUtils();
  const { data: allCatalogProducts } = trpc.products.all.useQuery(undefined, {
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });

  const [selectedVariantId, setSelectedVariantId] = useState<number>(product.id);
  useEffect(() => {
    setSelectedVariantId(product.id);
  }, [product.id]);

  const servingVariants = useMemo(
    () => findServingVariants<ProductCardItem>(product, allCatalogProducts as ProductCardItem[] | undefined),
    [product, allCatalogProducts]
  );

  const activeProduct = useMemo(() => {
    if (selectedVariantId === product.id || servingVariants.length === 0) return product;
    return servingVariants.find((v) => v.product.id === selectedVariantId)?.product ?? product;
  }, [product, selectedVariantId, servingVariants]);

  const discount =
    activeProduct.compareAtPrice && activeProduct.compareAtPrice > activeProduct.price
      ? Math.round((1 - activeProduct.price / activeProduct.compareAtPrice) * 100)
      : null;

  const { addItem, isAdding } = useCart();
  const { isFavorite, toggleFavorite } = useFavorites();
  const [justAdded, setJustAdded] = useState(false);

  const favorited = isFavorite(activeProduct.id);
  const servingsLabel = extractServingsLabel(activeProduct);
  const specPills = getSpecPills(activeProduct, Boolean(servingsLabel));
  const stock = typeof activeProduct.stock === "number" ? activeProduct.stock : 10;
  const isOutOfStock = stock <= 0;
  const isLowStock = stock > 0 && stock <= 3;

  const badgeLabel = isOutOfStock
    ? "نفذت الكمية"
    : discount && discount >= 5
    ? `خصم ${discount}%`
    : activeProduct.isBestSeller === 1
    ? "الأكثر مبيعاً"
    : activeProduct.isNew === 1
    ? "جديد"
    : "حصري";

  const handleQuickAdd = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (isOutOfStock) return;
    const defaultFlavor = pickFirstInStockFlavor(activeProduct.flavors, activeProduct.flavorStocks);
    addItem(activeProduct.id, formatPackWithFlavor("عبوة واحدة", defaultFlavor));
    setJustAdded(true);
    window.setTimeout(() => setJustAdded(false), 1200);
  };

  const handleFavorite = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    toggleFavorite(activeProduct.id, activeProduct.name);
  };

  const handleWarmProduct = () => {
    const cutout = resolveStorefrontTransparentCutoutUrl(activeProduct.imageUrl, activeProduct.nicheImageUrl);
    decodeImageImmediately(cutout || activeProduct.imageUrl);
    const full = utils.products.all.getData()?.find((p) => p.id === activeProduct.id);
    if (full && !utils.products.bySlug.getData({ slug: activeProduct.slug })) {
      utils.products.bySlug.setData({ slug: activeProduct.slug }, full);
    }
  };

  return (
    <Link
      href={`/products/${activeProduct.slug}`}
      onPointerEnter={handleWarmProduct}
      onTouchStart={handleWarmProduct}
      className={cn(!eager && "cv-auto", "block h-full")}
    >
      <article className="luxury-card gpu-layer group relative flex h-full flex-col overflow-hidden rounded-2xl p-3 sm:p-3.5">
        {/* Subtle warm gold corner sheen */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-10 -right-10 size-28 rounded-full bg-[radial-gradient(circle,rgba(242,202,80,0.16),transparent_70%)]"
        />

        {/* Top Row: Luxury Badge + Favorite Heart */}
        <div className="relative z-10 mb-2.5 flex items-center justify-between gap-1.5">
          <span
            className={cn(
              "inline-flex items-center rounded-full border px-2.5 py-0.5 text-[10px] sm:text-[11px] font-bold",
              isOutOfStock
                ? "border-destructive/50 bg-destructive/20 text-destructive"
                : discount
                ? "border-primary/40 bg-primary/15 text-primary"
                : "border-primary/20 bg-secondary/90 text-primary"
            )}
          >
            {badgeLabel}
          </span>

          <button
            type="button"
            aria-label={favorited ? `إزالة ${activeProduct.name} من المفضلة` : `أضف ${activeProduct.name} للمفضلة`}
            aria-pressed={favorited}
            onClick={handleFavorite}
            className={cn(
              "flex size-7 sm:size-8 items-center justify-center rounded-full border transition-all active:scale-90",
              favorited
                ? "border-primary/50 bg-primary/15 text-primary"
                : "border-border bg-background/60 text-muted-foreground hover:border-primary/40 hover:text-primary"
            )}
          >
            <Heart className={cn("size-3.5 sm:size-4 transition-transform", favorited && "fill-primary scale-110")} />
          </button>
        </div>

        {/* Product Image 2K Luxury Obsidian Studio Stage */}
        <div className="relative mb-3 aspect-square w-full overflow-hidden rounded-xl border border-primary/20 bg-[#050609] shadow-[inset_0_1px_0_rgba(255,244,214,0.08)]">
          <LuxuryStudioImage
            imageUrl={activeProduct.imageUrl}
            nicheImageUrl={activeProduct.nicheImageUrl}
            alt={activeProduct.name}
            eager={eager}
            isOutOfStock={isOutOfStock}
            variant="card"
          />
          {isOutOfStock && (
            <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/45">
              <span className="rounded-full border border-destructive/60 bg-black/85 px-3.5 py-1 text-xs font-extrabold text-red-400 shadow-lg">
                نفذت الكمية
              </span>
            </div>
          )}
          {isLowStock && (
            <span className="absolute bottom-2 right-2 z-20 rounded-full border border-amber-500/50 bg-black/80 px-2 py-0.5 text-[10px] font-bold text-amber-400">
              آخر {stock} عبوات
            </span>
          )}
        </div>

        {/* Rating + Brand */}
        <div className="mb-1 flex items-center justify-between gap-1">
          <span className="flex items-center gap-1 text-[11px] sm:text-xs">
            <Star className="size-3.5 fill-primary text-primary shrink-0" />
            <span className="font-bold text-foreground tabular-price">{(activeProduct.rating / 10).toFixed(1)}</span>
            {activeProduct.reviewCount > 0 && (
              <span className="text-muted-foreground text-[10px]">({activeProduct.reviewCount})</span>
            )}
          </span>
          <span className="truncate text-[10px] font-semibold uppercase tracking-wider text-primary/85">
            {activeProduct.brand}
          </span>
        </div>

        {/* Product Title */}
        <h3 className="font-serif text-sm sm:text-[15px] font-bold leading-snug text-foreground line-clamp-2">
          {activeProduct.name}
        </h3>

        {/* Spec Pills + Interactive Servings Selector */}
        <div className="mt-2 mb-3 flex flex-wrap items-center gap-1">
          {servingVariants.length > 1 ? (
            servingVariants.map((variant) => {
              const isSelected = variant.product.id === activeProduct.id;
              return (
                <button
                  key={variant.product.id}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setSelectedVariantId(variant.product.id);
                  }}
                  className={cn(
                    "inline-flex items-center rounded-md border px-2 py-0.5 text-[10px] font-extrabold tabular-price transition-all active:scale-95",
                    isSelected
                      ? "border-primary bg-primary text-primary-foreground shadow-[0_0_10px_rgba(242,202,80,0.35)]"
                      : "border-primary/35 bg-primary/10 text-primary hover:bg-primary/25"
                  )}
                >
                  {variant.servingsLabel}
                </button>
              );
            })
          ) : servingsLabel ? (
            <span className="inline-flex items-center rounded-md border border-primary/40 bg-primary/15 px-2 py-0.5 text-[10px] font-extrabold text-primary tabular-price">
              {servingsLabel}
            </span>
          ) : null}
          {specPills.map((pill) => (
            <span
              key={pill}
              className="rounded-md border border-primary/12 bg-secondary/80 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground"
            >
              {pill}
            </span>
          ))}
        </div>

        {/* Price + Gold CTA Pill */}
        <div className="mt-auto flex items-end justify-between gap-1.5 border-t border-primary/10 pt-2.5">
          <div className="flex flex-col min-w-0">
            {activeProduct.compareAtPrice && activeProduct.compareAtPrice > activeProduct.price && (
              <span className="tabular-price text-[10px] sm:text-[11px] text-muted-foreground line-through leading-tight">
                {formatEgp(activeProduct.compareAtPrice)}
              </span>
            )}
            <span className="tabular-price text-sm sm:text-base font-extrabold text-primary truncate">
              {formatEgp(activeProduct.price)}
            </span>
          </div>

          <button
            type="button"
            disabled={isAdding || isOutOfStock}
            aria-label={isOutOfStock ? `${activeProduct.name} نفذت الكمية` : `أضف ${activeProduct.name} إلى السلة`}
            onClick={handleQuickAdd}
            className={cn(
              "inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 sm:px-3.5 py-1.5 text-[11px] sm:text-xs font-bold disabled:cursor-not-allowed",
              isOutOfStock
                ? "border border-destructive/40 bg-destructive/15 text-destructive opacity-80"
                : "btn-luxury-gold disabled:opacity-60"
            )}
          >
            {isOutOfStock ? (
              <span>نفذت</span>
            ) : justAdded ? (
              <>
                <Check className="size-3.5" />
                <span>تمت</span>
              </>
            ) : (
              <>
                <span>أضف</span>
                <Plus className="size-3.5" />
              </>
            )}
          </button>
        </div>
      </article>
    </Link>
  );
});
