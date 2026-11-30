import { useState } from "react";
import { SiteHeader } from "@/components/SiteHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { CartSheet } from "@/components/CartSheet";
import { formatEgp } from "@/components/ProductCard";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { trpc } from "@/lib/trpc";
import { useAuth } from "@/_core/hooks/useAuth";
import { Link, useParams } from "wouter";
import {
  CheckCircle,
  Clock,
  Package,
  Truck,
  XCircle,
  ArrowRight,
  MapPin,
  Phone,
  Wallet,
  Smartphone,
  Banknote,
} from "lucide-react";

function formatDate(date: Date | string) {
  return new Date(date).toLocaleDateString("ar-EG", {
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

const statusSteps = [
  { key: "pending", label: "قيد الانتظار", icon: Clock, description: "بنراجع طلبك دلوقتي" },
  { key: "confirmed", label: "تم التأكيد", icon: CheckCircle, description: "طلبك اتأكد وبنجهزه" },
  { key: "shipped", label: "تم الشحن", icon: Truck, description: "طلبك في الطريق ليك" },
  { key: "delivered", label: "تم التوصيل", icon: Package, description: "تم استلام الطلب بنجاح" },
];

const paymentLabels: Record<string, { label: string; icon: typeof Banknote }> = {
  cod: { label: "الدفع عند الاستلام", icon: Banknote },
  instapay: { label: "إنستاباي", icon: Wallet },
  vodafone_cash: { label: "فودافون كاش", icon: Smartphone },
};

export default function OrderTracking() {
  const { isAuthenticated } = useAuth();
  const { orderId: orderIdParam } = useParams<{ orderId: string }>();
  const orderId = Number.parseInt(orderIdParam || "0", 10) || 0;
  const [lookupPhone, setLookupPhone] = useState("");
  const [submittedPhone, setSubmittedPhone] = useState("");

  const { data: authOrder, isLoading: authLoading } = trpc.orders.byId.useQuery(
    { orderId },
    {
      enabled: !!isAuthenticated && orderId > 0,
      refetchInterval: 15000,
    }
  );

  const { data: publicOrder, isLoading: publicLoading } = trpc.orders.trackPublic.useQuery(
    { orderId, phone: submittedPhone },
    {
      enabled: !authOrder && orderId > 0 && submittedPhone.length >= 6,
      refetchInterval: 15000,
    }
  );

  const order = authOrder || publicOrder;
  const isLoading =
    (isAuthenticated && authLoading) || (!authOrder && submittedPhone.length >= 6 && publicLoading);

  if (isLoading) {
    return (
      <div className="min-h-dvh bg-background">
        <SiteHeader />
        <CartSheet />
        <main className="flex min-h-[65vh] items-center justify-center pt-24">
          <div className="size-9 animate-spin rounded-full border-2 border-primary/30 border-t-primary" />
        </main>
        <SiteFooter />
      </div>
    );
  }

  if (!order) {
    return (
      <div className="min-h-dvh bg-background">
        <SiteHeader />
        <CartSheet />
        <main className="flex min-h-[68vh] items-center justify-center pt-28 pb-16 px-4">
          <div className="luxury-hero-card w-full max-w-md rounded-3xl p-8 text-center">
            <div className="mx-auto mb-4 flex size-14 items-center justify-center rounded-2xl border border-primary/35 bg-primary/10 text-primary">
              <Package className="size-7" />
            </div>
            <h1 className="gold-text font-serif text-2xl font-extrabold">
              تتبع الطلب #{orderId || ""}
            </h1>
            <p className="mt-2 text-sm text-muted-foreground">
              أدخل رقم الموبايل اللي طلبت بيه عشان تشوف تفاصيل وحالة الطلب لحظياً
            </p>
            <form
              className="mt-6 space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                setSubmittedPhone(lookupPhone.trim());
              }}
            >
              <Input
                value={lookupPhone}
                onChange={(e) => setLookupPhone(e.target.value)}
                placeholder="01xxxxxxxxx"
                className="h-11 rounded-xl bg-background/70"
                type="tel"
                dir="ltr"
                required
              />
              {submittedPhone && !publicOrder && (
                <p className="text-xs font-semibold text-destructive">
                  مفيش طلب مطابق لرقم الطلب ورقم الموبايل ده
                </p>
              )}
              <button type="submit" className="btn-luxury-gold h-11 w-full rounded-xl text-sm">
                عرض حالة الطلب
              </button>
            </form>
            <div className="mt-4">
              <Link href="/account">
                <Button variant="ghost" size="sm" className="text-primary">
                  العودة لصفحة حسابي
                </Button>
              </Link>
            </div>
          </div>
        </main>
        <SiteFooter />
      </div>
    );
  }

  const isCancelled = order.status === "cancelled";
  const isReturned = order.status === "returned";
  const effectiveStepKey = order.status === "awaiting_payment" ? "pending" : order.status;
  const currentStepIndex =
    isCancelled || isReturned
      ? -1
      : statusSteps.findIndex((s) => s.key === effectiveStepKey);
  const paymentInfo = paymentLabels[order.paymentMethod] || paymentLabels.cod;
  const PaymentIcon = paymentInfo.icon;

  return (
    <div className="min-h-dvh bg-background">
      <SiteHeader />
      <CartSheet />

      <main className="pt-[calc(4.75rem+env(safe-area-inset-top,0px))] md:pt-[calc(5.5rem+env(safe-area-inset-top,0px))] pb-12">
        <div className="mx-auto max-w-4xl px-4 md:px-8">
          <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="gold-text font-serif text-2xl sm:text-3xl font-extrabold">تتبع طلبك</h1>
              <p className="text-xs sm:text-sm text-muted-foreground">
                طلب رقم <span className="font-bold text-primary tabular-price">#{order.id}</span> — تحديث تلقائي مباشر
              </p>
            </div>
            <Link href="/account">
              <Button variant="outline" size="sm" className="rounded-xl border-primary/30 text-primary">
                <ArrowRight className="ml-1.5 size-4" />
                رجوع لحسابي
              </Button>
            </Link>
          </div>

          {/* Luxury Gold Timeline */}
          <div className="luxury-hero-card mb-6 rounded-3xl p-6">
            {isCancelled || isReturned ? (
              <div className="flex flex-col items-center py-4 text-center">
                <div className="flex size-12 items-center justify-center rounded-full bg-destructive/15 text-destructive">
                  <XCircle className="size-6" />
                </div>
                <p className="mt-3 text-base font-bold text-destructive">
                  {isReturned ? "تم تسجيل الطلب كمرتجع بعد الشحن" : "تم إلغاء الطلب"}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  لو عندك أي استفسار تواصل مع فريق الدعم
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {order.status === "awaiting_payment" && (
                  <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-4 py-2 text-center text-xs font-bold text-amber-400">
                    طلبك بانتظار مراجعة وتأكيد إيصال التحويل البنكي / المحفظة من الإدارة
                  </div>
                )}
              <div className="relative flex items-start justify-between">
                <div className="absolute top-5 right-8 left-8 z-0 h-0.5 bg-secondary" />
                <div
                  className="gold-gradient absolute top-5 right-8 z-0 h-0.5 transition-all duration-500"
                  style={{
                    width:
                      currentStepIndex <= 0
                        ? "0%"
                        : `calc(${(currentStepIndex / (statusSteps.length - 1)) * 100}% - 2rem)`,
                  }}
                />
                {statusSteps.map((step, index) => {
                  const StepIcon = step.icon;
                  const isActive = index <= currentStepIndex;
                  const isCurrent = index === currentStepIndex;
                  const displayLabel =
                    step.key === "pending" && order.status === "awaiting_payment"
                      ? "مراجعة التحويل"
                      : step.label;

                  return (
                    <div key={step.key} className="relative z-10 flex flex-1 flex-col items-center px-1">
                      <div
                        className={`flex size-10 items-center justify-center rounded-full border-2 transition-all ${
                          isCurrent
                            ? "gold-gradient border-primary shadow-[0_0_20px_rgba(242,202,80,0.45)] scale-110"
                            : isActive
                            ? "border-primary bg-card text-primary"
                            : "border-primary/20 bg-card text-muted-foreground"
                        }`}
                      >
                        <StepIcon className="size-5" />
                      </div>
                      <p
                        className={`mt-2.5 text-center text-xs font-bold ${
                          isActive ? "text-primary" : "text-muted-foreground"
                        }`}
                      >
                        {displayLabel}
                      </p>
                      <p className="mt-1 hidden text-center text-[11px] text-muted-foreground sm:block">
                        {step.description}
                      </p>
                    </div>
                  );
                })}
              </div>
              </div>
            )}
          </div>

          {/* Order Details */}
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            <div className="luxury-card rounded-2xl p-5">
              <h2 className="mb-4 font-serif text-lg font-extrabold text-primary">المنتجات</h2>
              <div className="space-y-3">
                {order.items.map((item) => (
                  <div key={item.id} className="flex gap-3 rounded-xl border border-primary/10 bg-background/60 p-3">
                    <img
                      src={item.imageUrl}
                      alt={item.productName}
                      loading="lazy"
                      decoding="async"
                      className="size-16 rounded-lg object-cover bg-muted"
                    />
                    <div className="flex-1 min-w-0">
                      <p className="font-bold text-sm truncate">{item.productName}</p>
                      <p className="text-xs text-muted-foreground">
                        {item.size} × {item.quantity}
                      </p>
                      <p className="tabular-price mt-1 font-extrabold text-primary text-sm">
                        {formatEgp(item.price * item.quantity)}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
              <div className="mt-4 border-t border-primary/15 pt-4 space-y-1.5 text-sm">
                {typeof order.subtotal === "number" && (
                  <div className="flex items-center justify-between text-muted-foreground">
                    <span>المجموع الفرعي</span>
                    <span className="tabular-price font-semibold">{formatEgp(order.subtotal)}</span>
                  </div>
                )}
                {typeof order.discountAmount === "number" && order.discountAmount > 0 && (
                  <div className="flex items-center justify-between text-emerald-400">
                    <span>
                      الخصم {order.couponCode ? `(${order.couponCode})` : ""}
                    </span>
                    <span className="tabular-price font-semibold">-{formatEgp(order.discountAmount)}</span>
                  </div>
                )}
                {typeof order.shippingCost === "number" && (
                  <div className="flex items-center justify-between text-muted-foreground">
                    <span>الشحن</span>
                    <span className="tabular-price font-semibold text-primary">
                      {order.shippingCost === 0 ? "مجاناً" : formatEgp(order.shippingCost)}
                    </span>
                  </div>
                )}
                <div className="flex items-center justify-between border-t border-primary/15 pt-2.5">
                  <span className="text-base font-extrabold">الإجمالي</span>
                  <span className="gold-text tabular-price font-serif text-xl font-extrabold">
                    {formatEgp(order.total)}
                  </span>
                </div>
              </div>
            </div>

            <div className="luxury-card rounded-2xl p-5">
              <h2 className="mb-4 font-serif text-lg font-extrabold text-primary">بيانات التوصيل والدفع</h2>
              <div className="space-y-4 text-sm">
                <div className="flex items-center gap-3">
                  <div className="flex size-9 items-center justify-center rounded-xl bg-primary/10 text-primary">
                    <PaymentIcon className="size-4" />
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">طريقة الدفع</p>
                    <p className="font-bold">{paymentInfo.label}</p>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <div className="flex size-9 items-center justify-center rounded-xl bg-primary/10 text-primary">
                    <MapPin className="size-4" />
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">العنوان</p>
                    <p className="font-bold">{order.shippingAddress}</p>
                    <p className="text-xs text-muted-foreground">{order.shippingCity}</p>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <div className="flex size-9 items-center justify-center rounded-xl bg-primary/10 text-primary">
                    <Phone className="size-4" />
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">الموبايل</p>
                    <p className="font-mono font-bold" dir="ltr">{order.shippingPhone}</p>
                  </div>
                </div>
                {order.shippingNotes && (
                  <div className="flex items-start gap-3">
                    <div className="flex size-9 items-center justify-center rounded-xl bg-primary/10 text-primary">
                      <Package className="size-4" />
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">ملاحظات</p>
                      <p className="font-medium">{order.shippingNotes}</p>
                    </div>
                  </div>
                )}
                {(order.paymentReference || order.paymentReceiptUrl) && (
                  <div className="rounded-xl border border-primary/20 bg-primary/5 p-3 space-y-2">
                    <p className="text-xs font-bold text-primary">إثبات التحويل المرفق</p>
                    {order.paymentReference && (
                      <p className="text-xs text-muted-foreground">
                        مرجع العملية: <span className="font-mono font-bold text-foreground" dir="ltr">{order.paymentReference}</span>
                      </p>
                    )}
                    {order.paymentReceiptUrl && (
                      <a
                        href={order.paymentReceiptUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-block"
                      >
                        <img
                          src={order.paymentReceiptUrl}
                          alt="إيصال التحويل"
                          className="h-24 w-auto rounded-lg border border-primary/25 object-cover"
                        />
                      </a>
                    )}
                  </div>
                )}
                <div className="border-t border-primary/15 pt-4">
                  <p className="text-xs text-muted-foreground">تاريخ الطلب</p>
                  <p className="font-bold">{formatDate(order.createdAt)}</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </main>

      <SiteFooter />
    </div>
  );
}
