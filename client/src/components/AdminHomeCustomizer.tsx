import { useState, useEffect, useMemo } from "react";
import {
  LayoutTemplate,
  Sparkles,
  Store,
  Star,
  Crown,
  Save,
  RotateCcw,
  Search,
  Eye,
  EyeOff,
  Check,
  Package,
  Flame,
  Clock,
  Tag,
} from "lucide-react";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { formatEgp } from "@/components/ProductCard";
import { CampaignPosterPreview } from "@/components/CampaignPosterPreview";
import { broadcastStorefrontUpdate } from "@/lib/instantNavigation";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import {
  buildSeasonalCampaignPreset,
  CAMPAIGN_THEME_META,
  isCampaignCurrentlyActive,
  type HomeCampaignThemeId,
  type HomeLayoutConfig,
} from "@shared/aiCommanderTypes";

const DEFAULT_CONFIG: HomeLayoutConfig = {
  heroProductId: null,
  homeBestSellerIds: null,
  homeNewArrivalIds: null,
  homeBundleIds: null,
  hiddenFromHomeIds: [],
  showCategories: true,
  showBestSellers: true,
  showBundle: true,
  showNewArrivals: true,
  showTrustBanner: true,
  showNewsletter: true,
  bundleTitle: "باقة الضخامة والنشاط المتكاملة",
  bundleSubtitle: "",
  bundleDiscountPct: 0,
  campaign: null,
};

