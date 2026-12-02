import { useState, useRef, useEffect, useMemo } from "react";
import {
  Sparkles,
  ShieldCheck,
  Send,
  Mic,
  MicOff,
  CheckCircle2,
  XCircle,
  RotateCcw,
  AlertTriangle,
  Download,
  Printer,
  History,
  Crown,
  Flame,
  TrendingUp,
  Package,
  RefreshCw,
  Wand2,
  Calculator,
  ImagePlus,
  Pencil,
  X,
  Palette,
  ClipboardCheck,
  MessageSquare,
  Store,
  LayoutTemplate,
} from "lucide-react";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { formatEgp } from "@/components/ProductCard";
import { CampaignPosterPreview } from "@/components/CampaignPosterPreview";
import { AiCreativeDesignStudio } from "@/components/AiCreativeDesignStudio";
import { broadcastStorefrontUpdate } from "@/lib/instantNavigation";
import { prepareImageForUpload } from "@/lib/compressImageForUpload";
import { escapeCsvCell } from "@/lib/orderExports";
import {
  buildSeasonalCampaignPreset,
  CAMPAIGN_THEME_META,
  type AiCategoryBannerId,
  type AiCommanderKpi,
  type AiCommanderProposal,
  type AiCommanderReportTable,
  type AiGeneratedImagePayload,
  type HomeCampaignThemeId,
} from "@shared/aiCommanderTypes";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

interface CommanderChatEntry {
  id: string;
  role: "user" | "assistant";
  content: string;
  attachedImageUrl?: string;
  generatedImage?: AiGeneratedImagePayload | null;
  kpis?: AiCommanderKpi[];
  reportTable?: AiCommanderReportTable | null;
  proposal?: AiCommanderProposal | null;
  proposalStatus?: "pending" | "approved" | "rejected";
  appliedSnapshotId?: number;
  modelUsed?: string;
  createdAt: string;
}

const QUICK_COMMANDS: Array<{
  label: string;
  prompt: string;
  icon: "briefing" | "stock" | "bf" | "bundle" | "price" | "orders" | "reviews" | "design" | "marketing" | "reset";
}> = [
  {
    label: "موجز المدير العام اليومي",
    prompt: "__BRIEFING__",
    icon: "briefing",
  },
  {
    label: "تحديث ليسته أسعار شراء وبيع دفعة واحدة",
    prompt: "دي ليسته الأسعار الجديدة (سعر الشراء / سعر البيع) — عدّلي أسعار البيع والتكلفة لكل المنتجات دي دفعة واحدة واحسبلي هامش الربح:\n",
    icon: "price",
  },
  {
    label: "صمّم إعلان 8K لعرض الكرياتين",
    prompt: "صمّم لي صورة إعلان سينمائية 8K لعرض الكرياتين على صخر بازلت أسود وبرق أزرق كهربائي وشارة خصم 15%",
    icon: "design",
  },
  {
    label: "تقرير الأرباح والمخزون والطلبات",
    prompt: "اعطني تقرير مفصل بالأرقام عن صافي الربح والمخزون والنواقص وأحدث الطلبات المعلقة وكبار العملاء VIP",
    icon: "stock",
  },
  {
    label: "أكّد الطلبات المعلقة",
    prompt: "اعرض لي كل الطلبات المعلقة (pending) وجهّز خطة لتأكيدها دفعة واحدة",
    icon: "orders",
  },
  {
    label: "راجع ووافق على التقييمات المعلقة",
    prompt: "اعرض لي التقييمات المعلقة للعملاء وجهّز خطة للموافقة على الإيجابي منها",
    icon: "reviews",
  },
  {
    label: "صمّم حملة البلاك فرايدي للرئيسية",
    prompt: "اعمل لي تصميم وحملة بلاك فرايدي احترافية على الواجهة الرئيسية بنفس فخامة SOLE مع كوبون خصم 15% لمدة 5 أيام",
    icon: "bf",
  },
  {
    label: "اعمل باندل ضخامة بخصم 10%",
    prompt: "اعمل لي باندل ضخامة عضلية متكامل من أفضل البروتين والكرياتين والأحماض واعمل عليه عرض خصم 10% واحسب لي تكلفته وصافي ربحه",
    icon: "bundle",
  },
  {
    label: "اكتب بوست سوشيال ورسالة واتساب VIP",
    prompt: "اكتب لي بوست فيسبوك وإنستجرام احترافي باللهجة المصرية الراقية لأفضل منتجاتنا + رسالة واتساب جاهزة لعملاء الـ VIP بكود خصم",
    icon: "marketing",
  },
  {
    label: "رجّع الواجهة للتصميم الأصلي",
    prompt: "الغِ الحملة الحالية ورجّع الواجهة الرئيسية لتصميم SOLE الذهبي الأصلي",
    icon: "reset",
  },
];

function exportReportToCsv(table: AiCommanderReportTable) {
  const headerLine = table.columns.map((c) => escapeCsvCell(c)).join(",");
  const rowLines = table.rows.map((row) => row.map((cell) => escapeCsvCell(cell)).join(","));
  const csv = "\uFEFF" + [headerLine, ...rowLines].join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `sole-ai-report-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  toast.success("تم تحميل التقرير بصيغة CSV (يفتح مباشرة في Excel)");
}

function printReportTable(table: AiCommanderReportTable) {
  const escapeHtml = (s: string) =>
    s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const html = `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(table.title)} — SOLE Nutrition</title>
