import crypto from "node:crypto";
import type { Express, Request, Response, NextFunction } from "express";
import { ENV } from "./env";

type RateBucket = {
  count: number;
  resetAt: number;
};

/**
 * Extracts all tRPC procedure names from a request path, including batched calls
 * such as `/auth.me,admin.verifyToken` so rate limiters cannot be bypassed via `?batch=1`.
 */
export function extractTrpcProcedures(reqPath: string): string[] {
  const cleaned = (reqPath || "").replace(/^\/+/, "").split("?")[0] || "";
  if (!cleaned) return [];
  return cleaned
    .split(",")
    .map((segment) => {
      try {
        return decodeURIComponent(segment).trim();
      } catch {
        return segment.trim();
      }
    })
    .filter(Boolean);
}

/**
 * Password hashing with per-user random salt + scrypt + constant-time verification.
 */
export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `scrypt:v1:${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  if (!password || !storedHash) return false;
  const parts = storedHash.split(":");
  if (parts.length !== 4 || parts[0] !== "scrypt" || parts[1] !== "v1") return false;
  const [, , salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const expected = Buffer.from(expectedHex, "hex");
    const actual = crypto.scryptSync(password, salt, expected.length);
    return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

const SECRET_PREFIX = "enc:v1:";

function deriveSecretKey(useLegacyCookieFallback = false): Buffer {
  const configured = useLegacyCookieFallback
    ? ENV.cookieSecret || process.env.ADMIN_SECRET_TOKEN || ""
    : ENV.settingsEncryptionKey || ENV.cookieSecret || process.env.ADMIN_SECRET_TOKEN || "";
  if (ENV.isProduction && configured.trim().length < 16) {
    throw new Error(
      "[Security] SETTINGS_ENCRYPTION_KEY or JWT_SECRET (>= 16 chars) is required in production."
    );
  }
  const material = configured || "sole-nutrition-local-dev-key-fallback";
  return crypto.createHash("sha256").update(`sole-secret-kdf:${material}`, "utf8").digest();
}

/**
 * Encrypts sensitive settings (e.g. gemini_api_key) at rest using AES-256-GCM.
 */
export function encryptSecret(plaintext: string): string {
  const trimmed = plaintext.trim();
  if (!trimmed) return "";
  if (trimmed.startsWith(SECRET_PREFIX)) return trimmed;
  const key = deriveSecretKey(false);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(trimmed, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${SECRET_PREFIX}${iv.toString("base64")}:${tag.toString("base64")}:${encrypted.toString("base64")}`;
}

/**
 * Decrypts AES-256-GCM settings; transparently falls back to legacy JWT_SECRET key or plaintext.
 */
export function decryptSecret(stored: string): string {
  const trimmed = (stored || "").trim();
  if (!trimmed) return "";
  if (!trimmed.startsWith(SECRET_PREFIX)) {
    return trimmed;
  }
  const body = trimmed.slice(SECRET_PREFIX.length);
  const [ivB64, tagB64, dataB64] = body.split(":");
  if (!ivB64 || !tagB64 || !dataB64) return "";
  for (const useFallback of [false, true]) {
    try {
      const key = deriveSecretKey(useFallback);
      const iv = Buffer.from(ivB64, "base64");
      const tag = Buffer.from(tagB64, "base64");
      const data = Buffer.from(dataB64, "base64");
      const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8").trim();
    } catch {
      // try fallback key if SETTINGS_ENCRYPTION_KEY was rotated/introduced
    }
  }
  return "";
}

/**
 * Wraps a rate limiter so it triggers whenever ANY target tRPC procedure
 * appears in either a single call or a comma-separated batch call, charging
 * the exact occurrence count so `?batch=1` amplification cannot bypass limits.
 */
