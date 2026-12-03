import { useRef, useState } from "react";
import {
  Check,
  Copy,
  Download,
  Flame,
  ImagePlus,
  LayoutTemplate,
  Megaphone,
  RefreshCw,
  Sparkles,
  Store,
  X,
} from "lucide-react";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { formatEgp } from "@/components/ProductCard";
import { prepareImageForUpload } from "@/lib/compressImageForUpload";
import type {
  AiAdPackageResult,
  AiAdPlatformPreset,
  AiAdVisualStyle,
  AiCategoryBannerId,
} from "@shared/aiCommanderTypes";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

interface AdFactoryProduct {
  id: number;
  name: string;
  brand: string;
  category: string;
  imageUrl: string;
  price: number;
}

interface AiAdFactoryPanelProps {
  products: AdFactoryProduct[];
  onPublished: () => Promise<void> | void;
}

const PLATFORM_OPTIONS: Array<{
  id: AiAdPlatformPreset;
  label: string;
  ratio: string;
}> = [
  { id: "ig_fb_feed_4_5", label: "فييد الأكثر مبيعاً", ratio: "4:5" },
  { id: "ig_post_1_1", label: "بوست مربع", ratio: "1:1" },
  { id: "story_reel_9_16", label: "ستوري / ريلز", ratio: "9:16" },
  { id: "hero_banner_16_9", label: "بانر عريض", ratio: "16:9" },
];

const STYLE_OPTIONS: Array<{
  id: AiAdVisualStyle;
  label: string;
  hint: string;
  accent: string;
}> = [
  {
    id: "obsidian_gold_anubis",
    label: "أوبسيديان وذهب ملكي",
    hint: "نفس ستايل هيرو A2Z الذهبي",
    accent: "from-amber-500/20 via-card to-card border-primary/40",
  },
  {
    id: "cyber_blue_lightning",
    label: "برق أزرق سيبراني",
    hint: "ستايل البري وورك أوت والكرياتين",
    accent: "from-sky-500/20 via-card to-card border-sky-500/40",
  },
  {
    id: "volcanic_mass_ember",
    label: "بركان الضخامة الناري",
    hint: "ستايل الماس جينر والضخامة",
    accent: "from-orange-500/20 via-card to-card border-orange-500/40",
  },
  {
    id: "basalt_luxury_wall",
    label: "جدار البازلت الفاخر",
    hint: "إضاءة بوتيك نظيفة وتركيز على العلبة",
    accent: "from-zinc-500/20 via-card to-card border-zinc-500/40",
  },
];

