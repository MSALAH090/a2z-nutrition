import {
  CheckCircle2,
  ExternalLink,
  Globe,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatEgp } from "@/components/ProductCard";
import type {
  MarketPriceRadarResult,
  MarketPricingTierRecommendation,
} from "@shared/aiCommanderTypes";
import { cn } from "@/lib/utils";

interface MarketPriceRadarCardProps {
  result: MarketPriceRadarResult;
  onApplyTier?: (tier: MarketPricingTierRecommendation) => void;
  applyButtonLabel?: string;
  compact?: boolean;
}

export function MarketPriceRadarCard({
  result,
  onApplyTier,
  applyButtonLabel = "اعتماد السعر",
  compact = false,
}: MarketPriceRadarCardProps) {
  return (
    <div
      className={cn(
        "rounded-2xl border border-primary/30 bg-gradient-to-br from-primary/10 via-card to-card space-y-3.5",
        compact ? "p-3" : "p-4 sm:p-5"
      )}
      dir="rtl"
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-extrabold text-primary">
              <Globe className="size-4 shrink-0" />
              رادار أسعار السوق المصري — {result.productName}
            </span>
            <Badge
              variant="outline"
              className={cn(
                "text-[10px] font-bold",
                result.isLiveGrounded
                  ? "border-emerald-500/40 bg-emerald-500/12 text-emerald-500"
                  : "border-primary/35 bg-primary/10 text-primary"
              )}
            >
              {result.isLiveGrounded
                ? "بحث حي على Google ✓"
                : "تحليل السوق المصري"}
            </Badge>
          </div>
          <p className="text-[11.5px] text-muted-foreground mt-1 leading-relaxed">
            {result.positionVerdictAr}
          </p>
        </div>
      </div>

      {/* 3 Core Market Metrics: Min / Avg / Max */}
      <div className="grid grid-cols-3 gap-2">
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/8 p-2.5 text-center">
          <p className="text-[10px] text-muted-foreground flex items-center justify-center gap-1">
            <TrendingDown className="size-3 text-emerald-500" />
            أرخص منافس
          </p>
          <p className="font-serif text-sm sm:text-base font-extrabold text-emerald-500 mt-0.5 tabular-price">
            {formatEgp(result.minPriceEgp)}
          </p>
        </div>
        <div className="rounded-xl border border-primary/35 bg-primary/10 p-2.5 text-center">
          <p className="text-[10px] text-muted-foreground">متوسط السوق</p>
          <p className="font-serif text-sm sm:text-base font-extrabold text-primary mt-0.5 tabular-price">
            {formatEgp(result.avgPriceEgp)}
          </p>
        </div>
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/8 p-2.5 text-center">
          <p className="text-[10px] text-muted-foreground flex items-center justify-center gap-1">
            <TrendingUp className="size-3 text-amber-500" />
            أعلى منافس
          </p>
          <p className="font-serif text-sm sm:text-base font-extrabold text-amber-500 mt-0.5 tabular-price">
            {formatEgp(result.maxPriceEgp)}
          </p>
        </div>
      </div>

      {/* 3 Smart Cost-Aware Recommendations */}
      <div className="space-y-2">
        <p className="text-[11px] font-extrabold text-foreground flex items-center gap-1.5">
          <Sparkles className="size-3.5 text-primary" />
          ترشيحات التسعير الذكية لـ A2Z (اضغط لاختيار السعر):
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          {result.recommendations.map((tier) => {
            const isBest = tier.tier === "balanced";
            return (
              <div
                key={tier.tier}
                className={cn(
                  "rounded-xl border p-3 flex flex-col justify-between gap-2 transition-all",
                  isBest
                    ? "border-primary/55 bg-primary/10 shadow-[0_6px_20px_rgba(242,202,80,0.12)]"
                    : "border-border/80 bg-background/75"
                )}
              >
                <div className="space-y-1">
                  <p
                    className={cn(
                      "text-[11px] font-extrabold",
                      isBest ? "text-primary" : "text-foreground"
                    )}
                  >
                    {tier.labelAr}
                  </p>
                  <div className="flex items-baseline gap-1.5 flex-wrap">
                    <span className="font-serif text-lg font-extrabold text-foreground tabular-price">
                      {formatEgp(tier.priceEgp)}
                    </span>
                    {tier.compareAtPriceEgp && (
                      <span className="text-[11px] text-muted-foreground line-through tabular-price">
                        {formatEgp(tier.compareAtPriceEgp)}
                      </span>
                    )}
                  </div>
                  {tier.netProfitEgp !== null && tier.marginPct !== null && (
                    <p className="text-[11px] font-bold text-emerald-500 tabular-price">
                      ربح صافي: +{formatEgp(tier.netProfitEgp)} ({tier.marginPct}
                      %)
                    </p>
                  )}
                  <p className="text-[10.5px] text-muted-foreground leading-snug">
                    {tier.rationaleAr}
                  </p>
                </div>

                {onApplyTier && (
                  <Button
                    type="button"
                    size="sm"
                    variant={isBest ? "default" : "outline"}
                    onClick={() => onApplyTier(tier)}
                    className={cn(
                      "h-8 w-full rounded-lg text-[11px] font-extrabold mt-1",
                      isBest
                        ? "btn-luxury-gold border-0"
                        : "border-primary/35 text-primary hover:bg-primary/10"
                    )}
                  >
                    <CheckCircle2 className="ml-1 size-3.5" />
                    {applyButtonLabel}
                  </Button>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Verified Competitor Quotes */}
      {result.competitors.length > 0 && (
        <div className="space-y-1.5 pt-1 border-t border-border/60">
          <p className="text-[11px] font-bold text-muted-foreground">
            المتاجر المنافسة التي تم رصدها في مصر ({result.competitors.length}):
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-48 overflow-y-auto">
            {result.competitors.map((comp, idx) => (
              <div
                key={`${comp.storeName}-${comp.priceEgp}-${idx}`}
                className="flex items-center justify-between gap-2 rounded-lg border border-border/70 bg-background/70 px-2.5 py-1.5 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-bold truncate">{comp.storeName}</p>
                  <p className="text-[10px] text-muted-foreground truncate">
                    {comp.productTitle}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <span className="font-extrabold text-primary tabular-price">
                    {formatEgp(comp.priceEgp)}
                  </span>
                  {comp.url && (
                    <a
                      href={comp.url}
                      target="_blank"
                      rel="noreferrer"
                      title="فتح صفحة المنافس"
                      className="text-muted-foreground hover:text-primary"
                    >
                      <ExternalLink className="size-3.5" />
                    </a>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Summary & Grounded Sources */}
      {result.summaryAr && (
        <p className="text-[11px] text-muted-foreground bg-background/60 rounded-xl px-3 py-2 border border-border/50 leading-relaxed">
          {result.summaryAr}
        </p>
      )}
    </div>
  );
}
