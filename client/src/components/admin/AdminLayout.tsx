import { useState, type ReactNode } from "react";
import { Link } from "wouter";
import {
  Bell,
  BellRing,
  CheckCheck,
  ExternalLink,
  LogOut,
  Menu,
  Moon,
  Sparkles,
  Sun,
  Volume2,
  VolumeX,
  ChevronLeft,
} from "lucide-react";
import { BrandLogo } from "@/components/BrandLogo";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import {
  ADMIN_MORE_MOBILE_TABS,
  ADMIN_NAV_GROUPS,
  ADMIN_NAV_ITEMS,
  formatAdminDate,
  formatAdminPrice,
  getAdminNavItem,
  type AdminTabId,
} from "./adminTypes";

export interface AdminNotificationOrder {
  id: number;
  shippingName: string;
  shippingCity: string;
  total: number;
  createdAt: Date | string;
  items: { id: number }[];
}

interface AdminLayoutProps {
  activeTab: AdminTabId;
  onSelectTab: (tab: AdminTabId) => void;
  pendingOrdersCount: number;
  lowStockCount: number;
  pendingReviewsCount: number;
  unreadOrders: AdminNotificationOrder[];
  notificationsOpen: boolean;
  onNotificationsOpenChange: (open: boolean) => void;
  onMarkAllSeen: () => void;
  onJumpToOrder: (orderId: number) => void;
  soundMuted: boolean;
  onToggleSound: () => void;
  browserNotifPermission: NotificationPermission;
  onRequestDesktopNotifications: () => void;
  theme: "light" | "dark" | string;
  onToggleTheme?: () => void;
  onLogout: () => Promise<void> | void;
  children: ReactNode;
}

