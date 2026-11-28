import { Button } from "@/components/ui/button";
import { BrandLogo } from "@/components/BrandLogo";
import { Home, ShoppingBag } from "lucide-react";
import { useLocation } from "wouter";

export default function NotFound() {
  const [, setLocation] = useLocation();

  return (
    <div className="min-h-dvh w-full flex items-center justify-center bg-background px-4" dir="rtl">
      <div className="luxury-hero-card w-full max-w-md rounded-3xl p-9 text-center">
        <div className="mx-auto mb-5 flex size-16 items-center justify-center rounded-2xl border border-primary/35 bg-primary/10">
          <BrandLogo size={36} />
        </div>

        <h1 className="gold-text font-serif text-6xl font-extrabold mb-2">404</h1>

        <h2 className="font-serif text-xl font-bold text-foreground mb-2">
          الصفحة غير موجودة
        </h2>

        <p className="text-muted-foreground mb-7 leading-relaxed text-sm">
          للأسف الصفحة اللي بتدور عليها غير موجودة أو تم نقلها.
        </p>

        <div className="flex flex-col sm:flex-row gap-3 justify-center">
          <button
            type="button"
            onClick={() => setLocation("/")}
            className="btn-luxury-gold inline-flex h-11 items-center justify-center gap-2 rounded-xl px-6 text-sm"
          >
            <Home className="size-4" />
            العودة للرئيسية
          </button>
          <Button
            onClick={() => setLocation("/store")}
            variant="outline"
            className="h-11 rounded-xl border-primary/30 text-primary hover:bg-primary/10"
          >
            <ShoppingBag className="size-4 ml-2" />
            تصفح المتجر
          </Button>
        </div>
      </div>
    </div>
  );
}
