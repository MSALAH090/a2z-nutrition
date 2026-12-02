import { useRef, useState } from "react";
import {
  Sparkles,
  Wand2,
  Upload,
  Download,
  Undo2,
  X,
  Image as ImageIcon,
  Layers,
  Check,
  RefreshCw,
  Pencil,
  Maximize2,
  AlertTriangle,
  Store,
  Package,
  LayoutTemplate,
} from "lucide-react";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import type {
  AiCategoryBannerId,
  AiDesignAspectRatio,
  AiGeneratedImagePayload,
} from "@shared/aiCommanderTypes";

export interface StudioProductOption {
  id: number;
  name: string;
  category: string;
  imageUrl: string;
}

interface AiCreativeDesignStudioProps {
  products: StudioProductOption[];
  onPublished?: () => Promise<void> | void;
}

interface StudioHistoryItem {
  id: string;
  image: AiGeneratedImagePayload;
  createdAt: string;
}

const ASPECT_OPTIONS: Array<{ id: AiDesignAspectRatio; label: string; hint: string }> = [
  { id: "4:5", label: "بوستر 4:5", hint: "الرئيسية وإنستجرام" },
  { id: "16:9", label: "بانر عريض 16:9", hint: "أقسام الواجهة وفيسبوك" },
  { id: "1:1", label: "مربع 1:1", hint: "صورة منتج / بوست" },
  { id: "9:16", label: "ستوري 9:16", hint: "ريلز وستوري" },
];

const BANNER_OPTIONS: Array<{ id: AiCategoryBannerId; label: string }> = [
  { id: "protein", label: "01 — البروتين والضخامة" },
  { id: "massgainer", label: "02 — الماس جينر والضخامة" },
  { id: "preworkout", label: "03 — طاقة قبل التمرين" },
  { id: "creatine", label: "04 — الكرياتين والقوة" },
  { id: "vitamins", label: "05 — الفيتامينات والصحة" },
  { id: "gear", label: "06 — معدات الجيم" },
];

const CREATE_CHIPS = [
  {
    label: "⚡ بانر كرياتين وبرق أزرق 8K",
    ratio: "16:9" as AiDesignAspectRatio,
    prompt:
      "تصميم سينمائي 8K CGI لقسم الكرياتين: صخور بازلت داكنة مشقوقة ببرق كهربائي أزرق ساطع ودخان استوديو وإضاءة درامية فاخرة بنفس مستوى بانرات SOLE",
  },
  {
    label: "🔥 بوستر عرض بلاك فرايدي ناري",
    ratio: "4:5" as AiDesignAspectRatio,
    prompt:
      "بوستر إعلاني فاخر لعرض بلاك فرايدي: المنتجات المختارة على منصة حجر بركاني أسود عاكس مع شرر ذهبي ونار خفيفة وإضاءة سينمائية وشارة خصم 20% بالذهب",
  },
  {
    label: "🟢 بانر واي بروتين بطاقة خضراء",
    ratio: "16:9" as AiDesignAspectRatio,
    prompt:
      "مشهد CGI ملحمي 8K بأسلوب خيالي رياضي فاخر: إضاءة نيون زمردية خضراء وشقوق أرضية متوهجة ودخان سينمائي داكن يناسب بانر قسم البروتين والضخامة",
  },
  {
    label: "📱 ستوري عرض خاطف 24 ساعة",
    ratio: "9:16" as AiDesignAspectRatio,
    prompt:
      "تصميم ستوري إنستجرام فاخر لعرض خاطف 24 ساعة: إضاءة ذهبية وأشعة ليزر حمراء خفيفة على خلفية أوبسيديان داكنة مع المنتجات في المنتصف بوضوح فائق",
  },
];

const EDIT_CHIPS = [
  "شيل العلبة اللي على اليمين من الصورة ونضّف الخلفية مكانها",
  "شيل العلبة اللي على الشمال وخلي المنتج اللي في النص أكبر وأوضح",
  "غيّر لون الإضاءة والخلفية لبرق أزرق كهربائي وصخر أسود",
  "امسح أي كلام موجود على الصورة وخليها نظيفة تماماً",
  "زوّد إضاءة ذهبية سينمائية وشرار خفيف حوالين المنتجات",
];

