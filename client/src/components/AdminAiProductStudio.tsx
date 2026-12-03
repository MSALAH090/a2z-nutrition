import { useRef, useState } from "react";
import { Sparkles, Wand2, KeyRound, CheckCircle2, RefreshCw, AlertCircle, Scissors, X, Globe } from "lucide-react";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import type { MarketPriceRadarResult } from "@shared/aiCommanderTypes";
import { MarketPriceRadarCard } from "@/components/admin/ai/MarketPriceRadarCard";
import {
  extractProductCutout,
  prepareImageForAiStudio,
  renderBasaltNicheComposition,
  renderStudioComposition,
  type ExtractedProductCutout,
  type StudioStyle,
} from "@/lib/studioCutoutEngine";

export interface AiFilledProductResult {
  name: string;
  brand: string;
  category: string;
  slug: string;
  description: string;
  colorway: string;
  nutritionFacts: string;
  ingredients: string;
  price: number;
  imageUrl: string;
  nicheImageUrl?: string;
}

interface AdminAiProductStudioProps {
  onApplyProduct: (data: AiFilledProductResult) => void;
  onSelectImageUrl: (url: string) => void;
  onSelectNicheImageUrl?: (url: string) => void;
  onApplyMarketPrice?: (price: number, compareAtPrice: number | null) => void;
  currentCostPrice?: number;
}

type MarketStudioStyle = Exclude<StudioStyle, "basalt_niche">;

const STUDIO_STYLES: Array<{ id: MarketStudioStyle; label: string; desc: string }> = [
  { id: "obsidian_gold", label: "استوديو 2K سينمائي فاخر", desc: "أوبسيديان عاكس وإضاءة 2K فائقة" },
  { id: "marble_pedestal", label: "بوديوم بازلت معماري 2K", desc: "منصة حجرية داكنة فاخرة" },
  { id: "pure_black", label: "خلفية سوداء 2K", desc: "أسود نقي 100% بوضوح عالٍ" },
  { id: "clean_cutout", label: "تفريغ شفاف 2K (PNG)", desc: "نقي 100% للـ 360° والجدار" },
];

