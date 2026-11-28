import type { QueryClient } from "@tanstack/react-query";

const CACHE_STORAGE_KEY = "sole:instant-query-cache:v2";
const CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000; // 24 hours instant boot persistence
const SYNC_CHANNEL_NAME = "sole-store-sync-v1";

export interface BootstrapSnapshot {
  products?: Array<{
    id: number;
    name: string;
    brand: string;
    slug: string;
    description: string;
    price: number;
    compareAtPrice: number | null;
    imageUrl: string;
    category: string;
    colorway: string | null;
    nutritionFacts: string | null;
    ingredients: string | null;
    rating: number;
    reviewCount: number;
    isNew: number;
    isBestSeller: number;
    createdAt: string | Date;
    stock: number;
    galleryImages: string[];
    nicheImageUrl?: string | null;
    flavors: string[];
    flavorStocks?: Record<string, number>;
    allowPackDiscount?: boolean;
  }>;
  paymentInfo?: {
    instapayNumber: string;
    vodafoneCashNumber: string;
    storeName: string;
    whatsappNumber: string;
    supportEmail: string;
    socialInstagram: string;
    socialFacebook: string;
    socialTiktok: string;
    socialYoutube: string;
    socialTelegram: string;
  };
  storeConfig?: {
    freeShippingThreshold: number;
    shippingFee: number;
    shippingFeeDelta: number;
    shippingFeeUpper: number;
  };
  homeConfig?: {
    heroProductId: number | null;
    homeBestSellerIds: number[] | null;
    homeNewArrivalIds: number[] | null;
    homeBundleIds: number[] | null;
    hiddenFromHomeIds: number[];
    showCategories: boolean;
    showBestSellers: boolean;
    showBundle: boolean;
    showNewArrivals: boolean;
    showTrustBanner: boolean;
    showNewsletter: boolean;
    bundleTitle: string;
  };
  ts?: number;
}

declare global {
  interface Window {
    __SOLE_BOOTSTRAP__?: BootstrapSnapshot;
  }
}

interface PersistedQueryEntry {
  queryKey: readonly unknown[];
  data: unknown;
  updatedAt: number;
}

/**
 * Schedules non-urgent work at background priority using Prioritized Task Scheduling API
 * (`scheduler.postTask`) when available, degrading cleanly to `requestIdleCallback` / `setTimeout`.
 */
export function scheduleBackgroundTask(callback: () => void, delayMs = 0): void {
  if (typeof window === "undefined") return;

  const run = () => {
    const win = window as Window & {
      scheduler?: {
        postTask?: (cb: () => void, opts?: { priority?: string }) => Promise<unknown>;
      };
    };
    if (win.scheduler && typeof win.scheduler.postTask === "function") {
      void win.scheduler.postTask(callback, { priority: "background" }).catch(() => {});
      return;
    }
    if ("requestIdleCallback" in window) {
      (window as Window & { requestIdleCallback: (cb: () => void, opts?: { timeout: number }) => number }).requestIdleCallback(
        callback,
        { timeout: 1500 }
      );
      return;
    }
    globalThis.setTimeout(callback, 16);
  };

  if (delayMs > 0) {
    globalThis.setTimeout(run, delayMs);
  } else {
    run();
  }
}

function isPersistableQueryKey(queryKey: readonly unknown[]): boolean {
  const first = queryKey[0];
  if (!Array.isArray(first) || typeof first[0] !== "string") return false;
  const ns = first[0];
  const proc = first[1];
  // Persist public catalog & store settings (never persist admin secrets or inline base64 uploads)
  if (ns === "products" && (proc === "all" || proc === "bestSellers" || proc === "newArrivals")) {
    return true;
  }
  if (ns === "settings" && (proc === "storeConfig" || proc === "paymentInfo" || proc === "homeConfig")) {
    return true;
  }
  return false;
}

function reviveProductDates(data: unknown): unknown {
  if (!Array.isArray(data)) return data;
  return data.map((item) => {
    if (item && typeof item === "object" && "createdAt" in item && typeof (item as { createdAt?: unknown }).createdAt === "string") {
      return {
        ...(item as Record<string, unknown>),
        createdAt: new Date((item as { createdAt: string }).createdAt),
      };
    }
    return item;
  });
}

/**
 * Synchronously hydrates React Query cache from localStorage BEFORE first React render
 * so repeat visits & refreshes paint 100% populated views in 0ms.
 */