export function AdminHomeCustomizer() {
  const utils = trpc.useUtils();
  const { data: products = [], isLoading: productsLoading } = trpc.admin.products.useQuery(undefined, {
    refetchOnWindowFocus: false,
  });
  const { data: savedConfig, isLoading: configLoading } = trpc.settings.homeConfig.useQuery(undefined, {
    refetchOnWindowFocus: false,
  });

  const [config, setConfig] = useState<HomeLayoutConfig>(DEFAULT_CONFIG);
  const [initialized, setInitialized] = useState(false);
  const [homeSection, setHomeSection] = useState<"hero" | "products" | "campaign">("hero");
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [pendingCampaignPoster, setPendingCampaignPoster] = useState<{
    dataUrl: string;
    base64?: string;
    mimeType?: string;
    ext?: string;
  } | null>(null);
  const uploadCampaignPosterMutation = trpc.admin.uploadImage.useMutation();

  useEffect(() => {
    if (savedConfig && !initialized) {
      setConfig({
        ...DEFAULT_CONFIG,
        ...savedConfig,
        hiddenFromHomeIds: savedConfig.hiddenFromHomeIds ?? [],
      });
      setInitialized(true);
    }
  }, [savedConfig, initialized]);

  const saveMutation = trpc.admin.updateSettings.useMutation({
    onSuccess: async () => {
      broadcastStorefrontUpdate();
      await Promise.all([
        utils.settings.homeConfig.invalidate(undefined, { refetchType: "all" }),
        utils.admin.getSettings.invalidate(undefined, { refetchType: "all" }),
      ]);
    },
    onError: (err) => {
      toast.error(err.message || "حصل خطأ أثناء حفظ التخصيص");
    },
  });

  // Immediately persists any customization change so Admin updates go live on Home without extra clicks
  const commitConfig = (nextConfig: HomeLayoutConfig, successMessage?: string) => {
    setConfig(nextConfig);
    utils.settings.homeConfig.setData(undefined, nextConfig);
    saveMutation.mutate(
      { pairs: [{ key: "home_layout_config", value: JSON.stringify(nextConfig) }] },
      {
        onSuccess: () => {
          toast.success(successMessage || "تم تحديث الشاشة الرئيسية فوراً!");
        },
      }
    );
  };

  // Resolve current effective lists so toggles behave intuitively even on first edit
  const effectiveBestSellerIds = useMemo(() => {
    if (config.homeBestSellerIds !== null) return config.homeBestSellerIds;
    const hidden = new Set(config.hiddenFromHomeIds);
    return products.filter((p) => p.isBestSeller === 1 && !hidden.has(p.id)).slice(0, 4).map((p) => p.id);
  }, [config.homeBestSellerIds, config.hiddenFromHomeIds, products]);

  const effectiveNewArrivalIds = useMemo(() => {
    if (config.homeNewArrivalIds !== null) return config.homeNewArrivalIds;
    const hidden = new Set(config.hiddenFromHomeIds);
    return products.filter((p) => p.isNew === 1 && !hidden.has(p.id)).slice(0, 4).map((p) => p.id);
  }, [config.homeNewArrivalIds, config.hiddenFromHomeIds, products]);

  const effectiveBundleIds = useMemo(() => {
    if (config.homeBundleIds !== null) return config.homeBundleIds;
    const hidden = new Set(config.hiddenFromHomeIds);
    const pool = products.filter((p) => p.isBestSeller === 1 && !hidden.has(p.id));
    return (pool.length >= 2 ? pool : products.filter((p) => !hidden.has(p.id))).slice(0, 3).map((p) => p.id);
  }, [config.homeBundleIds, config.hiddenFromHomeIds, products]);

  const effectiveHeroProduct = useMemo(() => {
    if (config.heroProductId) {
      const found = products.find((p) => p.id === config.heroProductId);
      if (found) return found;
    }
    return (
      products.find((p) => p.slug === "gold-standard-whey-2kg") ??
      products.find((p) => p.category === "بروتين") ??
      products[0] ??
      null
    );
  }, [config.heroProductId, products]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    products.forEach((p) => p.category && set.add(p.category));
    return Array.from(set);
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      const matchesCat = categoryFilter === "all" || p.category === categoryFilter;
      const matchesSearch =
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.brand.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q);
      return matchesCat && matchesSearch;
    });
  }, [products, search, categoryFilter]);

  const toggleBestSeller = (productId: number) => {
    const current = config.homeBestSellerIds ?? effectiveBestSellerIds;
    const exists = current.includes(productId);
    const next = exists ? current.filter((id) => id !== productId) : [...current, productId];
    commitConfig({
      ...config,
      homeBestSellerIds: next,
      hiddenFromHomeIds: exists
        ? config.hiddenFromHomeIds
        : config.hiddenFromHomeIds.filter((id) => id !== productId),
    });
  };

  const toggleNewArrival = (productId: number) => {
    const current = config.homeNewArrivalIds ?? effectiveNewArrivalIds;
    const exists = current.includes(productId);
    const next = exists ? current.filter((id) => id !== productId) : [...current, productId];
    commitConfig({
      ...config,
      homeNewArrivalIds: next,
      hiddenFromHomeIds: exists
        ? config.hiddenFromHomeIds
        : config.hiddenFromHomeIds.filter((id) => id !== productId),
    });
  };

  const toggleBundle = (productId: number) => {
    const current = config.homeBundleIds ?? effectiveBundleIds;
    const exists = current.includes(productId);
    const next = exists ? current.filter((id) => id !== productId) : [...current, productId];
    commitConfig({
      ...config,
      homeBundleIds: next,
      hiddenFromHomeIds: exists
        ? config.hiddenFromHomeIds
        : config.hiddenFromHomeIds.filter((id) => id !== productId),
    });
  };

  const toggleStoreOnly = (productId: number) => {
    const isHidden = config.hiddenFromHomeIds.includes(productId);
    if (isHidden) {
      commitConfig({
        ...config,
        hiddenFromHomeIds: config.hiddenFromHomeIds.filter((id) => id !== productId),
      });
      return;
    }
    commitConfig({
      ...config,
      hiddenFromHomeIds: [...config.hiddenFromHomeIds, productId],
      homeBestSellerIds: config.homeBestSellerIds
        ? config.homeBestSellerIds.filter((id) => id !== productId)
        : config.homeBestSellerIds,
      homeNewArrivalIds: config.homeNewArrivalIds
        ? config.homeNewArrivalIds.filter((id) => id !== productId)
        : config.homeNewArrivalIds,
      homeBundleIds: config.homeBundleIds
        ? config.homeBundleIds.filter((id) => id !== productId)
        : config.homeBundleIds,
      heroProductId: config.heroProductId === productId ? null : config.heroProductId,
    });
  };

  const selectHeroProduct = (productId: number | null, productName?: string) => {
    commitConfig(
      {
        ...config,
        heroProductId: productId,
        hiddenFromHomeIds: productId
          ? config.hiddenFromHomeIds.filter((id) => id !== productId)
          : config.hiddenFromHomeIds,
      },
      productName
        ? `تم تعيين "${productName}" كمنتج الواجهة الرئيسية 360° فوراً!`
        : "تم إرجاع علبة البروتين الافتراضية على الواجهة الرئيسية!"
    );
  };

  const handleSave = () => {
    commitConfig(config, "تم حفظ تخصيص الشاشة الرئيسية وتطبيقه فوراً!");
  };

  const handleReset = () => {
    commitConfig(DEFAULT_CONFIG, "تمت إعادة الشاشة الرئيسية للوضع الافتراضي!");
  };

  if (productsLoading || configLoading) {
    return (
      <div className="py-12 text-center text-muted-foreground">
        جاري تحميل إعدادات الشاشة الرئيسية...
      </div>
    );
  }

  const hiddenSet = new Set(config.hiddenFromHomeIds);
  const storeOnlyCount = config.hiddenFromHomeIds.length;

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Compact Top Control Bar + 3-Tab Segmented Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-primary/20 bg-card/90 p-3 sm:p-4">
        <div className="flex items-center gap-2">
          {isCampaignCurrentlyActive(config.campaign) ? (
            <Badge className="bg-emerald-500/15 text-emerald-500 border border-emerald-500/35 text-[11px]">
              حملة نشطة: {CAMPAIGN_THEME_META[config.campaign!.theme].labelAr}
            </Badge>
          ) : (
            <Badge variant="outline" className="text-[11px] text-muted-foreground">
              الهوية الذهبية الأصلية لـ A2Z
            </Badge>
          )}
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleReset}
            disabled={saveMutation.isPending}
            className="h-9 rounded-xl border-primary/25 text-xs"
          >
            <RotateCcw className="ml-1.5 size-3.5" />
            الافتراضي
          </Button>
          <button
            type="button"
            onClick={handleSave}
            disabled={saveMutation.isPending}
            className="btn-luxury-gold inline-flex h-9 items-center gap-1.5 rounded-xl px-4 text-xs sm:text-sm font-extrabold disabled:opacity-60"
          >
            <Save className="size-3.5" />
            <span>{saveMutation.isPending ? "جاري الحفظ..." : "حفظ فوري"}</span>
          </button>
        </div>
      </div>

      {/* 3 Clean Sub-Tabs */}
      <div className="grid grid-cols-3 gap-1.5 rounded-2xl border border-primary/20 bg-card/90 p-1.5">
        {[
          { id: "hero" as const, label: "الهيرو والأقسام", icon: Crown },
          { id: "products" as const, label: "توزيع المنتجات", icon: Store },
          { id: "campaign" as const, label: "حملات الواجهة", icon: Flame },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = homeSection === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setHomeSection(tab.id)}
              className={cn(
                "flex items-center justify-center gap-1.5 rounded-xl py-2.5 px-2 text-xs font-extrabold transition-all",
                active
                  ? "btn-luxury-gold shadow-sm"
                  : "text-muted-foreground hover:text-foreground hover:bg-muted/60"
              )}
            >
              <Icon className="size-3.5 shrink-0" />
              <span className="truncate">{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 3: Visual Seasonal Campaign Designer & Live Preview */}
      {homeSection === "campaign" && (
      <Card className="rounded-2xl border-primary/30 bg-gradient-to-l from-primary/8 via-card to-card overflow-hidden">
        <CardContent className="p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-serif text-base sm:text-lg font-extrabold text-primary flex items-center gap-2">
                <Flame className="size-4" />
                استوديو تصميم حملات الواجهة (Black Friday / رمضان / فلاش سيل)
              </h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                صورة إعلانية فاخرة بنفس لغة تصميم A2Z تظهر مكان العلبة الدوّارة 360° وترجع تلقائياً للأصل بانتهاء المدة
              </p>
            </div>
            <div className="flex items-center gap-2">
              {isCampaignCurrentlyActive(config.campaign) ? (
                <>
                  <Badge className="bg-emerald-500/20 text-emerald-500 border border-emerald-500/40 text-[11px]">
                    حملة نشطة الآن: {CAMPAIGN_THEME_META[config.campaign!.theme].labelAr}
                  </Badge>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      commitConfig(
                        { ...config, campaign: null },
                        "تم إنهاء الحملة وإرجاع الواجهة الرئيسية لتصميم A2Z الأصلي!"
                      )
                    }
                    className="h-8 rounded-xl border-destructive/40 text-xs text-destructive hover:bg-destructive/10"
                  >
                    <RotateCcw className="ml-1 size-3.5" />
                    إرجاع التصميم الأصلي
                  </Button>
                </>
              ) : (
                <Badge variant="outline" className="text-[11px] text-muted-foreground">
                  الهوية الذهبية الأصلية مفعّلة
                </Badge>
              )}
            </div>
          </div>

          {/* 5 Instant One-Click Luxury Presets */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
            {(["black_friday", "ramadan_gold", "summer_ember", "flash_sale", "platinum_noir"] as Exclude<HomeCampaignThemeId, "default">[]).map(
              (themeId) => {
                const meta = CAMPAIGN_THEME_META[themeId];
                const isSelected = config.campaign?.enabled && config.campaign.theme === themeId;
                return (
                  <button
                    key={themeId}
                    type="button"
                    onClick={() => {
                      const preset = buildSeasonalCampaignPreset(themeId);
                      setConfig((prev) => ({ ...prev, campaign: preset.campaign }));
                      toast.info(`تم تحميل قالب «${meta.labelAr}» — راجع المعاينة واضغط «نشر الحملة الآن»`);
                    }}
                    className={cn(
                      "rounded-xl border bg-gradient-to-br p-3 text-right transition-all",
                      meta.gradientClass,
                      isSelected
                        ? "border-primary ring-2 ring-primary/40"
                        : "border-white/12 hover:border-primary/50"
                    )}
                  >
                    <span className={cn("inline-block rounded-full border px-2 py-0.5 text-[9.5px] font-bold", meta.badgeBg)}>
                      قالب جاهز
                    </span>
                    <p className="mt-1.5 text-xs font-extrabold text-white leading-snug">
                      {meta.labelAr}
                    </p>
                  </button>
                );
              }
            )}
          </div>

          {/* Live Editable Campaign Fields + Visual Mini Preview */}
          {config.campaign && config.campaign.enabled && (
            <div className="grid grid-cols-1 lg:grid-cols-[1.15fr_0.85fr] gap-4 pt-2 border-t border-border/60">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-[11px]">عنوان العرض (داخل التصميم والهيرو)</Label>
                  <Input
                    value={config.campaign.heroHeadline || ""}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        campaign: prev.campaign ? { ...prev.campaign, heroHeadline: e.target.value } : null,
                      }))
                    }
                    className="h-9 text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px]">الكلمة الذهبية البارزة</Label>
                  <Input
                    value={config.campaign.heroHighlight || ""}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        campaign: prev.campaign ? { ...prev.campaign, heroHighlight: e.target.value } : null,
                      }))
                    }
                    className="h-9 text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px]">شارة الخصم (مدمجة داخل الصورة)</Label>
                  <Input
                    value={config.campaign.discountBadge || ""}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        campaign: prev.campaign ? { ...prev.campaign, discountBadge: e.target.value } : null,
                      }))
                    }
                    className="h-9 text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px]">كود الكوبون (مدمج داخل الصورة + نسخ سريع)</Label>
                  <Input
                    dir="ltr"
                    value={config.campaign.promoCouponCode || ""}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        campaign: prev.campaign
                          ? { ...prev.campaign, promoCouponCode: e.target.value.toUpperCase() }
                          : null,
                      }))
                    }
                    className="h-9 text-xs font-mono"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px] flex items-center gap-1">
                    <Clock className="size-3 text-primary" />
                    انتهاء تلقائي للحملة (اختياري)
                  </Label>
                  <Input
                    type="datetime-local"
                    dir="ltr"
                    value={config.campaign.endsAt ? config.campaign.endsAt.slice(0, 16) : ""}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        campaign: prev.campaign
                          ? {
                              ...prev.campaign,
                              endsAt: e.target.value ? new Date(e.target.value).toISOString() : null,
                            }
                          : null,
                      }))
                    }
                    className="h-9 text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px] flex items-center gap-1">
                    <Tag className="size-3 text-emerald-400" />
                    خصم باقة الرئيسية التلقائي (%)
                  </Label>
                  <Input
                    type="number"
                    min={0}
                    max={60}
                    value={config.bundleDiscountPct ?? 0}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        bundleDiscountPct: Math.max(0, Math.min(60, Number(e.target.value) || 0)),
                      }))
                    }
                    className="h-9 text-xs"
                  />
                </div>
              </div>

              {/* Real Rendered HD Campaign Poster Preview (Replaces 360° Hero Jar on Home) */}
              <div className="flex flex-col justify-between gap-3">
                <CampaignPosterPreview
                  campaign={config.campaign}
                  products={products.filter((p) => p.category !== "إكسسوارات الجيم")}
                  compact
                  replaceHero360={config.campaign.replaceHero360 !== false}
                  onToggleReplaceHero360={(val) =>
                    setConfig((prev) => ({
                      ...prev,
                      campaign: prev.campaign ? { ...prev.campaign, replaceHero360: val } : null,
                    }))
                  }
                  onPosterReady={(poster) => setPendingCampaignPoster(poster)}
                />

                <Button
                  type="button"
                  disabled={saveMutation.isPending || uploadCampaignPosterMutation.isPending}
                  onClick={async () => {
                    let finalHeroUrl = config.campaign?.heroImageUrl ?? null;
                    if (config.campaign?.replaceHero360 !== false && pendingCampaignPoster) {
                      if (pendingCampaignPoster.base64) {
                        try {
                          const mime =
                            pendingCampaignPoster.mimeType === "image/png" ||
                            pendingCampaignPoster.mimeType === "image/webp"
                              ? pendingCampaignPoster.mimeType
                              : "image/jpeg";
                          const uploaded = await uploadCampaignPosterMutation.mutateAsync({
                            fileBase64: pendingCampaignPoster.base64,
                            fileName: `campaign-${config.campaign?.theme || "promo"}-${Date.now().toString(36)}.${pendingCampaignPoster.ext || "jpg"}`,
                            mimeType: mime,
                          });
                          finalHeroUrl = uploaded.url;
                        } catch {
                          finalHeroUrl = pendingCampaignPoster.dataUrl;
                        }
                      } else if (pendingCampaignPoster.dataUrl) {
                        finalHeroUrl = pendingCampaignPoster.dataUrl;
                      }
                    }
                    const nextCfg: HomeLayoutConfig = {
                      ...config,
                      campaign: config.campaign
                        ? { ...config.campaign, heroImageUrl: finalHeroUrl }
                        : null,
                    };
                    commitConfig(
                      nextCfg,
                      "تم نشر تصميم وصورة الحملة مكان العلبة الدوّارة 360° على الرئيسية فوراً! 🔥"
                    );
                  }}
                  className="btn-luxury-gold h-10 w-full rounded-xl text-xs font-extrabold"
                >
                  <Sparkles className="ml-1.5 size-4" />
                  {uploadCampaignPosterMutation.isPending
                    ? "جاري رفع صورة التصميم..."
                    : "نشر الحملة والصورة على الواجهة الرئيسية الآن ✓"}
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>
      )}

      {/* TAB 1: Hero Featured Product + Section Toggles */}
      {homeSection === "hero" && (
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Hero Product Preview */}
        <Card className="border-primary/20">
          <CardContent className="p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-serif text-base font-extrabold text-primary flex items-center gap-2">
                <Crown className="size-4" />
                منتج الواجهة الرئيسية (Hero)
              </h3>
              {config.heroProductId && (
                <button
                  type="button"
                  onClick={() => selectHeroProduct(null)}
                  className="text-xs text-muted-foreground hover:text-primary"
                >
                  رجّع علبة البروتين الافتراضية
                </button>
              )}
            </div>

            {effectiveHeroProduct && (
              <div className="flex items-center gap-4 rounded-2xl border border-primary/20 bg-background/70 p-3.5">
                <img
                  src={effectiveHeroProduct.imageUrl}
                  alt={effectiveHeroProduct.name}
                  className="size-20 rounded-xl border border-primary/25 object-cover shrink-0"
                />
                <div className="min-w-0 flex-1">
                  <Badge variant="secondary" className="mb-1 text-[10px]">
                    {effectiveHeroProduct.category}
                  </Badge>
                  <p className="font-bold text-sm truncate">{effectiveHeroProduct.name}</p>
                  <p className="text-xs text-muted-foreground">{effectiveHeroProduct.brand}</p>
                  <p className="mt-1 font-extrabold text-sm text-primary tabular-price">
                    {formatEgp(effectiveHeroProduct.price)}
                  </p>
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <Label className="text-xs font-bold">اختر منتج الواجهة الرئيسية:</Label>
              <select
                value={config.heroProductId ?? ""}
                onChange={(e) => {
                  const id = e.target.value ? Number(e.target.value) : null;
                  const chosen = id ? products.find((item) => item.id === id) : undefined;
                  selectHeroProduct(id, chosen?.name);
                }}
                className="h-10 w-full rounded-xl border border-primary/25 bg-background px-3 text-sm text-foreground focus:border-primary focus:outline-none"
              >
                <option value="">تلقائي (علبة البروتين الرئيسية — Gold Standard Whey)</option>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.category}) — {formatEgp(p.price)}
                  </option>
                ))}
              </select>
            </div>
          </CardContent>
        </Card>

        {/* Home Section Visibility + Bundle Title */}
        <Card className="border-primary/20">
          <CardContent className="p-5 space-y-4">
            <h3 className="font-serif text-base font-extrabold text-primary flex items-center gap-2">
              <Eye className="size-4" />
              إظهار وإخفاء أقسام الشاشة الرئيسية
            </h3>

            <div className="grid grid-cols-2 gap-3">
              {[
                { key: "showBestSellers", label: "قسم الأكثر مبيعاً للنخبة" },
                { key: "showBundle", label: "قسم الباقة المتكاملة" },
                { key: "showNewArrivals", label: "قسم وصل حديثاً" },
                { key: "showNewsletter", label: "قسم النشرة البريدية VIP" },
              ].map((sec) => (
                <label
                  key={sec.key}
                  className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-primary/15 bg-background/60 p-2.5 text-xs font-semibold hover:border-primary/40"
                >
                  <Checkbox
                    checked={Boolean(config[sec.key as keyof HomeLayoutConfig])}
                    onCheckedChange={(checked) =>
                      commitConfig({ ...config, [sec.key]: Boolean(checked) })
                    }
                  />
                  <span>{sec.label}</span>
                </label>
              ))}
            </div>

            <div className="space-y-1.5 pt-1">
              <Label className="text-xs font-bold">عنوان الباقة المتكاملة بالرئيسية:</Label>
              <Input
                value={config.bundleTitle}
                onChange={(e) => setConfig((prev) => ({ ...prev, bundleTitle: e.target.value }))}
                placeholder="باقة الضخامة والنشاط المتكاملة"
                className="h-10 rounded-xl bg-background/70"
              />
            </div>
          </CardContent>
        </Card>
      </div>
      )}

      {/* TAB 2: Per-Product Home vs Store-Only Manager */}
      {homeSection === "products" && (
      <Card className="rounded-2xl border-primary/20">
        <CardContent className="p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-serif text-base sm:text-lg font-extrabold text-primary flex items-center gap-2">
                <Store className="size-5" />
                تحكم بكل منتج: على الشاشة الرئيسية أم في المتجر فقط
              </h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                الأكثر مبيعاً ({effectiveBestSellerIds.length}) • وصل حديثاً ({effectiveNewArrivalIds.length}) • الباقة ({effectiveBundleIds.length}) • في المتجر فقط ({storeOnlyCount})
              </p>
            </div>

            <div className="relative w-full sm:w-64">
              <Search className="absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="ابحث عن منتج..."
                className="h-9 rounded-xl pr-9 bg-background/70 text-sm"
              />
            </div>
          </div>

          {/* Category filter pills */}
          <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => setCategoryFilter("all")}
              className={cn(
                "shrink-0 rounded-full px-3 py-1 text-xs font-bold transition-colors",
                categoryFilter === "all"
                  ? "gold-gradient"
                  : "border border-primary/15 bg-background text-muted-foreground"
              )}
            >
              الكل ({products.length})
            </button>
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={cn(
                  "shrink-0 rounded-full px-3 py-1 text-xs font-bold transition-colors",
                  categoryFilter === cat
                    ? "gold-gradient"
                    : "border border-primary/15 bg-background text-muted-foreground"
                )}
              >
                {cat}
              </button>
            ))}
          </div>

          {/* Product rows */}
          <div className="space-y-2.5">
            {filteredProducts.map((p) => {
              const isHero = effectiveHeroProduct?.id === p.id;
              const isStoreOnly = hiddenSet.has(p.id);
              const inBest = !isStoreOnly && effectiveBestSellerIds.includes(p.id);
              const inNew = !isStoreOnly && effectiveNewArrivalIds.includes(p.id);
              const inBundle = !isStoreOnly && effectiveBundleIds.includes(p.id);

              return (
                <div
                  key={p.id}
                  className={cn(
                    "flex flex-col gap-3 rounded-2xl border p-3 sm:flex-row sm:items-center sm:justify-between",
                    isStoreOnly
                      ? "border-border/60 bg-background/40 opacity-85"
                      : "border-primary/20 bg-background/80"
                  )}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <img
                      src={p.imageUrl}
                      alt={p.name}
                      loading="lazy"
                      decoding="async"
                      className="size-13 shrink-0 rounded-xl border border-primary/15 object-cover"
                    />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="font-bold text-sm truncate">{p.name}</p>
                        {isHero && (
                          <Badge className="gold-gradient text-[10px] border-0">الواجهة الرئيسية</Badge>
                        )}
                        {isStoreOnly ? (
                          <Badge variant="secondary" className="text-[10px]">في المتجر فقط</Badge>
                        ) : (
                          <Badge variant="outline" className="border-primary/30 text-primary text-[10px]">
                            {p.category}
                          </Badge>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        {p.brand} • <span className="font-bold text-primary tabular-price">{formatEgp(p.price)}</span>
                      </p>
                    </div>
                  </div>

                  {/* Quick placement toggle buttons */}
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => selectHeroProduct(p.id, p.name)}
                      className={cn(
                        "inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-bold transition-colors",
                        isHero
                          ? "gold-gradient border-primary"
                          : "border-primary/20 bg-card text-muted-foreground hover:text-primary"
                      )}
                    >
                      <Crown className="size-3" />
                      رئيسي (Hero)
                    </button>

                    <button
                      type="button"
                      onClick={() => toggleBestSeller(p.id)}
                      className={cn(
                        "inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-bold transition-colors",
                        inBest
                          ? "border-primary bg-primary/20 text-primary"
                          : "border-border bg-card text-muted-foreground hover:text-foreground"
                      )}
                    >
                      {inBest ? <Check className="size-3" /> : <Star className="size-3" />}
                      الأكثر مبيعاً
                    </button>

                    <button
                      type="button"
                      onClick={() => toggleNewArrival(p.id)}
                      className={cn(
                        "inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-bold transition-colors",
                        inNew
                          ? "border-primary bg-primary/20 text-primary"
                          : "border-border bg-card text-muted-foreground hover:text-foreground"
                      )}
                    >
                      {inNew ? <Check className="size-3" /> : <Sparkles className="size-3" />}
                      وصل حديثاً
                    </button>

                    <button
                      type="button"
                      onClick={() => toggleBundle(p.id)}
                      className={cn(
                        "inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-bold transition-colors",
                        inBundle
                          ? "border-primary bg-primary/20 text-primary"
                          : "border-border bg-card text-muted-foreground hover:text-foreground"
                      )}
                    >
                      {inBundle ? <Check className="size-3" /> : <Package className="size-3" />}
                      الباقة
                    </button>

                    <button
                      type="button"
                      onClick={() => toggleStoreOnly(p.id)}
                      className={cn(
                        "inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-bold transition-colors",
                        isStoreOnly
                          ? "border-destructive/50 bg-destructive/15 text-destructive"
                          : "border-border bg-card text-muted-foreground hover:text-destructive"
                      )}
                    >
                      <EyeOff className="size-3" />
                      المتجر فقط
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex justify-end border-t border-primary/15 pt-4">
            <button
              type="button"
              onClick={handleSave}
              disabled={saveMutation.isPending}
              className="btn-luxury-gold inline-flex h-11 items-center gap-2 rounded-xl px-7 text-sm disabled:opacity-60"
            >
              <Save className="size-4" />
              <span>{saveMutation.isPending ? "جاري الحفظ..." : "حفظ وتطبيق على الشاشة الرئيسية فوراً"}</span>
            </button>
          </div>
        </CardContent>
      </Card>
      )}
    </div>
  );
}
