import { useEffect, useState, useRef } from "react";
import {
  Maximize2,
  RefreshCw,
  Upload,
  X,
  Sparkles,
  Check,
  Wand2,
} from "lucide-react";
import type { HomeCampaignConfig } from "@shared/aiCommanderTypes";
import {
  renderCampaignHeroPoster,
  type PosterProductSource,
  type RenderedCampaignPoster,
} from "@/lib/campaignPosterRenderer";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

type ReadyPosterPayload =
  | RenderedCampaignPoster
  | { dataUrl: string; base64?: string; mimeType?: string; ext?: string };

interface CachedPosterEntry {
  poster: ReadyPosterPayload;
  source: "gemini" | "studio";
  engineLabel: string;
}

// Memoize initial campaign poster per signature so reopening doesn't burn extra calls,
// while clicking "ابتكار تصميم جديد" or "طبّق الفكرة" ALWAYS bypasses cache with a fresh seed!
const aiPosterCache = new Map<string, CachedPosterEntry>();

interface CampaignPosterPreviewProps {
  campaign: HomeCampaignConfig;
  products: PosterProductSource[];
  /** Called whenever a fresh poster image (AI-generated, AI-art-directed, or uploaded) is ready */
  onPosterReady?: (poster: ReadyPosterPayload) => void;
  replaceHero360?: boolean;
  onToggleReplaceHero360?: (val: boolean) => void;
  compact?: boolean;
}

const QUICK_CREATIVE_CHIPS = [
  { label: "🔥 صخر أسود ونار ذهبية", prompt: "خلفية صخر بازلت أسود مع نار ذهبية متوهجة وإضاءة سينمائية فاخرة" },
  { label: "⚡ برق أزرق وطاقة", prompt: "تصميم طاقة قصوى بألوان أزرق ثلجي وبرق كهربائي ساطع وإضاءة ليزر" },
  { label: "🌙 ليالي رمضان وهلال", prompt: "تصميم رمضان فاخر أخضر زمردي داكن مع هلال ذهبي وفانوس وإضاءة ملكية" },
  { label: "👑 علبة واحدة مينيمال", prompt: "تصميم مينيمال أسود خالص وإطار ذهبي ملكي وعلبة واحدة كبيرة في المنتصف" },
];

