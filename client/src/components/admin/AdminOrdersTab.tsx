import { useState, useMemo, useEffect } from "react";
import { Link } from "wouter";
import {
  AlertTriangle,
  CheckCircle,
  Download,
  ExternalLink,
  Eye,
  MapPin,
  MessageCircle,
  MoreHorizontal,
  Package,
  Pencil,
  Phone,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
  TrendingUp,
  User,
} from "lucide-react";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { broadcastStorefrontUpdate } from "@/lib/instantNavigation";
import { exportOrdersToCsv, printOrderInvoice } from "@/lib/orderExports";
import { EGYPT_GOVERNORATES } from "@shared/egyptShipping";
import {
  PACK_OPTIONS,
  formatPackWithFlavor,
  getPackUnitPrice,
} from "@shared/packPricing";
import { toast } from "sonner";
import {
  formatAdminDate,
  formatAdminPrice,
  formatWhatsAppPhone,
  orderStatusConfig,
  paymentMethodConfig,
} from "./adminTypes";

export type AdminOrder = {
  id: number;
  userId: number;
  status:
    | "pending"
    | "awaiting_payment"
    | "confirmed"
    | "shipped"
    | "delivered"
    | "returned"
    | "cancelled";
  total: number;
  subtotal?: number;
  shippingCost?: number;
  discountAmount?: number;
  couponCode?: string | null;
  paymentReceiptUrl?: string | null;
  paymentReference?: string | null;
  shippingName: string;
  shippingPhone: string;
  shippingCity: string;
  shippingAddress: string;
  shippingZip: string | null;
  shippingNotes: string | null;
  paymentMethod: string;
  createdAt: Date;
  userName: string | null;
  items: {
    id: number;
    orderId: number;
    productId: number;
    quantity: number;
    size: string;
    price: number;
    productName: string;
    imageUrl: string;
  }[];
};

const ORDERS_PAGE_SIZE = 20;

interface AdminOrdersTabProps {
  orders: AdminOrder[] | undefined;
  isLoading: boolean;
  isFetching: boolean;
  refetch: () => void;
  unreadOrderIds: Set<number>;
  highlightedOrderId: number | null;
  onMarkSeen: (id: number) => void;
}

