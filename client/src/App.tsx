import { lazy, Suspense, useEffect, useRef } from "react";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Route, Switch, useLocation } from "wouter";
import ErrorBoundary from "./components/ErrorBoundary";
import { ThemeProvider } from "./contexts/ThemeContext";
import { CartProvider } from "./contexts/CartContext";
import { FavoritesProvider } from "./contexts/FavoritesContext";
import { MobileBottomNav } from "./components/MobileBottomNav";
import { WhatsAppFloat } from "./components/WhatsAppFloat";
import { BrandLogo } from "./components/BrandLogo";
import { ADMIN_ROUTE_PATH, isAdminPathname } from "./lib/adminRoute";
import { routeImporters } from "./lib/instantNavigation";
import Home from "./pages/Home";
import Store from "./pages/Store";
import Favorites from "./pages/Favorites";
import ProductDetail from "./pages/ProductDetail";

const Checkout = lazy(routeImporters.checkout);
const Account = lazy(routeImporters.account);
const Admin = lazy(routeImporters.admin);
const OrderTracking = lazy(routeImporters.orderTracking);
const PolicyPage = lazy(() => import("./pages/PolicyPage"));
const NotFound = lazy(routeImporters.notFound);

function PageLoader() {
  return (
    <div className="min-h-dvh flex flex-col items-center justify-center gap-4 bg-background">
      <div className="flex size-14 items-center justify-center rounded-2xl border border-primary/35 bg-primary/10 shadow-[0_0_24px_rgba(242,202,80,0.2)] animate-pulse">
        <BrandLogo size={32} />
      </div>
      <div className="h-1 w-24 overflow-hidden rounded-full bg-secondary">
        <div className="h-full w-1/2 rounded-full gold-gradient animate-pulse" />
      </div>
    </div>
  );
}

function Router() {
  return (
    <Suspense fallback={<PageLoader />}>
      <Switch>
        <Route path="/" component={Home} />
        <Route path="/store" component={Store} />
        <Route path="/favorites" component={Favorites} />
        <Route path="/products/:slug" component={ProductDetail} />
        <Route path="/checkout" component={Checkout} />
        <Route path="/account" component={Account} />
        <Route path={ADMIN_ROUTE_PATH} component={Admin} />
        <Route path="/orders/:orderId" component={OrderTracking} />
        <Route path="/policies/:slug" component={PolicyPage} />
        <Route path="/contact" component={PolicyPage} />
        <Route path="/404" component={NotFound} />
        <Route component={NotFound} />
      </Switch>
    </Suspense>
  );
}

function AppShell() {
  const [location] = useLocation();
  const scrollRef = useRef<HTMLDivElement>(null);
  const isAdminRoute = isAdminPathname(location);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = 0;
    }
    window.scrollTo(0, 0);
  }, [location]);

  if (isAdminRoute) {
    return (
      <div className="h-dvh overflow-y-auto overscroll-y-contain md:h-auto md:overflow-visible">
        <Router />
      </div>
    );
  }

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-background md:block md:h-auto md:min-h-dvh md:overflow-visible">
      <div
        ref={scrollRef}
        id="mobile-scroll-root"
        className="flex-1 overflow-y-auto overscroll-y-contain pb-24 md:overflow-visible md:pb-0"
      >
        <Router />
      </div>
      <WhatsAppFloat />
      <MobileBottomNav />
    </div>
  );
}

function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider defaultTheme="dark" switchable>
        <TooltipProvider>
          <Toaster richColors position="top-center" />
          <FavoritesProvider>
            <CartProvider>
              <AppShell />
            </CartProvider>
          </FavoritesProvider>
        </TooltipProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}

export default App;