export function AdminLayout({
  activeTab,
  onSelectTab,
  pendingOrdersCount,
  lowStockCount,
  pendingReviewsCount,
  unreadOrders,
  notificationsOpen,
  onNotificationsOpenChange,
  onMarkAllSeen,
  onJumpToOrder,
  soundMuted,
  onToggleSound,
  browserNotifPermission,
  onRequestDesktopNotifications,
  theme,
  onToggleTheme,
  onLogout,
  children,
}: AdminLayoutProps) {
  const [moreSheetOpen, setMoreSheetOpen] = useState(false);

  const currentItem = getAdminNavItem(activeTab);
  const CurrentIcon = currentItem.icon;
  const isMoreTabActive = ADMIN_MORE_MOBILE_TABS.includes(activeTab);

  const getBadgeCount = (tabId: AdminTabId): number => {
    if (tabId === "orders") return pendingOrdersCount;
    if (tabId === "products") return lowStockCount;
    if (tabId === "reviews") return pendingReviewsCount;
    return 0;
  };

  const handleTabSelect = (tabId: AdminTabId) => {
    onSelectTab(tabId);
    setMoreSheetOpen(false);
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  const moreBadgeTotal = pendingReviewsCount;

  return (
    <div
      className="min-h-screen bg-background text-foreground flex flex-col lg:flex-row"
      dir="rtl"
    >
      {/* Desktop Luxury RTL Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-[272px] lg:shrink-0 lg:sticky lg:top-0 lg:h-screen border-l border-primary/15 bg-card/95 backdrop-blur-xl shadow-[0_0_40px_rgba(0,0,0,0.2)] z-30">
        {/* Brand Header */}
        <div className="px-5 pt-5 pb-4 border-b border-border/60">
          <button
            type="button"
            onClick={() => handleTabSelect("overview")}
            className="flex items-center gap-3 text-right w-full group"
          >
            <div className="flex size-11 shrink-0 items-center justify-center rounded-2xl border border-primary/40 bg-gradient-to-br from-primary/20 via-primary/10 to-transparent shadow-[0_0_20px_rgba(242,202,80,0.18)] transition-transform group-hover:scale-105">
              <BrandLogo size={26} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="gold-text font-serif text-lg font-extrabold tracking-tight">
                  A2Z ADMIN
                </span>
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 text-[9px] font-bold text-emerald-500">
                  <span className="size-1.5 rounded-full bg-emerald-500 animate-pulse" />
                  مباشر
                </span>
              </div>
              <p className="text-[11px] text-muted-foreground truncate">
                غرفة القيادة وإدارة المتجر
              </p>
            </div>
          </button>
        </div>

        {/* Grouped Navigation */}
        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
          {ADMIN_NAV_GROUPS.map((group) => {
            const items = ADMIN_NAV_ITEMS.filter((i) => i.group === group.id);
            return (
              <div key={group.id}>
                <p className="px-3 mb-2 text-[10px] font-bold tracking-wider uppercase text-muted-foreground/80">
                  {group.label}
                </p>
                <div className="space-y-1">
                  {items.map((item) => {
                    const Icon = item.icon;
                    const isActive = activeTab === item.id;
                    const badge = getBadgeCount(item.id);
                    const isGold = item.accent === "gold";

                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => handleTabSelect(item.id)}
                        className={`w-full flex items-center justify-between gap-2.5 rounded-xl px-3 py-2.5 text-sm font-semibold transition-all duration-150 ${
                          isActive
                            ? isGold
                              ? "btn-luxury-gold shadow-[0_6px_24px_rgba(242,202,80,0.28)]"
                              : "bg-primary/14 text-primary border border-primary/30 shadow-sm"
                            : isGold
                              ? "border border-primary/25 bg-primary/8 text-primary hover:bg-primary/15"
                              : "text-foreground/80 hover:bg-muted/70 hover:text-foreground border border-transparent"
                        }`}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <Icon
                            className={`size-4 shrink-0 ${
                              isActive
                                ? isGold
                                  ? "text-[#1a1200]"
                                  : "text-primary"
                                : isGold
                                  ? "text-primary"
                                  : "text-muted-foreground"
                            }`}
                          />
                          <span className="truncate">{item.label}</span>
                        </span>
                        {badge > 0 && (
                          <Badge
                            variant={
                              item.id === "orders"
                                ? "destructive"
                                : item.id === "products"
                                  ? "secondary"
                                  : "outline"
                            }
                            className={`h-5 min-w-5 px-1.5 text-[10px] font-bold shrink-0 ${
                              item.id === "products"
                                ? "bg-amber-500/15 text-amber-500 border border-amber-500/30"
                                : ""
                            }`}
                          >
                            {badge > 99 ? "99+" : badge}
                          </Badge>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </nav>

        {/* Sidebar Footer Actions */}
        <div className="p-3 border-t border-border/60 space-y-2 bg-background/40">
          <Link href="/">
            <Button
              variant="outline"
              size="sm"
              className="w-full justify-between rounded-xl border-primary/20 hover:border-primary/45 text-xs h-9"
            >
              <span className="flex items-center gap-2">
                <ExternalLink className="size-3.5 text-primary" />
                معاينة المتجر
              </span>
              <ChevronLeft className="size-3.5 text-muted-foreground" />
            </Button>
          </Link>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void onLogout()}
            className="w-full justify-start gap-2 rounded-xl text-xs h-9 text-destructive hover:text-destructive hover:bg-destructive/10"
          >
            <LogOut className="size-3.5" />
            تسجيل الخروج
          </Button>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 min-w-0 flex flex-col min-h-screen">
        {/* Clean Sticky Top Header (Safe-Area Aware) */}
        <header
          className="sticky top-0 z-30 border-b border-primary/15 bg-card/90 backdrop-blur-xl shadow-[0_4px_24px_rgba(0,0,0,0.18)]"
          style={{ paddingTop: "env(safe-area-inset-top, 0px)" }}
        >
          <div className="mx-auto max-w-7xl flex items-center justify-between gap-3 px-4 md:px-6 h-16">
            {/* Active Page Identity */}
            <div className="flex items-center gap-3 min-w-0">
              {/* Mobile Brand / Back to Overview */}
              <button
                type="button"
                onClick={() => handleTabSelect("overview")}
                className="lg:hidden flex size-9 shrink-0 items-center justify-center rounded-xl border border-primary/35 bg-primary/12 shadow-[0_0_12px_rgba(242,202,80,0.15)]"
                aria-label="العودة للرئيسية"
              >
                <BrandLogo size={20} />
              </button>

              {/* Desktop Section Icon */}
              <div
                className={`hidden lg:flex size-10 shrink-0 items-center justify-center rounded-xl border ${
                  currentItem.accent === "gold"
                    ? "border-primary/40 bg-primary/15 text-primary"
                    : "border-border bg-muted/60 text-primary"
                }`}
              >
                <CurrentIcon className="size-5" />
              </div>

              <div className="min-w-0">
                <h1 className="font-serif text-base sm:text-lg font-extrabold leading-tight truncate flex items-center gap-2">
                  <span className={currentItem.accent === "gold" ? "gold-text" : ""}>
                    {currentItem.label}
                  </span>
                  {activeTab === "orders" && pendingOrdersCount > 0 && (
                    <Badge variant="destructive" className="h-5 px-1.5 text-[10px]">
                      {pendingOrdersCount} معلق
                    </Badge>
                  )}
                </h1>
                <p className="text-[11px] sm:text-xs text-muted-foreground truncate">
                  {currentItem.description}
                </p>
              </div>
            </div>

            {/* Header Utility Actions */}
            <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
              {/* Sound Toggle */}
              <Button
                variant="ghost"
                size="icon"
                className="size-9 rounded-full"
                onClick={onToggleSound}
                title={soundMuted ? "تشغيل صوت الإشعارات" : "كتم صوت الإشعارات"}
                aria-label={soundMuted ? "تشغيل صوت الإشعارات" : "كتم صوت الإشعارات"}
              >
                {soundMuted ? (
                  <VolumeX className="size-4 text-muted-foreground" />
                ) : (
                  <Volume2 className="size-4 text-primary" />
                )}
              </Button>

              {/* Notifications Bell */}
              <Popover
                open={notificationsOpen}
                onOpenChange={onNotificationsOpenChange}
              >
                <PopoverTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="relative size-9 rounded-full"
                    aria-label="إشعارات الطلبات"
                  >
                    {unreadOrders.length > 0 ? (
                      <BellRing className="size-4.5 text-primary animate-pulse" />
                    ) : (
                      <Bell className="size-4.5" />
                    )}
                    {unreadOrders.length > 0 && (
                      <span className="absolute -top-0.5 -right-0.5 flex min-w-4.5 h-4.5 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-bold text-destructive-foreground">
                        {unreadOrders.length > 99 ? "99+" : unreadOrders.length}
                      </span>
                    )}
                  </Button>
                </PopoverTrigger>
                <PopoverContent align="end" className="w-80 sm:w-96 p-0" dir="rtl">
                  <div className="flex items-center justify-between border-b border-border px-4 py-3">
                    <div>
                      <h3 className="font-bold text-sm">إشعارات الطلبات</h3>
                      <p className="text-xs text-muted-foreground">
                        {unreadOrders.length > 0
                          ? `${unreadOrders.length} طلبات جديدة غير مقروءة`
                          : "كل الإشعارات مقروءة"}
                      </p>
                    </div>
                    {unreadOrders.length > 0 && (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-xs h-7"
                        onClick={onMarkAllSeen}
                      >
                        <CheckCheck className="ml-1 size-3.5" />
                        قراءة الكل
                      </Button>
                    )}
                  </div>

                  {browserNotifPermission !== "granted" && (
                    <div className="border-b border-border bg-primary/5 px-4 py-2.5 flex items-center justify-between gap-2">
                      <span className="text-xs text-muted-foreground">
                        فعّل إشعارات المتصفح حتى لو التبويب مقفول
                      </span>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 text-xs shrink-0"
                        onClick={onRequestDesktopNotifications}
                      >
                        تفعيل
                      </Button>
                    </div>
                  )}

                  <div className="max-h-80 overflow-y-auto divide-y divide-border">
                    {unreadOrders.length === 0 ? (
                      <div className="py-10 text-center text-sm text-muted-foreground">
                        <Bell className="mx-auto mb-2 size-8 opacity-30" />
                        مفيش إشعارات جديدة حالياً
                      </div>
                    ) : (
                      unreadOrders.slice(0, 15).map((order) => (
                        <button
                          key={order.id}
                          type="button"
                          onClick={() => onJumpToOrder(order.id)}
                          className="w-full text-right px-4 py-3 hover:bg-muted/50 transition-colors flex items-start justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-semibold">
                              طلب جديد #{order.id} — {order.shippingName}
                            </p>
                            <p className="text-xs text-muted-foreground mt-0.5">
                              {order.shippingCity} • {order.items.length} منتج
                            </p>
                            <p className="text-[11px] text-muted-foreground mt-0.5">
                              {formatAdminDate(order.createdAt)}
                            </p>
                          </div>
                          <span className="font-bold text-sm text-primary shrink-0">
                            {formatAdminPrice(order.total)}
                          </span>
                        </button>
                      ))
                    )}
                  </div>
                </PopoverContent>
              </Popover>

              {/* Theme Toggle */}
              <Button
                variant="ghost"
                size="icon"
                className="size-9 rounded-full"
                onClick={onToggleTheme}
                aria-label="تغيير المظهر"
              >
                {theme === "dark" ? (
                  <Sun className="size-4 text-primary" />
                ) : (
                  <Moon className="size-4" />
                )}
              </Button>

              {/* Quick Store Link (Mobile Compact Icon) */}
              <Link href="/" className="lg:hidden">
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-9 rounded-full"
                  aria-label="العودة للمتجر"
                >
                  <ExternalLink className="size-4" />
                </Button>
              </Link>
            </div>
          </div>
        </header>

        {/* Main Content Canvas */}
        <main className="flex-1 mx-auto w-full max-w-7xl px-3.5 sm:px-5 lg:px-7 py-5 pb-28 lg:pb-10">
          {children}
        </main>
      </div>

      {/* Mobile Native-App Bottom Navigation Dock */}
      <nav
        aria-label="التنقل السريع للوحة التحكم"
        className="lg:hidden fixed bottom-0 inset-x-0 z-40 border-t border-primary/20 bg-card/95 backdrop-blur-xl shadow-[0_-8px_30px_rgba(0,0,0,0.3)]"
        style={{ paddingBottom: "env(safe-area-inset-bottom, 0px)" }}
      >
        <div className="grid grid-cols-5 items-end px-1.5 pt-1.5 pb-1.5 gap-0.5 max-w-lg mx-auto">
          {/* 1. Overview */}
          <MobileDockButton
            item={getAdminNavItem("overview")}
            active={activeTab === "overview"}
            onClick={() => handleTabSelect("overview")}
          />

          {/* 2. Orders */}
          <MobileDockButton
            item={getAdminNavItem("orders")}
            active={activeTab === "orders"}
            badge={pendingOrdersCount}
            badgeTone="destructive"
            onClick={() => handleTabSelect("orders")}
          />

          {/* 3. Center Elevated AI Hub */}
          <button
            type="button"
            onClick={() => handleTabSelect("commander")}
            className="flex flex-col items-center justify-center -mt-4 group"
          >
            <span
              className={`flex size-12 items-center justify-center rounded-2xl border transition-all duration-200 ${
                activeTab === "commander"
                  ? "btn-luxury-gold border-primary shadow-[0_8px_24px_rgba(242,202,80,0.45)] scale-105"
                  : "bg-gradient-to-br from-primary/25 via-primary/15 to-card border-primary/45 text-primary shadow-[0_6px_20px_rgba(0,0,0,0.35)]"
              }`}
            >
              <Sparkles
                className={`size-5 ${
                  activeTab === "commander" ? "text-[#1a1200]" : "text-primary"
                }`}
              />
            </span>
            <span
              className={`mt-1 text-[10px] font-extrabold leading-none ${
                activeTab === "commander" ? "text-primary" : "text-muted-foreground"
              }`}
            >
              مركز AI
            </span>
          </button>

          {/* 4. Products */}
          <MobileDockButton
            item={getAdminNavItem("products")}
            active={activeTab === "products"}
            badge={lowStockCount}
            badgeTone="amber"
            onClick={() => handleTabSelect("products")}
          />

          {/* 5. More Drawer Trigger */}
          <button
            type="button"
            onClick={() => setMoreSheetOpen(true)}
            className={`relative flex flex-col items-center justify-center rounded-xl py-1.5 px-1 transition-colors ${
              isMoreTabActive || moreSheetOpen
                ? "text-primary bg-primary/10"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <div className="relative">
              <Menu className="size-5" />
              {moreBadgeTotal > 0 && (
                <span className="absolute -top-1.5 -left-2 flex min-w-4 h-4 items-center justify-center rounded-full bg-primary px-1 text-[9px] font-bold text-primary-foreground">
                  {moreBadgeTotal}
                </span>
              )}
            </div>
            <span className="mt-1 text-[10px] font-bold leading-none">
              المزيد
            </span>
          </button>
        </div>
      </nav>

      {/* Mobile "المزيد" Navigation Drawer */}
      <Sheet open={moreSheetOpen} onOpenChange={setMoreSheetOpen}>
        <SheetContent
          side="bottom"
          dir="rtl"
          className="rounded-t-3xl border-t border-primary/25 bg-card px-4 pt-5 pb-[calc(env(safe-area-inset-bottom,0px)+1.25rem)] max-h-[85vh] overflow-y-auto"
        >
          <SheetHeader className="text-right pb-3 border-b border-border/60">
            <SheetTitle className="gold-text font-serif text-lg font-extrabold flex items-center gap-2">
              <BrandLogo size={22} />
              أقسام لوحة التحكم
            </SheetTitle>
            <SheetDescription className="text-xs">
              تنقّل بسرعة بين الحسابات، العملاء، تخصيص المتجر، والإعدادات
            </SheetDescription>
          </SheetHeader>

          <div className="grid grid-cols-2 gap-2.5 pt-4">
            {ADMIN_MORE_MOBILE_TABS.map((tabId) => {
              const item = getAdminNavItem(tabId);
              const Icon = item.icon;
              const isActive = activeTab === tabId;
              const badge = getBadgeCount(tabId);

              return (
                <button
                  key={tabId}
                  type="button"
                  onClick={() => handleTabSelect(tabId)}
                  className={`relative flex flex-col items-start gap-2 rounded-2xl border p-3.5 text-right transition-all ${
                    isActive
                      ? "border-primary/50 bg-primary/12 shadow-[0_4px_18px_rgba(242,202,80,0.12)]"
                      : "border-border/70 bg-background/60 hover:border-primary/30 hover:bg-muted/40"
                  }`}
                >
                  <div className="flex w-full items-center justify-between">
                    <span
                      className={`flex size-9 items-center justify-center rounded-xl ${
                        isActive
                          ? "bg-primary text-primary-foreground"
                          : "bg-primary/10 text-primary"
                      }`}
                    >
                      <Icon className="size-4.5" />
                    </span>
                    {badge > 0 && (
                      <Badge variant="destructive" className="h-5 px-1.5 text-[10px]">
                        {badge}
                      </Badge>
                    )}
                  </div>
                  <div className="min-w-0 w-full">
                    <p className="text-sm font-bold leading-snug truncate">
                      {item.label}
                    </p>
                    <p className="text-[11px] text-muted-foreground line-clamp-1 mt-0.5">
                      {item.description}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Drawer Quick Footer Actions */}
          <div className="mt-4 pt-4 border-t border-border/60 grid grid-cols-2 gap-2.5">
            <Link href="/" onClick={() => setMoreSheetOpen(false)}>
              <Button
                variant="outline"
                className="w-full rounded-xl h-10 text-xs font-bold border-primary/25"
              >
                <ExternalLink className="ml-1.5 size-3.5 text-primary" />
                معاينة المتجر
              </Button>
            </Link>
            <Button
              variant="outline"
              onClick={() => {
                setMoreSheetOpen(false);
                void onLogout();
              }}
              className="w-full rounded-xl h-10 text-xs font-bold border-destructive/30 text-destructive hover:bg-destructive/10 hover:text-destructive"
            >
              <LogOut className="ml-1.5 size-3.5" />
              تسجيل الخروج
            </Button>
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}

function MobileDockButton({
  item,
  active,
  badge = 0,
  badgeTone = "destructive",
  onClick,
}: {
  item: ReturnType<typeof getAdminNavItem>;
  active: boolean;
  badge?: number;
  badgeTone?: "destructive" | "amber";
  onClick: () => void;
}) {
  const Icon = item.icon;
  return (
    <button
      type="button"
      onClick={onClick}
      className={`relative flex flex-col items-center justify-center rounded-xl py-1.5 px-1 transition-colors ${
        active
          ? "text-primary bg-primary/10"
          : "text-muted-foreground hover:text-foreground"
      }`}
    >
      <div className="relative">
        <Icon className="size-5" />
        {badge > 0 && (
          <span
            className={`absolute -top-1.5 -left-2 flex min-w-4 h-4 items-center justify-center rounded-full px-1 text-[9px] font-extrabold ${
              badgeTone === "destructive"
                ? "bg-destructive text-destructive-foreground"
                : "bg-amber-500 text-black"
            }`}
          >
            {badge > 99 ? "99+" : badge}
          </span>
        )}
      </div>
      <span className="mt-1 text-[10px] font-bold leading-none truncate max-w-full">
        {item.shortLabel}
      </span>
    </button>
  );
}
