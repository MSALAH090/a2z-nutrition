import { useMemo } from "react";
import { Heart, Trash2, ArrowLeft, Sparkles } from "lucide-react";
import { Link } from "wouter";
import { SiteHeader } from "@/components/SiteHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { CartSheet } from "@/components/CartSheet";
import { ProductCard } from "@/components/ProductCard";
import { Button } from "@/components/ui/button";
import { trpc } from "@/lib/trpc";
import { useFavorites } from "@/contexts/FavoritesContext";

export default function Favorites() {
  const { favoriteIds, clearFavorites } = useFavorites();
  const { data: allProducts = [], isLoading } = trpc.products.all.useQuery(undefined, {
    refetchOnWindowFocus: true,
    staleTime: 60_000,
  });

  const savedProducts = useMemo(() => {
    const idOrder = new Map(favoriteIds.map((id, idx) => [id, idx]));
    return allProducts
      .filter((p) => idOrder.has(p.id))
      .sort((a, b) => (idOrder.get(a.id) ?? 0) - (idOrder.get(b.id) ?? 0));
  }, [allProducts, favoriteIds]);

  return (
    <div className="min-h-dvh bg-background">
      <SiteHeader />
      <CartSheet />

      <main className="pt-[calc(4.75rem+env(safe-area-inset-top,0px))] md:pt-[calc(5.5rem+env(safe-area-inset-top,0px))] pb-12">
        <div className="mx-auto max-w-7xl px-4 md:px-8">
          <div className="mb-6 flex flex-wrap items-end justify-between gap-4 border-b border-primary/15 pb-5">
            <div>
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-primary">
                <Heart className="size-3.5 fill-primary" />
                قائمتك المختارة
              </span>
              <h1 className="mt-1 font-serif text-2xl sm:text-3xl font-extrabold">
                المفضلة ({savedProducts.length})
              </h1>
            </div>

            {savedProducts.length > 0 && (
              <Button
                variant="outline"
                size="sm"
                onClick={clearFavorites}
                className="rounded-xl border-destructive/30 text-destructive hover:bg-destructive/10"
              >
                <Trash2 className="ml-1.5 size-4" />
                مسح الكل
              </Button>
            )}
          </div>

          {isLoading ? (
            <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
              {Array.from({ length: 4 }).map((_, i) => (
                <div
                  key={i}
                  className="h-72 animate-pulse rounded-2xl border border-primary/10 bg-card"
                />
              ))}
            </div>
          ) : savedProducts.length === 0 ? (
            <div className="luxury-card mx-auto max-w-lg rounded-3xl p-10 text-center">
              <div className="mx-auto mb-4 flex size-16 items-center justify-center rounded-full border border-primary/30 bg-primary/10 text-primary">
                <Heart className="size-8" />
              </div>
              <h2 className="font-serif text-xl font-extrabold">قائمة المفضلة فاضية حالياً</h2>
              <p className="mt-2 text-sm text-muted-foreground">
                اضغط على أيقونة القلب على أي منتج يعجبك عشان تحفظه وترجعله بسرعة في أي وقت
              </p>
              <Link href="/store" className="mt-6 inline-block">
                <button type="button" className="btn-luxury-gold inline-flex h-11 items-center gap-2 rounded-xl px-6 text-sm">
                  <Sparkles className="size-4" />
                  تصفح المتجر الفاخر
                  <ArrowLeft className="size-4" />
                </button>
              </Link>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
              {savedProducts.map((p) => (
                <ProductCard key={p.id} product={p} />
              ))}
            </div>
          )}
        </div>
      </main>

      <SiteFooter />
    </div>
  );
}