export function AdminOrdersTab({
  orders,
  isLoading,
  isFetching,
  refetch,
  unreadOrderIds,
  highlightedOrderId,
  onMarkSeen,
}: AdminOrdersTabProps) {
  const utils = trpc.useUtils();
  const { data: catalogProducts = [] } = trpc.admin.products.useQuery();
  const [filterStatus, setFilterStatus] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [currentPage, setCurrentPage] = useState(1);

  // Receipt Preview Modal
  const [receiptPreview, setReceiptPreview] = useState<{
    orderId: number;
    url: string;
    reference?: string | null;
  } | null>(null);

  // POS Quick Manual Order Dialog state
  const [posOpen, setPosOpen] = useState(false);
  const [posForm, setPosForm] = useState({
    customerName: "",
    customerPhone: "",
    city: "القاهرة",
    address: "",
    notes: "",
    paymentMethod: "cod" as "cod" | "instapay" | "vodafone_cash",
    status: "confirmed" as
      | "pending"
      | "awaiting_payment"
      | "confirmed"
      | "shipped"
      | "delivered",
    customDiscount: 0,
    shippingCost: 0,
  });
  const [posItems, setPosItems] = useState<
    Array<{
      productId: number;
      packLabel: string;
      flavor: string;
      quantity: number;
    }>
  >([]);
  const [posPickProductId, setPosPickProductId] = useState<number>(0);

  // Edit Order Details Dialog state
  const [editingOrder, setEditingOrder] = useState<AdminOrder | null>(null);
  const [editOrderForm, setEditOrderForm] = useState({
    shippingName: "",
    shippingPhone: "",
    shippingCity: "",
    shippingAddress: "",
    shippingNotes: "",
  });

  // Pre-launch Reset Test Orders Dialog state
  const [resetOrdersOpen, setResetOrdersOpen] = useState(false);
  const [resetOrdersRestoreStock, setResetOrdersRestoreStock] = useState(false);
  const [resetOrdersCoupons, setResetOrdersCoupons] = useState(true);
  const [resetOrdersCarts, setResetOrdersCarts] = useState(true);

  const resetTestOrdersMutation = trpc.admin.resetTestOrders.useMutation({
    onSuccess: async (res) => {
      setResetOrdersOpen(false);
      refetch();
      broadcastStorefrontUpdate();
      await Promise.all([
        utils.admin.orders.invalidate(undefined, { refetchType: "all" }),
        utils.admin.pendingOrdersCount.invalidate(undefined, {
          refetchType: "all",
        }),
        utils.admin.products.invalidate(undefined, { refetchType: "all" }),
        utils.admin.getAccounting.invalidate(undefined, { refetchType: "all" }),
        utils.admin.inventoryMovements.invalidate(undefined, {
          refetchType: "all",
        }),
        utils.admin.customers.invalidate(undefined, { refetchType: "all" }),
        utils.admin.coupons.invalidate(undefined, { refetchType: "all" }),
        utils.admin.aiCommanderBriefing.invalidate(undefined, {
          refetchType: "all",
        }),
        utils.products.all.invalidate(undefined, { refetchType: "all" }),
      ]);
      toast.success(
        `تم تصفير ${res.deletedOrdersCount} طلب تجريبي بنجاح وإعادة الترقيم ليبدأ أول طلب حقيقي من #1 ✨`
      );
    },
    onError: (err) =>
      toast.error(err.message || "تعذر تصفير الطلبات التجريبية"),
  });

  const updateStatusMutation = trpc.admin.updateOrderStatus.useMutation({
    onSuccess: async (_, vars) => {
      onMarkSeen(vars.orderId);
      refetch();
      broadcastStorefrontUpdate();
      await Promise.all([
        utils.admin.products.invalidate(undefined, { refetchType: "all" }),
        utils.admin.getAccounting.invalidate(undefined, { refetchType: "all" }),
        utils.admin.inventoryMovements.invalidate(undefined, {
          refetchType: "all",
        }),
        utils.admin.customers.invalidate(undefined, { refetchType: "all" }),
        utils.admin.pendingOrdersCount.invalidate(undefined, {
          refetchType: "all",
        }),
        utils.products.all.invalidate(undefined, { refetchType: "all" }),
      ]);
      if (vars.status === "cancelled" || vars.status === "returned") {
        toast.success(
          vars.status === "returned"
            ? `تم تسجيل الطلب #${vars.orderId} كمرتجع بعد الشحن وإعادة الكميات للمخزون`
            : `تم إلغاء الطلب #${vars.orderId} وإرجاع الكميات للمخزون تلقائياً`
        );
      } else {
        toast.success(
          `تم تحديث حالة الطلب #${vars.orderId} ومزامنة المخزون والحسابات`
        );
      }
    },
    onError: (err) => toast.error(err.message || "حصل خطأ أثناء تحديث الحالة."),
  });

  const updateOrderDetailsMutation = trpc.admin.updateOrderDetails.useMutation({
    onSuccess: async () => {
      toast.success("تم تحديث بيانات الطلب والعميل بنجاح");
      setEditingOrder(null);
      refetch();
    },
    onError: (err) => toast.error(err.message || "تعذر تعديل بيانات الطلب"),
  });

  const createManualOrderMutation = trpc.admin.createManualOrder.useMutation({
    onSuccess: async (created) => {
      toast.success(`تم تسجيل الطلب اليدوي #${created.id} وخصم المخزون بنجاح`);
      setPosOpen(false);
      setPosItems([]);
      setPosForm({
        customerName: "",
        customerPhone: "",
        city: "القاهرة",
        address: "",
        notes: "",
        paymentMethod: "cod",
        status: "confirmed",
        customDiscount: 0,
        shippingCost: 0,
      });
      refetch();
      broadcastStorefrontUpdate();
      await Promise.all([
        utils.admin.products.invalidate(undefined, { refetchType: "all" }),
        utils.admin.getAccounting.invalidate(undefined, { refetchType: "all" }),
        utils.admin.inventoryMovements.invalidate(undefined, {
          refetchType: "all",
        }),
        utils.admin.customers.invalidate(undefined, { refetchType: "all" }),
        utils.products.all.invalidate(undefined, { refetchType: "all" }),
      ]);
    },
    onError: (err) => toast.error(err.message || "تعذر تسجيل الطلب اليدوي"),
  });

  useEffect(() => {
    setCurrentPage(1);
  }, [filterStatus, searchQuery]);

  useEffect(() => {
    if (!highlightedOrderId) return;
    setFilterStatus("all");
    setSearchQuery("");
    setCurrentPage(1);
    const el = document.getElementById(`admin-order-${highlightedOrderId}`);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [highlightedOrderId]);

  const statusCounts = useMemo(() => {
    const list = orders ?? [];
    return {
      all: list.length,
      awaiting_payment: list.filter((o) => o.status === "awaiting_payment")
        .length,
      pending: list.filter((o) => o.status === "pending").length,
      confirmed: list.filter((o) => o.status === "confirmed").length,
      shipped: list.filter((o) => o.status === "shipped").length,
      delivered: list.filter((o) => o.status === "delivered").length,
      returned: list.filter((o) => o.status === "returned").length,
      cancelled: list.filter((o) => o.status === "cancelled").length,
    };
  }, [orders]);

  const activeRevenue = useMemo(() => {
    return (orders ?? [])
      .filter((o) => o.status !== "cancelled" && o.status !== "returned")
      .reduce((sum, o) => sum + Math.max(0, o.total - (o.shippingCost ?? 0)), 0);
  }, [orders]);

  const filteredOrders = useMemo(() => {
    const list = orders ?? [];
    const q = searchQuery.trim().toLowerCase();
    return list.filter((o) => {
      const matchesStatus = filterStatus === "all" || o.status === filterStatus;
      const matchesQuery =
        !q ||
        String(o.id).includes(q) ||
        o.shippingName.toLowerCase().includes(q) ||
        o.shippingPhone.toLowerCase().includes(q) ||
        o.shippingCity.toLowerCase().includes(q) ||
        (o.userName?.toLowerCase().includes(q) ?? false);
      return matchesStatus && matchesQuery;
    });
  }, [orders, filterStatus, searchQuery]);

  const totalPages = Math.max(
    1,
    Math.ceil(filteredOrders.length / ORDERS_PAGE_SIZE)
  );
  const safePage = Math.min(currentPage, totalPages);
  const paginatedOrders = useMemo(() => {
    const start = (safePage - 1) * ORDERS_PAGE_SIZE;
    return filteredOrders.slice(start, start + ORDERS_PAGE_SIZE);
  }, [filteredOrders, safePage]);

  const posCatalogById = useMemo(
    () => new Map(catalogProducts.map((p) => [p.id, p])),
    [catalogProducts]
  );
  const posSubtotal = useMemo(() => {
    return posItems.reduce((sum, it) => {
      const p = posCatalogById.get(it.productId);
      if (!p) return sum;
      const unit = getPackUnitPrice(
        formatPackWithFlavor(it.packLabel, it.flavor),
        p.price,
        p.allowPackDiscount !== false
      );
      return sum + unit * it.quantity;
    }, 0);
  }, [posItems, posCatalogById]);
  const posTotal = Math.max(
    0,
    posSubtotal - posForm.customDiscount + posForm.shippingCost
  );

  const nextActionMap: Record<
    string,
    { label: string; nextStatus: AdminOrder["status"] }
  > = {
    awaiting_payment: {
      label: "تأكيد استلام التحويل",
      nextStatus: "confirmed",
    },
    pending: { label: "تأكيد الطلب", nextStatus: "confirmed" },
    confirmed: { label: "تم الشحن", nextStatus: "shipped" },
    shipped: { label: "تم التوصيل", nextStatus: "delivered" },
  };

  const openPosModal = () => {
    if (catalogProducts.length > 0 && posItems.length === 0) {
      const first =
        catalogProducts.find((p) => p.stock > 0) || catalogProducts[0];
      if (first) {
        setPosPickProductId(first.id);
        setPosItems([
          {
            productId: first.id,
            packLabel: PACK_OPTIONS[0].label,
            flavor: first.flavors?.[0] || "",
            quantity: 1,
          },
        ]);
      }
    }
    setPosOpen(true);
  };

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Compact Executive Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-2.5 sm:gap-3">
        <Card className="col-span-2 lg:col-span-1 rounded-2xl border-primary/30 bg-gradient-to-br from-primary/12 via-card to-card">
          <CardContent className="p-3.5">
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-medium text-muted-foreground">
                مبيعات المنتجات
              </p>
              <TrendingUp className="size-4 text-primary" />
            </div>
            <p className="font-serif text-xl font-extrabold mt-1 text-primary tabular-price">
              {formatAdminPrice(activeRevenue)}
            </p>
          </CardContent>
        </Card>

        {[
          {
            label: "قيد المراجعة",
            count: statusCounts.pending + statusCounts.awaiting_payment,
            tone: "text-amber-500",
            target: "pending",
          },
          {
            label: "تم التأكيد",
            count: statusCounts.confirmed,
            tone: "text-blue-500",
            target: "confirmed",
          },
          {
            label: "تم الشحن",
            count: statusCounts.shipped,
            tone: "text-purple-500",
            target: "shipped",
          },
          {
            label: "تم التوصيل",
            count: statusCounts.delivered,
            tone: "text-emerald-500",
            target: "delivered",
          },
        ].map((stat) => (
          <button
            key={stat.label}
            type="button"
            onClick={() => setFilterStatus(stat.target)}
            className="text-right"
          >
            <Card className="h-full rounded-2xl border-border/70 hover:border-primary/40 transition-colors">
              <CardContent className="p-3.5">
                <p className="text-[11px] text-muted-foreground">
                  {stat.label}
                </p>
                <p
                  className={`font-serif text-xl font-extrabold mt-1 tabular-price ${stat.tone}`}
                >
                  {stat.count}
                </p>
              </CardContent>
            </Card>
          </button>
        ))}
      </div>

      {/* Clean Search & Action Bar */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
        <div className="relative flex-1">
          <Search className="absolute right-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="ابحث برقم الطلب، اسم العميل، الموبايل، أو المحافظة..."
            className="pr-9 h-10 rounded-xl bg-card"
          />
        </div>

        <div className="flex items-center gap-2">
          <Button
            onClick={openPosModal}
            className="btn-luxury-gold h-10 rounded-xl px-4 text-xs font-extrabold flex-1 sm:flex-initial gap-1.5"
          >
            <Plus className="size-4" />
            بيع يدوي سريع (POS)
          </Button>

          <Button
            variant="outline"
            size="icon"
            onClick={() => refetch()}
            disabled={isFetching}
            className="size-10 rounded-xl shrink-0"
            title="تحديث الطلبات"
            aria-label="تحديث الطلبات"
          >
            <RefreshCw
              className={`size-4 ${isFetching ? "animate-spin text-primary" : ""}`}
            />
          </Button>

          <DropdownMenu dir="rtl">
            <DropdownMenuTrigger asChild>
              <Button
                variant="outline"
                size="icon"
                className="size-10 rounded-xl shrink-0"
                aria-label="إجراءات إضافية للطلبات"
              >
                <MoreHorizontal className="size-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
              <DropdownMenuItem
                disabled={filteredOrders.length === 0}
                onClick={() => {
                  exportOrdersToCsv(filteredOrders);
                  toast.success(
                    `تم تصدير ${filteredOrders.length} طلب إلى ملف Excel/CSV`
                  );
                }}
              >
                <Download className="ml-2 size-4 text-primary" />
                تصدير الطلبات (Excel/CSV)
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onClick={() => setResetOrdersOpen(true)}
                className="text-destructive focus:text-destructive"
              >
                <RotateCcw className="ml-2 size-4" />
                تصفير الطلبات التجريبية
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {/* Single-Row Scrollable Status Filter Chips */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar -mx-1 px-1">
        {[
          { key: "all", label: "الكل" },
          { key: "awaiting_payment", label: "مراجعة التحويل" },
          { key: "pending", label: "قيد الانتظار" },
          { key: "confirmed", label: "تم التأكيد" },
          { key: "shipped", label: "تم الشحن" },
          { key: "delivered", label: "تم التوصيل" },
          { key: "returned", label: "مرتجع" },
          { key: "cancelled", label: "ملغي" },
        ].map((tab) => {
          const count = statusCounts[tab.key as keyof typeof statusCounts];
          const active = filterStatus === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setFilterStatus(tab.key)}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-bold shrink-0 transition-all ${
                active
                  ? "border-primary bg-primary text-primary-foreground shadow-sm"
                  : "border-border bg-card text-foreground/80 hover:border-primary/40"
              }`}
            >
              <span>{tab.label}</span>
              <span
                className={`rounded-full px-1.5 py-0.5 text-[10px] leading-none ${
                  active
                    ? "bg-black/20 text-primary-foreground"
                    : "bg-muted text-muted-foreground"
                }`}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Orders Feed */}
      {isLoading ? (
        <div className="space-y-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <Card key={i} className="rounded-2xl animate-pulse">
              <CardContent className="p-5">
                <div className="h-5 bg-muted rounded w-1/3 mb-3" />
                <div className="h-4 bg-muted rounded w-1/2 mb-2" />
                <div className="h-4 bg-muted rounded w-1/4" />
              </CardContent>
            </Card>
          ))}
        </div>
      ) : filteredOrders.length === 0 ? (
        <div className="py-16 text-center rounded-2xl border border-dashed border-border bg-card/40">
          <Package className="mx-auto mb-3 size-11 opacity-30" />
          <p className="text-sm font-semibold text-muted-foreground">
            لا توجد طلبات مطابقة للفلتر الحالي
          </p>
        </div>
      ) : (
        <div className="space-y-3.5">
          {paginatedOrders.map((order) => {
            const config =
              orderStatusConfig[order.status] || orderStatusConfig.pending;
            const StatusIcon = config.icon;
            const paymentInfo =
              paymentMethodConfig[order.paymentMethod] ||
              paymentMethodConfig.cod;
            const PaymentIcon = paymentInfo.icon;
            const isUnread = unreadOrderIds.has(order.id);
            const isHighlighted = highlightedOrderId === order.id;
            const quickNext = nextActionMap[order.status];
            const waPhone = formatWhatsAppPhone(order.shippingPhone);
            const waMessage = encodeURIComponent(
              `أهلاً ${order.shippingName}، بخصوص طلبك رقم #${order.id} من A2Z بإجمالي ${order.total} ج.م`
            );

            return (
              <Card
                key={order.id}
                id={`admin-order-${order.id}`}
                onClick={() => isUnread && onMarkSeen(order.id)}
                className={`rounded-2xl overflow-hidden transition-all ${
                  isHighlighted
                    ? "border-primary ring-2 ring-primary/30 shadow-lg"
                    : isUnread
                      ? "border-primary/60 bg-primary/[0.03]"
                      : "border-border/70 hover:border-primary/25"
                }`}
              >
                <CardContent className="p-4 sm:p-5 space-y-3.5">
                  {/* Card Top Bar */}
                  <div className="flex flex-wrap items-start justify-between gap-2.5">
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-serif text-base sm:text-lg font-extrabold">
                          طلب #{order.id}
                        </span>
                        <Badge
                          variant="outline"
                          className={`gap-1 text-[11px] font-bold ${config.color}`}
                        >
                          <StatusIcon className="size-3" />
                          {config.label}
                        </Badge>
                        <Badge
                          variant="outline"
                          className={`gap-1 text-[11px] ${paymentInfo.color}`}
                        >
                          <PaymentIcon className="size-3" />
                          {paymentInfo.label}
                        </Badge>
                        {isUnread && (
                          <Badge className="bg-destructive text-destructive-foreground animate-pulse text-[10px]">
                            جديد
                          </Badge>
                        )}
                      </div>
                      <p className="text-[11px] text-muted-foreground">
                        {formatAdminDate(order.createdAt)}
                      </p>
                    </div>

                    {/* Quick Secondary Controls */}
                    <div className="flex items-center gap-1.5">
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-8 px-2.5 rounded-xl text-xs"
                        onClick={(e) => {
                          e.stopPropagation();
                          printOrderInvoice(order);
                        }}
                      >
                        <Printer className="ml-1 size-3.5 text-primary" />
                        <span className="hidden xs:inline">فاتورة</span>
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-8 px-2.5 rounded-xl text-xs"
                        onClick={(e) => {
                          e.stopPropagation();
                          setEditingOrder(order);
                          setEditOrderForm({
                            shippingName: order.shippingName,
                            shippingPhone: order.shippingPhone,
                            shippingCity: order.shippingCity,
                            shippingAddress: order.shippingAddress,
                            shippingNotes: order.shippingNotes || "",
                          });
                        }}
                      >
                        <Pencil className="ml-1 size-3.5" />
                        تعديل
                      </Button>
                      <Link href={`/orders/${order.id}`}>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="size-8 rounded-xl"
                          title="صفحة تتبع الطلب"
                        >
                          <ExternalLink className="size-3.5" />
                        </Button>
                      </Link>
                    </div>
                  </div>

                  {/* Customer Info Compact Strip */}
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 p-3 rounded-xl bg-muted/35 border border-border/40 text-xs sm:text-sm">
                    <div className="flex items-center gap-2 min-w-0">
                      <User className="size-4 text-primary shrink-0" />
                      <div className="min-w-0">
                        <p className="font-bold truncate">
                          {order.shippingName}
                        </p>
                        {order.userName &&
                          order.userName !== order.shippingName && (
                            <p className="text-[11px] text-muted-foreground truncate">
                              الحساب: {order.userName}
                            </p>
                          )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 flex-wrap">
                      <Phone className="size-4 text-primary shrink-0" />
                      <a
                        href={`tel:${order.shippingPhone}`}
                        onClick={(e) => e.stopPropagation()}
                        className="font-mono text-xs sm:text-sm font-semibold hover:underline"
                        dir="ltr"
                      >
                        {order.shippingPhone}
                      </a>
                      <a
                        href={`https://wa.me/${waPhone}?text=${waMessage}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-bold text-emerald-500 hover:bg-emerald-500/25"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <MessageCircle className="size-3" />
                        واتساب
                      </a>
                    </div>

                    <div className="flex items-start gap-2 min-w-0">
                      <MapPin className="size-4 text-primary shrink-0 mt-0.5" />
                      <p className="text-xs leading-relaxed">
                        <span className="font-bold">{order.shippingCity}</span>{" "}
                        — {order.shippingAddress}
                      </p>
                    </div>
                  </div>

                  {/* Ordered Items */}
                  <div className="space-y-2">
                    {order.items.map((item) => (
                      <div
                        key={item.id}
                        className="flex items-center justify-between gap-3 text-xs sm:text-sm border-b border-border/35 pb-2 last:border-b-0 last:pb-0"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <img
                            src={item.imageUrl}
                            alt={item.productName}
                            className="size-11 rounded-xl object-contain bg-muted/50 p-0.5 border border-border/50 shrink-0"
                          />
                          <div className="min-w-0">
                            <p className="font-semibold truncate">
                              {item.productName}
                            </p>
                            <p className="text-[11px] text-muted-foreground">
                              {item.size} × {item.quantity} (
                              {formatAdminPrice(item.price)})
                            </p>
                          </div>
                        </div>
                        <span className="font-bold shrink-0 tabular-price">
                          {formatAdminPrice(item.price * item.quantity)}
                        </span>
                      </div>
                    ))}
                  </div>

                  {/* Notes & Payment Receipt */}
                  {(order.shippingNotes ||
                    order.paymentReference ||
                    order.paymentReceiptUrl) && (
                    <div className="space-y-2">
                      {order.shippingNotes && (
                        <p className="text-xs text-amber-500 bg-amber-500/8 border border-amber-500/20 rounded-xl px-3 py-2">
                          ملاحظات العميل: {order.shippingNotes}
                        </p>
                      )}
                      {(order.paymentReference || order.paymentReceiptUrl) && (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/25 bg-primary/5 px-3 py-2 text-xs">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-bold text-primary">
                              إيصال التحويل:
                            </span>
                            {order.paymentReference && (
                              <span
                                className="font-mono text-foreground"
                                dir="ltr"
                              >
                                {order.paymentReference}
                              </span>
                            )}
                          </div>
                          {order.paymentReceiptUrl && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={(e) => {
                                e.stopPropagation();
                                setReceiptPreview({
                                  orderId: order.id,
                                  url: order.paymentReceiptUrl!,
                                  reference: order.paymentReference,
                                });
                              }}
                              className="h-7 rounded-lg border-primary/35 text-[11px] font-bold text-primary"
                            >
                              <Eye className="ml-1 size-3" />
                              معاينة الإيصال
                            </Button>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Footer Totals + Primary Status Controls */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-border/50">
                    <div>
                      <div className="flex items-baseline gap-2">
                        <span className="text-xs text-muted-foreground">
                          الإجمالي:
                        </span>
                        <span className="font-serif text-lg sm:text-xl font-extrabold text-primary tabular-price">
                          {formatAdminPrice(order.total)}
                        </span>
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-muted-foreground">
                        {typeof order.subtotal === "number" && (
                          <span>فرعي: {formatAdminPrice(order.subtotal)}</span>
                        )}
                        {typeof order.shippingCost === "number" && (
                          <span>
                            شحن:{" "}
                            {order.shippingCost === 0
                              ? "مجاني"
                              : formatAdminPrice(order.shippingCost)}
                          </span>
                        )}
                        {typeof order.discountAmount === "number" &&
                          order.discountAmount > 0 && (
                            <span className="text-emerald-500 font-semibold">
                              خصم{order.couponCode ? ` (${order.couponCode})` : ""}
                              : -{formatAdminPrice(order.discountAmount)}
                            </span>
                          )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      {quickNext && (
                        <Button
                          size="sm"
                          disabled={updateStatusMutation.isPending}
                          onClick={(e) => {
                            e.stopPropagation();
                            updateStatusMutation.mutate({
                              orderId: order.id,
                              status: quickNext.nextStatus,
                            });
                          }}
                          className="btn-luxury-gold h-9 rounded-xl px-3.5 text-xs font-extrabold flex-1 sm:flex-initial"
                        >
                          <CheckCircle className="ml-1.5 size-3.5" />
                          {quickNext.label}
                        </Button>
                      )}
                      <Select
                        value={order.status}
                        onValueChange={(value) => {
                          updateStatusMutation.mutate({
                            orderId: order.id,
                            status: value as AdminOrder["status"],
                          });
                        }}
                      >
                        <SelectTrigger
                          className="h-9 w-[155px] rounded-xl text-xs"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="awaiting_payment">
                            مراجعة التحويل
                          </SelectItem>
                          <SelectItem value="pending">قيد الانتظار</SelectItem>
                          <SelectItem value="confirmed">تم التأكيد</SelectItem>
                          <SelectItem value="shipped">تم الشحن</SelectItem>
                          <SelectItem value="delivered">تم التوصيل</SelectItem>
                          <SelectItem value="returned">
                            مرتجع بعد الشحن
                          </SelectItem>
                          <SelectItem value="cancelled">ملغي</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          })}

          {totalPages > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-primary/20 bg-card px-4 py-3 text-xs">
              <span className="text-muted-foreground tabular-price">
                عرض {(safePage - 1) * ORDERS_PAGE_SIZE + 1} –{" "}
                {Math.min(safePage * ORDERS_PAGE_SIZE, filteredOrders.length)} من
                أصل {filteredOrders.length} طلب
              </span>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  className="h-8 rounded-lg"
                  disabled={safePage <= 1}
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                >
                  السابق
                </Button>
                <span className="font-bold tabular-price">
                  {safePage} / {totalPages}
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-8 rounded-lg"
                  disabled={safePage >= totalPages}
                  onClick={() =>
                    setCurrentPage((p) => Math.min(totalPages, p + 1))
                  }
                >
                  التالي
                </Button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Receipt Image Lightbox Modal */}
      <Dialog
        open={!!receiptPreview}
        onOpenChange={(open) => !open && setReceiptPreview(null)}
      >
        <DialogContent className="max-w-lg" dir="rtl">
          <DialogHeader>
            <DialogTitle className="font-serif text-lg">
              إيصال تحويل الطلب #{receiptPreview?.orderId}
            </DialogTitle>
            {receiptPreview?.reference && (
              <DialogDescription dir="ltr" className="font-mono text-right">
                المرجع: {receiptPreview.reference}
              </DialogDescription>
            )}
          </DialogHeader>
          {receiptPreview && (
            <div className="space-y-3">
              <div className="overflow-hidden rounded-xl border border-border bg-black/80">
                <img
                  src={receiptPreview.url}
                  alt="صورة إيصال التحويل"
                  className="w-full max-h-[62vh] object-contain"
                />
              </div>
              <div className="flex justify-end gap-2">
                <a
                  href={receiptPreview.url}
                  target="_blank"
                  rel="noreferrer"
                >
                  <Button variant="outline" size="sm" className="rounded-xl">
                    <ExternalLink className="ml-1.5 size-3.5" />
                    فتح بالحجم الكامل
                  </Button>
                </a>
                <Button
                  size="sm"
                  className="rounded-xl"
                  onClick={() => setReceiptPreview(null)}
                >
                  إغلاق
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Reset Test Orders Confirmation Dialog */}
      <Dialog
        open={resetOrdersOpen}
        onOpenChange={(o) =>
          !resetTestOrdersMutation.isPending && setResetOrdersOpen(o)
        }
      >
        <DialogContent className="max-w-lg" dir="rtl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 font-serif text-lg font-extrabold text-destructive">
              <RotateCcw className="size-5" />
              تصفير جميع الطلبات التجريبية والبدء من #1
            </DialogTitle>
            <DialogDescription className="text-right text-xs leading-relaxed">
              هذا الإجراء يمسح كل الطلبات التجريبية الحالية ({statusCounts.all}{" "}
              طلب) وإيصالاتها، ويعيد ترقيم الطلبات ليبدأ أول طلب حقيقي من{" "}
              <strong>#1</strong>.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-2.5 text-xs">
            <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-border bg-background/60 p-3">
              <input
                type="checkbox"
                checked={resetOrdersCoupons}
                onChange={(e) => setResetOrdersCoupons(e.target.checked)}
                className="mt-0.5 accent-primary"
              />
              <span>
                <strong className="block text-foreground">
                  تصفير عدّاد استخدامات الكوبونات (usedCount = 0)
                </strong>
                <span className="text-[11px] text-muted-foreground">
                  حتى لا تُحسب تجاربك السابقة من الحد الأقصى للكوبونات.
                </span>
              </span>
            </label>

            <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-border bg-background/60 p-3">
              <input
                type="checkbox"
                checked={resetOrdersCarts}
                onChange={(e) => setResetOrdersCarts(e.target.checked)}
                className="mt-0.5 accent-primary"
              />
              <span>
                <strong className="block text-foreground">
                  مسح السلات التجريبية المفتوحة
                </strong>
                <span className="text-[11px] text-muted-foreground">
                  ينظف السلات القديمة من فترة التجربة.
                </span>
              </span>
            </label>

            <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-border bg-background/60 p-3">
              <input
                type="checkbox"
                checked={resetOrdersRestoreStock}
                onChange={(e) => setResetOrdersRestoreStock(e.target.checked)}
                className="mt-0.5 accent-primary"
              />
              <span>
                <strong className="block text-foreground">
                  استرجاع كميات الطلبات التجريبية إلى المخزون
                </strong>
                <span className="text-[11px] text-muted-foreground">
                  اتركه غير مُفعّل إذا كنت ضبطت كميات المخزون الفعلية يدوياً بالفعل.
                </span>
              </span>
            </label>

            <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-3 text-[11.5px] text-amber-500 leading-relaxed">
              <strong className="flex items-center gap-1.5 font-extrabold mb-0.5">
                <AlertTriangle className="size-4 shrink-0" />
                تنبيه مهم:
              </strong>
              سيتم حذف كل الطلبات الموجودة نهائياً. منتجاتك، أسعارك، وإعدادات المتجر لن تُمس نهائياً.
            </div>
          </div>

          <DialogFooter className="gap-2 sm:justify-start">
            <Button
              type="button"
              variant="destructive"
              disabled={resetTestOrdersMutation.isPending}
              onClick={() =>
                resetTestOrdersMutation.mutate({
                  confirmPhrase: "RESET_ORDERS",
                  restoreStockFromOrders: resetOrdersRestoreStock,
                  resetCouponUsage: resetOrdersCoupons,
                  clearCarts: resetOrdersCarts,
                })
              }
              className="rounded-xl px-5 font-extrabold"
            >
              {resetTestOrdersMutation.isPending ? (
                <>
                  <RefreshCw className="ml-1.5 size-4 animate-spin" />
                  جاري التصفير...
                </>
              ) : (
                <>
                  <Trash2 className="ml-1.5 size-4" />
                  تأكيد المسح والبدء من #1 ✓
                </>
              )}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={resetTestOrdersMutation.isPending}
              onClick={() => setResetOrdersOpen(false)}
              className="rounded-xl"
            >
              إلغاء
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* POS Quick Manual Order Dialog */}
      <Dialog open={posOpen} onOpenChange={setPosOpen}>
        <DialogContent
          className="max-w-2xl max-h-[90vh] overflow-y-auto"
          dir="rtl"
        >
          <DialogHeader>
            <DialogTitle className="font-serif text-lg sm:text-xl text-primary">
              تسجيل طلب بيع يدوي سريع (POS — واتساب / هاتف)
            </DialogTitle>
          </DialogHeader>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (posItems.length === 0) {
                toast.error("أضف منتجاً واحداً على الأقل");
                return;
              }
              createManualOrderMutation.mutate({
                customerName: posForm.customerName,
                customerPhone: posForm.customerPhone,
                city: posForm.city,
                address: posForm.address,
                notes: posForm.notes || undefined,
                paymentMethod: posForm.paymentMethod,
                status: posForm.status,
                customDiscount: posForm.customDiscount,
                shippingCost: posForm.shippingCost,
                items: posItems.map((it) => ({
                  productId: it.productId,
                  quantity: it.quantity,
                  size: formatPackWithFlavor(it.packLabel, it.flavor),
                })),
              });
            }}
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <Label className="text-xs">اسم العميل *</Label>
                <Input
                  required
                  value={posForm.customerName}
                  onChange={(e) =>
                    setPosForm((p) => ({ ...p, customerName: e.target.value }))
                  }
                  placeholder="الاسم الكامل"
                />
              </div>
              <div>
                <Label className="text-xs">رقم الموبايل *</Label>
                <Input
                  required
                  value={posForm.customerPhone}
                  onChange={(e) =>
                    setPosForm((p) => ({ ...p, customerPhone: e.target.value }))
                  }
                  placeholder="01xxxxxxxxx"
                  dir="ltr"
                />
              </div>
              <div>
                <Label className="text-xs">المحافظة *</Label>
                <select
                  value={posForm.city}
                  onChange={(e) =>
                    setPosForm((p) => ({ ...p, city: e.target.value }))
                  }
                  className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                >
                  {EGYPT_GOVERNORATES.map((g) => (
                    <option key={g.name} value={g.name}>
                      {g.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <Label className="text-xs">العنوان التفصيلي *</Label>
                <Input
                  required
                  value={posForm.address}
                  onChange={(e) =>
                    setPosForm((p) => ({ ...p, address: e.target.value }))
                  }
                  placeholder="الشارع، الدور، علامة مميزة"
                />
              </div>
            </div>

            {/* POS Product Picker */}
            <div className="rounded-xl border border-primary/25 bg-primary/5 p-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Label className="text-xs font-extrabold text-primary">
                  أصناف الطلب
                </Label>
                <div className="flex items-center gap-2 w-full sm:w-auto">
                  <select
                    value={posPickProductId}
                    onChange={(e) =>
                      setPosPickProductId(Number(e.target.value))
                    }
                    className="h-8 flex-1 sm:max-w-[220px] rounded-md border border-input bg-background px-2 text-xs"
                  >
                    {catalogProducts.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.stock} متاح)
                      </option>
                    ))}
                  </select>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-8 text-xs shrink-0"
                    onClick={() => {
                      const prod =
                        catalogProducts.find(
                          (p) => p.id === posPickProductId
                        ) || catalogProducts[0];
                      if (!prod) return;
                      setPosItems((prev) => [
                        ...prev,
                        {
                          productId: prod.id,
                          packLabel: PACK_OPTIONS[0].label,
                          flavor: prod.flavors?.[0] || "",
                          quantity: 1,
                        },
                      ]);
                    }}
                  >
                    <Plus className="ml-1 size-3" />
                    إضافة
                  </Button>
                </div>
              </div>

              {posItems.map((it, idx) => {
                const prod = posCatalogById.get(it.productId);
                return (
                  <div
                    key={`${it.productId}-${idx}`}
                    className="grid grid-cols-1 sm:grid-cols-[1.4fr_1fr_0.8fr_70px_auto] gap-2 items-center rounded-lg border border-border bg-card p-2 text-xs"
                  >
                    <span className="font-bold truncate">
                      {prod?.name || `#${it.productId}`}
                    </span>
                    <select
                      value={it.packLabel}
                      onChange={(e) =>
                        setPosItems((prev) =>
                          prev.map((row, i) =>
                            i === idx
                              ? { ...row, packLabel: e.target.value }
                              : row
                          )
                        )
                      }
                      className="h-8 rounded border border-input bg-background px-2"
                    >
                      {(prod?.allowPackDiscount === false
                        ? [PACK_OPTIONS[0]]
                        : PACK_OPTIONS
                      ).map((pk) => (
                        <option key={pk.label} value={pk.label}>
                          {pk.label}
                        </option>
                      ))}
                    </select>
                    {prod && prod.flavors && prod.flavors.length > 0 ? (
                      <select
                        value={it.flavor}
                        onChange={(e) =>
                          setPosItems((prev) =>
                            prev.map((row, i) =>
                              i === idx
                                ? { ...row, flavor: e.target.value }
                                : row
                            )
                          )
                        }
                        className="h-8 rounded border border-input bg-background px-2"
                      >
                        {prod.flavors.map((fl) => (
                          <option key={fl} value={fl}>
                            {fl}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span className="text-[11px] text-muted-foreground text-center">
                        بدون نكهة
                      </span>
                    )}
                    <div className="flex items-center gap-2">
                      <Input
                        type="number"
                        min={1}
                        max={50}
                        value={it.quantity}
                        onChange={(e) =>
                          setPosItems((prev) =>
                            prev.map((row, i) =>
                              i === idx
                                ? {
                                    ...row,
                                    quantity: Math.max(
                                      1,
                                      Number(e.target.value) || 1
                                    ),
                                  }
                                : row
                            )
                          )
                        }
                        className="h-8 text-center"
                      />
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="size-8 text-destructive shrink-0 sm:hidden"
                        onClick={() =>
                          setPosItems((prev) =>
                            prev.filter((_, i) => i !== idx)
                          )
                        }
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </div>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="hidden sm:inline-flex size-8 text-destructive"
                      onClick={() =>
                        setPosItems((prev) => prev.filter((_, i) => i !== idx))
                      }
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
                );
              })}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <Label className="text-xs">طريقة الدفع</Label>
                <select
                  value={posForm.paymentMethod}
                  onChange={(e) =>
                    setPosForm((p) => ({
                      ...p,
                      paymentMethod: e.target.value as
                        | "cod"
                        | "instapay"
                        | "vodafone_cash",
                    }))
                  }
                  className="h-9 w-full rounded-md border border-input bg-background px-2 text-xs"
                >
                  <option value="cod">الدفع عند الاستلام</option>
                  <option value="instapay">إنستاباي</option>
                  <option value="vodafone_cash">فودافون كاش</option>
                </select>
              </div>
              <div>
                <Label className="text-xs">حالة الطلب</Label>
                <select
                  value={posForm.status}
                  onChange={(e) =>
                    setPosForm((p) => ({
                      ...p,
                      status: e.target.value as
                        | "pending"
                        | "awaiting_payment"
                        | "confirmed"
                        | "shipped"
                        | "delivered",
                    }))
                  }
                  className="h-9 w-full rounded-md border border-input bg-background px-2 text-xs"
                >
                  <option value="confirmed">مؤكد</option>
                  <option value="delivered">تم التوصيل (استلام فوري)</option>
                  <option value="shipped">تم الشحن</option>
                  <option value="pending">قيد الانتظار</option>
                </select>
              </div>
              <div>
                <Label className="text-xs">خصم يدوي (ج.م)</Label>
                <Input
                  type="number"
                  min={0}
                  value={posForm.customDiscount}
                  onChange={(e) =>
                    setPosForm((p) => ({
                      ...p,
                      customDiscount: Math.max(0, Number(e.target.value) || 0),
                    }))
                  }
                  className="h-9 text-xs"
                />
              </div>
              <div>
                <Label className="text-xs">الشحن المحصّل (ج.م)</Label>
                <Input
                  type="number"
                  min={0}
                  value={posForm.shippingCost}
                  onChange={(e) =>
                    setPosForm((p) => ({
                      ...p,
                      shippingCost: Math.max(0, Number(e.target.value) || 0),
                    }))
                  }
                  className="h-9 text-xs"
                />
              </div>
            </div>

            <div className="flex items-center justify-between rounded-xl border border-primary/25 bg-card px-4 py-2.5">
              <span className="text-xs text-muted-foreground">
                الإجمالي النهائي للطلب:
              </span>
              <span className="font-serif text-lg font-extrabold text-primary tabular-price">
                {formatAdminPrice(posTotal)}
              </span>
            </div>

            <DialogFooter className="gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setPosOpen(false)}
              >
                إلغاء
              </Button>
              <Button
                type="submit"
                className="btn-luxury-gold font-extrabold"
                disabled={createManualOrderMutation.isPending}
              >
                {createManualOrderMutation.isPending
                  ? "جاري الحفظ..."
                  : "تسجيل الطلب وخصم المخزون"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Edit Order Details Dialog */}
      <Dialog
        open={!!editingOrder}
        onOpenChange={(v) => !v && setEditingOrder(null)}
      >
        <DialogContent className="max-w-md" dir="rtl">
          <DialogHeader>
            <DialogTitle className="font-serif text-lg">
              تعديل بيانات الطلب #{editingOrder?.id}
            </DialogTitle>
          </DialogHeader>
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (!editingOrder) return;
              updateOrderDetailsMutation.mutate({
                orderId: editingOrder.id,
                shippingName: editOrderForm.shippingName,
                shippingPhone: editOrderForm.shippingPhone,
                shippingCity: editOrderForm.shippingCity,
                shippingAddress: editOrderForm.shippingAddress,
                shippingNotes: editOrderForm.shippingNotes || null,
              });
            }}
          >
            <div>
              <Label className="text-xs">اسم العميل</Label>
              <Input
                required
                value={editOrderForm.shippingName}
                onChange={(e) =>
                  setEditOrderForm((p) => ({
                    ...p,
                    shippingName: e.target.value,
                  }))
                }
              />
            </div>
            <div>
              <Label className="text-xs">رقم الموبايل</Label>
              <Input
                required
                value={editOrderForm.shippingPhone}
                onChange={(e) =>
                  setEditOrderForm((p) => ({
                    ...p,
                    shippingPhone: e.target.value,
                  }))
                }
                dir="ltr"
              />
            </div>
            <div>
              <Label className="text-xs">المحافظة</Label>
              <select
                value={editOrderForm.shippingCity}
                onChange={(e) =>
                  setEditOrderForm((p) => ({
                    ...p,
                    shippingCity: e.target.value,
                  }))
                }
                className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
              >
                {EGYPT_GOVERNORATES.map((g) => (
                  <option key={g.name} value={g.name}>
                    {g.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label className="text-xs">العنوان</Label>
              <Input
                required
                value={editOrderForm.shippingAddress}
                onChange={(e) =>
                  setEditOrderForm((p) => ({
                    ...p,
                    shippingAddress: e.target.value,
                  }))
                }
              />
            </div>
            <div>
              <Label className="text-xs">ملاحظات</Label>
              <Textarea
                rows={2}
                value={editOrderForm.shippingNotes}
                onChange={(e) =>
                  setEditOrderForm((p) => ({
                    ...p,
                    shippingNotes: e.target.value,
                  }))
                }
              />
            </div>
            <DialogFooter className="gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setEditingOrder(null)}
              >
                إلغاء
              </Button>
              <Button
                type="submit"
                disabled={updateOrderDetailsMutation.isPending}
              >
                {updateOrderDetailsMutation.isPending
                  ? "جاري الحفظ..."
                  : "حفظ التعديلات"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
