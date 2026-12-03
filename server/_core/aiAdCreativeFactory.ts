import type {
  AiAdCopyPack,
  AiAdPackageResult,
  AiAdPlatformPreset,
  AiAdVisualStyle,
  AiDesignAspectRatio,
} from "@shared/aiCommanderTypes";
import { getAdminProductsWithInventory } from "../db";
import { generateOrEditAiImage, type InlineImageInput } from "./aiImageDesigner";
import { getGeminiApiKeyInfo } from "./aiProductStudio";

export const AD_PLATFORM_CONFIG: Record<
  AiAdPlatformPreset,
  {
    aspectRatio: AiDesignAspectRatio;
    labelAr: string;
    compositionGuide: string;
  }
> = {
  ig_post_1_1: {
    aspectRatio: "1:1",
    labelAr: "بوست إنستغرام / فيسبوك (1:1)",
    compositionGuide:
      "Balanced square 1:1 paid-social hero composition: product tub(s) prominently centered on a glowing pedestal in the lower-center two-thirds, dramatic headline & offer badge cleanly arranged in the upper third with generous breathing room.",
  },
  ig_fb_feed_4_5: {
    aspectRatio: "4:5",
    labelAr: "فييد الأكثر مبيعاً (4:5)",
    compositionGuide:
      "High-converting vertical 4:5 Instagram/Facebook feed ad: monumental studio pedestal staging with bold negative space at the top for headline and crisp price/discount badge, product tub(s) crisp and hero-scaled in center-bottom.",
  },
  story_reel_9_16: {
    aspectRatio: "9:16",
    labelAr: "ستوري / ريلز / تيك توك (9:16)",
    compositionGuide:
      "Full-bleed vertical 9:16 Instagram Story / TikTok cover: leave safe top 15% and bottom 20% unobstructed for social UI overlays, center the product tub(s) dramatically in the middle focal zone with electric energy aura.",
  },
  hero_banner_16_9: {
    aspectRatio: "16:9",
    labelAr: "بانر واجهة / إعلان عريض (16:9)",
    compositionGuide:
      "Cinematic widescreen 16:9 flagship banner: place product tub(s) dynamically on the left/center pedestal with rich dark editorial space on the right for clean Arabic RTL headline and offer badge.",
  },
};

export const AD_STYLE_CONFIG: Record<
  AiAdVisualStyle,
  {
    labelAr: string;
    artDirection: string;
  }
> = {
  obsidian_gold_anubis: {
    labelAr: "أوبسيديان وذهب ملكي (هوية A2Z)",
    artDirection:
      "A2Z Elite Luxury Flagship DNA: futuristic dark obsidian temple chamber (#07090d), illuminated circular 24K brushed gold holographic pedestal, regal golden lightning sparks and subtle violet ambient depth rim-lighting, razor-sharp commercial product photography reflections.",
  },
  cyber_blue_lightning: {
    labelAr: "البرق الأزرق السيبراني (طاقة وكرياتين)",
    artDirection:
      "High-voltage A2Z Cyber-Blue DNA: dark shattered volcanic rocks charged with crackling electric cobalt-blue lightning arcs, swirling cold cryogenic mist, glowing molecular energy spheres, dramatic cool sapphire rim-lighting on the product tub(s).",
  },
  volcanic_mass_ember: {
    labelAr: "البركان الناري (ضخامة وماس جينر)",
    artDirection:
      "Monumental A2Z Volcanic Mass DNA: massive dark obsidian tectonic stone cracked with molten amber-orange magma veins, rising fiery golden embers and volcanic studio smoke, ultra-powerful heavy-weight physique energy illuminating the product tub(s).",
  },
  basalt_luxury_wall: {
    labelAr: "الجدار البازلتي المعماري (فخامة نظيفة)",
    artDirection:
      "Architectural A2Z Basalt Boutique DNA: sculpted matte black basalt rock alcove with warm 24K gold spotlight beam directly overhead, soft atmospheric haze, hyper-clean minimalist luxury storefront staging with crisp contact shadows.",
  },
};