export function createProcedureRateLimiter(
  targetProcedures: string[],
  options: {
    windowMs: number;
    max: number;
    message?: string;
    keyPrefix?: string;
  }
) {
  const targets = new Set(targetProcedures);
  const limiter = createRateLimiter(options);
  return function procedureRateLimitMiddleware(req: Request, res: Response, next: NextFunction) {
    const procedures = extractTrpcProcedures(req.path);
    const matchingWeight = procedures.filter((p) => targets.has(p)).length;
    if (matchingWeight > 0) {
      (req as Request & { __rlWeight?: number }).__rlWeight = matchingWeight;
      return limiter(req, res, next);
    }
    return next();
  };
}

const MAX_RATE_BUCKETS = 15_000;
const MAX_ADMIN_FAIL_BUCKETS = 5_000;

/**
 * Lightweight, zero-dependency sliding-window in-memory rate limiter
 * with strict bounded-memory eviction + periodic cleanup so memory stays bounded under DDoS.
 */
export function createRateLimiter(options: {
  windowMs: number;
  max: number;
  message?: string;
  keyPrefix?: string;
}) {
  const buckets = new Map<string, RateBucket>();
  const { windowMs, max, message = "طلبات كثيرة جداً. حاول مرة أخرى بعد قليل.", keyPrefix = "rl" } = options;

  // Periodic sweep of expired buckets every 60 seconds
  const timer = setInterval(() => {
    const now = Date.now();
    buckets.forEach((bucket, key) => {
      if (bucket.resetAt <= now) {
        buckets.delete(key);
      }
    });
  }, 60_000);
  timer.unref();

  return function rateLimitMiddleware(req: Request, res: Response, next: NextFunction) {
    const ip = getTrustedClientIp(req);
    const key = `${keyPrefix}:${ip}`;
    const now = Date.now();
    const weight = Math.max(1, (req as Request & { __rlWeight?: number }).__rlWeight ?? 1);
    delete (req as Request & { __rlWeight?: number }).__rlWeight;

    const existing = buckets.get(key);

    if (!existing || existing.resetAt <= now) {
      if (weight > max) {
        const retryAfterSec = Math.max(1, Math.ceil(windowMs / 1000));
        res.setHeader("Retry-After", String(retryAfterSec));
        res.status(429).json({
          error: {
            message,
            code: "TOO_MANY_REQUESTS",
          },
        });
        return;
      }
      // Evict expired / oldest entries under distributed IP-spoof DDoS to prevent OOM
      if (buckets.size >= MAX_RATE_BUCKETS) {
        buckets.forEach((b, k) => {
          if (b.resetAt <= now) buckets.delete(k);
        });
        if (buckets.size >= MAX_RATE_BUCKETS) {
          const oldestKey = buckets.keys().next().value;
          if (oldestKey) buckets.delete(oldestKey);
        }
      }
      buckets.set(key, { count: weight, resetAt: now + windowMs });
      return next();
    }

    existing.count += weight;
    if (existing.count > max) {
      const retryAfterSec = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
      res.setHeader("Retry-After", String(retryAfterSec));
      res.status(429).json({
        error: {
          message,
          code: "TOO_MANY_REQUESTS",
        },
      });
      return;
    }

    return next();
  };
}

/**
 * Extracts client IP safely using Express's req.ip (respecting `trust proxy = 1`
 * instead of blindly trusting spoofable client headers).
 */
export function getTrustedClientIp(req: Request): string {
  const raw = req.ip || req.socket?.remoteAddress || "unknown";
  return raw.replace(/^::ffff:/, "");
}

// Strict in-memory brute-force tracker for admin token attempts (prevents burst races & bounded against OOM)
const adminFailBuckets = new Map<string, { count: number; resetAt: number }>();

export function isAdminIpBlockedInMemory(ip: string): boolean {
  const entry = adminFailBuckets.get(ip);
  if (!entry) return false;
  if (entry.resetAt <= Date.now()) {
    adminFailBuckets.delete(ip);
    return false;
  }
  return entry.count >= 5;
}

