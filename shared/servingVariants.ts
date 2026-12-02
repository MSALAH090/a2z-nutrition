export interface ServingComparableProduct {
  id: number;
  name: string;
  brand: string;
  slug: string;
  category: string;
  price: number;
  compareAtPrice?: number | null;
  colorway?: string | null;
  nutritionFacts?: string | null;
  stock?: number;
}

export interface ServingVariantOption<T extends ServingComparableProduct = ServingComparableProduct> {
  product: T;
  servingsCount: number;
  servingsLabel: string;
}

const GEAR_CATEGORY_RE = /إكسسوارات|gear|accessories/i;

/**
 * Extracts numeric servings count from a supplement product's nutritionFacts, colorway, or name.
 * Returns null for gym accessories or products with no detectable serving count.
 */
export function extractServingsCount(product: {
  category?: string | null;
  nutritionFacts?: string | null;
  colorway?: string | null;
  name?: string | null;
}): number | null {
  const cat = (product.category || "").trim();
  if (GEAR_CATEGORY_RE.test(cat)) return null;

  const sources = [product.nutritionFacts, product.colorway, product.name].filter(
    (s): s is string => typeof s === "string" && s.trim().length > 0
  );

  for (const raw of sources) {
    const text = raw.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));
    const labeled = text.match(/(?:عدد\s*الحصص|الحصص|السيرفات|السرفات)\s*[:：\-]?\s*(\d{1,4})/i);
    if (labeled?.[1]) {
      const n = Number(labeled[1]);
      if (n > 0 && n <= 1000) return n;
    }
    const unitMatch = text.match(
      /(\d{1,4})\s*(?:حصة|حصص|سيرف(?:ينج|نج)?|سرف(?:ات)?|سكوب|servings?|srv\b|scoops?)/i
    );
    if (unitMatch?.[1]) {
      const n = Number(unitMatch[1]);
      if (n > 0 && n <= 1000) return n;
    }
  }

  for (const raw of sources) {
    const text = raw.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));
    const pillMatch = text.match(
      /(\d{1,4})\s*(?:قرصاً?|أقراص|كبسولة|كبسولات|tablets?|veg\s*capsules?|capsules?|softgels?|caps\b|tabs\b)/i
    );
    if (pillMatch?.[1]) {
      const n = Number(pillMatch[1]);
      if (n > 0 && n <= 1000) return n;
    }
  }

  return null;
}

export function extractServingsLabel(product: {
  category?: string | null;
  nutritionFacts?: string | null;
  colorway?: string | null;
  name?: string | null;
}): string | null {
  const count = extractServingsCount(product);
  return count !== null ? `${count} سيرف` : null;
}

function normalizeBrandKey(brand: string): string {
  return (brand || "")
    .toLowerCase()
    .replace(/[^a-z0-9\u0600-\u06ff]+/g, "")
    .trim();
}

const NEUTRAL_FILLER_TOKENS = new Set([
  "100",
  "pure",
  "unflavored",
  "unflavoured",
  "original",
  "powder",
  "micronized",
  "new",
  "edition",
  "series",
  "pro",
  "the",
  "and",
  "with",
  "بدون",
  "نكهة",
  "نقي",
  "اصلي",
  "أصلي",
]);

