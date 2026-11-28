export type PackOption = {
  label: string;
  unitsPerPack: number;
  discountPercent: number;
  badge?: string;
};

export const PACK_OPTIONS: readonly PackOption[] = [
  { label: "عبوة واحدة", unitsPerPack: 1, discountPercent: 0 },
  { label: "عبوتين", unitsPerPack: 2, discountPercent: 5, badge: "وفّر 5%" },
  { label: "باك 3 عبوات", unitsPerPack: 3, discountPercent: 10, badge: "وفّر 10%" },
] as const;

export function getPackSpec(size?: string | null): PackOption {
  const normalized = (size || "").trim();
  const baseLabel = normalized.split("•")[0]?.trim() || normalized;
  const exact = PACK_OPTIONS.find((opt) => opt.label === baseLabel || opt.label === normalized);
  if (exact) return exact;
  const prefixMatch = PACK_OPTIONS.find((opt) => normalized.startsWith(opt.label));
  if (prefixMatch) return prefixMatch;
  return PACK_OPTIONS[0];
}

export function formatPackWithFlavor(packLabel: string, flavor?: string | null): string {
  const cleanPack = (packLabel || PACK_OPTIONS[0].label).trim();
  const cleanFlavor = (flavor || "").trim();
  if (!cleanFlavor) return cleanPack;
  return `${cleanPack} • ${cleanFlavor}`;
}

export function extractFlavorFromSize(size?: string | null): string | null {
  const normalized = (size || "").trim();
  const sepIdx = normalized.indexOf("•");
  if (sepIdx === -1) return null;
  const flavor = normalized.slice(sepIdx + 1).trim();
  return flavor.length > 0 ? flavor : null;
}

export function getFlavorStock(
  totalStock: number,
  flavor?: string | null,
  flavorStocks?: Record<string, number> | null
): number {
  const safeTotal = Math.max(0, Math.floor(Number.isFinite(totalStock) ? totalStock : 0));
  if (!flavor || !flavorStocks || typeof flavorStocks !== "object") return safeTotal;
  const keys = Object.keys(flavorStocks);
  if (keys.length === 0) return safeTotal;
  const cleanFlavor = flavor.trim();
  if (cleanFlavor in flavorStocks) {
    const val = flavorStocks[cleanFlavor];
    return Math.max(0, Math.floor(Number.isFinite(val) ? val : 0));
  }
  return safeTotal;
}

export function pickFirstInStockFlavor(
  flavors?: string[] | null,
  flavorStocks?: Record<string, number> | null
): string | undefined {
  if (!Array.isArray(flavors) || flavors.length === 0) return undefined;
  if (flavorStocks && Object.keys(flavorStocks).length > 0) {
    const inStock = flavors.find((f) => {
      const val = flavorStocks[f];
      return typeof val === "number" ? val > 0 : true;
    });
    if (inStock) return inStock;
  }
  return flavors[0];
}

export function getPackUnits(size?: string | null): number {
  return getPackSpec(size).unitsPerPack;
}

export function getAvailablePackOptions(allowPackDiscount: boolean = true): readonly PackOption[] {
  if (!allowPackDiscount) {
    return [PACK_OPTIONS[0]];
  }
  return PACK_OPTIONS;
}

export function getPackUnitPrice(
  size: string | null | undefined,
  singleUnitPrice: number,
  allowPackDiscount: boolean = true
): number {
  const safePrice = Number.isFinite(singleUnitPrice) ? Math.max(0, singleUnitPrice) : 0;
  const spec = getPackSpec(size);
  if (spec.unitsPerPack <= 1) return Math.round(safePrice);
  const rawTotal = safePrice * spec.unitsPerPack;
  if (!allowPackDiscount) return Math.round(rawTotal);
  return Math.round(rawTotal * (1 - spec.discountPercent / 100));
}

export function getMaxPackQuantity(
  size: string | null | undefined,
  availableStock: number,
  hardCap: number = 10
): number {
  const units = getPackUnits(size);
  const safeStock = Math.max(0, Math.floor(Number.isFinite(availableStock) ? availableStock : 0));
  return Math.max(0, Math.min(hardCap, Math.floor(safeStock / units)));
}

/**
 * Validates product image URLs to block XSS/script schemes (e.g. javascript:, data:text/html).
 */
export function isSafeImageUrl(url: string): boolean {
  const trimmed = (url || "").trim();
  if (!trimmed || trimmed.length > 2_500_000) return false;
  if (/[\u0000-\u001f\u007f]/.test(trimmed)) return false;
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) return true;
  if (/^https?:\/\/[^\s]+$/i.test(trimmed)) return true;
  if (/^data:image\/(jpeg|jpg|png|webp|gif);base64,[a-zA-Z0-9+/=]+$/i.test(trimmed)) return true;
  return false;
}

/**
 * Strictly validates payment receipt URLs so attackers cannot inject external tracking pixels
 * or phishing links into the Admin Orders view. Only store-hosted paths or bounded data images allowed.
 */
export function isSafeReceiptUrl(url: string): boolean {
  const trimmed = (url || "").trim();
  if (!trimmed || trimmed.length > 1_800_000) return false;
  if (/[\u0000-\u001f\u007f]/.test(trimmed)) return false;
  if (
    (trimmed.startsWith("/uploads/") ||
      trimmed.startsWith("/api/admin/receipts/") ||
      trimmed.startsWith("/manus-storage/")) &&
    !trimmed.includes("..") &&
    !trimmed.includes("\\")
  ) {
    return true;
  }
  if (/^data:image\/(jpeg|jpg|png|webp);base64,[a-zA-Z0-9+/=]+$/i.test(trimmed)) return true;
  return false;
}

/**
 * Inspects actual binary file signature (magic bytes) to prevent MIME spoofing / polyglot uploads.
 * Returns the detected canonical MIME type, or null if not a valid image buffer.
 */
export function detectImageMimeFromBytes(buf: Uint8Array): string | null {
  if (!buf || buf.length < 12) return null;
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return "image/jpeg";
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return "image/png";
  }
  // GIF: GIF87a / GIF89a
  if (
    buf[0] === 0x47 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x38 &&
    (buf[4] === 0x37 || buf[4] === 0x39) &&
    buf[5] === 0x61
  ) {
    return "image/gif";
  }
  // WebP: RIFF .... WEBP
  if (
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50
  ) {
    return "image/webp";
  }
  return null;
}
