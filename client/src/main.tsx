import { useEffect, useRef, type ReactNode } from "react";
import { trpc } from "@/lib/trpc";
import { COOKIE_NAME } from "@shared/const";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { httpBatchLink } from "@trpc/client";
import { createRoot } from "react-dom/client";
import superjson from "superjson";
import App from "./App";
import { prewarmHeroProduct360 } from "./components/HeroProduct360";
import {
  prepareBasaltRuntimeVisual,
  resolvePrebuiltProductCutoutUrl,
} from "./lib/studioCutoutEngine";
import {
  attachInstantCachePersistence,
  clearInstantCacheStorage,
  getPersistedCacheSavedAt,
  hydrateQueryClientFromStorage,
  preloadStorefrontChunksInBackground,
  scheduleBackgroundTask,
  subscribeSessionSync,
  subscribeStorefrontUpdates,
  warmStoreImagesInBackground,
} from "./lib/instantNavigation";
import "./index.css";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60 * 1000, // Instant navigation in memory; live SSE & focus sync keep data fresh immediately
      gcTime: 30 * 60 * 1000,
      refetchOnWindowFocus: true,
      refetchOnReconnect: true,
      retry: 1,
    },
  },
});

// 1. Synchronously restore cached catalog & store settings BEFORE first render (0ms open)
hydrateQueryClientFromStorage(queryClient);
attachInstantCachePersistence(queryClient);

queryClient.getQueryCache().subscribe((event) => {
  if (event.type === "updated" && event.action.type === "error") {
    const error = event.query.state.error;
    console.error("[API Query Error]", error);
  }
});

queryClient.getMutationCache().subscribe((event) => {
  if (event.type === "updated" && event.action.type === "error") {
    const error = event.mutation.state.error;
    console.error("[API Mutation Error]", error);
  }
});

const trpcClient = trpc.createClient({
  links: [
    httpBatchLink({
      url: "/api/trpc",
      transformer: superjson,
      maxURLLength: 2083,
      headers() {
        try {
          const raw = sessionStorage.getItem("manus-cookie");
          if (raw) {
            const prefix = `${COOKIE_NAME}=`;
            const pair = raw.split(";").find((s) => s.trim().startsWith(prefix));
            const token = pair?.trim().slice(prefix.length);
            if (token) {
              return { Authorization: `Bearer ${token}` };
            }
          }
        } catch {
          // sessionStorage unavailable
        }
        return {};
      },
      fetch(input, init) {
        return globalThis.fetch(input, {
          ...(init ?? {}),
          credentials: "include",
        });
      },
    }),
  ],
});

const BANNER_URLS = [
  "/banners/banner-protein.jpg?v=6",
  "/banners/banner-preworkout.jpg?v=6",
  "/banners/banner-creatine.jpg?v=6",
  "/banners/banner-vitamins.jpg?v=4",
  "/banners/banner-gear.jpg?v=2",
];

