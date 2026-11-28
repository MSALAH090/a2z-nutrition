import type { Express } from "express";
import { ENV } from "./env";

const PRESIGN_CACHE_TTL_MS = 4 * 60 * 1000;
const MAX_PRESIGN_CACHE_ENTRIES = 2_000;
const presignCache = new Map<string, { url: string; expiresAt: number }>();

const presignSweep = setInterval(() => {
  const now = Date.now();
  presignCache.forEach((entry, key) => {
    if (entry.expiresAt <= now) presignCache.delete(key);
  });
}, 120_000);
presignSweep.unref();

export function registerStorageProxy(app: Express) {
  app.get("/manus-storage/*", async (req, res) => {
    const rawKey = (req.params as Record<string, string>)[0] || "";
    const key = rawKey.trim();
    if (
      !key ||
      key.length > 500 ||
      key.startsWith("/") ||
      key.includes("..") ||
      key.includes("\\") ||
      /[\u0000-\u001f\u007f]/.test(key) ||
      /^[a-zA-Z]+:/.test(key)
    ) {
      res.status(400).send("Invalid storage key");
      return;
    }

    const cached = presignCache.get(key);
    if (cached && cached.expiresAt > Date.now()) {
      res.set("Cache-Control", "public, max-age=240");
      res.redirect(307, cached.url);
      return;
    }

    if (!ENV.forgeApiUrl || !ENV.forgeApiKey) {
      res.status(500).send("Storage proxy not configured");
      return;
    }

    try {
      const forgeUrl = new URL(
        "v1/storage/presign/get",
        ENV.forgeApiUrl.replace(/\/+$/, "") + "/",
      );
      forgeUrl.searchParams.set("path", key);

      const forgeResp = await fetch(forgeUrl, {
        headers: { Authorization: `Bearer ${ENV.forgeApiKey}` },
        signal: AbortSignal.timeout(8_000),
      });

      if (!forgeResp.ok) {
        const body = await forgeResp.text().catch(() => "");
        console.error(`[StorageProxy] forge error: ${forgeResp.status} ${body}`);
        res.status(502).send("Storage backend error");
        return;
      }

      const { url } = (await forgeResp.json()) as { url: string };
      let parsedRedirect: URL;
      try {
        parsedRedirect = new URL(url);
      } catch {
        res.status(502).send("Invalid signed URL from backend");
        return;
      }
      if (parsedRedirect.protocol !== "https:") {
        res.status(502).send("Unsafe redirect protocol from storage backend");
        return;
      }

      if (presignCache.size >= MAX_PRESIGN_CACHE_ENTRIES) {
        const oldestKey = presignCache.keys().next().value;
        if (oldestKey) presignCache.delete(oldestKey);
      }
      presignCache.set(key, { url: parsedRedirect.toString(), expiresAt: Date.now() + PRESIGN_CACHE_TTL_MS });
      res.set("Cache-Control", "public, max-age=240");
      res.redirect(307, parsedRedirect.toString());
    } catch (err) {
      console.error("[StorageProxy] failed:", err);
      res.status(502).send("Storage proxy error");
    }
  });
}
