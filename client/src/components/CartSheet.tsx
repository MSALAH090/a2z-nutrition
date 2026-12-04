import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Minus, Plus, ShoppingBag, Trash2, ArrowLeft, Truck, Sparkles, Store } from "lucide-react";
import { useCart } from "@/contexts/CartContext";
import { formatEgp } from "@/components/ProductCard";
import { trpc } from "@/lib/trpc";
import { preloadRouteChunk } from "@/lib/instantNavigation";
import { getPackUnitPrice, getPackUnits } from "@shared/packPricing";
import { Link } from "wouter";

export function CartSheet() {
  const {
    items,
    isOpen,
    closeCart,
    subtotal,
    updateQuantity,
    removeItem,
    fulfillmentMethod,
    setFulfillmentMethod,
  } = useCart();
  const { data: allProducts = [] } = trpc.products.all.useQuery(undefined, {
    refetchOnWindowFocus: false,
    staleTime: 60_000,
  });
  const { data: storeConfig } = trpc.settings.storeConfig.useQuery(undefined, {
    refetchOnWindowFocus: false,
  });

  const liveProductById = new Map(allProducts.map((p) => [p.id, p]));
  const stockByProductId = new Map(
    allProducts.map((p) => [p.id, typeof p.stock === "number" ? p.stock : 10])
  );

  const isStorePickup = fulfillmentMethod === "pickup";
  const freeShippingThreshold = storeConfig?.freeShippingThreshold ?? 500;
  const shippingFee = storeConfig?.shippingFee ?? 50;
  const shipping = isStorePickup || subtotal >= freeShippingThreshold ? 0 : shippingFee;
  const total = subtotal + shipping;
  const remainingForFree = Math.max(0, freeShippingThreshold - subtotal);
  const progressPct = Math.min(100, Math.round((subtotal / Math.max(1, freeShippingThreshold)) * 100));

  return (
    <Sheet open={isOpen} onOpenChange={(v) => !v && closeCart()}>
      <SheetContent
        side="left"
        className="flex w-full max-w-md flex-col border-r border-primary/20 bg-card p-0"
      >
        <SheetHeader className="border-b border-primary/15 px-5 pt-[calc(1rem+env(safe-area-inset-top,0px))] pb-4 text-right">
          <SheetTitle className="gold-text font-serif text-xl font-extrabold flex items-center gap-2">
            <ShoppingBag className="size-5 text-primary" />
            سلة المشتريات
          </SheetTitle>
        </SheetHeader>

        {items.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center px-6 py-16 text-center">
            <div className="mb-4 flex size-16 items-center justify-center rounded-full border border-primary/25 bg-primary/10 text-primary">
              <ShoppingBag className="size-8" />
            </div>
            <p className="font-serif text-lg font-bold">سلتك فاضية حالياً</p>
            <p className="mt-1 text-sm text-muted-foreground">
              أضف مكملاتك المختارة واستمتع بشحن سريع لكل محافظات مصر
            </p>
            <Link href="/store" className="mt-6">
              <button
                type="button"
                onClick={closeCart}
                className="btn-luxury-gold inline-flex h-10 items-center gap-1.5 rounded-xl px-6 text-sm"
              >
                <Sparkles className="size-4" />
                تصفح المتجر
              </button>
            </Link>
          </div>
        ) : (
          <>
            {/* Delivery vs Store Pickup Selector */}
            <div className="border-b border-primary/15 bg-background/70 px-5 py-3 space-y-2.5">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setFulfillmentMethod("delivery")}
                  className={`flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold transition-all ${
                    !isStorePickup
                      ? "border-primary bg-primary/15 text-primary shadow-[0_0_12px_rgba(242,202,80,0.16)]"
                      : "border-border/70 bg-card/60 text-muted-foreground hover:border-primary/40 hover:text-foreground"
                  }`}
                >
                  <Truck className="size-3.5 shrink-0" />
                  <span>شحن للمنزل</span>
                </button>
                <button
                  type="button"
                  onClick={() => setFulfillmentMethod("pickup")}
                  className={`flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold transition-all ${
                    isStorePickup
                      ? "border-emerald-500 bg-emerald-500/15 text-emerald-500 shadow-[0_0_12px_rgba(16,185,129,0.18)]"
                      : "border-border/70 bg-card/60 text-muted-foreground hover:border-emerald-500/40 hover:text-foreground"
                  }`}
                >
                  <Store className="size-3.5 shrink-0" />
                  <span>شراء من الستور</span>
                </button>
              </div>

              {isStorePickup ? (
                <div className="flex items-center justify-between rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-600 dark:text-emerald-400">
                  <span className="flex items-center gap-1.5 font-semibold">
                    <Store className="size-3.5 shrink-0" />
                    استلام مباشر من الستور بدون أي مصاريف شحن ✨
                  </span>
                  <span className="font-extrabold">0 ج.م</span>
                </div>
              ) : (
                <div>
                  <div className="mb-1.5 flex items-center justify-between text-xs">
                    <span className="flex items-center gap-1.5 font-semibold text-foreground">
                      <Truck className="size-3.5 text-primary" />
                      {remainingForFree === 0 ? (
                        <span className="text-primary">مبروك! حصلت على شحن مجاني ذهبي ✨</span>
                      ) : (
                        <span>
                          باقي <strong className="text-primary tabular-price">{formatEgp(remainingForFree)}</strong> على الشحن المجاني
                        </span>
                      )}
                    </span>
                    <span className="tabular-price font-bold text-primary">{progressPct}%</span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-secondary">
                    <div
                      className="gold-gradient h-full rounded-full transition-all duration-300"
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Items List */}
            <div className="flex-1 space-y-3 overflow-y-auto px-5 py-4">
              {items.map((item) => {
                const liveProd = liveProductById.get(item.productId);
                const unitBasePrice = liveProd?.price ?? item.product.price;
                const allowPack = liveProd?.allowPackDiscount !== false;
                const packUnitPrice = getPackUnitPrice(item.size, unitBasePrice, allowPack);
                const unitsPerPack = getPackUnits(item.size);
                const productStock = stockByProductId.get(item.productId) ?? 10;
                const otherUnitsInCart = items
                  .filter((other) => other.productId === item.productId && other.id !== item.id)
                  .reduce((sum, other) => sum + other.quantity * getPackUnits(other.size), 0);
                const maxQty = Math.max(
                  1,
                  Math.min(10, Math.floor(Math.max(0, productStock - otherUnitsInCart) / unitsPerPack))
                );
                const atStockLimit = item.quantity >= maxQty;

                return (
                <div
                  key={item.id}
                  className="luxury-card flex gap-3 rounded-2xl p-3"
                >
                  <img
                    src={item.product.imageUrl}
                    alt={item.product.name}
                    loading="lazy"
                    fetchPriority="low"
                    decoding="async"
                    className="size-20 shrink-0 rounded-xl border border-primary/15 object-cover bg-muted"
                  />
                  <div className="flex flex-1 flex-col min-w-0">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="text-sm font-bold truncate">{item.product.name}</h3>
                        <p className="text-[11px] font-medium text-primary/80">{item.product.brand}</p>
                        <p className="text-[11px] text-muted-foreground">
                          العبوة: {item.size}
                          {unitsPerPack > 1 ? ` (${unitsPerPack * item.quantity} عبوات)` : ""}
                        </p>
                      </div>
                      <button
                        type="button"
                        aria-label={`حذف ${item.product.name}`}
                        onClick={() => removeItem(item.id)}
                        className="rounded-lg p-1 text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
                      >
                        <Trash2 className="size-4" />
                      </button>
                    </div>

                    <div className="mt-auto flex items-center justify-between pt-2">
                      <div className="flex items-center gap-1 rounded-lg border border-primary/20 bg-background/70 p-0.5">
                        <button
                          type="button"
                          aria-label="تقليل الكمية"
                          onClick={() => updateQuantity(item.id, Math.max(0, item.quantity - 1))}
                          className="flex size-6 items-center justify-center rounded-md text-sm transition-colors hover:bg-primary/15 hover:text-primary"
                        >
                          <Minus className="size-3" />
                        </button>
                        <span className="tabular-price w-6 text-center text-xs font-bold">
                          {item.quantity}
                        </span>
                        <button
                          type="button"
                          aria-label="زيادة الكمية"
                          disabled={atStockLimit}
                          onClick={() => updateQuantity(item.id, Math.min(maxQty, item.quantity + 1))}
                          className="flex size-6 items-center justify-center rounded-md text-sm transition-colors hover:bg-primary/15 hover:text-primary disabled:opacity-35"
                        >
                          <Plus className="size-3" />
                        </button>
                      </div>

                      <span className="tabular-price text-sm font-extrabold text-primary">
                        {formatEgp(packUnitPrice * item.quantity)}
                      </span>
                    </div>
                  </div>
                </div>
                );
              })}
            </div>

            {/* Footer Totals & CTA */}
            <div className="border-t border-primary/15 bg-background/80 px-5 py-4 space-y-3">
              <div className="space-y-1.5 text-sm">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">المجموع الفرعي</span>
                  <span className="tabular-price font-semibold">{formatEgp(subtotal)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">
                    {isStorePickup
                      ? "الاستلام من الستور"
                      : shipping === 0
                      ? "الشحن"
                      : "الشحن (حسب المحافظة)"}
                  </span>
                  <span className={`tabular-price font-semibold ${isStorePickup ? "text-emerald-500" : "text-primary"}`}>
                    {isStorePickup
                      ? "بدون شحن (0 ج.م)"
                      : shipping === 0
                      ? "مجاناً"
                      : `ابتداءً من ${formatEgp(shipping)}`}
                  </span>
                </div>
                <div className="flex justify-between border-t border-primary/15 pt-2.5 text-base font-extrabold">
                  <span>الإجمالي</span>
                  <span className="gold-text tabular-price text-lg">{formatEgp(total)}</span>
                </div>
              </div>

              <div className="space-y-2 pt-1">
                <Link
                  href="/checkout"
                  className="block"
                  onPointerEnter={() => preloadRouteChunk("checkout")}
                  onTouchStart={() => preloadRouteChunk("checkout")}
                >
                  <button
                    type="button"
                    onClick={closeCart}
                    className="btn-luxury-gold flex h-11 w-full items-center justify-center gap-2 rounded-xl text-sm"
                  >
                    <span>إتمام الطلب الآن</span>
                    <ArrowLeft className="size-4" />
                  </button>
                </Link>
                <Link href="/store" className="block">
                  <Button
                    variant="outline"
                    className="h-10 w-full rounded-xl border-primary/25 hover:border-primary/50"
                    onClick={closeCart}
                  >
                    كمّل التسوق
                  </Button>
                </Link>
              </div>
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