export function recordAdminAuthFailure(ip: string): void {
  const now = Date.now();
  const windowMs = 15 * 60 * 1000;
  const entry = adminFailBuckets.get(ip);
  if (!entry || entry.resetAt <= now) {
    if (adminFailBuckets.size >= MAX_ADMIN_FAIL_BUCKETS) {
      adminFailBuckets.forEach((e, k) => {
        if (e.resetAt <= now) adminFailBuckets.delete(k);
      });
      if (adminFailBuckets.size >= MAX_ADMIN_FAIL_BUCKETS) {
        const oldestKey = adminFailBuckets.keys().next().value;
        if (oldestKey) adminFailBuckets.delete(oldestKey);
      }
    }
    adminFailBuckets.set(ip, { count: 1, resetAt: now + windowMs });
  } else {
    entry.count += 1;
  }
}

export function clearAdminAuthFailures(ip: string): void {
  adminFailBuckets.delete(ip);
}

/**
 * Registers production-grade HTTP security headers, CSRF origin guards,
 * and DoS rate limiters across Express.
 */
export function applySecurityMiddleware(app: Express) {
  app.disable("x-powered-by");
  app.set("trust proxy", 1);

  // Global security headers (OWASP ASVS / modern browser isolation baseline)
  app.use((req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("X-Permitted-Cross-Domain-Policies", "none");
    res.setHeader("Origin-Agent-Cluster", "?1");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader(
      "Permissions-Policy",
      "camera=(), microphone=(self), geolocation=(), payment=(), usb=(), browsing-topics=()"
    );
    res.setHeader("Cross-Origin-Opener-Policy", "same-origin");

    if (process.env.NODE_ENV === "production") {
      if (req.secure || req.headers["x-forwarded-proto"] === "https") {
        res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains; preload");
      }
      res.setHeader(
        "Content-Security-Policy",
        [
          "default-src 'self'",
          "script-src 'self' 'unsafe-inline' https://manus-analytics.com",
          "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
          "font-src 'self' https://fonts.gstatic.com data:",
          "img-src 'self' data: blob: https:",
          "connect-src 'self' https:",
          "object-src 'none'",
          "frame-ancestors 'none'",
          "base-uri 'self'",
          "form-action 'self'",
          "upgrade-insecure-requests",
        ].join("; ")
      );
    }

    next();
  });

  // Same-origin CSRF protection for state-changing API POST requests
  app.use("/api", (req, res, next) => {
    if (req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS") {
      return next();
    }
    const secFetchSite = req.headers["sec-fetch-site"];
    if (secFetchSite === "cross-site") {
      res.status(403).json({
        error: { message: "Forbidden cross-site request", code: "FORBIDDEN" },
      });
      return;
    }
    const host = req.headers.host;
    const candidateOrigin = req.headers.origin || req.headers.referer;
    if (candidateOrigin && host) {
      try {
        const originHost = new URL(candidateOrigin).host;
        if (originHost !== host) {
          res.status(403).json({
            error: { message: "Forbidden cross-origin request", code: "FORBIDDEN" },
          });
          return;
        }
      } catch {
        res.status(403).json({
          error: { message: "Invalid Origin header", code: "FORBIDDEN" },
        });
        return;
      }
    }
    return next();
  });

  // Rate-limit non-tRPC public & proxy endpoints against scraping / amplification DoS
  app.use(
    "/api/bootstrap",
    createRateLimiter({ windowMs: 60_000, max: 90, keyPrefix: "bootstrap" })
  );
  app.use(
    "/sitemap.xml",
    createRateLimiter({ windowMs: 60_000, max: 20, keyPrefix: "sitemap" })
  );
  app.use(
    "/manus-storage",
    createRateLimiter({ windowMs: 60_000, max: 120, keyPrefix: "storage-proxy" })
  );
  app.use(
    "/api/oauth",
    createRateLimiter({ windowMs: 15 * 60_000, max: 30, keyPrefix: "oauth" })
  );
  app.use(
    "/api/admin/receipts",
    createRateLimiter({ windowMs: 60_000, max: 60, keyPrefix: "admin-receipts" })
  );

  // Cap tRPC batch size to prevent single-request amplification DoS
  app.use("/api/trpc", (req, res, next) => {
    const procedures = extractTrpcProcedures(req.path);
    if (procedures.length > 20) {
      res.status(400).json({
        error: { message: "Too many batched procedures in a single request", code: "BAD_REQUEST" },
      });
      return;
    }
    return next();
  });

  // Global API rate limiter (protects server against request floods & DoS)
  app.use(
    "/api/trpc",
    createRateLimiter({
      windowMs: 60_000,
      max: 180,
      keyPrefix: "api",
    })
  );

  // Stricter limiters for sensitive auth, coupon, AI & order endpoints
  // Uses procedure-aware weighted matching so tRPC `?batch=1` requests CANNOT bypass per-procedure limits!
  app.use(
    "/api/trpc",
    createProcedureRateLimiter(["auth.guestSession"], {
      windowMs: 15 * 60_000,
      max: 20,
      keyPrefix: "guest-session",
    })
  );
  app.use(
    "/api/trpc",
    createProcedureRateLimiter(["admin.verifyToken"], {
      windowMs: 15 * 60_000,
      max: 10,
      keyPrefix: "admin-auth",
      message: "تم حظر المحاولات مؤقتاً لحماية لوحة التحكم. حاول بعد 15 دقيقة.",
    })
  );
  app.use(
    "/api/trpc",
    createProcedureRateLimiter(["orders.create"], {
      windowMs: 60_000,
      max: 12,
      keyPrefix: "order-create",
    })
  );
  app.use(
    "/api/trpc",
    createProcedureRateLimiter(["orders.trackPublic"], {
      windowMs: 60_000,
      max: 20,
      keyPrefix: "order-track",
    })
  );
  app.use(
    "/api/trpc",
    createProcedureRateLimiter(["auth.customerLogin", "auth.customerRegister"], {
      windowMs: 15 * 60_000,
      max: 20,
      keyPrefix: "cust-auth",
      message: "محاولات تسجيل دخول كثيرة جداً. حاول مرة أخرى بعد 15 دقيقة.",
    })
  );
  app.use(
    "/api/trpc",
    createProcedureRateLimiter(["auth.requestPasswordReset", "auth.confirmPasswordReset"], {
      windowMs: 15 * 60_000,
      max: 5,
      keyPrefix: "cust-reset",
      message: "تم تجاوز الحد المسموح لاستعادة كلمة المرور. حاول بعد 15 دقيقة.",
    })
  );
  app.use(
    "/api/trpc",
    createProcedureRateLimiter(["coupons.validate"], {
      windowMs: 60_000,
      max: 25,
      keyPrefix: "coupon-check",
    })
  );
  app.use(
    "/api/trpc",
    createProcedureRateLimiter(["orders.uploadReceipt"], {
      windowMs: 10 * 60_000,
      max: 12,
      keyPrefix: "receipt-upload",
      message: "تم تجاوز الحد المؤقت لرفع إيصالات الدفع. حاول بعد قليل.",
    })
  );
  app.use(
    "/api/trpc",
    createProcedureRateLimiter(["newsletter.subscribe"], {
      windowMs: 15 * 60_000,
      max: 10,
      keyPrefix: "newsletter",
    })
  );
  app.use(
    "/api/trpc",
    createProcedureRateLimiter(["reviews.submit"], {
      windowMs: 15 * 60_000,
      max: 6,
      keyPrefix: "review-submit",
      message: "تم تجاوز عدد التقييمات المسموح به مؤقتاً. حاول لاحقاً.",
    })
  );
  app.use(
    "/api/trpc",
    createProcedureRateLimiter(
      [
        "admin.aiAnalyzeProduct",
        "admin.aiCommanderChat",
        "admin.aiGenerateCampaignPoster",
        "admin.aiCommanderExecute",
        "admin.aiCommanderRollback",
      ],
      {
        windowMs: 15 * 60_000,
        max: 45,
        keyPrefix: "admin-ai",
        message: "تم تجاوز الحد المؤقت لطلبات الذكاء الاصطناعي. حاول بعد قليل.",
      }
    )
  );
}
