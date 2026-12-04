import { useState, useEffect, useMemo, useRef } from "react";
import {
  BookOpen,
  Bot,
  Calculator,
  CheckCircle2,
  Coins,
  Download,
  Edit3,
  History,
  Loader2,
  Minus,
  Package,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  ShieldCheck,
  ShoppingCart,
  Sparkles,
  Trash2,
  TrendingDown,
  TrendingUp,
  Undo2,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  applyAdjustPurchasedQty,
  applySellItem,
  applyUnsellItem,
  computePersonalLedgerSummary,
  createEmptyPersonalLedger,
  createInitialUserPersonalLedger,
  makeLedgerId,
  normalizeLedgerText,
  type PersonalLedgerItem,
  type PersonalLedgerState,
  type PersonalLedgerTxnType,
} from "@shared/personalLedger";

type SubView = "items" | "chat" | "history";
type ItemFilter = "all" | "available" | "sold_out";
type ItemSort = "default" | "highest_profit" | "most_remaining";

const LEDGER_CATEGORIES = ["مكملات", "كرياتين", "إكسسوارات", "فيتامينات", "أخرى"];

const QUICK_CHAT_PROMPTS = [
  "لو بعت كل البضاعة هبيع بكام وهكسب كام؟",
  "إيه أكتر صنف بيكسبني؟",
  "بعت 1 دوريان 60",
  "بعت 2 كرياتين ماخ و 1 شيكر",
  "بعت شنطة جيم ب 800",
  "صرفت 150 شحن",
];

function fmtEgp(n: number): string {
  const safe = Number.isFinite(n) ? Math.round(n) : 0;
  return `${safe.toLocaleString("en-US")} ج.م`;
}

function fmtSignedEgp(n: number): string {
  const safe = Number.isFinite(n) ? Math.round(n) : 0;
  const prefix = safe > 0 ? "+" : "";
  return `${prefix}${safe.toLocaleString("en-US")} ج.م`;
}

function fmtShortDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString("ar-EG", {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

export function AdminPersonalLedgerTab() {
  const { data, isLoading, refetch } = trpc.admin.getPersonalLedger.useQuery(undefined, {
    refetchOnWindowFocus: false,
  });

  const [ledger, setLedger] = useState<PersonalLedgerState | null>(null);
  const [subView, setSubView] = useState<SubView>("items");
  const [searchQuery, setSearchQuery] = useState("");
  const [filterMode, setFilterMode] = useState<ItemFilter>("all");
  const [sortMode, setSortMode] = useState<ItemSort>("default");

  // Edit / Add item dialog
  const [itemDialogOpen, setItemDialogOpen] = useState(false);
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [itemForm, setItemForm] = useState({
    name: "",
    category: "مكملات",
    qtyPurchased: "1",
    buyPrice: "",
    sellPrice: "",
    qtySold: "0",
    notes: "",
  });

  // Custom sale dialog
  const [customSaleItem, setCustomSaleItem] = useState<PersonalLedgerItem | null>(null);
  const [customSaleQty, setCustomSaleQty] = useState("1");
  const [customSalePrice, setCustomSalePrice] = useState("");
  const [customSaleNote, setCustomSaleNote] = useState("");

  // Capital / Expense dialog
  const [financeDialogOpen, setFinanceDialogOpen] = useState(false);
  const [financeMode, setFinanceMode] = useState<"set_capital" | "capital_add" | "capital_withdraw" | "expense">("set_capital");
  const [financeAmount, setFinanceAmount] = useState("");
  const [financeTitle, setFinanceTitle] = useState("");

  // Chat state
  const [chatInput, setChatInput] = useState("");
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  // Sync query data into local state on first load or when updated externally
  useEffect(() => {
    if (data?.state && !ledger) {
      setLedger(data.state);
    }
  }, [data, ledger]);

  const saveMutation = trpc.admin.savePersonalLedger.useMutation({
    onError: (err) => {
      toast.error(err.message || "تعذر حفظ التعديل — جرب تاني");
    },
  });

  const chatMutation = trpc.admin.personalLedgerChat.useMutation({
    onSuccess: (res) => {
      setLedger(res.state);
      if (res.appliedSummary.length > 0) {
        toast.success(`تم تنفيذ ${res.appliedSummary.length} عملية في الدفتر الشخصي`);
      }
      setTimeout(() => {
        chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
      }, 60);
    },
    onError: (err) => {
      toast.error(err.message || "تعذر التواصل مع مساعد الدفتر");
    },
  });

  const commitLedger = (next: PersonalLedgerState, successMsg?: string) => {
    setLedger(next);
    saveMutation.mutate({ state: next as unknown as Record<string, unknown> });
    if (successMsg) toast.success(successMsg);
  };

  const summary = useMemo(() => {
    if (!ledger) return null;
    return computePersonalLedgerSummary(ledger);
  }, [ledger]);

  const visibleItems = useMemo(() => {
    if (!ledger) return [];
    const q = normalizeLedgerText(searchQuery);
    let list = ledger.items.filter((it) => {
      const remaining = Math.max(0, it.qtyPurchased - it.qtySold);
      if (filterMode === "available" && remaining <= 0) return false;
      if (filterMode === "sold_out" && remaining > 0) return false;
      if (q) {
        const haystack = normalizeLedgerText(`${it.name} ${it.category} ${it.notes ?? ""}`);
        if (!haystack.includes(q)) return false;
      }
      return true;
    });

    if (sortMode === "highest_profit") {
      list = [...list].sort(
        (a, b) => (b.sellPrice - b.buyPrice) * b.qtyPurchased - (a.sellPrice - a.buyPrice) * a.qtyPurchased
      );
    } else if (sortMode === "most_remaining") {
      list = [...list].sort(
        (a, b) => Math.max(0, b.qtyPurchased - b.qtySold) - Math.max(0, a.qtyPurchased - a.qtySold)
      );
    }
    return list;
  }, [ledger, searchQuery, filterMode, sortMode]);

  // Quick 1-tap actions
  const handleQuickSell = (item: PersonalLedgerItem) => {
    if (!ledger) return;
    const res = applySellItem(ledger, item.id, 1);
    if (res.soldQty <= 0) {
      toast.info(`«${item.name}» تم بيعه بالكامل بالفعل`);
      return;
    }
    commitLedger(res.state, `تم بيع 1 × ${item.name} (+${fmtEgp(res.revenueAdded)})`);
  };

  const handleQuickUnsell = (item: PersonalLedgerItem) => {
    if (!ledger) return;
    const res = applyUnsellItem(ledger, item.id, 1);
    if (res.undoneQty <= 0) return;
    commitLedger(res.state, `تم التراجع عن بيع 1 × ${item.name}`);
  };

  const handleAdjustPurchased = (item: PersonalLedgerItem, delta: number) => {
    if (!ledger) return;
    if (delta < 0 && item.qtyPurchased <= item.qtySold) {
      toast.error("لا يمكن تقليل الكمية المشتراة عن الكمية المباعة بالفعل");
      return;
    }
    const next = applyAdjustPurchasedQty(ledger, item.id, delta);
    commitLedger(next);
  };

  const openAddItemDialog = () => {
    setEditingItemId(null);
    setItemForm({
      name: "",
      category: "مكملات",
      qtyPurchased: "1",
      buyPrice: "",
      sellPrice: "",
      qtySold: "0",
      notes: "",
    });
    setItemDialogOpen(true);
  };

  const openEditItemDialog = (item: PersonalLedgerItem) => {
    setEditingItemId(item.id);
    setItemForm({
      name: item.name,
      category: item.category || "مكملات",
      qtyPurchased: String(item.qtyPurchased),
      buyPrice: String(item.buyPrice),
      sellPrice: String(item.sellPrice),
      qtySold: String(item.qtySold),
      notes: item.notes ?? "",
    });
    setItemDialogOpen(true);
  };

  const handleSaveItemForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!ledger) return;
    const name = itemForm.name.trim();
    const qtyPurchased = Math.max(0, Math.round(Number(itemForm.qtyPurchased) || 0));
    const buyPrice = Math.max(0, Number(itemForm.buyPrice) || 0);
    const sellPrice = Math.max(0, Number(itemForm.sellPrice) || 0);
    const qtySold = Math.min(qtyPurchased, Math.max(0, Math.round(Number(itemForm.qtySold) || 0)));

    if (!name) {
      toast.error("اكتب اسم الصنف");
      return;
    }

    const nowIso = new Date().toISOString();

    if (editingItemId) {
      const nextItems = ledger.items.map((it) => {
        if (it.id !== editingItemId) return it;
        const nextActualRevenue =
          qtySold !== it.qtySold ? qtySold * sellPrice : it.actualRevenue;
        return {
          ...it,
          name,
          category: itemForm.category,
          qtyPurchased,
          buyPrice,
          sellPrice,
          qtySold,
          actualRevenue: nextActualRevenue,
          notes: itemForm.notes.trim() || undefined,
          updatedAt: nowIso,
        };
      });
      commitLedger({ ...ledger, items: nextItems, updatedAt: nowIso }, `تم تعديل «${name}»`);
    } else {
      const newItem: PersonalLedgerItem = {
        id: makeLedgerId("item"),
        name,
        category: itemForm.category,
        qtyPurchased: Math.max(1, qtyPurchased),
        buyPrice,
        sellPrice,
        qtySold,
        actualRevenue: qtySold * sellPrice,
        notes: itemForm.notes.trim() || undefined,
        updatedAt: nowIso,
      };
      const tx = {
        id: makeLedgerId("purch"),
        type: "purchase" as PersonalLedgerTxnType,
        itemId: newItem.id,
        title: `إضافة شراء: ${newItem.qtyPurchased} × ${name}`,
        qty: newItem.qtyPurchased,
        unitPrice: buyPrice,
        amount: newItem.qtyPurchased * buyPrice,
        createdAt: nowIso,
      };
      commitLedger(
        {
          ...ledger,
          items: [newItem, ...ledger.items],
          transactions: [tx, ...ledger.transactions].slice(0, 500),
          updatedAt: nowIso,
        },
        `تمت إضافة «${name}» للدفتر الشخصي`
      );
    }

    setItemDialogOpen(false);
  };

  const handleDeleteItem = (item: PersonalLedgerItem) => {
    if (!ledger) return;
    if (!window.confirm(`هل تريد حذف «${item.name}» من دفترك الشخصي؟`)) return;
    commitLedger(
      {
        ...ledger,
        items: ledger.items.filter((it) => it.id !== item.id),
        updatedAt: new Date().toISOString(),
      },
      `تم حذف «${item.name}»`
    );
  };

  const openCustomSale = (item: PersonalLedgerItem) => {
    setCustomSaleItem(item);
    setCustomSaleQty("1");
    setCustomSalePrice(String(item.sellPrice));
    setCustomSaleNote("");
  };

  const handleConfirmCustomSale = (e: React.FormEvent) => {
    e.preventDefault();
    if (!ledger || !customSaleItem) return;
    const qty = Math.max(1, Math.round(Number(customSaleQty) || 1));
    const unitPrice = Math.max(0, Number(customSalePrice) || 0);
    const res = applySellItem(ledger, customSaleItem.id, qty, unitPrice, customSaleNote.trim() || undefined);
    if (res.soldQty <= 0) {
      toast.error("الكمية المتبقية صفر");
      return;
    }
    commitLedger(
      res.state,
      `تم تسجيل بيع ${res.soldQty} × ${customSaleItem.name} بسعر ${fmtEgp(unitPrice)} (الإجمالي ${fmtEgp(res.revenueAdded)})`
    );
    setCustomSaleItem(null);
  };

  const openFinanceModal = (mode: "set_capital" | "capital_add" | "capital_withdraw" | "expense") => {
    setFinanceMode(mode);
    setFinanceAmount(mode === "set_capital" && ledger ? String(ledger.startingCapital) : "");
    setFinanceTitle("");
    setFinanceDialogOpen(true);
  };

  const handleConfirmFinance = (e: React.FormEvent) => {
    e.preventDefault();
    if (!ledger) return;
    const amount = Math.max(0, Number(financeAmount) || 0);
    const nowIso = new Date().toISOString();

    if (financeMode === "set_capital") {
      commitLedger(
        { ...ledger, startingCapital: amount, updatedAt: nowIso },
        `تم تحديث رأس المال الأولي إلى ${fmtEgp(amount)}`
      );
    } else {
      if (amount <= 0) {
        toast.error("أدخل مبلغاً أكبر من صفر");
        return;
      }
      const defaultTitle =
        financeMode === "expense"
          ? "مصروف إضافي"
          : financeMode === "capital_add"
            ? "زيادة رأس المال"
            : "سحب شخصي";
      const tx = {
        id: makeLedgerId(financeMode === "expense" ? "exp" : "cap"),
        type: financeMode as PersonalLedgerTxnType,
        title: financeTitle.trim() || defaultTitle,
        amount,
        createdAt: nowIso,
      };
      commitLedger(
        {
          ...ledger,
          transactions: [tx, ...ledger.transactions].slice(0, 500),
          updatedAt: nowIso,
        },
        `تم تسجيل ${tx.title} (${fmtEgp(amount)})`
      );
    }
    setFinanceDialogOpen(false);
  };

  const handleDeleteTransaction = (txId: string) => {
    if (!ledger) return;
    commitLedger(
      {
        ...ledger,
        transactions: ledger.transactions.filter((t) => t.id !== txId),
        updatedAt: new Date().toISOString(),
      },
      "تم حذف الحركة من السجل"
    );
  };

  const handleRestoreInitialSeed = () => {
    if (!window.confirm("إعادة تحميل قائمة الـ 10,000 ج.م والـ 17 صنف الأصلية؟ (سيتم استبدال البيانات الحالية في الدفتر الشخصي فقط)")) {
      return;
    }
    commitLedger(createInitialUserPersonalLedger(), "تمت إعادة تحميل جرد الـ 10,000 ج.م بنجاح");
  };

  const handleResetEmpty = () => {
    if (!window.confirm("هل تريد تصفير الدفتر الشخصي بالكامل؟")) return;
    commitLedger(createEmptyPersonalLedger(ledger?.startingCapital ?? 10000), "تم تصفير الدفتر الشخصي");
  };

  const handleExportCsv = () => {
    if (!ledger || !summary) return;
    const headers = [
      "الصنف",
      "التصنيف",
      "الكمية المشتراة",
      "سعر الشراء",
      "إجمالي الشراء",
      "سعر البيع",
      "ربح القطعة",
      "المباع",
      "المتبقي",
      "المحصل الفعلي",
      "البيع المتوقع للمتبقي",
    ];
    const rows = ledger.items.map((it) => {
      const rem = Math.max(0, it.qtyPurchased - it.qtySold);
      return [
        `"${it.name.replace(/"/g, '""')}"`,
        `"${it.category}"`,
        it.qtyPurchased,
        it.buyPrice,
        it.qtyPurchased * it.buyPrice,
        it.sellPrice,
        it.sellPrice - it.buyPrice,
        it.qtySold,
        rem,
        it.actualRevenue,
        rem * it.sellPrice,
      ].join(",");
    });
    const footer = [
      "",
      `"رأس المال الفعلي",${summary.effectiveCapital}`,
      `"إجمالي المشتريات",${summary.totalPurchaseCost}`,
      `"المتبقي من رأس المال بعد الشراء",${summary.capitalRemainingAfterPurchases}`,
      `"المبيعات المحصلة",${summary.collectedSalesRevenue}`,
      `"الكاش في اليد الآن",${summary.cashOnHand}`,
      `"إجمالي البيع لو بعت الكل",${summary.totalRevenueIfAllSold}`,
      `"صافي الربح لو بعت الكل",${summary.totalNetProfitIfAllSold}`,
    ];
    const csv = `\uFEFF${headers.join(",")}\n${rows.join("\n")}\n${footer.join("\n")}`;
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `a2z-personal-ledger-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("تم تصدير الدفتر الشخصي بصيغة Excel/CSV");
  };

  const handleSendChat = (overrideText?: string) => {
    const text = (overrideText ?? chatInput).trim();
    if (!text || chatMutation.isPending) return;
    setChatInput("");
    chatMutation.mutate({ message: text });
  };

  if (isLoading || !ledger || !summary) {
    return (
      <div className="flex min-h-[360px] flex-col items-center justify-center gap-3 rounded-2xl border border-border/60 bg-card/60 p-8">
        <Loader2 className="size-7 animate-spin text-primary" />
        <p className="text-sm text-muted-foreground">جاري تحميل الدفتر الشخصي المنفصل...</p>
      </div>
    );
  }

  return (
    <div className="space-y-5" dir="rtl">
      {/* Top Isolation Header & Quick Controls */}
      <div className="flex flex-col gap-3 rounded-2xl border border-primary/25 bg-gradient-to-l from-primary/10 via-card/90 to-card/70 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex size-9 items-center justify-center rounded-xl bg-primary/15 text-primary border border-primary/30">
              <BookOpen className="size-5" />
            </div>
            <h2 className="text-lg font-extrabold tracking-tight">الدفتر الشخصي ورأس المال</h2>
            <Badge className="border-emerald-500/35 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 text-[11px] gap-1">
              <ShieldCheck className="size-3" />
              منفصل 100% عن المتجر
            </Badge>
            {saveMutation.isPending ? (
              <span className="inline-flex items-center gap-1 text-[11px] text-amber-500">
                <Loader2 className="size-3 animate-spin" /> جاري الحفظ...
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                <CheckCircle2 className="size-3 text-emerald-500" /> محفوظ تلقائياً
              </span>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            تابع رأس مالك وبضاعتك الشخصية ومبيعاتك اليومية بالأزرار السريعة أو الشات الذكي بدون أي تأثير على منتجات أو طلبات الموقع.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" onClick={openAddItemDialog} className="btn-luxury-gold h-9 gap-1.5 text-xs">
            <Plus className="size-3.5" />
            إضافة صنف
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => openFinanceModal("expense")}
            className="h-9 gap-1.5 text-xs border-border/70"
          >
            <Coins className="size-3.5 text-amber-500" />
            مصروف / رأس مال
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={handleExportCsv}
            className="h-9 gap-1.5 text-xs border-border/70"
          >
            <Download className="size-3.5" />
            Excel
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => refetch().then((r) => r.data?.state && setLedger(r.data.state))}
            className="h-9 w-9 p-0"
            title="تحديث من السيرفر"
          >
            <RefreshCw className="size-3.5" />
          </Button>
        </div>
      </div>

      {/* Live Auto-Calculated KPI Dashboard */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {/* Card 1: Capital & Remaining After Purchases */}
        <div className="rounded-2xl border border-border/70 bg-card/85 p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5">
              <Wallet className="size-4 text-primary" />
              رأس المال الفعلي
            </span>
            <button
              type="button"
              onClick={() => openFinanceModal("set_capital")}
              className="inline-flex items-center gap-1 rounded-lg border border-primary/25 bg-primary/10 px-2 py-0.5 text-[11px] font-semibold text-primary hover:bg-primary/20"
            >
              <Pencil className="size-3" /> تعديل
            </button>
          </div>
          <div className="text-2xl font-black tracking-tight tabular-nums">
            {fmtEgp(summary.effectiveCapital)}
          </div>
          <div className="flex items-center justify-between text-xs border-t border-border/50 pt-2">
            <span className="text-muted-foreground">المتبقي بعد الشراء:</span>
            <span
              className={`font-bold tabular-nums ${
                summary.capitalRemainingAfterPurchases < 0
                  ? "text-rose-500"
                  : "text-emerald-600 dark:text-emerald-400"
              }`}
            >
              {fmtSignedEgp(summary.capitalRemainingAfterPurchases)}
            </span>
          </div>
          {summary.capitalRemainingAfterPurchases < 0 && (
            <p className="text-[11px] text-rose-500/90 leading-snug">
              إجمالي الشراء أعلى من رأس المال بـ {fmtEgp(Math.abs(summary.capitalRemainingAfterPurchases))}
            </p>
          )}
        </div>

        {/* Card 2: Total Purchases & Remaining Stock */}
        <div className="rounded-2xl border border-border/70 bg-card/85 p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5">
              <Package className="size-4 text-sky-500" />
              إجمالي الشراء والبضاعة
            </span>
            <Badge variant="outline" className="text-[11px] font-mono">
              {summary.itemCount} صنف • {summary.totalPurchasedUnits} قطعة
            </Badge>
          </div>
          <div className="text-2xl font-black tracking-tight tabular-nums">
            {fmtEgp(summary.totalPurchaseCost)}
          </div>
          <div className="flex items-center justify-between text-xs border-t border-border/50 pt-2">
            <span className="text-muted-foreground">المتبقي في يدك:</span>
            <span className="font-bold tabular-nums text-sky-500">
              {summary.totalRemainingUnits} قطعة ({fmtEgp(summary.remainingStockCost)} تكلفة)
            </span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
            <div
              className="h-full rounded-full bg-gradient-to-l from-emerald-500 to-primary transition-all duration-300"
              style={{ width: `${Math.min(100, summary.sellThroughPct)}%` }}
            />
          </div>
        </div>

        {/* Card 3: Collected Sales & Cash on Hand Right Now */}
        <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/5 p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
              <ShoppingCart className="size-4" />
              الكاش في إيدك الآن
            </span>
            <Badge className="bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30 text-[11px]">
              مباع {summary.totalSoldUnits} / {summary.totalPurchasedUnits}
            </Badge>
          </div>
          <div
            className={`text-2xl font-black tracking-tight tabular-nums ${
              summary.cashOnHand < 0 ? "text-rose-500" : "text-emerald-600 dark:text-emerald-400"
            }`}
          >
            {fmtEgp(summary.cashOnHand)}
          </div>
          <div className="grid grid-cols-2 gap-2 border-t border-emerald-500/20 pt-2 text-xs">
            <div>
              <div className="text-[11px] text-muted-foreground">المبيعات المحصّلة</div>
              <div className="font-bold tabular-nums">{fmtEgp(summary.collectedSalesRevenue)}</div>
            </div>
            <div>
              <div className="text-[11px] text-muted-foreground">صافي الربح المحقق</div>
              <div
                className={`font-bold tabular-nums ${
                  summary.realizedNetProfit >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-500"
                }`}
              >
                {fmtSignedEgp(summary.realizedNetProfit)}
              </div>
            </div>
          </div>
        </div>

        {/* Card 4: If Everything Is Sold (Gold Highlight) */}
        <div className="rounded-2xl border border-primary/40 bg-gradient-to-br from-primary/15 via-card to-card p-4 space-y-2.5 shadow-[0_0_24px_rgba(242,202,80,0.08)]">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-primary flex items-center gap-1.5">
              <TrendingUp className="size-4" />
              لو بعت كل البضاعة
            </span>
            <Badge className="bg-primary/20 text-primary border-primary/35 text-[11px] font-bold">
              عائد +{summary.expectedRoiPct}%
            </Badge>
          </div>
          <div className="text-2xl font-black tracking-tight gold-text tabular-nums">
            {fmtEgp(summary.totalRevenueIfAllSold)}
          </div>
          <div className="grid grid-cols-2 gap-2 border-t border-primary/20 pt-2 text-xs">
            <div>
              <div className="text-[11px] text-muted-foreground">صافي الربح الكلي</div>
              <div className="font-extrabold text-emerald-600 dark:text-emerald-400 tabular-nums">
                {fmtSignedEgp(summary.totalNetProfitIfAllSold)}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-muted-foreground">الكاش بعد بيع الكل</div>
              <div className="font-extrabold text-primary tabular-nums">
                {fmtEgp(summary.totalCashIfAllSold)}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Segmented Sub-Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border/60 bg-card/70 p-1.5">
        <div className="flex flex-1 flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSubView("items")}
            className={`flex-1 sm:flex-none inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold transition-all ${
              subView === "items"
                ? "bg-primary text-primary-foreground shadow-sm"
                : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
            }`}
          >
            <Calculator className="size-4" />
            البضاعة والأزرار ({ledger.items.length})
          </button>
          <button
            type="button"
            onClick={() => setSubView("chat")}
            className={`flex-1 sm:flex-none inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold transition-all ${
              subView === "chat"
                ? "bg-primary text-primary-foreground shadow-sm"
                : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
            }`}
          >
            <Sparkles className="size-4" />
            الشات الذكي للدفتر
          </button>
          <button
            type="button"
            onClick={() => setSubView("history")}
            className={`flex-1 sm:flex-none inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold transition-all ${
              subView === "history"
                ? "bg-primary text-primary-foreground shadow-sm"
                : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
            }`}
          >
            <History className="size-4" />
            السجل والمصاريف ({ledger.transactions.length})
          </button>
        </div>

        <div className="hidden sm:flex items-center gap-1.5 px-2 text-[11px] text-muted-foreground">
          <span>بيع متوقع للمتبقي:</span>
          <strong className="text-foreground tabular-nums">{fmtEgp(summary.remainingExpectedRevenue)}</strong>
          <span>•</span>
          <span>ربح المتبقي:</span>
          <strong className="text-emerald-500 tabular-nums">+{fmtEgp(summary.remainingExpectedProfit)}</strong>
        </div>
      </div>

      {/* ==================== VIEW 1: ITEMS & INSTANT BUTTONS ==================== */}
      {subView === "items" && (
        <div className="space-y-4">
          {/* Search & Filter Bar */}
          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative flex-1 max-w-md">
              <Search className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="ابحث باسم الصنف (دوريان، كرياتين، شداد، شيكر...)"
                className="h-10 w-full rounded-xl border border-border/70 bg-background/80 pr-9 pl-3 text-sm focus:border-primary focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  { id: "all", label: "الكل" },
                  { id: "available", label: "متاح للبيع" },
                  { id: "sold_out", label: "مباع بالكامل" },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setFilterMode(f.id)}
                  className={`rounded-xl px-3 py-1.5 text-xs font-semibold border transition-colors ${
                    filterMode === f.id
                      ? "border-primary/50 bg-primary/15 text-primary"
                      : "border-border/60 bg-card/60 text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {f.label}
                </button>
              ))}

              <select
                value={sortMode}
                onChange={(e) => setSortMode(e.target.value as ItemSort)}
                className="h-8 rounded-xl border border-border/60 bg-card/80 px-2.5 text-xs text-foreground focus:border-primary focus:outline-none"
              >
                <option value="default">الترتيب الأصلي</option>
                <option value="highest_profit">الأعلى ربحاً</option>
                <option value="most_remaining">الأكثر متبقي</option>
              </select>
            </div>
          </div>

          {/* Items Grid */}
          {visibleItems.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border/70 bg-card/50 p-10 text-center space-y-3">
              <Package className="mx-auto size-10 text-muted-foreground/50" />
              <p className="text-sm font-semibold">لا توجد أصناف مطابقة</p>
              <div className="flex flex-wrap justify-center gap-2">
                <Button size="sm" onClick={openAddItemDialog} className="btn-luxury-gold gap-1.5 text-xs">
                  <Plus className="size-3.5" /> إضافة صنف جديد
                </Button>
                {ledger.items.length === 0 && (
                  <Button size="sm" variant="outline" onClick={handleRestoreInitialSeed} className="gap-1.5 text-xs">
                    <RotateCcw className="size-3.5" /> استرجاع جرد الـ 10,000 ج.م
                  </Button>
                )}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {visibleItems.map((item) => {
                const remaining = Math.max(0, item.qtyPurchased - item.qtySold);
                const unitProfit = item.sellPrice - item.buyPrice;
                const marginPct = item.buyPrice > 0 ? Math.round((unitProfit / item.buyPrice) * 100) : 0;
                const totalBuy = item.qtyPurchased * item.buyPrice;
                const expectedRemainingRev = remaining * item.sellPrice;
                const soldPct = item.qtyPurchased > 0 ? Math.round((item.qtySold / item.qtyPurchased) * 100) : 0;
                const isSoldOut = remaining === 0 && item.qtyPurchased > 0;

                return (
                  <div
                    key={item.id}
                    className={`rounded-2xl border p-4 transition-all space-y-3 ${
                      isSoldOut
                        ? "border-emerald-500/35 bg-emerald-500/5"
                        : "border-border/70 bg-card/85 hover:border-primary/35"
                    }`}
                  >
                    {/* Header Row */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <h3 className="font-bold text-sm sm:text-base truncate">{item.name}</h3>
                          <Badge variant="outline" className="text-[10px] px-1.5 py-0">
                            {item.category}
                          </Badge>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                          <span>
                            شراء: <strong className="text-foreground tabular-nums">{fmtEgp(item.buyPrice)}</strong>
                          </span>
                          <span>
                            بيع: <strong className="text-primary tabular-nums">{fmtEgp(item.sellPrice)}</strong>
                          </span>
                          <span className="text-emerald-600 dark:text-emerald-400 font-semibold tabular-nums">
                            ربح القطعة: {fmtSignedEgp(unitProfit)} ({marginPct}%)
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => openEditItemDialog(item)}
                          className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                          title="تعديل الصنف"
                        >
                          <Edit3 className="size-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteItem(item)}
                          className="rounded-lg p-1.5 text-muted-foreground hover:bg-rose-500/15 hover:text-rose-500"
                          title="حذف الصنف"
                        >
                          <Trash2 className="size-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Stock Progress & Mini Totals */}
                    <div className="space-y-1.5 rounded-xl bg-background/60 p-2.5 border border-border/50">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold">
                          {isSoldOut ? (
                            <span className="text-emerald-600 dark:text-emerald-400">✓ تم البيع بالكامل</span>
                          ) : (
                            <>
                              المتبقي:{" "}
                              <strong className="text-primary text-sm tabular-nums">{remaining}</strong>{" "}
                              <span className="text-muted-foreground">من {item.qtyPurchased}</span>
                            </>
                          )}
                        </span>
                        <span className="text-[11px] text-muted-foreground tabular-nums">
                          مباع: <strong className="text-foreground">{item.qtySold}</strong> • محصّل:{" "}
                          <strong className="text-emerald-600 dark:text-emerald-400">{fmtEgp(item.actualRevenue)}</strong>
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                        <div
                          className="h-full rounded-full bg-emerald-500 transition-all duration-300"
                          style={{ width: `${soldPct}%` }}
                        />
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-muted-foreground tabular-nums">
                        <span>إجمالي الشراء: {fmtEgp(totalBuy)}</span>
                        <span>بيع المتبقي: {fmtEgp(expectedRemainingRev)}</span>
                      </div>
                    </div>

                    {/* Interactive Instant Action Buttons */}
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        size="sm"
                        disabled={remaining <= 0}
                        onClick={() => handleQuickSell(item)}
                        className="flex-1 min-w-[140px] h-9 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs gap-1.5 disabled:opacity-45"
                      >
                        <ShoppingCart className="size-3.5" />
                        {remaining > 0 ? `بيع قطعة (+${fmtEgp(item.sellPrice)})` : "مباع بالكامل ✓"}
                      </Button>

                      {remaining > 0 && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => openCustomSale(item)}
                          className="h-9 text-xs border-primary/35 text-primary hover:bg-primary/10 px-2.5"
                          title="بيع بسعر مخصص أو أكثر من قطعة"
                        >
                          سعر مخصص
                        </Button>
                      )}

                      {item.qtySold > 0 && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => handleQuickUnsell(item)}
                          className="h-9 text-xs border-amber-500/35 text-amber-600 dark:text-amber-400 hover:bg-amber-500/10 gap-1 px-2.5"
                          title="تراجع عن بيع قطعة واحدة"
                        >
                          <Undo2 className="size-3.5" />
                          تراجع
                        </Button>
                      )}
                    </div>

                    {/* Purchased Qty Stepper (- / +) */}
                    <div className="flex items-center justify-between border-t border-border/50 pt-2.5 text-xs">
                      <span className="text-muted-foreground">تعديل كمية الشراء:</span>
                      <div className="inline-flex items-center gap-1.5 rounded-xl border border-border/70 bg-background/70 p-0.5">
                        <button
                          type="button"
                          onClick={() => handleAdjustPurchased(item, -1)}
                          disabled={item.qtyPurchased <= item.qtySold}
                          className="flex size-7 items-center justify-center rounded-lg hover:bg-muted disabled:opacity-35"
                          title="تنقيص الكمية المشتراة"
                        >
                          <Minus className="size-3.5" />
                        </button>
                        <span className="min-w-[28px] text-center font-bold tabular-nums">
                          {item.qtyPurchased}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleAdjustPurchased(item, 1)}
                          className="flex size-7 items-center justify-center rounded-lg hover:bg-muted text-primary"
                          title="زيادة الكمية المشتراة"
                        >
                          <Plus className="size-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Footer Reset / Seed Actions */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border/50 bg-card/50 px-4 py-3 text-xs">
            <span className="text-muted-foreground">
              أدوات الدفتر الشخصي (لا تؤثر نهائياً على المتجر العام):
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="outline" onClick={handleRestoreInitialSeed} className="h-8 gap-1.5 text-xs">
                <RotateCcw className="size-3.5" />
                إعادة تحميل جرد الـ 10,000 ج.م
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={handleResetEmpty}
                className="h-8 gap-1.5 text-xs text-rose-500 hover:bg-rose-500/10 hover:text-rose-500"
              >
                <Trash2 className="size-3.5" />
                تصفير الدفتر
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* ==================== VIEW 2: AI CHAT FOR PERSONAL LEDGER ==================== */}
      {subView === "chat" && (
        <div className="rounded-2xl border border-border/70 bg-card/85 overflow-hidden flex flex-col">
          {/* Quick Live Strip inside Chat */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 bg-background/60 px-4 py-2.5 text-xs">
            <div className="flex flex-wrap items-center gap-3 tabular-nums">
              <span>
                الكاش الآن: <strong className="text-emerald-500">{fmtEgp(summary.cashOnHand)}</strong>
              </span>
              <span>
                المتبقي من رأس المال:{" "}
                <strong className={summary.capitalRemainingAfterPurchases < 0 ? "text-rose-500" : "text-primary"}>
                  {fmtSignedEgp(summary.capitalRemainingAfterPurchases)}
                </strong>
              </span>
              <span>
                بيع الكل: <strong className="text-primary">{fmtEgp(summary.totalRevenueIfAllSold)}</strong>
              </span>
            </div>
            <button
              type="button"
              onClick={() =>
                commitLedger(
                  { ...ledger, chatHistory: ledger.chatHistory.slice(0, 1), updatedAt: new Date().toISOString() },
                  "تم مسح رسائل الشات"
                )
              }
              className="text-[11px] text-muted-foreground hover:text-foreground"
            >
              مسح المحادثة
            </button>
          </div>

          {/* Quick Prompt Chips */}
          <div className="flex gap-1.5 overflow-x-auto border-b border-border/50 bg-muted/20 px-4 py-2.5">
            {QUICK_CHAT_PROMPTS.map((prompt) => (
              <button
                key={prompt}
                type="button"
                disabled={chatMutation.isPending}
                onClick={() => handleSendChat(prompt)}
                className="shrink-0 rounded-full border border-primary/25 bg-primary/10 px-3 py-1 text-[11px] font-semibold text-primary hover:bg-primary/20 disabled:opacity-50"
              >
                {prompt}
              </button>
            ))}
          </div>

          {/* Messages */}
          <div className="max-h-[440px] min-h-[280px] overflow-y-auto p-4 space-y-3">
            {ledger.chatHistory.map((msg) => (
              <div
                key={msg.id}
                className={`flex ${msg.role === "user" ? "justify-start" : "justify-end"}`}
              >
                <div
                  className={`max-w-[90%] sm:max-w-[80%] rounded-2xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap ${
                    msg.role === "user"
                      ? "bg-primary text-primary-foreground rounded-tr-sm"
                      : "bg-muted/60 border border-border/60 text-foreground rounded-tl-sm"
                  }`}
                >
                  <div className="mb-1 flex items-center gap-1.5 text-[10px] opacity-75">
                    {msg.role === "assistant" && <Bot className="size-3 text-primary" />}
                    <span>{msg.role === "user" ? "أنت" : "محاسب الدفتر الشخصي AI"}</span>
                    <span>•</span>
                    <span>{fmtShortDate(msg.createdAt)}</span>
                  </div>
                  <div>{msg.content}</div>
                  {msg.appliedSummary && msg.appliedSummary.length > 0 && (
                    <div className="mt-2.5 space-y-1 border-t border-border/40 pt-2">
                      {msg.appliedSummary.map((line, i) => (
                        <div
                          key={i}
                          className="flex items-center gap-1.5 rounded-lg bg-emerald-500/15 px-2.5 py-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400"
                        >
                          <CheckCircle2 className="size-3.5 shrink-0" />
                          <span>{line}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ))}

            {chatMutation.isPending && (
              <div className="flex justify-end">
                <div className="inline-flex items-center gap-2 rounded-2xl border border-primary/25 bg-primary/10 px-4 py-2.5 text-xs text-primary">
                  <Loader2 className="size-4 animate-spin" />
                  جاري التحليل وتحديث الأرقام...
                </div>
              </div>
            )}
            <div ref={chatEndRef} />
          </div>

          {/* Chat Input */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSendChat();
            }}
            className="flex items-center gap-2 border-t border-border/60 bg-background/80 p-3"
          >
            <input
              type="text"
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              placeholder="قولي مثلاً: بعت 1 دوريان 60 و 2 شيكر — أو: بعت شنطة جيم ب 800 — أو: صرفت 150 شحن..."
              disabled={chatMutation.isPending}
              className="h-11 flex-1 rounded-xl border border-border/70 bg-card px-3.5 text-sm focus:border-primary focus:outline-none"
            />
            <Button
              type="submit"
              disabled={!chatInput.trim() || chatMutation.isPending}
              className="btn-luxury-gold h-11 px-4 gap-1.5"
            >
              {chatMutation.isPending ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Send className="size-4" />
              )}
              إرسال
            </Button>
          </form>
        </div>
      )}

      {/* ==================== VIEW 3: TRANSACTIONS & EXPENSES HISTORY ==================== */}
      {subView === "history" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => openFinanceModal("expense")}
              className="gap-1.5 text-xs border-rose-500/35 text-rose-500 hover:bg-rose-500/10"
            >
              <TrendingDown className="size-3.5" />
              تسجيل مصروف (شحن/إعلانات)
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => openFinanceModal("capital_add")}
              className="gap-1.5 text-xs border-emerald-500/35 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10"
            >
              <Plus className="size-3.5" />
              زيادة رأس المال
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => openFinanceModal("capital_withdraw")}
              className="gap-1.5 text-xs border-amber-500/35 text-amber-600 dark:text-amber-400 hover:bg-amber-500/10"
            >
              <Minus className="size-3.5" />
              سحب شخصي
            </Button>
          </div>

          {ledger.transactions.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border/70 bg-card/50 p-8 text-center text-sm text-muted-foreground">
              لا توجد حركات مسجلة بعد — بمجرد الضغط على «بيع قطعة» أو تسجيل مصروف سيظهر هنا تلقائياً.
            </div>
          ) : (
            <div className="space-y-2">
              {ledger.transactions.map((tx) => {
                const badgeMap: Record<PersonalLedgerTxnType, { label: string; cls: string }> = {
                  sale: { label: "بيع", cls: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30" },
                  purchase: { label: "شراء", cls: "bg-sky-500/15 text-sky-600 dark:text-sky-400 border-sky-500/30" },
                  expense: { label: "مصروف", cls: "bg-rose-500/15 text-rose-500 border-rose-500/30" },
                  capital_add: { label: "زيادة رأس مال", cls: "bg-primary/15 text-primary border-primary/30" },
                  capital_withdraw: { label: "سحب", cls: "bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30" },
                  adjustment: { label: "تعديل", cls: "bg-muted text-muted-foreground border-border" },
                };
                const meta = badgeMap[tx.type];
                return (
                  <div
                    key={tx.id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-border/60 bg-card/80 px-4 py-3"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge className={`text-[10px] ${meta.cls}`}>{meta.label}</Badge>
                        <span className="font-semibold text-sm truncate">{tx.title}</span>
                      </div>
                      <div className="mt-0.5 text-[11px] text-muted-foreground">
                        {fmtShortDate(tx.createdAt)}
                        {tx.note ? ` • ${tx.note}` : ""}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-extrabold text-sm tabular-nums">{fmtEgp(tx.amount)}</span>
                      <button
                        type="button"
                        onClick={() => handleDeleteTransaction(tx.id)}
                        className="rounded-lg p-1.5 text-muted-foreground hover:bg-rose-500/15 hover:text-rose-500"
                        title="حذف من السجل"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ==================== DIALOG: ADD / EDIT ITEM ==================== */}
      <Dialog open={itemDialogOpen} onOpenChange={setItemDialogOpen}>
        <DialogContent className="sm:max-w-md" dir="rtl">
          <DialogHeader>
            <DialogTitle>{editingItemId ? "تعديل الصنف" : "إضافة صنف جديد للدفتر الشخصي"}</DialogTitle>
            <DialogDescription>
              أدخل الكمية وسعر الشراء والبيع للقطعة الواحدة، وسيتم تحديث رأس المال والأرباح فوراً.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveItemForm} className="space-y-3.5">
            <div className="space-y-1">
              <label className="text-xs font-semibold">اسم الصنف</label>
              <input
                type="text"
                required
                value={itemForm.name}
                onChange={(e) => setItemForm((f) => ({ ...f, name: e.target.value }))}
                placeholder="مثال: كرياتين 60 جرعة"
                className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm focus:border-primary focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold">التصنيف</label>
                <select
                  value={itemForm.category}
                  onChange={(e) => setItemForm((f) => ({ ...f, category: e.target.value }))}
                  className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm focus:border-primary focus:outline-none"
                >
                  {LEDGER_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold">الكمية المشتراة</label>
                <input
                  type="number"
                  min={0}
                  required
                  value={itemForm.qtyPurchased}
                  onChange={(e) => setItemForm((f) => ({ ...f, qtyPurchased: e.target.value }))}
                  className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm tabular-nums focus:border-primary focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold">سعر الشراء للواحد (ج.م)</label>
                <input
                  type="number"
                  min={0}
                  step="any"
                  required
                  value={itemForm.buyPrice}
                  onChange={(e) => setItemForm((f) => ({ ...f, buyPrice: e.target.value }))}
                  className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm tabular-nums focus:border-primary focus:outline-none"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold">سعر البيع للواحد (ج.م)</label>
                <input
                  type="number"
                  min={0}
                  step="any"
                  required
                  value={itemForm.sellPrice}
                  onChange={(e) => setItemForm((f) => ({ ...f, sellPrice: e.target.value }))}
                  className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm tabular-nums focus:border-primary focus:outline-none"
                />
              </div>
            </div>

            {editingItemId && (
              <div className="space-y-1">
                <label className="text-xs font-semibold">الكمية المباعة حتى الآن</label>
                <input
                  type="number"
                  min={0}
                  max={Number(itemForm.qtyPurchased) || 0}
                  value={itemForm.qtySold}
                  onChange={(e) => setItemForm((f) => ({ ...f, qtySold: e.target.value }))}
                  className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm tabular-nums focus:border-primary focus:outline-none"
                />
              </div>
            )}

            <div className="space-y-1">
              <label className="text-xs font-semibold">ملاحظات (اختياري)</label>
              <input
                type="text"
                value={itemForm.notes}
                onChange={(e) => setItemForm((f) => ({ ...f, notes: e.target.value }))}
                placeholder="مثال: اسم المورد أو النكهة"
                className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm focus:border-primary focus:outline-none"
              />
            </div>

            <DialogFooter className="gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setItemDialogOpen(false)}>
                إلغاء
              </Button>
              <Button type="submit" className="btn-luxury-gold">
                {editingItemId ? "حفظ التعديلات" : "إضافة الصنف"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* ==================== DIALOG: CUSTOM PRICE SALE ==================== */}
      <Dialog open={Boolean(customSaleItem)} onOpenChange={(o) => !o && setCustomSaleItem(null)}>
        <DialogContent className="sm:max-w-sm" dir="rtl">
          <DialogHeader>
            <DialogTitle>بيع بسعر مخصص</DialogTitle>
            <DialogDescription>
              {customSaleItem
                ? `${customSaleItem.name} — المتبقي ${Math.max(0, customSaleItem.qtyPurchased - customSaleItem.qtySold)} قطعة (السعر الأساسي ${fmtEgp(customSaleItem.sellPrice)})`
                : ""}
            </DialogDescription>
          </DialogHeader>
          {customSaleItem && (
            <form onSubmit={handleConfirmCustomSale} className="space-y-3.5">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-semibold">الكمية المباعة</label>
                  <input
                    type="number"
                    min={1}
                    max={Math.max(1, customSaleItem.qtyPurchased - customSaleItem.qtySold)}
                    value={customSaleQty}
                    onChange={(e) => setCustomSaleQty(e.target.value)}
                    className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm tabular-nums"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold">سعر البيع للواحد (ج.م)</label>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    value={customSalePrice}
                    onChange={(e) => setCustomSalePrice(e.target.value)}
                    className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm tabular-nums"
                  />
                </div>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold">ملاحظة (اختياري)</label>
                <input
                  type="text"
                  value={customSaleNote}
                  onChange={(e) => setCustomSaleNote(e.target.value)}
                  placeholder="مثال: خصم لصاحب الجيم"
                  className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
                />
              </div>
              <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/25 p-3 text-xs flex items-center justify-between">
                <span>الإجمالي المحصّل لهذه البيعة:</span>
                <strong className="text-emerald-600 dark:text-emerald-400 text-sm tabular-nums">
                  {fmtEgp((Number(customSaleQty) || 0) * (Number(customSalePrice) || 0))}
                </strong>
              </div>
              <DialogFooter className="gap-2">
                <Button type="button" variant="outline" onClick={() => setCustomSaleItem(null)}>
                  إلغاء
                </Button>
                <Button type="submit" className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold">
                  تأكيد البيع
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      {/* ==================== DIALOG: CAPITAL / EXPENSE ==================== */}
      <Dialog open={financeDialogOpen} onOpenChange={setFinanceDialogOpen}>
        <DialogContent className="sm:max-w-sm" dir="rtl">
          <DialogHeader>
            <DialogTitle>إدارة رأس المال والمصاريف</DialogTitle>
            <DialogDescription>اختر نوع الحركة وأدخل المبلغ لتحديث الكاش وصافي الربح فوراً.</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleConfirmFinance} className="space-y-3.5">
            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  { id: "set_capital", label: "ضبط رأس المال" },
                  { id: "expense", label: "تسجيل مصروف" },
                  { id: "capital_add", label: "إضافة رأس مال" },
                  { id: "capital_withdraw", label: "سحب شخصي" },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    setFinanceMode(m.id);
                    if (m.id === "set_capital") setFinanceAmount(String(ledger.startingCapital));
                    else setFinanceAmount("");
                  }}
                  className={`rounded-xl border px-2.5 py-2 text-xs font-semibold ${
                    financeMode === m.id
                      ? "border-primary bg-primary/15 text-primary"
                      : "border-border bg-card text-muted-foreground"
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold">المبلغ (ج.م)</label>
              <input
                type="number"
                min={0}
                step="any"
                required
                value={financeAmount}
                onChange={(e) => setFinanceAmount(e.target.value)}
                placeholder="مثال: 10000"
                className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm tabular-nums"
              />
            </div>

            {financeMode !== "set_capital" && (
              <div className="space-y-1">
                <label className="text-xs font-semibold">الوصف / السبب</label>
                <input
                  type="text"
                  value={financeTitle}
                  onChange={(e) => setFinanceTitle(e.target.value)}
                  placeholder={financeMode === "expense" ? "مثال: شحن، إعلانات، أكياس" : "مثال: زيادة من الكاش الشخصي"}
                  className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
                />
              </div>
            )}

            <DialogFooter className="gap-2">
              <Button type="button" variant="outline" onClick={() => setFinanceDialogOpen(false)}>
                إلغاء
              </Button>
              <Button type="submit" className="btn-luxury-gold">
                حفظ
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
