import { useState, useRef, useEffect } from "react";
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
  Flame,
  TrendingUp,
  Package,
  RefreshCw,
  Wand2,
  ImagePlus,
  Pencil,
  X,
  Palette,
  ClipboardCheck,
  MessageSquare,
  Store,
  LayoutTemplate,
  Bot,
  FileSpreadsheet,
  Zap,
} from "lucide-react";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { CampaignPosterPreview } from "@/components/CampaignPosterPreview";
import { broadcastStorefrontUpdate } from "@/lib/instantNavigation";
import { prepareImageForUpload } from "@/lib/compressImageForUpload";
import { printOrderInvoice } from "@/lib/orderExports";
import type {
  AiCategoryBannerId,
  AiCommanderProposal,
  AiGeneratedImagePayload,
} from "@shared/aiCommanderTypes";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import {
  exportReportToCsv,
  printReportTable,
  QUICK_COMMAND_CATEGORIES,
  QUICK_COMMANDS,
  type AiHubTabId,
  type AttachedChatImage,
  type CommanderChatEntry,
  type QuickCommandItem,
} from "./admin/ai/aiCommanderHelpers";
import { AiPricingWorkspace } from "./admin/ai/AiPricingWorkspace";
import { AiStudioWorkspace } from "./admin/ai/AiStudioWorkspace";
import { AiHistoryWorkspace } from "./admin/ai/AiHistoryWorkspace";

const AI_HUB_TABS: {
  id: AiHubTabId;
  label: string;
  shortLabel: string;
  icon: typeof Bot;
}[] = [
  {
    id: "chat",
    label: "المساعد التنفيذي",
    shortLabel: "الشات",
    icon: Bot,
  },
  {
    id: "pricing",
    label: "الأسعار والمحاكي",
    shortLabel: "الأسعار",
    icon: FileSpreadsheet,
  },
  {
    id: "studio",
    label: "استوديو التصميم",
    shortLabel: "التصميم",
    icon: Palette,
  },
  {
    id: "history",
    label: "السجل والتراجع",
    shortLabel: "السجل",
    icon: History,
  },
];