function readFileAsInlineImage(
  file: File
): Promise<{ dataUrl: string; base64: string; mimeType: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || "");
      const base64 = dataUrl.split(",")[1] || "";
      resolve({
        dataUrl,
        base64,
        mimeType: file.type || "image/jpeg",
      });
    };
    reader.onerror = () => reject(new Error("تعذر قراءة الصورة"));
    reader.readAsDataURL(file);
  });
}

export function AiCreativeDesignStudio({
  products,
  onPublished,
}: AiCreativeDesignStudioProps) {
  const designMutation = trpc.admin.aiDesignStudioImage.useMutation();
  const publishMutation = trpc.admin.aiPublishDesignedImage.useMutation();

  const [mode, setMode] = useState<"generate" | "edit">("generate");
  const [aspectRatio, setAspectRatio] = useState<AiDesignAspectRatio>("4:5");
  const [prompt, setPrompt] = useState("");
  const [editPrompt, setEditPrompt] = useState("");
  const [selectedProductIds, setSelectedProductIds] = useState<number[]>(() =>
    products.slice(0, 2).map((p) => p.id)
  );
  const [styleRef, setStyleRef] = useState<{
    dataUrl: string;
    base64: string;
    mimeType: string;
    name: string;
  } | null>(null);
  const [history, setHistory] = useState<StudioHistoryItem[]>([]);
  const [activeIdx, setActiveIdx] = useState<number>(-1);
  const [lastError, setLastError] = useState<string | null>(null);
  const [zoomOpen, setZoomOpen] = useState(false);

  const [publishBannerId, setPublishBannerId] = useState<AiCategoryBannerId>("protein");
  const [publishProductId, setPublishProductId] = useState<number>(() => products[0]?.id ?? 0);

  const styleRefInputRef = useRef<HTMLInputElement>(null);
  const uploadToEditInputRef = useRef<HTMLInputElement>(null);

  const activeItem = activeIdx >= 0 ? history[activeIdx] ?? null : null;

  const toggleProduct = (id: number) => {
    setSelectedProductIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= 4) {
        toast.info("الحد الأقصى 4 منتجات مرجعية في التصميم الواحد");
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
      const parsed = await readFileAsInlineImage(file);
      setStyleRef({ ...parsed, name: file.name });
      toast.success("تم إرفاق الصورة المرجعية — اوصف عرضك واضغط «ابتكار التصميم»!");
    } catch {
      toast.error("تعذر قراءة الصورة المرجعية");
    }
  };

  const handleUploadImageToEdit = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !file.type.startsWith("image/")) return;
    try {
      const parsed = await readFileAsInlineImage(file);
      const uploadedEntry: StudioHistoryItem = {
        id: `upload-${Date.now()}`,
        createdAt: new Date().toLocaleTimeString("ar-EG", { hour: "2-digit", minute: "2-digit" }),
        image: {
          dataUrl: parsed.dataUrl,
          base64: parsed.base64,
          mimeType: parsed.mimeType,
          ext: parsed.mimeType.includes("png") ? "png" : parsed.mimeType.includes("webp") ? "webp" : "jpg",
          engine: "صورة مرفوعة للتعديل",
          interactionId: null,
          aspectRatio,
          mode: "edit",
          prompt: `صورة أصلية: ${file.name}`,
        },
      };
      setHistory((prev) => {
        const next = [...prev, uploadedEntry];
        setActiveIdx(next.length - 1);
        return next;
      });
      setMode("edit");
      setLastError(null);
      toast.success("تم تحميل الصورة — اكتب التعديل المطلوب (مثل: شيل العلبة اليمين) واضغط تنفيذ!");
    } catch {
      toast.error("تعذر تحميل الصورة");
    }
  };

  const handleGenerate = async (overridePrompt?: string, overrideRatio?: AiDesignAspectRatio) => {
    const text = (overridePrompt ?? prompt).trim();
    if (!text) {
      toast.error("اكتب وصف التصميم اللي عايزه أولاً");
      return;
    }
    const targetRatio = overrideRatio ?? aspectRatio;
    setLastError(null);
    try {
      const res = await designMutation.mutateAsync({
        mode: "generate",
        prompt: text,
        aspectRatio: targetRatio,
        imageSize: "1K",
        productIds: selectedProductIds,
        styleReference: styleRef
          ? { base64: styleRef.base64, mimeType: styleRef.mimeType }
          : null,
        variationSeed: Math.floor(Date.now() % 99999),
      });

      if (!res.ok) {
        setLastError(res.reason);
        toast.error("تعذر توليد الصورة السحابية — راجع الملاحظة بالأسفل");
        return;
      }

      const item: StudioHistoryItem = {
        id: `gen-${Date.now()}`,
        image: res.image,
        createdAt: new Date().toLocaleTimeString("ar-EG", { hour: "2-digit", minute: "2-digit" }),
      };
      setHistory((prev) => {
        const next = [...prev, item];
        setActiveIdx(next.length - 1);
        return next;
      });
      setMode("edit");
      toast.success(`تم ابتكار التصميم بنجاح عبر ${res.image.engine} ✨`);
    } catch (err: any) {
      const msg = err?.message || "حدث خطأ أثناء توليد التصميم";
      setLastError(msg);
      toast.error(msg);
    }
  };

  const handleEditActive = async (overrideInstruction?: string) => {
    const text = (overrideInstruction ?? editPrompt).trim();
    if (!activeItem) {
      toast.error("ابتكر صورة أو ارفع صورة أولاً عشان نعدّل عليها");
      return;
    }
    if (!text) {
      toast.error("اكتب التعديل المطلوب (مثال: شيل العلبة اللي ع اليمين)");
      return;
    }
    setLastError(null);
    try {
      const res = await designMutation.mutateAsync({
        mode: "edit",
        prompt: text,
        aspectRatio: activeItem.image.aspectRatio || aspectRatio,
        imageSize: "1K",
        productIds: selectedProductIds,
        sourceImage: {
          base64: activeItem.image.base64,
          mimeType: activeItem.image.mimeType,
        },
        previousInteractionId: activeItem.image.interactionId ?? null,
      });

      if (!res.ok) {
        setLastError(res.reason);
        toast.error("تعذر تنفيذ التعديل — راجع الملاحظة بالأسفل");
        return;
      }

      const item: StudioHistoryItem = {
        id: `edit-${Date.now()}`,
        image: res.image,
        createdAt: new Date().toLocaleTimeString("ar-EG", { hour: "2-digit", minute: "2-digit" }),
      };
      setHistory((prev) => {
        const next = [...prev, item];
        setActiveIdx(next.length - 1);
        return next;
      });
      if (!overrideInstruction) setEditPrompt("");
      toast.success(`تم تعديل الصورة بدقة عبر ${res.image.engine} ✨`);
    } catch (err: any) {
      const msg = err?.message || "حدث خطأ أثناء تعديل الصورة";
      setLastError(msg);
      toast.error(msg);
    }
  };

  const handleDownload = () => {
    if (!activeItem) return;
    const a = document.createElement("a");
    a.href = activeItem.image.dataUrl;
    a.download = `sole-ai-design-${Date.now()}.${activeItem.image.ext || "png"}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    toast.success("تم تحميل التصميم بجودة عالية ⬇️");
  };

  const handlePublish = async (target: "campaign_hero" | "category_banner" | "product_image") => {
    if (!activeItem || publishMutation.isPending) return;
    if (target === "product_image" && !publishProductId) {
      toast.error("اختر المنتج المستهدف أولاً");
      return;
    }
    try {
      const res = await publishMutation.mutateAsync({
        imageBase64: activeItem.image.base64,
        mimeType: activeItem.image.mimeType,
        target,
        bannerId: target === "category_banner" ? publishBannerId : undefined,
        productId: target === "product_image" ? publishProductId : undefined,
      });
      await onPublished?.();
      toast.success(
        `${res.details[0] || "تم نشر التصميم بنجاح!"} (يمكنك التراجع عنه من سجل العمليات ↩)`
      );
    } catch (err: any) {
      toast.error(err?.message || "تعذر نشر التصميم");
    }
  };

  return (
    <Card className="border-primary/40 bg-gradient-to-l from-primary/10 via-card to-card">
      <CardContent className="p-4 sm:p-5 space-y-4">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-extrabold text-sm sm:text-base text-primary flex items-center gap-2">
              <Wand2 className="size-4" />
              <span>استوديو التصميم والتعديل الحقيقي بـ AI (Nano Banana 2.1 / GPT Image 2)</span>
            </h3>
            <p className="text-[11.5px] text-muted-foreground mt-0.5">
              ابتكر بوسترات وبانرات 8K من البرومت أو صورة مرجعية «زي دي»، ثم عدّل أي عنصر فيها بالكلام (شيل علبة، بدّل منتج، غيّر إضاءة أو كلام)!
            </p>
          </div>

          <div className="flex items-center gap-1.5">
            <input
              ref={uploadToEditInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => void handleUploadImageToEdit(e)}
            />
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => uploadToEditInputRef.current?.click()}
              className="h-8 rounded-lg border-primary/35 text-xs"
            >
              <Upload className="ml-1.5 size-3.5 text-primary" />
              ارفع صورة لتعديلها
            </Button>
          </div>
        </div>

        {/* Mode Switch + Aspect Ratio */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-border/60 pb-3">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setMode("generate")}
              className={cn(
                "rounded-full px-3.5 py-1.5 text-xs font-bold transition-all border",
                mode === "generate"
                  ? "border-primary bg-primary/20 text-primary"
                  : "border-border bg-background/60 text-muted-foreground hover:text-foreground"
              )}
            >
              <Sparkles className="inline ml-1 size-3.5" />
              تصميم صورة جديدة
            </button>
            <button
              type="button"
              onClick={() => setMode("edit")}
              className={cn(
                "rounded-full px-3.5 py-1.5 text-xs font-bold transition-all border",
                mode === "edit"
                  ? "border-emerald-400 bg-emerald-500/18 text-emerald-300"
                  : "border-border bg-background/60 text-muted-foreground hover:text-foreground"
              )}
            >
              <Pencil className="inline ml-1 size-3.5" />
              تعديل الصورة الحالية (شيل / بدّل / عدّل)
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {ASPECT_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setAspectRatio(opt.id)}
                title={opt.hint}
                className={cn(
                  "rounded-lg border px-2.5 py-1 text-[11px] font-bold transition-all",
                  aspectRatio === opt.id
                    ? "border-primary bg-primary/15 text-primary"
                    : "border-border/80 bg-background/60 text-muted-foreground hover:border-primary/40"
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Main 2-Column Workspace */}
        <div className="grid grid-cols-1 lg:grid-cols-[1.1fr_0.9fr] gap-4 items-start">
          {/* Controls Column */}
          <div className="space-y-3.5">
            {/* Real Product Reference Selector */}
            <div className="rounded-xl border border-border/70 bg-background/60 p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11.5px] font-bold text-foreground flex items-center gap-1.5">
                  <Package className="size-3.5 text-primary" />
                  المنتجات المرجعية داخل التصميم ({selectedProductIds.length}/4)
                </span>
                {selectedProductIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedProductIds([])}
                    className="text-[10.5px] text-muted-foreground hover:text-destructive"
                  >
                    إزالة كل العلب (مشهد حر بدون علب)
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                {products.slice(0, 18).map((p) => {
                  const active = selectedProductIds.includes(p.id);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => toggleProduct(p.id)}
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10.5px] font-semibold transition-all",
                        active
                          ? "border-primary bg-primary/18 text-primary"
                          : "border-border/70 bg-card/60 text-muted-foreground hover:border-primary/40"
                      )}
                    >
                      {active && <Check className="size-3" />}
                      <span className="max-w-[140px] truncate">{p.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {mode === "generate" ? (
              <div className="space-y-3">
                {/* Style Reference ("اعمل صورة زي دي") */}
                <div className="rounded-xl border border-dashed border-primary/35 bg-primary/5 p-3">
                  <input
                    ref={styleRefInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => void handleStyleRefPick(e)}
                  />
                  {styleRef ? (
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <img
                          src={styleRef.dataUrl}
                          alt="صورة مرجعية للستايل"
                          className="size-12 rounded-lg object-cover border border-primary/40 shrink-0"
                        />
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-primary truncate">
                            صورة مرجعية مرفقة (هيعمل تصميم بنفس الستايل ✨)
                          </p>
                          <p className="text-[10.5px] text-muted-foreground truncate">{styleRef.name}</p>
                        </div>
                      </div>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        onClick={() => setStyleRef(null)}
                        className="size-7 text-muted-foreground hover:text-destructive"
                      >
                        <X className="size-4" />
                      </Button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => styleRefInputRef.current?.click()}
                      className="flex w-full items-center justify-center gap-2 py-1 text-xs font-bold text-primary hover:underline"
                    >
                      <ImageIcon className="size-4" />
                      <span>إرفاق صورة مرجعية للستايل (مثال: «اعمل تصميم زي الصورة دي لعرض الكرياتين»)</span>
                    </button>
                  )}
                </div>

                {/* Creative Prompt */}
                <div className="space-y-2">
                  <textarea
                    rows={3}
                    value={prompt}
                    onChange={(e) => setPrompt(e.target.value)}
                    placeholder="اوصف التصميم اللي في بالك بكل تفاصيله... مثال: اعمل إعلان سينمائي 8K لعلبة الكرياتين على صخر بازلت أسود مع برق أزرق وإضاءة ذهبية وشارة خصم 20%..."
                    disabled={designMutation.isPending}
                    className="w-full rounded-xl border border-primary/30 bg-background px-3.5 py-2.5 text-xs sm:text-sm text-foreground outline-none focus:border-primary resize-none"
                  />

                  <div className="flex flex-wrap gap-1.5">
                    {CREATE_CHIPS.map((chip) => (
                      <button
                        key={chip.label}
                        type="button"
                        disabled={designMutation.isPending}
                        onClick={() => {
                          setPrompt(chip.prompt);
                          setAspectRatio(chip.ratio);
                        }}
                        className="rounded-full border border-border/80 bg-background/70 px-2.5 py-1 text-[10.5px] font-semibold text-foreground/85 hover:border-primary/50 hover:text-primary"
                      >
                        {chip.label}
                      </button>
                    ))}
                  </div>

                  <Button
                    type="button"
                    disabled={designMutation.isPending || !prompt.trim()}
                    onClick={() => void handleGenerate()}
                    className="btn-luxury-gold h-10 w-full rounded-xl text-xs sm:text-sm font-extrabold"
                  >
                    {designMutation.isPending ? (
                      <>
                        <RefreshCw className="ml-2 size-4 animate-spin" />
                        جاري ابتكار التصميم بدقة عالية...
                      </>
                    ) : (
                      <>
                        <Sparkles className="ml-2 size-4" />
                        ابتكار التصميم الآن بـ AI ✨
                      </>
                    )}
                  </Button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/8 p-3 text-xs text-emerald-200 leading-relaxed">
                  <strong>وضع التعديل الجراحي المتتابع ✏️:</strong> اطلب تعديل أي عنصر في الصورة الحالية (شيل علبة، بدّل منتج بواحد من اللي فوق، غيّر الإضاءة، امسح نص، عدّل الخلفية) بدون ما التصميم الأساسي يبوظ!
                </div>

                <textarea
                  rows={3}
                  value={editPrompt}
                  onChange={(e) => setEditPrompt(e.target.value)}
                  placeholder="اكتب التعديل اللي عايزه على الصورة الحالية... مثال: شيل العلبة اللي على اليمين وخلي الإضاءة زرقاء، أو بدّل العلبة بالمنتج المختار فوق..."
                  disabled={designMutation.isPending}
                  className="w-full rounded-xl border border-emerald-400/40 bg-background px-3.5 py-2.5 text-xs sm:text-sm text-foreground outline-none focus:border-emerald-400 resize-none"
                />

                <div className="flex flex-wrap gap-1.5">
                  {EDIT_CHIPS.map((txt) => (
                    <button
                      key={txt}
                      type="button"
                      disabled={designMutation.isPending}
                      onClick={() => setEditPrompt(txt)}
                      className="rounded-full border border-emerald-500/25 bg-emerald-500/8 px-2.5 py-1 text-[10.5px] font-semibold text-emerald-200 hover:bg-emerald-500/18"
                    >
                      {txt}
                    </button>
                  ))}
                </div>

                <Button
                  type="button"
                  disabled={designMutation.isPending || !activeItem || !editPrompt.trim()}
                  onClick={() => void handleEditActive()}
                  className="h-10 w-full rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs sm:text-sm font-extrabold"
                >
                  {designMutation.isPending ? (
                    <>
                      <RefreshCw className="ml-2 size-4 animate-spin" />
                      جاري تنفيذ التعديل بدقة على الصورة...
                    </>
                  ) : (
                    <>
                      <Pencil className="ml-2 size-4" />
                      تنفيذ التعديل على الصورة الآن ✏️
                    </>
                  )}
                </Button>
              </div>
            )}

            {lastError && (
              <div className="rounded-xl border border-amber-500/45 bg-amber-500/10 p-3 text-[11.5px] text-amber-200 flex items-start gap-2">
                <AlertTriangle className="size-4 shrink-0 mt-0.5 text-amber-400" />
                <span>{lastError}</span>
              </div>
            )}
          </div>

          {/* Live Preview & Publish Column */}
          <div className="rounded-2xl border border-primary/30 bg-black/50 p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-primary flex items-center gap-1.5">
                <Layers className="size-3.5" />
                معاينة التصميم
              </span>
              {activeItem && (
                <div className="flex items-center gap-1.5">
                  <Badge variant="outline" className="border-emerald-400/40 bg-emerald-500/12 text-emerald-300 text-[10px]">
                    {activeItem.image.engine}
                  </Badge>
                  {activeIdx > 0 && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => setActiveIdx((i) => Math.max(0, i - 1))}
                      className="h-6 px-2 text-[10.5px] text-amber-300"
                    >
                      <Undo2 className="ml-1 size-3" />
                      تراجع
                    </Button>
                  )}
                </div>
              )}
            </div>

            {activeItem ? (
              <>
                <div className="relative overflow-hidden rounded-xl border border-primary/35 bg-[#07080b] flex items-center justify-center max-h-[360px]">
                  <img
                    src={activeItem.image.dataUrl}
                    alt="التصميم الناتج بالذكاء الاصطناعي"
                    className="max-h-[360px] w-auto object-contain"
                  />
                  <button
                    type="button"
                    onClick={() => setZoomOpen(true)}
                    className="absolute bottom-2 left-2 inline-flex items-center gap-1 rounded-full border border-white/25 bg-black/75 px-2.5 py-1 text-[10.5px] font-bold text-white"
                  >
                    <Maximize2 className="size-3" />
                    تكبير
                  </button>
                </div>

                {/* History Thumbnails */}
                {history.length > 1 && (
                  <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                    {history.map((h, idx) => (
                      <button
                        key={h.id}
                        type="button"
                        onClick={() => setActiveIdx(idx)}
                        className={cn(
                          "relative size-12 shrink-0 overflow-hidden rounded-lg border-2 transition-all",
                          idx === activeIdx
                            ? "border-primary scale-105"
                            : "border-white/15 opacity-65 hover:opacity-100"
                        )}
                      >
                        <img src={h.image.dataUrl} alt="" className="h-full w-full object-cover" />
                        <span className="absolute bottom-0 inset-x-0 bg-black/70 text-[8.5px] text-white text-center">
                          #{idx + 1}
                        </span>
                      </button>
                    ))}
                  </div>
                )}

                {/* 1-Click Publish Anywhere in SOLE + HD Download */}
                <div className="space-y-2 pt-1 border-t border-border/60">
                  <div className="grid grid-cols-2 gap-2">
                    <Button
                      type="button"
                      size="sm"
                      disabled={publishMutation.isPending}
                      onClick={() => void handlePublish("campaign_hero")}
                      className="btn-luxury-gold h-8 text-[11px] font-bold"
                    >
                      <Store className="ml-1 size-3.5" />
                      نشر كبوستر الرئيسية
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={handleDownload}
                      className="h-8 text-[11px] font-bold border-primary/35"
                    >
                      <Download className="ml-1 size-3.5 text-primary" />
                      تحميل HD
                    </Button>
                  </div>

                  {/* Publish as Category Banner (SoleLabShowcase) */}
                  <div className="flex items-center gap-1.5">
                    <select
                      value={publishBannerId}
                      onChange={(e) => setPublishBannerId(e.target.value as AiCategoryBannerId)}
                      className="h-8 flex-1 rounded-lg border border-border bg-background px-2 text-[11px]"
                    >
                      {BANNER_OPTIONS.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.label}
                        </option>
                      ))}
                    </select>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={publishMutation.isPending}
                      onClick={() => void handlePublish("category_banner")}
                      className="h-8 px-2.5 text-[10.5px] font-bold border-primary/35 shrink-0"
                    >
                      <LayoutTemplate className="ml-1 size-3 text-primary" />
                      نشر كبانر قسم
                    </Button>
                  </div>

                  {/* Publish as Product Image */}
                  {products.length > 0 && (
                    <div className="flex items-center gap-1.5">
                      <select
                        value={publishProductId}
                        onChange={(e) => setPublishProductId(Number(e.target.value))}
                        className="h-8 flex-1 rounded-lg border border-border bg-background px-2 text-[11px]"
                      >
                        {products.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={publishMutation.isPending}
                        onClick={() => void handlePublish("product_image")}
                        className="h-8 px-2.5 text-[10.5px] font-bold border-primary/35 shrink-0"
                      >
                        <Package className="ml-1 size-3 text-primary" />
                        تعيين لمنتج
                      </Button>
                    </div>
                  )}
                </div>
              </>
            ) : (
              <div className="flex flex-col items-center justify-center py-12 text-center gap-2 text-muted-foreground">
                <div className="flex size-12 items-center justify-center rounded-2xl border border-primary/30 bg-primary/10">
                  <Wand2 className="size-6 text-primary" />
                </div>
                <p className="text-xs font-bold text-foreground">
                  ابدأ بوصف تصميمك أو ارفع صورة لتعديلها
                </p>
                <p className="text-[11px] max-w-xs leading-relaxed">
                  بمجرد ظهور الصورة تقدر تعدّلها بالكلام خطوة بخطوة (شيل علبة، غيّر إضاءة، عدّل كلام) وتنشرها مباشرة في أي مكان بالمتجر!
                </p>
              </div>
            )}
          </div>
        </div>

        {/* Lightbox */}
        {zoomOpen && activeItem && (
          <div
            role="dialog"
            aria-modal="true"
            onClick={() => setZoomOpen(false)}
            className="fixed inset-0 z-[90] flex items-center justify-center bg-black/88 p-4 backdrop-blur-md"
          >
            <div onClick={(e) => e.stopPropagation()} className="relative max-h-[92dvh] max-w-[92vw]">
              <button
                type="button"
                onClick={() => setZoomOpen(false)}
                className="absolute -top-3 -left-3 z-10 flex size-9 items-center justify-center rounded-full border border-white/25 bg-black/90 text-white hover:bg-primary"
              >
                <X className="size-4" />
              </button>
              <img
                src={activeItem.image.dataUrl}
                alt="معاينة التصميم بالحجم الكامل"
                className="max-h-[85dvh] w-auto rounded-2xl border border-primary/40 shadow-2xl"
              />
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
