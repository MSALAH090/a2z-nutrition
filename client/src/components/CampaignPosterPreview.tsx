import { useEffect, useState, useRef, useMemo } from "react";
import {
  Maximize2,
  RefreshCw,
  Upload,
  X,
  Sparkles,
  Check,
  Wand2,
  Pencil,
  Undo2,
  Download,
  Image as ImageIcon,
  AlertTriangle,
  Plus,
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

interface PosterHistoryEntry {
  poster: ReadyPosterPayload;
  source: "gemini" | "studio" | "custom";
  engineLabel: string;
  interactionId?: string | null;
}

const aiPosterCache = new Map<string, PosterHistoryEntry>();

interface CampaignPosterPreviewProps {
  campaign: HomeCampaignConfig;
  products: PosterProductSource[];
  /** Called whenever a fresh poster image (AI-generated, AI-edited, or uploaded) is ready */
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

const QUICK_EDIT_CHIPS = [
  { label: "🗑️ شيل العلبة اليمين", prompt: "شيل العلبة اللي على اليمين من الصورة ونضّف الخلفية مكانها تماماً" },
  { label: "🗑️ شيل العلبة الشمال", prompt: "شيل العلبة اللي على الشمال من الصورة ونضّف الخلفية مكانها تماماً" },
  { label: "⚡ غيّر الإضاءة لبرق أزرق", prompt: "غيّر الإضاءة والخلفية إلى برق أزرق كهربائي سينمائي مع الحفاظ على المنتجات" },
  { label: "🧹 امسح الكلام من الصورة", prompt: "امسح أي نصوص أو شارات موجودة في الصورة وخلي المنتجات والخلفية فقط" },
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
  const [currentPosterPayload, setCurrentPosterPayload] = useState<ReadyPosterPayload | null>(null);
  const [currentInteractionId, setCurrentInteractionId] = useState<string | null>(null);
  const [history, setHistory] = useState<PosterHistoryEntry[]>([]);
  const [rendering, setRendering] = useState(false);
  const [statusLabel, setStatusLabel] = useState("الذكاء الاصطناعي يبتكر تصميم الحملة...");
  const [engineSource, setEngineSource] = useState<"gemini" | "studio" | "custom" | null>(
    campaign.heroImageUrl ? "custom" : null
  );
  const [engineLabel, setEngineLabel] = useState<string>(
    campaign.heroImageUrl ? "صورة محفوظة" : ""
  );
  const [pixelWarning, setPixelWarning] = useState<string | null>(null);
  const [promptMode, setPromptMode] = useState<"generate" | "edit">("generate");
  const [creativeDirection, setCreativeDirection] = useState("");
  const [styleRef, setStyleRef] = useState<{ dataUrl: string; base64: string; mimeType: string } | null>(null);
  const [showAddProductMenu, setShowAddProductMenu] = useState(false);
  const [zoomOpen, setZoomOpen] = useState(false);
  const [customUploaded, setCustomUploaded] = useState(false);

  const defaultSelectedIds = useMemo(() => {
    const byId = new Map(products.map((p) => [p.id, p]));
    if (Array.isArray(campaign.featuredProductIds) && campaign.featuredProductIds.length > 0) {
      const matched = campaign.featuredProductIds.filter((id) => byId.has(id)).slice(0, 3);
      if (matched.length > 0) return matched;
    }
    return products.slice(0, 3).map((p) => p.id);
  }, [campaign.featuredProductIds, products]);

  const [selectedIds, setSelectedIds] = useState<number[]>(defaultSelectedIds);

  useEffect(() => {
    setSelectedIds(defaultSelectedIds);
  }, [defaultSelectedIds]);

  const selectedProducts = useMemo(() => {
    const byId = new Map(products.map((p) => [p.id, p]));
    return selectedIds.map((id) => byId.get(id)).filter((p): p is PosterProductSource => Boolean(p));
  }, [products, selectedIds]);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const styleRefInputRef = useRef<HTMLInputElement>(null);
  const onPosterReadyRef = useRef(onPosterReady);
  onPosterReadyRef.current = onPosterReady;
  const variationSeedRef = useRef(0);
  const requestSeqRef = useRef(0);

  const posterSignature = JSON.stringify({
    theme: campaign.theme,
    headline: campaign.heroHeadline,
    highlight: campaign.heroHighlight,
    disc: campaign.discountBadge,
    code: campaign.promoCouponCode,
    ids: selectedIds,
    prodCount: products.length,
  });

  const applyEntry = (entry: PosterHistoryEntry, pushHistory = true) => {
    setPosterUrl(entry.poster.dataUrl);
    setCurrentPosterPayload(entry.poster);
    setEngineSource(entry.source);
    setEngineLabel(entry.engineLabel);
    setCurrentInteractionId(entry.interactionId ?? null);
    onPosterReadyRef.current?.(entry.poster);
    if (pushHistory) {
      setHistory((prev) => [...prev.slice(-7), entry]);
    }
  };

  const runGeneration = async (opts?: {
    forceFresh?: boolean;
    extraDirection?: string;
    notifyUser?: boolean;
    modeOverride?: "generate" | "edit";
    overrideSelectedProducts?: PosterProductSource[];
  }) => {
    const seq = ++requestSeqRef.current;
    const activeMode = opts?.modeOverride ?? promptMode;
    const selected = opts?.overrideSelectedProducts ?? selectedProducts;
    const userDirection = (opts?.extraDirection ?? creativeDirection).trim();
    const cacheKey = `${posterSignature}|${userDirection}`;

    if (activeMode === "generate" && !opts?.forceFresh && !styleRef) {
      const cached = aiPosterCache.get(cacheKey);
      if (cached) {
        applyEntry(cached, false);
        return;
      }
    }

    const seed = opts?.forceFresh ? ++variationSeedRef.current : variationSeedRef.current;

    setRendering(true);
    setPixelWarning(null);
    setStatusLabel(
      activeMode === "edit"
        ? "✏️ الذكاء الاصطناعي ينفذ التعديل المطلوب على الصورة..."
        : userDirection
          ? "✨ الذكاء الاصطناعي يبتكر التصميم حسب وصفك الآن..."
          : "✨ الذكاء الاصطناعي يبتكر تصميماً جديداً بالكامل..."
    );

    try {
      const sourceImg =
        activeMode === "edit" && currentPosterPayload?.base64
          ? {
              base64: currentPosterPayload.base64,
              mimeType: currentPosterPayload.mimeType || "image/jpeg",
            }
          : null;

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
        editMode: activeMode,
        aspectRatio: "4:5",
        sourceImage: sourceImg,
        styleReference:
          activeMode === "generate" && styleRef
            ? { base64: styleRef.base64, mimeType: styleRef.mimeType }
            : null,
        previousInteractionId: activeMode === "edit" ? currentInteractionId : null,
      });

      if (seq !== requestSeqRef.current) return;

      if (aiRes.generated && aiRes.mode === "image") {
        const ready: ReadyPosterPayload = {
          dataUrl: aiRes.dataUrl,
          base64: aiRes.base64,
          mimeType: aiRes.mimeType,
          ext: aiRes.ext,
        };
        const entry: PosterHistoryEntry = {
          poster: ready,
          source: "gemini",
          engineLabel: aiRes.engine,
          interactionId: aiRes.interactionId ?? null,
        };
        if (activeMode === "generate") {
          aiPosterCache.set(cacheKey, entry);
        }
        applyEntry(entry, true);
        if (opts?.notifyUser) {
          toast.success(
            activeMode === "edit"
              ? `تم تعديل الصورة بنجاح عبر ${aiRes.engine} ✏️`
              : `تم ابتكار التصميم بنجاح عبر ${aiRes.engine} ✨`
          );
        }
        return;
      }

      // If user explicitly asked for pixel-level editing and cloud pixel engines were unavailable:
      if (activeMode === "edit" && !aiRes.generated) {
        setPixelWarning(aiRes.reason);
        toast.warning(
          "تعديل عناصر داخل الصورة مباشرة يحتاج رصيد صور سحابي (أو يمكنك إزالة/تبديل أي علبة من أزرار المنتجات بالأعلى فوراً!)"
        );
        return;
      }

      if (aiRes.generated && aiRes.mode === "blueprint") {
        if (aiRes.pixelWarning) {
          setPixelWarning(aiRes.pixelWarning);
        }
        setStatusLabel(`✨ جاري رسم تصميم «${aiRes.blueprint.conceptNameAr}» بمنتجاتك...`);
        const rendered = await renderCampaignHeroPoster(campaign, selected, {
          blueprint: aiRes.blueprint,
          creativeDirection: userDirection,
          variationSeed: seed,
        });
        if (seq !== requestSeqRef.current) return;
        const entry: PosterHistoryEntry = {
          poster: rendered,
          source: "gemini",
          engineLabel: `Gemini AI • ${aiRes.blueprint.conceptNameAr}`,
        };
        aiPosterCache.set(cacheKey, entry);
        applyEntry(entry, true);
        if (opts?.notifyUser) {
          toast.success(`تم ابتكار تصميم جديد: ${aiRes.blueprint.conceptNameAr} ✨`);
        }
        return;
      }

      if (!aiRes.generated && aiRes.reason) {
        setPixelWarning(aiRes.reason);
      }

      const rendered = await renderCampaignHeroPoster(campaign, selected, {
        creativeDirection: userDirection,
        variationSeed: seed,
      });
      if (seq !== requestSeqRef.current) return;
      const entry: PosterHistoryEntry = {
        poster: rendered,
        source: "studio",
        engineLabel: `استوديو SOLE • ${rendered.conceptNameAr}`,
      };
      aiPosterCache.set(cacheKey, entry);
      applyEntry(entry, true);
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
        const entry: PosterHistoryEntry = {
          poster: rendered,
          source: "studio",
          engineLabel: `استوديو SOLE • ${rendered.conceptNameAr}`,
        };
        aiPosterCache.set(cacheKey, entry);
        applyEntry(entry, true);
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
      const entry: PosterHistoryEntry = {
        poster: { dataUrl: campaign.heroImageUrl },
        source: "custom",
        engineLabel: "تصميم منشور حالياً",
      };
      applyEntry(entry, false);
      return;
    }

    void runGeneration({ forceFresh: false, modeOverride: "generate" });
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
      applyEntry(
        {
          poster: { dataUrl, base64, mimeType: file.type, ext },
          source: "custom",
          engineLabel: "صورة مخصصة (جاهزة للتعديل ✏️)",
        },
        true
      );
      setPromptMode("edit");
    };
    reader.readAsDataURL(file);
  };

  const handleStyleRefFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !file.type.startsWith("image/")) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || "");
      const base64 = dataUrl.split(",")[1] || "";
      setStyleRef({ dataUrl, base64, mimeType: file.type || "image/jpeg" });
      setPromptMode("generate");
      toast.success("تم إرفاق صورة مرجعية للستايل — اضغط «طبّق الوصف» لعمل تصميم زيها ✨");
    };
    reader.readAsDataURL(file);
  };

  const removeProductFromPoster = (id: number) => {
    const nextIds = selectedIds.filter((x) => x !== id);
    setSelectedIds(nextIds);
    const byId = new Map(products.map((p) => [p.id, p]));
    const nextProds = nextIds.map((pid) => byId.get(pid)).filter((p): p is PosterProductSource => Boolean(p));
    setCustomUploaded(false);
    void runGeneration({
      forceFresh: true,
      modeOverride: "generate",
      overrideSelectedProducts: nextProds,
      notifyUser: true,
    });
  };

  const addProductToPoster = (id: number) => {
    if (selectedIds.includes(id)) return;
    const nextIds = [...selectedIds, id].slice(0, 3);
    setSelectedIds(nextIds);
    setShowAddProductMenu(false);
    const byId = new Map(products.map((p) => [p.id, p]));
    const nextProds = nextIds.map((pid) => byId.get(pid)).filter((p): p is PosterProductSource => Boolean(p));
    setCustomUploaded(false);
    void runGeneration({
      forceFresh: true,
      modeOverride: "generate",
      overrideSelectedProducts: nextProds,
      notifyUser: true,
    });
  };

  const handleUndo = () => {
    if (history.length < 2) return;
    const prev = history[history.length - 2];
    setHistory((h) => h.slice(0, -1));
    applyEntry(prev, false);
    toast.info("تم التراجع للنسخة السابقة ↩");
  };

  const handleDownload = () => {
    if (!posterUrl) return;
    const a = document.createElement("a");
    a.href = posterUrl;
    a.download = `sole-campaign-${campaign.theme}-${Date.now()}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const availableToAdd = products.filter((p) => !selectedIds.includes(p.id));

  return (
    <div className="rounded-2xl border border-primary/30 bg-black/45 p-3.5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-[11.5px] font-extrabold text-primary">
            <Sparkles className="size-3.5" />
            استوديو بوستر العرض بـ AI (ابتكار + تعديل حقيقي)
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

        <div className="flex flex-wrap items-center gap-1.5">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={handleCustomFile}
          />
          <input
            ref={styleRefInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={handleStyleRefFile}
          />
          {history.length > 1 && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={rendering}
              onClick={handleUndo}
              className="h-7 px-2 text-[10.5px] text-amber-300 hover:bg-amber-500/15"
            >
              <Undo2 className="ml-1 size-3" />
              تراجع
            </Button>
          )}
          {posterUrl && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={handleDownload}
              className="h-7 px-2 text-[10.5px] text-muted-foreground hover:text-primary"
            >
              <Download className="ml-1 size-3" />
              تحميل
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => styleRefInputRef.current?.click()}
            className="h-7 px-2 text-[10.5px] text-muted-foreground hover:text-primary"
          >
            <ImageIcon className="ml-1 size-3" />
            صورة مرجعية
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => fileInputRef.current?.click()}
            className="h-7 px-2 text-[10.5px] text-muted-foreground hover:text-primary"
          >
            <Upload className="ml-1 size-3" />
            رفع صورة
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={rendering}
            onClick={() => {
              setCustomUploaded(false);
              setPromptMode("generate");
              void runGeneration({ forceFresh: true, modeOverride: "generate", notifyUser: true });
            }}
            className="h-7 rounded-lg border-primary/35 bg-primary/10 px-2.5 text-[10.5px] font-bold text-primary hover:bg-primary/20"
          >
            <Wand2 className={cn("ml-1 size-3", rendering && "animate-pulse")} />
            {rendering ? "جاري التنفيذ..." : "ابتكار جديد بـ AI"}
          </Button>
        </div>
      </div>

      {/* Interactive Product Bottles Bar (Instant 1-Click Remove/Add Any Bottle!) */}
      {products.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.03] px-2.5 py-2">
          <span className="text-[10.5px] font-bold text-muted-foreground ml-1">
            العلب في البوستر:
          </span>
          {selectedProducts.map((p) => (
            <span
              key={p.id}
              className="inline-flex items-center gap-1 rounded-full border border-primary/35 bg-primary/12 px-2 py-0.5 text-[10px] font-bold text-primary"
            >
              <span className="max-w-[120px] truncate">{p.name}</span>
              <button
                type="button"
                disabled={rendering}
                onClick={() => removeProductFromPoster(p.id)}
                title={`شيل ${p.name} من الصورة`}
                className="rounded-full p-0.5 hover:bg-destructive/30 hover:text-destructive"
              >
                <X className="size-2.5" />
              </button>
            </span>
          ))}
          {selectedIds.length < 3 && availableToAdd.length > 0 && (
            <div className="relative">
              <button
                type="button"
                disabled={rendering}
                onClick={() => setShowAddProductMenu((v) => !v)}
                className="inline-flex items-center gap-1 rounded-full border border-dashed border-primary/40 px-2 py-0.5 text-[10px] font-bold text-primary hover:bg-primary/15"
              >
                <Plus className="size-2.5" />
                إضافة علبة
              </button>
              {showAddProductMenu && (
                <div className="absolute right-0 top-7 z-30 w-56 max-h-48 overflow-y-auto rounded-xl border border-primary/35 bg-card p-1.5 shadow-xl">
                  {availableToAdd.slice(0, 15).map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => addProductToPoster(p.id)}
                      className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-right text-[11px] hover:bg-primary/15"
                    >
                      <span className="truncate">{p.name}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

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
            </div>
          ) : posterUrl ? (
            <span className="absolute bottom-2 left-2 inline-flex items-center gap-1 rounded-full border border-white/25 bg-black/75 px-2.5 py-1 text-[10px] font-bold text-white backdrop-blur-sm">
              <Maximize2 className="size-3" />
              تكبير الصورة
            </span>
          ) : null}
        </button>

        <div className="flex-1 space-y-2.5 text-right min-w-0 w-full">
          {/* Create vs Edit Mode Toggle */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setPromptMode("generate")}
              className={cn(
                "rounded-full border px-2.5 py-1 text-[10.5px] font-bold transition-all",
                promptMode === "generate"
                  ? "border-primary bg-primary/20 text-primary"
                  : "border-white/15 text-muted-foreground hover:text-foreground"
              )}
            >
              <Sparkles className="inline ml-1 size-3" />
              ابتكار تصميم جديد
            </button>
            <button
              type="button"
              onClick={() => setPromptMode("edit")}
              className={cn(
                "rounded-full border px-2.5 py-1 text-[10.5px] font-bold transition-all",
                promptMode === "edit"
                  ? "border-emerald-400 bg-emerald-500/20 text-emerald-300"
                  : "border-white/15 text-muted-foreground hover:text-foreground"
              )}
            >
              <Pencil className="inline ml-1 size-3" />
              تعديل الصورة الحالية (شيل علبة / عدّل عنصر)
            </button>
          </div>

          {styleRef && promptMode === "generate" && (
            <div className="flex items-center justify-between gap-2 rounded-lg border border-primary/35 bg-primary/10 px-2.5 py-1.5 text-[10.5px]">
              <div className="flex items-center gap-2 min-w-0">
                <img src={styleRef.dataUrl} alt="" className="size-7 rounded object-cover" />
                <span className="font-bold text-primary truncate">سيتم التصميم بنفس ستايل الصورة المرجعية ✨</span>
              </div>
              <button type="button" onClick={() => setStyleRef(null)} className="text-muted-foreground hover:text-destructive">
                <X className="size-3.5" />
              </button>
            </div>
          )}

          {/* Prompt / Edit Instruction Input */}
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
              placeholder={
                promptMode === "edit"
                  ? "اكتب التعديل على الصورة (مثال: شيل العلبة اليمين، غيّر الإضاءة لأزرق، امسح النص)..."
                  : "اوصف التصميم اللي في بالك (مثال: صخر أسود ونار ذهبية، أو برق أزرق 8K)..."
              }
              disabled={rendering}
              className="h-9 flex-1 rounded-lg border border-primary/30 bg-background/85 px-3 text-[11.5px] text-foreground placeholder:text-muted-foreground/75 outline-none focus:border-primary"
            />
            <Button
              type="button"
              size="sm"
              disabled={rendering || (promptMode === "edit" && !creativeDirection.trim())}
              onClick={() => {
                setCustomUploaded(false);
                void runGeneration({ forceFresh: true, notifyUser: true });
              }}
              className={cn(
                "h-9 rounded-lg px-3 text-[11px] font-extrabold",
                promptMode === "edit"
                  ? "bg-emerald-600 text-white hover:bg-emerald-500"
                  : "bg-primary/20 border border-primary/45 text-primary hover:bg-primary/30"
              )}
            >
              {promptMode === "edit" ? "عدّل الآن ✏️" : "طبّق الوصف ✨"}
            </Button>
          </div>

          {/* 1-Tap Chips */}
          <div className="flex flex-wrap gap-1.5">
            {(promptMode === "edit" ? QUICK_EDIT_CHIPS : QUICK_CREATIVE_CHIPS).map((chip) => (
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

          {pixelWarning && (
            <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-[10.5px] text-amber-200 flex items-start gap-1.5 leading-snug">
              <AlertTriangle className="size-3.5 shrink-0 mt-0.5 text-amber-400" />
              <span>{pixelWarning}</span>
            </div>
          )}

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

      {/* Full-Screen Zoom Lightbox */}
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
