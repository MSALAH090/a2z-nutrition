import { useState, useMemo, useEffect } from "react";
import {
  Star,
  ShoppingCart,
  ArrowRight,
  ShieldCheck,
  Truck,
  Heart,
  Sparkles,
  FlaskConical,
  Check,
  MessageCircle,
} from "lucide-react";
import { Link, useParams } from "wouter";
import { SiteHeader } from "@/components/SiteHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { CartSheet } from "@/components/CartSheet";
import {
  ProductCard,
  formatEgp,
  extractServingsLabel,
  findServingVariants,
} from "@/components/ProductCard";
import { LuxuryStudioImage } from "@/components/LuxuryStudioImage";
import { ProductReviewsSection } from "@/components/ProductReviewsSection";
import { Button } from "@/components/ui/button";
import { trpc } from "@/lib/trpc";
import { useCart } from "@/contexts/CartContext";
import { useFavorites } from "@/contexts/FavoritesContext";
import { cn } from "@/lib/utils";
import { usePageSeo } from "@/lib/seo";
import {
  PACK_OPTIONS,
  formatPackWithFlavor,
  getAvailablePackOptions,
  getFlavorStock,
  getPackUnitPrice,
  getMaxPackQuantity,
  getPackUnits,
  pickFirstInStockFlavor,
} from "@shared/packPricing";

