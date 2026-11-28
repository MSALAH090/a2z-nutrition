import "dotenv/config";
import express, { type Express, type Request, type Response, type NextFunction } from "express";
import fs from "node:fs";
import path from "node:path";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import { registerOAuthRoutes } from "./oauth";
import { registerStorageProxy } from "./storageProxy";
import { applySecurityMiddleware, extractTrpcProcedures, getTrustedClientIp } from "./security";
import { appRouter } from "../routers";
import { createContext } from "./context";
import { sdk } from "./sdk";
import { ENV } from "./env";
import {
  getAllProducts,
  getPublicBootstrapSnapshot,
  getStoreVersion,
  subscribeStoreChanges,
  warmStoreCaches,
} from "../db";

function escapeXml(str: string): string {
  return str.replace(/[<>&'"]/g, (ch) => {
    switch (ch) {
      case "<": return "&lt;";
      case ">": return "&gt;";
      case "&": return "&amp;";
      case "'": return "&apos;";
      case '"': return "&quot;";
      default: return ch;
    }
  });
}

/**
 * Builds the Express application with all security guards, API routes,
 * health check, and dynamic SEO sitemap. Shared between standalone Node
 * server (Render/Cloud Run/local) and serverless adapters (Netlify Functions).
 */
export function createApiApp(options?: { serveLocalUploads?: boolean }): Express {
  const app = express();

  // Production security headers, CSRF origin guard, and DoS rate limiting
  applySecurityMiddleware(app);

  // Tiered JSON payload limits: 8MB ONLY for image upload / AI-image endpoints, 512KB for all normal calls
  // Prevents Event-Loop JSON.parse DoS & memory spikes ("lag") from oversized payloads on regular endpoints
  const LARGE_BODY_PROCEDURES = new Set([
    "admin.uploadImage",
    "admin.aiAnalyzeProduct",
    "admin.createProduct",
    "admin.updateProduct",
    "admin.aiCommanderExecute",
    "orders.uploadReceipt",
    "orders.create",
  ]);
  const standardJsonParser = express.json({ limit: "512kb" });
  const largeJsonParser = express.json({ limit: "8mb" });
  app.use((req, res, next) => {
    const isLargeTrpc =
      req.path.startsWith("/api/trpc/") &&
      extractTrpcProcedures(req.path.slice("/api/trpc".length)).some((p) =>
        LARGE_BODY_PROCEDURES.has(p)
      );
    return (isLargeTrpc ? largeJsonParser : standardJsonParser)(req, res, next);
  });
  app.use(express.urlencoded({ limit: "512kb", extended: true }));

  // Lightweight health check for cloud hosts (Netlify, Render, Cloud Run, Koyeb)
  app.get("/healthz", (_req, res) => {
    res.status(200).json({ status: "ok" });
  });

  // Warm storefront memory caches immediately on server boot for 0ms responses
  warmStoreCaches();

  // Instant storefront bootstrap payload (always fresh on admin invalidation)
  app.get("/api/bootstrap", async (_req, res) => {
    try {
      const snapshot = await getPublicBootstrapSnapshot(2500);
      res.setHeader("Cache-Control", "no-cache");
      res.status(200).json(snapshot ?? { products: [], ts: Date.now() });
    } catch {
      res.status(200).json({ products: [], ts: Date.now() });
    }
  });

  // Bounded SSE connection counter (per-IP AND global ceiling) to prevent socket exhaustion DoS
  const MAX_GLOBAL_SSE_CONNECTIONS = 1500;
  let totalActiveSse = 0;
  const activeSseByIp = new Map<string, number>();

  // Real-time Server-Sent Events stream: pushes instant updates to every open browser & phone on any Admin change
  app.get("/api/store-events", (req, res) => {
    const clientIp = getTrustedClientIp(req);
    const currentCount = activeSseByIp.get(clientIp) ?? 0;
    if (totalActiveSse >= MAX_GLOBAL_SSE_CONNECTIONS) {
      res.status(503).end();
      return;
    }
    if (currentCount >= 10) {
      res.status(429).end();
      return;
    }
    totalActiveSse += 1;
    activeSseByIp.set(clientIp, currentCount + 1);

    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    if (typeof res.flushHeaders === "function") {
      res.flushHeaders();
    }

    // On serverless adapters (e.g. Netlify Functions), announce serverless mode and close cleanly
    if (options?.serveLocalUploads === false) {
      res.write(
        `data: ${JSON.stringify({ type: "serverless", version: getStoreVersion() })}\n\n`
      );
      totalActiveSse = Math.max(0, totalActiveSse - 1);
      const dec = (activeSseByIp.get(clientIp) ?? 1) - 1;
      if (dec <= 0) activeSseByIp.delete(clientIp);
      else activeSseByIp.set(clientIp, dec);
      res.end();
      return;
    }

    res.write(
      `data: ${JSON.stringify({ type: "connected", version: getStoreVersion() })}\n\n`
    );

    let cleanedUp = false;
    const cleanup = () => {
      if (cleanedUp) return;
      cleanedUp = true;
      clearInterval(keepAlive);
      unsubscribe();
      totalActiveSse = Math.max(0, totalActiveSse - 1);
      const nextCount = (activeSseByIp.get(clientIp) ?? 1) - 1;
      if (nextCount <= 0) activeSseByIp.delete(clientIp);
      else activeSseByIp.set(clientIp, nextCount);
    };

    const unsubscribe = subscribeStoreChanges((ev) => {
      try {
        res.write(`data: ${JSON.stringify({ type: "update", ...ev })}\n\n`);
      } catch {
        cleanup();
      }
    });

    const keepAlive = setInterval(() => {
      try {
        res.write(": ping\n\n");
      } catch {
        cleanup();
      }
    }, 25_000);

    req.on("close", cleanup);
    res.on("close", cleanup);
  });

  // Dynamic SEO Sitemap for Google Search indexing (hardened against Host header cache poisoning)
  app.get("/sitemap.xml", async (req, res) => {
    try {
      let baseUrl = ENV.publicSiteUrl.trim().replace(/\/+$/, "");
      if (!baseUrl) {
        const proto = req.secure || req.headers["x-forwarded-proto"] === "https" ? "https" : "http";
        const rawHost = (req.headers.host || "localhost:3000").trim();
        const safeHost = /^[a-zA-Z0-9.-]+(?::\d{1,5})?$/.test(rawHost) ? rawHost : "localhost:3000";
        baseUrl = `${proto}://${safeHost}`;
      }
      const products = await getAllProducts();
      const today = new Date().toISOString().slice(0, 10);

      const staticRoutes = [
        { path: "/", priority: "1.0", changefreq: "daily" },
        { path: "/store", priority: "0.9", changefreq: "daily" },
        { path: "/policies/shipping", priority: "0.5", changefreq: "monthly" },
        { path: "/policies/returns", priority: "0.5", changefreq: "monthly" },
        { path: "/policies/privacy", priority: "0.4", changefreq: "monthly" },
        { path: "/contact", priority: "0.6", changefreq: "monthly" },
      ];

      const urls = [
        ...staticRoutes.map(
          (r) =>
            `<url><loc>${escapeXml(`${baseUrl}${r.path}`)}</loc><lastmod>${today}</lastmod><changefreq>${r.changefreq}</changefreq><priority>${r.priority}</priority></url>`
        ),
        ...products.map((p) => {
          const lastMod =
            p.createdAt instanceof Date && !Number.isNaN(p.createdAt.getTime())
              ? p.createdAt.toISOString().slice(0, 10)
              : today;
          return `<url><loc>${escapeXml(`${baseUrl}/products/${encodeURIComponent(p.slug)}`)}</loc><lastmod>${lastMod}</lastmod><changefreq>weekly</changefreq><priority>0.8</priority></url>`;
        }),
      ];

      res.setHeader("Content-Type", "application/xml; charset=utf-8");
      res.setHeader("Cache-Control", "public, max-age=3600");
      res.status(200).send(
        `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>`
      );
    } catch {
      res.status(500).send("Failed to generate sitemap");
    }
  });

  // Admin-authenticated private payment receipts endpoint (prevents public scraping of transfer screenshots)
  app.get("/api/admin/receipts/:fileName", async (req, res) => {
    try {
      const user = await sdk.authenticateRequest(req).catch(() => null);
      if (!user || user.role !== "admin") {
        res.status(403).json({ error: "Forbidden" });
        return;
      }
      const rawName = String(req.params.fileName || "");
      if (!/^[a-zA-Z0-9._-]{4,140}$/.test(rawName) || rawName.includes("..")) {
        res.status(400).json({ error: "Invalid receipt file name" });
        return;
      }
      const receiptsRoot = path.resolve(process.cwd(), "uploads", "receipts");
      const fullPath = path.resolve(receiptsRoot, rawName);
      if (!fullPath.startsWith(receiptsRoot + path.sep) || !fs.existsSync(fullPath)) {
        res.status(404).json({ error: "Receipt not found" });
        return;
      }
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Cache-Control", "private, max-age=3600");
      res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
      res.sendFile(fullPath);
    } catch {
      res.status(500).json({ error: "Failed to load receipt" });
    }
  });

  if (options?.serveLocalUploads !== false) {
    // Uploaded product images served safely with nosniff + browser cache (receipts folder blocked publicly!)
    app.use(
      "/uploads",
      (req, res, next) => {
        if (req.path === "/receipts" || req.path.startsWith("/receipts/")) {
          res.status(403).json({ error: "Forbidden" });
          return;
        }
        res.setHeader("X-Content-Type-Options", "nosniff");
        res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
        next();
      },
      express.static(path.resolve(process.cwd(), "uploads"), {
        maxAge: "30d",
        immutable: true,
        dotfiles: "deny",
      })
    );
  }

  registerStorageProxy(app);
  registerOAuthRoutes(app);

  // tRPC API
  app.use(
    "/api/trpc",
    createExpressMiddleware({
      router: appRouter,
      createContext,
    })
  );

  return app;
}

export function attachErrorHandler(app: Express) {
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error("[Express Error]", err);
    if (res.headersSent) return;
    res.status(500).json({
      error: process.env.NODE_ENV === "production" ? "Internal server error" : String(err),
    });
  });
}