export function hydrateQueryClientFromStorage(queryClient: QueryClient): void {
  if (typeof window === "undefined") return;
  try {
    const raw = localStorage.getItem(CACHE_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as { savedAt?: number; entries?: PersistedQueryEntry[] };
    if (!parsed?.entries || !Array.isArray(parsed.entries)) return;
    const now = Date.now();
    if (parsed.savedAt && now - parsed.savedAt > CACHE_MAX_AGE_MS) {
      localStorage.removeItem(CACHE_STORAGE_KEY);
      return;
    }

    for (const entry of parsed.entries) {
      if (!entry?.queryKey || entry.data === undefined) continue;
      // Seed with updatedAt: 0 so Frame 0 paints instantly (0ms) while React Query still
      // silently revalidates against live server data immediately in the background!
      queryClient.setQueryData(entry.queryKey, reviveProductDates(entry.data), {
        updatedAt: 0,
      });
    }
  } catch {
    // Ignore storage read/parse errors in private browsing
  }
}

/**
 * Synchronously clears persisted localStorage snapshot on Admin edits so refreshes
 * or newly opened tabs never read pre-edit stale data.
 */
export function getPersistedCacheSavedAt(): number {
  if (typeof window === "undefined") return 0;
  try {
    const raw = localStorage.getItem(CACHE_STORAGE_KEY);
    if (!raw) return 0;
    const parsed = JSON.parse(raw) as { savedAt?: number };
    return typeof parsed?.savedAt === "number" ? parsed.savedAt : 0;
  } catch {
    return 0;
  }
}

export function clearInstantCacheStorage(): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(CACHE_STORAGE_KEY);
  } catch {
    // ignore
  }
}

/**
 * Subscribes to QueryCache updates and persists storefront catalog & settings in the background.
 */
export function attachInstantCachePersistence(queryClient: QueryClient): void {
  if (typeof window === "undefined") return;
  let saveTimer: ReturnType<typeof setTimeout> | null = null;

  const flushToStorage = () => {
    saveTimer = null;
    scheduleBackgroundTask(() => {
      try {
        const allQueries = queryClient.getQueryCache().getAll();
        const entries: PersistedQueryEntry[] = [];
        for (const q of allQueries) {
          if (q.state.status !== "success" || q.state.data === undefined) continue;
          if (!isPersistableQueryKey(q.queryKey)) continue;
          // Skip persisting huge inline data: URLs if any exist so localStorage stays compact
          const serializedCheck = JSON.stringify(q.state.data);
          if (serializedCheck.length > 900_000) continue;
          entries.push({
            queryKey: q.queryKey,
            data: q.state.data,
            updatedAt: q.state.dataUpdatedAt,
          });
        }
        if (entries.length > 0) {
          localStorage.setItem(
            CACHE_STORAGE_KEY,
            JSON.stringify({ savedAt: Date.now(), entries })
          );
        }
      } catch {
        // Ignore quota exceeded errors gracefully
      }
    });
  };

  queryClient.getQueryCache().subscribe((event) => {
    if (event.type !== "updated" || event.action.type !== "success") return;
    if (!isPersistableQueryKey(event.query.queryKey)) return;
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(flushToStorage, 400);
  });
}

// ============================================================================
// Route Chunk Preloaders (Zero-Spinner Instant Page Transitions)
// ============================================================================

export const routeImporters = {
  checkout: () => import("@/pages/Checkout"),
  account: () => import("@/pages/Account"),
  admin: () => import("@/pages/Admin"),
  orderTracking: () => import("@/pages/OrderTracking"),
  notFound: () => import("@/pages/NotFound"),
} as const;

const preloadedRoutes = new Set<keyof typeof routeImporters>();

export function preloadRouteChunk(route: keyof typeof routeImporters): void {
  if (preloadedRoutes.has(route)) return;
  preloadedRoutes.add(route);
  void routeImporters[route]().catch(() => {
    preloadedRoutes.delete(route);
  });
}

export function preloadStorefrontChunksInBackground(): void {
  scheduleBackgroundTask(() => {
    preloadRouteChunk("checkout");
    preloadRouteChunk("account");
    preloadRouteChunk("orderTracking");
  }, 350);
}

// ============================================================================
// Low-Priority Image Pre-Warmer & Instant Product Decode
// ============================================================================

const warmedImageUrls = new Set<string>();

export function decodeImageImmediately(url?: string | null): void {
  if (!url || typeof window === "undefined" || url.startsWith("data:")) return;
  if (warmedImageUrls.has(url)) return;
  warmedImageUrls.add(url);
  const img = new Image();
  img.decoding = "async";
  img.src = url;
  if (typeof img.decode === "function") {
    void img.decode().catch(() => {});
  }
}

/**
 * Gently warms product & banner images in the browser cache using low-priority background
 * fetches so navigating to /store or clicking any product displays images in 0ms without
 * competing with initial Largest Contentful Paint (LCP).
 */
const SESSION_SYNC_CHANNEL = "sole-session-sync-v1";
const SESSION_SYNC_STORAGE_KEY = "sole:session-sync-ping";

export type SessionSyncTopic = "cart" | "favorites" | "auth";

