import { useState } from "react";
import { Flame, Megaphone, Palette, RotateCcw, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { AiCreativeDesignStudio } from "@/components/AiCreativeDesignStudio";
import { CampaignPosterPreview } from "@/components/CampaignPosterPreview";
import {
  buildSeasonalCampaignPreset,
  CAMPAIGN_THEME_META,
  type HomeCampaignThemeId,
} from "@shared/aiCommanderTypes";
import { cn } from "@/lib/utils";
import { AiAdFactoryPanel } from "./AiAdFactoryPanel";

interface StudioProductItem {
  id: number;
  name: string;
  brand: string;
  category: string;
  imageUrl: string;
  price: number;
}

interface AiStudioWorkspaceProps {
  products: StudioProductItem[];
  isBusy: boolean;
  onPublished: () => Promise<void> | void;
  onSendCampaignPrompt: (prompt: string) => void;
}

export function AiStudioWorkspace({
  products,
  isBusy,
  onPublished,
  onSendCampaignPrompt,
}: AiStudioWorkspaceProps) {
  const [studioMode, setStudioMode] = useState<"ads" | "design" | "campaign">(
    "ads"
  );
  const [campTheme, setCampTheme] =
    useState<Exclude<HomeCampaignThemeId, "default">>("black_friday");
  const [campDiscount, setCampDiscount] = useState<number>(15);
  const [campHours, setCampHours] = useState<number>(120);

  const previewPreset = buildSeasonalCampaignPreset(campTheme, {
    discountPercent: campDiscount,
    durationHours: campHours,
  });
  const previewMeta = CAMPAIGN_THEME_META[campTheme];

  return (
    <div className="space-y-4">
      {/* Clean 3-Mode Switcher Inside Creative Studio */}
      <div className="grid grid-cols-3 gap-1.5 rounded-2xl border border-border/80 bg-card/80 p-1.5">
        <button
          type="button"
          onClick={() => setStudioMode("ads")}
          className={cn(
            "flex items-center justify-center gap-1.5 rounded-xl py-2.5 px-2 text-[11px] sm:text-xs font-extrabold transition-all",
            studioMode === "ads"
              ? "btn-luxury-gold shadow-sm"
              : "text-muted-foreground hover:text-foreground hover:bg-muted/50"
          )}
        >
          <Megaphone className="size-3.5 shrink-0" />
          <span className="truncate">مصنع الإعلانات 🔥</span>
        </button>
        <button
          type="button"
          onClick={() => setStudioMode("design")}
          className={cn(
            "flex items-center justify-center gap-1.5 rounded-xl py-2.5 px-2 text-[11px] sm:text-xs font-extrabold transition-all",
            studioMode === "design"
              ? "btn-luxury-gold shadow-sm"
              : "text-muted-foreground hover:text-foreground hover:bg-muted/50"
          )}
        >
          <Palette className="size-3.5 shrink-0" />
          <span className="truncate">استوديو 8K</span>
        </button>
        <button
          type="button"
          onClick={() => setStudioMode("campaign")}
          className={cn(
            "flex items-center justify-center gap-1.5 rounded-xl py-2.5 px-2 text-[11px] sm:text-xs font-extrabold transition-all",
            studioMode === "campaign"
              ? "btn-luxury-gold shadow-sm"
              : "text-muted-foreground hover:text-foreground hover:bg-muted/50"
          )}
        >
          <Flame className="size-3.5 shrink-0" />
          <span className="truncate">الحملات الموسمية</span>
        </button>
      </div>

      {studioMode === "ads" ? (
        <AiAdFactoryPanel products={products} onPublished={onPublished} />
      ) : studioMode === "design" ? (
        <AiCreativeDesignStudio
          products={products.map((p) => ({
            id: p.id,
            name: p.name,
            category: p.category,
            imageUrl: p.imageUrl,
          }))}
          onPublished={onPublished}
        />
      ) : (
        <Card className="rounded-2xl border-primary/25 bg-card/90 overflow-hidden">
          <CardContent className="p-4 sm:p-5 space-y-4">
            <div>
              <h3 className="font-bold text-sm sm:text-base flex items-center gap-2">
                <Flame className="size-4 text-red-400" />
                مصمم حملات الواجهة الرئيسية (معاينة حية قبل النشر)
              </h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                اختر المناسبة ونسبة الخصم ومدة العرض التلقائية، وشاهد البوستر النهائي قبل الاعتماد.
              </p>
            </div>

            {/* Theme Pills */}
            <div className="flex flex-wrap gap-2">
              {(
                [
                  "black_friday",
                  "ramadan_gold",
                  "summer_ember",
                  "flash_sale",
                  "platinum_noir",
                ] as Exclude<HomeCampaignThemeId, "default">[]
              ).map((tid) => (
                <button
                  key={tid}
                  type="button"
                  onClick={() => setCampTheme(tid)}
                  className={cn(
                    "rounded-full border px-3.5 py-1.5 text-xs font-bold transition-all",
                    campTheme === tid
                      ? "border-primary bg-primary/18 text-primary"
                      : "border-border bg-background/70 text-muted-foreground hover:border-primary/40"
                  )}
                >
                  {CAMPAIGN_THEME_META[tid].labelAr}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-[0.9fr_1.1fr] gap-5 items-center">
              <div className="space-y-3.5">
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-muted-foreground block">
                      نسبة كوبون الحملة
                    </label>
                    <select
                      value={campDiscount}
                      onChange={(e) => setCampDiscount(Number(e.target.value))}
                      className="h-10 w-full rounded-xl border border-primary/25 bg-background px-3 text-xs font-bold"
                    >
                      {[10, 15, 20, 25].map((pct) => (
                        <option key={pct} value={pct}>
                          خصم {pct}%
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-muted-foreground block">
                      مدة الحملة
                    </label>
                    <select
                      value={campHours}
                      onChange={(e) => setCampHours(Number(e.target.value))}
                      className="h-10 w-full rounded-xl border border-primary/25 bg-background px-3 text-xs font-bold"
                    >
                      <option value={24}>24 ساعة (فلاش)</option>
                      <option value={72}>3 أيام</option>
                      <option value={120}>5 أيام</option>
                      <option value={168}>7 أيام (أسبوع)</option>
                      <option value={336}>14 يوم</option>
                    </select>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
                  <Button
                    type="button"
                    disabled={isBusy}
                    onClick={() => {
                      const durText =
                        campHours <= 48
                          ? `${campHours} ساعة`
                          : `${Math.round(campHours / 24)} أيام`;
                      const prompt = `صمّم وفعّل حملة ${previewMeta.labelAr} على الواجهة الرئيسية بخصم ${campDiscount}% لمدة ${durText} مع كوبون ${previewPreset.suggestedCouponCode} واعرض لي المعاينة للاعتماد`;
                      onSendCampaignPrompt(prompt);
                    }}
                    className="btn-luxury-gold h-10 flex-1 rounded-xl px-4 text-xs font-extrabold"
                  >
                    <Sparkles className="ml-1.5 size-3.5" />
                    جهّز خطة الحملة للاعتماد ✓
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={isBusy}
                    onClick={() =>
                      onSendCampaignPrompt(
                        "الغِ الحملة الحالية ورجّع الواجهة الرئيسية لتصميم A2Z الأصلي"
                      )
                    }
                    className="h-10 rounded-xl text-xs border-border"
                  >
                    <RotateCcw className="ml-1.5 size-3.5" />
                    إرجاع الأصل
                  </Button>
                </div>
              </div>

              <CampaignPosterPreview
                campaign={previewPreset.campaign}
                products={products.filter(
                  (p) => p.category !== "إكسسوارات الجيم"
                )}
                compact
              />
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
