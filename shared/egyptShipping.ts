export type ShippingZoneId = "cairo_giza" | "delta_canal" | "upper_redsea";

export type GovernorateOption = {
  name: string;
  zone: ShippingZoneId;
  eta: string;
};

export const EGYPT_GOVERNORATES: readonly GovernorateOption[] = [
  // Cairo & Giza (Zone 1)
  { name: "القاهرة", zone: "cairo_giza", eta: "24 - 48 ساعة" },
  { name: "الجيزة", zone: "cairo_giza", eta: "24 - 48 ساعة" },
  { name: "القليوبية", zone: "cairo_giza", eta: "24 - 48 ساعة" },

  // Alexandria, Delta & Canal (Zone 2)
  { name: "الإسكندرية", zone: "delta_canal", eta: "2 - 3 أيام" },
  { name: "الدقهلية", zone: "delta_canal", eta: "2 - 3 أيام" },
  { name: "الشرقية", zone: "delta_canal", eta: "2 - 3 أيام" },
  { name: "الغربية", zone: "delta_canal", eta: "2 - 3 أيام" },
  { name: "المنوفية", zone: "delta_canal", eta: "2 - 3 أيام" },
  { name: "البحيرة", zone: "delta_canal", eta: "2 - 3 أيام" },
  { name: "كفر الشيخ", zone: "delta_canal", eta: "2 - 3 أيام" },
  { name: "دمياط", zone: "delta_canal", eta: "2 - 3 أيام" },
  { name: "بورسعيد", zone: "delta_canal", eta: "2 - 3 أيام" },
  { name: "الإسماعيلية", zone: "delta_canal", eta: "2 - 3 أيام" },
  { name: "السويس", zone: "delta_canal", eta: "2 - 3 أيام" },

  // Upper Egypt, Red Sea & Sinai (Zone 3)
  { name: "الفيوم", zone: "upper_redsea", eta: "3 - 4 أيام" },
  { name: "بني سويف", zone: "upper_redsea", eta: "3 - 4 أيام" },
  { name: "المنيا", zone: "upper_redsea", eta: "3 - 4 أيام" },
  { name: "أسيوط", zone: "upper_redsea", eta: "3 - 5 أيام" },
  { name: "سوهاج", zone: "upper_redsea", eta: "3 - 5 أيام" },
  { name: "قنا", zone: "upper_redsea", eta: "3 - 5 أيام" },
  { name: "الأقصر", zone: "upper_redsea", eta: "3 - 5 أيام" },
  { name: "أسوان", zone: "upper_redsea", eta: "3 - 5 أيام" },
  { name: "البحر الأحمر", zone: "upper_redsea", eta: "3 - 5 أيام" },
  { name: "مطروح", zone: "upper_redsea", eta: "3 - 5 أيام" },
  { name: "الوادي الجديد", zone: "upper_redsea", eta: "4 - 6 أيام" },
  { name: "شمال سيناء", zone: "upper_redsea", eta: "4 - 6 أيام" },
  { name: "جنوب سيناء", zone: "upper_redsea", eta: "3 - 5 أيام" },
] as const;

export type ShippingZoneFees = {
  cairoGiza: number;
  deltaCanal: number;
  upperRedSea: number;
};

export function toAsciiDigits(input: string): string {
  return (input || "")
    .replace(/[\u0660-\u0669]/g, (ch) => String(ch.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (ch) => String(ch.charCodeAt(0) - 0x06f0));
}

/**
 * Normalizes Egyptian & international phone inputs (including Arabic-Indic digits ٠١٠...,
 * +20 / 0020 prefixes, spaces, dashes, and parentheses) into canonical digits (e.g. 01012345678).
 */
export function normalizeEgyptPhone(raw?: string | null): string {
  const ascii = toAsciiDigits(raw || "").trim();
  const digits = ascii.replace(/\D/g, "");
  if (!digits) return "";
  if (digits.startsWith("0020") && digits.length === 14) {
    return `0${digits.slice(4)}`;
  }
  if (digits.startsWith("20") && digits.length === 12) {
    return `0${digits.slice(2)}`;
  }
  if (/^1[0125]\d{8}$/.test(digits)) {
    return `0${digits}`;
  }
  return digits;
}

export function normalizeArabicCity(city: string): string {
  return toAsciiDigits(city || "")
    .trim()
    .toLowerCase()
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/\s+/g, " ");
}

