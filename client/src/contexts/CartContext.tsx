import { createContext, useContext, useState, useCallback, useMemo, type ReactNode } from "react";
import { trpc } from "@/lib/trpc";
import { useAuth } from "@/_core/hooks/useAuth";
import { broadcastSessionSync } from "@/lib/instantNavigation";
import { getPackUnitPrice, getPackUnits } from "@shared/packPricing";
import { toast } from "sonner";

type Product = {
  id: number;
  name: string;
  brand: string;
  slug: string;
  price: number;
  compareAtPrice: number | null;
  imageUrl: string;
  category: string;
  colorway: string | null;
  rating: number;
  reviewCount: number;
  isNew: number;
  isBestSeller: number;
  description: string;
};

type CartItem = {
  id: number;
  userId: number;
  productId: number;
  quantity: number;
  size: string;
  createdAt: Date;
  product: Product;
};

export type FulfillmentMethod = "delivery" | "pickup";

type CartContextType = {
  items: CartItem[];
  count: number;
  subtotal: number;
  isOpen: boolean;
  fulfillmentMethod: FulfillmentMethod;
  setFulfillmentMethod: (method: FulfillmentMethod) => void;
  openCart: () => void;
  closeCart: () => void;
  addItem: (productId: number, size: string, quantity?: number) => void;
  updateQuantity: (cartItemId: number, quantity: number) => void;
  removeItem: (cartItemId: number) => void;
  refreshCart: () => Promise<void>;
  isAdding: boolean;
};

const FULFILLMENT_STORAGE_KEY = "a2z-fulfillment-method-v1";

const CartContext = createContext<CartContextType | null>(null);

