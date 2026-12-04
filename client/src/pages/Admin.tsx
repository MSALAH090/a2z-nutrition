import { useState, useRef, useEffect, useMemo, useCallback } from "react";
import { Link } from "wouter";
import { Eye, EyeOff } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/_core/hooks/useAuth";
import { useTheme } from "@/contexts/ThemeContext";
import { trpc } from "@/lib/trpc";
import { BrandLogo } from "@/components/BrandLogo";
import { AdminHomeCustomizer } from "@/components/AdminHomeCustomizer";
import { AdminAccountingTab } from "@/components/AdminAccountingTab";
import { AdminAiCommander } from "@/components/AdminAiCommander";
import { AdminCustomersTab } from "@/components/AdminCustomersTab";
import { AdminReviewsTab } from "@/components/AdminReviewsTab";
import { AdminLayout } from "@/components/admin/AdminLayout";
import { AdminOverviewTab } from "@/components/admin/AdminOverviewTab";
import { AdminOrdersTab } from "@/components/admin/AdminOrdersTab";
import { AdminProductsTab } from "@/components/admin/AdminProductsTab";
import { AdminCouponsTab } from "@/components/admin/AdminCouponsTab";
import { AdminSettingsTab } from "@/components/admin/AdminSettingsTab";
import { AdminAccessLogsTab } from "@/components/admin/AdminAccessLogsTab";
import { AdminPersonalLedgerTab } from "@/components/admin/AdminPersonalLedgerTab";
import {
  formatAdminPrice,
  type AdminTabId,
} from "@/components/admin/adminTypes";

const SEEN_ORDERS_KEY = "sole-admin-seen-orders";
const SOUND_MUTED_KEY = "sole-admin-sound-muted";

function playNotificationChime() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const notes = [587.33, 880]; // D5 -> A5 chime
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + idx * 0.14);
      gain.gain.setValueAtTime(0.001, now + idx * 0.14);
      gain.gain.exponentialRampToValueAtTime(0.18, now + idx * 0.14 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.14 + 0.35);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.14);
      osc.stop(now + idx * 0.14 + 0.36);
    });
  } catch {
    // Ignore autoplay restrictions before user interaction
  }
}

function loadSeenOrderIds(): Set<number> {
  try {
    const raw = localStorage.getItem(SEEN_ORDERS_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return new Set(parsed.filter((n) => typeof n === "number"));
    }
  } catch {
    // ignore storage parse error
  }
  return new Set();
}

function saveSeenOrderIds(ids: Set<number>) {
  try {
    localStorage.setItem(SEEN_ORDERS_KEY, JSON.stringify(Array.from(ids)));
  } catch {
    // ignore storage write error
  }
}