export default function ProductDetail() {
  const { slug } = useParams<{ slug: string }>();
  const { data: allProducts = [] } = trpc.products.all.useQuery(undefined, {
    staleTime: 60_000,
    refetchOnWindowFocus: true,
  });
  const liveCatalogProduct = allProducts.find((p) => p.slug === slug);

  const { data: fetchedProduct, isLoading } = trpc.products.bySlug.useQuery(
    { slug: slug || "" },
    {
      enabled: !!slug && !liveCatalogProduct,
      staleTime: 60_000,
      refetchOnWindowFocus: true,
    }
  );
  const product = liveCatalogProduct ?? fetchedProduct;
  const { data: storeConfig } = trpc.settings.storeConfig.useQuery(undefined, {
    refetchOnWindowFocus: false,
  });
  const { data: paymentInfo } = trpc.settings.paymentInfo.useQuery(undefined, {
    refetchOnWindowFocus: false,
  });
  const freeShippingThreshold = storeConfig?.freeShippingThreshold ?? 500;
  const rawWa = (paymentInfo?.whatsappNumber || "").replace(/\D/g, "");
  const whatsappPhone = rawWa.startsWith("0") && rawWa.length === 11 ? `2${rawWa}` : rawWa;
  const { addItem, isAdding } = useCart();
  const { isFavorite, toggleFavorite } = useFavorites();

  const [selectedSize, setSelectedSize] = useState("عبوة واحدة");
  const [selectedFlavor, setSelectedFlavor] = useState("");
  const [activeImageIdx, setActiveImageIdx] = useState(0);
  const [quantity, setQuantity] = useState(1);

  const productFlavors = useMemo(
    () => (Array.isArray(product?.flavors) ? product.flavors.filter(Boolean) : []),
    [product?.flavors]
  );

  const galleryList = useMemo(() => {
    if (!product) return [];
    const extras = Array.isArray(product.galleryImages) ? product.galleryImages : [];
    const seen = new Set<string>();
    const result: string[] = [];
    for (const url of [product.imageUrl, ...extras]) {
      if (url && !seen.has(url)) {
        seen.add(url);
        result.push(url);
      }
    }
    return result;
  }, [product]);

  useEffect(() => {
    setActiveImageIdx(0);
    setQuantity(1);
    setSelectedFlavor(
      pickFirstInStockFlavor(productFlavors, product?.flavorStocks) || productFlavors[0] || ""
    );
  }, [product?.id, productFlavors, product?.flavorStocks]);

  const productJsonLd = useMemo(() => {
    if (!product) return null;
    const stockVal = typeof product.stock === "number" ? product.stock : 10;
    return {
      "@context": "https://schema.org",
      "@type": "Product",
      name: product.name,
      description: product.description,
      image: product.imageUrl.startsWith("data:") ? undefined : product.imageUrl,
      brand: {
        "@type": "Brand",
        name: product.brand,
      },
      offers: {
        "@type": "Offer",
        priceCurrency: "EGP",
        price: product.price,
        availability:
          stockVal > 0 ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
      },
      ...(product.reviewCount > 0
        ? {
            aggregateRating: {
              "@type": "AggregateRating",
              ratingValue: Number((product.rating / 10).toFixed(1)),
              reviewCount: product.reviewCount,
            },
          }
        : {}),
    };
  }, [product]);

  usePageSeo({
    title: product
      ? `${product.name} (${formatEgp(product.price)}) — A2Z`
      : "تفاصيل المنتج — A2Z",
    description: product?.description,
    image: product?.imageUrl,
    type: "product",
    jsonLd: productJsonLd,
  });

  if (isLoading) {
    return (
      <div className="min-h-dvh bg-background">
        <SiteHeader />
        <div className="mx-auto max-w-7xl px-4 pt-28">
          <div className="animate-pulse grid grid-cols-1 gap-8 md:grid-cols-2">
            <div className="aspect-square rounded-3xl bg-card border border-primary/10" />
            <div className="space-y-4 pt-4">
              <div className="h-5 w-28 rounded bg-card" />
              <div className="h-9 w-3/4 rounded bg-card" />
              <div className="h-6 w-40 rounded bg-card" />
              <div className="h-24 w-full rounded-xl bg-card" />
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (!product) {
    return (
      <div className="min-h-dvh bg-background">
        <SiteHeader />
        <div className="mx-auto max-w-md px-4 pt-32 pb-20 text-center">
          <div className="luxury-card rounded-3xl p-8">
            <h1 className="font-serif text-2xl font-extrabold">مقدرناش نلاقي المنتج</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              المنتج اللي بتدور عليه غير متاح حالياً
            </p>
            <Link href="/store">
              <Button className="btn-luxury-gold mt-6 rounded-xl px-6">
                <ArrowRight className="ml-1.5 size-4" />
                ارجع للمتجر
              </Button>
            </Link>
          </div>
        </div>
        <SiteFooter />
      </div>
    );
  }

  const discount =
    product.compareAtPrice && product.compareAtPrice > product.price
      ? Math.round((1 - product.price / product.compareAtPrice) * 100)
      : null;

  const favorited = isFavorite(product.id);
  const stock = typeof product.stock === "number" ? product.stock : 10;
  const effectiveFlavor =
    productFlavors.length > 0
      ? productFlavors.includes(selectedFlavor)
        ? selectedFlavor
        : pickFirstInStockFlavor(productFlavors, product.flavorStocks) || productFlavors[0]
      : "";
  const activeStock = getFlavorStock(stock, effectiveFlavor, product.flavorStocks);
  const isOutOfStock = stock <= 0 || activeStock <= 0;
  const allowPack = product.allowPackDiscount !== false;
  const availablePacks = getAvailablePackOptions(allowPack);
  const activePackUnits = getPackUnits(selectedSize);
  const effectiveSelectedSize =
    !allowPack || activeStock < activePackUnits ? PACK_OPTIONS[0].label : selectedSize;
  const packUnitPrice = getPackUnitPrice(effectiveSelectedSize, product.price, allowPack);
  const maxOrderQty = isOutOfStock
    ? 1
    : Math.max(1, getMaxPackQuantity(effectiveSelectedSize, activeStock, 10));
  const safeQuantity = Math.min(quantity, maxOrderQty);
  const cartSizeLabel = formatPackWithFlavor(effectiveSelectedSize, effectiveFlavor);

  const handleAddToCart = () => {
    if (isOutOfStock) return;
    addItem(product.id, cartSizeLabel, safeQuantity);
  };

  return (
    <div className="min-h-dvh bg-background">
      <SiteHeader />
      <CartSheet />

      <main className="pt-[calc(4.75rem+env(safe-area-inset-top,0px))] md:pt-[calc(5.5rem+env(safe-area-inset-top,0px))] pb-12">
        <div className="mx-auto max-w-7xl px-4 md:px-8">
          {/* Breadcrumb */}
          <nav className="mb-6 flex items-center gap-2 text-xs sm:text-sm text-muted-foreground">
            <Link href="/">
              <span className="transition-colors hover:text-primary">الرئيسية</span>
            </Link>
            <span>/</span>
            <Link href="/store">
              <span className="transition-colors hover:text-primary">المتجر</span>
            </Link>
            <span>/</span>
            <span className="text-foreground font-medium truncate">{product.name}</span>
          </nav>

          <div className="grid grid-cols-1 gap-8 md:grid-cols-2 md:gap-12">
            {/* Luxury Product Gallery Stage */}
            <div className="relative">
              <div className="luxury-hero-card overflow-hidden rounded-[1.75rem] p-3">
                <div className="relative aspect-square overflow-hidden rounded-2xl bg-[#050609]">
                  {activeImageIdx === 0 ? (
                    <LuxuryStudioImage
                      imageUrl={product.imageUrl}
                      nicheImageUrl={product.nicheImageUrl}
                      alt={product.name}
                      eager
                      isOutOfStock={isOutOfStock}
                      variant="hero"
                    />
                  ) : (
                    <img
                      src={galleryList[activeImageIdx] || product.imageUrl}
                      alt={product.name}
                      fetchPriority="high"
                      decoding="async"
                      className="h-full w-full object-cover transition-opacity duration-200"
                    />
                  )}
                </div>
                <div className="mt-3 h-1 w-full rounded-full bg-gradient-to-r from-transparent via-primary/50 to-transparent" />

                {galleryList.length > 1 && (
                  <div className="mt-3 flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
                    {galleryList.map((imgUrl, idx) => (
                      <button
                        key={imgUrl}
                        type="button"
                        onClick={() => setActiveImageIdx(idx)}
                        aria-label={`عرض الصورة ${idx + 1}`}
                        className={cn(
                          "size-16 shrink-0 overflow-hidden rounded-xl border-2 bg-[#0c0e12] transition-all",
                          idx === activeImageIdx
                            ? "border-primary shadow-[0_0_14px_rgba(242,202,80,0.35)] scale-[1.03]"
                            : "border-primary/15 opacity-65 hover:opacity-100"
                        )}
                      >
                        <img
                          src={imgUrl}
                          alt={`${product.name} - ${idx + 1}`}
                          loading="lazy"
                          decoding="async"
                          className="h-full w-full object-cover"
                        />
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Badges */}
              <div className="absolute right-6 top-6 flex flex-col gap-2">
                {product.isNew === 1 && (
                  <span className="gold-gradient rounded-full px-3 py-1 text-xs font-extrabold shadow-md">
                    إصدار جديد
                  </span>
                )}
                {product.isBestSeller === 1 && (
                  <span className="rounded-full border border-primary/40 bg-background/90 px-3 py-1 text-xs font-bold text-primary backdrop-blur-sm">
                    الأكثر مبيعاً
                  </span>
                )}
                {discount && (
                  <span className="rounded-full bg-destructive px-3 py-1 text-xs font-bold text-destructive-foreground shadow-md">
                    خصم {discount}%
                  </span>
                )}
              </div>

              {/* Favorite toggle */}
              <button
                type="button"
                aria-label={favorited ? "إزالة من المفضلة" : "حفظ في المفضلة"}
                onClick={() => toggleFavorite(product.id, product.name)}
                className={cn(
                  "absolute left-6 top-6 flex size-11 items-center justify-center rounded-full border backdrop-blur-md transition-all active:scale-90",
                  favorited
                    ? "border-primary bg-primary/20 text-primary shadow-[0_0_16px_rgba(242,202,80,0.3)]"
                    : "border-primary/25 bg-background/80 text-muted-foreground hover:text-primary"
                )}
              >
                <Heart className={cn("size-5", favorited && "fill-primary")} />
              </button>
            </div>

            {/* Product Details Column */}
            <div className="flex flex-col">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 rounded-full border border-primary/30 bg-primary/10 px-3 py-0.5 text-xs font-bold uppercase tracking-wider text-primary">
                  <Sparkles className="size-3" />
                  {product.brand}
                </span>
                <span className="rounded-full border border-border bg-card px-3 py-0.5 text-xs font-medium text-muted-foreground">
                  {product.category}
                </span>
                {(() => {
                  const servingVariants = findServingVariants(product, allProducts);
                  if (servingVariants.length > 1) {
                    return servingVariants.map((variant) => {
                      const active = variant.product.id === product.id;
                      return (
                        <Link
                          key={variant.product.id}
                          href={`/products/${variant.product.slug}`}
                          className={cn(
                            "rounded-full border px-3 py-0.5 text-xs font-extrabold tabular-price transition-all",
                            active
                              ? "border-primary bg-primary text-primary-foreground shadow-[0_0_12px_rgba(242,202,80,0.35)]"
                              : "border-primary/40 bg-primary/10 text-primary hover:bg-primary/25"
                          )}
                        >
                          {variant.servingsLabel}
                        </Link>
                      );
                    });
                  }
                  const label = extractServingsLabel(product);
                  return label ? (
                    <span className="rounded-full border border-primary/40 bg-primary/15 px-3 py-0.5 text-xs font-extrabold text-primary tabular-price">
                      {label}
                    </span>
                  ) : null;
                })()}
              </div>

              <h1 className="mt-3 font-serif text-2xl sm:text-3xl md:text-4xl font-extrabold leading-tight">
                {product.name}
              </h1>

              <div className="mt-3 flex items-center gap-3">
                <div className="flex items-center gap-1 rounded-full border border-primary/20 bg-card px-3 py-1">
                  <Star className="size-4 fill-primary text-primary" />
                  <span className="tabular-price text-sm font-bold text-foreground">
                    {(product.rating / 10).toFixed(1)}
                  </span>
                </div>
                <span className="text-xs sm:text-sm text-muted-foreground">
                  ({product.reviewCount} تقييم موثق)
                </span>
                {isOutOfStock ? (
                  <span className="rounded-full border border-destructive/50 bg-destructive/15 px-3 py-0.5 text-xs font-bold text-destructive">
                    نفذت الكمية حالياً
                  </span>
                ) : stock <= 3 ? (
                  <span className="rounded-full border border-amber-500/40 bg-amber-500/15 px-3 py-0.5 text-xs font-bold text-amber-400">
                    متبقي {stock} عبوات فقط
                  </span>
                ) : (
                  <span className="rounded-full border border-emerald-500/35 bg-emerald-500/10 px-3 py-0.5 text-xs font-bold text-emerald-400">
                    متوفر ({stock} عبوة)
                  </span>
                )}
              </div>

              {product.colorway && (
                <p className="mt-3 text-sm text-muted-foreground">
                  النكهة / العبوة: <span className="font-semibold text-foreground">{product.colorway}</span>
                </p>
              )}

              {/* Serving Size / Count Switcher (when multiple serving counts exist for this product) */}
              {(() => {
                const servingVariants = findServingVariants(product, allProducts);
                if (servingVariants.length <= 1) return null;
                return (
                  <div className="mt-4 rounded-2xl border border-primary/20 bg-card/70 p-3.5">
                    <p className="mb-2.5 text-xs font-bold text-primary">
                      اختر عدد السيرفات المتاح لهذا المنتج:
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {servingVariants.map((variant) => {
                        const active = variant.product.id === product.id;
                        return (
                          <Link
                            key={variant.product.id}
                            href={`/products/${variant.product.slug}`}
                            className={cn(
                              "inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs sm:text-sm font-bold tabular-price transition-all",
                              active
                                ? "border-primary bg-primary text-primary-foreground shadow-[0_0_14px_rgba(242,202,80,0.3)]"
                                : "border-primary/30 bg-background/80 text-foreground hover:border-primary/70 hover:bg-primary/10"
                            )}
                          >
                            <span>{variant.servingsLabel}</span>
                            <span className={cn("text-[11px]", active ? "text-primary-foreground/85" : "text-primary")}>
                              • {formatEgp(variant.product.price)}
                            </span>
                          </Link>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}

              {/* Price Box */}
              <div className="mt-5 flex items-baseline gap-3 rounded-2xl border border-primary/20 bg-card/90 p-4">
                <span className="gold-text tabular-price font-serif text-3xl sm:text-4xl font-extrabold">
                  {formatEgp(product.price)}
                </span>
                {product.compareAtPrice && product.compareAtPrice > product.price && (
                  <>
                    <span className="tabular-price text-base sm:text-lg text-muted-foreground line-through">
                      {formatEgp(product.compareAtPrice)}
                    </span>
                    <span className="mr-auto rounded-full bg-primary/15 px-2.5 py-0.5 text-xs font-bold text-primary">
                      وفّر {formatEgp(product.compareAtPrice - product.price)}
                    </span>
                  </>
                )}
              </div>

              {/* Description */}
              <p className="mt-5 text-sm sm:text-base leading-relaxed text-muted-foreground">
                {product.description}
              </p>

              {/* Nutrition & Ingredients Lab Cards */}
              {(product.nutritionFacts || product.ingredients) && (
                <div className="mt-6 grid gap-3 sm:grid-cols-2">
                  {product.nutritionFacts && (
                    <div className="luxury-card rounded-2xl p-4">
                      <h3 className="mb-2 flex items-center gap-1.5 text-sm font-bold text-primary">
                        <FlaskConical className="size-4" />
                        القيم الغذائية
                      </h3>
                      <p className="whitespace-pre-line text-xs sm:text-sm leading-relaxed text-muted-foreground">
                        {product.nutritionFacts}
                      </p>
                    </div>
                  )}
                  {product.ingredients && (
                    <div className="luxury-card rounded-2xl p-4">
                      <h3 className="mb-2 flex items-center gap-1.5 text-sm font-bold text-primary">
                        <Check className="size-4" />
                        المكونات
                      </h3>
                      <p className="whitespace-pre-line text-xs sm:text-sm leading-relaxed text-muted-foreground">
                        {product.ingredients}
                      </p>
                    </div>
                  )}
                </div>
              )}

              {/* Flavor Selector (when product defines flavors) */}
              {productFlavors.length > 0 && (
                <div className="mt-6">
                  <h3 className="mb-2.5 text-xs font-bold uppercase tracking-wider text-primary">
                    اختار النكهة / النوع
                  </h3>
                  <div className="flex flex-wrap gap-2">
                    {productFlavors.map((flavor) => {
                      const active = effectiveFlavor === flavor;
                      const flStock = getFlavorStock(stock, flavor, product.flavorStocks);
                      const flavorSoldOut =
                        product.flavorStocks &&
                        Object.keys(product.flavorStocks).length > 0 &&
                        flStock <= 0;
                      return (
                        <button
                          key={flavor}
                          type="button"
                          disabled={flavorSoldOut}
                          onClick={() => {
                            setSelectedFlavor(flavor);
                            setQuantity(1);
                          }}
                          className={cn(
                            "h-9 rounded-full border px-4 text-xs sm:text-sm font-bold transition-all active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed disabled:line-through",
                            active
                              ? "gold-gradient border-primary/50 shadow-sm"
                              : "border-primary/20 bg-card text-foreground hover:border-primary/50"
                          )}
                        >
                          {flavor}
                          {flavorSoldOut ? " (نفذت)" : ""}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Pack Selector */}
              {allowPack && (
                <div className="mt-6">
                  <h3 className="mb-2.5 text-xs font-bold uppercase tracking-wider text-primary">
                    اختار حجم العبوة
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {availablePacks.map((pack) => {
                      const packDisabled = activeStock < pack.unitsPerPack;
                      const isSelected = effectiveSelectedSize === pack.label;
                      const priceForPack = getPackUnitPrice(pack.label, product.price, allowPack);
                      return (
                        <button
                          key={pack.label}
                          type="button"
                          disabled={packDisabled}
                          onClick={() => {
                            setSelectedSize(pack.label);
                            const nextMax = Math.max(1, getMaxPackQuantity(pack.label, activeStock, 10));
                            setQuantity((q) => Math.min(q, nextMax));
                          }}
                          className={cn(
                            "relative flex flex-col items-start justify-center rounded-xl border px-3.5 py-2.5 text-right transition-all active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed",
                            isSelected
                              ? "gold-gradient border-primary/50 shadow-md"
                              : "border-primary/15 bg-card text-foreground hover:border-primary/45"
                          )}
                        >
                          <div className="flex w-full items-center justify-between gap-1.5">
                            <span className="text-sm font-extrabold">{pack.label}</span>
                            {pack.badge && (
                              <span
                                className={cn(
                                  "rounded-full px-1.5 py-0.5 text-[10px] font-extrabold",
                                  isSelected
                                    ? "bg-[#1c1400]/20 text-[#1c1400]"
                                    : "bg-primary/15 text-primary"
                                )}
                              >
                                {pack.badge}
                              </span>
                            )}
                          </div>
                          <span
                            className={cn(
                              "tabular-price mt-0.5 text-xs font-bold",
                              isSelected ? "text-[#1c1400]/85" : "text-muted-foreground"
                            )}
                          >
                            {formatEgp(priceForPack)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Quantity & Add to Cart */}
              <div className="mt-6 flex flex-wrap items-center gap-3">
                <div className="flex items-center rounded-xl border border-primary/20 bg-card p-1">
                  <button
                    type="button"
                    aria-label="تقليل الكمية"
                    onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                    className="flex size-10 items-center justify-center rounded-lg text-lg font-bold text-foreground transition-colors hover:bg-primary/10 hover:text-primary"
                  >
                    -
                  </button>
                  <span className="tabular-price w-10 text-center text-base font-bold">
                    {safeQuantity}
                  </span>
                  <button
                    type="button"
                    aria-label="زيادة الكمية"
                    disabled={isOutOfStock || safeQuantity >= maxOrderQty}
                    onClick={() => setQuantity((q) => Math.min(maxOrderQty, q + 1))}
                    className="flex size-10 items-center justify-center rounded-lg text-lg font-bold text-foreground transition-colors hover:bg-primary/10 hover:text-primary disabled:opacity-40"
                  >
                    +
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handleAddToCart}
                  disabled={isAdding || isOutOfStock}
                  className={cn(
                    "inline-flex h-12 flex-1 items-center justify-center gap-2 rounded-xl px-6 text-base font-bold",
                    isOutOfStock
                      ? "border border-destructive/40 bg-destructive/15 text-destructive cursor-not-allowed"
                      : "btn-luxury-gold disabled:opacity-60"
                  )}
                >
                  <ShoppingCart className="size-5" />
                  <span>
                    {isOutOfStock
                      ? "نفذت الكمية حالياً"
                      : isAdding
                        ? "جاري الإضافة..."
                        : `أضف للسلة • ${formatEgp(packUnitPrice * safeQuantity)}`}
                  </span>
                </button>
              </div>

              {whatsappPhone && !isOutOfStock && (
                <a
                  href={`https://wa.me/${whatsappPhone}?text=${encodeURIComponent(
                    `أهلاً، أريد طلب المنتج: ${product.name}\nالحجم / النكهة: ${cartSizeLabel}\nالكمية: ${safeQuantity}\nالسعر: ${packUnitPrice * safeQuantity} ج.م`
                  )}`}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-3 inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-5 text-sm font-bold text-emerald-400 transition-colors hover:bg-emerald-500/20"
                >
                  <MessageCircle className="size-4" />
                  <span>اطلب سريعاً عبر واتساب</span>
                </a>
              )}

              {/* Luxury Assurance Grid */}
              <div className="mt-7 grid grid-cols-3 gap-2.5 border-t border-primary/15 pt-6">
                <div className="rounded-xl border border-primary/12 bg-card/80 p-3 text-center">
                  <Truck className="mx-auto size-5 text-primary" />
                  <p className="mt-1.5 text-[11px] font-semibold text-muted-foreground">
                    شحن مجاني فوق {formatEgp(freeShippingThreshold)}
                  </p>
                </div>
                <div className="rounded-xl border border-primary/12 bg-card/80 p-3 text-center">
                  <ShieldCheck className="mx-auto size-5 text-primary" />
                  <p className="mt-1.5 text-[11px] font-semibold text-muted-foreground">
                    منتجات أصلية 100%
                  </p>
                </div>
                <div className="rounded-xl border border-primary/12 bg-card/80 p-3 text-center">
                  <Sparkles className="mx-auto size-5 text-primary" />
                  <p className="mt-1.5 text-[11px] font-semibold text-muted-foreground">
                    توصيل سريع لكل مصر
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Verified Customer Reviews */}
          <ProductReviewsSection productId={product.id} productName={product.name} />

          {/* Related Products */}
          <RelatedProducts category={product.category} currentProductId={product.id} />
        </div>
      </main>

      <SiteFooter />
    </div>
  );
}

function RelatedProducts({
  category,
  currentProductId,
}: {
  category: string;
  currentProductId: number;
}) {
  const { data: allProducts = [] } = trpc.products.all.useQuery();

  const related = allProducts
    .filter((p) => p.id !== currentProductId && p.category === category)
    .slice(0, 4);

  if (related.length === 0) return null;

  return (
    <section className="mt-14 border-t border-primary/15 pt-10">
      <h2 className="mb-5 font-serif text-xl sm:text-2xl font-extrabold">منتجات ذات صلة</h2>
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {related.map((p) => (
          <ProductCard key={p.id} product={p} />
        ))}
      </div>
    </section>
  );
}