export function CartProvider({ children }: { children: ReactNode }) {
  const { hasSession, refresh: refreshAuth } = useAuth();
  const utils = trpc.useUtils();
  const [isOpen, setIsOpen] = useState(false);
  const [fulfillmentMethod, setFulfillmentMethodState] = useState<FulfillmentMethod>(() => {
    try {
      const saved = localStorage.getItem(FULFILLMENT_STORAGE_KEY);
      if (saved === "pickup" || saved === "delivery") return saved;
    } catch {
      // ignore storage errors
    }
    return "delivery";
  });

  const setFulfillmentMethod = useCallback((method: FulfillmentMethod) => {
    setFulfillmentMethodState(method);
    try {
      localStorage.setItem(FULFILLMENT_STORAGE_KEY, method);
    } catch {
      // ignore storage errors
    }
  }, []);

  const { data: items = [], refetch: refetchItems } = trpc.cart.items.useQuery(undefined, {
    enabled: !!hasSession,
    refetchOnWindowFocus: true,
    staleTime: 20_000,
  });
  const { data: liveCatalog = [] } = trpc.products.all.useQuery(undefined, {
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });

  const guestSessionMutation = trpc.auth.guestSession.useMutation();

  const addItemMutation = trpc.cart.add.useMutation({
    onError: () => {
      toast.error("مقدرناش نضيف المنتج للسلة. جرب تاني.");
    },
    onSettled: () => {
      broadcastSessionSync("cart");
      void utils.cart.items.invalidate();
    },
  });

  const updateMutation = trpc.cart.update.useMutation({
    onMutate: async ({ cartItemId, quantity }) => {
      await utils.cart.items.cancel();
      const previous = utils.cart.items.getData();
      utils.cart.items.setData(undefined, (old) => {
        if (!old) return old;
        if (quantity <= 0) return old.filter((i) => i.id !== cartItemId);
        return old.map((i) => (i.id === cartItemId ? { ...i, quantity } : i));
      });
      return { previous };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.previous) {
        utils.cart.items.setData(undefined, ctx.previous);
      }
      toast.error("مقدرناش نحدث الكمية");
    },
    onSettled: () => {
      broadcastSessionSync("cart");
      void utils.cart.items.invalidate();
    },
  });

  const removeMutation = trpc.cart.remove.useMutation({
    onMutate: async ({ cartItemId }) => {
      await utils.cart.items.cancel();
      const previous = utils.cart.items.getData();
      utils.cart.items.setData(undefined, (old) =>
        old ? old.filter((i) => i.id !== cartItemId) : old
      );
      return { previous };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.previous) {
        utils.cart.items.setData(undefined, ctx.previous);
      }
      toast.error("مقدرناش نحذف المنتج من السلة");
    },
    onSettled: () => {
      broadcastSessionSync("cart");
      void utils.cart.items.invalidate();
    },
  });

  const addItem = useCallback(
    async (productId: number, size: string, quantity?: number) => {
      const qty = quantity || 1;
      const previous = utils.cart.items.getData();
      const catalogProduct = utils.products.all.getData()?.find((p) => p.id === productId);

      // Client-side instant stock check across all packs of the same product in cart
      if (catalogProduct && typeof catalogProduct.stock === "number") {
        const currentItems = previous ?? [];
        const existingUnitsInCart = currentItems
          .filter((i) => i.productId === productId)
          .reduce((sum, i) => sum + i.quantity * getPackUnits(i.size), 0);
        const requestedUnits = qty * getPackUnits(size);
        if (catalogProduct.stock <= 0) {
          toast.error(`عذراً، المنتج "${catalogProduct.name}" نفذت كميته حالياً`);
          return;
        }
        if (existingUnitsInCart + requestedUnits > catalogProduct.stock) {
          toast.error(
            `الكمية المتاحة من "${catalogProduct.name}" هي ${catalogProduct.stock} عبوة فقط`
          );
          return;
        }
      }

      // Instant 0ms optimistic cart update & drawer open!
      if (catalogProduct) {
        utils.cart.items.setData(undefined, (old) => {
          const list = old ? [...old] : [];
          const existingIdx = list.findIndex(
            (i) => i.productId === productId && i.size === size
          );
          if (existingIdx >= 0) {
            list[existingIdx] = {
              ...list[existingIdx],
              quantity: list[existingIdx].quantity + qty,
            };
            return list;
          }
          return [
            ...list,
            {
              id: -Date.now(),
              userId: 0,
              productId,
              quantity: qty,
              size,
              createdAt: new Date(),
              product: catalogProduct,
            },
          ];
        });
        setIsOpen(true);
      }

      try {
        if (!hasSession) {
          await guestSessionMutation.mutateAsync();
          await utils.auth.me.invalidate();
          await refreshAuth();
        }
        await addItemMutation.mutateAsync({ productId, size, quantity: qty });
        if (!catalogProduct) {
          await refetchItems();
          setIsOpen(true);
        }
      } catch {
        if (previous !== undefined) {
          utils.cart.items.setData(undefined, previous);
        }
      }
    },
    [hasSession, guestSessionMutation, utils.auth.me, utils.cart.items, utils.products.all, refreshAuth, addItemMutation, refetchItems]
  );

  const updateQuantity = useCallback(
    (cartItemId: number, quantity: number) => {
      if (quantity > 0) {
        const currentItems = utils.cart.items.getData() ?? [];
        const target = currentItems.find((i) => i.id === cartItemId);
        if (target) {
          const catalogProduct = utils.products.all
            .getData()
            ?.find((p) => p.id === target.productId);
          if (catalogProduct && typeof catalogProduct.stock === "number") {
            const otherUnits = currentItems
              .filter((i) => i.productId === target.productId && i.id !== cartItemId)
              .reduce((sum, i) => sum + i.quantity * getPackUnits(i.size), 0);
            const nextUnits = quantity * getPackUnits(target.size);
            if (otherUnits + nextUnits > catalogProduct.stock) {
              toast.error(
                `الكمية المتاحة من "${catalogProduct.name}" هي ${catalogProduct.stock} عبوة فقط`
              );
              return;
            }
          }
        }
      }
      updateMutation.mutate({ cartItemId, quantity });
    },
    [updateMutation, utils.cart.items, utils.products.all]
  );

  const removeItem = useCallback(
    (cartItemId: number) => {
      removeMutation.mutate({ cartItemId });
    },
    [removeMutation]
  );

  const refreshCart = useCallback(async () => {
    await utils.cart.items.invalidate();
  }, [utils.cart.items]);

  const { count, subtotal } = useMemo(() => {
    const liveById = new Map(liveCatalog.map((p) => [p.id, p]));
    let totalCount = 0;
    let totalSubtotal = 0;
    for (const item of items) {
      const liveProd = liveById.get(item.productId);
      const unitPrice = liveProd?.price ?? item.product.price;
      const allowPack = liveProd?.allowPackDiscount ?? true;
      totalCount += item.quantity * getPackUnits(item.size);
      totalSubtotal += getPackUnitPrice(item.size, unitPrice, allowPack) * item.quantity;
    }
    return { count: totalCount, subtotal: totalSubtotal };
  }, [items, liveCatalog]);

  const openCart = useCallback(() => setIsOpen(true), []);
  const closeCart = useCallback(() => setIsOpen(false), []);
  const isAdding = addItemMutation.isPending || guestSessionMutation.isPending;

  const value = useMemo(
    () => ({
      items,
      count,
      subtotal,
      isOpen,
      fulfillmentMethod,
      setFulfillmentMethod,
      openCart,
      closeCart,
      addItem,
      updateQuantity,
      removeItem,
      refreshCart,
      isAdding,
    }),
    [items, count, subtotal, isOpen, fulfillmentMethod, setFulfillmentMethod, openCart, closeCart, addItem, updateQuantity, removeItem, refreshCart, isAdding]
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart() {
  const context = useContext(CartContext);
  if (!context) {
    throw new Error("useCart must be used within a CartProvider");
  }
  return context;
}