function AdminLoginGate({ onSuccess }: { onSuccess: () => void }) {
  const [token, setToken] = useState("");
  const [showToken, setShowToken] = useState(false);
  const [error, setError] = useState("");
  const utils = trpc.useUtils();

  const verifyMutation = trpc.admin.verifyToken.useMutation({
    onSuccess: async (result) => {
      if (result.success) {
        sessionStorage.setItem("sole-admin-token", "verified");
        await utils.auth.me.invalidate();
        toast.success("أهلاً بك في لوحة تحكم A2Z!");
        onSuccess();
      } else if (result.blocked) {
        setError(result.message || "محاولات كتير جداً. جرب بعد 15 دقيقة.");
      } else {
        setError(result.message || "كود غلط. حاول تاني.");
      }
    },
    onError: (err) => {
      setError(err.message || "حصل خطأ في الاتصال. جرب تاني.");
    },
  });

  const handleVerify = (e: React.FormEvent) => {
    e.preventDefault();
    if (!token.trim()) return;
    setError("");
    verifyMutation.mutate({ token: token.trim() });
  };

  return (
    <div
      className="min-h-screen flex items-center justify-center bg-background px-4"
      dir="rtl"
    >
      <div className="w-full max-w-md">
        <div className="luxury-hero-card rounded-3xl p-8 text-center">
          <div className="mx-auto mb-4 flex size-16 items-center justify-center rounded-2xl border border-primary/40 bg-primary/15 shadow-[0_0_24px_rgba(242,202,80,0.2)]">
            <BrandLogo size={36} />
          </div>
          <h1 className="gold-text font-serif text-2xl font-extrabold">
            لوحة تحكم A2Z
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            أدخل كود الأدمن السري للدخول إلى غرفة قيادة المتجر والمنتجات والطلبات
          </p>
          <form onSubmit={handleVerify} className="mt-6 space-y-4">
            <div className="relative">
              <input
                type={showToken ? "text" : "password"}
                value={token}
                onChange={(e) => {
                  setToken(e.target.value);
                  setError("");
                }}
                placeholder="أدخل كود الأدمن السري"
                className="w-full rounded-xl border border-primary/25 bg-background/70 px-4 py-3 pl-11 text-center text-base font-mono tracking-wider focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30"
                autoFocus
                disabled={verifyMutation.isPending}
              />
              <button
                type="button"
                onClick={() => setShowToken((v) => !v)}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-primary"
                aria-label={showToken ? "إخفاء الكود" : "إظهار الكود"}
              >
                {showToken ? (
                  <EyeOff className="size-4" />
                ) : (
                  <Eye className="size-4" />
                )}
              </button>
            </div>
            {error && (
              <p className="text-sm font-medium text-destructive">{error}</p>
            )}
            <button
              type="submit"
              className="btn-luxury-gold flex h-12 w-full items-center justify-center gap-2 rounded-xl text-sm disabled:opacity-60"
              disabled={verifyMutation.isPending || !token.trim()}
            >
              {verifyMutation.isPending ? (
                <>
                  <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-[#1c1400]" />
                  جاري التحقق وتفعيل الصلاحيات...
                </>
              ) : (
                "دخول لوحة التحكم"
              )}
            </button>
          </form>
          <div className="mt-6 flex items-center justify-between border-t border-border pt-4 text-xs text-muted-foreground">
            <span>محمية بكود صاحب المتجر</span>
            <Link href="/">
              <span className="text-primary hover:underline">العودة للمتجر</span>
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}

function AuthGuard({ children }: { children: React.ReactNode }) {
  const { user, loading, refresh } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary" />
      </div>
    );
  }

  if (!user || user.role !== "admin") {
    return <AdminLoginGate onSuccess={() => refresh()} />;
  }

  return <>{children}</>;
}