function extractProductFamilyTokens(name: string, brand: string): string[] {
  let text = (name || "")
    .toLowerCase()
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .replace(/micronised/g, "micronized")
    .replace(/unflavoured/g, "unflavored")
    // Strip net weight / dosage / serving-count units
    .replace(
      /\b\d+(?:\.\d+)?\s*(?:kg|kilo|g|gm|gram|grams|mg|mcg|iu|ml|l|oz|lb|lbs|servings?|srv|scoops?|tablets?|capsules?|softgels?|caps|tabs|جم|كجم|مجم|ملغ|ملجم|حصة|سيرف)\b/gi,
      " "
    )
    .replace(/\b\d+(?:\.\d+)?%/g, " ");

  // Remove brand words (both spaced and concatenated)
  const brandWords = (brand || "")
    .toLowerCase()
    .split(/[^a-z0-9\u0600-\u06ff]+/)
    .filter((w) => w.length >= 2);
  const brandJoined = normalizeBrandKey(brand);

  const rawTokens = text
    .split(/[^a-z0-9\u0600-\u06ff]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);

  const filtered = rawTokens.filter((tok) => {
    if (/^\d+$/.test(tok)) return false;
    if (NEUTRAL_FILLER_TOKENS.has(tok)) return false;
    if (brandJoined && tok === brandJoined) return false;
    if (brandWords.includes(tok)) return false;
    return true;
  });

  return Array.from(new Set(filtered)).sort();
}

function areSameProductFamily(a: ServingComparableProduct, b: ServingComparableProduct): boolean {
  if ((a.category || "").trim() !== (b.category || "").trim()) return false;
  const brandA = normalizeBrandKey(a.brand);
  const brandB = normalizeBrandKey(b.brand);
  if (!brandA || brandA !== brandB) return false;

  const tokensA = extractProductFamilyTokens(a.name, a.brand);
  const tokensB = extractProductFamilyTokens(b.name, b.brand);

  if (tokensA.length === 0 || tokensB.length === 0) {
    // Both names were just brand + weight/size inside the same category
    return tokensA.length === 0 && tokensB.length === 0;
  }

  if (tokensA.join("|") === tokensB.join("|")) return true;

  // Allow subset match only when both share the same distinctive formula keywords
  // (e.g. "creatine monohydrate" vs "creatine") while blocking Isolate vs Whey or Casein vs Whey
  const distinctiveFormulaTerms = [
    "isolate",
    "hydrolyzed",
    "casein",
    "gainer",
    "mass",
    "hcl",
    "monohydrate",
    "citrulline",
    "bcaa",
    "eaa",
    "glutamine",
    "all",
    "sleep",
    "mirror",
  ];
  for (const term of distinctiveFormulaTerms) {
    const inA = tokensA.includes(term);
    const inB = tokensB.includes(term);
    if (inA !== inB) return false;
  }

  const setB = new Set(tokensB);
  const overlap = tokensA.filter((t) => setB.has(t)).length;
  const maxLen = Math.max(tokensA.length, tokensB.length);
  return overlap >= 1 && overlap / maxLen >= 0.75;
}

/**
 * Finds all available serving-count variants of the same product across the catalog,
 * sorted ascending by serving count. Returns empty array if the product has only 1 serving option.
 */
export function findServingVariants<T extends ServingComparableProduct>(
  product: T,
  allProducts?: readonly T[] | null
): ServingVariantOption<T>[] {
  if (!allProducts || allProducts.length < 2) return [];
  const currentServings = extractServingsCount(product);
  if (currentServings === null) return [];

  const byServings = new Map<number, T>();
  byServings.set(currentServings, product);

  for (const candidate of allProducts) {
    if (!candidate || candidate.id === product.id) continue;
    if (!areSameProductFamily(product, candidate)) continue;
    const candServings = extractServingsCount(candidate);
    if (candServings === null) continue;
    if (candServings === currentServings) continue;

    const existing = byServings.get(candServings);
    if (!existing) {
      byServings.set(candServings, candidate);
    } else {
      // Prefer in-stock and newer product if duplicate exists for the same serving count
      const existingStock = typeof existing.stock === "number" ? existing.stock : 10;
      const candStock = typeof candidate.stock === "number" ? candidate.stock : 10;
      if ((candStock > 0 && existingStock <= 0) || (candStock > 0 === existingStock > 0 && candidate.id > existing.id)) {
        byServings.set(candServings, candidate);
      }
    }
  }

  if (byServings.size < 2) return [];

  return Array.from(byServings.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([servingsCount, prod]) => ({
      product: prod,
      servingsCount,
      servingsLabel: `${servingsCount} سيرف`,
    }));
}
