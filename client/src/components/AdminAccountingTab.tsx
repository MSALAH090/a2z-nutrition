import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import {
  Calculator,
  Wallet,
  TrendingUp,
  TrendingDown,
  Package,
  AlertTriangle,
  Plus,
  Trash2,
  Download,
  Search,
  Calendar,
  BarChart3,
  Coins,
  Receipt,
  CheckCircle2,
  RefreshCw,
  RotateCcw,
  History,
  Truck,
  X,
  SlidersHorizontal,
} from "lucide-react";
import { trpc } from "@/lib/trpc";
import { broadcastStorefrontUpdate } from "@/lib/instantNavigation";
import { escapeCsvCell } from "@/lib/orderExports";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatEgp } from "@/components/ProductCard";
import {
  ARABIC_MONTHS,
  computeAccountingAnalytics,
  type AccountingExpenseInput,
  type AccountingOrderInput,
  type AccountingStateInput,
} from "@shared/accountingMath";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

const EXPENSE_CATEGORIES = [
  "إعلانات وتسويق",
  "تغليف ومستلزمات",
  "شحن ومرتجعات",
  "إيجار وتشغيل",
  "رواتب وعمولات",
  "أخرى",
] as const;

const MOVEMENT_REASON_LABELS: Record<
  string,
  { label: string; color: string }
> = {
  order_sale: { label: "بيع طلب", color: "border-blue-500/35 bg-blue-500/12 text-blue-400" },
  order_cancel: { label: "إلغاء طلب (مرتجع)", color: "border-emerald-500/35 bg-emerald-500/12 text-emerald-400" },
  manual_adjust: { label: "جرد / توريد يدوي", color: "border-primary/35 bg-primary/12 text-primary" },
  product_create: { label: "رصيد افتتاحي", color: "border-purple-500/35 bg-purple-500/12 text-purple-400" },
};