export function broadcastSessionSync(topic: SessionSyncTopic): void {
  if (typeof window === "undefined") return;
  const payload = { topic, ts: Date.now() };
  try {
    if ("BroadcastChannel" in window) {
      const ch = new BroadcastChannel(SESSION_SYNC_CHANNEL);
      ch.postMessage(payload);
      ch.close();
    }
  } catch {
    // ignore BroadcastChannel failures
  }
  try {
    localStorage.setItem(SESSION_SYNC_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // ignore storage quota errors
  }
}

export function subscribeSessionSync(onSync: (topic: SessionSyncTopic) => void): () => void {
  if (typeof window === "undefined") return () => {};
  let channel: BroadcastChannel | null = null;
  try {
    if ("BroadcastChannel" in window) {
      channel = new BroadcastChannel(SESSION_SYNC_CHANNEL);
      channel.onmessage = (ev: MessageEvent<{ topic?: SessionSyncTopic }>) => {
        if (ev.data?.topic) onSync(ev.data.topic);
      };
    }
  } catch {
    channel = null;
  }

  const onStorage = (ev: StorageEvent) => {
    if (ev.key !== SESSION_SYNC_STORAGE_KEY || !ev.newValue) return;
    try {
      const parsed = JSON.parse(ev.newValue) as { topic?: SessionSyncTopic };
      if (parsed?.topic) onSync(parsed.topic);
    } catch {
      // ignore malformed payload
    }
  };
  window.addEventListener("storage", onStorage);
  return () => {
    channel?.close();
    window.removeEventListener("storage", onStorage);
  };
}

// Retain decoded HTMLImageElement references in a bounded pool so the browser's GPU bitmap cache stays hot
const decodedImagePool = new Map<string, HTMLImageElement>();
const MAX_DECODED_POOL = 96;

function preloadAndDecodeUrl(url: string, highPriority = false): Promise<void> {
  if (!url || url.startsWith("data:") || decodedImagePool.has(url)) {
    return Promise.resolve();
  }
  return new Promise<void>((resolve) => {
    const img = new Image();
    img.decoding = "async";
    if (highPriority) {
      (img as HTMLImageElement & { fetchPriority?: string }).fetchPriority = "high";
    }
    const finish = () => {
      if (decodedImagePool.size >= MAX_DECODED_POOL) {
        const oldest = decodedImagePool.keys().next().value;
        if (oldest) decodedImagePool.delete(oldest);
      }
      decodedImagePool.set(url, img);
      resolve();
    };
    img.onload = () => {
      if (typeof img.decode === "function") {
        img.decode().catch(() => {}).finally(finish);
      } else {
        finish();
      }
    };
    img.onerror = () => resolve();
    img.src = url;
  });
}

export function warmStoreImagesInBackground(
  urls: string[],
  options?: { immediateCount?: number }
): void {
  if (typeof window === "undefined" || urls.length === 0) return;
  const conn = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  if (conn?.saveData || conn?.effectiveType === "2g" || conn?.effectiveType === "slow-2g") {
    return;
  }

  const deduped = Array.from(
    new Set(urls.filter((u) => u && !u.startsWith("data:") && !warmedImageUrls.has(u)))
  );
  if (deduped.length === 0) return;

  // 1) Priority wave: decode critical above-the-fold & basalt wall textures/cutouts IMMEDIATELY (0ms delay)
  const immediateCount = Math.min(deduped.length, options?.immediateCount ?? 10);
  const immediateBatch = deduped.slice(0, immediateCount);
  immediateBatch.forEach((u) => {
    warmedImageUrls.add(u);
    void preloadAndDecodeUrl(u, true);
  });

  // 2) Remaining catalog cutouts, product photos & banners decoded smoothly in parallel batches of 6
  const rest = deduped.slice(immediateCount);
  if (rest.length === 0) return;

  let index = 0;
  const pumpBatch = () => {
    const batch = rest.slice(index, index + 6);
    index += 6;
    if (batch.length === 0) return;

    Promise.allSettled(
      batch.map((url) => {
        warmedImageUrls.add(url);
        return preloadAndDecodeUrl(url, false);
      })
    ).finally(() => {
      if (index < rest.length) {
        scheduleBackgroundTask(pumpBatch, 40);
      }
    });
  };

  scheduleBackgroundTask(pumpBatch, 180);
}

// ============================================================================
// Cross-Tab Storefront Sync (Admin updates reflect immediately across all tabs)
// ============================================================================

const STORAGE_SYNC_KEY = "sole:store-sync-ts";

export function broadcastStorefrontUpdate(): void {
  if (typeof window === "undefined") return;
  clearInstantCacheStorage();
  try {
    localStorage.setItem(STORAGE_SYNC_KEY, String(Date.now()));
  } catch {
    // ignore
  }
  if (typeof BroadcastChannel !== "undefined") {
    try {
      const ch = new BroadcastChannel(SYNC_CHANNEL_NAME);
      ch.postMessage({ type: "store-updated", ts: Date.now() });
      ch.close();
    } catch {
      // ignore
    }
  }
}

export function subscribeStorefrontUpdates(onUpdate: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const cleanups: Array<() => void> = [];

  if (typeof BroadcastChannel !== "undefined") {
    try {
      const ch = new BroadcastChannel(SYNC_CHANNEL_NAME);
      ch.onmessage = (ev) => {
        if (ev?.data?.type === "store-updated") {
          onUpdate();
        }
      };
      cleanups.push(() => ch.close());
    } catch {
      // ignore
    }
  }

  const onStorage = (ev: StorageEvent) => {
    if (ev.key === STORAGE_SYNC_KEY) {
      onUpdate();
    }
  };
  window.addEventListener("storage", onStorage);
  cleanups.push(() => window.removeEventListener("storage", onStorage));

  return () => {
    cleanups.forEach((fn) => fn());
  };
}
