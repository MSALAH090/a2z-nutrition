import type {
  MarketCompetitorQuote,
  MarketPriceRadarResult,
  MarketPricingTierRecommendation,
} from "@shared/aiCommanderTypes";
import { getGeminiApiKeyInfo } from "./aiProductStudio";

const SEARCH_GROUNDED_MODELS = [
  "gemini-2.5-flash",
  "gemini-3.5-flash-lite",
  "gemini-3.8-flash",
  "gemini-2.0-flash",
] as const;

function roundToEgyptStep(price: number): number {
  if (!Number.isFinite(price) || price <= 0) return 0;
  if (price >= 1000) return Math.round(price / 10) * 10;
  return Math.round(price / 5) * 5;
}

function cleanText(raw: unknown, maxLen = 160): string {
  return String(raw ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen);
}

function tryExtractJson(rawText: string): Record<string, any> | null {
  if (!rawText) return null;
  const fenced = rawText.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : rawText.trim();
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const parsed = JSON.parse(candidate.slice(start, end + 1));
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, any>;
    }
    return null;
  } catch {
    return null;
  }
}

export function sanitizeCompetitorQuotes(
  rawQuotes: unknown,
  groundedSources: Array<{ title: string; url: string }>
): MarketCompetitorQuote[] {
  if (!Array.isArray(rawQuotes)) return [];
  const seen = new Set<string>();
  const valid: MarketCompetitorQuote[] = [];

  for (const item of rawQuotes) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const storeName = cleanText(rec.storeName || rec.store || rec.seller, 80);
    const rawPrice = Number(rec.priceEgp ?? rec.price ?? 0);
    const priceEgp = Math.round(rawPrice);
    if (!storeName || !Number.isFinite(priceEgp) || priceEgp < 40 || priceEgp > 45000) {
      continue;
    }

    const dedupeKey = `${storeName.toLowerCase()}-${priceEgp}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    let url = cleanText(rec.url, 400) || null;
    if (url && !/^https?:\/\//i.test(url)) url = null;
    if (!url && groundedSources.length > 0) {
      const storeLower = storeName.toLowerCase();
      const matched = groundedSources.find(
        (s) =>
          s.title.toLowerCase().includes(storeLower) ||
          s.url.toLowerCase().includes(storeLower.replace(/\s+/g, ""))
      );
      if (matched) url = matched.url;
    }

    valid.push({
      storeName,
      priceEgp,
      productTitle: cleanText(rec.productTitle || rec.title || storeName, 140),
      url,
      note: cleanText(rec.note, 100) || null,
    });
  }

  return valid.sort((a, b) => a.priceEgp - b.priceEgp).slice(0, 12);
}

/**
 * Pure deterministic CPA-grade pricing strategist for Egyptian supplement retail.
 * Never recommends below costPrice (+ safe minimum floor), computes clean Egyptian
 * price endings, exact net profit & margin %, and position verdict.
 */
export function buildMarketPricingStrategy(params: {
  prices: number[];
  costPriceEgp?: number | null;
  currentPriceEgp?: number | null;
}): {
  minPriceEgp: number;
  maxPriceEgp: number;
  avgPriceEgp: number;
  medianPriceEgp: number;
  recommendations: MarketPricingTierRecommendation[];
  positionVerdictAr: string;
} {
  const sorted = params.prices
    .map((n) => Math.round(Number(n)))
    .filter((n) => Number.isFinite(n) && n >= 40 && n <= 45000)
    .sort((a, b) => a - b);

  const fallbackBase =
    params.currentPriceEgp && params.currentPriceEgp > 0
      ? Math.round(params.currentPriceEgp)
      : params.costPriceEgp && params.costPriceEgp > 0
        ? roundToEgyptStep(params.costPriceEgp * 1.35)
        : 1200;

  const minPriceEgp = sorted.length > 0 ? sorted[0] : roundToEgyptStep(fallbackBase * 0.9);
  const maxPriceEgp =
    sorted.length > 0 ? sorted[sorted.length - 1] : roundToEgyptStep(fallbackBase * 1.15);
  const avgPriceEgp =
    sorted.length > 0
      ? roundToEgyptStep(sorted.reduce((s, v) => s + v, 0) / sorted.length)
      : fallbackBase;
  const medianPriceEgp =
    sorted.length > 0
      ? roundToEgyptStep(
          sorted.length % 2 === 1
            ? sorted[Math.floor(sorted.length / 2)]
            : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2
        )
      : fallbackBase;

  const cost =
    typeof params.costPriceEgp === "number" &&
    Number.isFinite(params.costPriceEgp) &&
    params.costPriceEgp > 0
      ? Math.round(params.costPriceEgp)
      : null;

  // Hard profitability floor (at least 12% gross profit over wholesale cost if cost is known)
  const safeFloor = cost !== null ? roundToEgyptStep(cost * 1.14) : 0;

  // Tier 1: Competitive Penetration (undercuts market average slightly, near lower quartile)
  const rawCompetitive = roundToEgyptStep(
    minPriceEgp + (medianPriceEgp - minPriceEgp) * 0.35
  );
  const competitivePrice = Math.max(
    safeFloor,
    rawCompetitive > 0 ? rawCompetitive : roundToEgyptStep(avgPriceEgp * 0.94)
  );

  // Tier 2: Balanced Sweet Spot (near median/average with crisp psychological ending)
  const rawBalanced = roundToEgyptStep(
    Math.max(competitivePrice + 25, (avgPriceEgp + medianPriceEgp) / 2)
  );
  const balancedPrice = Math.max(
    cost !== null ? roundToEgyptStep(cost * 1.24) : 0,
    rawBalanced
  );

  // Tier 3: Luxury Anchor with Crossed-Out Compare-At Price (boosts perceived value & margin)
  const rawLuxury = roundToEgyptStep(
    Math.max(balancedPrice + 35, avgPriceEgp + (maxPriceEgp - avgPriceEgp) * 0.35)
  );
  const luxuryPrice = Math.max(
    cost !== null ? roundToEgyptStep(cost * 1.32) : 0,
    rawLuxury
  );
  const luxuryCompareAt = roundToEgyptStep(
    Math.max(maxPriceEgp, luxuryPrice * 1.14)
  );

  const calcMetrics = (sellPrice: number) => {
    if (cost === null) {
      return { netProfitEgp: null, marginPct: null };
    }
    const netProfitEgp = sellPrice - cost;
    const marginPct =
      sellPrice > 0 ? Math.round((netProfitEgp / sellPrice) * 100) : 0;
    return { netProfitEgp, marginPct };
  };

  const compMetrics = calcMetrics(competitivePrice);
  const balMetrics = calcMetrics(balancedPrice);
  const luxMetrics = calcMetrics(luxuryPrice);

  const recommendations: MarketPricingTierRecommendation[] = [
    {
      tier: "competitive",
      labelAr: "تنافسي (أسرع مبيعات)",
      priceEgp: competitivePrice,
      compareAtPriceEgp:
        avgPriceEgp > competitivePrice + 30 ? avgPriceEgp : null,
      ...compMetrics,
      rationaleAr:
        "أرخص من متوسط السوق المصري لجذب العملاء الجدد وتسريع دوران المخزون مع حماية هامش ربحك.",
    },
    {
      tier: "balanced",
      labelAr: "متوازن (الترشيح الأفضل ★)",
      priceEgp: balancedPrice,
      compareAtPriceEgp:
        maxPriceEgp > balancedPrice + 40 ? maxPriceEgp : null,
      ...balMetrics,
      rationaleAr:
        "أفضل نقطة توازن بين السعر التنافسي وصافي الربح العالي مقارنة بمتاجر المكملات في مصر.",
    },
    {
      tier: "luxury_anchor",
      labelAr: "فاخر مع عرض مشطوب",
      priceEgp: luxuryPrice,
      compareAtPriceEgp: luxuryCompareAt,
      ...luxMetrics,
      rationaleAr:
        "يعظّم صافي ربح العلبة مع إظهار سعر مشطوب يبرز قيمة العرض لهوية A2Z الفاخرة.",
    },
  ];

  // Position Verdict if store already has a selling price
  let positionVerdictAr = `نطاق السوق المصري الحالي بين ${minPriceEgp.toLocaleString("en-US")} و ${maxPriceEgp.toLocaleString("en-US")} ج.م (متوسط ${avgPriceEgp.toLocaleString("en-US")} ج.م).`;
  if (
    typeof params.currentPriceEgp === "number" &&
    Number.isFinite(params.currentPriceEgp) &&
    params.currentPriceEgp > 0
  ) {
    const cur = Math.round(params.currentPriceEgp);
    if (cur < minPriceEgp) {
      positionVerdictAr = `سعرك الحالي (${cur} ج.م) أقل من أرخص منافس في مصر (${minPriceEgp} ج.م) — عندك فرصة ممتازة لرفع السعر وزيادة ربحك فوراً!`;
    } else if (cur <= avgPriceEgp) {
      positionVerdictAr = `سعرك الحالي (${cur} ج.م) تنافسي جداً وأقل من أو يساوي متوسط السوق (${avgPriceEgp} ج.م).`;
    } else if (cur <= maxPriceEgp) {
      positionVerdictAr = `سعرك الحالي (${cur} ج.م) أعلى من متوسط السوق (${avgPriceEgp} ج.م) لكنه داخل النطاق الأعلى (${maxPriceEgp} ج.م).`;
    } else {
      positionVerdictAr = `تنبيه: سعرك الحالي (${cur} ج.م) أغلى من أعلى منافس في مصر (${maxPriceEgp} ج.م) — يُنصح بتخفيضه لزيادة المبيعات.`;
    }
  }

  return {
    minPriceEgp,
    maxPriceEgp,
    avgPriceEgp,
    medianPriceEgp,
    recommendations,
    positionVerdictAr,
  };
}

export async function researchEgyptMarketPrices(params: {
  productName: string;
  brand?: string | null;
  sizeOrServings?: string | null;
  currentPriceEgp?: number | null;
  costPriceEgp?: number | null;
}): Promise<MarketPriceRadarResult> {
  const productName = cleanText(params.productName, 140);
  if (!productName) {
    throw new Error("يرجى كتابة اسم المنتج للبحث عن أسعاره في السوق المصري");
  }

  const { apiKey } = await getGeminiApiKeyInfo();
  if (!apiKey) {
    throw new Error(
      "مفتاح Gemini API غير مُعدّ — أضفه من إعدادات الاستوديو الذكي أولاً لتفعيل رادار الأسعار الحي."
    );
  }

  const brand = cleanText(params.brand, 80) || null;
  const sizeOrServings = cleanText(params.sizeOrServings, 80) || null;
  const queryParts = [productName, brand, sizeOrServings].filter(Boolean);
  const query = queryParts.join(" ");

  const prompt = `أنت محلل تسعير متخصص في سوق المكملات الغذائية الرياضية في مصر (بالجنيه المصري EGP).
ابحث الآن على Google عن الأسعار الحقيقية الحالية في السوق المصري للمنتج التالي:
- المنتج: ${productName}
${brand ? `- البراند: ${brand}` : ""}
${sizeOrServings ? `- الحجم / عدد الجرعات: ${sizeOrServings}` : ""}

ركّز على متاجر المكملات الموثوقة في مصر مثل: Max Muscle Egypt، IFIT Egypt، Amazon Egypt، Noon Egypt، Dr Nutrition Egypt، Muscle Clinic، Proteinak، Gym Store Egypt، وأي متجر مصري يعرض سعر المنتج بالجنيه المصري (EGP).

القواعد الصارمة:
1. استخدم نتائج البحث الحقيقية فقط ولا تخترع روابط وهمية.
2. حوّل كل الأسعار إلى أرقام صحيحة بالجنيه المصري (EGP) وتأكد أنها لنفس الحجم/عدد السكوب قدر الإمكان.
3. أرجع الرد بصيغة JSON صالحة داخل بلوك \`\`\`json ... \`\`\` فقط بهذا الشكل الدقيق:
{
  "competitors": [
    {
      "storeName": "اسم المتجر في مصر",
      "priceEgp": 1250,
      "productTitle": "اسم المنتج والحجم كما يظهر بالمتجر",
      "url": "https://...",
      "note": "ملاحظة قصيرة إن وجدت مثل عرض خصم أو حجم مطابق"
    }
  ],
  "estimatedRange": {
    "minEgp": 1100,
    "maxEgp": 1450
  },
  "summaryAr": "ملخص مصري واضح ومباشر من سطرين عن حالة سعر المنتج في السوق المصري حالياً ونصيحة التسعير."
}`;

  let rawText = "";
  let modelUsed = "";
  let isLiveGrounded = false;
  let groundedSources: Array<{ title: string; url: string }> = [];
  let lastError: unknown = null;

  for (const model of SEARCH_GROUNDED_MODELS) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey,
        },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          tools: [{ google_search: {} }],
          generationConfig: {
            temperature: 0.2,
            maxOutputTokens: 2048,
          },
        }),
        signal: AbortSignal.timeout(24_000),
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => "");
        if (res.status === 401 || res.status === 403) {
          throw new Error("مفتاح Gemini API غير صالح أو منتهي الصلاحية.");
        }
        lastError = new Error(`Gemini Search (${res.status}): ${errText.slice(0, 180)}`);
        continue;
      }

      const json = (await res.json()) as any;
      const candidate = json?.candidates?.[0];
      const text =
        candidate?.content?.parts
          ?.filter((p: any) => !p?.thought && typeof p?.text === "string")
          .map((p: any) => p.text)
          .join("\n")
          .trim() || "";

      const chunks: any[] = candidate?.groundingMetadata?.groundingChunks ?? [];
      const extractedSources: Array<{ title: string; url: string }> = [];
      const seenUrls = new Set<string>();
      for (const ch of chunks) {
        const web = ch?.web;
        if (web?.uri && typeof web.uri === "string" && !seenUrls.has(web.uri)) {
          seenUrls.add(web.uri);
          extractedSources.push({
            title: cleanText(web.title || web.uri, 90),
            url: web.uri,
          });
        }
      }

      if (text) {
        rawText = text;
        modelUsed = model;
        groundedSources = extractedSources.slice(0, 8);
        isLiveGrounded =
          groundedSources.length > 0 ||
          Array.isArray(candidate?.groundingMetadata?.webSearchQueries);
        break;
      }
    } catch (err: any) {
      lastError = err;
      if (/غير صالح|API_KEY_INVALID/i.test(String(err?.message || ""))) {
        throw err;
      }
    }
  }

  // Fallback without search tool if google_search tool failed across all models
  if (!rawText) {
    for (const model of SEARCH_GROUNDED_MODELS) {
      try {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
        const res = await fetch(url, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": apiKey,
          },
          body: JSON.stringify({
            contents: [{ role: "user", parts: [{ text: prompt }] }],
            generationConfig: {
              temperature: 0.2,
              maxOutputTokens: 1536,
            },
          }),
          signal: AbortSignal.timeout(15_000),
        });
        if (!res.ok) continue;
        const json = (await res.json()) as any;
        const text =
          json?.candidates?.[0]?.content?.parts
            ?.filter((p: any) => !p?.thought && typeof p?.text === "string")
            .map((p: any) => p.text)
            .join("\n")
            .trim() || "";
        if (text) {
          rawText = text;
          modelUsed = model;
          isLiveGrounded = false;
          break;
        }
      } catch (err) {
        lastError = err;
      }
    }
  }

  if (!rawText) {
    throw new Error(
      (lastError as Error)?.message ||
        "تعذر إجراء بحث أسعار السوق المصري حالياً — جرب مرة أخرى."
    );
  }

  const parsed = tryExtractJson(rawText);
  const competitors = sanitizeCompetitorQuotes(
    parsed?.competitors,
    groundedSources
  );

  const collectedPrices: number[] = competitors.map((c) => c.priceEgp);
  if (collectedPrices.length === 0 && parsed?.estimatedRange) {
    const estMin = Math.round(Number(parsed.estimatedRange.minEgp || 0));
    const estMax = Math.round(Number(parsed.estimatedRange.maxEgp || 0));
    if (estMin >= 40 && estMin <= 45000) collectedPrices.push(estMin);
    if (estMax >= 40 && estMax <= 45000) collectedPrices.push(estMax);
  }

  const strategy = buildMarketPricingStrategy({
    prices: collectedPrices,
    costPriceEgp: params.costPriceEgp,
    currentPriceEgp: params.currentPriceEgp,
  });

  const summaryAr =
    cleanText(parsed?.summaryAr, 420) ||
    `${strategy.positionVerdictAr} الترشيح المتوازن لمتجر A2Z هو ${strategy.recommendations[1]?.priceEgp.toLocaleString("en-US")} ج.م.`;

  return {
    query,
    productName,
    brand,
    sizeOrServings,
    currentPriceEgp: params.currentPriceEgp ?? null,
    costPriceEgp: params.costPriceEgp ?? null,
    ...strategy,
    competitors,
    groundedSources,
    summaryAr,
    isLiveGrounded,
    modelUsed: modelUsed || "gemini",
    searchedAt: new Date().toISOString(),
  };
}
