import { useMemo, useRef, useState } from "react";
import {
  Calculator,
  FileSpreadsheet,
  Globe,
  ImagePlus,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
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
import type { MarketPriceRadarResult } from "@shared/aiCommanderTypes";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import type { AttachedChatImage } from "./aiCommanderHelpers";
import { MarketPriceRadarCard } from "./MarketPriceRadarCard";

interface AdminProductPriceRow {
  id: number;
  name: string;
  brand?: string;
  category: string;
  price: number;
  stock: number;
  costPrice?: number | null;
}

interface AiPricingWorkspaceProps {
  products: AdminProductPriceRow[];
  isBusy: boolean;
  onSubmitToChat: (prompt: string, attachment?: AttachedChatImage | null) => void;
}

export function AiPricingWorkspace({
  products,
  isBusy,
  onSubmitToChat,
}: AiPricingWorkspaceProps) {
  // Tool 0: Live Egypt Market Competitor Price Radar
  const [radarMode, setRadarMode] = useState<"catalog" | "custom">("catalog");
  const [radarProductId, setRadarProductId] = useState<string>(
    products[0]?.id ? String(products[0].id) : ""
  );
  const [radarCustomName, setRadarCustomName] = useState("");
  const [radarCustomCost, setRadarCustomCost] = useState("");
  const [radarResult, setRadarResult] = useState<MarketPriceRadarResult | null>(
    null
  );
  const radarMutation = trpc.admin.aiMarketPriceResearch.useMutation({
    onSuccess: (res) => {
      setRadarResult(res);
      toast.success(
        res.isLiveGrounded
          ? `تم رصد أسعار ${res.productName} من السوق المصري الحي!`
          : `تم تحليل نطاق السوق المصري لـ ${res.productName}`
      );
    },
    onError: (err) => {
      toast.error(err.message || "تعذر البحث عن أسعار السوق المصري حالياً");
    },
  });

  // Tool 1: Bulk Price List
  const [priceListText, setPriceListText] = useState("");
  const [sheetImage, setSheetImage] = useState<AttachedChatImage | null>(null);
  const sheetFileInputRef = useRef<HTMLInputElement>(null);

  // Tool 2: Live Pricing & Margin Simulator
  const [simCategory, setSimCategory] = useState<string>("all");
  const [simPercent, setSimPercent] = useState<number>(-10);
  const [simAsOffer, setSimAsOffer] = useState<boolean>(true);

  const selectedRadarProduct = useMemo(
    () => products.find((p) => String(p.id) === radarProductId) ?? products[0],
    [products, radarProductId]
  );

  const handleRunRadar = () => {
    if (radarMode === "catalog") {
      const target = selectedRadarProduct;
      if (!target) {
        toast.error("اختر منتجاً من المتجر أولاً");
        return;
      }
      radarMutation.mutate({ productId: target.id });
    } else {
      const name = radarCustomName.trim();
      if (name.length < 2) {
        toast.error("اكتب اسم المنتج للبحث عنه في السوق المصري");
        return;
      }
      const parsedCost = Number(radarCustomCost);
      radarMutation.mutate({
        productName: name,
        costPriceEgp:
          Number.isFinite(parsedCost) && parsedCost > 0 ? parsedCost : null,
      });
    }
  };

  const simCategories = useMemo(
    () =>
      Array.from(new Set(products.map((p) => p.category))).filter(Boolean),
    [products]
  );

  const simMetrics = useMemo(() => {
    const targets =
      simCategory === "all"
        ? products
        : products.filter((p) => p.category === simCategory);
    let retailDelta = 0;
    let marginSum = 0;
    let belowCostCount = 0;
    let lowMarginCount = 0;
    for (const p of targets) {
      const cost = p.costPrice ?? Math.round(p.price * 0.65);
      const nextPrice = Math.max(
        1,
        Math.round((p.price * (1 + simPercent / 100)) / 5) * 5
      );
      const nextProfit = nextPrice - cost;
      const nextMargin =
        nextPrice > 0 ? Math.round((nextProfit / nextPrice) * 100) : 0;
      retailDelta += (nextPrice - p.price) * (p.stock ?? 0);
      marginSum += nextMargin;
      if (nextPrice <= cost) belowCostCount++;
      else if (nextMargin < 12) lowMarginCount++;
    }
    return {
      count: targets.length,
      avgMargin: targets.length > 0 ? Math.round(marginSum / targets.length) : 0,
      retailDelta,
      belowCostCount,
      lowMarginCount,
    };
  }, [products, simCategory, simPercent]);

  const handleSheetPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !file.type.startsWith("image/")) return;
    if (file.size > 20 * 1024 * 1024) {
      toast.error("حجم الصورة يجب أن يكون أقل من 20 ميجابايت");
      return;
    }
    try {
      const prepared = await prepareImageForUpload(file);
      setSheetImage({
        dataUrl: `data:${prepared.mimeType};base64,${prepared.fileBase64}`,
        base64: prepared.fileBase64,
        mimeType: prepared.mimeType,
        name: prepared.fileName,
      });
      toast.success("تم إرفاق صورة الكشف — اضغط «تحليل وتجهيز الخطة»!");
    } catch (err: any) {
      toast.error(err?.message || "تعذر قراءة الصورة");
    }
  };

  const handleSubmitPriceList = () => {
    const trimmed = priceListText.trim();
    if (!trimmed && !sheetImage) {
      toast.error("الصق قائمة الأسعار أو ارفع صورة الكشف أولاً");
      return;
    }
    const prompt = trimmed
      ? `دي ليسته الأسعار الجديدة (سعر الشراء / سعر البيع) — عدّلي أسعار البيع والتكلفة لكل المنتجات دي دفعة واحدة واحسبلي هامش الربح قبل التنفيذ:\n${trimmed}`
      : "اقرأ كشف الأسعار المرفق في الصورة وحدّث أسعار الشراء (التكلفة) وأسعار البيع للمنتجات المطابقة في المتجر دفعة واحدة، واعرض لي جدول مقارنة وهامش الربح قبل التنفيذ.";

    const imgToSend = sheetImage;
    setPriceListText("");
    setSheetImage(null);
    onSubmitToChat(prompt, imgToSend);
  };

  return (
    <div className="space-y-5">
      {/* Tool 0: Live Egypt Market Competitor Price Radar */}
      <Card className="rounded-2xl border-primary/35 bg-gradient-to-br from-primary/10 via-card to-card overflow-hidden">
        <CardContent className="p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary border border-primary/35">
                <Globe className="size-5" />
              </span>
              <div>
                <h3 className="font-bold text-sm sm:text-base flex items-center gap-2">
                  رادار أسعار السوق والمنافسين الحي (مصر)
                </h3>
                <p className="text-xs text-muted-foreground mt-0.5">
                  يبحث مباشرة على جوجل في متاجر المكملات المصرية ليكشف لك أرخص وأعلى سعر منافس ويرشّحلك أفضل سعر حسب تكلفتك.
                </p>
              </div>
            </div>

            <div className="flex rounded-xl border border-primary/25 bg-background/70 p-0.5 text-[11px] font-bold">
              <button
                type="button"
                onClick={() => setRadarMode("catalog")}
                className={cn(
                  "rounded-lg px-2.5 py-1 transition-all",
                  radarMode === "catalog"
                    ? "btn-luxury-gold"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                منتج من متجري
              </button>
              <button
                type="button"
                onClick={() => setRadarMode("custom")}
                className={cn(
                  "rounded-lg px-2.5 py-1 transition-all",
                  radarMode === "custom"
                    ? "btn-luxury-gold"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                منتج جديد بالاسم
              </button>
            </div>
          </div>

          {radarMode === "catalog" ? (
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
              <select
                value={radarProductId || String(products[0]?.id ?? "")}
                onChange={(e) => setRadarProductId(e.target.value)}
                className="h-10 flex-1 rounded-xl border border-primary/25 bg-background px-3 text-xs font-bold outline-none focus:border-primary"
              >
                {products.map((p) => (
                  <option key={p.id} value={String(p.id)}>
                    {p.name} — سعرك: {formatEgp(p.price)}
                    {p.costPrice ? ` (التكلفة: ${formatEgp(p.costPrice)})` : ""}
                  </option>
                ))}
              </select>
              <Button
                type="button"
                disabled={radarMutation.isPending || products.length === 0}
                onClick={handleRunRadar}
                className="btn-luxury-gold h-10 rounded-xl px-5 text-xs font-extrabold gap-2 shrink-0"
              >
                {radarMutation.isPending ? (
                  <>
                    <RefreshCw className="size-4 animate-spin" />
                    جاري البحث على Google...
                  </>
                ) : (
                  <>
                    <Search className="size-4" />
                    افحص أسعار السوق الآن
                  </>
                )}
              </Button>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-[1.5fr_0.8fr_auto] gap-2.5">
              <Input
                value={radarCustomName}
                onChange={(e) => setRadarCustomName(e.target.value)}
                placeholder="مثال: Gold Standard Whey 2.27kg أو Crea Power 60 Servings"
                className="h-10 rounded-xl bg-background/80 text-xs"
              />
              <Input
                type="number"
                min={0}
                value={radarCustomCost}
                onChange={(e) => setRadarCustomCost(e.target.value)}
                placeholder="سعر شرائك/تكلفتك (اختياري)"
                className="h-10 rounded-xl bg-background/80 text-xs"
              />
              <Button
                type="button"
                disabled={radarMutation.isPending || !radarCustomName.trim()}
                onClick={handleRunRadar}
                className="btn-luxury-gold h-10 rounded-xl px-5 text-xs font-extrabold gap-2"
              >
                {radarMutation.isPending ? (
                  <>
                    <RefreshCw className="size-4 animate-spin" />
                    جاري البحث...
                  </>
                ) : (
                  <>
                    <Search className="size-4" />
                    ابحث في مصر
                  </>
                )}
              </Button>
            </div>
          )}

          {radarResult && (
            <MarketPriceRadarCard
              result={radarResult}
              applyButtonLabel={
                radarMode === "catalog"
                  ? "تجهيز تعديل السعر للاعتماد"
                  : "نسخ السعر"
              }
              onApplyTier={(tier) => {
                if (radarMode === "catalog" && selectedRadarProduct) {
                  const cmpTxt = tier.compareAtPriceEgp
                    ? ` مع سعر قبل الخصم ${tier.compareAtPriceEgp} ج.م`
                    : "";
                  onSubmitToChat(
                    `عدّل سعر منتج «${selectedRadarProduct.name}» إلى ${tier.priceEgp} ج.م${cmpTxt} بناءً على رادار السوق المصري (${tier.labelAr}) واعرض لي خطة التعديل للاعتماد.`
                  );
                } else {
                  navigator.clipboard?.writeText(String(tier.priceEgp)).catch(() => {});
                  toast.success(`تم نسخ السعر المرشّح: ${tier.priceEgp} ج.م`);
                }
              }}
            />
          )}
        </CardContent>
      </Card>

      {/* Tool 1: Bulk Purchase & Selling Price List Importer */}
      <Card className="rounded-2xl border-primary/25 bg-card/90 overflow-hidden">
        <CardContent className="p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary border border-primary/30">
                <FileSpreadsheet className="size-5" />
              </span>
              <div>
                <h3 className="font-bold text-sm sm:text-base">
                  تحديث قائمة أسعار الشراء والبيع بالجملة
                </h3>
                <p className="text-xs text-muted-foreground mt-0.5">
                  الصق رسالة المورد من واتساب أو ارفع صورة الفاتورة/الكشف — وسيجهّز الذكاء الاصطناعي جدول مقارنة كامل وهامش الربح للموافقة.
                </p>
              </div>
            </div>
            <Badge
              variant="outline"
              className="border-emerald-500/35 bg-emerald-500/10 text-emerald-500 text-[11px] gap-1"
            >
              <ShieldCheck className="size-3.5" />
              مراجعة قبل الحفظ
            </Badge>
          </div>

          <Textarea
            value={priceListText}
            onChange={(e) => setPriceListText(e.target.value)}
            rows={5}
            placeholder={`مثال للصق السريع:\nكريا باور 60 سكوب — شراء 650 بيع 850\nريد ريكس 60 سكوب — تكلفة 720 سعر 950\nأوبتيمم كرياتين 60 — شراء 980 بيع 1250`}
            className="rounded-xl border-primary/20 bg-background/70 text-sm leading-relaxed resize-y"
          />

          {sheetImage && (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-primary/35 bg-primary/8 p-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <img
                  src={sheetImage.dataUrl}
                  alt="صورة كشف الأسعار"
                  className="size-12 rounded-lg object-cover border border-primary/30 shrink-0"
                />
                <div className="min-w-0">
                  <p className="text-xs font-bold text-primary truncate">
                    {sheetImage.name}
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    سيقرأ الذكاء الاصطناعي كل الأسعار منها تلقائياً
                  </p>
                </div>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-8 shrink-0 text-muted-foreground hover:text-destructive"
                onClick={() => setSheetImage(null)}
              >
                <X className="size-4" />
              </Button>
            </div>
          )}

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
            <input
              ref={sheetFileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={handleSheetPick}
            />
            <Button
              type="button"
              variant="outline"
              onClick={() => sheetFileInputRef.current?.click()}
              className="h-10 rounded-xl border-primary/30 text-xs font-bold gap-2"
            >
              <ImagePlus className="size-4 text-primary" />
              {sheetImage ? "تغيير صورة الكشف" : "رفع صورة ورقة / كشف أسعار"}
            </Button>

            <Button
              type="button"
              disabled={isBusy || (!priceListText.trim() && !sheetImage)}
              onClick={handleSubmitPriceList}
              className="btn-luxury-gold h-10 rounded-xl px-5 text-xs sm:text-sm font-extrabold gap-2 sm:mr-auto"
            >
              <Send className="size-4" />
              تحليل القائمة وتجهيز خطة الاعتماد
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Tool 2: Live Profit & Pricing Simulator */}
      <Card className="rounded-2xl border-border/80 bg-card/90 overflow-hidden">
        <CardContent className="p-4 sm:p-5 space-y-4">
          <div className="flex items-start gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/12 text-emerald-500 border border-emerald-500/25">
              <Calculator className="size-5" />
            </span>
            <div>
              <h3 className="font-bold text-sm sm:text-base">
                محاكي التسعير والعروض الحي
              </h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                جرّب نسبة خصم أو زيادة على أي قسم وشاهد الأثر الفوري على هامش الربح وقيمة المخزون قبل إرسال الأمر.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-muted-foreground block">
                القسم المستهدف
              </label>
              <select
                value={simCategory}
                onChange={(e) => setSimCategory(e.target.value)}
                className="h-10 w-full rounded-xl border border-primary/25 bg-background px-3 text-xs font-semibold outline-none focus:border-primary"
              >
                <option value="all">
                  كل منتجات المتجر ({products.length})
                </option>
                {simCategories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold">
                <span className="text-muted-foreground">نسبة التعديل</span>
                <span
                  className={
                    simPercent < 0
                      ? "text-amber-500 font-extrabold"
                      : "text-emerald-500 font-extrabold"
                  }
                >
                  {simPercent > 0
                    ? `+${simPercent}% (زيادة)`
                    : `${simPercent}% (خصم)`}
                </span>
              </div>
              <input
                type="range"
                min={-35}
                max={35}
                step={1}
                value={simPercent}
                onChange={(e) => setSimPercent(Number(e.target.value))}
                className="w-full accent-primary cursor-pointer"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {simPercent < 0 && (
                <label className="flex items-center gap-1.5 text-xs font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={simAsOffer}
                    onChange={(e) => setSimAsOffer(e.target.checked)}
                    className="accent-primary size-4"
                  />
                  <span>شطب السعر القديم كعرض</span>
                </label>
              )}
              <Button
                type="button"
                disabled={simPercent === 0 || simMetrics.count === 0 || isBusy}
                onClick={() => {
                  const scope =
                    simCategory === "all"
                      ? "كل منتجات المتجر"
                      : `قسم ${simCategory}`;
                  const absPct = Math.abs(simPercent);
                  const prompt =
                    simPercent < 0
                      ? `${simAsOffer ? "اعمل عرض خصم" : "قلل أسعار"} ${scope} بنسبة ${absPct}% واحسب لي الأثر المالي وهوامش الربح قبل التنفيذ`
                      : `زوّد أسعار ${scope} بنسبة ${absPct}% واحسب لي الأثر المالي وهوامش الربح قبل التنفيذ`;
                  onSubmitToChat(prompt);
                }}
                className="btn-luxury-gold h-10 rounded-xl px-4 text-xs font-extrabold w-full sm:w-auto sm:mr-auto"
              >
                <Sparkles className="ml-1.5 size-3.5" />
                جهّز خطة للاعتماد
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 pt-1">
            <div className="rounded-xl border border-border bg-background/70 p-3">
              <p className="text-[11px] text-muted-foreground">عدد المنتجات</p>
              <p className="tabular-price text-base font-extrabold mt-0.5">
                {simMetrics.count} منتج
              </p>
            </div>
            <div className="rounded-xl border border-border bg-background/70 p-3">
              <p className="text-[11px] text-muted-foreground">
                متوسط هامش الربح
              </p>
              <p
                className={cn(
                  "tabular-price text-base font-extrabold mt-0.5",
                  simMetrics.avgMargin < 15
                    ? "text-destructive"
                    : "text-emerald-500"
                )}
              >
                {simMetrics.avgMargin}%
              </p>
            </div>
            <div className="rounded-xl border border-border bg-background/70 p-3">
              <p className="text-[11px] text-muted-foreground">
                أثر القيمة البيعية
              </p>
              <p
                className={cn(
                  "tabular-price text-base font-extrabold mt-0.5",
                  simMetrics.retailDelta >= 0
                    ? "text-emerald-500"
                    : "text-amber-500"
                )}
              >
                {simMetrics.retailDelta >= 0 ? "+" : ""}
                {formatEgp(simMetrics.retailDelta)}
              </p>
            </div>
            <div
              className={cn(
                "rounded-xl border p-3",
                simMetrics.belowCostCount > 0
                  ? "border-destructive/50 bg-destructive/10"
                  : "border-emerald-500/35 bg-emerald-500/10"
              )}
            >
              <p className="text-[11px] text-muted-foreground">
                درع حماية الأرباح
              </p>
              <p
                className={cn(
                  "text-xs font-extrabold mt-1",
                  simMetrics.belowCostCount > 0
                    ? "text-destructive"
                    : "text-emerald-500"
                )}
              >
                {simMetrics.belowCostCount > 0
                  ? `⚠️ ${simMetrics.belowCostCount} منتج تحت التكلفة!`
                  : simMetrics.lowMarginCount > 0
                    ? `🟡 ${simMetrics.lowMarginCount} بهامش منخفض`
                    : "✓ آمن ومربح 100%"}
              </p>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