function InstantStorefrontWarmup({ children }: { children: ReactNode }) {
  const utils = trpc.useUtils();
  const seededRef = useRef(false);

  // Only override localStorage snapshot when server-inlined __SOLE_BOOTSTRAP__ is fresher (guards against stale offline SW HTML!)
  if (!seededRef.current && typeof window !== "undefined" && window.__SOLE_BOOTSTRAP__) {
    seededRef.current = true;
    const snap = window.__SOLE_BOOTSTRAP__;
    const localSavedAt = getPersistedCacheSavedAt();
    const bootstrapTs = typeof snap.ts === "number" ? snap.ts : 0;
    const isFreshBootstrap = bootstrapTs === 0 || bootstrapTs >= localSavedAt;
    if (isFreshBootstrap) {
      if (Array.isArray(snap.products)) {
        const normalized = snap.products.map((p) => ({
          ...p,
          nicheImageUrl: p.nicheImageUrl ?? null,
          flavorStocks: p.flavorStocks ?? {},
          allowPackDiscount: p.allowPackDiscount !== false,
          createdAt: p.createdAt instanceof Date ? p.createdAt : new Date(p.createdAt),
        }));
        utils.products.all.setData(undefined, normalized);
      }
      if (snap.storeConfig) {
        utils.settings.storeConfig.setData(undefined, snap.storeConfig);
      }
      if (snap.paymentInfo) {
        utils.settings.paymentInfo.setData(undefined, snap.paymentInfo);
      }
      if (snap.homeConfig) {
        utils.settings.homeConfig.setData(undefined, snap.homeConfig);
      }
    }
  }

  const { data: allProducts } = trpc.products.all.useQuery(undefined, {
    staleTime: 60 * 1000,
    refetchOnWindowFocus: true,
  });
  const { data: homeConfig } = trpc.settings.homeConfig.useQuery(undefined, {
    staleTime: 60 * 1000,
    refetchOnWindowFocus: true,
  });

  // Immediately prewarm the 3D Hero 360° tub as soon as catalog data is available (even on Frame 0!)
  useEffect(() => {
    if (!allProducts || allProducts.length === 0) return;
    const hiddenSet = new Set(homeConfig?.hiddenFromHomeIds ?? []);
    const supplements = allProducts.filter((p) => p.category !== "إكسسوارات الجيم");
    const hero =
      (homeConfig?.heroProductId
        ? allProducts.find((p) => p.id === homeConfig.heroProductId)
        : undefined) ??
      supplements.find((p) => p.slug === "gold-standard-whey-2kg") ??
      supplements.find((p) => p.category === "بروتين" && !hiddenSet.has(p.id)) ??
      supplements.find((p) => !hiddenSet.has(p.id)) ??
      supplements[0];

    if (hero?.imageUrl) {
      try {
        localStorage.setItem("sole:hero-preload-v1", hero.imageUrl);
      } catch { }
      void prewarmHeroProduct360({
        imageUrl: hero.imageUrl,
        galleryImages: hero.galleryImages,
        name: hero.name,
        brand: hero.brand,
        category: hero.category,
        colorway: hero.colorway,
        nutritionFacts: hero.nutritionFacts,
        slug: hero.slug,
      });
    }
  }, [allProducts, homeConfig?.heroProductId, homeConfig?.hiddenFromHomeIds]);

  // Preload secondary route chunks + subscribe to live cross-tab & server SSE updates
  useEffect(() => {
    preloadStorefrontChunksInBackground();

    const refreshStorefrontLive = () => {
      clearInstantCacheStorage();
      void Promise.all([
        utils.products.all.invalidate(undefined, { refetchType: "all" }),
        utils.products.bySlug.invalidate(undefined, { refetchType: "all" }),
        utils.products.list.invalidate(undefined, { refetchType: "all" }),
        utils.cart.items.invalidate(undefined, { refetchType: "all" }),
        utils.settings.homeConfig.invalidate(undefined, { refetchType: "all" }),
        utils.settings.storeConfig.invalidate(undefined, { refetchType: "all" }),
        utils.settings.paymentInfo.invalidate(undefined, { refetchType: "all" }),
      ]);
    };

    const unsubTabs = subscribeStorefrontUpdates(refreshStorefrontLive);
    const unsubSession = subscribeSessionSync((topic) => {
      if (topic === "cart") {
        void utils.cart.items.invalidate(undefined, { refetchType: "all" });
      } else if (topic === "auth") {
        void Promise.all([
          utils.auth.me.invalidate(undefined, { refetchType: "all" }),
          utils.cart.items.invalidate(undefined, { refetchType: "all" }),
          utils.orders.list.invalidate(undefined, { refetchType: "all" }),
        ]);
      }
    });

    // Real-time Server-Sent Events: any Admin product/price/delete/hero change updates every device live!
    let es: EventSource | null = null;
    let lastVersion = 0;
    if (typeof EventSource !== "undefined") {
      try {
        es = new EventSource("/api/store-events");
        es.onmessage = (event) => {
          try {
            const msg = JSON.parse(event.data) as { type?: string; version?: number };
            if (msg.type === "serverless") {
              // Serverless hosts (Netlify) close SSE immediately; stop EventSource auto-reconnect loop
              es?.close();
              es = null;
              return;
            }
            if (msg.type === "connected" && typeof msg.version === "number") {
              if (lastVersion > 0 && msg.version !== lastVersion) {
                refreshStorefrontLive();
              }
              lastVersion = msg.version;
            } else if (msg.type === "update") {
              if (typeof msg.version === "number") {
                lastVersion = msg.version;
              }
              refreshStorefrontLive();
            }
          } catch {
            // ignore malformed event
          }
        };
      } catch {
        es = null;
      }
    }

    return () => {
      unsubTabs();
      unsubSession();
      es?.close();
    };
  }, [utils]);

  useEffect(() => {
    if (!allProducts || allProducts.length === 0) return;

    const isDesktop =
      typeof window !== "undefined" && window.matchMedia("(min-width: 768px)").matches;
    const primaryHeroStage = isDesktop
      ? "/textures/hero-stage-desktop.jpg"
      : "/textures/hero-stage-mobile.jpg";
    const primaryWall = isDesktop
      ? "/textures/basalt-empty-wall-desktop.jpg"
      : "/textures/basalt-empty-wall.jpg";
    const secondaryWall = isDesktop
      ? "/textures/basalt-empty-wall.jpg"
      : "/textures/basalt-empty-wall-desktop.jpg";

    const cutoutUrls: string[] = [];
    const runtimeExtractCandidates: string[] = [];

    for (const p of allProducts) {
      const niche = p.nicheImageUrl?.trim() || "";
      const cleanNiche = niche.split("?")[0]?.toLowerCase() || "";
      const hasPngNiche =
        niche &&
        (niche.startsWith("data:image/png") ||
          niche.startsWith("data:image/webp") ||
          cleanNiche.endsWith(".png") ||
          cleanNiche.endsWith(".webp"));

      if (hasPngNiche) {
        if (!niche.startsWith("data:")) cutoutUrls.push(niche);
      } else {
        const prebuilt = resolvePrebuiltProductCutoutUrl(p.imageUrl);
        if (prebuilt) {
          cutoutUrls.push(prebuilt);
        } else if (p.imageUrl) {
          runtimeExtractCandidates.push(p.imageUrl);
        }
      }
    }

    const activeCampaignImg = homeConfig?.campaign?.enabled
      ? homeConfig.campaign.heroImageUrl || null
      : null;

    // Priority order: AI hero guardian + stage backdrop + active campaign poster + matching basalt wall + first category banners + ALL cutouts + product cards
    const urls = [
      "/textures/hero-levitation-guardian.jpg?v=2",
      primaryHeroStage,
      ...(activeCampaignImg ? [activeCampaignImg] : []),
      primaryWall,
      ...BANNER_URLS.slice(0, 3),
      ...cutoutUrls,
      ...allProducts.map((p) => p.imageUrl),
      ...BANNER_URLS.slice(3),
      secondaryWall,
    ];
    warmStoreImagesInBackground(urls, { immediateCount: 14 });

    // Pre-relight top catalog cutouts in background idle time so opening the Basalt Wall shows museum-lit jars in 0ms!
    const preRelightList = Array.from(new Set([...cutoutUrls.slice(0, 10), ...runtimeExtractCandidates.slice(0, 12)]));
    if (preRelightList.length > 0) {
      scheduleBackgroundTask(() => {
        for (const src of preRelightList.slice(0, 14)) {
          void prepareBasaltRuntimeVisual(src);
        }
      }, 380);
    }
  }, [allProducts, homeConfig?.campaign?.enabled, homeConfig?.campaign?.heroImageUrl]);

  return <>{children}</>;
}

// Register Service Worker in production for instant disk-cached assets & offline resilience
if (typeof window !== "undefined" && import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => { });
  });
}

createRoot(document.getElementById("root")!).render(
  <trpc.Provider client={trpcClient} queryClient={queryClient}>
    <QueryClientProvider client={queryClient}>
      <InstantStorefrontWarmup>
        <App />
      </InstantStorefrontWarmup>
    </QueryClientProvider>
  </trpc.Provider>
);