export function AdminAiProductStudio({
  onApplyProduct,
  onSelectImageUrl,
  onSelectNicheImageUrl,
  onApplyMarketPrice,
  currentCostPrice,
}: AdminAiProductStudioProps) {
  const utils = trpc.useUtils();
  const fileRef = useRef<HTMLInputElement>(null);
  const activeRunIdRef = useRef(0);

  const { data: aiStatus, isLoading: statusLoading } = trpc.admin.aiStatus.useQuery(undefined, {
    refetchOnWindowFocus: false,
  });

  const [apiKeyInput, setApiKeyInput] = useState("");
  const [showKeyBox, setShowKeyBox] = useState(false);
  const [studioStyle, setStudioStyle] = useState<MarketStudioStyle>("obsidian_gold");
  const [redesignImage, setRedesignImage] = useState(true);
  const [processingStage, setProcessingStage] = useState<string | null>(null);
  const [lastAiError, setLastAiError] = useState<string | null>(null);

  const sessionRef = useRef<{
    slug: string;
    cutout: ExtractedProductCutout | null;
    uploadedByStyle: Partial<Record<StudioStyle, string>>;
    aiPayload?: {
      aiBase64: string;
      aiMimeType: "image/jpeg";
      alreadyTransparent: boolean;
      fileName: string;
    };
  } | null>(null);

  const [lastPreview, setLastPreview] = useState<{
    originalUrl: string;
    studioUrl: string;
    studioPreviewSrc: string;
    nicheUrl: string;
    nichePreviewSrc: string;
    active: "studio" | "original";
    style: StudioStyle;
    redesigned: boolean;
    preservedAlpha: boolean;
  } | null>(null);

  const saveKeyMutation = trpc.admin.saveGeminiKey.useMutation({
    onSuccess: async () => {
      setApiKeyInput("");
      setShowKeyBox(false);
      await utils.admin.aiStatus.invalidate();
      toast.success("تم حفظ مفتاح Gemini API بنجاح! استوديو الذكاء الاصطناعي جاهز الآن.");
    },
    onError: (err) => {
      toast.error(err.message || "تعذر حفظ مفتاح Gemini API");
    },
  });

  const uploadStudioMutation = trpc.admin.uploadImage.useMutation();
  const analyzeMutation = trpc.admin.aiAnalyzeProduct.useMutation();
  const marketRadarMutation = trpc.admin.aiMarketPriceResearch.useMutation();
  const [marketRadar, setMarketRadar] = useState<MarketPriceRadarResult | null>(null);
  const [lastExtractedMeta, setLastExtractedMeta] = useState<{
    name: string;
    brand: string;
    colorway: string;
    price: number;
  } | null>(null);

  const runLiveMarketPriceLookup = (meta: {
    name: string;
    brand: string;
    colorway: string;
    price: number;
  }) => {
    setLastExtractedMeta(meta);
    setMarketRadar(null);
    void marketRadarMutation
      .mutateAsync({
        productName: meta.name,
        brand: meta.brand,
        sizeOrServings: meta.colorway || null,
        currentPriceEgp: meta.price || null,
        costPriceEgp:
          currentCostPrice && currentCostPrice > 0 ? currentCostPrice : null,
      })
      .then((res) => {
        setMarketRadar(res);
      })
      .catch(() => {
        // Non-blocking: user can still retry manually via button
      });
  };

  const cancelCurrentRun = () => {
    activeRunIdRef.current += 1;
    setProcessingStage(null);
    toast.info("تم إلغاء عملية التحليل الحالية");
  };

  // Instant <50ms cinematic style switching without calling AI again!
  const handleStyleChange = async (nextStyle: MarketStudioStyle) => {
    setStudioStyle(nextStyle);
    const session = sessionRef.current;
    if (!session?.cutout || !lastPreview) return;

    const rendered = renderStudioComposition(session.cutout, nextStyle);
    const cachedUploadUrl = session.uploadedByStyle[nextStyle];

    setLastPreview((prev) =>
      prev
        ? {
            ...prev,
            studioPreviewSrc: rendered.dataUrl,
            studioUrl: cachedUploadUrl || rendered.dataUrl,
            active: "studio",
            style: nextStyle,
            redesigned: true,
          }
        : null
    );

    if (cachedUploadUrl) {
      onSelectImageUrl(cachedUploadUrl);
      return;
    }

    onSelectImageUrl(rendered.dataUrl);
    try {
      const uploaded = await uploadStudioMutation.mutateAsync({
        fileBase64: rendered.base64,
        fileName: `${session.slug}-${nextStyle}.${rendered.ext}`,
        mimeType: rendered.mimeType,
      });
      session.uploadedByStyle[nextStyle] = uploaded.url;
      onSelectImageUrl(uploaded.url);
      setLastPreview((prev) =>
        prev && prev.style === nextStyle ? { ...prev, studioUrl: uploaded.url } : prev
      );
    } catch {
      // Keep local dataUrl fallback cleanly
    }
  };

  const handleAiFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    if (file.size > 15 * 1024 * 1024) {
      toast.error("حجم الصورة يجب أن يكون أقل من 15 ميجابايت");
      return;
    }

    const isLikelyImage =
      file.type.startsWith("image/") ||
      /\.(jpe?g|png|webp|gif|avif|heic|heif|bmp)$/i.test(file.name);
    if (!isLikelyImage) {
      toast.error("يرجى اختيار ملف صورة صالح (JPG, PNG, WebP)");
      return;
    }

    const safeSlugBase =
      file.name
        .replace(/\.[^.]+$/, "")
        .replace(/[^a-zA-Z0-9_-]/g, "-")
        .replace(/-+/g, "-")
        .replace(/^-|-$/g, "")
        .slice(0, 48) || `product-${Date.now().toString(36)}`;
    const safeUploadFileName = `${safeSlugBase}.jpg`;

    const runId = ++activeRunIdRef.current;
    setLastAiError(null);

    try {
      setProcessingStage("جاري قراءة المنتج وتجهيز الصورة...");
      const prepared = await prepareImageForAiStudio(file);
      if (activeRunIdRef.current !== runId) return;

      const aiPayload = {
        aiBase64: prepared.aiBase64,
        aiMimeType: prepared.aiMimeType,
        alreadyTransparent: prepared.alreadyTransparent,
        fileName: safeUploadFileName,
      };

      // Helper to run the instant 60ms local cinematic studio render (works even if cloud AI fails!)
      const renderLocalStudioFallback = async (
        slug: string,
        box2d?: [number, number, number, number],
        originalServerUrl?: string
      ) => {
        setProcessingStage(
          prepared.alreadyTransparent
            ? "جاري دمج المنتج المفرّغ داخل المشهد السينمائي الفاخر..."
            : "جاري تفريغ الخلفية وتصميم المشهد السينمائي الفاخر..."
        );
        await new Promise((r) => requestAnimationFrame(r));
        if (activeRunIdRef.current !== runId) return null;

        const cutout = extractProductCutout(
          prepared.hdCanvas,
          box2d ? { box2d } : undefined,
          prepared.alreadyTransparent
        );
        if (!cutout) return null;

        // Dual-Style Render: 1) Storefront Market Style (`imageUrl`) + 2) Basalt Niche Wall Style (`nicheImageUrl`)
        const rendered = renderStudioComposition(cutout, studioStyle);
        const renderedNiche = await renderBasaltNicheComposition(cutout);
        if (activeRunIdRef.current !== runId) return null;

        const uploadedByStyle: Partial<Record<StudioStyle, string>> = {};

        sessionRef.current = {
          slug,
          cutout,
          uploadedByStyle,
          aiPayload,
        };

        setLastPreview({
          originalUrl:
            prepared.alreadyTransparent || !originalServerUrl
              ? prepared.originalDataUrl
              : originalServerUrl,
          studioUrl: rendered.dataUrl,
          studioPreviewSrc: rendered.dataUrl,
          nicheUrl: renderedNiche.dataUrl,
          nichePreviewSrc: renderedNiche.dataUrl,
          active: "studio",
          style: studioStyle,
          redesigned: true,
          preservedAlpha: cutout.preservedOriginalAlpha,
        });

        onSelectImageUrl(rendered.dataUrl);
        onSelectNicheImageUrl?.(renderedNiche.dataUrl);

        // Persist BOTH rendered studio images in background so saving uses clean /uploads URLs
        void uploadStudioMutation
          .mutateAsync({
            fileBase64: rendered.base64,
            fileName: `${slug}-${studioStyle}.${rendered.ext}`,
            mimeType: rendered.mimeType,
          })
          .then((uploaded) => {
            if (activeRunIdRef.current !== runId) return;
            uploadedByStyle[studioStyle] = uploaded.url;
            onSelectImageUrl(uploaded.url);
            setLastPreview((prev) =>
              prev && prev.style === studioStyle ? { ...prev, studioUrl: uploaded.url } : prev
            );
          })
          .catch(() => {
            // Keep inline dataUrl fallback cleanly
          });

        void uploadStudioMutation
          .mutateAsync({
            fileBase64: renderedNiche.base64,
            fileName: `${slug}-basalt-cutout.${renderedNiche.ext}`,
            mimeType: renderedNiche.mimeType,
          })
          .then((uploaded) => {
            if (activeRunIdRef.current !== runId) return;
            uploadedByStyle.basalt_niche = uploaded.url;
            onSelectNicheImageUrl?.(uploaded.url);
            setLastPreview((prev) => (prev ? { ...prev, nicheUrl: uploaded.url } : prev));
          })
          .catch(() => {
            // Keep inline dataUrl fallback cleanly
          });

        return { cutout, rendered, renderedNiche };
      };

      // If Gemini API key isn't configured, still deliver the cinematic studio photo immediately!
      if (!isConfigured) {
        if (redesignImage) {
          const localRes = await renderLocalStudioFallback(safeSlugBase);
          if (localRes) {
            toast.success("تم تصميم الصورة السينمائية بنجاح! (أضف مفتاح Gemini لملء البيانات تلقائياً)");
            return;
          }
        }
        const uploaded = await uploadStudioMutation.mutateAsync({
          fileBase64: prepared.aiBase64,
          fileName: safeUploadFileName,
          mimeType: prepared.aiMimeType,
        });
        onSelectImageUrl(uploaded.url);
        toast.success("تم رفع الصورة بنجاح!");
        return;
      }

      if (prepared.alreadyTransparent) {
        setProcessingStage("تم اكتشاف خلفية مفرّغة جاهزة — جاري تحليل بيانات المنتج...");
      } else {
        setProcessingStage("جاري تحليل بيانات المنتج بدقة بالذكاء الاصطناعي...");
      }

      // Hard client safety guard (40s) so the studio can NEVER freeze or hang!
      let res: Awaited<ReturnType<typeof analyzeMutation.mutateAsync>> | null = null;
      let aiAnalyzeError: string | null = null;
      try {
        res = await Promise.race([
          analyzeMutation.mutateAsync({
            fileBase64: prepared.aiBase64,
            fileName: safeUploadFileName,
            mimeType: prepared.aiMimeType,
            alreadyTransparent: prepared.alreadyTransparent,
            generateStudioImage: redesignImage,
            useCloudImageGen: false,
            studioStyle,
          }),
          new Promise<never>((_, reject) =>
            window.setTimeout(
              () => reject(new Error("استغرق الاتصال بالذكاء الاصطناعي وقتاً أطول من المعتاد — تم تصميم الصورة محلياً")),
              45_000
            )
          ),
        ]);
      } catch (aiErr: any) {
        aiAnalyzeError = aiErr?.message || "تعذر قراءة بيانات المنتج من Gemini حالياً";
      }

      if (activeRunIdRef.current !== runId) return;

      // Even if Gemini text analysis fails (quota / invalid key / network), STILL render the cinematic studio photo!
      if (!res) {
        if (aiAnalyzeError) {
          setLastAiError(aiAnalyzeError);
        }
        if (redesignImage) {
          const localRes = await renderLocalStudioFallback(safeSlugBase);
          if (localRes) {
            toast.warning(`تم تصميم الصورة بنجاح، لكن تعذر ملء النصوص تلقائياً: ${aiAnalyzeError}`);
            return;
          }
        }
        toast.error(aiAnalyzeError || "حدث خطأ أثناء تحليل المنتج بالذكاء الاصطناعي");
        return;
      }

      setLastAiError(null);

      let finalImageUrl = res.imageUrl;
      let studioPreviewSrc = res.imageUrl;
      let isRedesigned = res.imageRedesigned;

      if (redesignImage && !isRedesigned) {
        const localRes = await renderLocalStudioFallback(
          res.product.slug,
          res.product.box2d,
          res.originalImageUrl
        );
        if (localRes) {
          onApplyProduct({
            name: res.product.name,
            brand: res.product.brand,
            category: res.product.category,
            slug: res.product.slug,
            description: res.product.description,
            colorway: res.product.colorway,
            nutritionFacts: res.product.nutritionFacts,
            ingredients: res.product.ingredients,
            price: res.product.suggestedPriceEgp,
            imageUrl: localRes.rendered.dataUrl,
            nicheImageUrl: localRes.renderedNiche.dataUrl,
          });
          runLiveMarketPriceLookup({
            name: res.product.name,
            brand: res.product.brand,
            colorway: res.product.colorway,
            price: res.product.suggestedPriceEgp,
          });
          setProcessingStage(null);
          const servingsHint =
            res.product.servingsCount && res.product.servingsCount > 0
              ? ` • عدد السيرفات: ${res.product.servingsCount} سيرف`
              : "";
          toast.success(
            (localRes.cutout.preservedOriginalAlpha
              ? "تم تجهيز صورة السوق + العلبة المفرّغة (PNG) لجدار الصخر وملء البيانات"
              : "تم تفريغ العلبة بدقة (PNG شفاف للجدار) وتصميم صورة السوق وكتابة كل البيانات") +
              servingsHint +
              "!"
          );
          return;
        }
      }

      sessionRef.current = {
        slug: res.product.slug,
        cutout: null,
        uploadedByStyle: {},
        aiPayload,
      };

      onApplyProduct({
        name: res.product.name,
        brand: res.product.brand,
        category: res.product.category,
        slug: res.product.slug,
        description: res.product.description,
        colorway: res.product.colorway,
        nutritionFacts: res.product.nutritionFacts,
        ingredients: res.product.ingredients,
        price: res.product.suggestedPriceEgp,
        imageUrl: finalImageUrl,
      });
      runLiveMarketPriceLookup({
        name: res.product.name,
        brand: res.product.brand,
        colorway: res.product.colorway,
        price: res.product.suggestedPriceEgp,
      });

      setLastPreview({
        originalUrl: res.originalImageUrl,
        studioUrl: finalImageUrl,
        studioPreviewSrc,
        nicheUrl: "",
        nichePreviewSrc: "",
        active: isRedesigned ? "studio" : "original",
        style: studioStyle,
        redesigned: isRedesigned,
        preservedAlpha: prepared.alreadyTransparent,
      });

      toast.success("تم التعرف على المنتج وكتابة كل تفاصيله بنجاح!");
    } catch (err: any) {
      if (activeRunIdRef.current === runId) {
        toast.error(err?.message || "حدث خطأ أثناء تجهيز صورة المنتج");
      }
    } finally {
      if (activeRunIdRef.current === runId) {
        setProcessingStage(null);
      }
    }
  };

  const handleRetryTextOnly = async () => {
    const payload = sessionRef.current?.aiPayload;
    if (!payload) return;
    const runId = ++activeRunIdRef.current;
    setLastAiError(null);
    setProcessingStage("جاري إعادة محاولة استخراج النصوص والبيانات العربية...");

    try {
      const res = await Promise.race([
        analyzeMutation.mutateAsync({
          fileBase64: payload.aiBase64,
          fileName: payload.fileName,
          mimeType: payload.aiMimeType,
          alreadyTransparent: payload.alreadyTransparent,
          generateStudioImage: false,
          useCloudImageGen: false,
          studioStyle,
        }),
        new Promise<never>((_, reject) =>
          window.setTimeout(
            () => reject(new Error("استغرق الاتصال بالذكاء الاصطناعي وقتاً أطول من المعتاد")),
            45_000
          )
        ),
      ]);

      if (activeRunIdRef.current !== runId) return;

      const keepImageUrl =
        sessionRef.current?.uploadedByStyle[studioStyle] ||
        (lastPreview?.active === "original" ? lastPreview.originalUrl : lastPreview?.studioUrl) ||
        res.imageUrl;

      const keepNicheUrl =
        sessionRef.current?.uploadedByStyle.basalt_niche || lastPreview?.nicheUrl || undefined;

      onApplyProduct({
        name: res.product.name,
        brand: res.product.brand,
        category: res.product.category,
        slug: res.product.slug,
        description: res.product.description,
        colorway: res.product.colorway,
        nutritionFacts: res.product.nutritionFacts,
        ingredients: res.product.ingredients,
        price: res.product.suggestedPriceEgp,
        imageUrl: keepImageUrl,
        nicheImageUrl: keepNicheUrl,
      });
      runLiveMarketPriceLookup({
        name: res.product.name,
        brand: res.product.brand,
        colorway: res.product.colorway,
        price: res.product.suggestedPriceEgp,
      });
      toast.success("تم استخراج وملء جميع بيانات المنتج العربية بنجاح!");
    } catch (err: any) {
      if (activeRunIdRef.current === runId) {
        const msg = err?.message || "تعذر قراءة بيانات المنتج من Gemini حالياً";
        setLastAiError(msg);
        toast.error(msg);
      }
    } finally {
      if (activeRunIdRef.current === runId) {
        setProcessingStage(null);
      }
    }
  };

  const isConfigured = Boolean(aiStatus?.configured);
  const isBusy = Boolean(processingStage);

  return (
    <div className="rounded-2xl border border-primary/35 bg-gradient-to-br from-primary/10 via-card to-card p-4 space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="gold-gradient flex size-8 items-center justify-center rounded-xl shadow-sm">
            <Sparkles className="size-4 text-primary-foreground" />
          </div>
          <div>
            <h4 className="font-serif text-sm sm:text-base font-extrabold text-primary flex items-center gap-1.5">
              استوديو التصوير السينمائي والذكاء الاصطناعي
            </h4>
            <p className="text-[11px] text-muted-foreground">
              يتعرّف تلقائياً على الصور المفرّغة ويصمم مشهداً سينمائياً فاخراً ويكتب بيانات عربية دقيقة
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {!statusLoading && (
            <Badge
              variant="outline"
              className={cn(
                "text-[10px] font-bold",
                isConfigured
                  ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-400"
                  : "border-amber-500/40 bg-amber-500/10 text-amber-400"
              )}
            >
              {isConfigured ? (
                <>
                  <CheckCircle2 className="ml-1 size-3" />
                  متصل وسريع
                </>
              ) : (
                <>
                  <AlertCircle className="ml-1 size-3" />
                  يحتاج مفتاح Gemini
                </>
              )}
            </Badge>
          )}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setShowKeyBox((v) => !v)}
            className="h-7 px-2 text-[11px] text-muted-foreground hover:text-primary"
          >
            <KeyRound className="ml-1 size-3" />
            {isConfigured ? "تغيير المفتاح" : "إضافة المفتاح"}
          </Button>
        </div>
      </div>

      {/* Inline Secure Gemini API Key Setup */}
      {(!isConfigured || showKeyBox) && (
        <div className="rounded-xl border border-primary/20 bg-background/80 p-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
            <span className="font-bold text-foreground">مفتاح Google Gemini API (يُحفظ بأمان في السيرفر فقط):</span>
            <a
              href="https://aistudio.google.com/apikey"
              target="_blank"
              rel="noreferrer"
              className="text-primary underline hover:opacity-80"
            >
              احصل على مفتاح مجاني من Google AI Studio ↗
            </a>
          </div>
          <div className="flex gap-2">
            <Input
              type="password"
              dir="ltr"
              value={apiKeyInput}
              onChange={(e) => setApiKeyInput(e.target.value)}
              placeholder="AQ... أو AIzaSy..."
              className="h-9 bg-card text-xs font-mono"
            />
            <Button
              type="button"
              size="sm"
              disabled={saveKeyMutation.isPending || apiKeyInput.trim().length < 10}
              onClick={() => saveKeyMutation.mutate({ apiKey: apiKeyInput.trim() })}
              className="h-9 shrink-0"
            >
              {saveKeyMutation.isPending ? "جاري الحفظ..." : "حفظ المفتاح"}
            </Button>
          </div>
        </div>
      )}

      {/* Studio Style Selector + Image Cutout Toggle */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold">
            <Checkbox
              checked={redesignImage}
              onCheckedChange={(v) => setRedesignImage(Boolean(v))}
            />
            <span className="inline-flex items-center gap-1">
              <Scissors className="size-3.5 text-primary" />
              إخراج سينمائي احترافي (يحافظ على الصور المفرّغة تلقائياً بدون إعادة تفريغ)
            </span>
          </label>
        </div>

        {redesignImage && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {STUDIO_STYLES.map((st) => (
              <button
                key={st.id}
                type="button"
                onClick={() => void handleStyleChange(st.id)}
                className={cn(
                  "rounded-xl border p-2 text-right transition-colors",
                  studioStyle === st.id
                    ? "border-primary bg-primary/15 text-primary"
                    : "border-border/70 bg-background/60 text-muted-foreground hover:border-primary/40"
                )}
              >
                <p className="text-[11px] font-bold leading-tight">{st.label}</p>
                <p className="mt-0.5 text-[10px] opacity-75">{st.desc}</p>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Main Upload & Analyze Trigger + Cancel Safety */}
      <div className="flex items-center gap-2">
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={handleAiFilePick}
        />
        <button
          type="button"
          disabled={isBusy}
          onClick={() => fileRef.current?.click()}
          className="btn-luxury-gold inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-xl px-4 text-xs sm:text-sm disabled:opacity-55"
        >
          {isBusy ? (
            <>
              <RefreshCw className="size-4 animate-spin shrink-0" />
              <span className="truncate">{processingStage}</span>
            </>
          ) : (
            <>
              <Wand2 className="size-4 shrink-0" />
              <span>ارفع صورة المنتج للتصميم السينمائي وملء البيانات ✨</span>
            </>
          )}
        </button>

        {isBusy && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={cancelCurrentRun}
            className="h-11 shrink-0 rounded-xl border-destructive/40 text-destructive hover:bg-destructive/10"
          >
            <X className="ml-1 size-4" />
            إلغاء
          </Button>
        )}
      </div>

      {/* Inline Actionable Warning if Studio Photo Succeeded but Text Generation Failed */}
      {lastAiError && !isBusy && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-start gap-2 min-w-0">
            <AlertCircle className="size-4 text-amber-400 shrink-0 mt-0.5" />
            <p className="text-[11px] font-medium text-amber-200/95 leading-relaxed">
              تم تصميم الصورة بنجاح، لكن تعذر توليد النصوص: {lastAiError}
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {sessionRef.current?.aiPayload && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void handleRetryTextOnly()}
                className="h-8 text-[11px] border-amber-400/50 text-amber-200 hover:bg-amber-500/20"
              >
                <RefreshCw className="ml-1 size-3" />
                إعادة توليد النصوص فقط
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => setShowKeyBox(true)}
              className="h-8 text-[11px] text-amber-200 hover:bg-amber-500/20"
            >
              تغيير المفتاح
            </Button>
          </div>
        </div>
      )}

      {/* Instant Before / After Comparison Preview */}
      {lastPreview && (
        <div className="rounded-xl border border-primary/20 bg-background/70 p-2.5 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-bold text-primary">
              اختر الصورة المعتمدة (تبديل فوري بين الاستوديو والرخام والخلفية السوداء والشفاف):
            </span>
            {lastPreview.preservedAlpha && (
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-bold text-emerald-400">
                <CheckCircle2 className="size-3" />
                صورة مفرّغة جاهزة — محفوظة 100%
              </span>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {lastPreview.redesigned && (
              <button
                type="button"
                onClick={() => {
                  setLastPreview((p) => (p ? { ...p, active: "studio" } : null));
                  onSelectImageUrl(lastPreview.studioUrl);
                }}
                className={cn(
                  "flex items-center gap-2.5 rounded-lg border p-1.5 text-right transition-colors",
                  lastPreview.active === "studio"
                    ? "border-primary bg-primary/15"
                    : "border-border/60 bg-card/60"
                )}
              >
                <div
                  className="size-16 rounded-md overflow-hidden shrink-0 border border-primary/25 flex items-center justify-center"
                  style={
                    lastPreview.style === "clean_cutout"
                      ? {
                          backgroundImage:
                            "repeating-conic-gradient(#1a1d24 0% 25%, #0f1116 0% 50%)",
                          backgroundSize: "12px 12px",
                        }
                      : lastPreview.style === "pure_black"
                        ? { backgroundColor: "#000000" }
                        : { backgroundColor: "#06070a" }
                  }
                >
                  <img
                    src={lastPreview.studioPreviewSrc}
                    alt="AI Cinematic Studio"
                    className="h-full w-full object-contain"
                  />
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] font-bold text-primary truncate">
                    أسلوب السوق العادي
                  </p>
                  <p className="text-[10px] text-muted-foreground truncate">
                    {lastPreview.style === "clean_cutout"
                      ? "مفرّغ شفاف (PNG)"
                      : lastPreview.style === "marble_pedestal"
                        ? "رخام سينمائي ذهبي"
                        : lastPreview.style === "pure_black"
                          ? "خلفية سوداء نقية"
                          : "استوديو سينمائي ذهبي"}
                  </p>
                </div>
              </button>
            )}

            {lastPreview.nichePreviewSrc && (
              <div className="flex items-center gap-2.5 rounded-lg border border-emerald-500/45 bg-emerald-500/10 p-1.5 text-right">
                <div
                  className="h-16 w-[52px] rounded-md overflow-hidden shrink-0 border border-emerald-400/40 flex items-center justify-center p-1"
                  style={{
                    backgroundImage:
                      "repeating-conic-gradient(#1a1d24 0% 25%, #0f1116 0% 50%)",
                    backgroundSize: "10px 10px",
                  }}
                >
                  <img
                    src={lastPreview.nichePreviewSrc}
                    alt="Transparent Bottle Cutout for Basalt Wall"
                    className="h-full w-full object-contain"
                  />
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] font-bold text-emerald-300 truncate">
                    العلبة مفرّغة للجدار (PNG) ✓
                  </p>
                  <p className="text-[10px] text-emerald-200/75 leading-snug">
                    علبة فقط بدون خلفية — تندمج داخل الصخر تلقائياً
                  </p>
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={() => {
                setLastPreview((p) => (p ? { ...p, active: "original" } : null));
                onSelectImageUrl(lastPreview.originalUrl);
              }}
              className={cn(
                "flex items-center gap-2.5 rounded-lg border p-1.5 text-right transition-colors",
                lastPreview.active === "original"
                  ? "border-primary bg-primary/15"
                  : "border-border/60 bg-card/60"
              )}
            >
              <img
                src={lastPreview.originalUrl}
                alt="Original"
                className="size-16 rounded-md object-contain bg-[#0a0c10] shrink-0 border border-border/50"
              />
              <div className="min-w-0">
                <p className="text-[11px] font-bold truncate">الصورة الأصلية</p>
                <p className="text-[10px] text-muted-foreground">بدون تعديل</p>
              </div>
            </button>
          </div>
        </div>
      )}

      {/* Phase 1 A2Z AI OS: Live Egypt Market Price Radar inside Product Upload Studio */}
      {marketRadarMutation.isPending && (
        <div className="rounded-xl border border-primary/30 bg-primary/8 px-3.5 py-3 text-xs font-bold text-primary flex items-center gap-2">
          <RefreshCw className="size-4 animate-spin shrink-0" />
          <span>
            جاري البحث الحي على الإنترنت عن أسعار المنافسين في السوق المصري (أرخص سعر / أعلى سعر / الترشيح الأفضل)...
          </span>
        </div>
      )}

      {!marketRadarMutation.isPending && lastExtractedMeta && !marketRadar && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => runLiveMarketPriceLookup(lastExtractedMeta)}
          className="w-full h-9 rounded-xl border-primary/35 text-xs font-bold text-primary hover:bg-primary/10"
        >
          <Globe className="ml-1.5 size-3.5" />
          فحص أسعار المنافسين في السوق المصري الآن
        </Button>
      )}

      {marketRadar && (
        <MarketPriceRadarCard
          result={marketRadar}
          compact
          applyButtonLabel="تطبيق السعر في النموذج"
          onApplyTier={(tier) => {
            onApplyMarketPrice?.(tier.priceEgp, tier.compareAtPriceEgp);
            toast.success(
              `تم تطبيق السعر (${tier.priceEgp} ج.م)${tier.compareAtPriceEgp ? ` والسعر قبل الخصم (${tier.compareAtPriceEgp} ج.م)` : ""} في بيانات المنتج!`
            );
          }}
        />
      )}
    </div>
  );
}
