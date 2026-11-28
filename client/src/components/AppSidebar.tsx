import {
  Home,
  Store,
  Star,
  Sparkles,
  Heart,
  ShoppingBag,
  User,
  CreditCard,
  Dumbbell,
  Atom,
  Zap,
  Activity,
  Flame,
  Pill,
  HeartPulse,
  Award,
  Crown,
  ChevronLeft,
  Moon,
  Sun,
} from "lucide-react";
import { useLocation } from "wouter";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { BrandLogo } from "./BrandLogo";
import { useCart } from "@/contexts/CartContext";
import { useFavorites } from "@/contexts/FavoritesContext";
import { useAuth } from "@/_core/hooks/useAuth";
import { useTheme } from "@/contexts/ThemeContext";
import { cn } from "@/lib/utils";

type AppSidebarProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  storeName: string;
};

const CATEGORIES = [
  { label: "بروتين", sub: "واي وأيزوليت وضخامة", href: `/store?category=${encodeURIComponent("بروتين")}`, icon: Dumbbell },
  { label: "كرياتين", sub: "مونوهيدرات وHCL", href: `/store?category=${encodeURIComponent("كرياتين")}`, icon: Atom },
  { label: "بري وورك أوت وسيترولين", sub: "طاقة وبامب قوي", href: `/store?category=${encodeURIComponent("بري وورك أوت وسيترولين")}`, icon: Zap },
  { label: "أحماض أمينية واستشفاء", sub: "BCAA • EAA • جلوتامين", href: `/store?category=${encodeURIComponent("أحماض أمينية واستشفاء")}`, icon: Activity },
  { label: "حوارق دهون وطاقة", sub: "كارنيتين وتنشيف", href: `/store?category=${encodeURIComponent("حوارق دهون وطاقة")}`, icon: Flame },
  { label: "فيتامينات", sub: "مالتي • D3+K2 • مغنيسيوم", href: `/store?category=${encodeURIComponent("فيتامينات")}`, icon: Pill },
  { label: "صحة وعافية", sub: "أوميجا 3 • كولاجين • أشواجندا", href: `/store?category=${encodeURIComponent("صحة وعافية")}`, icon: HeartPulse },
  { label: "إكسسوارات الجيم", sub: "شيكر • شدادات • معصم • أحزمة", href: `/store?category=${encodeURIComponent("إكسسوارات الجيم")}`, icon: Award },
];