export function buildAdCreativePrompt(params: {
  products: Array<{ name: string; brand: string; price: number; colorway?: string | null }>;
  platformPreset: AiAdPlatformPreset;
  visualStyle: AiAdVisualStyle;
  offerHeadline?: string;
  priceBadgeText?: string;
  couponCode?: string;
  extraPrompt?: string;
}): string {
  const plat = AD_PLATFORM_CONFIG[params.platformPreset];
  const style = AD_STYLE_CONFIG[params.visualStyle];

  const productList = params.products
    .map(
      (p) =>
        `${p.name} (${p.brand}${p.colorway ? ` — ${p.colorway}` : ""}, ${p.price} EGP)`
    )
    .join(" + ");

  const lines: string[] = [
    `A2Z NUTRITION — READY-TO-PUBLISH PAID SOCIAL AD (${plat.aspectRatio}).`,
    `VISUAL ART DIRECTION (MATCH THE APP'S SIGNATURE LUXURY AESTHETIC): ${style.artDirection}`,
    `COMPOSITION & LAYOUT: ${plat.compositionGuide}`,
    params.products.length > 0
      ? `FEATURED REAL STORE PRODUCT(S): ${productList}. Place the EXACT attached reference product container(s) prominently on the hero pedestal/stage with 100% faithful label text, colors, and lid proportions, physically grounded with reflections and dramatic rim light.`
      : "Create a dramatic luxury sports nutrition flagship advertisement for A2Z Nutrition.",
    `BRAND SIGNATURE: Include a subtle, classy metallic gold "A2Z ELITE" monogram mark in one corner — sleek and unobtrusive.`,
  ];

  if (params.offerHeadline?.trim()) {
    lines.push(
      `HEADLINE TEXT (CRISP, HIGH-CONTRAST, PROPERLY CONNECTED ARABIC/ENGLISH): "${params.offerHeadline.trim()}"`
    );
  }
  if (params.priceBadgeText?.trim()) {
    lines.push(
      `LUXURY METALLIC PRICE / OFFER BADGE: "${params.priceBadgeText.trim()}"`
    );
  }
  if (params.couponCode?.trim()) {
    lines.push(
      `MINIMALIST COUPON PILL: "CODE: ${params.couponCode.trim().toUpperCase()}"`
    );
  }
  if (params.extraPrompt?.trim()) {
    lines.push(`OWNER'S EXTRA DIRECTION: ${params.extraPrompt.trim()}`);
  }

  return lines.join("\n\n");
}