export function AiAdFactoryPanel({
  products,
  onPublished,
}: AiAdFactoryPanelProps) {
  const [selectedIds, setSelectedIds] = useState<number[]>(
    products[0] ? [products[0].id] : []
  );
  const [platformPreset, setPlatformPreset] =
    useState<AiAdPlatformPreset>("ig_fb_feed_4_5");
  const [visualStyle, setVisualStyle] = useState<AiAdVisualStyle>(
    "obsidian_gold_anubis"
  );
  const [offerHeadline, setOfferHeadline] = useState("");
  const [priceBadgeText, setPriceBadgeText] = useState("");
  const [couponCode, setCouponCode] = useState("");
  const [extraPrompt, setExtraPrompt] = useState("");
  const [styleRef, setStyleRef] = useState<{
    dataUrl: string;
    base64: string;
    mimeType: string;
    name: string;
  } | null>(null);
  const styleRefInput = useRef<HTMLInputElement>(null);

  const [result, setResult] = useState<AiAdPackageResult | null>(null);
  const [activeCopyTab, setActiveCopyTab] = useState<
    "short" | "long" | "reel" | "targeting"
  >("short");
  const [bannerTarget, setBannerTarget] =
    useState<AiCategoryBannerId>("protein");

  const adMutation = trpc.admin.aiGenerateAdPackage.useMutation({
    onSuccess: (res) => {
      setResult(res);
      toast.success(
        "تم صناعة الإعلان الجاهز 8K + الكابشن + سكريبت الريلز والاستهداف بنجاح! 🔥"
      );
    },
    onError: (err) => {
      toast.error(err.message || "تعذر توليد الإعلان حالياً — جرب مرة أخرى");
    },
  });

  const publishMutation = trpc.admin.aiPublishDesignedImage.useMutation({
    onSuccess: async (res) => {
      await onPublished();
      toast.success(res.details[0] || "تم نشر تصميم الإعلان في المتجر بنجاح!");
    },
    onError: (err) => toast.error(err.message || "تعذر نشر التصميم"),
  });

  const toggleProduct = (id: number) => {
    setSelectedIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= 3) {
        toast.info("يمكنك اختيار حتى 3 منتجات كحد أقصى في الإعلان الواحد");
        return prev;
      }
      return [...prev, id];
    });
  };

  const handleStyleRefPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !file.type.startsWith("image/")) return;
    try {
      const prepared = await prepareImageForUpload(file);
      setStyleRef({
        dataUrl: `data:${prepared.mimeType};base64,${prepared.fileBase64}`,
        base64: prepared.fileBase64,
        mimeType: prepared.mimeType,
        name: prepared.fileName,
      });
      toast.success("تم إرفاق صورة مرجعية — سيصمّم الذكاء الاصطناعي بنفس أسلوبها!");
    } catch (err: any) {
      toast.error(err?.message || "تعذر قراءة الصورة المرجعية");
    }
  };

  const handleGenerate = () => {
    const chosenProducts = products.filter((p) => selectedIds.includes(p.id));
    const autoPriceBadge =
      priceBadgeText.trim() ||
      (chosenProducts.length === 1
        ? `${chosenProducts[0].price} ج.م`
        : chosenProducts.length > 1
          ? `باقة ${chosenProducts.reduce((s, p) => s + p.price, 0)} ج.م`
          : "");

    adMutation.mutate({
      productIds: selectedIds,
      platformPreset,
      visualStyle,
      offerHeadline: offerHeadline.trim() || undefined,
      priceBadgeText: autoPriceBadge || undefined,
      couponCode: couponCode.trim() || undefined,
      extraPrompt: extraPrompt.trim() || undefined,
      styleReference: styleRef
        ? { base64: styleRef.base64, mimeType: styleRef.mimeType }
        : null,
    });
  };

  const copyText = (text: string, label: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    toast.success(`تم نسخ ${label} بنجاح!`);
  };

  return (
    <div className="space-y-4">
      <Card className="rounded-2xl border-primary/30 bg-card/90 overflow-hidden">
        <CardContent className="p-4 sm:p-5 space-y-5">
          {/* Intro */}
          <div className="flex items-start gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary border border-primary/35">
              <Megaphone className="size-5" />
            </span>
            <div>
              <h3 className="font-bold text-sm sm:text-base flex items-center gap-2">
                مصنع الإعلانات الجاهزة بهوية A2Z (صورة 8K + كابشن + ريلز)
              </h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                اختر 1 إلى 3 منتجات حقيقية من متجرك وسيقوم الذكاء الاصطناعي بدمج علبها الفعلية في إعلان سينمائي بنفس ستايل التطبيق مع كابشن واستهداف جاهز للنشر!
              </p>
            </div>
          </div>

          {/* Step 1: Real Store Products Selector */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-extrabold text-foreground">
                1. اختر المنتجات الحقيقية من متجرك (حتى 3 منتجات):
              </span>
              <Badge variant="outline" className="text-[10.5px] border-primary/35 text-primary">
                محدد: {selectedIds.length} / 3
              </Badge>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2 max-h-52 overflow-y-auto p-0.5">
              {products.map((prod) => {
                const picked = selectedIds.includes(prod.id);
                return (
                  <button
                    key={prod.id}
                    type="button"
                    onClick={() => toggleProduct(prod.id)}
                    className={cn(
                      "relative flex items-center gap-2 rounded-xl border p-2 text-right transition-all",
                      picked
                        ? "border-primary bg-primary/14 shadow-sm"
                        : "border-border/70 bg-background/70 hover:border-primary/35"
                    )}
                  >
                    <img
                      src={prod.imageUrl}
                      alt={prod.name}
                      className="size-10 rounded-lg object-contain bg-[#0a0c10] p-0.5 shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-[11px] font-bold truncate">{prod.name}</p>
                      <p className="text-[10px] text-primary font-bold tabular-price">
                        {formatEgp(prod.price)}
                      </p>
                    </div>
                    {picked && (
                      <span className="absolute top-1 left-1 flex size-4 items-center justify-center rounded-full bg-primary text-primary-foreground">
                        <Check className="size-2.5" />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Step 2: Platform Size */}
          <div className="space-y-2">
            <span className="text-xs font-extrabold text-foreground block">
              2. مقاس المنصة الإعلانية:
            </span>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {PLATFORM_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setPlatformPreset(opt.id)}
                  className={cn(
                    "rounded-xl border px-3 py-2 text-right transition-all",
                    platformPreset === opt.id
                      ? "border-primary bg-primary/15 text-primary"
                      : "border-border bg-background/60 text-muted-foreground hover:border-primary/35"
                  )}
                >
                  <p className="text-xs font-extrabold">{opt.label}</p>
                  <p className="text-[10.5px] opacity-80 font-mono">{opt.ratio}</p>
                </button>
              ))}
            </div>
          </div>

          {/* Step 3: A2Z Visual DNA Style */}
          <div className="space-y-2">
            <span className="text-xs font-extrabold text-foreground block">
              3. أسلوب التصميم (نفس هوية التطبيق):
            </span>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
              {STYLE_OPTIONS.map((st) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => setVisualStyle(st.id)}
                  className={cn(
                    "rounded-xl border bg-gradient-to-br p-2.5 text-right transition-all",
                    st.accent,
                    visualStyle === st.id
                      ? "ring-2 ring-primary/50 border-primary"
                      : "opacity-80 hover:opacity-100"
                  )}
                >
                  <p className="text-xs font-extrabold text-foreground">
                    {st.label}
                  </p>
                  <p className="text-[10px] text-muted-foreground mt-0.5">
                    {st.hint}
                  </p>
                </button>
              ))}
            </div>
          </div>

          {/* Step 4: Ad Copy / Offer Controls */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="space-y-1">
              <label className="text-[11px] font-bold text-muted-foreground block">
                عنوان الإعلان (اختياري)
              </label>
              <Input
                value={offerHeadline}
                onChange={(e) => setOfferHeadline(e.target.value)}
                placeholder="مثال: أقوى عرض كرياتين في مصر"
                className="h-9 rounded-xl text-xs"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-bold text-muted-foreground block">
                شارة السعر / الخصم
              </label>
              <Input
                value={priceBadgeText}
                onChange={(e) => setPriceBadgeText(e.target.value)}
                placeholder="مثال: 850 ج.م أو خصم 20%"
                className="h-9 rounded-xl text-xs"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-bold text-muted-foreground block">
                كود خصم داخل الإعلان (اختياري)
              </label>
              <Input
                value={couponCode}
                onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
                placeholder="A2Z15"
                className="h-9 rounded-xl text-xs font-mono"
                dir="ltr"
              />
            </div>
          </div>

          <div className="space-y-2">
            <Textarea
              rows={2}
              value={extraPrompt}
              onChange={(e) => setExtraPrompt(e.target.value)}
              placeholder="تفاصيل إضافية تحب تضيفها للمشهد (اختياري — مثل: خلي فيه شرار دهبي حوالين العلبة أو خلفية بطل كمال أجسام...)"
              className="rounded-xl text-xs"
            />

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 pt-1">
              <input
                ref={styleRefInput}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={handleStyleRefPick}
              />
              <Button
                type="button"
                variant="outline"
                onClick={() => styleRefInput.current?.click()}
                className="h-10 rounded-xl border-primary/30 text-xs font-bold gap-1.5"
              >
                <ImagePlus className="size-4 text-primary" />
                {styleRef ? `مرجع: ${styleRef.name}` : "صورة مرجعية «اعمل زيها» (اختياري)"}
              </Button>
              {styleRef && (
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  onClick={() => setStyleRef(null)}
                  className="size-10 rounded-xl text-destructive shrink-0"
                >
                  <X className="size-4" />
                </Button>
              )}

              <Button
                type="button"
                disabled={adMutation.isPending}
                onClick={handleGenerate}
                className="btn-luxury-gold h-10 rounded-xl px-6 text-xs sm:text-sm font-extrabold gap-2 sm:mr-auto"
              >
                {adMutation.isPending ? (
                  <>
                    <RefreshCw className="size-4 animate-spin" />
                    جاري تصميم الإعلان 8K وكتابة النصوص...
                  </>
                ) : (
                  <>
                    <Flame className="size-4" />
                    اصنع الإعلان الجاهز + الكابشن الآن ✨
                  </>
                )}
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Generated Ad Result: HD Image + Full Egyptian Copy Pack */}
      {result && (
        <div className="grid grid-cols-1 lg:grid-cols-[0.95fr_1.05fr] gap-4">
          {/* Ad Image Preview + Export/Publish */}
          <Card className="rounded-2xl border-primary/35 bg-card/95 overflow-hidden">
            <CardContent className="p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <Badge className="bg-emerald-500/15 text-emerald-500 border border-emerald-500/35 text-[10.5px]">
                  ✨ {result.image.engine} • {result.image.aspectRatio}
                </Badge>
                <span className="text-[11px] text-muted-foreground">
                  جاهز للنشر فوراً
                </span>
              </div>

              <div className="overflow-hidden rounded-xl border border-primary/30 bg-[#07080b]">
                <img
                  src={result.image.dataUrl}
                  alt="إعلان A2Z الجاهز"
                  className="w-full max-h-[420px] object-contain"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    const a = document.createElement("a");
                    a.href = result.image.dataUrl;
                    a.download = `a2z-ad-${result.platformPreset}-${Date.now()}.${result.image.ext}`;
                    document.body.appendChild(a);
                    a.click();
                    document.body.removeChild(a);
                    toast.success("تم تحميل صورة الإعلان بجودة عالية!");
                  }}
                  className="btn-luxury-gold h-9 rounded-xl px-4 text-xs font-extrabold flex-1"
                >
                  <Download className="ml-1.5 size-3.5" />
                  تحميل الإعلان HD
                </Button>

                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={publishMutation.isPending}
                  onClick={() =>
                    publishMutation.mutate({
                      imageBase64: result.image.base64,
                      mimeType: result.image.mimeType,
                      target: "campaign_hero",
                      headline: offerHeadline.trim() || undefined,
                    })
                  }
                  className="h-9 rounded-xl text-xs border-primary/35"
                >
                  <Store className="ml-1.5 size-3.5 text-primary" />
                  نشر بالرئيسية
                </Button>
              </div>

              <div className="flex items-center gap-2 pt-1 border-t border-border/50">
                <select
                  value={bannerTarget}
                  onChange={(e) =>
                    setBannerTarget(e.target.value as AiCategoryBannerId)
                  }
                  className="h-8 flex-1 rounded-lg border border-border bg-background px-2 text-xs"
                >
                  <option value="protein">بانر البروتين</option>
                  <option value="massgainer">بانر الماس جينر</option>
                  <option value="preworkout">بانر البري وورك أوت</option>
                  <option value="creatine">بانر الكرياتين</option>
                  <option value="vitamins">بانر الفيتامينات</option>
                  <option value="gear">بانر المعدات</option>
                </select>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={publishMutation.isPending}
                  onClick={() =>
                    publishMutation.mutate({
                      imageBase64: result.image.base64,
                      mimeType: result.image.mimeType,
                      target: "category_banner",
                      bannerId: bannerTarget,
                    })
                  }
                  className="h-8 rounded-lg text-xs border-primary/35 shrink-0"
                >
                  <LayoutTemplate className="ml-1 size-3.5 text-primary" />
                  تعيين كبانر قسم
                </Button>
              </div>
            </CardContent>
          </Card>

          {/* Complete Ad Copy & Targeting Pack */}
          <Card className="rounded-2xl border-border/80 bg-card/95 overflow-hidden">
            <CardContent className="p-4 space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <h4 className="font-bold text-sm flex items-center gap-1.5 text-primary">
                  <Sparkles className="size-4" />
                  حزمة النصوص الإعلانية والاستهداف (مصر)
                </h4>
              </div>

              <div className="grid grid-cols-4 gap-1 rounded-xl border border-border bg-muted/40 p-1">
                {[
                  { id: "short" as const, label: "كابشن قصير" },
                  { id: "long" as const, label: "كابشن بيعي" },
                  { id: "reel" as const, label: "سكريبت ريلز" },
                  { id: "targeting" as const, label: "الاستهداف" },
                ].map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setActiveCopyTab(t.id)}
                    className={cn(
                      "rounded-lg py-1.5 px-1 text-[10.5px] sm:text-xs font-bold transition-all truncate",
                      activeCopyTab === t.id
                        ? "bg-card text-primary shadow-sm border border-primary/30"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              <div className="rounded-xl border border-border/70 bg-background/80 p-3.5 min-h-[190px] whitespace-pre-line text-xs sm:text-sm leading-relaxed">
                {activeCopyTab === "short" && result.copy.shortCaptionAr}
                {activeCopyTab === "long" && result.copy.longSalesCaptionAr}
                {activeCopyTab === "reel" && result.copy.reelScript15sAr}
                {activeCopyTab === "targeting" &&
                  `${result.copy.targetAudienceEgyptAr}\n\nزر الإجراء المقترح (CTA): ${result.copy.ctaAr}`}
              </div>

              {result.copy.hashtags.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {result.copy.hashtags.map((tag) => (
                    <Badge
                      key={tag}
                      variant="secondary"
                      className="text-[10.5px] font-semibold"
                    >
                      {tag}
                    </Badge>
                  ))}
                </div>
              )}

              <div className="flex flex-wrap gap-2 pt-1">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    const textToCopy =
                      activeCopyTab === "short"
                        ? `${result.copy.shortCaptionAr}\n\n${result.copy.hashtags.join(" ")}`
                        : activeCopyTab === "long"
                          ? `${result.copy.longSalesCaptionAr}\n\n${result.copy.hashtags.join(" ")}`
                          : activeCopyTab === "reel"
                            ? result.copy.reelScript15sAr
                            : result.copy.targetAudienceEgyptAr;
                    copyText(textToCopy, "النص والهاشتاجات");
                  }}
                  className="h-9 rounded-xl text-xs font-bold border-primary/35 text-primary flex-1"
                >
                  <Copy className="ml-1.5 size-3.5" />
                  نسخ النص الحالي + الهاشتاجات
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