export function AdminAiCommander() {
  const utils = trpc.useUtils();
  const [activeAiTab, setActiveAiTab] = useState<AiHubTabId>("chat");
  const [quickCommandsOpen, setQuickCommandsOpen] = useState(false);

  const [input, setInput] = useState("");
  const [isListening, setIsListening] = useState(false);
  const [attachedImage, setAttachedImage] = useState<AttachedChatImage | null>(
    null
  );
  const [activeEditImage, setActiveEditImage] =
    useState<AiGeneratedImagePayload | null>(null);
  const [chatBannerTarget, setChatBannerTarget] =
    useState<AiCategoryBannerId>("protein");
  const chatFileInputRef = useRef<HTMLInputElement>(null);

  const [executingProposalId, setExecutingProposalId] = useState<string | null>(
    null
  );
  const [rollingBackId, setRollingBackId] = useState<number | null>(null);

  const { data: liveAdminProducts = [] } = trpc.admin.products.useQuery(
    undefined,
    {
      refetchOnWindowFocus: false,
    }
  );

  const [messages, setMessages] = useState<CommanderChatEntry[]>([
    {
      id: "welcome",
      role: "assistant",
      content:
        "أهلاً بك في نظام A2Z AI OS التنفيذي 👑\n\nالصلاحيات المفعّلة الآن بضغطة واحدة:\n• **رادار أسعار المنافسين الحي 🔍**: اسألني عن سعر أي منتج في السوق المصري (أعلى وأرخص منافس + ترشيح أفضل سعر حسب تكلفتك) أو استخدمه مباشرة من تبويب «الأسعار والمحاكي» وعند رفع أي منتج!\n• **مصنع الإعلانات الجاهزة 8K 🔥**: افتح تبويب «استوديو التصميم» لدمج صور منتجاتك الحقيقية في إعلانات 1:1 و4:5 و9:16 بنفس هوية التطبيق مع كابشن وسكريبت ريلز واستهداف مصر!\n• **الطلبات السريعة وخصم المخزون الفوري 🛒**: قولي «اعمل طلب كذا واخصمه من المخزون» أو الصق رسالة / سكرين شوت واتساب من عميل — أو اطلب استبدال منتج في طلب قائم!\n• **أمان 100%**: لا يُنفّذ أي تعديل قبل مراجعة الجدول والضغط على «اعتماد وتنفيذ الآن ✓» مع تراجع فوري.",
      createdAt: new Date().toLocaleTimeString("ar-EG", {
        hour: "2-digit",
        minute: "2-digit",
      }),
    },
  ]);

  const feedEndRef = useRef<HTMLDivElement>(null);
  const recognitionRef = useRef<any>(null);
  const proposalPostersRef = useRef<
    Map<
      string,
      { dataUrl: string; base64?: string; mimeType?: string; ext?: string }
    >
  >(new Map());
  const [replace360ByProposal, setReplace360ByProposal] = useState<
    Record<string, boolean>
  >({});

  const { data: history = [], refetch: refetchHistory } =
    trpc.admin.aiCommanderHistory.useQuery(undefined, {
      refetchOnWindowFocus: false,
    });

  const briefingQuery = trpc.admin.aiCommanderBriefing.useQuery(undefined, {
    enabled: false,
  });

  const chatMutation = trpc.admin.aiCommanderChat.useMutation();
  const executeMutation = trpc.admin.aiCommanderExecute.useMutation();
  const rollbackMutation = trpc.admin.aiCommanderRollback.useMutation();
  const uploadPosterMutation = trpc.admin.uploadImage.useMutation();
  const publishDesignedMutation = trpc.admin.aiPublishDesignedImage.useMutation();

  useEffect(() => {
    if (activeAiTab === "chat") {
      feedEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages, chatMutation.isPending, activeAiTab]);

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
      utils.admin.inventoryMovements.invalidate(undefined, {
        refetchType: "all",
      }),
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
    setActiveAiTab("chat");
    const nowTime = new Date().toLocaleTimeString("ar-EG", {
      hour: "2-digit",
      minute: "2-digit",
    });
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
            createdAt: new Date().toLocaleTimeString("ar-EG", {
              hour: "2-digit",
              minute: "2-digit",
            }),
          },
        ]);
      }
    } catch (err: any) {
      toast.error(err?.message || "تعذر تحميل الموجز التنفيذي");
    }
  };

  const handleChatImagePick = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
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
      toast.success(
        "تم إرفاق الصورة — اكتب طلبك (مثلاً: حدّث الأسعار من الكشف ده، أو صمّم صورة زي دي)!"
      );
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
      toast.success(
        `${res.details[0] || "تم نشر التصميم بنجاح!"} (قابل للتراجع من تبويب السجل ↩)`
      );
    } catch (err: any) {
      toast.error(err?.message || "تعذر نشر التصميم");
    }
  };

  const handleSend = async (
    overrideText?: string,
    overrideAttachment?: AttachedChatImage | null
  ) => {
    const text = (overrideText ?? input).trim();
    if (!text || chatMutation.isPending) return;
    if (text === "__BRIEFING__") {
      await handleLoadBriefing();
      return;
    }

    setActiveAiTab("chat");

    const currentAttachment =
      overrideAttachment !== undefined
        ? overrideAttachment
        : overrideText
          ? null
          : attachedImage;
    const nowTime = new Date().toLocaleTimeString("ar-EG", {
      hour: "2-digit",
      minute: "2-digit",
    });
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
          ? {
              base64: currentAttachment.base64,
              mimeType: currentAttachment.mimeType,
            }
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
          createdAt: new Date().toLocaleTimeString("ar-EG", {
            hour: "2-digit",
            minute: "2-digit",
          }),
        },
      ]);
    } catch (err: any) {
      toast.error(err?.message || "تعذر التواصل مع مركز الذكاء حالياً");
    }
  };

  const handleApproveProposal = async (
    entryId: string,
    proposal: AiCommanderProposal
  ) => {
    if (executingProposalId) return;
    setExecutingProposalId(proposal.proposalId);
    try {
      let campaignHeroImageUrl: string | null = null;
      const shouldReplace360 =
        replace360ByProposal[proposal.proposalId] ?? true;

      if (proposal.campaignPreview && shouldReplace360) {
        const poster = proposalPostersRef.current.get(proposal.proposalId);
        if (poster) {
          if (poster.base64) {
            try {
              const allowedMime =
                poster.mimeType === "image/png" ||
                poster.mimeType === "image/webp"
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
        ...(campaignHeroImageUrl
          ? { campaignHeroImageUrl, replaceHero360: shouldReplace360 }
          : { replaceHero360: shouldReplace360 }),
      });

      setMessages((prev) =>
        prev.map((m) =>
          m.id === entryId
            ? {
                ...m,
                proposalStatus: "approved",
                appliedSnapshotId: res.snapshot.id,
                createdOrders: res.createdOrders ?? [],
              }
            : m
        )
      );

      await invalidateAllStoreCaches();
      toast.success(
        `تم الاعتماد والتنفيذ بنجاح! (${res.appliedCount} عملية) — المتجر اتحدّث فوراً ✨`
      );
    } catch (err: any) {
      toast.error(err?.message || "تعذر تنفيذ الخطة المعتمدة");
    } finally {
      setExecutingProposalId(null);
    }
  };

  const handleRejectProposal = (entryId: string) => {
    setMessages((prev) =>
      prev.map((m) =>
        m.id === entryId ? { ...m, proposalStatus: "rejected" } : m
      )
    );
    toast.info("تم إلغاء الخطة — لم يتم إجراء أي تعديل في المتجر.");
  };

  const handleRollback = async (snapshotId: number) => {
    if (rollingBackId) return;
    setRollingBackId(snapshotId);
    try {
      const res = await rollbackMutation.mutateAsync({ snapshotId });
      await invalidateAllStoreCaches();
      toast.success(
        `تم التراجع الفوري عن «${res.restoredTitle}» وإرجاع كل البيانات كما كانت!`
      );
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
      (window as any).SpeechRecognition ||
      (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      toast.error(
        "المتصفح الحالي لا يدعم الأوامر الصوتية — جرب Chrome أو Safari أو اكتب الأمر مباشرة."
      );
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

  const handleQuickCommandClick = (cmd: QuickCommandItem) => {
    setQuickCommandsOpen(false);
    if (cmd.openTab) {
      setActiveAiTab(cmd.openTab);
      return;
    }
    if (cmd.prompt.endsWith("\n")) {
      setActiveAiTab("chat");
      setInput(cmd.prompt);
      toast.info("أكمل التفاصيل (أو الصق رسالة/صورة واتساب) ثم اضغط إرسال!");
      return;
    }
    void handleSend(cmd.prompt);
  };

  const isBusy = chatMutation.isPending || briefingQuery.isFetching;

  return (
    <div className="space-y-4" dir="rtl">
      {/* Clean Top 4-Tab AI Hub Segmented Bar */}
      <div className="rounded-2xl border border-primary/25 bg-card/90 p-1.5 shadow-sm">
        <div className="grid grid-cols-4 gap-1 sm:gap-1.5">
          {AI_HUB_TABS.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeAiTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveAiTab(tab.id)}
                className={cn(
                  "flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 rounded-xl py-2 sm:py-2.5 px-2 sm:px-3 text-[11px] sm:text-xs font-extrabold transition-all",
                  isActive
                    ? "btn-luxury-gold shadow-[0_6px_18px_rgba(242,202,80,0.28)]"
                    : "text-muted-foreground hover:text-foreground hover:bg-muted/60"
                )}
              >
                <Icon
                  className={cn(
                    "size-4 shrink-0",
                    isActive ? "text-[#1a1200]" : "text-primary"
                  )}
                />
                <span className="sm:hidden truncate">{tab.shortLabel}</span>
                <span className="hidden sm:inline truncate">{tab.label}</span>
                {tab.id === "history" && history.length > 0 && (
                  <span
                    className={cn(
                      "hidden md:inline-flex h-4.5 min-w-4.5 items-center justify-center rounded-full px-1 text-[10px]",
                      isActive
                        ? "bg-black/20 text-[#1a1200]"
                        : "bg-primary/15 text-primary"
                    )}
                  >
                    {history.length}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* TAB 1: Dedicated Clean Full-Height Executive Chat */}
      {activeAiTab === "chat" && (
        <Card className="rounded-2xl border-primary/25 bg-card/90 overflow-hidden shadow-[0_10px_34px_rgba(0,0,0,0.2)]">
          {/* Compact Chat Sub-Header */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 bg-background/50 px-3.5 sm:px-5 py-2.5">
            <div className="flex items-center gap-2 min-w-0">
              <Badge
                variant="outline"
                className="border-emerald-500/35 bg-emerald-500/10 text-emerald-500 px-2.5 py-0.5 text-[10.5px] font-bold gap-1 shrink-0"
              >
                <ShieldCheck className="size-3.5" />
                حماية الاعتماد مفعّلة
              </Badge>
              <span className="hidden md:inline text-[11px] text-muted-foreground truncate">
                لا يتم تنفيذ أي تعديل إلا بعد موافقتك الصريحة
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={isBusy}
                onClick={() => void handleLoadBriefing()}
                className="h-8 rounded-xl border-primary/30 text-[11px] font-bold gap-1.5"
              >
                <TrendingUp className="size-3.5 text-primary" />
                <span className="hidden xs:inline">موجز اليوم</span>
                <span className="xs:hidden">موجز</span>
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setQuickCommandsOpen(true)}
                className="h-8 rounded-xl border-primary/40 bg-primary/10 text-primary hover:bg-primary/18 text-[11px] font-extrabold gap-1.5"
              >
                <Zap className="size-3.5" />
                أوامر سريعة
              </Button>
            </div>
          </div>

          <CardContent className="p-0 flex flex-col">
            {/* Messages Scroll Area */}
            <div className="h-[58vh] sm:h-[62vh] min-h-[360px] max-h-[680px] overflow-y-auto overscroll-y-contain p-3.5 sm:p-5 space-y-4">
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
                      "max-w-[97%] sm:max-w-[88%] rounded-2xl px-3.5 sm:px-4 py-3 text-sm leading-relaxed",
                      msg.role === "user"
                        ? "bg-primary/15 border border-primary/35 text-foreground"
                        : "bg-background/85 border border-border/80 text-foreground"
                    )}
                  >
                    <div className="mb-1.5 flex items-center justify-between gap-3 text-[10.5px] text-muted-foreground">
                      <span className="font-bold text-primary">
                        {msg.role === "user"
                          ? "أنت (صاحب المتجر)"
                          : "مساعد A2Z الذكي"}
                      </span>
                      <span className="flex items-center gap-2">
                        {msg.modelUsed && (
                          <span className="hidden sm:inline opacity-65 font-mono text-[9.5px]">
                            {msg.modelUsed}
                          </span>
                        )}
                        <span>{msg.createdAt}</span>
                      </span>
                    </div>

                    {/* Attached Reference/Source Image */}
                    {msg.attachedImageUrl && (
                      <div className="mb-2.5 overflow-hidden rounded-xl border border-primary/35 max-w-[200px]">
                        <img
                          src={msg.attachedImageUrl}
                          alt="صورة مرفقة"
                          className="w-full h-auto max-h-44 object-cover"
                        />
                      </div>
                    )}

                    {/* Message Body */}
                    <div className="whitespace-pre-line text-[13px] sm:text-sm leading-relaxed break-words">
                      {msg.content}
                    </div>

                    {/* AI Generated Image Card */}
                    {msg.generatedImage && (
                      <div className="mt-3.5 rounded-2xl border border-primary/35 bg-black/55 p-3 space-y-2.5 max-w-md">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <Badge
                            variant="outline"
                            className="border-emerald-400/40 bg-emerald-500/15 text-emerald-300 text-[10px]"
                          >
                            ✨ {msg.generatedImage.engine} •{" "}
                            {msg.generatedImage.aspectRatio}
                          </Badge>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              setActiveEditImage(msg.generatedImage!);
                              toast.success(
                                "الصورة محددة للتعديل الآن — اكتب التعديل في الشات!"
                              );
                            }}
                            className="h-7 px-2.5 text-[10.5px] font-bold text-emerald-300 hover:bg-emerald-500/15"
                          >
                            <Pencil className="ml-1 size-3" />
                            تعديل هذه الصورة
                          </Button>
                        </div>

                        <div className="overflow-hidden rounded-xl border border-primary/30 bg-[#07080b]">
                          <img
                            src={msg.generatedImage.dataUrl}
                            alt="تصميم مركز الذكاء A2Z"
                            className="w-full max-h-[340px] object-contain"
                          />
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          <Button
                            type="button"
                            size="sm"
                            disabled={publishDesignedMutation.isPending}
                            onClick={() =>
                              void handlePublishChatImage(
                                msg.generatedImage!,
                                "campaign_hero"
                              )
                            }
                            className="btn-luxury-gold h-8 px-3 text-[11px] font-bold"
                          >
                            <Store className="ml-1 size-3" />
                            نشر كبوستر الرئيسية
                          </Button>

                          <div className="inline-flex items-center gap-1">
                            <select
                              value={chatBannerTarget}
                              onChange={(e) =>
                                setChatBannerTarget(
                                  e.target.value as AiCategoryBannerId
                                )
                              }
                              className="h-8 rounded-lg border border-border bg-background px-2 text-[10.5px]"
                            >
                              <option value="protein">بانر البروتين</option>
                              <option value="massgainer">
                                بانر الماس جينر
                              </option>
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
                              onClick={() =>
                                void handlePublishChatImage(
                                  msg.generatedImage!,
                                  "category_banner"
                                )
                              }
                              className="h-8 px-2.5 text-[10.5px] border-primary/35"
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
                              a.download = `a2z-ai-${Date.now()}.${msg.generatedImage!.ext || "png"}`;
                              document.body.appendChild(a);
                              a.click();
                              document.body.removeChild(a);
                            }}
                            className="h-8 px-2.5 text-[10.5px] border-primary/35 mr-auto"
                          >
                            <Download className="ml-1 size-3 text-primary" />
                            تحميل HD
                          </Button>
                        </div>
                      </div>
                    )}

                    {/* KPI Cards */}
                    {msg.kpis && msg.kpis.length > 0 && (
                      <div className="mt-3.5 grid grid-cols-2 lg:grid-cols-4 gap-2">
                        {msg.kpis.map((kpi, idx) => (
                          <div
                            key={idx}
                            className={cn(
                              "rounded-xl border p-2.5 sm:p-3",
                              kpi.tone === "green" &&
                                "border-emerald-500/35 bg-emerald-500/10",
                              kpi.tone === "red" &&
                                "border-destructive/40 bg-destructive/10",
                              kpi.tone === "gold" &&
                                "border-primary/35 bg-primary/10",
                              (!kpi.tone || kpi.tone === "neutral") &&
                                "border-border bg-card/70"
                            )}
                          >
                            <p className="text-[10.5px] text-muted-foreground">
                              {kpi.label}
                            </p>
                            <p className="tabular-price mt-0.5 font-serif text-sm sm:text-base font-extrabold text-foreground">
                              {kpi.value}
                            </p>
                            {kpi.hint && (
                              <p className="mt-0.5 text-[10px] text-muted-foreground">
                                {kpi.hint}
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Exportable Report Table */}
                    {msg.reportTable && msg.reportTable.rows.length > 0 && (
                      <div className="mt-4 rounded-xl border border-border bg-card/70 overflow-hidden">
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-2.5 bg-background/60">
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
                              CSV
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => printReportTable(msg.reportTable!)}
                              className="h-7 px-2.5 text-[11px]"
                            >
                              <Printer className="ml-1 size-3" />
                              PDF
                            </Button>
                          </div>
                        </div>
                        <div className="overflow-x-auto max-h-72">
                          <table className="w-full text-right text-[11.5px]">
                            <thead className="sticky top-0 bg-secondary/95 text-primary">
                              <tr>
                                {msg.reportTable.columns.map((col, ci) => (
                                  <th
                                    key={ci}
                                    className="px-3 py-2 font-bold whitespace-nowrap"
                                  >
                                    {col}
                                  </th>
                                ))}
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-border/50">
                              {msg.reportTable.rows.map((row, ri) => (
                                <tr key={ri} className="hover:bg-muted/30">
                                  {row.map((cell, ci) => (
                                    <td
                                      key={ci}
                                      className="px-3 py-1.5 whitespace-nowrap"
                                    >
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

                    {/* Cryptographically Signed Action Proposal Card */}
                    {msg.proposal && (
                      <div
                        className={cn(
                          "mt-4 rounded-2xl border p-3.5 sm:p-4 space-y-3",
                          msg.proposalStatus === "approved"
                            ? "border-emerald-500/45 bg-emerald-500/8"
                            : msg.proposalStatus === "rejected"
                              ? "border-border bg-muted/20 opacity-70"
                              : "border-amber-400/50 bg-amber-500/8"
                        )}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <ShieldCheck
                                className={cn(
                                  "size-4 shrink-0",
                                  msg.proposalStatus === "approved"
                                    ? "text-emerald-500"
                                    : "text-amber-500"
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
                                ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-500"
                                : msg.proposalStatus === "rejected"
                                  ? "border-border text-muted-foreground"
                                  : "border-amber-500/50 bg-amber-500/15 text-amber-500"
                            )}
                          >
                            {msg.proposalStatus === "approved"
                              ? "تم الاعتماد والتنفيذ ✓"
                              : msg.proposalStatus === "rejected"
                                ? "تم الإلغاء"
                                : "بانتظار موافقتك"}
                          </Badge>
                        </div>

                        {/* Margin Guardrail Warnings */}
                        {msg.proposal.marginWarnings.length > 0 && (
                          <div className="rounded-xl border border-destructive/50 bg-destructive/10 p-3 space-y-1.5">
                            <div className="flex items-center gap-1.5 text-xs font-extrabold text-destructive">
                              <AlertTriangle className="size-4 shrink-0" />
                              <span>تنبيه درع حماية الأرباح!</span>
                            </div>
                            {msg.proposal.marginWarnings.map((warn, wi) => (
                              <p
                                key={wi}
                                className="text-[11.5px] text-destructive/90 leading-snug"
                              >
                                {warn}
                              </p>
                            ))}
                          </div>
                        )}

                        {/* Campaign Poster Preview */}
                        {msg.proposal.campaignPreview && (
                          <CampaignPosterPreview
                            campaign={msg.proposal.campaignPreview}
                            products={liveAdminProducts.filter(
                              (p) => p.category !== "إكسسوارات الجيم"
                            )}
                            replaceHero360={
                              replace360ByProposal[msg.proposal.proposalId] ??
                              true
                            }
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
                              proposalPostersRef.current.set(
                                msg.proposal!.proposalId,
                                poster
                              );
                            }}
                          />
                        )}

                        {/* Responsive Diff Preview: Cards on Mobile, Table on Desktop */}
                        {msg.proposal.diffRows.length > 0 && (
                          <>
                            {/* Mobile Clean Stacked Diff Cards */}
                            <div className="sm:hidden space-y-2 max-h-72 overflow-y-auto">
                              {msg.proposal.diffRows.map((row, ri) => (
                                <div
                                  key={ri}
                                  className={cn(
                                    "rounded-xl border p-2.5 text-xs space-y-1.5",
                                    row.warning
                                      ? "border-destructive/40 bg-destructive/10"
                                      : "border-border/70 bg-background/85"
                                  )}
                                >
                                  <p className="font-bold text-foreground">
                                    {row.entity}
                                  </p>
                                  <div className="grid grid-cols-2 gap-2 text-[11px]">
                                    <div className="rounded-lg bg-muted/50 px-2 py-1">
                                      <span className="text-muted-foreground block text-[10px]">
                                        قبل
                                      </span>
                                      <span className="font-medium">
                                        {row.before}
                                      </span>
                                    </div>
                                    <div className="rounded-lg bg-primary/10 px-2 py-1">
                                      <span className="text-primary/80 block text-[10px]">
                                        بعد التعديل
                                      </span>
                                      <span className="font-bold text-primary">
                                        {row.after}
                                      </span>
                                    </div>
                                  </div>
                                  {(row.warning || row.delta) && (
                                    <p
                                      className={cn(
                                        "text-[11px] font-bold",
                                        row.warning
                                          ? "text-destructive"
                                          : "text-emerald-500"
                                      )}
                                    >
                                      {row.warning || row.delta}
                                    </p>
                                  )}
                                </div>
                              ))}
                            </div>

                            {/* Desktop Diff Table */}
                            <div className="hidden sm:block overflow-x-auto rounded-xl border border-border/70 bg-background/80 max-h-64">
                              <table className="w-full text-right text-[11.5px]">
                                <thead className="sticky top-0 bg-secondary/90 text-primary">
                                  <tr>
                                    <th className="px-2.5 py-2 font-bold">
                                      العنصر
                                    </th>
                                    <th className="px-2.5 py-2 font-bold">
                                      قبل
                                    </th>
                                    <th className="px-2.5 py-2 font-bold">
                                      بعد التعديل
                                    </th>
                                    <th className="px-2.5 py-2 font-bold">
                                      الفرق / الهامش
                                    </th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-border/50">
                                  {msg.proposal.diffRows.map((row, ri) => (
                                    <tr
                                      key={ri}
                                      className={
                                        row.warning
                                          ? "bg-destructive/10"
                                          : undefined
                                      }
                                    >
                                      <td className="px-2.5 py-1.5 font-semibold">
                                        {row.entity}
                                      </td>
                                      <td className="px-2.5 py-1.5 text-muted-foreground">
                                        {row.before}
                                      </td>
                                      <td className="px-2.5 py-1.5 font-bold text-primary">
                                        {row.after}
                                      </td>
                                      <td className="px-2.5 py-1.5">
                                        <span
                                          className={
                                            row.warning
                                              ? "text-destructive font-bold"
                                              : "text-emerald-500 font-semibold"
                                          }
                                        >
                                          {row.warning || row.delta || "—"}
                                        </span>
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          </>
                        )}

                        {msg.proposal.financialImpactSummary && (
                          <p className="text-[11.5px] font-semibold text-primary">
                            📊 الأثر المالي: {msg.proposal.financialImpactSummary}
                          </p>
                        )}

                        {/* Approval / Reject / Rollback Buttons */}
                        {msg.proposalStatus === "pending" && (
                          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-1">
                            <Button
                              type="button"
                              disabled={
                                executingProposalId === msg.proposal.proposalId
                              }
                              onClick={() =>
                                void handleApproveProposal(
                                  msg.id,
                                  msg.proposal!
                                )
                              }
                              className="btn-luxury-gold h-10 rounded-xl px-5 text-xs sm:text-sm font-extrabold"
                            >
                              {executingProposalId ===
                              msg.proposal.proposalId ? (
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
                              disabled={
                                executingProposalId === msg.proposal.proposalId
                              }
                              onClick={() => handleRejectProposal(msg.id)}
                              className="h-10 rounded-xl border-destructive/40 text-xs text-destructive hover:bg-destructive/10"
                            >
                              <XCircle className="ml-1.5 size-4" />
                              رفض وإلغاء
                            </Button>
                          </div>
                        )}

                        {msg.proposalStatus === "approved" &&
                          msg.appliedSnapshotId && (
                            <div className="space-y-2.5 pt-1">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="text-xs font-bold text-emerald-500">
                                  ✓ تم تطبيق الخطة وتحديث المتجر بنجاح!
                                </span>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  disabled={
                                    rollingBackId === msg.appliedSnapshotId
                                  }
                                  onClick={() =>
                                    void handleRollback(msg.appliedSnapshotId!)
                                  }
                                  className="h-8 rounded-lg border-amber-500/50 text-[11px] text-amber-500 hover:bg-amber-500/15"
                                >
                                  <RotateCcw className="ml-1 size-3.5" />
                                  {rollingBackId === msg.appliedSnapshotId
                                    ? "جاري التراجع..."
                                    : "تراجع فوري ↩"}
                                </Button>
                              </div>

                              {/* Phase 3 Post-Execution Order Actions: 1-Tap WhatsApp Confirmation & Invoice Print */}
                              {msg.createdOrders &&
                                msg.createdOrders.length > 0 && (
                                  <div className="space-y-2">
                                    {msg.createdOrders.map((ord) => (
                                      <div
                                        key={ord.orderId}
                                        className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                                      >
                                        <div className="text-xs">
                                          <p className="font-extrabold text-emerald-500">
                                            طلب #{ord.orderId} — {ord.customerName}
                                          </p>
                                          <p className="text-[11px] text-muted-foreground">
                                            الإجمالي: {ord.total} ج.م • تم خصم المخزون تلقائياً
                                          </p>
                                        </div>
                                        <div className="flex flex-wrap items-center gap-1.5">
                                          {ord.whatsappUrl && (
                                            <a
                                              href={ord.whatsappUrl}
                                              target="_blank"
                                              rel="noreferrer"
                                              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-emerald-600 px-3 text-[11px] font-bold text-white hover:bg-emerald-700"
                                            >
                                              <MessageSquare className="size-3.5" />
                                              تأكيد واتساب للعميل
                                            </a>
                                          )}
                                          <Button
                                            type="button"
                                            size="sm"
                                            variant="outline"
                                            onClick={() => {
                                              navigator.clipboard
                                                ?.writeText(ord.whatsappMessage)
                                                .catch(() => {});
                                              toast.success(
                                                "تم نسخ رسالة تأكيد الطلب!"
                                              );
                                            }}
                                            className="h-8 rounded-lg text-[11px]"
                                          >
                                            نسخ الرسالة
                                          </Button>
                                          <Button
                                            type="button"
                                            size="sm"
                                            variant="outline"
                                            onClick={() =>
                                              printOrderInvoice({
                                                id: ord.orderId,
                                                status: ord.status,
                                                total: ord.total,
                                                subtotal: ord.subtotal,
                                                shippingCost: ord.shippingCost,
                                                discountAmount:
                                                  ord.discountAmount,
                                                shippingName: ord.customerName,
                                                shippingPhone: ord.customerPhone,
                                                shippingCity: ord.shippingCity,
                                                shippingAddress:
                                                  ord.shippingAddress,
                                                shippingZip: null,
                                                shippingNotes: null,
                                                paymentMethod: ord.paymentMethod,
                                                createdAt: ord.createdAt,
                                                items: ord.items,
                                              })
                                            }
                                            className="h-8 rounded-lg text-[11px] border-primary/35 text-primary"
                                          >
                                            <Printer className="ml-1 size-3.5" />
                                            طباعة فاتورة
                                          </Button>
                                        </div>
                                      </div>
                                    ))}
                                  </div>
                                )}
                            </div>
                          )}
                      </div>
                    )}
                  </div>
                </div>
              ))}

              {isBusy && (
                <div className="flex items-center gap-2.5 rounded-2xl border border-primary/25 bg-primary/8 px-4 py-3 text-xs font-semibold text-primary w-fit">
                  <RefreshCw className="size-4 animate-spin" />
                  <span>جاري تحليل بيانات المتجر وتجهيز الرد...</span>
                </div>
              )}

              <div ref={feedEndRef} />
            </div>

            {/* Active Attachment / Image Edit Context Strip */}
            {(attachedImage || activeEditImage) && (
              <div className="border-t border-border/60 bg-primary/5 px-3.5 py-2 flex flex-wrap items-center gap-2.5 text-xs">
                {attachedImage && (
                  <div className="inline-flex items-center gap-2 rounded-xl border border-primary/40 bg-background/90 px-2.5 py-1">
                    <img
                      src={attachedImage.dataUrl}
                      alt="صورة مرفقة"
                      className="size-8 rounded-lg object-cover"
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
                  <div className="inline-flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1">
                    <img
                      src={activeEditImage.dataUrl}
                      alt="الصورة قيد التعديل"
                      className="size-8 rounded-lg object-cover"
                    />
                    <span className="text-[11px] font-bold text-emerald-500">
                      تعديل نشط على آخر صورة
                    </span>
                    <button
                      type="button"
                      onClick={() => setActiveEditImage(null)}
                      className="text-muted-foreground hover:text-destructive"
                      title="إلغاء ربط التعديل"
                    >
                      <X className="size-3.5" />
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Clean Sticky Bottom Multi-Line Composer */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleSend();
              }}
              className="border-t border-border/70 bg-background/90 p-2.5 sm:p-3.5 flex items-end gap-2"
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
                aria-label="إرفاق صورة"
                title="ارفع صورة (كشف أسعار / منتج / تصميم مرجعي)"
                className="size-10 shrink-0 rounded-xl border-primary/30"
              >
                <ImagePlus className="size-4 text-primary" />
              </Button>

              <Button
                type="button"
                size="icon"
                variant={isListening ? "destructive" : "outline"}
                onClick={toggleVoiceInput}
                aria-label={isListening ? "إيقاف الصوت" : "أمر صوتي"}
                title="تكلّم بالمصري (أمر صوتي)"
                className={cn(
                  "size-10 shrink-0 rounded-xl",
                  isListening && "animate-pulse"
                )}
              >
                {isListening ? (
                  <MicOff className="size-4" />
                ) : (
                  <Mic className="size-4 text-primary" />
                )}
              </Button>

              <textarea
                rows={1}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void handleSend();
                  }
                }}
                placeholder={
                  activeEditImage
                    ? "اكتب تعديلك على الصورة أو أي أمر..."
                    : "اكتب أمرك هنا أو الصق قائمة أسعار..."
                }
                disabled={isBusy}
                className="min-h-10 max-h-32 flex-1 rounded-xl border border-primary/25 bg-card px-3.5 py-2.5 text-sm text-foreground outline-none transition-colors focus:border-primary resize-none"
              />

              <Button
                type="submit"
                disabled={isBusy || !input.trim()}
                className="btn-luxury-gold h-10 shrink-0 rounded-xl px-3.5 sm:px-5 text-xs sm:text-sm font-extrabold"
              >
                <Send className="size-4 sm:ml-1.5" />
                <span className="hidden sm:inline">إرسال</span>
              </Button>
            </form>
          </CardContent>
        </Card>
      )}

      {/* TAB 2: Bulk Price List & Live Margin Simulator */}
      {activeAiTab === "pricing" && (
        <AiPricingWorkspace
          products={liveAdminProducts}
          isBusy={isBusy}
          onSubmitToChat={(prompt, attachment) => {
            void handleSend(prompt, attachment);
          }}
        />
      )}

      {/* TAB 3: Creative 8K Design Studio & Seasonal Campaign Designer */}
      {activeAiTab === "studio" && (
        <AiStudioWorkspace
          products={liveAdminProducts}
          isBusy={isBusy}
          onPublished={invalidateAllStoreCaches}
          onSendCampaignPrompt={(prompt) => {
            void handleSend(prompt);
          }}
        />
      )}

      {/* TAB 4: Execution Audit Timeline & 1-Click Rollback */}
      {activeAiTab === "history" && (
        <AiHistoryWorkspace
          history={history}
          rollingBackId={rollingBackId}
          onRollback={(id) => void handleRollback(id)}
        />
      )}

      {/* Quick Commands Categorized Drawer Sheet (Replaces 10 cluttered inline pills) */}
      <Sheet open={quickCommandsOpen} onOpenChange={setQuickCommandsOpen}>
        <SheetContent
          side="bottom"
          dir="rtl"
          className="rounded-t-3xl border-t border-primary/25 bg-card px-4 pt-5 pb-[calc(env(safe-area-inset-bottom,0px)+1.25rem)] max-h-[82vh] overflow-y-auto"
        >
          <SheetHeader className="text-right pb-3 border-b border-border/60">
            <SheetTitle className="gold-text font-serif text-lg font-extrabold flex items-center gap-2">
              <Zap className="size-5 text-primary" />
              أوامر تنفيذية سريعة بضغطة واحدة
            </SheetTitle>
            <SheetDescription className="text-xs">
              اختر الأمر الجاهز وسيقوم مساعد A2Z بتحليله وتجهيز خطة آمنة للمراجعة
            </SheetDescription>
          </SheetHeader>

          <div className="space-y-5 pt-4">
            {QUICK_COMMAND_CATEGORIES.map((cat) => {
              const items = QUICK_COMMANDS.filter((c) => c.category === cat.id);
              return (
                <div key={cat.id} className="space-y-2">
                  <p className="text-[11px] font-bold text-muted-foreground px-1">
                    {cat.label}
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {items.map((cmd) => (
                      <button
                        key={cmd.label}
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleQuickCommandClick(cmd)}
                        className="flex items-start gap-3 rounded-2xl border border-border/80 bg-background/70 p-3 text-right hover:border-primary/45 hover:bg-primary/8 transition-all disabled:opacity-50"
                      >
                        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/12 text-primary">
                          {cmd.icon === "briefing" && (
                            <TrendingUp className="size-4" />
                          )}
                          {cmd.icon === "stock" && (
                            <Package className="size-4 text-emerald-500" />
                          )}
                          {cmd.icon === "design" && (
                            <Palette className="size-4 text-sky-500" />
                          )}
                          {cmd.icon === "orders" && (
                            <ClipboardCheck className="size-4 text-emerald-500" />
                          )}
                          {cmd.icon === "reviews" && (
                            <MessageSquare className="size-4 text-amber-500" />
                          )}
                          {cmd.icon === "marketing" && (
                            <Sparkles className="size-4 text-fuchsia-400" />
                          )}
                          {cmd.icon === "bf" && (
                            <Flame className="size-4 text-red-400" />
                          )}
                          {cmd.icon === "bundle" && (
                            <Wand2 className="size-4 text-amber-400" />
                          )}
                          {cmd.icon === "price" && (
                            <FileSpreadsheet className="size-4 text-primary" />
                          )}
                          {cmd.icon === "reset" && (
                            <RotateCcw className="size-4 text-muted-foreground" />
                          )}
                        </span>
                        <div className="min-w-0">
                          <p className="text-xs sm:text-sm font-bold leading-snug">
                            {cmd.label}
                          </p>
                          <p className="text-[11px] text-muted-foreground mt-0.5 line-clamp-2">
                            {cmd.description}
                          </p>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}