export function buildLocalFallbackAdCopy(params: {
  products: Array<{ name: string; brand: string; price: number; category?: string }>;
  offerHeadline?: string;
  priceBadgeText?: string;
  couponCode?: string;
}): AiAdCopyPack {
  const mainTitle =
    params.products.map((p) => p.name).join(" + ") || "مكملات A2Z الأصلية";
  const totalPrice = params.products.reduce((s, p) => s + (p.price || 0), 0);
  const priceLine =
    params.priceBadgeText?.trim() ||
    (totalPrice > 0 ? `بسعر ${totalPrice.toLocaleString("en-US")} ج.م فقط` : "بأقوى سعر في مصر");
  const couponLine = params.couponCode?.trim()
    ? `استخدم كود الخصم ${params.couponCode.trim().toUpperCase()} عند الطلب!`
    : "شحن سريع لجميع محافظات مصر والدفع عند الاستلام أو إنستاباي.";

  return {
    shortCaptionAr: `🔥 ${params.offerHeadline?.trim() || mainTitle}\nأصلي ومعتمد 100% من A2Z ELITE — ${priceLine} 💪\n${couponLine}\nاطلب دلوقتي من الرابط في البايو أو ابعتلنا رسالة 📩`,
    longSalesCaptionAr: `⚡ جاهز تنقل تمرينك لمستوى تاني؟\n\n${params.offerHeadline?.trim() || `عرض A2Z الحصري على ${mainTitle}`}\n\n✅ أصلي ومستورد 100% بضمان A2Z Nutrition\n✅ ${priceLine}\n✅ ${couponLine}\n✅ توصيل سريع للقاهرة والجيزة وكل محافظات مصر\n\n👇 الكمية محدودة — احجز علبتك الآن قبل نفاد المخزون!`,
    reelScript15sAr: `🎬 [0-3 ثواني — Hook]: "لو بتدور على ${mainTitle} أصلي 100% وبأقوى سعر في مصر.. استنى هنا!"\n🎬 [3-10 ثواني — العرض]: لقطة سريعة للعلبة مع إضاءة ذهبية + عرض ${priceLine}.\n🎬 [10-15 ثانية — CTA]: "${couponLine} — دوس على الرابط في البايو واطلب دلوقتي من A2Z!"`,
    targetAudienceEgyptAr:
      "مصر (القاهرة، الجيزة، الإسكندرية، المنصورة، طنطا) • العمر 18–38 سنة • اهتمامات: Bodybuilding، Gym، Fitness، Sports Supplements، Gold's Gym، Optimum Nutrition.",
    hashtags: [
      "#A2Z_Nutrition",
      "#مكملات_غذائية",
      "#جيم_مصر",
      "#كمال_اجسام",
      "#مكملات_اصلية",
      "#فيتنس_مصر",
    ],
    ctaAr: "اطلب الآن — شحن سريع لكل مصر",
  };
}

async function generateAdCopyPack(params: {
  products: Array<{
    name: string;
    brand: string;
    price: number;
    category?: string;
    description?: string;
  }>;
  offerHeadline?: string;
  priceBadgeText?: string;
  couponCode?: string;
  extraPrompt?: string;
}): Promise<AiAdCopyPack> {
  const fallback = buildLocalFallbackAdCopy(params);
  const { apiKey } = await getGeminiApiKeyInfo();
  if (!apiKey) return fallback;

  const productBrief = params.products
    .map(
      (p) =>
        `- ${p.name} (${p.brand} | ${p.category || "مكمل"} | ${p.price} ج.م)`
    )
    .join("\n");

  const prompt = `أنت مدير تسويق وإعلانات محترف (Media Buyer & Copywriter) لمتجر مكملات غذائية فاخر في مصر اسمه "A2Z Nutrition".
اكتب حزمة نصوص إعلانية جاهزة للنشر باللهجة المصرية الراقية القوية للمنتج/العرض التالي:
${productBrief || "- عرض مكملات A2Z"}
${params.offerHeadline ? `- عنوان العرض: ${params.offerHeadline}` : ""}
${params.priceBadgeText ? `- شارة السعر/الخصم: ${params.priceBadgeText}` : ""}
${params.couponCode ? `- كود الخصم: ${params.couponCode.toUpperCase()}` : ""}
${params.extraPrompt ? `- ملاحظات إضافية: ${params.extraPrompt}` : ""}

أرجع JSON صالح فقط بهذه المفاتيح بالضبط:
{
  "shortCaptionAr": "كابشن قصير جذاب من 3 سطور لإنستغرام وفيسبوك",
  "longSalesCaptionAr": "كابشن بيعي متكامل بنقاط فوائد وعنصر إلحاح ودعوة للشراء",
  "reelScript15sAr": "سكريبت ريلز/تيك توك 15 ثانية مقسم [0-3 ثواني Hook] و[3-10 ثواني القيمة] و[10-15 ثانية CTA]",
  "targetAudienceEgyptAr": "اقتراح دقيق للاستهداف على ميتا وتيك توك في مصر (مدن، أعمار، اهتمامات)",
  "hashtags": ["#A2Z_Nutrition", "#مكملات_غذائية", "..."],
  "ctaAr": "جملة زر الدعوة للشراء (CTA)"
}`;

  const copyModels = ["gemini-2.5-flash", "gemini-3.5-flash-lite", "gemini-2.0-flash"];
  for (const model of copyModels) {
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
            responseMimeType: "application/json",
            temperature: 0.65,
            maxOutputTokens: 1200,
          },
        }),
        signal: AbortSignal.timeout(14_000),
      });
      if (!res.ok) continue;
      const json = (await res.json()) as any;
      const text =
        json?.candidates?.[0]?.content?.parts
          ?.filter((p: any) => !p?.thought && typeof p?.text === "string")
          .map((p: any) => p.text)
          .join("\n")
          .trim() || "";
      if (!text) continue;
      const cleaned = text.replace(/^```(?:json)?\s*/i, "").replace(/```$/i, "").trim();
      const parsed = JSON.parse(cleaned);
      if (parsed && typeof parsed.shortCaptionAr === "string") {
        return {
          shortCaptionAr: String(parsed.shortCaptionAr).trim() || fallback.shortCaptionAr,
          longSalesCaptionAr:
            String(parsed.longSalesCaptionAr || "").trim() || fallback.longSalesCaptionAr,
          reelScript15sAr:
            String(parsed.reelScript15sAr || "").trim() || fallback.reelScript15sAr,
          targetAudienceEgyptAr:
            String(parsed.targetAudienceEgyptAr || "").trim() || fallback.targetAudienceEgyptAr,
          hashtags: Array.isArray(parsed.hashtags) && parsed.hashtags.length > 0
            ? parsed.hashtags.map((h: unknown) => String(h).trim()).filter(Boolean).slice(0, 10)
            : fallback.hashtags,
          ctaAr: String(parsed.ctaAr || "").trim() || fallback.ctaAr,
        };
      }
    } catch {
      // try next model
    }
  }

  return fallback;
}

