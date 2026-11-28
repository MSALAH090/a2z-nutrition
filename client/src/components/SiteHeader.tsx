import { useState, useEffect } from "react";
import {
  Menu,
  Search,
  ShoppingBag,
  User,
  Moon,
  Sun,
  Heart,
  Crown,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Link, useLocation } from "wouter";
import { cn } from "@/lib/utils";
import { useCart } from "@/contexts/CartContext";
import { useFavorites } from "@/contexts/FavoritesContext";
import { useAuth } from "@/_core/hooks/useAuth";
import { useTheme } from "@/contexts/ThemeContext";
import { trpc } from "@/lib/trpc";
import { preloadRouteChunk } from "@/lib/instantNavigation";
import { BrandLogo } from "./BrandLogo";
import { AppSidebar } from "./AppSidebar";

const navLinks = [
  { label: "الرئيسية", href: "/" },
  { label: "المتجر", href: "/store" },
  { label: "الأكثر مبيعاً", href: "/store?bestSellers=1" },
  { label: "المفضلة", href: "/favorites" },
];

function ThemeToggle() {
  const { theme, toggleTheme } = useTheme();
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={theme === "dark" ? "الوضع الفاتح" : "الوضع الداكن"}
      title={theme === "dark" ? "الوضع الفاتح" : "الوضع الداكن"}
      className="size-9 rounded-full text-muted-foreground hover:bg-primary/10 hover:text-primary"
      onClick={toggleTheme}
    >
      {theme === "dark" ? <Sun className="size-[18px]" /> : <Moon className="size-[18px]" />}
    </Button>
  );
}

export function SiteHeader() {
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  const [location, setLocation] = useLocation();
  const { count, openCart } = useCart();
  const { count: favCount } = useFavorites();
  const { isAuthenticated } = useAuth();

  const { data: paymentInfo } = trpc.settings.paymentInfo.useQuery(undefined, {
    refetchOnWindowFocus: false,
    staleTime: 60_000,
  });
  const storeName = paymentInfo?.storeName || "SOLE Nutrition";

  useEffect(() => {
    let ticking = false;
    const mobileRoot = document.getElementById("mobile-scroll-root");
    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        const y = Math.max(window.scrollY, mobileRoot?.scrollTop ?? 0);
        setScrolled(y > 12);
        ticking = false;
      });
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    mobileRoot?.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      mobileRoot?.removeEventListener("scroll", onScroll);
    };
  }, []);

  return (
    <>
      <header
        className={cn(
          "gpu-layer fixed inset-x-0 top-0 z-50 pt-safe border-b transition-colors duration-150",
          scrolled
            ? "border-primary/25 bg-background/98 shadow-[0_4px_18px_rgba(0,0,0,0.45)]"
            : "border-primary/15 bg-background/96"
        )}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-10 bottom-0 h-px bg-gradient-to-r from-transparent via-primary/45 to-transparent"
        />
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-2 px-4 md:h-[70px] md:px-8">
          {/* Sidebar Menu Trigger + Brand Crest + Store Name */}
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-primary/25 bg-card text-primary transition-colors hover:border-primary/60 hover:bg-primary/10"
              aria-label="فتح القائمة الجانبية"
              onClick={() => setOpen(true)}
            >
              <Menu className="size-5" />
            </button>

            <Link href="/" className="flex items-center gap-2.5 min-w-0 group">
              <div className="flex size-10 items-center justify-center rounded-xl border border-primary/30 bg-gradient-to-br from-primary/20 via-card to-background transition-transform duration-150 group-hover:scale-105 shrink-0">
                <BrandLogo size={26} />
              </div>
              <div className="flex flex-col min-w-0">
                <span className="gold-text font-serif text-base sm:text-lg font-extrabold tracking-wide leading-tight truncate">
                  {storeName}
                </span>
                <span className="text-[10px] sm:text-[11px] font-medium text-muted-foreground leading-tight truncate">
                  بوتيك المكملات الفاخرة
                </span>
              </div>
            </Link>
          </div>

        {/* Desktop Navigation */}
        <nav className="hidden items-center gap-1 rounded-full border border-primary/15 bg-card p-1 md:flex">
          {navLinks.map((l) => {
            const isActive =
              l.href === "/"
                ? location === "/"
                : l.href.startsWith("/store?")
                ? false
                : location === l.href;
            return (
              <Link key={l.label} href={l.href}>
                <span
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-sm font-medium transition-colors",
                    isActive
                      ? "gold-gradient font-bold"
                      : "text-muted-foreground hover:text-primary"
                  )}
                >
                  {l.label}
                  {l.href === "/favorites" && favCount > 0 && (
                    <span
                      className={cn(
                        "inline-flex min-w-4 h-4 items-center justify-center rounded-full px-1 text-[10px] font-bold",
                        isActive
                          ? "bg-black/20 text-[#1c1400]"
                          : "bg-primary/20 text-primary"
                      )}
                    >
                      {favCount}
                    </span>
                  )}
                </span>
              </Link>
            );
          })}
        </nav>

        {/* Actions */}
        <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
          <Link href="/store">
            <Button
              variant="ghost"
              size="icon"
              aria-label="بحث"
              className="size-9 rounded-full text-muted-foreground hover:bg-primary/10 hover:text-primary"
            >
              <Search className="size-[19px]" />
            </Button>
          </Link>

          <Link href="/favorites" className="hidden md:inline-flex">
            <Button
              variant="ghost"
              size="icon"
              aria-label="المفضلة"
              className="relative size-9 rounded-full text-muted-foreground hover:bg-primary/10 hover:text-primary"
            >
              <Heart className="size-[19px]" />
              {favCount > 0 && (
                <span className="absolute -right-0.5 -top-0.5 flex min-w-4 h-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold text-primary-foreground">
                  {favCount}
                </span>
              )}
            </Button>
          </Link>

          <ThemeToggle />

          <Button
            variant="ghost"
            size="icon"
            aria-label="سلة التسوق"
            className="relative size-9 rounded-full text-muted-foreground hover:bg-primary/10 hover:text-primary"
            onPointerEnter={() => preloadRouteChunk("checkout")}
            onClick={openCart}
          >
            <ShoppingBag className="size-[19px]" />
            {count > 0 && (
              <span className="gold-gradient absolute -right-0.5 -top-0.5 flex min-w-4 h-4 items-center justify-center rounded-full px-1 text-[10px] font-extrabold">
                {count}
              </span>
            )}
          </Button>

          <Button
            variant="ghost"
            size="icon"
            aria-label="حسابي"
            className="hidden sm:inline-flex size-9 rounded-full border border-primary/35 bg-primary/15 text-primary hover:bg-primary hover:text-primary-foreground transition-colors mr-0.5"
            onPointerEnter={() => preloadRouteChunk("account")}
            onClick={() => setLocation("/account")}
          >
            {isAuthenticated ? <Crown className="size-[17px]" /> : <User className="size-[17px]" />}
          </Button>
        </div>
        </div>
      </header>

      <AppSidebar
        open={open}
        onOpenChange={setOpen}
        storeName={storeName}
      />
    </>
  );
}
