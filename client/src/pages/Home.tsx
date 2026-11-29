import { useState, useMemo, useEffect } from "react";
import {
  ArrowLeft,
  ArrowUpLeft,
  Star,
  Truck,
  Sparkles,
  Crown,
  ShoppingBag,
  CheckCircle2,
  Copy,
  Tag,
} from "lucide-react";
import { Link } from "wouter";
import { SiteHeader } from "@/components/SiteHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { CartSheet } from "@/components/CartSheet";
import { ProductCard, formatEgp } from "@/components/ProductCard";
import { BrandLogo } from "@/components/BrandLogo";
import { HeroProduct360 } from "@/components/HeroProduct360";
import { SoleLabShowcase } from "@/components/SoleLabShowcase";
import { Button } from "@/components/ui/button";
import { trpc } from "@/lib/trpc";
import { useAuth } from "@/_core/hooks/useAuth";
import { useCart } from "@/contexts/CartContext";
import { usePageSeo } from "@/lib/seo";
import { formatPackWithFlavor, pickFirstInStockFlavor } from "@shared/packPricing";
import { isCampaignCurrentlyActive } from "@shared/aiCommanderTypes";
import { toast } from "sonner";

const ACCESSORIES_CATEGORY = "إكسسوارات الجيم";

export default function Home() {
  usePageSeo({
    title: "A2Z — بوتيك المكملات الغذائية الفاخرة في مصر",
    description:
      "مكملات غذائية أصلية 100% ومعدات جيم فاخرة مع شحن سريع لجميع محافظات مصر.",
  });
  const { user } = useAuth();
  const { addItem, isAdding } = useCart();
  const { data: allProducts = [] } = trpc.products.all.useQuery(undefined, {
    staleTime: 60_000,
    refetchOnWindowFocus: true,
  });
  const { data: storeConfig } = trpc.settings.storeConfig.useQuery(undefined, {
    staleTime: 60_000,
    refetchOnWindowFocus: true,
  });
  const { data: homeConfig } = trpc.settings.homeConfig.useQuery(undefined, {
    staleTime: 60_000,
    refetchOnWindowFocus: true,
  });

  const bestSellers = useMemo(
    () => allProducts.filter((p) => p.isBestSeller === 1),
    [allProducts]
  );
  const newArrivals = useMemo(
    () => allProducts.filter((p) => p.isNew === 1),
    [allProducts]
  );

  const [newsletterEmail, setNewsletterEmail] = useState("");
  const [addingStack, setAddingStack] = useState(false);

  const freeShippingThreshold = storeConfig?.freeShippingThreshold ?? 500;
  const greetingName =
    user?.name && user.name !== "عميل زائر" ? user.name.split(" ")[0] : "كابتن";

  const hiddenSet = useMemo(
    () => new Set(homeConfig?.hiddenFromHomeIds ?? []),
    [homeConfig?.hiddenFromHomeIds]
  );

  // Full lookup map so any explicit Admin choice (Hero or custom sections) always applies immediately
  const allProductsById = useMemo(
    () => new Map(allProducts.map((p) => [p.id, p])),
    [allProducts]
  );

  // Default Home lists show supplements ONLY (accessories stay in /store unless Admin explicitly selects them)
  const supplementProducts = useMemo(
    () => allProducts.filter((p) => p.category !== ACCESSORIES_CATEGORY),
    [allProducts]
  );

  // Hero featured product: Admin's explicit choice always takes priority, otherwise flagship Whey Protein tub
  const featuredProduct = useMemo(() => {
    if (homeConfig?.heroProductId) {
      const chosen = allProductsById.get(homeConfig.heroProductId);
      if (chosen) return chosen;
    }
    return (
      supplementProducts.find((p) => p.slug === "gold-standard-whey-2kg") ??
      supplementProducts.find((p) => p.category === "بروتين" && !hiddenSet.has(p.id)) ??
      supplementProducts.find((p) => !hiddenSet.has(p.id)) ??
      supplementProducts[0] ??
      null
    );
  }, [supplementProducts, allProductsById, homeConfig?.heroProductId, hiddenSet]);

  // Best Sellers section products (Admin explicit selection or supplements-only default)
  const visibleBestSellers = useMemo(() => {
    if (homeConfig?.homeBestSellerIds && homeConfig.homeBestSellerIds.length > 0) {
      return homeConfig.homeBestSellerIds
        .map((id) => allProductsById.get(id))
        .filter((p): p is NonNullable<typeof p> => Boolean(p) && !hiddenSet.has(p!.id));
    }
    return bestSellers
      .filter((p) => p.category !== ACCESSORIES_CATEGORY && !hiddenSet.has(p.id))
      .slice(0, 4);
  }, [homeConfig?.homeBestSellerIds, allProductsById, bestSellers, hiddenSet]);

  // New Arrivals section products (Admin explicit selection or supplements-only default)
  const visibleNewArrivals = useMemo(() => {
    if (homeConfig?.homeNewArrivalIds && homeConfig.homeNewArrivalIds.length > 0) {
      return homeConfig.homeNewArrivalIds
        .map((id) => allProductsById.get(id))
        .filter((p): p is NonNullable<typeof p> => Boolean(p) && !hiddenSet.has(p!.id));
    }
    return newArrivals
      .filter((p) => p.category !== ACCESSORIES_CATEGORY && !hiddenSet.has(p.id))
      .slice(0, 4);
  }, [homeConfig?.homeNewArrivalIds, allProductsById, newArrivals, hiddenSet]);

  // Elite Stack Bundle products (Admin explicit selection or supplements-only default top 3)
  const eliteStack = useMemo(() => {
    if (homeConfig?.homeBundleIds && homeConfig.homeBundleIds.length > 0) {
      return homeConfig.homeBundleIds
        .map((id) => allProductsById.get(id))
        .filter((p): p is NonNullable<typeof p> => Boolean(p) && !hiddenSet.has(p!.id));
    }
    const pool = bestSellers.filter(
      (p) => p.category !== ACCESSORIES_CATEGORY && !hiddenSet.has(p.id)
    );
    return (pool.length >= 2 ? pool : supplementProducts.filter((p) => !hiddenSet.has(p.id))).slice(0, 3);
  }, [homeConfig?.homeBundleIds, allProductsById, bestSellers, supplementProducts, hiddenSet]);

  const [nowMs, setNowMs] = useState(() => Date.now());
  const rawCampaign = homeConfig?.campaign ?? null;

  useEffect(() => {
    if (!rawCampaign?.enabled || !rawCampaign.endsAt) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, [rawCampaign?.enabled, rawCampaign?.endsAt]);

  const activeCampaign = isCampaignCurrentlyActive(rawCampaign, nowMs) ? rawCampaign : null;

  const stackTotal = useMemo(
    () => eliteStack.reduce((sum, p) => sum + p.price, 0),
    [eliteStack]
  );
  const bundleDiscountPct = Math.max(0, Math.min(60, homeConfig?.bundleDiscountPct ?? 0));
  const stackDiscountedTotal = useMemo(
    () =>
      bundleDiscountPct > 0
        ? Math.round(stackTotal * (1 - bundleDiscountPct / 100))
        : stackTotal,
    [stackTotal, bundleDiscountPct]
  );
  const stackSavings = Math.max(0, stackTotal - stackDiscountedTotal);

  const showCategories = homeConfig?.showCategories ?? true;
  const showBestSellers = homeConfig?.showBestSellers ?? true;
  const showBundle = homeConfig?.showBundle ?? true;
  const showNewArrivals = homeConfig?.showNewArrivals ?? true;
  const showNewsletter = homeConfig?.showNewsletter ?? true;
  const bundleTitle = homeConfig?.bundleTitle || "باقة الضخامة والنشاط المتكاملة";
  const bundleSubtitle = homeConfig?.bundleSubtitle || "";

  const copyCampaignCoupon = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      toast.success(`تم نسخ كود الخصم (${code}) — استخدمه في السلة الآن!`);
    } catch {
      toast.info(`كود الخصم الحصري: ${code}`);
    }
  };

  const handleAddStack = async () => {
    if (eliteStack.length === 0 || addingStack) return;
    const availableStack = eliteStack.filter(
      (item) => (typeof item.stock === "number" ? item.stock : 10) > 0
    );
    if (availableStack.length === 0) {
      toast.error("عفواً، منتجات هذه الباقة نافدة حالياً");
      return;
    }
    setAddingStack(true);
    try {
      for (const item of availableStack) {
        const fl = pickFirstInStockFlavor(item.flavors, item.flavorStocks);
        await addItem(item.id, formatPackWithFlavor("عبوة واحدة", fl), 1);
      }
      toast.success(
        availableStack.length === eliteStack.length
          ? "تمت إضافة باقة النخبة الكاملة إلى سلتك!"
          : `تمت إضافة ${availableStack.length} منتجات متاحة من الباقة إلى سلتك`
      );
    } finally {
      setAddingStack(false);
    }
  };

  const newsletterMutation = trpc.newsletter.subscribe.useMutation({
    onSuccess: (res) => {
      if (res.alreadySubscribed) {
        toast.success("أنت مشترك بالفعل في نادي النخبة! عروضنا الحصرية في انتظارك.");
      } else {
        toast.success("مرحباً بك في نادي النخبة! تم تسجيل بريدك الإلكتروني بنجاح.");
      }
      setNewsletterEmail("");
    },
    onError: (err) => {
      toast.error(err.message || "تأكد من البريد الإلكتروني وجرب تاني");
    },
  });

  const handleNewsletterSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newsletterEmail.trim();
    if (!cleaned || !cleaned.includes("@")) {
      toast.error("أدخل بريد إلكتروني صحيح");
      return;
    }
    newsletterMutation.mutate({ email: cleaned });
  };

  return (
    <div className="relative min-h-dvh bg-background overflow-x-clip">
      <SiteHeader />
      <CartSheet />

      <main className="pt-[calc(4rem+env(safe-area-inset-top))] md:pt-[calc(70px+env(safe-area-inset-top))] pb-10">
        {/* 1 & 2. Full-Width Edge-to-Edge Obsidian & Gold Hero Frame (AI Architectural Stage + VIP Bar + 360° Product) */}
        <section className="luxury-hero-card relative w-full overflow-hidden rounded-none border-x-0 border-t-0 border-b border-primary/20">
          {/* AI-Generated Luxury Volcanic Basalt & Champagne-Gold Studio Stage Backdrop */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-0 hidden dark:block select-none bg-[#07080b]"
          >
            <div className="relative h-[82%] w-full md:h-full">
              <picture>
                <source media="(min-width: 768px)" srcSet="/textures/hero-stage-desktop.jpg" />
                <img
                  src="/textures/hero-stage-mobile.jpg"
                  alt=""
                  width={1080}
                  height={1440}
                  fetchPriority="high"
                  decoding="sync"
                  className="h-full w-full object-cover object-[center_72%] md:object-center opacity-95"
                />
              </picture>
              {/* Soft bottom obsidian blend on mobile so the glowing floor sits right under the 360° jar while text/buttons stay ultra-crisp */}
              <div
                className="absolute inset-x-0 bottom-0 h-28 md:hidden"
                style={{
                  background:
                    "linear-gradient(to bottom, rgba(7,8,11,0) 0%, rgba(7,8,11,0.78) 62%, #07080b 100%)",
                }}
              />
            </div>
            {/* Subtle top & bottom contrast scrims for VIP header bar and product CTA readability */}
            <div
              className="absolute inset-0"
              style={{
                background:
                  "linear-gradient(to bottom, rgba(7,8,11,0.58) 0%, rgba(7,8,11,0.06) 22%, rgba(7,8,11,0.04) 56%, rgba(7,8,11,0.84) 84%, rgba(7,8,11,0.96) 100%)",
              }}
            />
          </div>

          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-12 bottom-0 z-10 h-px bg-gradient-to-r from-transparent via-primary/50 to-transparent"
          />

          <div className="relative z-10 mx-auto max-w-7xl px-4 pt-2.5 pb-4 sm:px-6 sm:pt-4 sm:pb-6 md:px-8 md:pt-5 md:pb-8">
            {/* Compact VIP Greeting Strip Inside Top of Hero Frame */}
            <div className="flex items-center justify-between gap-2 pb-1 md:pb-3">
              <div className="min-w-0">
                <h1 className="font-serif text-[15px] sm:text-xl md:text-2xl font-extrabold flex items-center gap-1.5 leading-tight truncate">
                  <span className="truncate">أهلاً بك، {greetingName}</span>
                  <Sparkles className="size-3.5 sm:size-4 text-primary shrink-0" />
                </h1>
                <p className="mt-0.5 flex items-center gap-1 text-[10.5px] sm:text-xs text-muted-foreground">
                  <Crown className="size-3 text-primary shrink-0" />
                  <span>عضوية بلاتينية • VIP</span>
                </p>
              </div>

              <Link href="/store" className="shrink-0">
                <div className="inline-flex items-center gap-1.5 rounded-full border border-primary/30 bg-background/55 px-2.5 py-1 text-[10.5px] sm:text-xs font-semibold text-primary backdrop-blur-sm transition-colors hover:border-primary/60">
                  <Truck className="size-3 sm:size-3.5 shrink-0" />
                  <span>شحن مجاني فوق {formatEgp(freeShippingThreshold)}</span>
                </div>
              </Link>
            </div>

            {featuredProduct ? (
              <div className="relative z-10 grid items-center gap-1.5 sm:gap-5 md:grid-cols-[1.15fr_0.85fr] md:gap-10">
                <div className="order-2 md:order-1 -mt-2 md:mt-0 space-y-2.5 md:space-y-4">
                  {/* Single Compact Meta & Rating Row */}
                  <div className="flex items-center justify-between gap-2">
                    <p className="min-w-0 truncate text-[11px] sm:text-xs font-bold text-primary/90">
                      <span className="uppercase tracking-wider">{featuredProduct.brand}</span>
                      <span className="mx-1.5 text-primary/40">•</span>
                      <span className="text-muted-foreground font-semibold">{featuredProduct.category}</span>
                    </p>
                    <div className="inline-flex shrink-0 items-center gap-1 rounded-full border border-primary/30 bg-primary/10 px-2.5 py-0.5 text-[11px] font-bold text-primary">
                      {activeCampaign?.badgeText && (
                        <>
                          <span className="max-w-[110px] truncate">{activeCampaign.badgeText}</span>
                          <span className="text-primary/40">•</span>
                        </>
                      )}
                      <Star className="size-3 fill-current" />
                      <span className="tabular-price">{(featuredProduct.rating / 10).toFixed(1)}</span>
                    </div>
                  </div>

                  {/* Title + Inline Price on Mobile / Clean Stack on Desktop */}
                  <div className="space-y-1">
                    <div className="flex items-baseline justify-between gap-3 md:block">
                      <h2 className="font-serif text-xl sm:text-3xl md:text-4xl font-extrabold leading-tight text-foreground">
                        {activeCampaign?.heroHeadline ? (
                          <>
                            <span>{activeCampaign.heroHeadline} </span>
                            {activeCampaign.heroHighlight && (
                              <span className="gold-text">{activeCampaign.heroHighlight}</span>
                            )}
                          </>
                        ) : (
                          featuredProduct.name
                        )}
                      </h2>
                      <div className="flex items-baseline gap-1.5 shrink-0 md:hidden">
                        <span className="gold-text tabular-price font-serif text-xl font-extrabold">
                          {formatEgp(featuredProduct.price)}
                        </span>
                        {featuredProduct.compareAtPrice &&
                          featuredProduct.compareAtPrice > featuredProduct.price && (
                            <span className="tabular-price text-xs text-muted-foreground line-through">
                              {formatEgp(featuredProduct.compareAtPrice)}
                            </span>
                          )}
                      </div>
                    </div>

                    <p className="max-w-xl text-xs sm:text-sm leading-relaxed text-muted-foreground line-clamp-1 md:line-clamp-2">
                      {activeCampaign?.heroSubtitle || featuredProduct.description}
                    </p>

                    <p className="text-[11px] text-muted-foreground/85 truncate">
                      {featuredProduct.colorway ? `${featuredProduct.colorway} • ` : ""}
                      <span className="text-primary font-semibold">أصلي ومعتمد 100%</span>
                    </p>
                  </div>

                  {/* Desktop Price Row */}
                  <div className="hidden md:flex items-baseline gap-3 pt-0.5">
                    <span className="gold-text tabular-price font-serif text-3xl lg:text-4xl font-extrabold">
                      {formatEgp(featuredProduct.price)}
                    </span>
                    {featuredProduct.compareAtPrice &&
                      featuredProduct.compareAtPrice > featuredProduct.price && (
                        <span className="tabular-price text-lg text-muted-foreground line-through">
                          {formatEgp(featuredProduct.compareAtPrice)}
                        </span>
                      )}
                  </div>

                  {/* Compact Side-by-Side Action Bar */}
                  <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 sm:gap-3 pt-1">
                    <Link
                      href={activeCampaign?.heroCtaHref || `/products/${featuredProduct.slug}`}
                      className="w-full sm:w-auto"
                    >
                      <button
                        type="button"
                        className="btn-luxury-gold inline-flex h-10 sm:h-11 w-full sm:w-auto items-center justify-center gap-1.5 rounded-xl px-4 sm:px-6 text-xs sm:text-sm"
                      >
                        <span>{activeCampaign?.heroCtaLabel || "اكتشف الآن"}</span>
                        <ArrowUpLeft className="size-3.5 sm:size-4" />
                      </button>
                    </Link>

                    <Button
                      variant="outline"
                      size="lg"
                      disabled={isAdding || (typeof featuredProduct.stock === "number" && featuredProduct.stock <= 0)}
                      onClick={() =>
                        addItem(
                          featuredProduct.id,
                          formatPackWithFlavor(
                            "عبوة واحدة",
                            pickFirstInStockFlavor(featuredProduct.flavors, featuredProduct.flavorStocks)
                          )
                        )
                      }
                      className="h-10 sm:h-11 w-full sm:w-auto rounded-xl border-primary/30 bg-background/50 px-3 sm:px-5 text-xs sm:text-sm text-foreground hover:border-primary hover:bg-primary/10 hover:text-primary disabled:opacity-60"
                    >
                      <ShoppingBag className="ml-1.5 size-3.5 sm:size-4 text-primary" />
                      {typeof featuredProduct.stock === "number" && featuredProduct.stock <= 0
                        ? "نفذت الكمية"
                        : "أضف للسلة +"}
                    </Button>

                    {activeCampaign?.promoCouponCode && (
                      <button
                        type="button"
                        onClick={() => void copyCampaignCoupon(activeCampaign.promoCouponCode!)}
                        className="col-span-2 sm:col-span-1 inline-flex h-9 sm:h-11 items-center justify-center gap-1.5 rounded-xl border border-primary/35 bg-primary/10 px-3.5 text-xs font-extrabold text-primary transition-colors hover:bg-primary/20"
                      >
                        <Copy className="size-3.5" />
                        <span>كود الخصم: {activeCampaign.promoCouponCode}</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Hero Visual Slot: Elevated Close to Header (AI Campaign Poster OR 360° Spinning Tub) */}
                {activeCampaign &&
                activeCampaign.replaceHero360 !== false &&
                activeCampaign.heroImageUrl ? (
                  <div className="order-1 md:order-2 flex items-center justify-center pt-1 md:pt-0">
                    <Link
                      href={activeCampaign.heroCtaHref || "/store"}
                      aria-label={activeCampaign.heroHeadline || "استعراض عرض الحملة"}
                      className="group relative block w-full max-w-[290px] sm:max-w-[360px] aspect-[4/5] overflow-clip rounded-[1.25rem] sm:rounded-[1.5rem] border border-primary/35 bg-[#07080b] shadow-[0_20px_50px_rgba(0,0,0,0.75)] transition-transform duration-300 hover:scale-[1.015]"
                    >
                      <img
                        src={activeCampaign.heroImageUrl}
                        alt={activeCampaign.heroHeadline || "تصميم عرض SOLE الحصري"}
                        width={928}
                        height={1152}
                        fetchPriority="high"
                        decoding="async"
                        className="block h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
                      />
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 rounded-[1.25rem] sm:rounded-[1.5rem] shadow-[inset_0_1px_0_rgba(255,255,255,0.2),inset_0_-20px_34px_rgba(0,0,0,0.35)]"
                      />
                    </Link>
                  </div>
                ) : (
                  <div className="order-1 md:order-2 -mt-3 sm:-mt-1 md:mt-0 flex items-center justify-center">
                    <HeroProduct360
                      key={featuredProduct.id}
                      imageUrl={featuredProduct.imageUrl}
                      galleryImages={featuredProduct.galleryImages}
                      name={featuredProduct.name}
                      brand={featuredProduct.brand}
                      category={featuredProduct.category}
                      colorway={featuredProduct.colorway}
                      nutritionFacts={featuredProduct.nutritionFacts}
                      slug={featuredProduct.slug}
                    />
                  </div>
                )}
              </div>
            ) : (
              <div className="relative z-10 flex flex-col items-center justify-center py-10 text-center">
                <BrandLogo size={56} />
                <h2 className="gold-text mt-4 font-serif text-3xl font-extrabold md:text-5xl">
                  بوتيك المكملات الفاخرة
                </h2>
                <Link href="/store" className="mt-6">
                  <button type="button" className="btn-luxury-gold inline-flex h-12 items-center gap-2 rounded-xl px-7 text-sm">
                    اكتشف المتجر الآن
                    <ArrowUpLeft className="size-4" />
                  </button>
                </Link>
              </div>
            )}
          </div>
        </section>

        <div className="mx-auto max-w-7xl space-y-6 md:space-y-12 px-4 pt-5 md:px-8 md:pt-10">

          {/* 3. Full-Bleed Dark Obsidian Category Showcase */}
          {showCategories && (
            <SoleLabShowcase
              products={allProducts}
              bannerOverrides={homeConfig?.categoryBannerOverrides}
            />
          )}

          {/* 4. Elite Best Sellers Grid */}
          {showBestSellers && visibleBestSellers.length > 0 && (
            <section className="cv-auto">
              <div className="mb-5 flex items-end justify-between gap-2">
                <div className="flex items-start gap-2.5">
                  <span className="gold-gradient mt-1 h-6 w-1 shrink-0 rounded-full" />
                  <div>
                    <h2 className="font-serif text-xl sm:text-2xl md:text-3xl font-extrabold">
                      الأكثر مبيعاً للنخبة
                    </h2>
                    <p className="mt-0.5 text-xs sm:text-sm text-muted-foreground">
                      المنتجات الأعلى تقييماً وطلباً بين عملائنا في مصر
                    </p>
                  </div>
                </div>
                <Link href="/store?sort=rating">
                  <span className="inline-flex items-center gap-1 rounded-full border border-primary/25 bg-card px-3 py-1 text-xs font-bold text-primary transition-colors hover:border-primary/60">
                    عرض الكل
                    <ArrowLeft className="size-3.5" />
                  </span>
                </Link>
              </div>
              <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
                {visibleBestSellers.map((p) => (
                  <ProductCard key={p.id} product={p} />
                ))}
              </div>
            </section>
          )}

          {/* 4. Curated Elite Bundles Banner */}
          {showBundle && eliteStack.length >= 2 && (
            <section className="cv-auto">
              <div className="mb-4 flex items-end justify-between">
                <div className="flex items-start gap-2.5">
                  <span className="gold-gradient mt-1 h-6 w-1 shrink-0 rounded-full" />
                  <div>
                    <h2 className="font-serif text-xl sm:text-2xl font-extrabold">الباقات المتكاملة</h2>
                    <p className="mt-0.5 text-xs sm:text-sm text-muted-foreground">
                      تركيبات مختارة بعناية لأقوى نتائج التمرين والاستشفاء
                    </p>
                  </div>
                </div>
              </div>

              <div className="luxury-hero-card overflow-hidden rounded-2xl p-5 sm:p-6">
                <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-center gap-4 min-w-0">
                    <div className="flex -space-x-4 space-x-reverse shrink-0">
                      {eliteStack.map((item) => (
                        <div
                          key={item.id}
                          className="size-16 sm:size-20 overflow-hidden rounded-xl border-2 border-primary/40 bg-card shadow-md"
                        >
                          <img
                            src={item.imageUrl}
                            alt={item.name}
                            loading="lazy"
                            decoding="async"
                            className="h-full w-full object-cover"
                          />
                        </div>
                      ))}
                    </div>

                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="inline-flex items-center gap-1 rounded-full border border-primary/30 bg-primary/10 px-2.5 py-0.5 text-[10px] font-bold text-primary">
                          <Crown className="size-3" />
                          باقة النخبة • {eliteStack.length} منتجات
                        </span>
                        {bundleDiscountPct > 0 && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 border border-emerald-400/40 px-2.5 py-0.5 text-[10px] font-extrabold text-emerald-300">
                            <Tag className="size-3" />
                            خصم {bundleDiscountPct}% • وفّر {formatEgp(stackSavings)}
                          </span>
                        )}
                      </div>
                      <h3 className="mt-1.5 font-serif text-lg sm:text-xl font-extrabold text-foreground">
                        {bundleTitle}
                      </h3>
                      <p className="mt-0.5 text-xs text-muted-foreground truncate">
                        {bundleSubtitle || eliteStack.map((i) => i.name).join(" + ")}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-4 border-t border-primary/15 pt-4 sm:border-t-0 sm:pt-0 sm:shrink-0">
                    <div className="flex flex-col">
                      <span className="text-[11px] text-muted-foreground">
                        {bundleDiscountPct > 0 ? "سعر الباقة بعد الخصم" : "إجمالي الباقة"}
                      </span>
                      <div className="flex items-baseline gap-2">
                        <span className="gold-text tabular-price font-serif text-2xl font-extrabold">
                          {formatEgp(stackDiscountedTotal)}
                        </span>
                        {bundleDiscountPct > 0 && (
                          <span className="tabular-price text-xs text-muted-foreground line-through">
                            {formatEgp(stackTotal)}
                          </span>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={addingStack || isAdding}
                      onClick={handleAddStack}
                      className="btn-luxury-gold inline-flex h-11 items-center gap-2 rounded-xl px-5 text-sm disabled:opacity-60"
                    >
                      <ShoppingBag className="size-4" />
                      <span>{addingStack ? "جاري الإضافة..." : "شراء الباقة"}</span>
                    </button>
                  </div>
                </div>
              </div>
            </section>
          )}

          {/* 5. New Arrivals */}
          {showNewArrivals && visibleNewArrivals.length > 0 && (
            <section className="cv-auto">
              <div className="mb-5 flex items-end justify-between gap-2">
                <div className="flex items-start gap-2.5">
                  <span className="gold-gradient mt-1 h-6 w-1 shrink-0 rounded-full" />
                  <div>
                    <h2 className="font-serif text-xl sm:text-2xl md:text-3xl font-extrabold">
                      وصل حديثاً للبوتيك
                    </h2>
                    <p className="mt-0.5 text-xs sm:text-sm text-muted-foreground">
                      أحدث المكملات الأصلية التي وصلت للتو
                    </p>
                  </div>
                </div>
                <Link href="/store?sort=newest">
                  <span className="inline-flex items-center gap-1 rounded-full border border-primary/25 bg-card px-3 py-1 text-xs font-bold text-primary transition-colors hover:border-primary/60">
                    شوف الكل
                    <ArrowLeft className="size-3.5" />
                  </span>
                </Link>
              </div>
              <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
                {visibleNewArrivals.map((p) => (
                  <ProductCard key={p.id} product={p} />
                ))}
              </div>
            </section>
          )}

          {/* 6. VIP Club Newsletter */}
          {showNewsletter && (
            <section className="cv-auto luxury-card rounded-2xl p-6 sm:p-8 text-center">
              <div className="mx-auto max-w-xl">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/25 bg-primary/10 px-3 py-1 text-xs font-bold text-primary">
                  <CheckCircle2 className="size-3.5" />
                  نادي النخبة
                </span>
                <h2 className="mt-3 font-serif text-xl sm:text-2xl font-extrabold">
                  كن أول من يحصل على العروض الحصرية
                </h2>
                <p className="mt-1.5 text-xs sm:text-sm text-muted-foreground">
                  خصومات VIP، وصول الإصدارات الجديدة، وبرامج تغذية مختارة تصلك مباشرة
                </p>
                <form onSubmit={handleNewsletterSubmit} className="mt-5 flex flex-col sm:flex-row gap-2.5">
                  <input
                    type="email"
                    value={newsletterEmail}
                    onChange={(e) => setNewsletterEmail(e.target.value)}
                    placeholder="أدخل بريدك الإلكتروني"
                    required
                    dir="ltr"
                    className="h-11 flex-1 rounded-xl border border-primary/20 bg-background/80 px-4 text-sm outline-none transition-colors focus:border-primary"
                  />
                  <button
                    type="submit"
                    disabled={newsletterMutation.isPending}
                    className="btn-luxury-gold h-11 rounded-xl px-7 text-sm disabled:opacity-60"
                  >
                    {newsletterMutation.isPending ? "جاري الاشتراك..." : "اشترك الآن"}
                  </button>
                </form>
              </div>
            </section>
          )}
        </div>
      </main>

      <SiteFooter />
    </div>
  );
}
