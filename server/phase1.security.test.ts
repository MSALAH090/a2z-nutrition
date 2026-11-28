import { describe, expect, it } from "vitest";
import {
  detectImageMimeFromBytes,
  extractFlavorFromSize,
  getAvailablePackOptions,
  getFlavorStock,
  getMaxPackQuantity,
  getPackUnitPrice,
  getPackUnits,
  isSafeImageUrl,
  isSafeReceiptUrl,
  pickFirstInStockFlavor,
} from "@shared/packPricing";
import { normalizeEgyptPhone, resolveShippingZone } from "@shared/egyptShipping";
import {
  decryptSecret,
  encryptSecret,
  extractTrpcProcedures,
  hashPassword,
  verifyPassword,
} from "./_core/security";
import { parseHomeLayoutConfig } from "./db";

describe("Phase 1 Security & Pack Pricing", () => {
  it("computes pack multipliers, bundle discounts, and stock ceilings accurately", () => {
    expect(getPackUnits("عبوة واحدة")).toBe(1);
    expect(getPackUnits("عبوتين")).toBe(2);
    expect(getPackUnits("باك 3 عبوات")).toBe(3);

    expect(getPackUnitPrice("عبوة واحدة", 1000)).toBe(1000);
    expect(getPackUnitPrice("عبوتين", 1000)).toBe(1900); // 2 * 1000 * 0.95
    expect(getPackUnitPrice("باك 3 عبوات", 1000)).toBe(2700); // 3 * 1000 * 0.90

    expect(getMaxPackQuantity("باك 3 عبوات", 5)).toBe(1);
    expect(getMaxPackQuantity("باك 3 عبوات", 2)).toBe(0);
    expect(getMaxPackQuantity("عبوتين", 7)).toBe(3);
  });

  it("blocks unsafe XSS image URLs and accepts valid store image URLs", () => {
    expect(isSafeImageUrl("/uploads/protein.png")).toBe(true);
    expect(isSafeImageUrl("https://cdn.example.com/whey.webp")).toBe(true);
    expect(isSafeImageUrl("data:image/png;base64,iVBORw0KGgo=")).toBe(true);

    expect(isSafeImageUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeImageUrl("//evil.com/x.png")).toBe(false);
    expect(isSafeImageUrl("data:text/html;base64,PHNjcmlwdD4=")).toBe(false);
  });

  it("hashes and verifies customer passwords with scrypt in constant time", () => {
    const hash = hashPassword("StrongPass123!");
    expect(hash.startsWith("scrypt:v1:")).toBe(true);
    expect(hash).not.toContain("StrongPass123!");
    expect(verifyPassword("StrongPass123!", hash)).toBe(true);
    expect(verifyPassword("WrongPass123!", hash)).toBe(false);
  });

  it("encrypts sensitive API keys with AES-256-GCM and stays compatible with legacy plaintext", () => {
    const raw = "AIzaSyExampleSecretKey99999999";
    const encrypted = encryptSecret(raw);
    expect(encrypted.startsWith("enc:v1:")).toBe(true);
    expect(encrypted).not.toContain(raw);
    expect(decryptSecret(encrypted)).toBe(raw);
    // Legacy unencrypted DB values still read cleanly
    expect(decryptSecret(raw)).toBe(raw);
  });

  it("extracts all procedures from single and batched tRPC paths so rate limiters cannot be bypassed", () => {
    expect(extractTrpcProcedures("/admin.verifyToken")).toEqual(["admin.verifyToken"]);
    expect(extractTrpcProcedures("/auth.me,admin.verifyToken,orders.create?batch=1")).toEqual([
      "auth.me",
      "admin.verifyToken",
      "orders.create",
    ]);
  });

  it("disables multi-pack discounts when allowPackDiscount is false", () => {
    expect(getAvailablePackOptions(true).length).toBe(3);
    expect(getAvailablePackOptions(false).length).toBe(1);
    expect(getPackUnitPrice("باك 3 عبوات", 1000, false)).toBe(3000);
    expect(getPackUnitPrice("عبوتين", 1000, false)).toBe(2000);
  });

  it("restricts payment receipt URLs to local uploads or base64 images and validates image magic bytes", () => {
    expect(isSafeReceiptUrl("/uploads/receipt-123.png")).toBe(true);
    expect(isSafeReceiptUrl("data:image/jpeg;base64,/9j/4AAQSkZJRg==")).toBe(true);
    expect(isSafeReceiptUrl("https://evil-tracker.example.com/pixel.png")).toBe(false);

    // Valid PNG magic header: 89 50 4E 47 0D 0A 1A 0A 00 00 00 0D
    const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d]);
    expect(detectImageMimeFromBytes(pngBytes)).toBe("image/png");

    // Spoofed HTML/JS payload claiming to be an image
    const htmlSpoof = Buffer.from("<html><script>alert(1)</script></html>", "utf8");
    expect(detectImageMimeFromBytes(htmlSpoof)).toBeNull();
  });

  it("normalizes Arabic-Indic and +20 Egyptian phone numbers and resolves Qanater vs Qena accurately", () => {
    expect(normalizeEgyptPhone("٠١٠١٢٣٤٥٦٧٨")).toBe("01012345678");
    expect(normalizeEgyptPhone("+20 112 345 6789")).toBe("01123456789");
    expect(normalizeEgyptPhone("00201234567890")).toBe("01234567890");

    expect(resolveShippingZone("القناطر الخيرية")).toBe("cairo_giza");
    expect(resolveShippingZone("Alexandria")).toBe("delta_canal");
    expect(resolveShippingZone("قنا")).toBe("upper_redsea");
    expect(resolveShippingZone("Aswan")).toBe("upper_redsea");
  });

  it("extracts flavor from pack labels, checks per-flavor stock, picks first in-stock flavor, and allows private admin receipt URLs", () => {
    expect(extractFlavorFromSize("باك 3 عبوات • شوكولاتة")).toBe("شوكولاتة");
    expect(extractFlavorFromSize("عبوة واحدة")).toBeNull();

    const flavorStocks = { فانيليا: 0, شوكولاتة: 4, فراولة: 2 };
    expect(getFlavorStock(6, "فانيليا", flavorStocks)).toBe(0);
    expect(getFlavorStock(6, "شوكولاتة", flavorStocks)).toBe(4);
    expect(getFlavorStock(6, null, flavorStocks)).toBe(6);

    expect(pickFirstInStockFlavor(["فانيليا", "شوكولاتة", "فراولة"], flavorStocks)).toBe("شوكولاتة");
    expect(isSafeReceiptUrl("/api/admin/receipts/1732500000-abc123-receipt.jpg")).toBe(true);
    expect(isSafeReceiptUrl("/api/admin/receipts/../../etc/passwd")).toBe(false);
  });

  it("strips unsafe javascript:/open-redirect hrefs and XSS heroImageUrl from Home campaign config", () => {
    const hostile = parseHomeLayoutConfig(
      JSON.stringify({
        campaign: {
          enabled: true,
          theme: "black_friday",
          heroCtaHref: "javascript:alert(1)",
          heroImageUrl: "javascript:alert(2)",
        },
      })
    );
    expect(hostile.campaign?.heroCtaHref).toBeUndefined();
    expect(hostile.campaign?.heroImageUrl).toBeNull();

    const protoRelative = parseHomeLayoutConfig(
      JSON.stringify({
        campaign: {
          enabled: true,
          theme: "ramadan_gold",
          heroCtaHref: "//evil.example.com/phish",
          heroImageUrl: "/uploads/campaign-safe.jpg",
        },
      })
    );
    expect(protoRelative.campaign?.heroCtaHref).toBeUndefined();
    expect(protoRelative.campaign?.heroImageUrl).toBe("/uploads/campaign-safe.jpg");

    const safe = parseHomeLayoutConfig(
      JSON.stringify({
        campaign: {
          enabled: true,
          theme: "black_friday",
          heroCtaHref: "/store?promo=black",
          heroImageUrl: "/uploads/campaign-ok.jpg",
        },
      })
    );
    expect(safe.campaign?.heroCtaHref).toBe("/store?promo=black");
    expect(safe.campaign?.heroImageUrl).toBe("/uploads/campaign-ok.jpg");
  });
});
