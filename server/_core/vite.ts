import express, { type Express } from "express";
import fs from "fs";
import { type Server } from "http";
import path from "path";
import { createServer as createViteServer } from "vite";
import viteConfig from "../../vite.config";
import { getPublicBootstrapSnapshot } from "../db";

function resolveHeroImageUrl(snapshot: any): string | null {
  const hc = snapshot?.homeConfig;
  if (
    hc?.campaign?.enabled &&
    hc.campaign.replaceHero360 !== false &&
    typeof hc.campaign.heroImageUrl === "string" &&
    hc.campaign.heroImageUrl &&
    !hc.campaign.heroImageUrl.startsWith("data:")
  ) {
    return hc.campaign.heroImageUrl;
  }
  const products = Array.isArray(snapshot?.products) ? snapshot.products : [];
  if (products.length === 0) return null;
  const hiddenSet = new Set<number>(Array.isArray(hc?.hiddenFromHomeIds) ? hc.hiddenFromHomeIds : []);
  if (hc?.heroProductId) {
    const chosen = products.find((p: any) => p.id === hc.heroProductId);
    if (chosen?.imageUrl && !String(chosen.imageUrl).startsWith("data:")) {
      return String(chosen.imageUrl);
    }
  }
  const supplements = products.filter((p: any) => p.category !== "إكسسوارات الجيم");
  const fallback =
    supplements.find((p: any) => p.slug === "gold-standard-whey-2kg") ??
    supplements.find((p: any) => p.category === "بروتين" && !hiddenSet.has(p.id)) ??
    supplements.find((p: any) => !hiddenSet.has(p.id)) ??
    supplements[0];
  if (fallback?.imageUrl && !String(fallback.imageUrl).startsWith("data:")) {
    return String(fallback.imageUrl);
  }
  return null;
}

function escapeAttr(val: string): string {
  return val.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}

