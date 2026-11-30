import {
  Package,
  LogOut,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  Search,
  Crown,
  Heart,
  Lock,
} from "lucide-react";
import { Link, useLocation } from "wouter";
import { SiteHeader } from "@/components/SiteHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { CartSheet } from "@/components/CartSheet";
import { formatEgp } from "@/components/ProductCard";
import { BrandLogo } from "@/components/BrandLogo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { trpc } from "@/lib/trpc";
import { useAuth } from "@/_core/hooks/useAuth";
import { useCart } from "@/contexts/CartContext";
import { useFavorites } from "@/contexts/FavoritesContext";
import { useState } from "react";
import { toast } from "sonner";

function formatDate(date: Date | string) {
  return new Date(date).toLocaleDateString("ar-EG", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

const statusLabels: Record<string, { label: string; color: string }> = {
  awaiting_payment: { label: "بانتظار مراجعة التحويل", color: "border-amber-500/40 bg-amber-500/15 text-amber-400" },
  pending: { label: "قيد الانتظار", color: "border-primary/40 bg-primary/15 text-primary" },
  confirmed: { label: "مؤكد", color: "border-blue-500/35 bg-blue-500/15 text-blue-400" },
  shipped: { label: "تم الشحن", color: "border-purple-500/35 bg-purple-500/15 text-purple-400" },
  delivered: { label: "تم التوصيل", color: "border-emerald-500/35 bg-emerald-500/15 text-emerald-400" },
  returned: { label: "مرتجع بعد الشحن", color: "border-orange-500/35 bg-orange-500/15 text-orange-400" },
  cancelled: { label: "ملغي", color: "border-destructive/35 bg-destructive/15 text-destructive" },
};

export default function Account() {
  const { user, isAuthenticated, isGuest, logout, refresh } = useAuth();
  const { addItem } = useCart();
  const { count: favCount } = useFavorites();
  const utils = trpc.useUtils();
  const [, setLocation] = useLocation();
  const { data: orders = [], isLoading } = trpc.orders.list.useQuery(undefined, {
    enabled: !!isAuthenticated,
  });
  const [expandedOrder, setExpandedOrder] = useState<number | null>(null);
  const [authMode, setAuthMode] = useState<"login" | "register" | "reset">("login");
  const [loginName, setLoginName] = useState("");
  const [loginContact, setLoginContact] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [legacyOrderId, setLegacyOrderId] = useState("");
  const [showLegacyField, setShowLegacyField] = useState(false);
  const [resetCode, setResetCode] = useState("");
  const [resetNewPassword, setResetNewPassword] = useState("");
  const [resetRequested, setResetRequested] = useState(false);
  const [reorderingId, setReorderingId] = useState<number | null>(null);
  const [trackOrderId, setTrackOrderId] = useState("");

  const customerLoginMutation = trpc.auth.customerLogin.useMutation({
    onSuccess: async () => {
      toast.success("أهلاً بك في نادي النخبة! تم تسجيل الدخول وربط سلتك وطلباتك بنجاح");
      setLoginPassword("");
      await Promise.all([
        utils.auth.me.invalidate(),
        utils.cart.items.invalidate(),
        utils.orders.list.invalidate(),
      ]);
      await refresh();
    },
    onError: (err) => {
      const msg = err.message || "تأكد من البيانات وجرب تاني";
      toast.error(msg);
      if (msg.includes("حساب قديم")) {
        setAuthMode("register");
        setShowLegacyField(true);
      }
    },
  });

  const customerRegisterMutation = trpc.auth.customerRegister.useMutation({
    onSuccess: async () => {
      toast.success("تم إنشاء حسابك VIP وربط سلتك وطلباتك بنجاح!");
      setLoginPassword("");
      await Promise.all([
        utils.auth.me.invalidate(),
        utils.cart.items.invalidate(),
        utils.orders.list.invalidate(),
      ]);
      await refresh();
    },
    onError: (err) => {
      const msg = err.message || "تعذر إنشاء الحساب. تأكد من البيانات.";
      toast.error(msg);
      if (msg.includes("طلب سابق") || msg.includes("حساب قديم")) {
        setShowLegacyField(true);
      }
    },
  });

  const requestResetMutation = trpc.auth.requestPasswordReset.useMutation({
    onSuccess: (res) => {
      setResetRequested(true);
      toast.success(res.message);
    },
    onError: (err) => toast.error(err.message || "تعذر طلب كود الاستعادة"),
  });

  const confirmResetMutation = trpc.auth.confirmPasswordReset.useMutation({
    onSuccess: () => {
      toast.success("تم تغيير كلمة المرور بنجاح! يمكنك تسجيل الدخول الآن.");
      setResetCode("");
      setResetNewPassword("");
      setResetRequested(false);
      setAuthMode("login");
    },
    onError: (err) => toast.error(err.message || "تأكد من كود الاستعادة وجرب تاني"),
  });

  const handleCustomerAuthSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (authMode === "reset") {
      if (!loginContact.trim()) {
        toast.error("أدخل رقم الموبايل أو البريد الإلكتروني المسجل");
        return;
      }
      if (!resetRequested) {
        requestResetMutation.mutate({ contact: loginContact.trim() });
      } else {
        if (resetCode.trim().length !== 6 || resetNewPassword.length < 6) {
          toast.error("أدخل الكود المكون من 6 أرقام وكلمة مرور جديدة (6 أحرف على الأقل)");
          return;
        }
        confirmResetMutation.mutate({
          contact: loginContact.trim(),
          code: resetCode.trim(),
          newPassword: resetNewPassword,
        });
      }
      return;
    }
    if (!loginContact.trim() || loginPassword.length < 6) {
      toast.error("أدخل رقم الموبايل/البريد وكلمة مرور (6 أحرف على الأقل)");
      return;
    }
    if (authMode === "register") {
      if (loginName.trim().length < 2) {
        toast.error("اكتب اسمك الكامل (حرفين على الأقل)");
        return;
      }
      const parsedLegacyId = legacyOrderId.trim()
        ? Number.parseInt(legacyOrderId.replace(/\D/g, ""), 10)
        : undefined;
      customerRegisterMutation.mutate({
        name: loginName.trim(),
        contact: loginContact.trim(),
        password: loginPassword,
        legacyOrderId: parsedLegacyId && parsedLegacyId > 0 ? parsedLegacyId : undefined,
      });
    } else {
      customerLoginMutation.mutate({
        contact: loginContact.trim(),
        password: loginPassword,
      });
    }
  };

  const authPending =
    customerLoginMutation.isPending ||
    customerRegisterMutation.isPending ||
    requestResetMutation.isPending ||
    confirmResetMutation.isPending;

  if (!isAuthenticated) {
    return (
      <div className="min-h-dvh bg-background">
        <SiteHeader />
        <CartSheet />
        <main className="pt-28 pb-20 px-4">
          <div className="mx-auto max-w-md space-y-5">
            <div className="luxury-hero-card rounded-3xl p-7 text-center">
              <div className="mx-auto mb-4 flex size-14 items-center justify-center rounded-2xl border border-primary/35 bg-primary/10">
                <BrandLogo size={32} />
              </div>
              <h1 className="gold-text font-serif text-2xl font-extrabold">
                {authMode === "login"
                  ? "سجّل دخولك VIP"
                  : authMode === "register"
                    ? "إنشاء حساب VIP آمن"
                    : "استعادة كلمة المرور"}
              </h1>
              <p className="mt-1.5 text-xs sm:text-sm text-muted-foreground">
                {authMode === "login"
                  ? "ادخل برقم موبايلك أو بريدك وكلمة المرور لمتابعة طلباتك بأمان"
                  : authMode === "register"
                    ? "أنشئ حسابك بكلمة مرور لحماية سجل طلباتك وعناوينك"
                    : "اطلب كود تحقق من 6 أرقام عبر إدارة المتجر ثم عيّن كلمة مرور جديدة"}
              </p>
              {isGuest && (
                <p className="mt-2.5 rounded-xl border border-primary/25 bg-primary/10 px-3 py-1.5 text-[11px] font-semibold text-primary">
                  منتجات سلتك الحالية محفوظة وستنتقل لحسابك تلقائياً فور الدخول ✨
                </p>
              )}

              {/* Login / Register Switcher */}
              <div className="mt-5 grid grid-cols-2 gap-1.5 rounded-xl border border-primary/20 bg-background/60 p-1">
                <button
                  type="button"
                  onClick={() => setAuthMode("login")}
                  className={`h-9 rounded-lg text-xs font-bold transition-all ${
                    authMode === "login"
                      ? "gold-gradient shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  تسجيل الدخول
                </button>
                <button
                  type="button"
                  onClick={() => setAuthMode("register")}
                  className={`h-9 rounded-lg text-xs font-bold transition-all ${
                    authMode === "register"
                      ? "gold-gradient shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  حساب جديد
                </button>
              </div>

              <form onSubmit={handleCustomerAuthSubmit} className="mt-5 space-y-3.5 text-right">
                {authMode === "register" && (
                  <div>
                    <label className="mb-1.5 block text-xs font-bold">الاسم الكامل</label>
                    <Input
                      value={loginName}
                      onChange={(e) => setLoginName(e.target.value)}
                      placeholder="مثال: كابتن محمد"
                      className="h-11 rounded-xl bg-background/70"
                      autoComplete="name"
                      required
                    />
                  </div>
                )}
                <div>
                  <label className="mb-1.5 block text-xs font-bold">رقم الموبايل أو البريد الإلكتروني</label>
                  <Input
                    value={loginContact}
                    onChange={(e) => setLoginContact(e.target.value)}
                    placeholder="01xxxxxxxxx أو email@example.com"
                    className="h-11 rounded-xl bg-background/70"
                    autoComplete="username"
                    dir="ltr"
                    required
                  />
                </div>
                {authMode !== "reset" && (
                  <div>
                    <div className="mb-1.5 flex items-center justify-between">
                      <label className="flex items-center gap-1.5 text-xs font-bold">
                        <Lock className="size-3.5 text-primary" />
                        <span>كلمة المرور</span>
                      </label>
                      {authMode === "login" && (
                        <button
                          type="button"
                          onClick={() => {
                            setAuthMode("reset");
                            setResetRequested(false);
                          }}
                          className="text-[11px] font-semibold text-primary hover:underline"
                        >
                          نسيت كلمة المرور؟
                        </button>
                      )}
                    </div>
                    <div className="relative">
                      <Input
                        type={showPassword ? "text" : "password"}
                        value={loginPassword}
                        onChange={(e) => setLoginPassword(e.target.value)}
                        placeholder="6 أحرف على الأقل"
                        className="h-11 rounded-xl bg-background/70 pl-10"
                        autoComplete={authMode === "login" ? "current-password" : "new-password"}
                        minLength={6}
                        dir="ltr"
                        required
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={showPassword ? "إخفاء كلمة المرور" : "إظهار كلمة المرور"}
                        className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-primary"
                      >
                        {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                      </button>
                    </div>
                  </div>
                )}
                {authMode === "reset" && resetRequested && (
                  <div className="space-y-3">
                    <div>
                      <label className="mb-1.5 block text-xs font-bold text-primary">
                        كود التحقق (6 أرقام من واتساب الإدارة)
                      </label>
                      <Input
                        value={resetCode}
                        onChange={(e) => setResetCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                        placeholder="123456"
                        className="h-11 rounded-xl bg-background/70 text-center font-mono tracking-widest"
                        dir="ltr"
                        required
                      />
                    </div>
                    <div>
                      <label className="mb-1.5 block text-xs font-bold">كلمة المرور الجديدة</label>
                      <Input
                        type="password"
                        value={resetNewPassword}
                        onChange={(e) => setResetNewPassword(e.target.value)}
                        placeholder="6 أحرف على الأقل"
                        className="h-11 rounded-xl bg-background/70"
                        minLength={6}
                        dir="ltr"
                        required
                      />
                    </div>
                  </div>
                )}
                {authMode === "register" && showLegacyField && (
                  <div>
                    <label className="mb-1.5 block text-xs font-bold text-primary">
                      رقم أحد طلباتك السابقة (لتأكيد ملكية الحساب القديم)
                    </label>
                    <Input
                      value={legacyOrderId}
                      onChange={(e) => setLegacyOrderId(e.target.value)}
                      placeholder="مثال: 390001"
                      className="h-11 rounded-xl bg-background/70"
                      dir="ltr"
                    />
                  </div>
                )}
                <button
                  type="submit"
                  disabled={authPending}
                  className="btn-luxury-gold h-11 w-full rounded-xl text-sm disabled:opacity-60"
                >
                  {authPending
                    ? "جاري التحقق..."
                    : authMode === "login"
                      ? "دخول لحسابي"
                      : authMode === "register"
                        ? "إنشاء الحساب وتأمينه"
                        : resetRequested
                          ? "تأكيد تغيير كلمة المرور"
                          : "إرسال كود الاستعادة للإدارة"}
                </button>
                {authMode === "reset" && (
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode("login");
                      setResetRequested(false);
                    }}
                    className="w-full text-center text-xs text-muted-foreground hover:text-primary"
                  >
                    العودة لتسجيل الدخول
                  </button>
                )}
              </form>
            </div>

            <div className="luxury-card rounded-2xl p-6 text-center">
              <h2 className="font-serif text-base font-extrabold text-primary">تتبع طلب سريع</h2>
              <p className="mt-1 text-xs text-muted-foreground">عندك رقم طلب وعايز تعرف حالته حالاً؟</p>
              <form
                className="mt-4 flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  const id = Number.parseInt(trackOrderId.replace(/\D/g, ""), 10);
                  if (id > 0) setLocation(`/orders/${id}`);
                }}
              >
                <Input
                  value={trackOrderId}
                  onChange={(e) => setTrackOrderId(e.target.value)}
                  placeholder="رقم الطلب (مثال: 390001)"
                  className="h-10 rounded-xl bg-background/70"
                  dir="ltr"
                />
                <Button
                  type="submit"
                  variant="outline"
                  className="h-10 rounded-xl border-primary/30 text-primary hover:bg-primary/10"
                >
                  <Search className="ml-1 size-4" />
                  تتبع
                </Button>
              </form>
            </div>
          </div>
        </main>
        <SiteFooter />
      </div>
    );
  }

  return (
    <div className="min-h-dvh bg-background">
      <SiteHeader />
      <CartSheet />

      <main className="pt-[calc(4.75rem+env(safe-area-inset-top,0px))] md:pt-[calc(5.5rem+env(safe-area-inset-top,0px))] pb-12">
        <div className="mx-auto max-w-5xl px-4 md:px-8">
          <h1 className="gold-text mb-6 font-serif text-2xl sm:text-3xl font-extrabold">حسابي VIP</h1>

          <div className="grid grid-cols-1 gap-6 md:grid-cols-[290px_1fr]">
            {/* VIP Membership Sidebar */}
            <aside className="space-y-4">
              <div className="luxury-hero-card rounded-3xl p-5">
                <div className="flex items-center gap-3.5">
                  <div className="gold-gradient flex size-13 shrink-0 items-center justify-center rounded-2xl shadow-lg">
                    <Crown className="size-6 text-[#1c1400]" />
                  </div>
                  <div className="min-w-0">
                    <p className="font-serif text-base font-extrabold truncate">{user?.name || "عضو VIP"}</p>
                    <p className="text-xs text-primary font-semibold">
                      عضوية بلاتينية • VIP
                    </p>
                    {user?.email && (
                      <p className="text-[11px] text-muted-foreground truncate mt-0.5">{user.email}</p>
                    )}
                  </div>
                </div>

                <div className="mt-5 grid grid-cols-2 gap-2.5 border-t border-primary/15 pt-4 text-center">
                  <div className="rounded-xl border border-primary/15 bg-background/50 p-2.5">
                    <p className="tabular-price text-lg font-extrabold text-primary">{orders.length}</p>
                    <p className="text-[11px] text-muted-foreground">طلباتي</p>
                  </div>
                  <Link href="/favorites" className="block">
                    <div className="rounded-xl border border-primary/15 bg-background/50 p-2.5 transition-colors hover:border-primary/40">
                      <p className="tabular-price text-lg font-extrabold text-primary">{favCount}</p>
                      <p className="text-[11px] text-muted-foreground flex items-center justify-center gap-1">
                        <Heart className="size-3 text-primary" />
                        المفضلة
                      </p>
                    </div>
                  </Link>
                </div>

                <Button
                  variant="outline"
                  className="mt-4 h-10 w-full rounded-xl border-primary/25 hover:border-destructive/50 hover:text-destructive"
                  onClick={() => logout()}
                >
                  <LogOut className="ml-2 size-4" />
                  تسجيل الخروج
                </Button>
              </div>
            </aside>

            {/* Order History */}
            <div className="luxury-card rounded-3xl p-5 sm:p-6">
              <h2 className="mb-4 flex items-center gap-2 font-serif text-lg font-extrabold text-primary">
                <Package className="size-5" />
                سجل طلباتي
              </h2>

              {isLoading ? (
                <div className="space-y-3">
                  {Array.from({ length: 3 }).map((_, i) => (
                    <div key={i} className="h-20 animate-pulse rounded-2xl bg-secondary" />
                  ))}
                </div>
              ) : orders.length === 0 ? (
                <div className="py-12 text-center">
                  <div className="mx-auto mb-3 flex size-14 items-center justify-center rounded-full border border-primary/25 bg-primary/10 text-primary">
                    <Package className="size-7" />
                  </div>
                  <p className="font-bold">مفيش طلبات لسه</p>
                  <p className="mt-1 text-xs text-muted-foreground">ابدأ رحلتك مع أفضل المكملات الأصلية</p>
                  <Link href="/store" className="mt-5 inline-block">
                    <button type="button" className="btn-luxury-gold h-10 rounded-xl px-6 text-sm">
                      تصفح المتجر
                    </button>
                  </Link>
                </div>
              ) : (
                <div className="space-y-3">
                  {orders.map((order) => {
                    const statusInfo = statusLabels[order.status] || statusLabels.pending;
                    const isExpanded = expandedOrder === order.id;

                    return (
                      <div
                        key={order.id}
                        className="overflow-hidden rounded-2xl border border-primary/15 bg-background/60 transition-colors hover:border-primary/35"
                      >
                        <button
                          type="button"
                          className="flex w-full items-center justify-between gap-2 p-4 text-right"
                          onClick={() => setExpandedOrder(isExpanded ? null : order.id)}
                        >
                          <div className="flex flex-wrap items-center gap-2.5">
                            <span className="tabular-price font-serif text-sm font-extrabold text-primary">
                              #{order.id}
                            </span>
                            <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${statusInfo.color}`}>
                              {statusInfo.label}
                            </span>
                            <span className="text-xs text-muted-foreground">
                              {formatDate(order.createdAt)}
                            </span>
                          </div>
                          <div className="flex items-center gap-2.5 shrink-0">
                            <span className="tabular-price text-sm font-extrabold text-foreground">
                              {formatEgp(order.total)}
                            </span>
                            {isExpanded ? (
                              <ChevronUp className="size-4 text-primary" />
                            ) : (
                              <ChevronDown className="size-4 text-muted-foreground" />
                            )}
                          </div>
                        </button>

                        {isExpanded && (
                          <div className="border-t border-primary/15 p-4 space-y-3">
                            <div className="flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm">
                              <div className="space-y-0.5 text-muted-foreground">
                                <p>العنوان: {order.shippingAddress}، {order.shippingCity}</p>
                                <p>الموبايل: <span dir="ltr" className="font-mono">{order.shippingPhone}</span></p>
                              </div>
                              <div className="flex flex-wrap items-center gap-2">
                                <Button
                                  type="button"
                                  variant="secondary"
                                  size="sm"
                                  disabled={reorderingId === order.id}
                                  className="rounded-xl text-xs"
                                  onClick={async () => {
                                    setReorderingId(order.id);
                                    try {
                                      for (const item of order.items) {
                                        await addItem(item.productId, item.size, item.quantity);
                                      }
                                      toast.success("تمت إضافة منتجات الطلب السابق لسلتك!");
                                      setLocation("/checkout");
                                    } finally {
                                      setReorderingId(null);
                                    }
                                  }}
                                >
                                  {reorderingId === order.id ? "جاري الإضافة..." : "إعادة الطلب"}
                                </Button>
                                <Link href={`/orders/${order.id}`}>
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    className="rounded-xl border-primary/30 text-primary hover:bg-primary/10"
                                  >
                                    <Eye className="ml-1.5 size-4" />
                                    تتبع الطلب
                                  </Button>
                                </Link>
                              </div>
                            </div>
                            <div className="space-y-2">
                              {order.items.map((item) => (
                                <div key={item.id} className="flex items-center gap-3 rounded-xl bg-card p-2.5 border border-primary/10">
                                  <img
                                    src={item.imageUrl}
                                    alt={item.productName}
                                    loading="lazy"
                                    decoding="async"
                                    className="size-12 rounded-lg object-cover"
                                  />
                                  <div className="flex-1 min-w-0 text-xs sm:text-sm">
                                    <p className="font-bold truncate">{item.productName}</p>
                                    <p className="text-muted-foreground">
                                      {item.size} × {item.quantity}
                                    </p>
                                  </div>
                                  <span className="tabular-price text-sm font-extrabold text-primary">
                                    {formatEgp(item.price * item.quantity)}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      </main>

      <SiteFooter />
    </div>
  );
}