export function AppSidebar({
  open,
  onOpenChange,
  storeName,
}: AppSidebarProps) {
  const [location, setLocation] = useLocation();
  const { count: cartCount, openCart } = useCart();
  const { count: favCount } = useFavorites();
  const { user } = useAuth();
  const { theme, toggleTheme } = useTheme();

  const go = (href: string) => {
    onOpenChange(false);
    setLocation(href);
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="flex w-[86vw] max-w-[340px] flex-col border-l border-primary/20 bg-[#0d1015] p-0 text-[#f4f0e6]"
      >
        {/* Luxury Obsidian-Gold Header */}
        <SheetHeader className="border-b border-primary/15 bg-gradient-to-b from-primary/10 via-[#12161d] to-[#0d1015] px-5 py-4 text-right">
          <div className="flex items-center gap-3 pl-7">
            <div className="flex size-11 shrink-0 items-center justify-center rounded-xl border border-primary/40 bg-primary/15 shadow-[0_0_16px_rgba(242,202,80,0.2)]">
              <BrandLogo size={26} />
            </div>
            <div className="min-w-0">
              <SheetTitle className="gold-text font-serif text-lg font-extrabold truncate">
                {storeName}
              </SheetTitle>
              <SheetDescription className="text-[11px] text-white/65 flex items-center gap-1">
                <Crown className="size-3 text-primary" />
                {user?.name && user.name !== "عميل زائر"
                  ? `أهلاً بك، ${user.name}`
                  : "بوتيك المكملات الفاخرة"}
              </SheetDescription>
            </div>
          </div>
        </SheetHeader>

        {/* Scrollable Navigation Sections */}
        <div className="flex-1 overflow-y-auto px-4 py-4 space-y-5">
          {/* Section 1: Main Navigation */}
          <div>
            <p className="mb-2 px-2 text-[11px] font-bold uppercase tracking-wider text-primary/90">
              التنقل الرئيسي
            </p>
            <div className="space-y-1">
              {[
                { label: "الرئيسية", href: "/", icon: Home, badge: null },
                { label: "المتجر الكامل", href: "/store", icon: Store, badge: null },
                { label: "الأكثر مبيعاً", href: "/store?bestSellers=1", icon: Star, badge: null },
                { label: "وصل حديثاً", href: "/store?sort=newest", icon: Sparkles, badge: null },
                { label: "المفضلة", href: "/favorites", icon: Heart, badge: favCount > 0 ? favCount : null },
              ].map((item) => {
                const Icon = item.icon;
                const active = item.href === "/" ? location === "/" : location === item.href;
                return (
                  <button
                    key={item.label}
                    type="button"
                    onClick={() => go(item.href)}
                    className={cn(
                      "flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-sm font-semibold transition-colors",
                      active
                        ? "gold-gradient font-extrabold"
                        : "text-white/90 hover:bg-primary/10 hover:text-primary"
                    )}
                  >
                    <span className="flex items-center gap-3">
                      <Icon className={cn("size-[18px]", active ? "text-[#1c1400]" : "text-primary")} />
                      <span>{item.label}</span>
                    </span>
                    {item.badge !== null ? (
                      <span
                        className={cn(
                          "inline-flex min-w-5 h-5 items-center justify-center rounded-full px-1.5 text-[11px] font-extrabold",
                          active ? "bg-black/20 text-[#1c1400]" : "bg-primary/20 text-primary"
                        )}
                      >
                        {item.badge}
                      </span>
                    ) : (
                      <ChevronLeft className={cn("size-4 opacity-50", active && "text-[#1c1400] opacity-80")} />
                    )}
                  </button>
                );
              })}

              {/* Open Cart shortcut */}
              <button
                type="button"
                onClick={() => {
                  onOpenChange(false);
                  openCart();
                }}
                className="flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-sm font-semibold text-white/90 transition-colors hover:bg-primary/10 hover:text-primary"
              >
                <span className="flex items-center gap-3">
                  <ShoppingBag className="size-[18px] text-primary" />
                  <span>سلة المشتريات</span>
                </span>
                {cartCount > 0 && (
                  <span className="gold-gradient inline-flex min-w-5 h-5 items-center justify-center rounded-full px-1.5 text-[11px] font-extrabold">
                    {cartCount}
                  </span>
                )}
              </button>
            </div>
          </div>

          {/* Section 2: All 8 Product Categories */}
          <div className="border-t border-primary/15 pt-4">
            <p className="mb-2 px-2 text-[11px] font-bold uppercase tracking-wider text-primary/90">
              أقسام المكملات وإكسسوارات الجيم
            </p>
            <div className="space-y-1">
              {CATEGORIES.map((cat) => {
                const Icon = cat.icon;
                return (
                  <button
                    key={cat.label}
                    type="button"
                    onClick={() => go(cat.href)}
                    className="flex w-full items-center justify-between gap-2 rounded-xl border border-transparent px-3 py-2 text-right transition-colors hover:border-primary/25 hover:bg-[#151922]"
                  >
                    <span className="flex items-center gap-3 min-w-0">
                      <span className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-primary/20 bg-[#151922] text-primary">
                        <Icon className="size-4" />
                      </span>
                      <span className="min-w-0">
                        <span className="block text-sm font-bold text-[#f4f0e6] truncate">
                          {cat.label}
                        </span>
                        <span className="block text-[11px] text-white/60 truncate">
                          {cat.sub}
                        </span>
                      </span>
                    </span>
                    <ChevronLeft className="size-4 shrink-0 text-primary/60" />
                  </button>
                );
              })}
            </div>
          </div>

          {/* Section 3: Account & Checkout */}
          <div className="border-t border-primary/15 pt-4">
            <p className="mb-2 px-2 text-[11px] font-bold uppercase tracking-wider text-primary/90">
              حسابي
            </p>
            <div className="space-y-1">
              <button
                type="button"
                onClick={() => go("/account")}
                className="flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-sm font-semibold text-white/90 transition-colors hover:bg-primary/10 hover:text-primary"
              >
                <span className="flex items-center gap-3">
                  <User className="size-[18px] text-primary" />
                  <span>حسابي وتتبع الطلبات</span>
                </span>
                <ChevronLeft className="size-4 opacity-50" />
              </button>

              <button
                type="button"
                onClick={() => go("/checkout")}
                className="flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-sm font-semibold text-white/90 transition-colors hover:bg-primary/10 hover:text-primary"
              >
                <span className="flex items-center gap-3">
                  <CreditCard className="size-[18px] text-primary" />
                  <span>إتمام الطلب</span>
                </span>
                <ChevronLeft className="size-4 opacity-50" />
              </button>
            </div>
          </div>
        </div>

        {/* Footer Theme Switcher */}
        <div className="border-t border-primary/15 bg-[#0a0c10] px-4 py-3 pb-safe flex items-center justify-between">
          <span className="text-xs text-white/65">مظهر التطبيق</span>
          <button
            type="button"
            onClick={toggleTheme}
            className="inline-flex items-center gap-1.5 rounded-full border border-primary/30 bg-[#151922] px-3 py-1.5 text-xs font-bold text-primary"
          >
            {theme === "dark" ? (
              <>
                <Sun className="size-3.5" />
                <span>الوضع الفاتح</span>
              </>
            ) : (
              <>
                <Moon className="size-3.5" />
                <span>الوضع الداكن</span>
              </>
            )}
          </button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