function escapeHtmlText(val: string): string {
  return val.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function injectProductSeoMeta(html: string, requestUrl: string, snapshot: any): string {
  const pathname = (requestUrl || "").split("?")[0];
  const match = pathname.match(/^\/products\/([^/]+)\/?$/);
  if (!match || !Array.isArray(snapshot?.products)) return html;

  let slug = match[1];
  try {
    slug = decodeURIComponent(slug);
  } catch {
    // keep raw slug
  }

  const product = snapshot.products.find((p: any) => p && p.slug === slug);
  if (!product) return html;

  const storeName = snapshot?.paymentInfo?.storeName || "SOLE Nutrition";
  const title = `${product.name} — ${product.price} ج.م | ${storeName}`;
  const description = String(product.description || "").slice(0, 180);
  const imgUrl =
    typeof product.imageUrl === "string" && !product.imageUrl.startsWith("data:")
      ? product.imageUrl
      : "";

  let out = html
    .replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtmlText(title)}</title>`)
    .replace(
      /<meta\s+name="description"\s+content="[^"]*"\s*\/>/i,
      `<meta name="description" content="${escapeAttr(description)}" />`
    )
    .replace(
      /<meta\s+property="og:title"\s+content="[^"]*"\s*\/>/i,
      `<meta property="og:title" content="${escapeAttr(title)}" />`
    )
    .replace(
      /<meta\s+property="og:description"\s+content="[^"]*"\s*\/>/i,
      `<meta property="og:description" content="${escapeAttr(description)}" />`
    );

  if (imgUrl) {
    out = out.replace(
      /<meta\s+property="og:image"\s+content="[^"]*"\s*\/>/i,
      `<meta property="og:image" content="${escapeAttr(imgUrl)}" />`
    );
  }

  return out;
}

function injectBootstrapScript(html: string, snapshot: unknown, requestUrl = "/"): string {
  if (!snapshot) return html;
  const withSeo = injectProductSeoMeta(html, requestUrl, snapshot);
  const safeJson = JSON.stringify(snapshot)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
  const heroUrl = resolveHeroImageUrl(snapshot);
  const pathname = (requestUrl || "/").split("?")[0];
  const isStoreRoute = pathname === "/store" || pathname.startsWith("/store/");
  const preloadTags: string[] = [];
  if (isStoreRoute) {
    preloadTags.push(
      `<link rel="preload" as="image" href="/textures/basalt-empty-wall.jpg" media="(max-width: 767px)" fetchpriority="high" />`,
      `<link rel="preload" as="image" href="/textures/basalt-empty-wall-desktop.jpg" media="(min-width: 768px)" fetchpriority="high" />`
    );
  } else if (heroUrl) {
    preloadTags.push(
      `<link rel="preload" as="image" href="${escapeAttr(heroUrl)}" fetchpriority="high" crossorigin="anonymous" />`
    );
  }
  const preloadTag = preloadTags.length > 0 ? `${preloadTags.join("\n    ")}\n    ` : "";
  const tag = `${preloadTag}<script id="__SOLE_BOOTSTRAP__">window.__SOLE_BOOTSTRAP__=${safeJson};</script>`;
  return withSeo.includes("</head>")
    ? withSeo.replace("</head>", `${tag}\n  </head>`)
    : `${tag}\n${withSeo}`;
}

export async function setupVite(app: Express, server: Server) {
  const serverOptions = {
    middlewareMode: true,
    hmr: { server },
    allowedHosts: true as const,
  };

  const vite = await createViteServer({
    ...viteConfig,
    configFile: false,
    server: serverOptions,
    appType: "custom",
  });

  app.use(vite.middlewares);
  app.use("*", async (req, res, next) => {
    const url = req.originalUrl;

    try {
      const clientTemplate = path.resolve(
        import.meta.dirname,
        "../..",
        "client",
        "index.html"
      );

      const [template, snapshot] = await Promise.all([
        fs.promises.readFile(clientTemplate, "utf-8"),
        getPublicBootstrapSnapshot(1400),
      ]);
      const hydrated = injectBootstrapScript(template, snapshot, url);
      const page = await vite.transformIndexHtml(url, hydrated);
      res.status(200).set({ "Content-Type": "text/html", "Cache-Control": "no-cache" }).end(page);
    } catch (e) {
      vite.ssrFixStacktrace(e as Error);
      next(e);
    }
  });
}

export function serveStatic(app: Express) {
  const distPath =
    process.env.NODE_ENV === "development"
      ? path.resolve(import.meta.dirname, "../..", "dist", "public")
      : path.resolve(import.meta.dirname, "public");
  if (!fs.existsSync(distPath)) {
    console.error(
      `Could not find the build directory: ${distPath}, make sure to build the client first`
    );
  }

  const indexHtmlPath = path.resolve(distPath, "index.html");
  let cachedIndexTemplate: string | null = null;
  try {
    if (fs.existsSync(indexHtmlPath)) {
      cachedIndexTemplate = fs.readFileSync(indexHtmlPath, "utf-8");
    }
  } catch {
    cachedIndexTemplate = null;
  }

  app.use(
    "/assets",
    express.static(path.join(distPath, "assets"), {
      maxAge: "1y",
      immutable: true,
    })
  );
  app.use(
    "/products",
    express.static(path.join(distPath, "products"), {
      maxAge: "30d",
    })
  );
  app.use(
    "/products-cutout",
    express.static(path.join(distPath, "products-cutout"), {
      maxAge: "30d",
    })
  );
  app.use(
    "/textures",
    express.static(path.join(distPath, "textures"), {
      maxAge: "30d",
    })
  );
  app.use(
    "/banners",
    express.static(path.join(distPath, "banners"), {
      maxAge: "30d",
    })
  );
  app.use(
    express.static(distPath, {
      maxAge: "1h",
      index: false,
    })
  );

  // Serve index.html with inlined 0ms store bootstrap snapshot (bfcache-friendly no-cache)
  app.use("*", async (req, res) => {
    try {
      const baseHtml =
        cachedIndexTemplate ?? (await fs.promises.readFile(indexHtmlPath, "utf-8"));
      const snapshot = await getPublicBootstrapSnapshot(1400);
      const html = injectBootstrapScript(baseHtml, snapshot, req.originalUrl);
      res.status(200).set({ "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-cache" }).end(html);
    } catch {
      res.sendFile(indexHtmlPath);
    }
  });
}
