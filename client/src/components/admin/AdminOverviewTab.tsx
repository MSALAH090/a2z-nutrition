import { useMemo } from "react";
import {
  AlertTriangle,
  ArrowUpLeft,
  Calculator,
  Clock,
  FileText,
  LayoutTemplate,
  Package,
  ShoppingBag,
  Sparkles,
  TrendingUp,
  Users,
  Wallet,
  CheckCircle2,
  Star,
} from "lucide-react";
import { trpc } from "@/lib/trpc";
import { computeAccountingAnalytics, type AccountingOrderInput } from "@shared/accountingMath";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  formatAdminDate,
  formatAdminPrice,
  orderStatusConfig,
  type AdminTabId,
} from "./adminTypes";

interface AdminOverviewTabProps {
  orders?: AccountingOrderInput[];
  ordersLoading: boolean;
  pendingOrdersCount: number;
  pendingReviewsCount: number;
  onNavigate: (tab: AdminTabId) => void;
  onJumpToOrder: (orderId: number) => void;
}

export function AdminOverviewTab({
  orders,
  ordersLoading,
  pendingOrdersCount,
  pendingReviewsCount,
  onNavigate,
  onJumpToOrder,
}: AdminOverviewTabProps) {
  const { data: products, isLoading: productsLoading } = trpc.admin.products.useQuery();
  const { data: accountingState } = trpc.admin.getAccounting.useQuery();
  const { data: aiStatus } = trpc.admin.aiStatus.useQuery();

  const analytics = useMemo(() => {
    return computeAccountingAnalytics({
      products: (products ?? []).map((p) => ({
        id: p.id,
        name: p.name,
        brand: p.brand,
        category: p.category,
        imageUrl: p.imageUrl,
        price: p.price,
        stock: p.stock,
        costPrice: p.costPrice ?? undefined,
      })),
      orders: orders ?? [],
      accounting: accountingState ?? {
        openingCapital: 0,
        inventory: {},
        expenses: [],
      },
      deliveredOnly: false,
    });
  }, [products, orders, accountingState]);

  const recentOrders = useMemo(() => {
    return [...(orders ?? [])]
      .sort(
        (a, b) =>
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      )
      .slice(0, 6);
  }, [orders]);

  const lowStockProducts = useMemo(() => {
    return [...(products ?? [])]
      .filter((p) => p.stock <= 5)
      .sort((a, b) => a.stock - b.stock)
      .slice(0, 6);
  }, [products]);

  const todayDateAr = useMemo(() => {
    return new Date().toLocaleDateString("ar-EG", {
      weekday: "long",
      year: "numeric",
      month: "long",
      day: "numeric",
    });
  }, []);

  const isLoading = ordersLoading || productsLoading;

  return (
    <div className="space-y-6">
      {/* Executive Welcome Hero Card */}
      <section className="relative overflow-hidden rounded-3xl border border-primary/25 bg-gradient-to-br from-card via-card to-primary/10 p-5 sm:p-6 shadow-[0_12px_40px_rgba(0,0,0,0.2)]">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-20 -left-20 size-56 rounded-full bg-primary/15 blur-3xl"
        />
        <div className="relative flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <Badge
                variant="outline"
                className="border-primary/40 bg-primary/10 text-primary text-[11px] font-bold"
              >
                {todayDateAr}
              </Badge>
              {aiStatus?.configured && (
                <Badge
                  variant="outline"
                  className="border-emerald-500/30 bg-emerald-500/10 text-emerald-500 text-[11px] font-bold gap-1"
                >
                  <CheckCircle2 className="size-3" />
                  الذكاء الاصطناعي جاهز
                </Badge>
              )}
            </div>
            <h2 className="gold-text font-serif text-xl sm:text-2xl font-extrabold">
              مرحباً بك في غرفة قيادة A2Z
            </h2>
            <p className="text-xs sm:text-sm text-muted-foreground max-w-xl">
              نظرة سريعة ومباشرة على مبيعات اليوم، الطلبات التي تحتاج تأكيد، وحالة المخزون بضغطة واحدة.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <Button
              onClick={() => onNavigate("commander")}
              className="btn-luxury-gold rounded-xl h-10 px-4 text-xs sm:text-sm font-extrabold gap-2 flex-1 sm:flex-initial"
            >
              <Sparkles className="size-4" />
              فتح مركز الذكاء AI
            </Button>
            <Button
              variant="outline"
              onClick={() => onNavigate("orders")}
              className="rounded-xl h-10 px-4 text-xs sm:text-sm font-bold border-primary/30 hover:border-primary/60 gap-2 flex-1 sm:flex-initial"
            >
              <FileText className="size-4 text-primary" />
              الطلبات
              {pendingOrdersCount > 0 && (
                <Badge variant="destructive" className="h-5 px-1.5 text-[10px]">
                  {pendingOrdersCount}
                </Badge>
              )}
            </Button>
          </div>
        </div>
      </section>

      {/* Primary KPI Grid — Clean 2x2 on Mobile, 4-Column on Desktop */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {/* KPI 1: Today's Revenue */}
        <button
          type="button"
          onClick={() => onNavigate("accounting")}
          className="text-right group"
        >
          <Card className="h-full rounded-2xl border-primary/20 bg-card/90 hover:border-primary/45 transition-all hover:shadow-[0_8px_24px_rgba(242,202,80,0.12)]">
            <CardContent className="p-4 flex flex-col justify-between h-full gap-3">
              <div className="flex items-center justify-between">
                <span className="flex size-9 items-center justify-center rounded-xl bg-primary/12 text-primary">
                  <TrendingUp className="size-4.5" />
                </span>
                <ArrowUpLeft className="size-4 text-muted-foreground group-hover:text-primary transition-colors" />
              </div>
              <div>
                <p className="text-[11px] sm:text-xs font-medium text-muted-foreground">
                  مبيعات اليوم
                </p>
                <p className="mt-1 text-lg sm:text-2xl font-extrabold tracking-tight text-foreground">
                  {isLoading ? "..." : formatAdminPrice(analytics.daily.productRevenue)}
                </p>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  {analytics.daily.orders} طلب اليوم • الشهر:{" "}
                  <span className="font-semibold text-foreground/90">
                    {formatAdminPrice(analytics.monthly.productRevenue)}
                  </span>
                </p>
              </div>
            </CardContent>
          </Card>
        </button>

        {/* KPI 2: Pending Orders */}
        <button
          type="button"
          onClick={() => onNavigate("orders")}
          className="text-right group"
        >
          <Card
            className={`h-full rounded-2xl transition-all hover:shadow-md ${
              pendingOrdersCount > 0
                ? "border-amber-500/40 bg-amber-500/5 hover:border-amber-500/70"
                : "border-border bg-card/90 hover:border-primary/40"
            }`}
          >
            <CardContent className="p-4 flex flex-col justify-between h-full gap-3">
              <div className="flex items-center justify-between">
                <span
                  className={`flex size-9 items-center justify-center rounded-xl ${
                    pendingOrdersCount > 0
                      ? "bg-amber-500/15 text-amber-500"
                      : "bg-muted text-muted-foreground"
                  }`}
                >
                  <Clock className="size-4.5" />
                </span>
                {pendingOrdersCount > 0 ? (
                  <Badge variant="destructive" className="h-5 px-1.5 text-[10px]">
                    مطلوب إجراء
                  </Badge>
                ) : (
                  <ArrowUpLeft className="size-4 text-muted-foreground group-hover:text-primary transition-colors" />
                )}
              </div>
              <div>
                <p className="text-[11px] sm:text-xs font-medium text-muted-foreground">
                  طلبات بانتظار المراجعة
                </p>
                <p className="mt-1 text-lg sm:text-2xl font-extrabold tracking-tight">
                  {isLoading ? "..." : pendingOrdersCount}
                </p>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  إجمالي الطلبات المسجلة: {(orders ?? []).length}
                </p>
              </div>
            </CardContent>
          </Card>
        </button>

        {/* KPI 3: Realized Net Profit */}
        <button
          type="button"
          onClick={() => onNavigate("accounting")}
          className="text-right group"
        >
          <Card className="h-full rounded-2xl border-emerald-500/25 bg-card/90 hover:border-emerald-500/50 transition-all">
            <CardContent className="p-4 flex flex-col justify-between h-full gap-3">
              <div className="flex items-center justify-between">
                <span className="flex size-9 items-center justify-center rounded-xl bg-emerald-500/12 text-emerald-500">
                  <Wallet className="size-4.5" />
                </span>
                <ArrowUpLeft className="size-4 text-muted-foreground group-hover:text-emerald-500 transition-colors" />
              </div>
              <div>
                <p className="text-[11px] sm:text-xs font-medium text-muted-foreground">
                  صافي الربح (بعد المصاريف)
                </p>
                <p
                  className={`mt-1 text-lg sm:text-2xl font-extrabold tracking-tight ${
                    analytics.total.netProfit >= 0
                      ? "text-emerald-500"
                      : "text-destructive"
                  }`}
                >
                  {isLoading
                    ? "..."
                    : formatAdminPrice(analytics.total.netProfit)}
                </p>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  ربح اليوم: {formatAdminPrice(analytics.daily.netProfit)}
                </p>
              </div>
            </CardContent>
          </Card>
        </button>

        {/* KPI 4: Inventory Capital & Alerts */}
        <button
          type="button"
          onClick={() => onNavigate("products")}
          className="text-right group"
        >
          <Card className="h-full rounded-2xl border-border bg-card/90 hover:border-primary/45 transition-all">
            <CardContent className="p-4 flex flex-col justify-between h-full gap-3">
              <div className="flex items-center justify-between">
                <span className="flex size-9 items-center justify-center rounded-xl bg-blue-500/12 text-blue-500">
                  <Package className="size-4.5" />
                </span>
                {analytics.lowStockCount + analytics.outOfStockCount > 0 ? (
                  <Badge className="h-5 px-1.5 text-[10px] bg-amber-500/15 text-amber-500 border border-amber-500/30 hover:bg-amber-500/20">
                    {analytics.lowStockCount + analytics.outOfStockCount} نواقص
                  </Badge>
                ) : (
                  <ArrowUpLeft className="size-4 text-muted-foreground group-hover:text-primary transition-colors" />
                )}
              </div>
              <div>
                <p className="text-[11px] sm:text-xs font-medium text-muted-foreground">
                  قيمة المخزون (سعر البيع)
                </p>
                <p className="mt-1 text-lg sm:text-2xl font-extrabold tracking-tight">
                  {isLoading
                    ? "..."
                    : formatAdminPrice(analytics.inventoryRetailValue)}
                </p>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  {(products ?? []).length} صنف • {analytics.totalBoxesInStock} عبوة بالمخزن
                </p>
              </div>
            </CardContent>
          </Card>
        </button>
      </section>

      {/* Quick Actions Bar */}
      <section className="space-y-2.5">
        <h3 className="text-xs font-bold text-muted-foreground px-1">
          وصول سريع للأقسام
        </h3>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          {[
            {
              tab: "products" as AdminTabId,
              title: "المنتجات والأسعار",
              sub: `${(products ?? []).length} منتج نشط`,
              icon: ShoppingBag,
              tone: "text-primary bg-primary/10",
            },
            {
              tab: "accounting" as AdminTabId,
              title: "الحسابات والجرد",
              sub: "أرباح، موردين، مصاريف",
              icon: Calculator,
              tone: "text-emerald-500 bg-emerald-500/10",
            },
            {
              tab: "customers" as AdminTabId,
              title: "قاعدة العملاء CRM",
              sub: "VIP وسجل الطلبات",
              icon: Users,
              tone: "text-blue-500 bg-blue-500/10",
            },
            {
              tab: "home" as AdminTabId,
              title: "تخصيص الرئيسية",
              sub: "الهيرو 360° والبانرات",
              icon: LayoutTemplate,
              tone: "text-purple-500 bg-purple-500/10",
            },
          ].map((action) => {
            const Icon = action.icon;
            return (
              <button
                key={action.tab}
                type="button"
                onClick={() => onNavigate(action.tab)}
                className="flex items-center gap-3 rounded-2xl border border-border/80 bg-card/80 p-3 text-right hover:border-primary/40 hover:bg-card transition-all"
              >
                <span
                  className={`flex size-10 shrink-0 items-center justify-center rounded-xl ${action.tone}`}
                >
                  <Icon className="size-4.5" />
                </span>
                <div className="min-w-0">
                  <p className="text-xs sm:text-sm font-bold truncate">
                    {action.title}
                  </p>
                  <p className="text-[11px] text-muted-foreground truncate">
                    {action.sub}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Pending Reviews Callout (only shown if needed) */}
      {pendingReviewsCount > 0 && (
        <button
          type="button"
          onClick={() => onNavigate("reviews")}
          className="w-full flex items-center justify-between gap-3 rounded-2xl border border-primary/30 bg-primary/8 px-4 py-3 text-right hover:bg-primary/12 transition-colors"
        >
          <div className="flex items-center gap-3 min-w-0">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary">
              <Star className="size-4.5" />
            </span>
            <div className="min-w-0">
              <p className="text-sm font-bold">
                يوجد {pendingReviewsCount} تقييمات بانتظار المراجعة والاعتماد
              </p>
              <p className="text-xs text-muted-foreground">
                اضغط لمراجعة تقييمات العملاء ونشرها في المتجر
              </p>
            </div>
          </div>
          <ArrowUpLeft className="size-4 text-primary shrink-0" />
        </button>
      )}

      {/* Two Actionable Feeds: Recent Orders + Low Stock Alerts */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-5">
        {/* Recent Orders Card */}
        <Card className="rounded-2xl border-border/80 bg-card/90 overflow-hidden">
          <div className="flex items-center justify-between px-4 sm:px-5 py-3.5 border-b border-border/60">
            <div className="flex items-center gap-2">
              <FileText className="size-4 text-primary" />
              <h3 className="font-bold text-sm sm:text-base">أحدث الطلبات</h3>
            </div>
            <Button
              variant="ghost"
              size="sm"
              className="h-8 text-xs text-primary hover:text-primary"
              onClick={() => onNavigate("orders")}
            >
              عرض الكل
              <ArrowUpLeft className="mr-1 size-3.5" />
            </Button>
          </div>
          <CardContent className="p-0 divide-y divide-border/50">
            {ordersLoading ? (
              <div className="py-10 text-center text-xs text-muted-foreground">
                جاري تحميل أحدث الطلبات...
              </div>
            ) : recentOrders.length === 0 ? (
              <div className="py-10 text-center text-xs text-muted-foreground">
                لا توجد طلبات مسجلة حتى الآن
              </div>
            ) : (
              recentOrders.map((order) => {
                const statusInfo =
                  orderStatusConfig[order.status] ?? orderStatusConfig.pending;
                return (
                  <button
                    key={order.id}
                    type="button"
                    onClick={() => onJumpToOrder(order.id)}
                    className="w-full flex items-center justify-between gap-3 px-4 sm:px-5 py-3 text-right hover:bg-muted/40 transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-sm">
                          #{order.id} — {order.shippingName}
                        </span>
                        <span
                          className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-bold ${statusInfo.color}`}
                        >
                          {statusInfo.label}
                        </span>
                      </div>
                      <p className="text-[11px] text-muted-foreground mt-0.5 truncate">
                        {order.shippingCity} • {order.items.length} صنف •{" "}
                        {formatAdminDate(order.createdAt)}
                      </p>
                    </div>
                    <span className="font-extrabold text-sm text-primary shrink-0">
                      {formatAdminPrice(order.total)}
                    </span>
                  </button>
                );
              })
            )}
          </CardContent>
        </Card>

        {/* Low Stock Alerts Card */}
        <Card className="rounded-2xl border-border/80 bg-card/90 overflow-hidden">
          <div className="flex items-center justify-between px-4 sm:px-5 py-3.5 border-b border-border/60">
            <div className="flex items-center gap-2">
              <AlertTriangle className="size-4 text-amber-500" />
              <h3 className="font-bold text-sm sm:text-base">
                تنبيهات المخزون المنخفض
              </h3>
            </div>
            <Button
              variant="ghost"
              size="sm"
              className="h-8 text-xs text-primary hover:text-primary"
              onClick={() => onNavigate("products")}
            >
              إدارة المخزون
              <ArrowUpLeft className="mr-1 size-3.5" />
            </Button>
          </div>
          <CardContent className="p-0 divide-y divide-border/50">
            {productsLoading ? (
              <div className="py-10 text-center text-xs text-muted-foreground">
                جاري فحص حالة المخزون...
              </div>
            ) : lowStockProducts.length === 0 ? (
              <div className="py-10 text-center text-xs text-emerald-500 font-semibold">
                <CheckCircle2 className="mx-auto mb-2 size-7 opacity-80" />
                ممتاز! جميع المنتجات متوفرة بمخزون آمن حالياً.
              </div>
            ) : (
              lowStockProducts.map((product) => (
                <button
                  key={product.id}
                  type="button"
                  onClick={() => onNavigate("products")}
                  className="w-full flex items-center justify-between gap-3 px-4 sm:px-5 py-3 text-right hover:bg-muted/40 transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <img
                      src={product.imageUrl}
                      alt={product.name}
                      className="size-10 rounded-xl object-contain bg-muted/40 p-1 border border-border/60 shrink-0"
                    />
                    <div className="min-w-0">
                      <p className="font-bold text-xs sm:text-sm truncate">
                        {product.name}
                      </p>
                      <p className="text-[11px] text-muted-foreground truncate">
                        {product.brand} • {formatAdminPrice(product.price)}
                      </p>
                    </div>
                  </div>
                  <Badge
                    variant={product.stock <= 0 ? "destructive" : "outline"}
                    className={
                      product.stock <= 0
                        ? "shrink-0 text-[10px] font-bold"
                        : "shrink-0 text-[10px] font-bold border-amber-500/40 bg-amber-500/10 text-amber-500"
                    }
                  >
                    {product.stock <= 0 ? "نفد المخزون" : `متبقي ${product.stock}`}
                  </Badge>
                </button>
              ))
            )}
          </CardContent>
        </Card>
      </section>
    </div>
  );
}
