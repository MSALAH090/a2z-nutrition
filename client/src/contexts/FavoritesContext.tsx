import { createContext, useContext, useState, useCallback, useMemo, useEffect, type ReactNode } from "react";
import { toast } from "sonner";
import { broadcastSessionSync } from "@/lib/instantNavigation";

const FAVORITES_STORAGE_KEY = "sole-favorites-v1";

function loadFavorites(): number[] {
  try {
    const raw = localStorage.getItem(FAVORITES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter((id): id is number => typeof id === "number");
    }
  } catch {
    // ignore storage parse error
  }
  return [];
}

function persistFavorites(ids: number[]) {
  try {
    localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(ids));
  } catch {
    // ignore storage write error
  }
}

type FavoritesContextType = {
  favoriteIds: number[];
  count: number;
  isFavorite: (productId: number) => boolean;
  toggleFavorite: (productId: number, productName?: string) => void;
  clearFavorites: () => void;
};

const FavoritesContext = createContext<FavoritesContextType | null>(null);

export function FavoritesProvider({ children }: { children: ReactNode }) {
  const [favoriteIds, setFavoriteIds] = useState<number[]>(() => loadFavorites());

  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === FAVORITES_STORAGE_KEY) {
        setFavoriteIds(loadFavorites());
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const favoriteSet = useMemo(() => new Set(favoriteIds), [favoriteIds]);

  const isFavorite = useCallback(
    (productId: number) => favoriteSet.has(productId),
    [favoriteSet]
  );

  const toggleFavorite = useCallback((productId: number, productName?: string) => {
    setFavoriteIds((prev) => {
      const exists = prev.includes(productId);
      const next = exists ? prev.filter((id) => id !== productId) : [productId, ...prev];
      persistFavorites(next);
      broadcastSessionSync("favorites");
      if (exists) {
        toast.info(productName ? `تمت إزالة ${productName} من المفضلة` : "تمت الإزالة من المفضلة");
      } else {
        toast.success(productName ? `تم حفظ ${productName} في المفضلة` : "تم الحفظ في المفضلة");
      }
      return next;
    });
  }, []);

  const clearFavorites = useCallback(() => {
    setFavoriteIds([]);
    persistFavorites([]);
    broadcastSessionSync("favorites");
  }, []);

  const value = useMemo(
    () => ({
      favoriteIds,
      count: favoriteIds.length,
      isFavorite,
      toggleFavorite,
      clearFavorites,
    }),
    [favoriteIds, isFavorite, toggleFavorite, clearFavorites]
  );

  return <FavoritesContext.Provider value={value}>{children}</FavoritesContext.Provider>;
}

export function useFavorites() {
  const ctx = useContext(FavoritesContext);
  if (!ctx) {
    throw new Error("useFavorites must be used within FavoritesProvider");
  }
  return ctx;
}