<style>
  body { font-family: "Cairo", Arial, sans-serif; padding: 28px; color: #111; background: #fff; }
  h1 { margin: 0 0 6px; font-size: 20px; }
  p { margin: 0 0 18px; color: #555; font-size: 12px; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; }
  th, td { border: 1px solid #d4d4d8; padding: 8px 10px; text-align: right; }
  th { background: #18181b; color: #f2ca50; font-weight: 700; }
  tr:nth-child(even) { background: #fafafa; }
</style>
</head>
<body>
  <h1>${escapeHtml(table.title)}</h1>
  <p>SOLE Nutrition • تقرير تنفيذي صادر بتاريخ ${new Date().toLocaleString("ar-EG")}</p>
  <table>
    <thead><tr>${table.columns.map((c) => `<th>${escapeHtml(c)}</th>`).join("")}</tr></thead>
    <tbody>${table.rows.map((r) => `<tr>${r.map((cell) => `<td>${escapeHtml(cell)}</td>`).join("")}</tr>`).join("")}</tbody>
  </table>
  <script>window.onload = () => { window.print(); };</script>
</body>
</html>`;
  const win = window.open("", "_blank", "width=960,height=720");
  if (!win) {
    toast.error("اسمح للمتصفح بفتح النوافذ المنبثقة لطباعة التقرير");
    return;
  }
  win.opener = null;
  win.document.open();
  win.document.write(html);
  win.document.close();
}

export function AdminAiCommander() {
  const utils = trpc.useUtils();
  const [input, setInput] = useState("");
  const [isListening, setIsListening] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [showSimulator, setShowSimulator] = useState(false);
  const [showCampaignStudio, setShowCampaignStudio] = useState(false);
  const [showDesignStudio, setShowDesignStudio] = useState(false);
  const [attachedImage, setAttachedImage] = useState<{
    dataUrl: string;
    base64: string;
    mimeType: string;
    name: string;
  } | null>(null);
  const [activeEditImage, setActiveEditImage] = useState<AiGeneratedImagePayload | null>(null);
  const [chatBannerTarget, setChatBannerTarget] = useState<AiCategoryBannerId>("protein");
  const chatFileInputRef = useRef<HTMLInputElement>(null);
  const [campTheme, setCampTheme] = useState<Exclude<HomeCampaignThemeId, "default">>("black_friday");
  const [campDiscount, setCampDiscount] = useState<number>(15);
  const [campHours, setCampHours] = useState<number>(120);
  const [simCategory, setSimCategory] = useState<string>("all");
  const [simPercent, setSimPercent] = useState<number>(-10);
  const [simAsOffer, setSimAsOffer] = useState<boolean>(true);
  const [executingProposalId, setExecutingProposalId] = useState<string | null>(null);
  const [rollingBackId, setRollingBackId] = useState<number | null>(null);

  const { data: liveAdminProducts = [] } = trpc.admin.products.useQuery(undefined, {
    refetchOnWindowFocus: false,
  });

  const simCategories = useMemo(
    () => Array.from(new Set(liveAdminProducts.map((p) => p.category))).filter(Boolean),
    [liveAdminProducts]
  );

  const simMetrics = useMemo(() => {
    const targets =
      simCategory === "all"
        ? liveAdminProducts
        : liveAdminProducts.filter((p) => p.category === simCategory);
    let retailDelta = 0;
    let marginSum = 0;
    let belowCostCount = 0;
    let lowMarginCount = 0;
    for (const p of targets) {
      const cost = p.costPrice ?? Math.round(p.price * 0.65);
      const nextPrice = Math.max(1, Math.round((p.price * (1 + simPercent / 100)) / 5) * 5);
      const nextProfit = nextPrice - cost;
      const nextMargin = nextPrice > 0 ? Math.round((nextProfit / nextPrice) * 100) : 0;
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
  }, [liveAdminProducts, simCategory, simPercent]);

  const [messages, setMessages] = useState<CommanderChatEntry[]>([
    {
      id: "welcome",
      role: "assistant",
      content:
        "تحت أمرك يا كبير، عنياااااااا! إنت تؤمر بس كده 👑\n\nأنا **القائد الذكي لمتجر SOLE** — بقيت أقوى بكتير وشايف كل تفاصيل متجرك لحظة بلحظة:\n\n• **استوديو تصميم وتعديل الصور بـ AI 🎨**: ارفع أي صورة مرجعية وقولي «اعمل زي دي لعرض الكرياتين»، أو قولي «شيل العلبة اليمين من الصورة» / «غيّر الإضاءة لبرق أزرق» — وهنفذها وأنشرها كبوستر رئيسي أو بانر قسم أو صورة منتج!\n• **صلاحيات إدارة كاملة للمتجر**: إضافة/تعديل/حذف منتجات، تسعير وعروض وباندلات، تأكيد وشحن الطلبات بالجملة، تسجيل طلبات POS، إدارة التقييمات وعملاء VIP، الموردين وفواتير المشتريات، المصاريف ورأس المال، إعدادات الدفع والسوشيال، وإرسال ملخصات تليجرام.\n• **أمان 100%**: مستحيل أنفّذ أي تعديل في المتجر غير لما تراجع الخطة وتضغط **«اعتماد وتنفيذ الآن ✓»** مع إمكانية التراجع بضغطة واحدة!",
      createdAt: new Date().toLocaleTimeString("ar-EG", { hour: "2-digit", minute: "2-digit" }),
    },
  ]);

  const feedEndRef = useRef<HTMLDivElement>(null);
  const recognitionRef = useRef<any>(null);
  const proposalPostersRef = useRef<
    Map<string, { dataUrl: string; base64?: string; mimeType?: string; ext?: string }>
  >(new Map());
  const [replace360ByProposal, setReplace360ByProposal] = useState<Record<string, boolean>>({});

  const { data: history = [], refetch: refetchHistory } = trpc.admin.aiCommanderHistory.useQuery(
    undefined,
    { refetchOnWindowFocus: false }
  );

  const briefingQuery = trpc.admin.aiCommanderBriefing.useQuery(undefined, {
    enabled: false,
  });

  const chatMutation = trpc.admin.aiCommanderChat.useMutation();
  const executeMutation = trpc.admin.aiCommanderExecute.useMutation();
  const rollbackMutation = trpc.admin.aiCommanderRollback.useMutation();
  const uploadPosterMutation = trpc.admin.uploadImage.useMutation();
  const publishDesignedMutation = trpc.admin.aiPublishDesignedImage.useMutation();

  useEffect(() => {
    feedEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, chatMutation.isPending]);

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.stop?.();
      } catch {
        // ignore
      }
    };
  }, []);

  const invalidateAllStoreCaches = async () => {
    broadcastStorefrontUpdate();
    await Promise.all([
      refetchHistory(),
      utils.admin.products.invalidate(undefined, { refetchType: "all" }),
      utils.admin.orders.invalidate(undefined, { refetchType: "all" }),
      utils.admin.reviews.invalidate(undefined, { refetchType: "all" }),
      utils.admin.customers.invalidate(undefined, { refetchType: "all" }),
      utils.admin.suppliers.invalidate(undefined, { refetchType: "all" }),
      utils.admin.purchaseInvoices.invalidate(undefined, { refetchType: "all" }),
      utils.admin.getAccounting.invalidate(undefined, { refetchType: "all" }),
      utils.admin.coupons.invalidate(undefined, { refetchType: "all" }),
      utils.admin.getSettings.invalidate(undefined, { refetchType: "all" }),
      utils.admin.inventoryMovements.invalidate(undefined, { refetchType: "all" }),
      utils.products.all.invalidate(undefined, { refetchType: "all" }),
      utils.products.list.invalidate(undefined, { refetchType: "all" }),
      utils.products.bestSellers.invalidate(undefined, { refetchType: "all" }),
      utils.products.newArrivals.invalidate(undefined, { refetchType: "all" }),
      utils.settings.homeConfig.invalidate(undefined, { refetchType: "all" }),
      utils.settings.storeConfig.invalidate(undefined, { refetchType: "all" }),
      utils.settings.paymentInfo.invalidate(undefined, { refetchType: "all" }),
    ]);
  };

  const handleLoadBriefing = async () => {
    if (chatMutation.isPending || briefingQuery.isFetching) return;
    const nowTime = new Date().toLocaleTimeString("ar-EG", { hour: "2-digit", minute: "2-digit" });
    setMessages((prev) => [
      ...prev,
      {
        id: `u-${Date.now()}`,
        role: "user",
        content: "اديني موجز المدير العام اليومي بالأرباح والمخزون والطلبات",
        createdAt: nowTime,
      },
    ]);
    try {
      const res = await briefingQuery.refetch();
      if (res.data) {
        setMessages((prev) => [
          ...prev,
          {
            id: `a-${Date.now()}`,
            role: "assistant",
            content: res.data!.reply,
            kpis: res.data!.kpis,
            reportTable: res.data!.reportTable,
            proposal: res.data!.proposal,
            modelUsed: res.data!.modelUsed,
            createdAt: new Date().toLocaleTimeString("ar-EG", { hour: "2-digit", minute: "2-digit" }),
          },
        ]);
      }
    } catch (err: any) {
      toast.error(err?.message || "تعذر تحميل الموجز التنفيذي");
    }
  };

  const handleChatImagePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !file.type.startsWith("image/")) return;
    if (file.size > 20 * 1024 * 1024) {
      toast.error("حجم الصورة المرفقة يجب أن يكون أقل من 20 ميجابايت");
      return;
    }
    try {
      const prepared = await prepareImageForUpload(file);
      const dataUrl = `data:${prepared.mimeType};base64,${prepared.fileBase64}`;
      setAttachedImage({
        dataUrl,
        base64: prepared.fileBase64,
        mimeType: prepared.mimeType,
        name: prepared.fileName,
      });
      toast.success("تم إرفاق الصورة — اكتب طلبك (مثلاً: حدّث أسعار الشراء والبيع من الكشف ده، أو صمّم صورة زي دي)!");
    } catch (err: any) {
      toast.error(err?.message || "تعذر قراءة الصورة المرفقة");
    }
  };

  const handlePublishChatImage = async (
    img: AiGeneratedImagePayload,
    target: "campaign_hero" | "category_banner"
  ) => {
    if (publishDesignedMutation.isPending) return;
    try {
      const res = await publishDesignedMutation.mutateAsync({
        imageBase64: img.base64,
        mimeType: img.mimeType,
        target,
        bannerId: target === "category_banner" ? chatBannerTarget : undefined,
      });
      await invalidateAllStoreCaches();
      toast.success(`${res.details[0] || "تم نشر التصميم بنجاح!"} (قابل للتراجع من السجل ↩)`);
    } catch (err: any) {
      toast.error(err?.message || "تعذر نشر التصميم");
    }
  };

  const handleSend = async (overrideText?: string) => {
    const text = (overrideText ?? input).trim();
    if (!text || chatMutation.isPending) return;
    if (text === "__BRIEFING__") {
      await handleLoadBriefing();
      return;
    }

    const currentAttachment = overrideText ? null : attachedImage;
    const nowTime = new Date().toLocaleTimeString("ar-EG", { hour: "2-digit", minute: "2-digit" });
    const userEntry: CommanderChatEntry = {
      id: `u-${Date.now()}`,
      role: "user",
      content: text,
      attachedImageUrl: currentAttachment?.dataUrl,
      createdAt: nowTime,
    };

    const nextHistory = [...messages, userEntry];
    setMessages(nextHistory);
    if (!overrideText) {
      setInput("");
      setAttachedImage(null);
    }

    try {
      const apiMessages = nextHistory
        .filter((m) => m.id !== "welcome")
        .slice(-12)
        .map((m) => ({ role: m.role, content: m.content }));

      const res = await chatMutation.mutateAsync({
        messages: apiMessages,
        attachmentImage: currentAttachment
          ? { base64: currentAttachment.base64, mimeType: currentAttachment.mimeType }
          : null,
        activeImageContext: activeEditImage
          ? {
              base64: activeEditImage.base64,
              mimeType: activeEditImage.mimeType,
              interactionId: activeEditImage.interactionId ?? null,
              aspectRatio: activeEditImage.aspectRatio,
            }
          : null,
      });

      if (res.generatedImage) {
        setActiveEditImage(res.generatedImage);
      }

      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: "assistant",
          content: res.reply,
          generatedImage: res.generatedImage ?? null,
          kpis: res.kpis,
          reportTable: res.reportTable,
          proposal: res.proposal,
          proposalStatus: res.proposal ? "pending" : undefined,
          modelUsed: res.modelUsed,
          createdAt: new Date().toLocaleTimeString("ar-EG", { hour: "2-digit", minute: "2-digit" }),
        },
      ]);
    } catch (err: any) {
      toast.error(err?.message || "تعذر التواصل مع القائد الذكي حالياً");
    }
  };

  const handleApproveProposal = async (entryId: string, proposal: AiCommanderProposal) => {
    if (executingProposalId) return;
    setExecutingProposalId(proposal.proposalId);
    try {
      let campaignHeroImageUrl: string | null = null;
      const shouldReplace360 = replace360ByProposal[proposal.proposalId] ?? true;

      if (proposal.campaignPreview && shouldReplace360) {
        const poster = proposalPostersRef.current.get(proposal.proposalId);
        if (poster) {
          if (poster.base64) {
            try {
              const allowedMime =
                poster.mimeType === "image/png" || poster.mimeType === "image/webp"
                  ? poster.mimeType
                  : "image/jpeg";
              const uploaded = await uploadPosterMutation.mutateAsync({
                fileBase64: poster.base64,
                fileName: `campaign-${proposal.campaignPreview.theme}-${Date.now().toString(36)}.${poster.ext || "jpg"}`,
                mimeType: allowedMime,
              });
              campaignHeroImageUrl = uploaded.url;
            } catch {
              campaignHeroImageUrl = poster.dataUrl;
            }
          } else if (poster.dataUrl) {
            campaignHeroImageUrl = poster.dataUrl;
          }
        }
      }

      const res = await executeMutation.mutateAsync({
        proposalId: proposal.proposalId,
        title: proposal.title,
        summary: proposal.summary,
        issuedAt: proposal.issuedAt,
        approvalToken: proposal.approvalToken,
        actions: proposal.actions as unknown as Record<string, unknown>[],
        ...(campaignHeroImageUrl ? { campaignHeroImageUrl, replaceHero360: shouldReplace360 } : { replaceHero360: shouldReplace360 }),
      });

      setMessages((prev) =>
        prev.map((m) =>
          m.id === entryId
            ? { ...m, proposalStatus: "approved", appliedSnapshotId: res.snapshot.id }
            : m
        )
      );

      await invalidateAllStoreCaches();
      toast.success(`تم الاعتماد والتنفيذ بنجاح! (${res.appliedCount} عملية) — المتجر اتحدّث فوراً ✨`);
    } catch (err: any) {
      toast.error(err?.message || "تعذر تنفيذ الخطة المعتمدة");
    } finally {
      setExecutingProposalId(null);
    }
  };

  const handleRejectProposal = (entryId: string) => {
    setMessages((prev) =>
      prev.map((m) => (m.id === entryId ? { ...m, proposalStatus: "rejected" } : m))
    );
    toast.info("تم إلغاء الخطة — لم يتم إجراء أي تعديل في المتجر.");
  };

  const handleRollback = async (snapshotId: number) => {
    if (rollingBackId) return;
    setRollingBackId(snapshotId);
    try {
      const res = await rollbackMutation.mutateAsync({ snapshotId });
      await invalidateAllStoreCaches();
      toast.success(`تم التراجع الفوري عن «${res.restoredTitle}» وإرجاع كل البيانات كما كانت!`);
    } catch (err: any) {
      toast.error(err?.message || "تعذر التراجع عن العملية");
    } finally {
      setRollingBackId(null);
    }
  };

  const toggleVoiceInput = () => {
    if (isListening) {
      try {
        recognitionRef.current?.stop?.();
      } catch {}
      setIsListening(false);
      return;
    }

    const SpeechRec =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      toast.error("المتصفح الحالي لا يدعم الأوامر الصوتية — جرب Chrome أو Safari أو اكتب الأمر مباشرة.");
      return;
    }

    try {
      const rec = new SpeechRec();
      rec.lang = "ar-EG";
      rec.continuous = false;
      rec.interimResults = false;
      rec.onstart = () => setIsListening(true);
      rec.onend = () => setIsListening(false);
      rec.onerror = () => {
        setIsListening(false);
        toast.error("تعذر التقاط الصوت — تأكد من إذن الميكروفون");
      };
      rec.onresult = (event: any) => {
        const transcript = event?.results?.[0]?.[0]?.transcript?.trim();
        if (transcript) {
          setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
          toast.success("تم تحويل صوتك لنص — راجعه واضغط إرسال!");
        }
      };
      recognitionRef.current = rec;
      rec.start();
    } catch {
      setIsListening(false);
      toast.error("تعذر تشغيل الميكروفون");
    }
  };

  return (
    <div className="space-y-4" dir="rtl">
      {/* Executive Header Banner */}
      <div className="rounded-2xl border border-primary/35 bg-gradient-to-l from-primary/15 via-card to-card p-4 sm:p-5 shadow-[0_12px_36px_rgba(0,0,0,0.35)]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="gold-gradient flex size-11 items-center justify-center rounded-2xl shadow-md shrink-0">
              <Crown className="size-5 text-primary-foreground" />
            </div>
            <div>
              <h2 className="font-serif text-lg sm:text-xl font-extrabold text-primary flex items-center gap-2">
                <span>القائد الذكي SOLE AI Commander</span>
                <Sparkles className="size-4" />
              </h2>
              <p className="text-xs text-muted-foreground mt-0.5">
                تحكم كامل بالأوامر في الأسعار، العروض، الباندلات، الحسابات، المخزون، وتصميم الواجهة الرئيسية
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Badge
              variant="outline"
              className="border-emerald-500/45 bg-emerald-500/12 text-emerald-300 px-3 py-1 text-[11px] font-bold"
            >
              <ShieldCheck className="ml-1.5 size-3.5" />
              لا تنفيذ أبداً بدون موافقتك الصريحة
            </Badge>

            <Button
              type="button"
              size="sm"
              variant={showDesignStudio ? "default" : "outline"}
              onClick={() => {
                setShowDesignStudio((v) => !v);
                setShowCampaignStudio(false);
                setShowSimulator(false);
              }}
              className="h-8 rounded-full text-xs border-primary/55 bg-primary/12 text-primary hover:bg-primary/20 font-bold"
            >
              <Palette className="ml-1.5 size-3.5" />
              استوديو التصميم والتعديل بـ AI
            </Button>

            <Button
              type="button"
              size="sm"
              variant={showCampaignStudio ? "default" : "outline"}
              onClick={() => {
                setShowCampaignStudio((v) => !v);
                setShowDesignStudio(false);
                setShowSimulator(false);
              }}
              className="h-8 rounded-full text-xs border-red-400/40 text-amber-200 hover:bg-red-500/15"
            >
              <Flame className="ml-1.5 size-3.5 text-red-400" />
              مصمم الحملات الموسمية
            </Button>

            <Button
              type="button"
              size="sm"
              variant={showSimulator ? "default" : "outline"}
              onClick={() => {
                setShowSimulator((v) => !v);
                setShowDesignStudio(false);
                setShowCampaignStudio(false);
              }}
              className="h-8 rounded-full text-xs border-primary/40"
            >
              <Calculator className="ml-1.5 size-3.5" />
              محاكي العروض والربح
            </Button>

            <Button
              type="button"
              size="sm"
              variant={showHistory ? "default" : "outline"}
              onClick={() => setShowHistory((v) => !v)}
              className="h-8 rounded-full text-xs"
            >
              <History className="ml-1.5 size-3.5" />
              سجل العمليات والتراجع ({history.length})
            </Button>
          </div>
        </div>

        {/* Quick 1-Click Executive Commands */}
        <div className="mt-4 flex flex-wrap gap-2">
          {QUICK_COMMANDS.map((cmd) => (
            <button
              key={cmd.label}
              type="button"
              disabled={chatMutation.isPending || briefingQuery.isFetching}
              onClick={() => {
                if (cmd.prompt.endsWith("\n")) {
                  setInput(cmd.prompt);
                  toast.info("الصق ليسته الأسعار (أو ارفع صورة الكشف) ثم اضغط إرسال!");
                  return;
                }
                void handleSend(cmd.prompt);
              }}
              className="inline-flex items-center gap-1.5 rounded-full border border-primary/25 bg-background/75 px-3 py-1.5 text-[11.5px] font-semibold text-foreground/90 transition-all hover:border-primary hover:bg-primary/12 hover:text-primary disabled:opacity-50"
            >
              {cmd.icon === "briefing" && <TrendingUp className="size-3.5 text-primary" />}
              {cmd.icon === "stock" && <Package className="size-3.5 text-emerald-400" />}
              {cmd.icon === "design" && <Palette className="size-3.5 text-sky-400" />}
              {cmd.icon === "orders" && <ClipboardCheck className="size-3.5 text-emerald-300" />}
              {cmd.icon === "reviews" && <MessageSquare className="size-3.5 text-amber-300" />}
              {cmd.icon === "marketing" && <Sparkles className="size-3.5 text-fuchsia-300" />}
              {cmd.icon === "bf" && <Flame className="size-3.5 text-red-400" />}
              {cmd.icon === "bundle" && <Wand2 className="size-3.5 text-amber-300" />}
              {cmd.icon === "price" && <Sparkles className="size-3.5 text-primary" />}
              {cmd.icon === "reset" && <RotateCcw className="size-3.5 text-muted-foreground" />}
              <span>{cmd.label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Dedicated Real AI Creative Design & Surgical Image Editing Studio */}
      {showDesignStudio && (
        <AiCreativeDesignStudio
          products={liveAdminProducts.map((p) => ({
            id: p.id,
            name: p.name,
            category: p.category,
            imageUrl: p.imageUrl,
          }))}
          onPublished={invalidateAllStoreCaches}
        />
      )}

      {/* Phase 3 — Visual Seasonal Campaign Launcher Inside Commander */}
      {showCampaignStudio && (() => {
        const previewPreset = buildSeasonalCampaignPreset(campTheme, {
          discountPercent: campDiscount,
          durationHours: campHours,
        });
        const previewMeta = CAMPAIGN_THEME_META[campTheme];
        return (
          <Card className="border-red-500/35 bg-gradient-to-l from-red-500/8 via-card to-card">
            <CardContent className="p-4 space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-bold text-sm text-primary flex items-center gap-1.5">
                  <Flame className="size-4 text-red-400" />
                  استوديو حملات الواجهة الرئيسية (المرحلة 3 — معاينة حية قبل الاعتماد)
                </h3>
                <span className="text-[11px] text-muted-foreground">
                  اختر المناسبة والمدة وشاهد التصميم — ثم أرسلها للاعتماد الآمن
                </span>
              </div>

              <div className="flex flex-wrap gap-2">
                {(["black_friday", "ramadan_gold", "summer_ember", "flash_sale", "platinum_noir"] as Exclude<HomeCampaignThemeId, "default">[]).map(
                  (tid) => (
                    <button
                      key={tid}
                      type="button"
                      onClick={() => setCampTheme(tid)}
                      className={cn(
                        "rounded-full border px-3 py-1.5 text-xs font-bold transition-all",
                        campTheme === tid
                          ? "border-primary bg-primary/20 text-primary"
                          : "border-border bg-background/70 text-muted-foreground hover:border-primary/40"
                      )}
                    >
                      {CAMPAIGN_THEME_META[tid].labelAr}
                    </button>
                  )
                )}
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-[0.9fr_1.1fr] gap-4 items-center">
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="space-y-1">
                      <label className="text-[11px] font-semibold text-muted-foreground block">
                        نسبة كوبون الحملة (%)
                      </label>
                      <select
                        value={campDiscount}
                        onChange={(e) => setCampDiscount(Number(e.target.value))}
                        className="h-9 w-full rounded-xl border border-primary/25 bg-background px-2.5 text-xs font-bold"
                      >
                        {[10, 15, 20, 25].map((pct) => (
                          <option key={pct} value={pct}>
                            خصم {pct}%
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] font-semibold text-muted-foreground block">
                        مدة الحملة (انتهاء تلقائي)
                      </label>
                      <select
                        value={campHours}
                        onChange={(e) => setCampHours(Number(e.target.value))}
                        className="h-9 w-full rounded-xl border border-primary/25 bg-background px-2.5 text-xs font-bold"
                      >
                        <option value={24}>24 ساعة (فلاش)</option>
                        <option value={72}>3 أيام</option>
                        <option value={120}>5 أيام</option>
                        <option value={168}>7 أيام (أسبوع)</option>
                        <option value={336}>14 يوم</option>
                      </select>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      disabled={chatMutation.isPending}
                      onClick={() => {
                        const durText = campHours <= 48 ? `${campHours} ساعة` : `${Math.round(campHours / 24)} أيام`;
                        const prompt = `صمّم وفعّل حملة ${previewMeta.labelAr} على الواجهة الرئيسية بخصم ${campDiscount}% لمدة ${durText} مع كوبون ${previewPreset.suggestedCouponCode} واعرض لي المعاينة للاعتماد`;
                        setShowCampaignStudio(false);
                        void handleSend(prompt);
                      }}
                      className="btn-luxury-gold h-10 flex-1 rounded-xl px-4 text-xs font-extrabold"
                    >
                      <Sparkles className="ml-1.5 size-3.5" />
                      جهّز خطة الحملة للاعتماد ✓
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={chatMutation.isPending}
                      onClick={() => {
                        setShowCampaignStudio(false);
                        void handleSend("الغِ الحملة الحالية ورجّع الواجهة الرئيسية لتصميم SOLE الأصلي");
                      }}
                      className="h-10 rounded-xl text-xs border-border"
                    >
                      <RotateCcw className="ml-1 size-3.5" />
                      إرجاع الأصل
                    </Button>
                  </div>
                </div>

                {/* Real Rendered HD Campaign Poster Image Preview (Exact Artwork Before Approval!) */}
                <CampaignPosterPreview
                  campaign={previewPreset.campaign}
                  products={liveAdminProducts.filter((p) => p.category !== "إكسسوارات الجيم")}
                  compact
                />
              </div>
            </CardContent>
          </Card>
        );
      })()}

      {/* Interactive Phase 2 Profit & Pricing Simulator */}
      {showSimulator && (
        <Card className="border-primary/35 bg-gradient-to-l from-primary/8 via-card to-card">
          <CardContent className="p-4 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-bold text-sm text-primary flex items-center gap-1.5">
                <Calculator className="size-4" />
                محاكي التسعير والعروض الحي (مربوط بسعر التكلفة والمخزون)
              </h3>
              <span className="text-[11px] text-muted-foreground">
                جرّب النسبة وشوف الربح قبل ما تجهّز خطة للاعتماد
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-muted-foreground block">القسم المستهدف</label>
                <select
                  value={simCategory}
                  onChange={(e) => setSimCategory(e.target.value)}
                  className="h-10 w-full rounded-xl border border-primary/25 bg-background px-3 text-xs font-semibold outline-none focus:border-primary"
                >
                  <option value="all">كل منتجات المتجر ({liveAdminProducts.length})</option>
                  {simCategories.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs font-semibold">
                  <span className="text-muted-foreground">نسبة التعديل</span>
                  <span className={simPercent < 0 ? "text-amber-300 font-bold" : "text-emerald-300 font-bold"}>
                    {simPercent > 0 ? `+${simPercent}% (زيادة)` : `${simPercent}% (خصم)`}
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

              <div className="flex items-center gap-2">
                {simPercent < 0 && (
                  <label className="flex items-center gap-1.5 text-[11px] font-semibold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={simAsOffer}
                      onChange={(e) => setSimAsOffer(e.target.checked)}
                      className="accent-primary"
                    />
                    <span>شطب السعر القديم كعرض</span>
                  </label>
                )}
                <Button
                  type="button"
                  size="sm"
                  disabled={simPercent === 0 || simMetrics.count === 0 || chatMutation.isPending}
                  onClick={() => {
                    const scope = simCategory === "all" ? "كل منتجات المتجر" : `قسم ${simCategory}`;
                    const absPct = Math.abs(simPercent);
                    const prompt =
                      simPercent < 0
                        ? `${simAsOffer ? "اعمل عرض خصم" : "قلل أسعار"} ${scope} بنسبة ${absPct}% واحسب لي الأثر المالي وهوامش الربح قبل التنفيذ`
                        : `زوّد أسعار ${scope} بنسبة ${absPct}% واحسب لي الأثر المالي وهوامش الربح قبل التنفيذ`;
                    setShowSimulator(false);
                    void handleSend(prompt);
                  }}
                  className="btn-luxury-gold h-10 rounded-xl px-4 text-xs font-bold mr-auto"
                >
                  <Sparkles className="ml-1.5 size-3.5" />
                  جهّز خطة للاعتماد
                </Button>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1">
              <div className="rounded-xl border border-border bg-background/70 p-2.5">
                <p className="text-[10.5px] text-muted-foreground">عدد المنتجات</p>
                <p className="tabular-price text-base font-extrabold text-foreground mt-0.5">{simMetrics.count} منتج</p>
              </div>
              <div className="rounded-xl border border-border bg-background/70 p-2.5">
                <p className="text-[10.5px] text-muted-foreground">متوسط هامش الربح الجديد</p>
                <p className={cn("tabular-price text-base font-extrabold mt-0.5", simMetrics.avgMargin < 15 ? "text-red-400" : "text-emerald-400")}>
                  {simMetrics.avgMargin}%
                </p>
              </div>
              <div className="rounded-xl border border-border bg-background/70 p-2.5">
                <p className="text-[10.5px] text-muted-foreground">تغير القيمة البيعية للمخزون</p>
                <p className={cn("tabular-price text-base font-extrabold mt-0.5", simMetrics.retailDelta >= 0 ? "text-emerald-400" : "text-amber-300")}>
                  {simMetrics.retailDelta >= 0 ? "+" : ""}
                  {formatEgp(simMetrics.retailDelta)}
                </p>
              </div>
              <div
                className={cn(
                  "rounded-xl border p-2.5",
                  simMetrics.belowCostCount > 0
                    ? "border-red-500/50 bg-red-500/12"
                    : "border-emerald-500/35 bg-emerald-500/10"
                )}
              >
                <p className="text-[10.5px] text-muted-foreground">درع حماية الأرباح</p>
                <p className={cn("text-xs font-extrabold mt-1", simMetrics.belowCostCount > 0 ? "text-red-300" : "text-emerald-300")}>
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
      )}

      {/* Collapsible Audit History & 1-Click Rollback Panel */}
      {showHistory && (
        <Card className="border-primary/25 bg-card/90">
          <CardContent className="p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-sm text-primary flex items-center gap-1.5">
                <History className="size-4" />
                سجل الأوامر المعتمدة (التراجع الفوري بضغطة واحدة)
              </h3>
              <span className="text-[11px] text-muted-foreground">
                كل عملية محفوظ قبلها نسخة احتياطية كاملة
              </span>
            </div>

            {history.length === 0 ? (
              <p className="py-4 text-center text-xs text-muted-foreground">
                لم يتم تنفيذ أي خطة بعد — كل خطة تعتمدها ستظهر هنا مع زر تراجع فوري.
              </p>
            ) : (
              <div className="divide-y divide-border/60 max-h-64 overflow-y-auto">
                {history.map((snap) => (
                  <div
                    key={snap.id}
                    className="flex flex-wrap items-center justify-between gap-3 py-2.5"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-foreground">{snap.title}</span>
                        <Badge
                          variant="outline"
                          className={cn(
                            "text-[10px]",
                            snap.status === "applied"
                              ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                              : "border-amber-500/40 bg-amber-500/10 text-amber-300"
                          )}
                        >
                          {snap.status === "applied" ? "مُنفّذ" : "تم التراجع"}
                        </Badge>
                      </div>
                      <p className="text-[11px] text-muted-foreground mt-0.5 line-clamp-1">
                        {snap.summary} • {new Date(snap.createdAt).toLocaleString("ar-EG")}
                      </p>
                    </div>

                    {snap.status === "applied" && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={rollingBackId === snap.id}
                        onClick={() => void handleRollback(snap.id)}
                        className="h-7 rounded-lg border-amber-500/45 text-[11px] text-amber-300 hover:bg-amber-500/15"
                      >
                        <RotateCcw className="ml-1 size-3" />
                        {rollingBackId === snap.id ? "جاري التراجع..." : "تراجع فوري ↩"}
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Main Chat Console */}
      <Card className="border-primary/25 bg-card/85 overflow-hidden">
        <CardContent className="p-0 flex flex-col">
          {/* Messages Scroll Area */}
          <div className="h-[58vh] min-h-[380px] max-h-[640px] overflow-y-auto overscroll-y-contain p-4 sm:p-5 space-y-4">
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={cn(
                  "flex flex-col gap-2",
                  msg.role === "user" ? "items-start" : "items-stretch"
                )}
              >
                <div
                  className={cn(
                    "max-w-[96%] sm:max-w-[88%] rounded-2xl px-4 py-3 text-sm leading-relaxed",
                    msg.role === "user"
                      ? "bg-primary/18 border border-primary/35 text-foreground"
                      : "bg-background/85 border border-border/80 text-foreground"
                  )}
                >
                  <div className="mb-1.5 flex items-center justify-between gap-3 text-[10.5px] text-muted-foreground">
                    <span className="font-bold text-primary">
                      {msg.role === "user" ? "أنت (صاحب المتجر)" : "القائد الذكي SOLE AI"}
                    </span>
                    <span className="flex items-center gap-2">
                      {msg.modelUsed && <span className="opacity-65 font-mono text-[9.5px]">{msg.modelUsed}</span>}
                      <span>{msg.createdAt}</span>
                    </span>
                  </div>

                  {/* Attached Reference/Source Image from User */}
                  {msg.attachedImageUrl && (
                    <div className="mb-2.5 overflow-hidden rounded-xl border border-primary/35 max-w-[220px]">
                      <img
                        src={msg.attachedImageUrl}
                        alt="صورة مرفقة"
                        className="w-full h-auto max-h-48 object-cover"
                      />
                    </div>
                  )}

                  {/* Message Body (Preserves clean newlines and bold highlights) */}
                  <div className="whitespace-pre-line text-[13px] sm:text-sm leading-relaxed">
                    {msg.content}
                  </div>

                  {/* Real AI Generated / Edited Image inside Chat with 1-Click Edit & Publish */}
                  {msg.generatedImage && (
                    <div className="mt-3.5 rounded-2xl border border-primary/35 bg-black/55 p-3 space-y-2.5 max-w-md">
                      <div className="flex items-center justify-between gap-2">
                        <Badge
                          variant="outline"
                          className="border-emerald-400/40 bg-emerald-500/15 text-emerald-300 text-[10px]"
                        >
                          ✨ {msg.generatedImage.engine} • {msg.generatedImage.aspectRatio}
                        </Badge>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            setActiveEditImage(msg.generatedImage!);
                            toast.success("الصورة محددة للتعديل الآن — اكتب التعديل في الشات (مثل: شيل العلبة اليمين)!");
                          }}
                          className="h-7 px-2.5 text-[10.5px] font-bold text-emerald-300 hover:bg-emerald-500/15"
                        >
                          <Pencil className="ml-1 size-3" />
                          تعديل هذه الصورة ✏️
                        </Button>
                      </div>

                      <div className="overflow-hidden rounded-xl border border-primary/30 bg-[#07080b]">
                        <img
                          src={msg.generatedImage.dataUrl}
                          alt="تصميم القائد الذكي"
                          className="w-full max-h-[380px] object-contain"
                        />
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <Button
                          type="button"
                          size="sm"
                          disabled={publishDesignedMutation.isPending}
                          onClick={() => void handlePublishChatImage(msg.generatedImage!, "campaign_hero")}
                          className="btn-luxury-gold h-7 px-2.5 text-[10.5px] font-bold"
                        >
                          <Store className="ml-1 size-3" />
                          نشر كبوستر الرئيسية
                        </Button>

                        <div className="inline-flex items-center gap-1">
                          <select
                            value={chatBannerTarget}
                            onChange={(e) => setChatBannerTarget(e.target.value as AiCategoryBannerId)}
                            className="h-7 rounded-lg border border-border bg-background px-1.5 text-[10px]"
                          >
                            <option value="protein">بانر البروتين</option>
                            <option value="massgainer">بانر الماس جينر</option>
                            <option value="preworkout">بانر الطاقة</option>
                            <option value="creatine">بانر الكرياتين</option>
                            <option value="vitamins">بانر الفيتامينات</option>
                            <option value="gear">بانر المعدات</option>
                          </select>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={publishDesignedMutation.isPending}
                            onClick={() => void handlePublishChatImage(msg.generatedImage!, "category_banner")}
                            className="h-7 px-2 text-[10px] border-primary/35"
                          >
                            <LayoutTemplate className="ml-1 size-3 text-primary" />
                            نشر كبانر
                          </Button>
                        </div>

                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            const a = document.createElement("a");
                            a.href = msg.generatedImage!.dataUrl;
                            a.download = `sole-ai-${Date.now()}.${msg.generatedImage!.ext || "png"}`;
                            document.body.appendChild(a);
                            a.click();
                            document.body.removeChild(a);
                          }}
                          className="h-7 px-2.5 text-[10.5px] border-primary/35 mr-auto"
                        >
                          <Download className="ml-1 size-3 text-primary" />
                          تحميل HD
                        </Button>
                      </div>
                    </div>
                  )}

                  {/* Live KPI Cards Grid */}
                  {msg.kpis && msg.kpis.length > 0 && (
                    <div className="mt-3.5 grid grid-cols-2 lg:grid-cols-4 gap-2.5">
                      {msg.kpis.map((kpi, idx) => (
                        <div
                          key={idx}
                          className={cn(
                            "rounded-xl border p-3",
                            kpi.tone === "green" && "border-emerald-500/35 bg-emerald-500/10",
                            kpi.tone === "red" && "border-red-500/35 bg-red-500/10",
                            kpi.tone === "gold" && "border-primary/35 bg-primary/10",
                            (!kpi.tone || kpi.tone === "neutral") && "border-border bg-card/70"
                          )}
                        >
                          <p className="text-[10.5px] text-muted-foreground">{kpi.label}</p>
                          <p className="tabular-price mt-1 font-serif text-base sm:text-lg font-extrabold text-foreground">
                            {kpi.value}
                          </p>
                          {kpi.hint && (
                            <p className="mt-0.5 text-[10px] text-muted-foreground/90">{kpi.hint}</p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Exportable Executive Report Table */}
                  {msg.reportTable && msg.reportTable.rows.length > 0 && (
                    <div className="mt-4 rounded-xl border border-border bg-card/70 overflow-hidden">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-3.5 py-2.5 bg-background/60">
                        <span className="text-xs font-bold text-primary">
                          {msg.reportTable.title}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => exportReportToCsv(msg.reportTable!)}
                            className="h-7 px-2.5 text-[11px]"
                          >
                            <Download className="ml-1 size-3" />
                            تصدير CSV
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => printReportTable(msg.reportTable!)}
                            className="h-7 px-2.5 text-[11px]"
                          >
                            <Printer className="ml-1 size-3" />
                            طباعة PDF
                          </Button>
                        </div>
                      </div>
                      <div className="overflow-x-auto max-h-72">
                        <table className="w-full text-right text-[11.5px]">
                          <thead className="sticky top-0 bg-secondary/95 text-primary">
                            <tr>
                              {msg.reportTable.columns.map((col, ci) => (
                                <th key={ci} className="px-3 py-2 font-bold whitespace-nowrap">
                                  {col}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-border/50">
                            {msg.reportTable.rows.map((row, ri) => (
                              <tr key={ri} className="hover:bg-muted/30">
                                {row.map((cell, ci) => (
                                  <td key={ci} className="px-3 py-1.5 whitespace-nowrap">
                                    {cell}
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {/* Cryptographically Signed Action Proposal Card (PLAN & APPROVE GATE) */}
                  {msg.proposal && (
                    <div
                      className={cn(
                        "mt-4 rounded-2xl border p-4 space-y-3",
                        msg.proposalStatus === "approved"
                          ? "border-emerald-500/45 bg-emerald-500/8"
                          : msg.proposalStatus === "rejected"
                            ? "border-border bg-muted/20 opacity-70"
                            : "border-amber-400/50 bg-amber-500/8"
                      )}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <ShieldCheck
                              className={cn(
                                "size-4 shrink-0",
                                msg.proposalStatus === "approved"
                                  ? "text-emerald-400"
                                  : "text-amber-300"
                              )}
                            />
                            <h4 className="font-bold text-sm text-foreground">
                              {msg.proposal.title}
                            </h4>
                          </div>
                          <p className="text-xs text-muted-foreground mt-0.5">
                            {msg.proposal.summary}
                          </p>
                        </div>

                        <Badge
                          variant="outline"
                          className={cn(
                            "text-[10.5px] font-bold shrink-0",
                            msg.proposalStatus === "approved"
                              ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-300"
                              : msg.proposalStatus === "rejected"
                                ? "border-border text-muted-foreground"
                                : "border-amber-400/50 bg-amber-500/15 text-amber-200"
                          )}
                        >
                          {msg.proposalStatus === "approved"
                            ? "تم الاعتماد والتنفيذ ✓"
                            : msg.proposalStatus === "rejected"
                              ? "تم الإلغاء"
                              : "بانتظار موافقتك — لم يُنفّذ بعد"}
                        </Badge>
                      </div>

                      {/* Margin Guardrail Red Warnings */}
                      {msg.proposal.marginWarnings.length > 0 && (
                        <div className="rounded-xl border border-red-500/50 bg-red-500/12 p-3 space-y-1.5">
                          <div className="flex items-center gap-1.5 text-xs font-extrabold text-red-300">
                            <AlertTriangle className="size-4 shrink-0" />
                            <span>تنبيه درع حماية الأرباح!</span>
                          </div>
                          {msg.proposal.marginWarnings.map((warn, wi) => (
                            <p key={wi} className="text-[11.5px] text-red-200 leading-snug">
                              {warn}
                            </p>
                          ))}
                        </div>
                      )}

                      {/* Real Rendered Campaign Poster Image Preview BEFORE Admin Approval */}
                      {msg.proposal.campaignPreview && (
                        <CampaignPosterPreview
                          campaign={msg.proposal.campaignPreview}
                          products={liveAdminProducts.filter((p) => p.category !== "إكسسوارات الجيم")}
                          replaceHero360={replace360ByProposal[msg.proposal.proposalId] ?? true}
                          onToggleReplaceHero360={
                            msg.proposalStatus === "pending"
                              ? (val) =>
                                  setReplace360ByProposal((prev) => ({
                                    ...prev,
                                    [msg.proposal!.proposalId]: val,
                                  }))
                              : undefined
                          }
                          onPosterReady={(poster) => {
                            proposalPostersRef.current.set(msg.proposal!.proposalId, poster);
                          }}
                        />
                      )}

                      {/* Before -> After Financial Diff Table */}
                      {msg.proposal.diffRows.length > 0 && (
                        <div className="overflow-x-auto rounded-xl border border-border/70 bg-background/80 max-h-60">
                          <table className="w-full text-right text-[11.5px]">
                            <thead className="sticky top-0 bg-secondary/90 text-primary">
                              <tr>
                                <th className="px-2.5 py-2 font-bold">العنصر</th>
                                <th className="px-2.5 py-2 font-bold">قبل</th>
                                <th className="px-2.5 py-2 font-bold">بعد التعديل</th>
                                <th className="px-2.5 py-2 font-bold">الفرق / الهامش</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-border/50">
                              {msg.proposal.diffRows.map((row, ri) => (
                                <tr
                                  key={ri}
                                  className={row.warning ? "bg-red-500/10" : undefined}
                                >
                                  <td className="px-2.5 py-1.5 font-semibold">{row.entity}</td>
                                  <td className="px-2.5 py-1.5 text-muted-foreground">{row.before}</td>
                                  <td className="px-2.5 py-1.5 font-bold text-primary">{row.after}</td>
                                  <td className="px-2.5 py-1.5">
                                    <span className={row.warning ? "text-red-300 font-bold" : "text-emerald-300"}>
                                      {row.warning || row.delta || "—"}
                                    </span>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}

                      {msg.proposal.financialImpactSummary && (
                        <p className="text-[11.5px] font-semibold text-primary/95">
                          📊 الأثر المالي: {msg.proposal.financialImpactSummary}
                        </p>
                      )}

                      {/* Explicit Approval / Reject / Rollback Controls */}
                      {msg.proposalStatus === "pending" && (
                        <div className="flex flex-wrap items-center gap-2.5 pt-1">
                          <Button
                            type="button"
                            disabled={executingProposalId === msg.proposal.proposalId}
                            onClick={() => void handleApproveProposal(msg.id, msg.proposal!)}
                            className="btn-luxury-gold h-10 rounded-xl px-5 text-xs sm:text-sm font-extrabold"
                          >
                            {executingProposalId === msg.proposal.proposalId ? (
                              <>
                                <RefreshCw className="ml-2 size-4 animate-spin" />
                                جاري التنفيذ الآمن...
                              </>
                            ) : (
                              <>
                                <CheckCircle2 className="ml-2 size-4" />
                                اعتماد وتنفيذ الآن ✓
                              </>
                            )}
                          </Button>

                          <Button
                            type="button"
                            variant="outline"
                            disabled={executingProposalId === msg.proposal.proposalId}
                            onClick={() => handleRejectProposal(msg.id)}
                            className="h-10 rounded-xl border-destructive/40 text-xs text-destructive hover:bg-destructive/10"
                          >
                            <XCircle className="ml-1.5 size-4" />
                            رفض وإلغاء
                          </Button>
                        </div>
                      )}

                      {msg.proposalStatus === "approved" && msg.appliedSnapshotId && (
                        <div className="flex items-center justify-between gap-2 pt-1">
                          <span className="text-xs font-bold text-emerald-300">
                            ✓ تم تطبيق الخطة وتحديث المتجر بنجاح!
                          </span>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={rollingBackId === msg.appliedSnapshotId}
                            onClick={() => void handleRollback(msg.appliedSnapshotId!)}
                            className="h-8 rounded-lg border-amber-400/50 text-[11px] text-amber-300 hover:bg-amber-500/15"
                          >
                            <RotateCcw className="ml-1 size-3.5" />
                            {rollingBackId === msg.appliedSnapshotId
                              ? "جاري التراجع..."
                              : "تراجع فوري ↩"}
                          </Button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            ))}

            {(chatMutation.isPending || briefingQuery.isFetching) && (
              <div className="flex items-center gap-2.5 rounded-2xl border border-primary/25 bg-primary/8 px-4 py-3 text-xs font-semibold text-primary w-fit">
                <RefreshCw className="size-4 animate-spin" />
                <span>تحت أمرك يا كبير — جاري تحليل أرقام المتجر وتجهيز الرد...</span>
              </div>
            )}

            <div ref={feedEndRef} />
          </div>

          {/* Active Edit Context / Attached Image Preview Strip */}
          {(attachedImage || activeEditImage) && (
            <div className="border-t border-border/60 bg-primary/5 px-3 sm:px-4 py-2 flex flex-wrap items-center gap-3 text-xs">
              {attachedImage && (
                <div className="inline-flex items-center gap-2 rounded-lg border border-primary/40 bg-background/90 px-2 py-1">
                  <img
                    src={attachedImage.dataUrl}
                    alt="صورة مرفقة"
                    className="size-8 rounded object-cover"
                  />
                  <span className="max-w-[160px] truncate text-[11px] font-bold text-primary">
                    مرفقة: {attachedImage.name}
                  </span>
                  <button
                    type="button"
                    onClick={() => setAttachedImage(null)}
                    className="text-muted-foreground hover:text-destructive"
                  >
                    <X className="size-3.5" />
                  </button>
                </div>
              )}

              {activeEditImage && !attachedImage && (
                <div className="inline-flex items-center gap-2 rounded-lg border border-emerald-400/40 bg-emerald-500/10 px-2 py-1">
                  <img
                    src={activeEditImage.dataUrl}
                    alt="الصورة قيد التعديل"
                    className="size-8 rounded object-cover"
                  />
                  <span className="text-[11px] font-bold text-emerald-300">
                    ✏️ جاري التعديل على آخر صورة — اكتب «شيل العلبة...» أو «غيّر...»
                  </span>
                  <button
                    type="button"
                    onClick={() => setActiveEditImage(null)}
                    className="text-emerald-200/70 hover:text-destructive"
                    title="إلغاء ربط التعديل بهذه الصورة"
                  >
                    <X className="size-3.5" />
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Input Bar with Image Attachment & Arabic Voice Command */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleSend();
            }}
            className="border-t border-border/70 bg-background/85 p-3 sm:p-4 flex items-center gap-2"
          >
            <input
              ref={chatFileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={handleChatImagePick}
            />

            <Button
              type="button"
              size="icon"
              variant={attachedImage ? "default" : "outline"}
              onClick={() => chatFileInputRef.current?.click()}
              aria-label="إرفاق صورة مرجعية أو للتعديل"
              title="ارفع صورة (مرجعية «اعمل زيها» أو صورة لتعديلها أو فاتورة/منتج)"
              className="size-11 shrink-0 rounded-xl border-primary/35"
            >
              <ImagePlus className="size-4 text-primary" />
            </Button>

            <Button
              type="button"
              size="icon"
              variant={isListening ? "destructive" : "outline"}
              onClick={toggleVoiceInput}
              aria-label={isListening ? "إيقاف التسجيل الصوتي" : "أمر صوتي بالعربي"}
              title="تكلّم بالمصري (أمر صوتي)"
              className={cn("size-11 shrink-0 rounded-xl", isListening && "animate-pulse")}
            >
              {isListening ? <MicOff className="size-4" /> : <Mic className="size-4 text-primary" />}
            </Button>

            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={
                activeEditImage
                  ? "اكتب تعديلك على الصورة (شيل العلبة اليمين / غيّر الإضاءة) أو أي أمر للمتجر..."
                  : "اكتب أمرك يا كبير... صمّم صورة، شيل علبة، أكّد طلبات، أضف منتج، أو اطلب تقرير!"
              }
              disabled={chatMutation.isPending}
              className="h-11 flex-1 rounded-xl border border-primary/25 bg-card px-4 text-sm text-foreground outline-none transition-colors focus:border-primary"
            />

            <Button
              type="submit"
              disabled={chatMutation.isPending || !input.trim()}
              className="btn-luxury-gold h-11 shrink-0 rounded-xl px-5 text-xs sm:text-sm font-bold"
            >
              <Send className="ml-1.5 size-4" />
              إرسال
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