function AdminDashboard() {
  const { logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const [activeTab, setActiveTab] = useState<AdminTabId>("overview");
  const [highlightedOrderId, setHighlightedOrderId] = useState<number | null>(
    null
  );
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [seenOrderIds, setSeenOrderIds] = useState<Set<number>>(() =>
    loadSeenOrderIds()
  );
  const [soundMuted, setSoundMuted] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SOUND_MUTED_KEY) === "1";
    } catch {
      return false;
    }
  });
  const [browserNotifPermission, setBrowserNotifPermission] =
    useState<NotificationPermission>(() => {
      if (typeof window !== "undefined" && "Notification" in window) {
        return Notification.permission;
      }
      return "default";
    });

  const knownOrderIdsRef = useRef<Set<number> | null>(null);
  const prevPendingCountRef = useRef<number | null>(null);

  const {
    data: orders,
    isLoading: ordersLoading,
    isFetching: ordersFetching,
    refetch: refetchOrders,
  } = trpc.admin.orders.useQuery(undefined, {
    refetchInterval: false,
    refetchOnWindowFocus: true,
  });

  const { data: allProducts } = trpc.admin.products.useQuery(undefined, {
    refetchOnWindowFocus: false,
  });
  const { data: allReviews } = trpc.admin.reviews.useQuery(undefined, {
    refetchOnWindowFocus: false,
  });

  const { data: livePendingCount } = trpc.admin.pendingOrdersCount.useQuery(
    undefined,
    {
      refetchInterval: 15000,
      refetchOnWindowFocus: true,
    }
  );

  useEffect(() => {
    if (typeof livePendingCount !== "number") return;
    if (
      prevPendingCountRef.current !== null &&
      prevPendingCountRef.current !== livePendingCount
    ) {
      void refetchOrders();
    }
    prevPendingCountRef.current = livePendingCount;
  }, [livePendingCount, refetchOrders]);

  const markOrderSeen = useCallback((orderId: number) => {
    setSeenOrderIds((prev) => {
      if (prev.has(orderId)) return prev;
      const next = new Set(prev);
      next.add(orderId);
      saveSeenOrderIds(next);
      return next;
    });
  }, []);

  const markAllSeen = useCallback(() => {
    if (!orders) return;
    const next = new Set(seenOrderIds);
    orders.forEach((o) => next.add(o.id));
    setSeenOrderIds(next);
    saveSeenOrderIds(next);
    toast.success("تم تحديد كل الإشعارات كمقروءة");
  }, [orders, seenOrderIds]);

  const jumpToOrder = useCallback(
    (orderId: number) => {
      setActiveTab("orders");
      setHighlightedOrderId(orderId);
      setNotificationsOpen(false);
      markOrderSeen(orderId);
    },
    [markOrderSeen]
  );

  useEffect(() => {
    if (!orders) return;
    const currentIds = new Set(orders.map((o) => o.id));

    if (knownOrderIdsRef.current === null) {
      knownOrderIdsRef.current = currentIds;
      if (seenOrderIds.size === 0 && orders.length > 0) {
        const initialSeen = new Set(
          orders.filter((o) => o.status !== "pending").map((o) => o.id)
        );
        setSeenOrderIds(initialSeen);
        saveSeenOrderIds(initialSeen);
      }
      return;
    }

    const newlyArrived = orders.filter(
      (o) => !knownOrderIdsRef.current!.has(o.id)
    );
    if (newlyArrived.length > 0) {
      if (!soundMuted) {
        playNotificationChime();
      }

      newlyArrived.forEach((newOrder) => {
        toast.success(
          `🔔 طلب جديد #${newOrder.id} من ${newOrder.shippingName}`,
          {
            description: `الإجمالي: ${formatAdminPrice(newOrder.total)} — ${newOrder.shippingCity}`,
            duration: 10000,
            action: {
              label: "عرض الطلب",
              onClick: () => jumpToOrder(newOrder.id),
            },
          }
        );

        if (
          typeof window !== "undefined" &&
          "Notification" in window &&
          Notification.permission === "granted"
        ) {
          try {
            new Notification(`طلب جديد #${newOrder.id} — A2Z`, {
              body: `${newOrder.shippingName} طلب بقيمة ${formatAdminPrice(newOrder.total)} (${newOrder.shippingCity})`,
            });
          } catch {
            // ignore browser notification error
          }
        }
      });
    }

    knownOrderIdsRef.current = currentIds;
  }, [orders, soundMuted, jumpToOrder, seenOrderIds.size]);

  const unreadOrders = useMemo(() => {
    return (orders ?? []).filter(
      (o) => !seenOrderIds.has(o.id) && o.status !== "cancelled"
    );
  }, [orders, seenOrderIds]);

  const unreadOrderIdSet = useMemo(
    () => new Set(unreadOrders.map((o) => o.id)),
    [unreadOrders]
  );

  const pendingOrdersCount = useMemo(() => {
    return (orders ?? []).filter(
      (o) => o.status === "pending" || o.status === "awaiting_payment"
    ).length;
  }, [orders]);

  const lowStockCount = useMemo(() => {
    return (allProducts ?? []).filter((p) => p.stock <= 5).length;
  }, [allProducts]);

  const pendingReviewsCount = useMemo(() => {
    return (allReviews ?? []).filter((r) => !r.isApproved).length;
  }, [allReviews]);

  const toggleSound = () => {
    setSoundMuted((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SOUND_MUTED_KEY, next ? "1" : "0");
      } catch {}
      if (!next) playNotificationChime();
      return next;
    });
  };

  const requestDesktopNotifications = async () => {
    if (typeof window === "undefined" || !("Notification" in window)) {
      toast.error("المتصفح لا يدعم إشعارات سطح المكتب");
      return;
    }
    const perm = await Notification.requestPermission();
    setBrowserNotifPermission(perm);
    if (perm === "granted") {
      toast.success("تم تفعيل إشعارات المتصفح للطلبات الجديدة");
    } else {
      toast.error("تم رفض إذن الإشعارات من المتصفح");
    }
  };

  const handleLogout = async () => {
    sessionStorage.removeItem("sole-admin-token");
    await logout();
    toast.success("تم تسجيل الخروج من لوحة التحكم");
  };

  return (
    <AdminLayout
      activeTab={activeTab}
      onSelectTab={setActiveTab}
      pendingOrdersCount={pendingOrdersCount}
      lowStockCount={lowStockCount}
      pendingReviewsCount={pendingReviewsCount}
      unreadOrders={unreadOrders}
      notificationsOpen={notificationsOpen}
      onNotificationsOpenChange={setNotificationsOpen}
      onMarkAllSeen={markAllSeen}
      onJumpToOrder={jumpToOrder}
      soundMuted={soundMuted}
      onToggleSound={toggleSound}
      browserNotifPermission={browserNotifPermission}
      onRequestDesktopNotifications={requestDesktopNotifications}
      theme={theme}
      onToggleTheme={toggleTheme}
      onLogout={handleLogout}
    >
      {activeTab === "overview" && (
        <AdminOverviewTab
          orders={orders}
          ordersLoading={ordersLoading}
          pendingOrdersCount={pendingOrdersCount}
          pendingReviewsCount={pendingReviewsCount}
          onNavigate={setActiveTab}
          onJumpToOrder={jumpToOrder}
        />
      )}
      {activeTab === "commander" && <AdminAiCommander />}
      {activeTab === "personal" && <AdminPersonalLedgerTab />}
      {activeTab === "orders" && (
        <AdminOrdersTab
          orders={orders}
          isLoading={ordersLoading}
          isFetching={ordersFetching}
          refetch={refetchOrders}
          unreadOrderIds={unreadOrderIdSet}
          highlightedOrderId={highlightedOrderId}
          onMarkSeen={markOrderSeen}
        />
      )}
      {activeTab === "products" && <AdminProductsTab />}
      {activeTab === "customers" && <AdminCustomersTab />}
      {activeTab === "reviews" && <AdminReviewsTab />}
      {activeTab === "accounting" && <AdminAccountingTab orders={orders} />}
      {activeTab === "home" && <AdminHomeCustomizer />}
      {activeTab === "coupons" && <AdminCouponsTab />}
      {activeTab === "settings" && <AdminSettingsTab />}
      {activeTab === "logs" && <AdminAccessLogsTab />}
    </AdminLayout>
  );
}

export default function Admin() {
  useEffect(() => {
    const robotsMeta = document.querySelector('meta[name="robots"]');
    const previous = robotsMeta?.getAttribute("content") ?? null;
    if (robotsMeta) {
      robotsMeta.setAttribute("content", "noindex, nofollow");
    } else {
      const meta = document.createElement("meta");
      meta.name = "robots";
      meta.content = "noindex, nofollow";
      document.head.appendChild(meta);
    }
    return () => {
      const currentMeta = document.querySelector('meta[name="robots"]');
      if (currentMeta && previous !== null) {
        currentMeta.setAttribute("content", previous);
      }
    };
  }, []);

  return (
    <AuthGuard>
      <AdminDashboard />
    </AuthGuard>
  );
}