export function CampaignPosterPreview({
  campaign,
  products,
  onPosterReady,
  replaceHero360 = true,
  onToggleReplaceHero360,
  compact = false,
}: CampaignPosterPreviewProps) {
  const generateAiMutation = trpc.admin.aiGenerateCampaignPoster.useMutation();
  const [posterUrl, setPosterUrl] = useState<string | null>(campaign.heroImageUrl || null);
  const [rendering, setRendering] = useState(false);
  const [statusLabel, setStatusLabel] = useState("الذكاء الاصطناعي يبتكر تصميم الحملة...");
  const [engineSource, setEngineSource] = useState<"gemini" | "studio" | "custom" | null>(
    campaign.heroImageUrl ? "custom" : null
  );
  const [engineLabel, setEngineLabel] = useState<string>(
    campaign.heroImageUrl ? "صورة محفوظة" : ""
  );
  const [creativeDirection, setCreativeDirection] = useState("");
  const [zoomOpen, setZoomOpen] = useState(false);
  const [customUploaded, setCustomUploaded] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const onPosterReadyRef = useRef(onPosterReady);
  onPosterReadyRef.current = onPosterReady;
  const variationSeedRef = useRef(0);
  const requestSeqRef = useRef(0);

  const selectTargetProducts = (): PosterProductSource[] => {
    const byId = new Map(products.map((p) => [p.id, p]));
    let selected: PosterProductSource[] = [];
    if (Array.isArray(campaign.featuredProductIds) && campaign.featuredProductIds.length > 0) {
      selected = campaign.featuredProductIds
        .map((id) => byId.get(id))
        .filter((p): p is PosterProductSource => Boolean(p));
    }
    if (selected.length === 0) {
      selected = products.slice(0, 3);
    }
    return selected.slice(0, 3);
  };

  const posterSignature = JSON.stringify({
    theme: campaign.theme,
    headline: campaign.heroHeadline,
    highlight: campaign.heroHighlight,
    disc: campaign.discountBadge,
    code: campaign.promoCouponCode,
    ids: campaign.featuredProductIds,
    prodCount: products.length,
  });

  const runGeneration = async (opts?: {
    forceFresh?: boolean;
    extraDirection?: string;
    notifyUser?: boolean;
  }) => {
    const seq = ++requestSeqRef.current;
    const selected = selectTargetProducts();
    const userDirection = (opts?.extraDirection ?? creativeDirection).trim();
    const cacheKey = `${posterSignature}|${userDirection}`;

    if (!opts?.forceFresh) {
      const cached = aiPosterCache.get(cacheKey);
      if (cached) {
        setPosterUrl(cached.poster.dataUrl);
        setEngineSource(cached.source);
        setEngineLabel(cached.engineLabel);
        onPosterReadyRef.current?.(cached.poster);
        return;
      }
    }

    const seed = opts?.forceFresh ? ++variationSeedRef.current : variationSeedRef.current;

    setRendering(true);
    setStatusLabel(
      userDirection
        ? "✨ الذكاء الاصطناعي ينفذ فكرتك الإبداعية الآن..."
        : "✨ الذكاء الاصطناعي يبتكر تصميماً جديداً بالكامل..."
    );

    try {
      const aiRes = await generateAiMutation.mutateAsync({
        theme: campaign.theme,
        headline: campaign.heroHeadline || undefined,
        highlight: campaign.heroHighlight || undefined,
        discountBadge: campaign.discountBadge || undefined,
        couponCode: campaign.promoCouponCode || undefined,
        creativeDirection: userDirection || undefined,
        productIds: selected.map((p) => p.id),
        productNames: selected.map((p) => p.name),
        variationSeed: seed,
      });

      if (seq !== requestSeqRef.current) return;

      if (aiRes.generated && aiRes.mode === "image") {
        const ready: ReadyPosterPayload = {
          dataUrl: aiRes.dataUrl,
          base64: aiRes.base64,
          mimeType: aiRes.mimeType,
          ext: aiRes.ext,
        };
        const niceEngine = aiRes.engine.includes("nano-banana")
          ? "Gemini Nano Banana 2.1"
          : aiRes.engine;
        aiPosterCache.set(cacheKey, {
          poster: ready,
          source: "gemini",
          engineLabel: niceEngine,
        });
        setPosterUrl(ready.dataUrl);
        setEngineSource("gemini");
        setEngineLabel(niceEngine);
        onPosterReadyRef.current?.(ready);
        if (opts?.notifyUser) {
          toast.success("تم ابتكار تصميم جديد بالذكاء الاصطناعي بنجاح ✨");
        }
        return;
      }

      if (aiRes.generated && aiRes.mode === "blueprint") {
        setStatusLabel(`✨ جاري رسم تصميم «${aiRes.blueprint.conceptNameAr}» بمنتجاتك...`);
        const rendered = await renderCampaignHeroPoster(campaign, selected, {
          blueprint: aiRes.blueprint,
          creativeDirection: userDirection,
          variationSeed: seed,
        });
        if (seq !== requestSeqRef.current) return;
        const label = `Gemini AI • ${aiRes.blueprint.conceptNameAr}`;
        aiPosterCache.set(cacheKey, {
          poster: rendered,
          source: "gemini",
          engineLabel: label,
        });
        setPosterUrl(rendered.dataUrl);
        setEngineSource("gemini");
        setEngineLabel(label);
        onPosterReadyRef.current?.(rendered);
        if (opts?.notifyUser) {
          toast.success(`تم ابتكار تصميم جديد: ${aiRes.blueprint.conceptNameAr} ✨`);
        }
        return;
      }

      // Local smart Arabic creative interpreter fallback (still obeys user prompt + cycles 8 distinct designs!)
      const rendered = await renderCampaignHeroPoster(campaign, selected, {
        creativeDirection: userDirection,
        variationSeed: seed,
      });
      if (seq !== requestSeqRef.current) return;
      const label = `استوديو SOLE • ${rendered.conceptNameAr}`;
      aiPosterCache.set(cacheKey, {
        poster: rendered,
        source: "studio",
        engineLabel: label,
      });
      setPosterUrl(rendered.dataUrl);
      setEngineSource("studio");
      setEngineLabel(label);
      onPosterReadyRef.current?.(rendered);
      if (opts?.notifyUser) {
        toast.success(`تم ابتكار تصميم جديد: ${rendered.conceptNameAr} ✨`);
      }
    } catch {
      if (seq !== requestSeqRef.current) return;
      try {
        const rendered = await renderCampaignHeroPoster(campaign, selected, {
          creativeDirection: userDirection,
          variationSeed: seed,
        });
        if (seq !== requestSeqRef.current) return;
        const label = `استوديو SOLE • ${rendered.conceptNameAr}`;
        aiPosterCache.set(cacheKey, {
          poster: rendered,
          source: "studio",
          engineLabel: label,
        });
        setPosterUrl(rendered.dataUrl);
        setEngineSource("studio");
        setEngineLabel(label);
        onPosterReadyRef.current?.(rendered);
        if (opts?.notifyUser) {
          toast.success(`تم ابتكار تصميم جديد: ${rendered.conceptNameAr} ✨`);
        }
      } catch {
        // Ignore silent fallback failure
      }
    } finally {
      if (seq === requestSeqRef.current) {
        setRendering(false);
      }
    }
  };

  useEffect(() => {
    if (customUploaded) return;
    if (campaign.heroImageUrl && !campaign.heroImageUrl.startsWith("data:")) {
      setPosterUrl(campaign.heroImageUrl);
      setEngineSource("custom");
      setEngineLabel("تصميم منشور حالياً");
      onPosterReadyRef.current?.({ dataUrl: campaign.heroImageUrl });
      return;
    }

    void runGeneration({ forceFresh: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [posterSignature, customUploaded]);

  const handleCustomFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !file.type.startsWith("image/")) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || "");
      const base64 = dataUrl.split(",")[1] || "";
      const ext = file.type.includes("png") ? "png" : file.type.includes("webp") ? "webp" : "jpg";
      setCustomUploaded(true);
      setPosterUrl(dataUrl);
      setEngineSource("custom");
      setEngineLabel("صورة مخصصة");
      onPosterReadyRef.current?.({ dataUrl, base64, mimeType: file.type, ext });
    };
    reader.readAsDataURL(file);
  };

  return (
    <div className="rounded-2xl border border-primary/30 bg-black/45 p-3.5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-[11.5px] font-extrabold text-primary">
            <Sparkles className="size-3.5" />
            تصميم العرض بالذكاء الاصطناعي (مكان العلبة 360° في الرئيسية)
          </span>
          {engineSource && !rendering && (
            <span
              className={cn(
                "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold",
                engineSource === "gemini"
                  ? "border-emerald-400/40 bg-emerald-500/15 text-emerald-300"
                  : engineSource === "custom"
                    ? "border-primary/40 bg-primary/15 text-primary"
                    : "border-amber-400/35 bg-amber-500/12 text-amber-200"
              )}
            >
              {engineSource === "gemini" ? "✨ " : ""}
              {engineLabel}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={handleCustomFile}
          />
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => fileInputRef.current?.click()}
            className="h-7 px-2 text-[10.5px] text-muted-foreground hover:text-primary"
          >
            <Upload className="ml-1 size-3" />
            رفع صورة بديلة
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={rendering}
            onClick={() => {
              setCustomUploaded(false);
              void runGeneration({ forceFresh: true, notifyUser: true });
            }}
            className="h-7 rounded-lg border-primary/35 bg-primary/10 px-2.5 text-[10.5px] font-bold text-primary hover:bg-primary/20"
          >
            <Wand2 className={cn("ml-1 size-3", rendering && "animate-pulse")} />
            {rendering ? "جاري الابتكار..." : "ابتكار تصميم جديد بـ AI"}
          </Button>
        </div>
      </div>

      {/* Actual AI-Generated Campaign Artwork (4:5 portrait matching Home.tsx aspect-[4/5]) */}
      <div className="flex flex-col sm:flex-row gap-3.5 items-center">
        <button
          type="button"
          onClick={() => posterUrl && !rendering && setZoomOpen(true)}
          aria-label="تكبير صورة تصميم الحملة"
          className={cn(
            "group relative overflow-clip rounded-xl border border-primary/40 bg-[#07080b] shadow-[0_16px_42px_rgba(0,0,0,0.8)] shrink-0",
            compact ? "w-44 aspect-[4/5]" : "w-52 sm:w-60 aspect-[4/5]"
          )}
        >
          {posterUrl && (
            <img
              src={posterUrl}
              alt="معاينة تصميم الحملة المبتكر بالذكاء الاصطناعي"
              width={928}
              height={1152}
              className={cn(
                "block h-full w-full object-cover transition-all duration-300",
                rendering ? "opacity-35 blur-[2px] scale-100" : "group-hover:scale-[1.03]"
              )}
            />
          )}

          {rendering ? (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2.5 bg-gradient-to-b from-black/75 via-black/60 to-black/85 p-4 text-center">
              <div className="relative flex size-10 items-center justify-center rounded-full border border-primary/50 bg-primary/15">
                <RefreshCw className="size-5 animate-spin text-primary" />
              </div>
              <p className="text-[11px] font-bold text-primary leading-snug">{statusLabel}</p>
              <p className="text-[9.5px] text-white/70 leading-relaxed">
                يُصمّم بوستر فاخر بمنتجاتك الحقيقية والكلام وكود الخصم داخل الصورة
              </p>
            </div>
          ) : posterUrl ? (
            <span className="absolute bottom-2 left-2 inline-flex items-center gap-1 rounded-full border border-white/25 bg-black/75 px-2.5 py-1 text-[10px] font-bold text-white backdrop-blur-sm">
              <Maximize2 className="size-3" />
              تكبير الصورة
            </span>
          ) : null}
        </button>

        <div className="flex-1 space-y-2.5 text-right min-w-0 w-full">
          <p className="text-xs font-bold text-foreground">
            اوصف التصميم اللي في خيالك أو اضغط «ابتكار تصميم جديد بـ AI» وهيبني لك فكرة جديدة تماماً بمنتجاتك!
          </p>

          {/* Creative Direction Prompt Input */}
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              value={creativeDirection}
              onChange={(e) => setCreativeDirection(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  setCustomUploaded(false);
                  void runGeneration({ forceFresh: true, notifyUser: true });
                }
              }}
              placeholder="اوصف التصميم (مثال: خلفية صخر أسود ونار ذهبية، أو أزرق وبرق، أو علبة واحدة ملكي)..."
              disabled={rendering}
              className="h-9 flex-1 rounded-lg border border-primary/30 bg-background/85 px-3 text-[11.5px] text-foreground placeholder:text-muted-foreground/75 outline-none focus:border-primary"
            />
            <Button
              type="button"
              size="sm"
              disabled={rendering}
              onClick={() => {
                setCustomUploaded(false);
                void runGeneration({ forceFresh: true, notifyUser: true });
              }}
              className="h-9 rounded-lg bg-primary/20 border border-primary/45 px-3 text-[11px] font-extrabold text-primary hover:bg-primary/30"
            >
              طبّق الوصف ✨
            </Button>
          </div>

          {/* 1-Tap Creative Style Presets */}
          <div className="flex flex-wrap gap-1.5">
            {QUICK_CREATIVE_CHIPS.map((chip) => (
              <button
                key={chip.label}
                type="button"
                disabled={rendering}
                onClick={() => {
                  setCreativeDirection(chip.prompt);
                  setCustomUploaded(false);
                  void runGeneration({
                    forceFresh: true,
                    extraDirection: chip.prompt,
                    notifyUser: true,
                  });
                }}
                className="rounded-full border border-white/15 bg-white/[0.04] px-2.5 py-1 text-[10px] font-semibold text-foreground/85 transition-colors hover:border-primary/50 hover:bg-primary/15 hover:text-primary disabled:opacity-50"
              >
                {chip.label}
              </button>
            ))}
          </div>

          {onToggleReplaceHero360 && (
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-primary/25 bg-primary/10 px-3 py-1.5 text-[11px] font-bold text-primary">
              <input
                type="checkbox"
                checked={replaceHero360}
                onChange={(e) => onToggleReplaceHero360(e.target.checked)}
                className="accent-primary"
              />
              <Check className="size-3.5" />
              <span>استبدال العلبة الدوّارة 360° بهذه الصورة أثناء العرض</span>
            </label>
          )}
        </div>
      </div>

      {/* Full-Screen Zoom Lightbox to Inspect Artwork Pixel-by-Pixel Before Approving */}
      {zoomOpen && posterUrl && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="معاينة تصميم الحملة بالحجم الكامل"
          onClick={() => setZoomOpen(false)}
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/88 p-4 backdrop-blur-md"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative flex max-h-[92dvh] max-w-[92vw] flex-col items-center gap-3"
          >
            <button
              type="button"
              onClick={() => setZoomOpen(false)}
              aria-label="إغلاق المعاينة"
              className="absolute -top-3 -left-3 z-10 flex size-9 items-center justify-center rounded-full border border-white/25 bg-black/90 text-white hover:bg-primary hover:text-primary-foreground"
            >
              <X className="size-4" />
            </button>
            <img
              src={posterUrl}
              alt="تصميم الحملة بالحجم الكامل"
              className="max-h-[84dvh] w-auto rounded-2xl border border-primary/40 shadow-[0_30px_90px_rgba(0,0,0,0.95)]"
            />
            <p className="text-xs font-semibold text-white/80">
              معاينة التصميم بالحجم الكامل — لن يُنشر على الموقع حتى تضغط «اعتماد وتنفيذ الآن ✓»
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