const ZONE_BY_NORMALIZED_NAME = new Map<string, ShippingZoneId>(
  EGYPT_GOVERNORATES.map((g) => [normalizeArabicCity(g.name), g.zone])
);

export function resolveShippingZone(city?: string | null): ShippingZoneId {
  const norm = normalizeArabicCity(city || "");
  if (!norm) return "cairo_giza";

  const exact = ZONE_BY_NORMALIZED_NAME.get(norm);
  if (exact) return exact;

  // Match partial Arabic/English city names (check القناطر/شبرا/العبور BEFORE "قنا" to prevent substring collision)
  if (
    norm.includes("القاهره") ||
    norm.includes("الجيزه") ||
    norm.includes("القليوبيه") ||
    norm.includes("القناطر") ||
    norm.includes("شبرا") ||
    norm.includes("العبور") ||
    norm.includes("التجمع") ||
    norm.includes("المعادي") ||
    norm.includes("مدينه نصر") ||
    norm.includes("اكتوبر") ||
    norm.includes("الشيخ زايد") ||
    norm.includes("حلوان") ||
    norm.includes("cairo") ||
    norm.includes("giza") ||
    norm.includes("qalyub")
  ) {
    return "cairo_giza";
  }

  if (
    norm.includes("aswan") ||
    norm.includes("luxor") ||
    norm.includes("hurghada") ||
    norm.includes("red sea") ||
    norm.includes("sharm") ||
    norm.includes("sinai") ||
    norm.includes("assiut") ||
    norm.includes("asyut") ||
    norm.includes("sohag") ||
    norm.includes("qena") ||
    norm.includes("minya") ||
    norm.includes("fayoum") ||
    norm.includes("fayyum") ||
    norm.includes("beni suef") ||
    norm.includes("matrouh") ||
    norm.includes("marsa") ||
    norm.includes("new valley")
  ) {
    return "upper_redsea";
  }

  for (const gov of EGYPT_GOVERNORATES) {
    if (norm.includes(normalizeArabicCity(gov.name))) {
      return gov.zone;
    }
  }

  if (
    norm.includes("alex") ||
    norm.includes("mansoura") ||
    norm.includes("tanta") ||
    norm.includes("zagazig") ||
    norm.includes("ismailia") ||
    norm.includes("suez") ||
    norm.includes("port said") ||
    norm.includes("damietta") ||
    norm.includes("damanhour")
  ) {
    return "delta_canal";
  }
  return "delta_canal";
}

export function getShippingFeeForCity(
  city: string | null | undefined,
  fees: ShippingZoneFees
): number {
  const zone = resolveShippingZone(city);
  switch (zone) {
    case "cairo_giza":
      return Math.max(0, Math.round(fees.cairoGiza));
    case "delta_canal":
      return Math.max(0, Math.round(fees.deltaCanal));
    case "upper_redsea":
      return Math.max(0, Math.round(fees.upperRedSea));
  }
}

export function getGovernorateEta(city?: string | null): string {
  const norm = normalizeArabicCity(city || "");
  const match = EGYPT_GOVERNORATES.find((g) => norm.includes(normalizeArabicCity(g.name)));
  if (match) return match.eta;
  const zone = resolveShippingZone(city);
  if (zone === "cairo_giza") return "24 - 48 ساعة";
  if (zone === "delta_canal") return "2 - 3 أيام";
  return "3 - 5 أيام";
}