export function AdminAccountingTab({ orders }: { orders?: AccountingOrderInput[] }) {
  const utils = trpc.useUtils();
  const { data: products = [], isLoading: productsLoading } = trpc.admin.products.useQuery(undefined, {
    refetchOnWindowFocus: true,
  });
  const { data: savedAccounting, isLoading: accLoading } = trpc.admin.getAccounting.useQuery(undefined, {
    refetchOnWindowFocus: true,
  });
  const { data: storeConfig } = trpc.settings.storeConfig.useQuery(undefined, {
    refetchOnWindowFocus: false,
  });
  const {
    data: movements = [],
    isLoading: movementsLoading,
    refetch: refetchMovements,
  } = trpc.admin.inventoryMovements.useQuery(undefined, {
    refetchOnWindowFocus: false,
  });
  const { data: suppliersList = [], refetch: refetchSuppliers } = trpc.admin.suppliers.useQuery();
  const { data: purchaseInvoices = [], refetch: refetchInvoices } =
    trpc.admin.purchaseInvoices.useQuery();
  const { data: productBatches = [], refetch: refetchBatches } =
    trpc.admin.productBatches.useQuery();

  const [state, setState] = useState<AccountingStateInput>({
    openingCapital: 0,
    inventory: {},
    expenses: [],
    resetAt: null,
  });
  const [deliveredOnly, setDeliveredOnly] = useState(false);
  const [savingCount, setSavingCount] = useState(0);
  const [lastSavedAt, setLastSavedAt] = useState<Date | null>(null);
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);
  const [mobilePeriod, setMobilePeriod] = useState<"daily" | "monthly" | "yearly" | "total">("monthly");
  const [resetDialogOpen, setResetDialogOpen] = useState(false);
  const [resetRecalcCosts, setResetRecalcCosts] = useState(true);
  const [resetClearSuppliers, setResetClearSuppliers] = useState(true);
  const [resetOpeningCash, setResetOpeningCash] = useState("0");

  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [expenseTitle, setExpenseTitle] = useState("");
  const [expenseCategory, setExpenseCategory] = useState<string>(EXPENSE_CATEGORIES[0]);
  const [expenseAmount, setExpenseAmount] = useState("");
  const [expenseDate, setExpenseDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [subView, setSubView] = useState<
    "overview" | "inventory" | "purchases" | "audit" | "ledger" | "expenses"
  >("overview");

  // Suppliers & Purchase Invoice Form State
  const [supplierNameDraft, setSupplierNameDraft] = useState("");
  const [supplierPhoneDraft, setSupplierPhoneDraft] = useState("");
  const [supplierNotesDraft, setSupplierNotesDraft] = useState("");
  const [payDraftBySupplier, setPayDraftBySupplier] = useState<Record<number, string>>({});

  const [invSupplierId, setInvSupplierId] = useState<string>("");
  const [invSupplierCustomName, setInvSupplierCustomName] = useState("");
  const [invNumber, setInvNumber] = useState("");
  const [invDate, setInvDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [invPaidAmount, setInvPaidAmount] = useState("");
  const [invNotes, setInvNotes] = useState("");
  const [invRows, setInvRows] = useState<
    Array<{
      productId: number;
      quantity: number;
      unitCost: number;
      batchNumber: string;
      expiryDate: string;
      flavor: string;
    }>
  >([]);

  // Pending debounce timers so typing auto-saves smoothly without losing any keystroke
  const productTimersRef = useRef<Map<number, number>>(new Map());
  const pendingPatchesRef = useRef<Map<number, { stock?: number; costPrice?: number }>>(new Map());
  const capitalTimerRef = useRef<number | null>(null);
  const latestCapitalRef = useRef<number | null>(null);

  // Sync from server whenever no local writes are in flight
  useEffect(() => {
    if (!savedAccounting) return;
    if (savingCount > 0 || productTimersRef.current.size > 0 || capitalTimerRef.current !== null) {
      return;
    }
    setState({
      openingCapital: savedAccounting.openingCapital ?? 0,
      inventory: savedAccounting.inventory ?? {},
      expenses: (savedAccounting.expenses ?? []) as AccountingExpenseInput[],
      resetAt: savedAccounting.resetAt ?? null,
      capitalBaseline: savedAccounting.capitalBaseline ?? null,
    });
  }, [savedAccounting, savingCount]);

  const syncAfterWrite = useCallback(async () => {
    broadcastStorefrontUpdate();
    await Promise.all([
      utils.admin.getAccounting.invalidate(undefined, { refetchType: "all" }),
      utils.admin.products.invalidate(undefined, { refetchType: "all" }),
      utils.admin.inventoryMovements.invalidate(undefined, { refetchType: "all" }),
      utils.products.all.invalidate(undefined, { refetchType: "all" }),
    ]);
  }, [utils]);

  const updateProductStockMutation = trpc.admin.updateProductStock.useMutation();
  const updateCapitalMutation = trpc.admin.updateOpeningCapital.useMutation();
  const addExpenseMutation = trpc.admin.addExpense.useMutation();
  const deleteExpenseMutation = trpc.admin.deleteExpense.useMutation();
  const resetAccountingMutation = trpc.admin.resetAccounting.useMutation();

  const handleConfirmResetAccounting = async () => {
    // Cancel any pending debounced saves so old edits never overwrite the fresh reset
    productTimersRef.current.forEach((timerId) => window.clearTimeout(timerId));
    productTimersRef.current.clear();
    pendingPatchesRef.current.clear();
    if (capitalTimerRef.current !== null) {
      window.clearTimeout(capitalTimerRef.current);
      capitalTimerRef.current = null;
      latestCapitalRef.current = null;
    }

    const parsedCash = Math.max(0, Math.round(Number(resetOpeningCash) || 0));
    try {
      const res = await resetAccountingMutation.mutateAsync({
        recalculateCostsFromPrices: resetRecalcCosts,
        clearSuppliersLedger: resetClearSuppliers,
        openingCapitalMode: parsedCash > 0 ? "custom" : "zero",
        customOpeningCapital: parsedCash,
      });
      setState({
        openingCapital: res.state.openingCapital ?? 0,
        inventory: res.state.inventory ?? {},
        expenses: (res.state.expenses ?? []) as AccountingExpenseInput[],
        resetAt: res.state.resetAt ?? null,
        capitalBaseline: res.state.capitalBaseline ?? null,
      });
      setLastSavedAt(new Date());
      setResetDialogOpen(false);
      await Promise.all([
        syncAfterWrite(),
        refetchMovements(),
        refetchSuppliers(),
        refetchInvoices(),
        refetchBatches(),
        utils.admin.aiCommanderBriefing.invalidate(undefined, { refetchType: "all" }),
      ]);
      toast.success(
        `تم تصفير الحسابات وإعادة حساب ${res.summary.productsCount} منتج (${res.summary.totalUnits} عبوة) — قيمة المخزون بالتكلفة ${formatEgp(res.summary.totalInventoryCostValue)} والقيمة البيعية ${formatEgp(res.summary.totalInventoryRetailValue)} ✨`
      );
    } catch (err: any) {
      toast.error(err?.message || "تعذر تصفير وإعادة حساب الحسابات");
    }
  };
  const createSupplierMutation = trpc.admin.createSupplier.useMutation({
    onSuccess: () => {
      toast.success("تم إضافة المورد بنجاح");
      setSupplierNameDraft("");
      setSupplierPhoneDraft("");
      setSupplierNotesDraft("");
      void refetchSuppliers();
    },
    onError: (err) => toast.error(err.message || "تعذر إضافة المورد"),
  });
  const recordPaymentMutation = trpc.admin.recordSupplierPayment.useMutation({
    onSuccess: () => {
      toast.success("تم تسجيل الدفعة وتحديث رصيد المورد");
      void refetchSuppliers();
    },
    onError: (err) => toast.error(err.message || "تعذر تسجيل السداد"),
  });
  const createPurchaseMutation = trpc.admin.createPurchaseInvoice.useMutation({
    onSuccess: async (inv) => {
      toast.success(
        `تم حفظ فاتورة الشراء #${inv.invoiceNumber || inv.id}، وتحديث المخزون ومتوسط التكلفة المرجح!`
      );
      setInvNumber("");
      setInvPaidAmount("");
      setInvNotes("");
      setInvRows([]);
      await Promise.all([
        syncAfterWrite(),
        refetchSuppliers(),
        refetchInvoices(),
        refetchBatches(),
      ]);
    },
    onError: (err) => toast.error(err.message || "تعذر تسجيل فاتورة الشراء"),
  });
  const deleteBatchMutation = trpc.admin.deleteProductBatch.useMutation({
    onSuccess: () => {
      toast.success("تم حذف سجل التشغيلة");
      void refetchBatches();
    },
  });

  const commitProductInventory = useCallback(
    async (productId: number, patch: { stock?: number; costPrice?: number; note?: string }) => {
      setSavingCount((c) => c + 1);
      try {
        await updateProductStockMutation.mutateAsync({
          id: productId,
          stock: patch.stock,
          costPrice: patch.costPrice,
          note: patch.note,
        });
        setLastSavedAt(new Date());
        // Optimistically update storefront cache immediately
        if (typeof patch.stock === "number") {
          utils.products.all.setData(undefined, (old) =>
            old ? old.map((p) => (p.id === productId ? { ...p, stock: patch.stock! } : p)) : old
          );
        }
        await syncAfterWrite();
      } catch (err: any) {
        toast.error(err?.message || "تعذر حفظ تعديل المخزون — جرب تاني");
      } finally {
        setSavingCount((c) => Math.max(0, c - 1));
      }
    },
    [updateProductStockMutation, syncAfterWrite, utils.products.all]
  );

  const commitOpeningCapital = useCallback(
    async (value: number) => {
      setSavingCount((c) => c + 1);
      try {
        await updateCapitalMutation.mutateAsync({ openingCapital: value });
        setLastSavedAt(new Date());
        await utils.admin.getAccounting.invalidate(undefined, { refetchType: "all" });
      } catch (err: any) {
        toast.error(err?.message || "تعذر حفظ رأس المال");
      } finally {
        setSavingCount((c) => Math.max(0, c - 1));
      }
    },
    [updateCapitalMutation, utils.admin.getAccounting]
  );

  // Flush any pending debounced saves automatically if admin switches tabs or navigates away!
  useEffect(() => {
    return () => {
      productTimersRef.current.forEach((timerId, productId) => {
        window.clearTimeout(timerId);
        const patch = pendingPatchesRef.current.get(productId);
        if (patch) {
          void updateProductStockMutation.mutateAsync({ id: productId, ...patch }).catch(() => {});
        }
      });
      productTimersRef.current.clear();
      pendingPatchesRef.current.clear();

      if (capitalTimerRef.current !== null) {
        window.clearTimeout(capitalTimerRef.current);
        capitalTimerRef.current = null;
        if (latestCapitalRef.current !== null) {
          void updateCapitalMutation
            .mutateAsync({ openingCapital: latestCapitalRef.current })
            .catch(() => {});
        }
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const updateInventoryField = (
    productId: number,
    field: "costPrice" | "stock",
    value: number,
    immediate = false,
    note?: string
  ) => {
    const clean = Math.max(0, Math.round(Number.isFinite(value) ? value : 0));

    setState((prev) => ({
      ...prev,
      inventory: {
        ...prev.inventory,
        [String(productId)]: {
          ...(prev.inventory[String(productId)] ?? {}),
          [field]: clean,
        },
      },
    }));

    const existingTimer = productTimersRef.current.get(productId);
    if (existingTimer !== undefined) {
      window.clearTimeout(existingTimer);
      productTimersRef.current.delete(productId);
    }

    const mergedPatch = {
      ...(pendingPatchesRef.current.get(productId) ?? {}),
      [field]: clean,
    };

    if (immediate) {
      pendingPatchesRef.current.delete(productId);
      void commitProductInventory(productId, { ...mergedPatch, note });
      return;
    }

    pendingPatchesRef.current.set(productId, mergedPatch);
    const timer = window.setTimeout(() => {
      productTimersRef.current.delete(productId);
      const toSend = pendingPatchesRef.current.get(productId);
      pendingPatchesRef.current.delete(productId);
      if (toSend) {
        void commitProductInventory(productId, toSend);
      }
    }, 450);
    productTimersRef.current.set(productId, timer);
  };

  const flushProductImmediate = (productId: number) => {
    const existingTimer = productTimersRef.current.get(productId);
    if (existingTimer !== undefined) {
      window.clearTimeout(existingTimer);
      productTimersRef.current.delete(productId);
      const toSend = pendingPatchesRef.current.get(productId);
      pendingPatchesRef.current.delete(productId);
      if (toSend) {
        void commitProductInventory(productId, toSend);
      }
    }
  };

  const handleOpeningCapitalChange = (rawVal: string) => {
    const clean = Math.max(0, Math.round(Number(rawVal) || 0));
    setState((prev) => ({ ...prev, openingCapital: clean }));
    latestCapitalRef.current = clean;

    if (capitalTimerRef.current !== null) {
      window.clearTimeout(capitalTimerRef.current);
    }
    capitalTimerRef.current = window.setTimeout(() => {
      capitalTimerRef.current = null;
      latestCapitalRef.current = null;
      void commitOpeningCapital(clean);
    }, 500);
  };

  const flushCapitalImmediate = () => {
    if (capitalTimerRef.current !== null) {
      window.clearTimeout(capitalTimerRef.current);
      capitalTimerRef.current = null;
      if (latestCapitalRef.current !== null) {
        const val = latestCapitalRef.current;
        latestCapitalRef.current = null;
        void commitOpeningCapital(val);
      }
    }
  };

  const handleAddExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    const amount = Number(expenseAmount);
    if (!expenseTitle.trim() || !Number.isFinite(amount) || amount <= 0) {
      toast.error("أدخل اسم المصروف والمبلغ بشكل صحيح");
      return;
    }

    const payload = {
      title: expenseTitle.trim(),
      amount: Math.round(amount),
      date: expenseDate || new Date().toISOString().slice(0, 10),
      category: expenseCategory,
    };

    setSavingCount((c) => c + 1);
    try {
      const res = await addExpenseMutation.mutateAsync(payload);
      setState((prev) => ({ ...prev, expenses: res.expenses }));
      setExpenseTitle("");
      setExpenseAmount("");
      setLastSavedAt(new Date());
      await utils.admin.getAccounting.invalidate(undefined, { refetchType: "all" });
      toast.success("تم تسجيل وحفظ المصروف فوراً في الحسابات!");
    } catch (err: any) {
      toast.error(err?.message || "تعذر حفظ المصروف");
    } finally {
      setSavingCount((c) => Math.max(0, c - 1));
    }
  };

  const handleDeleteExpense = async (id: string) => {
    const previous = state.expenses;
    setState((prev) => ({
      ...prev,
      expenses: prev.expenses.filter((ex) => ex.id !== id),
    }));

    setSavingCount((c) => c + 1);
    try {
      const res = await deleteExpenseMutation.mutateAsync({ id });
      setState((prev) => ({ ...prev, expenses: res.expenses }));
      setLastSavedAt(new Date());
      await utils.admin.getAccounting.invalidate(undefined, { refetchType: "all" });
      toast.success("تم حذف المصروف وتحديث صافي الربح فوراً");
    } catch (err: any) {
      setState((prev) => ({ ...prev, expenses: previous }));
      toast.error(err?.message || "تعذر حذف المصروف");
    } finally {
      setSavingCount((c) => Math.max(0, c - 1));
    }
  };

  const analytics = useMemo(
    () =>
      computeAccountingAnalytics({
        products,
        orders: orders ?? [],
        accounting: state,
        deliveredOnly,
        shippingZoneFees: storeConfig
          ? {
              cairoGiza: storeConfig.shippingFee,
              deltaCanal: storeConfig.shippingFeeDelta,
              upperRedSea: storeConfig.shippingFeeUpper,
            }
          : undefined,
      }),
    [products, orders, state, deliveredOnly, storeConfig]
  );

  const categories = useMemo(() => {
    const set = new Set<string>();
    products.forEach((p) => p.category && set.add(p.category));
    return Array.from(set);
  }, [products]);

  const filteredProductStats = useMemo(() => {
    const q = search.trim().toLowerCase();
    return analytics.productStats.filter((row) => {
      const matchesCat = categoryFilter === "all" || row.product.category === categoryFilter;
      const matchesSearch =
        !q ||
        row.product.name.toLowerCase().includes(q) ||
        row.product.brand.toLowerCase().includes(q) ||
        row.product.category.toLowerCase().includes(q);
      return matchesCat && matchesSearch;
    });
  }, [analytics.productStats, search, categoryFilter]);

  const exportCsvReport = () => {
    const headers = [
      "المنتج",
      "القسم",
      "سعر البيع",
      "سعر التكلفة",
      "نوع التكلفة",
      "ربح العلبة",
      "هامش الربح %",
      "العلب بالمخزن",
      "العلب المباعة فعلياً",
      "صافي مبيعات الصنف",
      "صافي ربح الصنف",
      "رأس المال بالمخزن",
    ];
    const rows = analytics.productStats.map((r) => [
      r.product.name,
      r.product.category,
      r.product.price,
      r.costPrice,
      r.isEstimatedCost ? "تقديري (65%)" : "فعلي",
      r.unitProfit,
      `${r.marginPct}%`,
      r.stock,
      r.soldUnits,
      r.soldRevenue,
      r.soldProfit,
      r.tiedCapital,
    ]);
    const csv =
      "\uFEFF" +
      [headers, ...rows].map((row) => row.map(escapeCsvCell).join(",")).join("\r\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `sole-accounting-report-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast.success("تم تحميل تقرير الحسابات والجرد الدقيق بصيغة Excel (CSV)");
  };

  if (productsLoading || accLoading) {
    return (
      <div className="py-12 text-center text-muted-foreground">
        جاري تحميل الحسابات والمخزون والأرباح...
      </div>
    );
  }

  const max7DayRev = Math.max(1, ...analytics.last7Days.map((d) => d.revenue));
  const maxMonthRev = Math.max(1, ...analytics.monthlyBreakdown.map((m) => m.revenue));
  const isSaving = savingCount > 0;

  const periodCards = [
    {
      key: "daily" as const,
      shortLabel: "اليوم",
      title: "اليوم (اليومي)",
      bucket: analytics.daily,
      badge: "اليوم",
    },
    {
      key: "monthly" as const,
      shortLabel: "الشهر",
      title: `الشهر الحالي (${ARABIC_MONTHS[new Date().getMonth()]})`,
      bucket: analytics.monthly,
      badge: "شهري",
    },
    {
      key: "yearly" as const,
      shortLabel: "السنة",
      title: `السنة الحالية (${new Date().getFullYear()})`,
      bucket: analytics.yearly,
      badge: "سنوي",
    },
    {
      key: "total" as const,
      shortLabel: "الكل",
      title: deliveredOnly ? "الإجمالي المُسلّم (كاش)" : "الإجمالي الكلي (بدون الملغي)",
      bucket: analytics.total,
      badge: "التوتال",
    },
  ];

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Compact Top Control Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-primary/20 bg-card/90 p-3 sm:p-4">
        <div className="flex flex-wrap items-center gap-2">
          {/* Live Auto-Save Pill */}
          <Badge
            variant="outline"
            className={cn(
              "h-8 px-2.5 rounded-xl text-[11px] font-bold gap-1.5",
              isSaving
                ? "border-amber-500/40 bg-amber-500/10 text-amber-500"
                : "border-emerald-500/40 bg-emerald-500/10 text-emerald-500"
            )}
          >
            {isSaving ? (
              <>
                <RefreshCw className="size-3 animate-spin" />
                جاري الحفظ...
              </>
            ) : (
              <>
                <CheckCircle2 className="size-3" />
                {lastSavedAt
                  ? `محفوظ (${lastSavedAt.toLocaleTimeString("ar-EG", { hour: "2-digit", minute: "2-digit" })})`
                  : "حفظ تلقائي فوري"}
              </>
            )}
          </Badge>

          {/* Accounting Mode Switch */}
          <div className="flex rounded-xl border border-primary/25 bg-background/70 p-0.5 text-[11px] font-bold">
            <button
              type="button"
              onClick={() => setDeliveredOnly(false)}
              className={cn(
                "rounded-lg px-2.5 py-1 transition-colors",
                !deliveredOnly ? "btn-luxury-gold" : "text-muted-foreground hover:text-foreground"
              )}
            >
              كل النشط
            </button>
            <button
              type="button"
              onClick={() => setDeliveredOnly(true)}
              className={cn(
                "rounded-lg px-2.5 py-1 transition-colors",
                deliveredOnly ? "btn-luxury-gold" : "text-muted-foreground hover:text-foreground"
              )}
            >
              المُسلّم (كاش)
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={exportCsvReport}
            className="h-8 rounded-xl border-primary/30 text-xs text-primary hover:bg-primary/10"
          >
            <Download className="ml-1 size-3.5" />
            <span className="hidden xs:inline">تصدير Excel</span>
            <span className="xs:hidden">Excel</span>
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setSettingsModalOpen(true)}
            className="h-8 rounded-xl border-border text-xs font-bold"
          >
            <SlidersHorizontal className="ml-1.5 size-3.5 text-primary" />
            رأس المال والتصفير
          </Button>
        </div>
      </div>

      {/* Primary Segmented Sub-Navigation RIGHT AT THE TOP (Zero scrolling needed!) */}
      <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-1 -mx-1 px-1">
        {[
          { id: "overview", label: "الأرباح والخسائر", icon: BarChart3 },
          { id: "inventory", label: `جرد المخزون (${products.length})`, icon: Package },
          { id: "purchases", label: `الموردين والمشتريات (${purchaseInvoices.length})`, icon: Truck },
          { id: "ledger", label: `سجل المبيعات (${analytics.orderLedger.length})`, icon: Receipt },
          { id: "expenses", label: `المصاريف (${state.expenses.length})`, icon: Coins },
          { id: "audit", label: `حركات الجرد (${movements.length})`, icon: History },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = subView === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubView(tab.id as typeof subView)}
              className={cn(
                "inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-extrabold transition-all",
                active
                  ? "btn-luxury-gold shadow-sm"
                  : "border border-border/80 bg-card text-muted-foreground hover:text-foreground hover:border-primary/35"
              )}
            >
              <Icon className="size-3.5 shrink-0" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Accounting Settings & Opening Capital Modal (Replaces heavy top banner) */}
      <Dialog open={settingsModalOpen} onOpenChange={setSettingsModalOpen}>
        <DialogContent className="max-w-md" dir="rtl">
          <DialogHeader>
            <DialogTitle className="font-serif text-lg flex items-center gap-2">
              <SlidersHorizontal className="size-4 text-primary" />
              إعدادات رأس المال والدورة المحاسبية
            </DialogTitle>
            <DialogDescription className="text-xs">
              ضبط الرصيد الافتتاحي للخزنة أو بدء دورة محاسبية جديدة من الصفر
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="space-y-1.5 rounded-xl border border-primary/25 bg-primary/5 p-3.5">
              <label className="block text-xs font-bold text-primary">
                الرصيد الافتتاحي للخزنة (ج.م)
              </label>
              <p className="text-[11px] text-muted-foreground">
                السيولة النقدية المنفصلة عن قيمة البضاعة بالمخزن (تُضاف عليها المبيعات تلقائياً).
              </p>
              <Input
                type="number"
                min={0}
                value={state.openingCapital}
                onChange={(e) => handleOpeningCapitalChange(e.target.value)}
                onBlur={flushCapitalImmediate}
                onKeyDown={(e) => {
                  if (e.key === "Enter") flushCapitalImmediate();
                }}
                className="h-10 rounded-xl bg-background text-sm font-bold tabular-price mt-1"
                placeholder="0"
              />
            </div>

            {state.resetAt && (
              <div className="rounded-xl border border-primary/25 bg-background/70 p-3 text-xs">
                <p className="font-bold text-primary">الدورة المحاسبية الحالية بدأت في:</p>
                <p className="text-muted-foreground mt-0.5 tabular-price">
                  {new Date(state.resetAt).toLocaleString("ar-EG")}
                </p>
              </div>
            )}

            <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-3.5 space-y-2">
              <p className="text-xs font-bold text-destructive">منطقة التصفير</p>
              <p className="text-[11px] text-muted-foreground">
                تصفير المصاريف والأرباح السابقة وبدء حسابات جديدة من اللحظة الحالية.
              </p>
              <Button
                type="button"
                variant="destructive"
                size="sm"
                onClick={() => {
                  setSettingsModalOpen(false);
                  setResetDialogOpen(true);
                }}
                className="w-full rounded-xl text-xs font-bold"
              >
                <RotateCcw className="ml-1.5 size-3.5" />
                تصفير وإعادة الحساب من الصفر
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Confirmation Modal for Full Accounting Reset & Catalog Recalculation */}
      {resetDialogOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="تأكيد تصفير وإعادة حساب الحسابات"
          onClick={() => !resetAccountingMutation.isPending && setResetDialogOpen(false)}
          className="fixed inset-0 z-[75] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-2xl border border-primary/35 bg-card p-5 sm:p-6 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-destructive/40 bg-destructive/15 text-destructive">
                  <RotateCcw className="size-5" />
                </span>
                <div>
                  <h3 className="font-serif text-lg font-extrabold text-foreground">
                    تصفير الحسابات والبدء من الأول
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    إعادة حساب كل المنتجات الموجودة حالياً وتصفير المصاريف والأرباح السابقة
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={resetAccountingMutation.isPending}
                onClick={() => setResetDialogOpen(false)}
                aria-label="إغلاق"
                className="rounded-lg p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <X className="size-4" />
              </button>
            </div>

            {/* Live Preview of Current Existing Store Catalog */}
            <div className="grid grid-cols-3 gap-2.5 rounded-xl border border-primary/20 bg-background/70 p-3 text-center">
              <div>
                <p className="text-[10.5px] text-muted-foreground">المنتجات الحالية</p>
                <p className="tabular-price mt-0.5 text-base font-extrabold text-foreground">
                  {products.length} منتج
                </p>
              </div>
              <div>
                <p className="text-[10.5px] text-muted-foreground">إجمالي العلب</p>
                <p className="tabular-price mt-0.5 text-base font-extrabold text-primary">
                  {analytics.totalBoxesInStock} عبوة
                </p>
              </div>
              <div>
                <p className="text-[10.5px] text-muted-foreground">القيمة البيعية</p>
                <p className="tabular-price mt-0.5 text-base font-extrabold text-emerald-500">
                  {formatEgp(analytics.inventoryRetailValue)}
                </p>
              </div>
            </div>

            <div className="space-y-2.5 text-xs">
              <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-border bg-background/50 p-3">
                <input
                  type="checkbox"
                  checked={resetRecalcCosts}
                  onChange={(e) => setResetRecalcCosts(e.target.checked)}
                  className="mt-0.5 accent-primary"
                />
                <span>
                  <strong className="block text-foreground">
                    إعادة حساب أسعار التكلفة لكل المنتجات من أسعار البيع الحالية (65%)
                  </strong>
                  <span className="text-[11px] text-muted-foreground">
                    لو أوقفت هذا الخيار، سيتم الاحتفاظ بأسعار الجملة التي أدخلتها يدوياً وحساب الناقص فقط.
                  </span>
                </span>
              </label>

              <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-border bg-background/50 p-3">
                <input
                  type="checkbox"
                  checked={resetClearSuppliers}
                  onChange={(e) => setResetClearSuppliers(e.target.checked)}
                  className="mt-0.5 accent-primary"
                />
                <span>
                  <strong className="block text-foreground">
                    تصفير فواتير المشتريات والتشغيلات وأرصدة الموردين القديمة
                  </strong>
                  <span className="text-[11px] text-muted-foreground">
                    ينظّف سجل المشتريات التجريبية لتبدأ بصفحة بيضاء تماماً قبل النشر.
                  </span>
                </span>
              </label>

              <div className="rounded-xl border border-border bg-background/50 p-3 space-y-1.5">
                <label className="block text-xs font-bold text-foreground">
                  السيولة النقدية الافتتاحية في الخزنة (ج.م):
                </label>
                <Input
                  type="number"
                  min={0}
                  dir="ltr"
                  value={resetOpeningCash}
                  onChange={(e) => setResetOpeningCash(e.target.value)}
                  placeholder="0"
                  className="h-9 text-sm font-bold"
                />
                <p className="text-[10.5px] text-muted-foreground">
                  اتركه 0 ليصبح إجمالي رأس المال = قيمة المخزون الحالي من المنتجات فقط.
                </p>
              </div>
            </div>

            <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-3 text-[11.5px] text-amber-500 leading-relaxed">
              <strong className="flex items-center gap-1.5 font-extrabold mb-0.5">
                <AlertTriangle className="size-4 shrink-0" />
                ماذا سيحدث عند التأكيد؟
              </strong>
              سيتم تصفير كل المصاريف وحركات الجرد السابقة، وحساب كل المنتجات الموجودة كرصيد افتتاحي جديد، وبدء حساب المبيعات والأرباح من هذه اللحظة.
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <Button
                type="button"
                variant="outline"
                disabled={resetAccountingMutation.isPending}
                onClick={() => setResetDialogOpen(false)}
                className="h-10 rounded-xl"
              >
                إلغاء
              </Button>
              <Button
                type="button"
                variant="destructive"
                disabled={resetAccountingMutation.isPending}
                onClick={() => void handleConfirmResetAccounting()}
                className="h-10 rounded-xl px-5 font-extrabold"
              >
                {resetAccountingMutation.isPending ? (
                  <>
                    <RefreshCw className="ml-1.5 size-4 animate-spin" />
                    جاري التصفير...
                  </>
                ) : (
                  <>
                    <RotateCcw className="ml-1.5 size-4" />
                    تأكيد التصفير ✓
                  </>
                )}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* SUBVIEW 1: P&L, Capital & Demand Overview */}
      {subView === "overview" && (
        <div className="space-y-5">
          {/* Compact 4-Metric Capital Strip (2x2 Mobile, 4-Col Desktop) */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
            <Card className="rounded-2xl border-primary/25 bg-gradient-to-br from-primary/10 via-card to-card">
              <CardContent className="p-3.5 sm:p-4 space-y-1">
                <p className="text-[11px] text-muted-foreground flex items-center gap-1">
                  <Wallet className="size-3.5 text-primary shrink-0" />
                  صافي قيمة المشروع
                </p>
                <p
                  className={cn(
                    "tabular-price font-serif text-lg sm:text-xl font-extrabold",
                    analytics.totalBusinessCapital >= 0 ? "gold-text" : "text-destructive"
                  )}
                >
                  {formatEgp(analytics.totalBusinessCapital)}
                </p>
                <p className="text-[10.5px] text-muted-foreground">
                  سيولة الخزنة: <strong className="text-foreground">{formatEgp(analytics.cashBalance)}</strong>
                </p>
              </CardContent>
            </Card>

            <Card className="rounded-2xl border-border/80 bg-card">
              <CardContent className="p-3.5 sm:p-4 space-y-1">
                <p className="text-[11px] text-muted-foreground flex items-center gap-1">
                  <Coins className="size-3.5 text-primary shrink-0" />
                  رأس مال البضاعة
                </p>
                <p className="tabular-price font-serif text-lg sm:text-xl font-extrabold">
                  {formatEgp(analytics.inventoryCostCapital)}
                </p>
                <p className="text-[10.5px] text-muted-foreground">
                  البيعية: {formatEgp(analytics.inventoryRetailValue)}
                </p>
              </CardContent>
            </Card>

            <Card className="rounded-2xl border-emerald-500/25 bg-card">
              <CardContent className="p-3.5 sm:p-4 space-y-1">
                <p className="text-[11px] text-muted-foreground flex items-center gap-1">
                  <TrendingUp className="size-3.5 text-emerald-500 shrink-0" />
                  الربح المتوقع بالمخزن
                </p>
                <p className="tabular-price font-serif text-lg sm:text-xl font-extrabold text-emerald-500">
                  {formatEgp(analytics.expectedInventoryProfit)}
                </p>
                <p className="text-[10.5px] text-muted-foreground">
                  عند بيع كل العلب المتبقية
                </p>
              </CardContent>
            </Card>

            <Card className="rounded-2xl border-border/80 bg-card">
              <CardContent className="p-3.5 sm:p-4 space-y-1">
                <p className="text-[11px] text-muted-foreground flex items-center gap-1">
                  <Package className="size-3.5 text-primary shrink-0" />
                  الأصناف والعلب
                </p>
                <p className="tabular-price font-serif text-lg sm:text-xl font-extrabold">
                  {analytics.totalBoxesInStock}{" "}
                  <span className="text-xs font-bold text-primary">({products.length} صنف)</span>
                </p>
                <p className="text-[10.5px] text-muted-foreground">
                  {analytics.outOfStockCount > 0 || analytics.lowStockCount > 0
                    ? `${analytics.outOfStockCount} نافد • ${analytics.lowStockCount} منخفض`
                    : "المخزون بحالة ممتازة"}
                </p>
              </CardContent>
            </Card>
          </div>

          {/* Mobile Period Switcher (Shows 1 Clean Card at a Time on Phone) */}
          <div className="sm:hidden space-y-2.5">
            <div className="grid grid-cols-4 gap-1 rounded-xl border border-border bg-muted/40 p-1">
              {periodCards.map((p) => (
                <button
                  key={p.key}
                  type="button"
                  onClick={() => setMobilePeriod(p.key)}
                  className={cn(
                    "rounded-lg py-1.5 text-xs font-bold transition-all",
                    mobilePeriod === p.key
                      ? "bg-card text-primary shadow-sm border border-primary/30"
                      : "text-muted-foreground"
                  )}
                >
                  {p.shortLabel}
                </button>
              ))}
            </div>
            {periodCards
              .filter((p) => p.key === mobilePeriod)
              .map(({ title, bucket, badge }) => (
                <Card key={title} className="rounded-2xl border-primary/25 bg-card">
                  <CardContent className="p-4 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-muted-foreground">{title}</span>
                      <Badge variant="outline" className="border-primary/35 text-primary text-[10px]">
                        {badge}
                      </Badge>
                    </div>
                    <div>
                      <p className="text-[11px] text-muted-foreground">صافي الربح الحقيقي</p>
                      <p
                        className={cn(
                          "tabular-price font-serif text-2xl font-extrabold",
                          bucket.netProfit >= 0 ? "gold-text" : "text-destructive"
                        )}
                      >
                        {formatEgp(bucket.netProfit)}
                      </p>
                    </div>
                    <div className="space-y-1 border-t border-border/60 pt-2 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="text-muted-foreground">مبيعات المنتجات:</span>
                        <span className="tabular-price font-bold">{formatEgp(bucket.productRevenue)}</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-muted-foreground">تكلفة البضاعة (COGS):</span>
                        <span className="tabular-price font-semibold text-muted-foreground">-{formatEgp(bucket.cogs)}</span>
                      </div>
                      {bucket.shippingSubsidy > 0 && (
                        <div className="flex items-center justify-between text-amber-500">
                          <span>شحن مجاني متحمّل:</span>
                          <span className="tabular-price font-semibold">-{formatEgp(bucket.shippingSubsidy)}</span>
                        </div>
                      )}
                      {bucket.expenses > 0 && (
                        <div className="flex items-center justify-between text-destructive">
                          <span>مصاريف تشغيلية:</span>
                          <span className="tabular-price font-semibold">-{formatEgp(bucket.expenses)}</span>
                        </div>
                      )}
                    </div>
                    <p className="text-[11px] text-muted-foreground pt-0.5">
                      {bucket.orders} طلب • {bucket.units} علبة فعلية
                    </p>
                  </CardContent>
                </Card>
              ))}
          </div>

          {/* Desktop 4-Column Period P&L Grid */}
          <div className="hidden sm:grid sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            {periodCards.map(({ title, bucket, badge }) => (
              <Card key={title} className="rounded-2xl border-primary/20 bg-card">
                <CardContent className="p-4 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-muted-foreground">{title}</span>
                    <Badge variant="outline" className="border-primary/35 text-primary text-[10px]">
                      {badge}
                    </Badge>
                  </div>
                  <div>
                    <p className="text-[11px] text-muted-foreground">صافي الربح الحقيقي</p>
                    <p
                      className={cn(
                        "tabular-price font-serif text-2xl font-extrabold",
                        bucket.netProfit >= 0 ? "gold-text" : "text-destructive"
                      )}
                    >
                      {formatEgp(bucket.netProfit)}
                    </p>
                  </div>
                  <div className="space-y-1 border-t border-primary/10 pt-2 text-[11px]">
                    <div className="flex items-center justify-between">
                      <span className="text-muted-foreground">صافي مبيعات المنتجات:</span>
                      <span className="tabular-price font-bold text-foreground">{formatEgp(bucket.productRevenue)}</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-muted-foreground">تكلفة البضاعة (COGS):</span>
                      <span className="tabular-price font-semibold text-muted-foreground">-{formatEgp(bucket.cogs)}</span>
                    </div>
                    {bucket.shippingSubsidy > 0 && (
                      <div className="flex items-center justify-between text-amber-500">
                        <span>شحن مجاني متحمّل:</span>
                        <span className="tabular-price font-semibold">-{formatEgp(bucket.shippingSubsidy)}</span>
                      </div>
                    )}
                    {bucket.expenses > 0 && (
                      <div className="flex items-center justify-between">
                        <span className="text-muted-foreground">مصاريف تشغيلية:</span>
                        <span className="tabular-price font-semibold text-destructive">-{formatEgp(bucket.expenses)}</span>
                      </div>
                    )}
                    {bucket.shippingCollected > 0 && (
                      <div className="flex items-center justify-between text-sky-400">
                        <span className="inline-flex items-center gap-1">
                          <Truck className="size-3" />
                          شحن محصّل:
                        </span>
                        <span className="tabular-price font-semibold">{formatEgp(bucket.shippingCollected)}</span>
                      </div>
                    )}
                  </div>
                  <p className="text-[11px] text-muted-foreground pt-0.5">
                    {bucket.orders} طلب • {bucket.units} علبة فعلية
                  </p>
                </CardContent>
              </Card>
            ))}
          </div>

          {/* Realized vs Pipeline Cash Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex items-center justify-between gap-2 rounded-2xl border border-emerald-500/30 bg-emerald-500/8 px-4 py-3 text-xs sm:text-sm">
              <div className="min-w-0">
                <p className="font-bold text-emerald-500">مبيعات مُسلّمة ومحصّلة ({analytics.realized.orders} طلب)</p>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  إيراد: {formatEgp(analytics.realized.revenue)} • صافي بعد المصاريف:{" "}
                  <strong className={analytics.realized.netAfterExpenses >= 0 ? "text-emerald-500" : "text-destructive"}>
                    {formatEgp(analytics.realized.netAfterExpenses)}
                  </strong>
                </p>
              </div>
              <span className="font-serif text-base sm:text-lg font-extrabold text-emerald-500 tabular-price shrink-0">
                {formatEgp(analytics.realized.profit)}
              </span>
            </div>

            <div className="flex items-center justify-between gap-2 rounded-2xl border border-amber-500/30 bg-amber-500/8 px-4 py-3 text-xs sm:text-sm">
              <div className="min-w-0">
                <p className="font-bold text-amber-500">طلبات جارية / قيد الشحن ({analytics.pipeline.orders} طلب)</p>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  إيراد منتظر تحصيله: {formatEgp(analytics.pipeline.revenue)}
                </p>
              </div>
              <span className="font-serif text-base sm:text-lg font-extrabold text-amber-500 tabular-price shrink-0">
                +{formatEgp(analytics.pipeline.profit)}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <Card className="border-primary/20">
              <CardContent className="p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="font-serif text-base font-extrabold text-primary flex items-center gap-2">
                    <TrendingUp className="size-4" />
                    الأكثر طلباً ومبيعاً
                  </h3>
                  <span className="text-xs text-muted-foreground">حسب عدد العلب الفعلية المباعة</span>
                </div>
                <div className="space-y-2.5">
                  {analytics.topDemanded.map((item, idx) => (
                    <div
                      key={item.product.id}
                      className="flex items-center justify-between gap-3 rounded-xl border border-primary/15 bg-background/70 p-2.5"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="gold-gradient flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-extrabold">
                          {idx + 1}
                        </span>
                        <img
                          src={item.product.imageUrl}
                          alt={item.product.name}
                          loading="lazy"
                          className="size-10 rounded-lg object-cover shrink-0"
                        />
                        <div className="min-w-0">
                          <p className="text-xs sm:text-sm font-bold truncate">{item.product.name}</p>
                          <p className="text-[11px] text-muted-foreground">
                            متبقي: <strong className={item.stock <= 3 ? "text-destructive" : "text-foreground"}>{item.stock}</strong> علبة
                          </p>
                        </div>
                      </div>
                      <div className="text-left shrink-0">
                        <p className="tabular-price text-xs sm:text-sm font-extrabold text-primary">
                          {item.soldUnits} علبة مباعة
                        </p>
                        <p className="tabular-price text-[11px] text-emerald-400">
                          ربح: {formatEgp(item.soldProfit)}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>

            <Card className="border-primary/20">
              <CardContent className="p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="font-serif text-base font-extrabold text-amber-400 flex items-center gap-2">
                    <TrendingDown className="size-4" />
                    الأقل طلباً (يحتاج تسويق أو عرض)
                  </h3>
                  <span className="text-xs text-muted-foreground">الأقل مبيعاً بالمخزن</span>
                </div>
                <div className="space-y-2.5">
                  {analytics.leastDemanded.map((item) => (
                    <div
                      key={item.product.id}
                      className="flex items-center justify-between gap-3 rounded-xl border border-border bg-background/60 p-2.5"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <img
                          src={item.product.imageUrl}
                          alt={item.product.name}
                          loading="lazy"
                          className="size-10 rounded-lg object-cover shrink-0"
                        />
                        <div className="min-w-0">
                          <p className="text-xs sm:text-sm font-bold truncate">{item.product.name}</p>
                          <p className="text-[11px] text-muted-foreground">
                            {item.product.category} • بالمخزن: <strong>{item.stock}</strong> علبة
                          </p>
                        </div>
                      </div>
                      <div className="text-left shrink-0">
                        <p className="tabular-price text-xs font-bold text-amber-400">
                          {item.soldUnits} مبيعات
                        </p>
                        <p className="tabular-price text-[11px] text-muted-foreground">
                          رأس مال: {formatEgp(item.tiedCapital)}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <Card className="border-primary/20">
              <CardContent className="p-5 space-y-3">
                <h3 className="font-serif text-base font-extrabold text-primary flex items-center gap-2">
                  <Calendar className="size-4" />
                  مبيعات وأرباح آخر 7 أيام (بدون الشحن)
                </h3>
                <div className="space-y-2.5">
                  {analytics.last7Days.map((day) => {
                    const pct = Math.round((day.revenue / max7DayRev) * 100);
                    return (
                      <div key={day.key} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold">{day.label}</span>
                          <span className="tabular-price text-muted-foreground">
                            مبيعات <strong className="text-foreground">{formatEgp(day.revenue)}</strong> • ربح{" "}
                            <strong className="text-primary">{formatEgp(day.profit)}</strong>
                          </span>
                        </div>
                        <div className="h-2 w-full overflow-hidden rounded-full bg-secondary">
                          <div
                            className="gold-gradient h-full rounded-full"
                            style={{ width: `${Math.max(day.revenue > 0 ? 4 : 0, pct)}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </CardContent>
            </Card>

            <Card className="border-primary/20">
              <CardContent className="p-5 space-y-3">
                <h3 className="font-serif text-base font-extrabold text-primary flex items-center gap-2">
                  <BarChart3 className="size-4" />
                  تقرير الشهور السنوي ({new Date().getFullYear()})
                </h3>
                <div className="max-h-72 space-y-2 overflow-y-auto pl-1">
                  {analytics.monthlyBreakdown.map((m) => {
                    const pct = Math.round((m.revenue / maxMonthRev) * 100);
                    return (
                      <div key={m.monthIndex} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-bold">{m.name}</span>
                          <span className="tabular-price text-muted-foreground">
                            {m.orders} طلب • مبيعات <strong className="text-foreground">{formatEgp(m.revenue)}</strong> • صافي{" "}
                            <strong className={m.profit >= 0 ? "text-primary" : "text-destructive"}>
                              {formatEgp(m.profit)}
                            </strong>
                          </span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-secondary">
                          <div
                            className="gold-gradient h-full rounded-full"
                            style={{ width: `${Math.max(m.revenue > 0 ? 4 : 0, pct)}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      {/* SUBVIEW 2: Full Auto-Saving Inventory & Cost Editor */}
      {subView === "inventory" && (
        <Card className="border-primary/20">
          <CardContent className="p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-serif text-base sm:text-lg font-extrabold text-primary">
                  جرد المخزون وسعر التكلفة (حفظ فوري وتلقائي بدون زر حفظ)
                </h3>
                <p className="text-xs text-muted-foreground">
                  أي زيادة أو نقص في عدد العلب أو سعر التكلفة تُحفظ فوراً في قاعدة البيانات وتُوثّق في سجل حركات الجرد وتنعكس لحظياً على المتجر
                </p>
              </div>
              <div className="relative w-full sm:w-64">
                <Search className="absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="ابحث عن صنف..."
                  className="h-9 rounded-xl pr-9 bg-background/70 text-sm"
                />
              </div>
            </div>

            {/* Category filter */}
            <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-1">
              <button
                type="button"
                onClick={() => setCategoryFilter("all")}
                className={cn(
                  "shrink-0 rounded-full px-3 py-1 text-xs font-bold",
                  categoryFilter === "all"
                    ? "gold-gradient"
                    : "border border-primary/15 bg-background text-muted-foreground"
                )}
              >
                الكل ({products.length})
              </button>
              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategoryFilter(cat)}
                  className={cn(
                    "shrink-0 rounded-full px-3 py-1 text-xs font-bold",
                    categoryFilter === cat
                      ? "gold-gradient"
                      : "border border-primary/15 bg-background text-muted-foreground"
                  )}
                >
                  {cat}
                </button>
              ))}
            </div>

            <div className="space-y-2.5">
              {filteredProductStats.map((row) => (
                <div
                  key={row.product.id}
                  className="grid grid-cols-1 gap-3 rounded-2xl border border-primary/15 bg-background/70 p-3.5 md:grid-cols-[1.5fr_0.95fr_1.25fr_0.95fr] md:items-center"
                >
                  {/* Product Identity */}
                  <div className="flex items-center gap-3 min-w-0">
                    <img
                      src={row.product.imageUrl}
                      alt={row.product.name}
                      loading="lazy"
                      className="size-12 shrink-0 rounded-xl border border-primary/15 object-cover"
                    />
                    <div className="min-w-0">
                      <p className="font-bold text-sm truncate">{row.product.name}</p>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                        <span>{row.product.category}</span>
                        <span>•</span>
                        <span>بيع: <strong className="text-foreground">{formatEgp(row.product.price)}</strong></span>
                        <span>•</span>
                        <span className={row.unitProfit >= 0 ? "text-emerald-400" : "text-destructive"}>
                          ربح العلبة: {formatEgp(row.unitProfit)} ({row.marginPct}%)
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Cost Price Input (Auto-Saves) */}
                  <div>
                    <label className="mb-1 block text-[11px] text-muted-foreground">
                      سعر التكلفة/الجملة {row.isEstimatedCost && <span className="text-amber-400">(تقديري 65%)</span>}
                    </label>
                    <Input
                      type="number"
                      min={0}
                      value={row.costPrice}
                      onChange={(e) =>
                        updateInventoryField(row.product.id, "costPrice", Number(e.target.value))
                      }
                      onBlur={() => flushProductImmediate(row.product.id)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") flushProductImmediate(row.product.id);
                      }}
                      className="h-9 rounded-lg bg-card text-sm font-bold tabular-price"
                    />
                  </div>

                  {/* Stock Counter + Quick Restock Buttons (Immediate Atomic Save) */}
                  <div>
                    <label className="mb-1 block text-[11px] text-muted-foreground">
                      العلب بالمخزن{" "}
                      {row.stock <= 0 ? (
                        <span className="text-destructive font-bold">(نفذت الكمية!)</span>
                      ) : row.stock <= 3 ? (
                        <span className="text-amber-400 font-bold">(قارب على النفاد!)</span>
                      ) : null}
                    </label>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          updateInventoryField(row.product.id, "stock", Math.max(0, row.stock - 1), true)
                        }
                        className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-primary/25 bg-card font-bold hover:bg-primary/15"
                        title="خصم 1 علبة وحفظ فوري"
                      >
                        -
                      </button>
                      <Input
                        type="number"
                        min={0}
                        value={row.stock}
                        onChange={(e) =>
                          updateInventoryField(row.product.id, "stock", Number(e.target.value))
                        }
                        onBlur={() => flushProductImmediate(row.product.id)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") flushProductImmediate(row.product.id);
                        }}
                        className="h-9 text-center rounded-lg bg-card text-sm font-extrabold tabular-price"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          updateInventoryField(row.product.id, "stock", row.stock + 1, true)
                        }
                        className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-primary/25 bg-card font-bold hover:bg-primary/15"
                        title="إضافة 1 علبة وحفظ فوري"
                      >
                        +
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          updateInventoryField(
                            row.product.id,
                            "stock",
                            row.stock + 10,
                            true,
                            "توريد سريع (+10 عبوات)"
                          )
                        }
                        className="flex h-9 shrink-0 items-center justify-center rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-2 text-[11px] font-extrabold text-emerald-400 hover:bg-emerald-500/20"
                        title="توريد 10 علب دفعة واحدة"
                      >
                        +10
                      </button>
                    </div>
                  </div>

                  {/* Tied Capital & Sold Summary */}
                  <div className="flex items-center justify-between md:flex-col md:items-end text-xs">
                    <span className="text-muted-foreground">
                      مباع: <strong className="text-primary tabular-price">{row.soldUnits} علبة</strong>
                    </span>
                    <span className="text-muted-foreground">
                      رأس مال الصنف: <strong className="text-foreground tabular-price">{formatEgp(row.tiedCapital)}</strong>
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* SUBVIEW 2B: Suppliers, Weighted Average Cost Purchases & Expiry Alerts */}
      {subView === "purchases" && (
        <div className="space-y-5">
          {/* Expiry Alerts */}
          <Card className="border-amber-500/30">
            <CardContent className="p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-serif text-base font-extrabold text-amber-400 flex items-center gap-2">
                    <AlertTriangle className="size-4" />
                    متابعة تشغيلات الصلاحية وتنبيهات الانتهاء (30 / 60 / 90 يوم)
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    يعرض تواريخ صلاحية الشحنات المسجلة بترتيب الأقرب للانتهاء
                  </p>
                </div>
                <Button variant="outline" size="sm" onClick={() => void refetchBatches()}>
                  <RefreshCw className="ml-1.5 size-3.5" />
                  تحديث
                </Button>
              </div>
              {productBatches.length === 0 ? (
                <p className="py-4 text-center text-xs text-muted-foreground">
                  لا توجد تشغيلات مسجلة بتواريخ صلاحية بعد — أدخل رقم التشغيلة وتاريخ الانتهاء مع أي فاتورة شراء بالأسفل.
                </p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {productBatches.map((batch) => {
                    const expMs = batch.expiryDate ? Date.parse(batch.expiryDate) : NaN;
                    const daysLeft = Number.isFinite(expMs)
                      ? Math.ceil((expMs - Date.now()) / (1000 * 60 * 60 * 24))
                      : null;
                    const isExpired = daysLeft !== null && daysLeft <= 0;
                    const isCritical = daysLeft !== null && daysLeft > 0 && daysLeft <= 30;
                    const isWarning = daysLeft !== null && daysLeft > 30 && daysLeft <= 90;
                    return (
                      <div
                        key={batch.id}
                        className={cn(
                          "flex items-center justify-between gap-2 rounded-xl border p-3 text-xs",
                          isExpired || isCritical
                            ? "border-destructive/50 bg-destructive/10"
                            : isWarning
                              ? "border-amber-500/40 bg-amber-500/10"
                              : "border-emerald-500/30 bg-emerald-500/5"
                        )}
                      >
                        <div className="min-w-0 space-y-0.5">
                          <p className="font-bold truncate">{batch.productName}</p>
                          <p className="text-[11px] text-muted-foreground">
                            تشغيلة: <span className="font-mono">{batch.batchNumber}</span> • الكمية: {batch.quantity} • التكلفة: {formatEgp(batch.unitCost)}
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <Badge
                            variant={isExpired || isCritical ? "destructive" : "outline"}
                            className="text-[10px]"
                          >
                            {isExpired
                              ? "منتهي الصلاحية!"
                              : daysLeft !== null
                                ? `${daysLeft} يوم (${batch.expiryDate})`
                                : batch.expiryDate || "بدون تاريخ"}
                          </Badge>
                          <button
                            type="button"
                            onClick={() => deleteBatchMutation.mutate({ id: batch.id })}
                            className="text-muted-foreground hover:text-destructive"
                            aria-label="حذف التشغيلة"
                          >
                            <Trash2 className="size-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Record Purchase Invoice Form (Auto WAC + Stock + Batch) */}
          <Card className="border-primary/25">
            <CardContent className="p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-serif text-base font-extrabold text-primary">
                    تسجيل فاتورة شراء / توريد بضاعة جديدة (حساب متوسط التكلفة المرجح تلقائياً)
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    عند الحفظ: يزيد المخزون، يُحسب متوسط التكلفة المرجح (WAC)، تُسجل مديونية المورد المتبقية، وتُضاف تواريخ الصلاحية
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    const first = products[0];
                    if (!first) return;
                    setInvRows((prev) => [
                      ...prev,
                      {
                        productId: first.id,
                        quantity: 10,
                        unitCost: Math.round(first.price * 0.65),
                        batchNumber: "",
                        expiryDate: "",
                        flavor: first.flavors?.[0] || "",
                      },
                    ]);
                  }}
                >
                  <Plus className="ml-1 size-3.5" />
                  إضافة صنف للفاتورة
                </Button>
              </div>

              <form
                className="space-y-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (invRows.length === 0) {
                    toast.error("أضف صنفاً واحداً على الأقل للفاتورة");
                    return;
                  }
                  const chosenSupplier = suppliersList.find((s) => String(s.id) === invSupplierId);
                  const supplierName = chosenSupplier?.name || invSupplierCustomName.trim();
                  if (!supplierName || supplierName.length < 2) {
                    toast.error("اختر مورداً أو اكتب اسم المورد");
                    return;
                  }
                  createPurchaseMutation.mutate({
                    supplierId: chosenSupplier ? chosenSupplier.id : null,
                    supplierName,
                    invoiceNumber: invNumber.trim() || undefined,
                    invoiceDate: invDate,
                    paidAmount: Math.max(0, Number(invPaidAmount) || 0),
                    notes: invNotes.trim() || undefined,
                    items: invRows.map((r) => ({
                      productId: r.productId,
                      quantity: r.quantity,
                      unitCost: r.unitCost,
                      batchNumber: r.batchNumber || undefined,
                      expiryDate: r.expiryDate || undefined,
                      flavor: r.flavor || undefined,
                    })),
                  });
                }}
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                  <div>
                    <label className="mb-1 block text-[11px] font-bold">المورد</label>
                    <select
                      value={invSupplierId}
                      onChange={(e) => setInvSupplierId(e.target.value)}
                      className="h-9 w-full rounded-lg border border-input bg-background px-2 text-xs"
                    >
                      <option value="">— مورد جديد / كتابة اسم —</option>
                      {suppliersList.map((s) => (
                        <option key={s.id} value={String(s.id)}>
                          {s.name} (مستحق: {formatEgp(s.balanceDue)})
                        </option>
                      ))}
                    </select>
                  </div>
                  {!invSupplierId && (
                    <div>
                      <label className="mb-1 block text-[11px] font-bold">اسم المورد *</label>
                      <Input
                        value={invSupplierCustomName}
                        onChange={(e) => setInvSupplierCustomName(e.target.value)}
                        placeholder="شركة النخبة للتوزيع"
                        className="h-9 text-xs"
                      />
                    </div>
                  )}
                  <div>
                    <label className="mb-1 block text-[11px] font-bold">رقم الفاتورة</label>
                    <Input
                      value={invNumber}
                      onChange={(e) => setInvNumber(e.target.value)}
                      placeholder="INV-2026-01"
                      className="h-9 text-xs"
                      dir="ltr"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-bold">تاريخ الفاتورة</label>
                    <Input
                      type="date"
                      value={invDate}
                      onChange={(e) => setInvDate(e.target.value)}
                      className="h-9 text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-bold">المدفوع للمورد (ج.م)</label>
                    <Input
                      type="number"
                      min={0}
                      value={invPaidAmount}
                      onChange={(e) => setInvPaidAmount(e.target.value)}
                      placeholder={String(invRows.reduce((s, r) => s + r.quantity * r.unitCost, 0))}
                      className="h-9 text-xs"
                    />
                  </div>
                </div>

                {invRows.length > 0 && (
                  <div className="space-y-2">
                    {invRows.map((row, idx) => (
                      <div
                        key={idx}
                        className="grid grid-cols-1 sm:grid-cols-[1.5fr_80px_100px_110px_130px_auto] gap-2 items-center rounded-xl border border-primary/15 bg-background/60 p-2.5 text-xs"
                      >
                        <select
                          value={row.productId}
                          onChange={(e) => {
                            const pid = Number(e.target.value);
                            const p = products.find((x) => x.id === pid);
                            setInvRows((prev) =>
                              prev.map((r, i) =>
                                i === idx
                                  ? {
                                      ...r,
                                      productId: pid,
                                      unitCost: p?.costPrice || r.unitCost,
                                      flavor: p?.flavors?.[0] || "",
                                    }
                                  : r
                              )
                            );
                          }}
                          className="h-8 rounded border border-input bg-background px-2"
                        >
                          {products.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name}
                            </option>
                          ))}
                        </select>
                        <Input
                          type="number"
                          min={1}
                          value={row.quantity}
                          onChange={(e) =>
                            setInvRows((prev) =>
                              prev.map((r, i) =>
                                i === idx ? { ...r, quantity: Math.max(1, Number(e.target.value) || 1) } : r
                              )
                            )
                          }
                          placeholder="الكمية"
                          className="h-8 text-center"
                        />
                        <Input
                          type="number"
                          min={0}
                          value={row.unitCost}
                          onChange={(e) =>
                            setInvRows((prev) =>
                              prev.map((r, i) =>
                                i === idx ? { ...r, unitCost: Math.max(0, Number(e.target.value) || 0) } : r
                              )
                            )
                          }
                          placeholder="سعر الجملة"
                          className="h-8 text-center"
                        />
                        <Input
                          value={row.batchNumber}
                          onChange={(e) =>
                            setInvRows((prev) =>
                              prev.map((r, i) => (i === idx ? { ...r, batchNumber: e.target.value } : r))
                            )
                          }
                          placeholder="رقم التشغيلة"
                          className="h-8"
                        />
                        <Input
                          type="date"
                          value={row.expiryDate}
                          onChange={(e) =>
                            setInvRows((prev) =>
                              prev.map((r, i) => (i === idx ? { ...r, expiryDate: e.target.value } : r))
                            )
                          }
                          className="h-8"
                        />
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          className="size-8 text-destructive"
                          onClick={() => setInvRows((prev) => prev.filter((_, i) => i !== idx))}
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <span className="text-xs font-bold text-primary tabular-price">
                    إجمالي الفاتورة:{" "}
                    {formatEgp(invRows.reduce((s, r) => s + r.quantity * r.unitCost, 0))}
                  </span>
                  <Button type="submit" disabled={createPurchaseMutation.isPending}>
                    {createPurchaseMutation.isPending ? "جاري الحفظ..." : "حفظ فاتورة الشراء وتوريد المخزون"}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>

          {/* Suppliers Ledger + Payables */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <Card className="border-primary/20">
              <CardContent className="p-5 space-y-3">
                <h3 className="font-serif text-base font-extrabold text-primary">
                  دليل الموردين والأرصدة الآجلة ({suppliersList.length})
                </h3>
                <form
                  className="grid grid-cols-1 sm:grid-cols-[1.2fr_1fr_auto] gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (supplierNameDraft.trim().length < 2) return;
                    createSupplierMutation.mutate({
                      name: supplierNameDraft.trim(),
                      phone: supplierPhoneDraft.trim() || undefined,
                      notes: supplierNotesDraft.trim() || undefined,
                    });
                  }}
                >
                  <Input
                    value={supplierNameDraft}
                    onChange={(e) => setSupplierNameDraft(e.target.value)}
                    placeholder="اسم المورد / المستورد *"
                    className="h-9 text-xs"
                    required
                  />
                  <Input
                    value={supplierPhoneDraft}
                    onChange={(e) => setSupplierPhoneDraft(e.target.value)}
                    placeholder="رقم الهاتف"
                    className="h-9 text-xs"
                    dir="ltr"
                  />
                  <Button type="submit" size="sm" disabled={createSupplierMutation.isPending}>
                    <Plus className="ml-1 size-3.5" />
                    إضافة
                  </Button>
                </form>

                <div className="space-y-2 max-h-72 overflow-y-auto">
                  {suppliersList.map((sup) => (
                    <div
                      key={sup.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-background/60 p-3 text-xs"
                    >
                      <div>
                        <p className="font-bold">{sup.name}</p>
                        {sup.phone && <p className="text-[11px] font-mono text-muted-foreground" dir="ltr">{sup.phone}</p>}
                      </div>
                      <div className="flex items-center gap-2">
                        <Badge variant={sup.balanceDue > 0 ? "destructive" : "secondary"} className="text-[10px]">
                          مستحق: {formatEgp(sup.balanceDue)}
                        </Badge>
                        {sup.balanceDue > 0 && (
                          <div className="flex items-center gap-1">
                            <Input
                              type="number"
                              min={1}
                              max={sup.balanceDue}
                              value={payDraftBySupplier[sup.id] ?? ""}
                              onChange={(e) =>
                                setPayDraftBySupplier((p) => ({ ...p, [sup.id]: e.target.value }))
                              }
                              placeholder="سداد"
                              className="h-7 w-16 text-xs px-1.5"
                            />
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-7 px-2 text-[11px]"
                              onClick={() => {
                                const amt = Number(payDraftBySupplier[sup.id] || sup.balanceDue);
                                if (amt > 0) {
                                  recordPaymentMutation.mutate({ supplierId: sup.id, amount: amt });
                                  setPayDraftBySupplier((p) => ({ ...p, [sup.id]: "" }));
                                }
                              }}
                            >
                              سداد
                            </Button>
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>

            <Card className="border-primary/20">
              <CardContent className="p-5 space-y-3">
                <h3 className="font-serif text-base font-extrabold text-primary">
                  سجل فواتير المشتريات ({purchaseInvoices.length})
                </h3>
                <div className="space-y-2 max-h-80 overflow-y-auto">
                  {purchaseInvoices.length === 0 ? (
                    <p className="py-8 text-center text-xs text-muted-foreground">
                      لا توجد فواتير مشتريات مسجلة بعد.
                    </p>
                  ) : (
                    purchaseInvoices.map((inv) => (
                      <div
                        key={inv.id}
                        className="rounded-xl border border-primary/15 bg-background/60 p-3 text-xs space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold">
                            {inv.supplierName} {inv.invoiceNumber ? `(#${inv.invoiceNumber})` : `#${inv.id}`}
                          </span>
                          <Badge
                            variant={
                              inv.status === "paid"
                                ? "secondary"
                                : inv.status === "partial"
                                  ? "outline"
                                  : "destructive"
                            }
                            className="text-[10px]"
                          >
                            {inv.status === "paid" ? "مدفوعة" : inv.status === "partial" ? "سداد جزئي" : "آجل"}
                          </Badge>
                        </div>
                        <p className="text-[11px] text-muted-foreground">
                          {inv.invoiceDate} • {inv.items.length} أصناف • الإجمالي: {formatEgp(inv.totalAmount)} • المدفوع: {formatEgp(inv.paidAmount)}
                        </p>
                      </div>
                    ))
                  )}
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      {/* SUBVIEW 3: Inventory Stocktaking Audit Trail */}
      {subView === "audit" && (
        <Card className="border-primary/20">
          <CardContent className="p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-serif text-base sm:text-lg font-extrabold text-primary flex items-center gap-2">
                  <History className="size-4" />
                  سجل حركات الجرد والمخزون (آخر 120 حركة)
                </h3>
                <p className="text-xs text-muted-foreground">
                  توثيق تلقائي لكل علبة تدخل أو تخرج من المخزن (مبيعات العملاء، الإلغاءات، والتعديلات اليدوية)
                </p>
              </div>
              <Button variant="outline" size="sm" onClick={() => refetchMovements()}>
                <RefreshCw className="ml-1.5 size-3.5" />
                تحديث السجل
              </Button>
            </div>

            {movementsLoading ? (
              <p className="py-10 text-center text-sm text-muted-foreground">جاري تحميل حركات الجرد...</p>
            ) : movements.length === 0 ? (
              <p className="py-10 text-center text-sm text-muted-foreground">
                لا توجد حركات مسجلة بعد — أي تعديل مخزون أو بيع أو إلغاء طلب سيظهر هنا فوراً.
              </p>
            ) : (
              <div className="space-y-2">
                {movements.map((mov) => {
                  const meta = MOVEMENT_REASON_LABELS[mov.reason] || MOVEMENT_REASON_LABELS.manual_adjust;
                  const isPositive = mov.delta > 0;
                  return (
                    <div
                      key={mov.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/15 bg-background/70 px-3.5 py-2.5 text-xs sm:text-sm"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-foreground">{mov.productName}</span>
                          <Badge variant="outline" className={cn("text-[10px]", meta.color)}>
                            {meta.label}
                          </Badge>
                        </div>
                        <p className="text-[11px] text-muted-foreground">
                          {mov.note || "تحديث مخزون"} •{" "}
                          {new Date(mov.createdAt).toLocaleString("ar-EG", {
                            month: "short",
                            day: "numeric",
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </p>
                      </div>

                      <div className="flex items-center gap-3 shrink-0 tabular-price">
                        <span className="text-xs text-muted-foreground">
                          {mov.stockBefore} ← <strong className="text-foreground">{mov.stockAfter}</strong>
                        </span>
                        <span
                          className={cn(
                            "rounded-full px-2.5 py-0.5 text-xs font-extrabold",
                            isPositive
                              ? "bg-emerald-500/15 text-emerald-400"
                              : "bg-destructive/15 text-destructive"
                          )}
                        >
                          {isPositive ? `+${mov.delta}` : mov.delta} علبة
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* SUBVIEW 4: Sales & Profit Ledger */}
      {subView === "ledger" && (
        <Card className="border-primary/20">
          <CardContent className="p-5 space-y-4">
            <h3 className="font-serif text-base sm:text-lg font-extrabold text-primary">
              سجل كل المبيعات والأرباح ({deliveredOnly ? "الطلبات المُسلّمة فقط" : "الطلبات غير الملغاة"})
            </h3>
            {analytics.orderLedger.length === 0 ? (
              <p className="py-10 text-center text-sm text-muted-foreground">
                لا توجد مبيعات مسجلة في هذا النطاق حتى الآن.
              </p>
            ) : (
              <div className="space-y-2.5">
                {analytics.orderLedger.map(
                  ({ order, productRevenue, shippingCost, shippingSubsidy, discountAmount, cogs, profit, units }) => (
                    <div
                      key={order.id}
                      className="flex flex-col gap-2 rounded-2xl border border-primary/15 bg-background/70 p-3.5 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-serif font-extrabold text-primary">#{order.id}</span>
                          <span className="text-sm font-bold">{order.shippingName}</span>
                          <Badge variant="outline" className="text-[10px]">
                            {units} علبة فعلية
                          </Badge>
                          {discountAmount > 0 && (
                            <Badge variant="secondary" className="text-[10px]">
                              خصم {formatEgp(discountAmount)}
                            </Badge>
                          )}
                        </div>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {new Date(order.createdAt).toLocaleDateString("ar-EG", {
                            year: "numeric",
                            month: "short",
                            day: "numeric",
                            hour: "2-digit",
                            minute: "2-digit",
                          })}{" "}
                          • {order.shippingCity}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-4 text-xs sm:text-sm">
                        <div>
                          <span className="text-muted-foreground block text-[10px]">مبيعات المنتجات</span>
                          <strong className="tabular-price">{formatEgp(productRevenue)}</strong>
                        </div>
                        {shippingCost > 0 && (
                          <div>
                            <span className="text-muted-foreground block text-[10px]">شحن (خارج الربح)</span>
                            <strong className="tabular-price text-sky-400">{formatEgp(shippingCost)}</strong>
                          </div>
                        )}
                        {shippingSubsidy > 0 && (
                          <div>
                            <span className="text-muted-foreground block text-[10px]">شحن مجاني متحمّل</span>
                            <strong className="tabular-price text-amber-400">-{formatEgp(shippingSubsidy)}</strong>
                          </div>
                        )}
                        <div>
                          <span className="text-muted-foreground block text-[10px]">التكلفة (COGS)</span>
                          <strong className="tabular-price text-muted-foreground">{formatEgp(cogs)}</strong>
                        </div>
                        <div>
                          <span className="text-muted-foreground block text-[10px]">صافي الربح</span>
                          <strong
                            className={cn(
                              "tabular-price",
                              profit >= 0 ? "text-emerald-400" : "text-destructive"
                            )}
                          >
                            {formatEgp(profit)}
                          </strong>
                        </div>
                      </div>
                    </div>
                  )
                )}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* SUBVIEW 5: Operating Expenses (Immediate Atomic Save) */}
      {subView === "expenses" && (
        <Card className="border-primary/20">
          <CardContent className="p-5 space-y-5">
            <div>
              <h3 className="font-serif text-base sm:text-lg font-extrabold text-primary">
                المصاريف التشغيلية (تُحفظ فوراً وتُخصم تلقائياً من صافي الربح)
              </h3>
              <p className="text-xs text-muted-foreground">
                سجّل مصاريف الإعلانات، التغليف، الشحن، أو أي مصاريف أخرى للحصول على صافي ربح حقيقي ودقيق
              </p>
            </div>

            <form
              onSubmit={handleAddExpense}
              className="grid grid-cols-1 gap-3 sm:grid-cols-[1.4fr_1fr_0.9fr_0.9fr_auto]"
            >
              <Input
                value={expenseTitle}
                onChange={(e) => setExpenseTitle(e.target.value)}
                placeholder="بيان المصروف (مثال: إعلانات إنستغرام)"
                className="h-10 rounded-xl bg-background/70"
                required
              />
              <select
                value={expenseCategory}
                onChange={(e) => setExpenseCategory(e.target.value)}
                className="h-10 rounded-xl border border-input bg-background/70 px-3 text-xs font-semibold"
              >
                {EXPENSE_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
              <Input
                type="number"
                min={1}
                value={expenseAmount}
                onChange={(e) => setExpenseAmount(e.target.value)}
                placeholder="المبلغ (ج.م)"
                className="h-10 rounded-xl bg-background/70"
                required
              />
              <Input
                type="date"
                value={expenseDate}
                onChange={(e) => setExpenseDate(e.target.value)}
                className="h-10 rounded-xl bg-background/70"
              />
              <button
                type="submit"
                disabled={addExpenseMutation.isPending}
                className="btn-luxury-gold inline-flex h-10 items-center justify-center gap-1.5 rounded-xl px-5 text-sm disabled:opacity-60"
              >
                <Plus className="size-4" />
                {addExpenseMutation.isPending ? "حفظ..." : "إضافة وحفظ"}
              </button>
            </form>

            {state.expenses.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">
                مفيش مصاريف مسجلة لسه.
              </p>
            ) : (
              <div className="space-y-2">
                {state.expenses.map((ex) => (
                  <div
                    key={ex.id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-primary/15 bg-background/70 p-3"
                  >
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-bold text-sm">{ex.title}</p>
                        {ex.category && (
                          <Badge variant="outline" className="text-[10px]">
                            {ex.category}
                          </Badge>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground">{ex.date}</p>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="tabular-price font-extrabold text-destructive">
                        -{formatEgp(ex.amount)}
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleDeleteExpense(ex.id)}
                        className="rounded-lg p-1.5 text-muted-foreground hover:bg-destructive/15 hover:text-destructive"
                        aria-label="حذف المصروف"
                      >
                        <Trash2 className="size-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
