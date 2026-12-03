const STATIC_CACHE = "sole-static-v19";
const IMAGE_CACHE = "sole-images-v19";
const RUNTIME_CACHE = "sole-runtime-v19";
const ACTIVE_CACHES = [STATIC_CACHE, IMAGE_CACHE, RUNTIME_CACHE];

const PRECACHE_VISUALS = [
  "/textures/hero-levitation-guardian.jpg?v=3",
  "/textures/hero-stage-mobile.jpg",
  "/textures/hero-stage-desktop.jpg",
  "/textures/basalt-empty-wall.jpg",
  "/textures/basalt-empty-wall-desktop.jpg",
  "/banners/banner-protein.jpg?v=6",
  "/banners/banner-massgainer.jpg?v=2",
  "/banners/banner-preworkout.jpg?v=7",
  "/banners/banner-creatine.jpg?v=6",
  "/banners/banner-vitamins.jpg?v=5",
  "/banners/banner-gear.jpg?v=2",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(IMAGE_CACHE)
      .then((cache) =>
        Promise.allSettled(PRECACHE_VISUALS.map((url) => cache.add(url)))
      )
      .catch(() => {})
      .finally(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => !ACTIVE_CACHES.includes(k))
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

async function trimCache(cacheName, maxItems) {
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  if (keys.length > maxItems) {
    await Promise.all(keys.slice(0, keys.length - maxItems).map((k) => cache.delete(k)));
  }
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.protocol !== "http:" && url.protocol !== "https:") return;

  // Never intercept /api/*, /manus-storage/* (307 redirects break iOS Safari SW images), or /uploads/*
  if (
    url.pathname.startsWith("/api/") ||
    url.pathname.startsWith("/manus-storage/") ||
    url.pathname.startsWith("/uploads/")
  ) {
    return;
  }

  // 1. HTML Navigation: NetworkFirst so __SOLE_BOOTSTRAP__ stays fresh, instant cache fallback offline
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((res) => {
          if (res && res.status === 200) {
            const clone = res.clone();
            caches.open(RUNTIME_CACHE).then((cache) => cache.put(request, clone));
          }
          return res;
        })
        .catch(async () => {
          const cached = await caches.match(request);
          return cached || caches.match("/");
        })
    );
    return;
  }

  // 2. Versioned Vite Bundles & Fonts: CacheFirst (0ms disk read)
  const isImmutableAsset =
    (url.origin === self.location.origin && url.pathname.startsWith("/assets/")) ||
    url.hostname === "fonts.gstatic.com";

  if (isImmutableAsset) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ||
          fetch(request).then((res) => {
            if (res && res.status === 200) {
              const clone = res.clone();
              caches.open(STATIC_CACHE).then((cache) => cache.put(request, clone));
            }
            return res;
          })
      )
    );
    return;
  }

  // 3. Local Static Product Photos, Cutouts, Basalt Wall Textures & Banners: CacheFirst (skip redirected/cloud paths)
  const isImageExtension = /\.(png|jpe?g|webp|gif|avif|svg)$/i.test(url.pathname);
  const isStoreImage =
    url.origin === self.location.origin &&
    (url.pathname.startsWith("/products-cutout/") ||
      url.pathname.startsWith("/textures/") ||
      url.pathname.startsWith("/banners/") ||
      (url.pathname.startsWith("/products/") && isImageExtension));

  if (isStoreImage) {
    event.respondWith(
      caches.open(IMAGE_CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) return cached;
        const res = await fetch(request);
        if (res && res.status === 200 && !res.redirected && res.type === "basic") {
          cache.put(request, res.clone());
          void trimCache(IMAGE_CACHE, 240);
        }
        return res;
      })
    );
    return;
  }

  // 4. Google Fonts CSS: StaleWhileRevalidate
  if (url.hostname === "fonts.googleapis.com") {
    event.respondWith(
      caches.open(RUNTIME_CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        const networkFetch = fetch(request)
          .then((res) => {
            if (res && res.status === 200) {
              cache.put(request, res.clone());
            }
            return res;
          })
          .catch(() => cached);
        return cached || networkFetch;
      })
    );
  }
});
