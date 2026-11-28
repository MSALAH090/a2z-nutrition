import { useState } from "react";
import { Link, useLocation } from "wouter";
import { Sparkles, Truck, ShieldCheck, Crown, ArrowLeft } from "lucide-react";
import { cn } from "@/lib/utils";
import { useFavorites } from "@/contexts/FavoritesContext";
import { trpc } from "@/lib/trpc";
import { isAdminPathname } from "@/lib/adminRoute";
import { preloadRouteChunk } from "@/lib/instantNavigation";
import { BrandLogo } from "./BrandLogo";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";

/* ============================================================================
 * Bespoke Luxury Duotone Architectural Nav Icons (22px optical grid)
 * Crisp geometric outlines when idle, refined champagne-gold duotone when active.
 * ============================================================================ */

function NavHomeIcon({ active }: { active: boolean }) {
  return (
    <svg
      width="21"
      height="21"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={cn("transition-transform duration-200", active && "-translate-y-[1px] scale-[1.04]")}
    >
      <path
        d="M3.75 10.65L11.2 4.45C11.66 4.06 12.34 4.06 12.8 4.45L20.25 10.65C20.57 10.91 20.75 11.31 20.75 11.72V18.5C20.75 19.6 19.85 20.5 18.75 20.5H5.25C4.15 20.5 3.25 19.6 3.25 18.5V11.72C3.25 11.31 3.43 10.91 3.75 10.65Z"
        fill={active ? "currentColor" : "none"}
        fillOpacity={active ? 0.18 : 0}
        stroke="currentColor"
        strokeWidth={active ? 1.85 : 1.6}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M9.5 20.5V14.75C9.5 13.78 10.28 13 11.25 13H12.75C13.72 13 14.5 13.78 14.5 14.75V20.5"
        stroke="currentColor"
        strokeWidth={active ? 1.85 : 1.6}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function NavBoutiqueIcon({ active }: { active: boolean }) {
  return (
    <svg
      width="21"
      height="21"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={cn("transition-transform duration-200", active && "-translate-y-[1px] scale-[1.04]")}
    >
      <path
        d="M5.25 8.5H18.75L19.85 18.35C19.98 19.53 19.06 20.5 17.87 20.5H6.13C4.94 20.5 4.02 19.53 4.15 18.35L5.25 8.5Z"
        fill={active ? "currentColor" : "none"}
        fillOpacity={active ? 0.18 : 0}
        stroke="currentColor"
        strokeWidth={active ? 1.85 : 1.6}
        strokeLinejoin="round"
      />
      <path
        d="M8.5 8.5V6.75C8.5 4.82 10.07 3.25 12 3.25C13.93 3.25 15.5 4.82 15.5 6.75V8.5"
        stroke="currentColor"
        strokeWidth={active ? 1.85 : 1.6}
        strokeLinecap="round"
      />
      <path
        d="M9.75 13.25L12 15.25L14.25 13.25"
        stroke="currentColor"
        strokeWidth={active ? 1.8 : 1.5}
        strokeLinecap="round"
        strokeLinejoin="round"
        opacity={active ? 1 : 0.72}
      />
    </svg>
  );
}

function NavHeartIcon({ active }: { active: boolean }) {
  return (
    <svg
      width="21"
      height="21"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={cn("transition-transform duration-200", active && "-translate-y-[1px] scale-[1.05]")}
    >
      <path
        d="M12 20.25C12 20.25 4 15.15 4 9.35C4 6.65 6.1 4.5 8.75 4.5C10.28 4.5 11.45 5.25 12 6.28C12.55 5.25 13.72 4.5 15.25 4.5C17.9 4.5 20 6.65 20 9.35C20 15.15 12 20.25 12 20.25Z"
        fill={active ? "currentColor" : "none"}
        fillOpacity={active ? 0.24 : 0}
        stroke="currentColor"
        strokeWidth={active ? 1.9 : 1.6}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {active && (
        <path
          d="M8.6 8.3C8.05 8.8 7.75 9.5 7.75 10.25"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          opacity="0.85"
        />
      )}
    </svg>
  );
}

function NavAccountIcon({ active }: { active: boolean }) {
  return (
    <svg
      width="21"
      height="21"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={cn("transition-transform duration-200", active && "-translate-y-[1px] scale-[1.04]")}
    >
      <circle
        cx="12"
        cy="8.25"
        r="3.75"
        fill={active ? "currentColor" : "none"}
        fillOpacity={active ? 0.2 : 0}
        stroke="currentColor"
        strokeWidth={active ? 1.85 : 1.6}
      />
      <path
        d="M4.75 19.75C5.6 16.35 8.42 14.5 12 14.5C15.58 14.5 18.4 16.35 19.25 19.75"
        fill={active ? "currentColor" : "none"}
        fillOpacity={active ? 0.14 : 0}
        stroke="currentColor"
        strokeWidth={active ? 1.85 : 1.6}
        strokeLinecap="round"
      />
    </svg>
  );
}

export function MobileBottomNav() {
  const [location, setLocation] = useLocation();
  const [vipOpen, setVipOpen] = useState(false);
  const { count: favCount } = useFavorites();

  const { data: storeConfig } = trpc.settings.storeConfig.useQuery(undefined, {
    staleTime: 60_000,
  });
  const freeShippingThreshold = storeConfig?.freeShippingThreshold ?? 500;

  // Don't show storefront dock on Admin dashboard
  if (isAdminPathname(location)) {
    return null;
  }

  const navigateAndClose = (href: string) => {
    setVipOpen(false);
    setLocation(href);
  };

  const isHome = location === "/";
  const isStore = location.startsWith("/store") || location.startsWith("/products");
  const isFavorites = location === "/favorites";
  const isAccount = location === "/account" || location.startsWith("/orders");

  return (
    <>
      <nav
        aria-label="التنقل السريع"
        className="pointer-events-none fixed inset-x-0 bottom-0 z-40 select-none md:hidden"
        style={{
          paddingBottom: "max(0.65rem, env(safe-area-inset-bottom, 0px))",
          paddingLeft: "max(0.75rem, env(safe-area-inset-left, 0px))",
          paddingRight: "max(0.75rem, env(safe-area-inset-right, 0px))",
        }}
      >
        {/* Subtle bottom atmospheric feather so content glides cleanly under the floating pill */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-background/85 via-background/35 to-transparent"
        />

        {/* Featherweight Floating Glass-Obsidian Luxury Capsule */}
        <div className="sole-floating-dock pointer-events-auto relative mx-auto flex h-[60px] max-w-[408px] items-center justify-between rounded-[26px] px-2">
          {/* Ultra-fine top champagne specular edge */}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-10 top-0 h-px bg-gradient-to-r from-transparent via-primary/55 to-transparent"
          />

          {/* Home */}
          <Link
            href="/"
            aria-current={isHome ? "page" : undefined}
            className={cn(
              "sole-dock-item group relative flex min-h-[44px] min-w-[58px] flex-1 flex-col items-center justify-center gap-0.5 rounded-2xl px-1 transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60",
              isHome
                ? "text-primary"
                : "text-muted-foreground/85 hover:text-foreground"
            )}
          >
            {isHome && (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-1.5 inset-y-1 rounded-2xl bg-primary/12 border border-primary/20"
              />
            )}
            <span className="relative z-10 flex items-center justify-center">
              <NavHomeIcon active={isHome} />
            </span>
            <span
              className={cn(
                "relative z-10 text-[10px] leading-none tracking-tight",
                isHome ? "font-bold" : "font-medium"
              )}
            >
              الرئيسية
            </span>
            {isHome && (
              <span
                aria-hidden="true"
                className="gold-gradient absolute bottom-1 h-[2.5px] w-4 rounded-full"
              />
            )}
          </Link>

          {/* Store */}
          <Link
            href="/store"
            aria-current={isStore ? "page" : undefined}
            className={cn(
              "sole-dock-item group relative flex min-h-[44px] min-w-[58px] flex-1 flex-col items-center justify-center gap-0.5 rounded-2xl px-1 transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60",
              isStore
                ? "text-primary"
                : "text-muted-foreground/85 hover:text-foreground"
            )}
          >
            {isStore && (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-1.5 inset-y-1 rounded-2xl bg-primary/12 border border-primary/20"
              />
            )}
            <span className="relative z-10 flex items-center justify-center">
              <NavBoutiqueIcon active={isStore} />
            </span>
            <span
              className={cn(
                "relative z-10 text-[10px] leading-none tracking-tight",
                isStore ? "font-bold" : "font-medium"
              )}
            >
              المتجر
            </span>
            {isStore && (
              <span
                aria-hidden="true"
                className="gold-gradient absolute bottom-1 h-[2.5px] w-4 rounded-full"
              />
            )}
          </Link>

          {/* Center Integrated Jewel-Cut VIP Medallion (Sleek & Flush — Zero Clunky Bulk!) */}
          <div className="flex shrink-0 items-center justify-center px-1">
            <button
              type="button"
              aria-label="نادي النخبة VIP"
              aria-expanded={vipOpen}
              onClick={() => setVipOpen(true)}
              className="sole-dock-center group relative flex size-[44px] items-center justify-center rounded-full border border-primary/50 transition-transform duration-200 active:scale-92 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-[2px] rounded-full bg-[radial-gradient(circle_at_50%_28%,rgba(245,205,88,0.28),transparent_72%)]"
              />
              <BrandLogo
                size={22}
                className="relative z-10 transition-transform duration-200 group-hover:scale-105"
              />
            </button>
          </div>

          {/* Favorites */}
          <Link
            href="/favorites"
            aria-current={isFavorites ? "page" : undefined}
            className={cn(
              "sole-dock-item group relative flex min-h-[44px] min-w-[58px] flex-1 flex-col items-center justify-center gap-0.5 rounded-2xl px-1 transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60",
              isFavorites
                ? "text-primary"
                : "text-muted-foreground/85 hover:text-foreground"
            )}
          >
            {isFavorites && (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-1.5 inset-y-1 rounded-2xl bg-primary/12 border border-primary/20"
              />
            )}
            <span className="relative z-10 flex items-center justify-center">
              <NavHeartIcon active={isFavorites} />
              {favCount > 0 && (
                <span className="gold-gradient absolute -right-2 -top-1 flex h-[15px] min-w-[15px] items-center justify-center rounded-full px-1 text-[9px] font-extrabold leading-none shadow-xs">
                  {favCount > 99 ? "99+" : favCount}
                </span>
              )}
            </span>
            <span
              className={cn(
                "relative z-10 text-[10px] leading-none tracking-tight",
                isFavorites ? "font-bold" : "font-medium"
              )}
            >
              المفضلة
            </span>
            {isFavorites && (
              <span
                aria-hidden="true"
                className="gold-gradient absolute bottom-1 h-[2.5px] w-4 rounded-full"
              />
            )}
          </Link>

          {/* Account */}
          <Link
            href="/account"
            aria-current={isAccount ? "page" : undefined}
            onPointerEnter={() => preloadRouteChunk("account")}
            onTouchStart={() => preloadRouteChunk("account")}
            className={cn(
              "sole-dock-item group relative flex min-h-[44px] min-w-[58px] flex-1 flex-col items-center justify-center gap-0.5 rounded-2xl px-1 transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60",
              isAccount
                ? "text-primary"
                : "text-muted-foreground/85 hover:text-foreground"
            )}
          >
            {isAccount && (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-1.5 inset-y-1 rounded-2xl bg-primary/12 border border-primary/20"
              />
            )}
            <span className="relative z-10 flex items-center justify-center">
              <NavAccountIcon active={isAccount} />
            </span>
            <span
              className={cn(
                "relative z-10 text-[10px] leading-none tracking-tight",
                isAccount ? "font-bold" : "font-medium"
              )}
            >
              حسابي
            </span>
            {isAccount && (
              <span
                aria-hidden="true"
                className="gold-gradient absolute bottom-1 h-[2.5px] w-4 rounded-full"
              />
            )}
          </Link>
        </div>
      </nav>

      {/* VIP Concierge Quick Sheet */}
      <Sheet open={vipOpen} onOpenChange={setVipOpen}>
        <SheetContent side="bottom" className="rounded-t-3xl border-t border-primary/25 bg-card pb-8">
          <SheetHeader className="text-right">
            <div className="flex items-center gap-3">
              <div className="flex size-12 items-center justify-center rounded-2xl border border-primary/35 bg-primary/10">
                <BrandLogo size={28} />
              </div>
              <div>
                <SheetTitle className="gold-text font-serif text-xl font-extrabold flex items-center gap-1.5">
                  نادي النخبة VIP
                  <Crown className="size-4 text-primary" />
                </SheetTitle>
                <SheetDescription className="text-xs text-muted-foreground">
                  مزايا حصرية، شحن سريع، ومنتجات أصلية مضمونة 100%
                </SheetDescription>
              </div>
            </div>
          </SheetHeader>

          <div className="mt-5 grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => navigateAndClose("/store?category=%D9%83%D8%B1%D9%8A%D8%A7%D8%AA%D9%8A%D9%86")}
              className="luxury-card flex flex-col items-start gap-2 rounded-2xl p-4 text-right"
            >
              <Sparkles className="size-5 text-primary" />
              <span className="text-sm font-bold">قسم الكرياتين</span>
              <span className="text-[11px] text-muted-foreground">مونوهيدرات وHCL نقي</span>
            </button>

            <button
              type="button"
              onClick={() => navigateAndClose("/store?category=%D8%A8%D8%B1%D9%8A%20%D9%88%D9%88%D8%B1%D9%83%20%D8%A3%D9%88%D8%AA%20%D9%88%D8%B3%D9%8A%D8%AA%D8%B1%D9%88%D9%84%D9%8A%D9%86")}
              className="luxury-card flex flex-col items-start gap-2 rounded-2xl p-4 text-right"
            >
              <Crown className="size-5 text-primary" />
              <span className="text-sm font-bold">بري وورك أوت وسيترولين</span>
              <span className="text-[11px] text-muted-foreground">طاقة وبامب قوي</span>
            </button>

            <button
              type="button"
              onClick={() => navigateAndClose("/store?category=%D8%A5%D9%83%D8%B3%D8%B3%D9%88%D8%A7%D8%B1%D8%A7%D8%AA%20%D8%A7%D9%84%D8%AC%D9%8A%D9%85")}
              className="luxury-card flex flex-col items-start gap-2 rounded-2xl p-4 text-right"
            >
              <ShieldCheck className="size-5 text-primary" />
              <span className="text-sm font-bold">إكسسوارات الجيم</span>
              <span className="text-[11px] text-muted-foreground">شيكر • شدادات • أحزمة</span>
            </button>

            <button
              type="button"
              onClick={() => navigateAndClose("/account")}
              className="luxury-card flex flex-col items-start gap-2 rounded-2xl p-4 text-right"
            >
              <Truck className="size-5 text-primary" />
              <span className="text-sm font-bold">تتبع طلباتك</span>
              <span className="text-[11px] text-muted-foreground">شحن مجاني فوق {freeShippingThreshold} ج.م</span>
            </button>
          </div>

          <div className="mt-4 flex gap-2">
            <Button
              className="btn-luxury-gold flex-1 rounded-xl h-11"
              onClick={() => navigateAndClose("/store")}
            >
              تصفح كل المنتجات
              <ArrowLeft className="mr-1.5 size-4" />
            </Button>
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