export async function generateReadyAdPackage(input: {
  productIds: number[];
  platformPreset: AiAdPlatformPreset;
  visualStyle: AiAdVisualStyle;
  offerHeadline?: string;
  priceBadgeText?: string;
  couponCode?: string;
  extraPrompt?: string;
  styleReference?: InlineImageInput | null;
}): Promise<AiAdPackageResult> {
  const allProducts = await getAdminProductsWithInventory();
  const selectedProducts = input.productIds
    .slice(0, 3)
    .map((id) => allProducts.find((p) => p.id === id))
    .filter((p): p is NonNullable<typeof p> => Boolean(p));

  const plat = AD_PLATFORM_CONFIG[input.platformPreset];
  const adPrompt = buildAdCreativePrompt({
    products: selectedProducts,
    platformPreset: input.platformPreset,
    visualStyle: input.visualStyle,
    offerHeadline: input.offerHeadline,
    priceBadgeText: input.priceBadgeText,
    couponCode: input.couponCode,
    extraPrompt: input.extraPrompt,
  });

  // Generate 8K A2Z-style image AND full Egyptian Arabic Ad Copy Pack in parallel!
  const [imageRes, copyPack] = await Promise.all([
    generateOrEditAiImage({
      mode: "generate",
      prompt: adPrompt,
      aspectRatio: plat.aspectRatio,
      imageSize: "1K",
      headline: input.offerHeadline,
      discountBadge: input.priceBadgeText,
      couponCode: input.couponCode,
      productIds: selectedProducts.map((p) => p.id),
      styleReference: input.styleReference ?? null,
    }),
    generateAdCopyPack({
      products: selectedProducts,
      offerHeadline: input.offerHeadline,
      priceBadgeText: input.priceBadgeText,
      couponCode: input.couponCode,
      extraPrompt: input.extraPrompt,
    }),
  ]);

  if (!imageRes.ok) {
    throw new Error(imageRes.reason || "تعذر توليد صورة الإعلان حالياً — جرب مرة أخرى");
  }

  return {
    image: imageRes.image,
    copy: copyPack,
    productNames: selectedProducts.map((p) => p.name),
    platformPreset: input.platformPreset,
    visualStyle: input.visualStyle,
    generatedAt: new Date().toISOString(),
  };
}
