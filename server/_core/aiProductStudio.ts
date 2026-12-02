import { getSetting } from "../db";
import { ENV } from "./env";
import { decryptSecret } from "./security";
import { extractServingsCount } from "@shared/servingVariants";

const GEMINI_INTERACTIONS_URL = "https://generativelanguage.googleapis.com/v1beta/interactions";
const GEMINI_API_REVISION = "2026-05-20";

// Frontier Arabic-accurate, fast vision models via Interactions API (primary)
export const VISION_MODELS = [
  "gemini-4-hydrogen",
  "gemini-3.5-flash-lite",
  "gemini-3.8-flash",
  "gemini-3.6-flash",
] as const;

// Current live Gemini REST models via generateContent (automatic fallback if Interactions endpoint returns 400/404/503)
const CLASSIC_VISION_FALLBACK_MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-4-hydrogen",
  "gemini-3.8-flash",
  "gemini-3.6-flash",
  "gemini-3.1-flash-lite",
] as const;

export const IMAGE_EDIT_MODELS = [
  "gemini-3.1-flash-lite-image",
  "gemini-nano-banana-2.1",
] as const;

export type StudioStyle = "obsidian_gold" | "marble_pedestal" | "pure_black" | "clean_cutout";

export interface AiExtractedProduct {
  name: string;
  brand: string;
  category: string;
  slug: string;
  description: string;
  colorway: string;
  nutritionFacts: string;
  ingredients: string;
  suggestedPriceEgp: number;
  servingsCount?: number | null;
  /** Tight 2D bounding box [ymin, xmin, ymax, xmax] normalized 0..1000 around ONLY the product */
  box2d?: [number, number, number, number];
}

const ALLOWED_CATEGORIES = [
  "بروتين",
  "ماس جينر",
  "كرياتين",
  "بري وورك أوت وسيترولين",
  "أحماض أمينية واستشفاء",
  "حوارق دهون وطاقة",
  "فيتامينات",
  "صحة وعافية",
  "إكسسوارات الجيم",
] as const;

// Memoize Free-Tier image generation quota exhaustion (429) & Interactions endpoint unavailability per key prefix
let imageQuotaExhaustedKeyPrefix = "";
let imageQuotaExhaustedUntil = 0;
let forgeImageUnavailableUntil = 0;
let interactionsUnavailableKeyPrefix = "";
let interactionsUnavailableUntil = 0;

export function resetImageQuotaCache(): void {
  imageQuotaExhaustedKeyPrefix = "";
  imageQuotaExhaustedUntil = 0;
  forgeImageUnavailableUntil = 0;
  interactionsUnavailableKeyPrefix = "";
  interactionsUnavailableUntil = 0;
}

export async function getGeminiApiKeyInfo(): Promise<{
  apiKey: string;
  source: "env" | "settings" | "none";
}> {
  const envKey = (process.env.GEMINI_API_KEY || "").trim();
  if (envKey) {
    return { apiKey: envKey, source: "env" };
  }
  const dbKeyRaw = ((await getSetting("gemini_api_key")) || "").trim();
  const dbKey = dbKeyRaw ? decryptSecret(dbKeyRaw) : "";
  if (dbKey) {
    return { apiKey: dbKey, source: "settings" };
  }
  return { apiKey: "", source: "none" };
}

function getFastThinkingLevel(model: string): "minimal" | "low" {
  if (model === "gemini-3.6-flash" || model.includes("flash-lite")) {
    return "minimal";
  }
  return "low";
}

function extractInteractionText(payload: any): string {
  const root = payload?.interaction ?? payload;
  if (typeof root?.output_text === "string" && root.output_text.trim()) {
    return root.output_text.trim();
  }
  const steps = Array.isArray(root?.steps) ? root.steps : [];
  const parts: string[] = [];
  for (const step of steps) {
    if (step?.type === "model_output" && Array.isArray(step.content)) {
      for (const item of step.content) {
        if ((item?.type === "text" || !item?.type) && typeof item?.text === "string") {
          parts.push(item.text);
        }
      }
    }
  }
  if (parts.length > 0) return parts.join("\n").trim();

  const outputs = Array.isArray(root?.outputs) ? root.outputs : [];
  for (const out of outputs) {
    if ((out?.type === "text" || !out?.type) && typeof out?.text === "string") {
      parts.push(out.text);
    }
  }
  return parts.join("\n").trim();
}

function extractInteractionImage(payload: any): { data: string; mimeType: string } | null {
  const root = payload?.interaction ?? payload;
  if (root?.output_image?.data) {
    return {
      data: root.output_image.data,
      mimeType: root.output_image.mime_type || "image/png",
    };
  }
  const steps = Array.isArray(root?.steps) ? root.steps : [];
  for (let i = steps.length - 1; i >= 0; i--) {
    const step = steps[i];
    if (step?.type === "model_output" && Array.isArray(step.content)) {
      for (let j = step.content.length - 1; j >= 0; j--) {
        const item = step.content[j];
        if (item?.type === "image" && typeof item.data === "string") {
          return {
            data: item.data,
            mimeType: item.mime_type || "image/png",
          };
        }
      }
    }
  }
  const outputs = Array.isArray(root?.outputs) ? root.outputs : [];
  for (let i = outputs.length - 1; i >= 0; i--) {
    const out = outputs[i];
    if (out?.type === "image" && typeof out.data === "string") {
      return {
        data: out.data,
        mimeType: out.mime_type || "image/png",
      };
    }
  }
  return null;
}

async function callGeminiInteractions(
  apiKey: string,
  body: Record<string, unknown>,
  timeoutMs = 8_500
) {
  const res = await fetch(GEMINI_INTERACTIONS_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": apiKey,
      "Api-Revision": GEMINI_API_REVISION,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    const err = new Error(`Gemini API (${res.status}): ${errText.slice(0, 280) || res.statusText}`) as Error & {
      status?: number;
      rawBody?: string;
    };
    err.status = res.status;
    err.rawBody = errText;
    throw err;
  }

  return res.json();
}

async function callWithModelFallback(
  apiKey: string,
  models: readonly string[],
  buildBody: (model: string) => Record<string, unknown>,
  perModelTimeoutMs = 8_500,
  totalDeadlineMs = 17_000
) {
  const startedAt = Date.now();
  let lastError: unknown = null;

  for (const model of models) {
    const remaining = totalDeadlineMs - (Date.now() - startedAt);
    if (remaining < 2_500) break;

    try {
      const payload = await callGeminiInteractions(
        apiKey,
        buildBody(model),
        Math.min(perModelTimeoutMs, remaining)
      );
      return { payload, modelUsed: model };
    } catch (err: any) {
      lastError = err;
      const status = err?.status;
      const isTimeout = err?.name === "TimeoutError" || err?.name === "AbortError";
      // Retry next model on transient, quota, unsupported-model (404), or schema/revision mismatch (400)
      if (status === 503 || status === 429 || status === 404 || status === 400 || isTimeout) {
        console.warn(`[Gemini AI] Model ${model} returned ${isTimeout ? "timeout" : status}, trying next fallback...`);
        continue;
      }
      throw err;
    }
  }
  throw lastError ?? new Error("تعذر الاتصال بنماذج Gemini حالياً — جرب مرة أخرى");
}

function tryParseProductJson(rawText: string): Record<string, any> | null {
  if (!rawText) return null;
  try {
    const cleaned = rawText
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/```$/i, "")
      .trim();
    const jsonStart = cleaned.indexOf("{");
    const jsonEnd = cleaned.lastIndexOf("}");
    const candidate =
      jsonStart >= 0 && jsonEnd > jsonStart ? cleaned.slice(jsonStart, jsonEnd + 1) : cleaned;
    const parsed = JSON.parse(candidate);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, any>;
    }
    return null;
  } catch {
    return null;
  }
}

async function callClassicGenerateContentFallback(params: {
  apiKey: string;
  prompt: string;
  base64Image: string;
  mimeType: string;
}): Promise<string> {
  const startedAt = Date.now();
  const totalDeadlineMs = 28_000;
  let lastErr: unknown = null;

  const sendRequest = async (
    model: string,
    generationConfig: Record<string, unknown>,
    timeoutMs: number
  ) => {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
    return fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": params.apiKey,
      },
      body: JSON.stringify({
        contents: [
          {
            role: "user",
            parts: [
              { text: `${params.prompt}\n\nأرجع كائن JSON صالح فقط بدون أي نص إضافي أو علامات Markdown.` },
              {
                inline_data: {
                  mime_type: params.mimeType,
                  data: params.base64Image,
                },
              },
            ],
          },
        ],
        generationConfig,
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
  };

  for (const model of CLASSIC_VISION_FALLBACK_MODELS) {
    const remaining = totalDeadlineMs - (Date.now() - startedAt);
    if (remaining < 2_500) break;

    const generationConfig: Record<string, unknown> = {
      responseMimeType: "application/json",
      thinkingConfig: {
        thinkingLevel: getFastThinkingLevel(model),
      },
    };

    try {
      let res = await sendRequest(model, generationConfig, Math.min(15_000, remaining));

      if (!res.ok && res.status === 400) {
        const firstErrText = await res.text().catch(() => "");
        const retryRemaining = totalDeadlineMs - (Date.now() - startedAt);
        if (retryRemaining >= 2_500) {
          res = await sendRequest(
            model,
            { responseMimeType: "application/json" },
            Math.min(15_000, retryRemaining)
          );
          if (!res.ok && res.status === 400) {
            const secondRemaining = totalDeadlineMs - (Date.now() - startedAt);
            if (secondRemaining >= 2_500) {
              res = await sendRequest(model, {}, Math.min(15_000, secondRemaining));
            }
          }
        } else {
          const err = new Error(`Gemini (400): ${firstErrText.slice(0, 220)}`) as Error & { status?: number };
          err.status = 400;
          lastErr = err;
          continue;
        }
      }

      if (!res.ok) {
        const errText = await res.text().catch(() => "");
        const err = new Error(`Gemini (${res.status}): ${errText.slice(0, 220) || res.statusText}`) as Error & {
          status?: number;
        };
        err.status = res.status;
        lastErr = err;
        if (res.status === 401 || res.status === 403) {
          throw err;
        }
        console.warn(`[Gemini AI] Classic model ${model} returned ${res.status}, trying next...`);
        continue;
      }

      const json = (await res.json()) as {
        candidates?: Array<{
          content?: { parts?: Array<{ text?: string; thought?: boolean }> };
        }>;
      };
      const text =
        json.candidates?.[0]?.content?.parts
          ?.filter((p) => !p.thought && typeof p.text === "string")
          .map((p) => p.text || "")
          .join("\n")
          .trim() || "";
      if (text) return text;
    } catch (err: any) {
      lastErr = err;
      if (err?.status === 401 || err?.status === 403) {
        throw err;
      }
    }
  }
  throw lastErr ?? new Error("تعذر الاتصال بنماذج Gemini حالياً");
}

function formatFriendlyAiError(err: unknown): string {
  const status = (err as { status?: number })?.status;
  const msg = String((err as Error)?.message || "");
  if (status === 401 || status === 403 || /API_KEY_INVALID|API key not valid/i.test(msg)) {
    return "مفتاح Gemini API غير صالح أو منتهي — حدّثه من زر (تغيير المفتاح) بالأعلى.";
  }
  if (status === 429 || /RESOURCE_EXHAUSTED|quota/i.test(msg)) {
    return "تم استهلاك الحصة المجانية المؤقتة لمفتاح Gemini — انتظر دقيقة وجرب تاني أو غيّر المفتاح.";
  }
  if ((err as Error)?.name === "TimeoutError" || (err as Error)?.name === "AbortError") {
    return "استغرق الاتصال بـ Gemini وقتاً أطول من المعتاد — جرب مرة أخرى.";
  }
  return msg || "تعذر تحليل بيانات المنتج بالذكاء الاصطناعي حالياً.";
}

function toSafeSlug(input: string): string {
  return (
    input
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, "")
      .trim()
      .replace(/\s+/g, "-")
      .replace(/-+/g, "-")
      .slice(0, 64) || `product-${Date.now()}`
  );
}

function sanitizeBox2d(raw: unknown): [number, number, number, number] | undefined {
  if (!Array.isArray(raw) || raw.length !== 4) return undefined;
  const nums = raw.map((n) => Math.max(0, Math.min(1000, Math.round(Number(n)))));
  if (nums.some((n) => !Number.isFinite(n))) return undefined;
  const [ymin, xmin, ymax, xmax] = nums;
  if (ymax - ymin < 60 || xmax - xmin < 60) return undefined;
  return [ymin, xmin, ymax, xmax];
}

function cleanArabicText(value: unknown, fallback = ""): string {
  const str = String(value ?? "").replace(/\s+/g, " ").trim();
  return str || fallback;
}

/**
 * Ultra-fast (~1.5–2.2s) Gemini Vision catalog extractor with strict Arabic proofreading rules.
 * Skips spatial box detection automatically when the client detects an already-transparent PNG!
 */
export async function analyzeProductPhoto(params: {
  apiKey: string;
  base64Image: string;
  mimeType: string;
  alreadyTransparent?: boolean;
}): Promise<AiExtractedProduct> {
  const needsBox = !params.alreadyTransparent;

  const prompt = [
    "أنت مدير كتالوج محترف وكاتب محتوى عربي متقن لمتجر SOLE Nutrition للمكملات الغذائية الفاخرة وإكسسوارات الجيم في مصر.",
    "افحص الصورة بدقة واقرأ الاسم والماركة والوزن والنكهة والمعلومات المطبوعة على العبوة فقط، ثم أرجع JSON دقيقاً بدون أي أخطاء إملائية أو لغوية عربية.",
    "",
    "قواعد صارمة للغة العربية (إلزامي):",
    "- اكتب عربية سليمة فصيحة وسلسة ومناسبة لمتاجر المكملات الرياضية الفاخرة في مصر، بدون أي أخطاء إملائية أو حروف ناقصة أو ترجمة حرفية ركيكة.",
    "- استخدم المصطلحات الرياضية المعتمدة مثل: واي بروتين، أيزوليت، كرياتين مونوهيدرات، سكوب، حصة، استشفاء عضلي، ضخ دم، طاقة وتركيز.",
    "- لا تكتب عبارة 'ضمان الأصالة' نهائياً.",
    "- لا تخترع أرقاماً وهمية؛ اعتمد على المطبوع على العبوة أو المواصفات الرسمية الدقيقة لنفس المنتج.",
    "",
    "الحقول المطلوبة:",
    "- name: الاسم الرسمي الدقيق للمنتج بالإنجليزية مع الوزن أو الحجم إن وُجد (مثال: 'Gold Standard 100% Whey 2.27kg').",
    "- brand: اسم الماركة المطبوعة على العبوة بالإنجليزية (مثال: 'Optimum Nutrition').",
    `- category: اختر تصنيفاً واحداً فقط بالحرف من هذه القائمة: ${ALLOWED_CATEGORIES.join(" | ")}.`,
    "- slug: رابط إنجليزي نظيف بأحرف صغيرة وشرطات فقط.",
    "- description: وصف عربي فاخر ومقنع من جملتين فقط بصياغة احترافية خالية من أي خطأ إملائي (مثال: 'واي بروتين عالي النقاء سريع الامتصاص لدعم البناء العضلي الصافي وتسريع الاستشفاء بعد التمرين. تركيبة متوازنة بطعم غني وسهلة الذوبان تمنحك أعلى أداء يومي.').",
    "- colorway: ملخص قصير ومنسق للنكهة والوزن وأهم ميزة (مثال: '24 جم بروتين • 2.27 كجم • شوكولاتة غنية').",
    "- servingsCount: عدد السيرفات/الحصص الدقيق كرقم صحيح مقروء من العبوة (مثل 30 SERVINGS -> 30، 60 SERVINGS -> 60، 73 SERVINGS -> 73، 90 TABLETS -> 90). إذا كان مطبوعاً الوزن الصافي وحجم الحصة فقط (مثلاً 300g والحصة 5g) احسبه بدقة (300 ÷ 5 = 60). اكتب 0 فقط إذا كان المنتج من إكسسوارات الجيم (شيكر/حزام/أربطة).",
    "- nutritionFacts: القيم الغذائية أو مواصفات المعدات بوضوح مفصولة بـ • مع إلزامية ذكر عدد الحصص للمكملات الغذائية بصيغة 'عدد الحصص: <الرقم> حصة' (مثال: 'البروتين: 24 جم • السعرات: 120 سعرة • BCAA: 5.5 جم • السكر: 1 جم • عدد الحصص: 73 حصة').",
    "- ingredients: ملخص عربي واضح وصحيح لغوياً لأهم المكونات وطريقة الاستخدام الموصى بها (مثال: 'بروتين مصل اللبن المعزول والمركز. يُخلط سكوب واحد مع 250 مل ماء بارد بعد التمرين مباشرة.').",
    "- suggestedPriceEgp: سعر بيع واقعي بالجنيه المصري (رقم صحيح موجب، مثال: 3200 للواي 2 كجم، 950 للكرياتين 300 جم، 1500 للبري وورك أوت، 450 للإكسسوارات).",
    needsBox
      ? "- box_2d: مصفوفة من 4 أرقام صحيحة [ymin, xmin, ymax, xmax] (مقياس 0 إلى 1000) تحيط بإحكام بجسم المنتج/العبوة فقط من أعلى الغطاء حتى أسفل القاعدة، مع استبعاد اليد والطاولة والحائط والظلال."
      : "",
  ]
    .filter(Boolean)
    .join("\n");

  const properties: Record<string, unknown> = {
    name: { type: "string" },
    brand: { type: "string" },
    category: { type: "string", enum: [...ALLOWED_CATEGORIES] },
    slug: { type: "string" },
    description: { type: "string" },
    colorway: { type: "string" },
    servingsCount: { type: "integer" },
    nutritionFacts: { type: "string" },
    ingredients: { type: "string" },
    suggestedPriceEgp: { type: "integer" },
  };

  const required = [
    "name",
    "brand",
    "category",
    "slug",
    "description",
    "colorway",
    "servingsCount",
    "nutritionFacts",
    "ingredients",
    "suggestedPriceEgp",
  ];

  if (needsBox) {
    properties.box_2d = {
      type: "array",
      items: { type: "integer" },
      description: "[ymin, xmin, ymax, xmax] normalized 0-1000 around ONLY the product",
    };
    required.push("box_2d");
  }

  const keyPrefix = params.apiKey.slice(0, 12);
  const skipInteractions =
    interactionsUnavailableKeyPrefix === keyPrefix && Date.now() < interactionsUnavailableUntil;

  let rawText = "";
  let parsed: Record<string, any> | null = null;

  if (!skipInteractions) {
    try {
      const { payload } = await callWithModelFallback(
        params.apiKey,
        VISION_MODELS,
        (model) => ({
          model,
          store: false,
          generation_config: {
            thinking_level: getFastThinkingLevel(model),
          },
          input: [
            { type: "text", text: prompt },
            {
              type: "image",
              data: params.base64Image,
              mime_type: params.mimeType,
            },
          ],
          response_format: {
            type: "text",
            mime_type: "application/json",
            schema: {
              type: "object",
              properties,
              required,
            },
          },
        }),
        13_000,
        26_000
      );
      rawText = extractInteractionText(payload);
      parsed = tryParseProductJson(rawText);
    } catch (interactionsErr: any) {
      const status = interactionsErr?.status;
      if (status === 401 || status === 403) {
        throw new Error(formatFriendlyAiError(interactionsErr));
      }
      if (status === 404) {
        interactionsUnavailableKeyPrefix = keyPrefix;
        interactionsUnavailableUntil = Date.now() + 15 * 60_000;
      }
    }
  }

  if (!parsed) {
    try {
      rawText = await callClassicGenerateContentFallback({
        apiKey: params.apiKey,
        prompt,
        base64Image: params.base64Image,
        mimeType: params.mimeType,
      });
    } catch (fallbackErr) {
      throw new Error(formatFriendlyAiError(fallbackErr));
    }

    if (!rawText) {
      throw new Error("لم يتمكن الذكاء الاصطناعي من قراءة بيانات المنتج من الصورة");
    }

    parsed = tryParseProductJson(rawText);
    if (!parsed) {
      throw new Error("تعذر تحليل رد الذكاء الاصطناعي كبيانات منتج صالحة");
    }
  }

  const name = cleanArabicText(parsed.name, "Premium Supplement");
  const brand = cleanArabicText(parsed.brand, "SOLE Nutrition");
  const category = ALLOWED_CATEGORIES.includes(parsed.category as (typeof ALLOWED_CATEGORIES)[number])
    ? (parsed.category as string)
    : "بروتين";
  const suggestedPriceEgp =
    typeof parsed.suggestedPriceEgp === "number" &&
    Number.isFinite(parsed.suggestedPriceEgp) &&
    parsed.suggestedPriceEgp > 0
      ? Math.round(parsed.suggestedPriceEgp)
      : 1200;

  const colorway = cleanArabicText(parsed.colorway);
  let nutritionFacts = cleanArabicText(parsed.nutritionFacts);
  const rawServings =
    typeof parsed.servingsCount === "number" &&
    Number.isFinite(parsed.servingsCount) &&
    parsed.servingsCount > 0 &&
    parsed.servingsCount <= 1000
      ? Math.round(parsed.servingsCount)
      : null;

  const isGear = category === "إكسسوارات الجيم";
  const detectedServings = isGear
    ? null
    : rawServings ?? extractServingsCount({ category, nutritionFacts, colorway, name });

  if (!isGear && detectedServings && !/(?:عدد\s*الحصص|الحصص\s*:|\d+\s*(?:حصة|سيرف))/i.test(nutritionFacts)) {
    nutritionFacts = nutritionFacts
      ? `${nutritionFacts} • عدد الحصص: ${detectedServings} حصة`
      : `عدد الحصص: ${detectedServings} حصة`;
  }

  return {
    name,
    brand,
    category,
    slug: toSafeSlug(String(parsed.slug || name)),
    description: cleanArabicText(
      parsed.description,
      `${name} من ${brand} بتركيبة احترافية عالية النقاء لدعم أدائك الرياضي والاستشفاء العضلي.`
    ),
    colorway,
    nutritionFacts,
    ingredients: cleanArabicText(parsed.ingredients),
    suggestedPriceEgp,
    servingsCount: detectedServings,
    box2d: needsBox ? sanitizeBox2d(parsed.box_2d) : undefined,
  };
}

/**
 * Optional Cloud Generative Studio Redesign via Gemini 3.1 Flash Lite Image / Nano Banana 2.1.
 * Fast-fails & memoizes Free Tier 429 so it never hangs.
 */
export async function redesignProductPhoto(params: {
  apiKey: string;
  base64Image: string;
  mimeType: string;
  style: StudioStyle;
  productHint?: string;
}): Promise<{ data: string; mimeType: string; engine: "gemini" | "forge" }> {
  const styleBackdrop: Record<StudioStyle, string> = {
    obsidian_gold:
      "Place this exact product upright, large, and centered (filling ~76% of frame height) on a dark honed wet-obsidian reflective studio table with a soft blurred mirror reflection and deep physical contact shadow, against a seamless architectural dark charcoal-obsidian cyclorama backdrop (#050609 to #1b1f29) lit by a feathered overhead luxury softbox dome, subtle warm champagne-gold backlight glow, and crisp micro-contrast Fresnel rim lighting (no harsh polygon light beams, no cluttered bokeh, no cartoon pedestal).",
    marble_pedestal:
      "Place this exact product upright, large, and centered on a sleek, low-profile architectural monolithic dark honed-basalt / Nero-Marquina stone gallery slab with whisper-subtle mineral veining and a hairline brushed-champagne bevel edge, soft reflection on the stone top, deep contact AO shadow, and feathered overhead medium-format softbox lighting against a deep obsidian cyclorama (#050609).",
    pure_black:
      "Isolate and center this exact product upright against a 100% pure solid pitch-black (#000000) background with zero props, zero text, zero bokeh, zero reflections, and crisp clean edges.",
    clean_cutout:
      "Isolate and center this exact product upright against a completely clean uniform background with zero props or clutter.",
  };

  const prompt = [
    "2K MEDIUM-FORMAT COMMERCIAL STUDIO PHOTOGRAPHY (HASSELBLAD 85MM F/2.8):",
    "Keep the EXACT physical product from the reference photo 100% faithful: preserve every single letter, word, logo, label color, cap shape, and proportion verbatim with tack-sharp 2K micro-clarity.",
    params.productHint ? `Product: ${params.productHint}.` : "",
    "Remove all hands, desks, walls, shelves, and clutter completely.",
    styleBackdrop[params.style],
    "Output a tack-sharp 2K (2048x2048) 1:1 square luxury commercial hero studio photograph with balanced clean margins.",
  ]
    .filter(Boolean)
    .join(" ");

  const keyPrefix = params.apiKey.slice(0, 12);
  const skipGeminiImage =
    imageQuotaExhaustedKeyPrefix === keyPrefix && Date.now() < imageQuotaExhaustedUntil;

  if (params.apiKey && !skipGeminiImage) {
    for (const model of IMAGE_EDIT_MODELS) {
      try {
        const payload = await callGeminiInteractions(
          params.apiKey,
          {
            model,
            store: false,
            ...(model === "gemini-3.1-flash-lite-image"
              ? { generation_config: { thinking_level: "minimal" } }
              : {}),
            input: [
              { type: "text", text: prompt },
              {
                type: "image",
                data: params.base64Image,
                mime_type: params.mimeType,
              },
            ],
            response_format: {
              type: "image",
              aspect_ratio: "1:1",
              image_size: "2K",
            },
          },
          10_000
        );

        const img = extractInteractionImage(payload);
        if (img) {
          return { ...img, engine: "gemini" };
        }
      } catch (err: any) {
        const status = err?.status;
        const raw = String(err?.rawBody || err?.message || "");
        if (status === 429 && (raw.includes("limit: 0") || raw.includes("RESOURCE_EXHAUSTED"))) {
          imageQuotaExhaustedKeyPrefix = keyPrefix;
          imageQuotaExhaustedUntil = Date.now() + 15 * 60_000;
          break;
        }
        if (status === 503 || status === 404 || err?.name === "TimeoutError" || err?.name === "AbortError") {
          continue;
        }
        break;
      }
    }
  }

  if (ENV.forgeApiUrl && ENV.forgeApiKey && Date.now() >= forgeImageUnavailableUntil) {
    const baseUrl = ENV.forgeApiUrl.endsWith("/") ? ENV.forgeApiUrl : `${ENV.forgeApiUrl}/`;
    const fullUrl = new URL("images.v1.ImageService/GenerateImage", baseUrl).toString();
    const response = await fetch(fullUrl, {
      method: "POST",
      headers: {
        accept: "application/json",
        "content-type": "application/json",
        "connect-protocol-version": "1",
        authorization: `Bearer ${ENV.forgeApiKey}`,
      },
      body: JSON.stringify({
        prompt,
        original_images: [{ b64Json: params.base64Image, mimeType: params.mimeType }],
        model: "MODEL_GEMINI_3_1_FLASH_IMAGE",
      }),
      signal: AbortSignal.timeout(9_000),
    });
    if (response.ok) {
      const result = (await response.json()) as {
        image?: { b64Json?: string; mimeType?: string };
      };
      if (result?.image?.b64Json) {
        return {
          data: result.image.b64Json,
          mimeType: result.image.mimeType || "image/png",
          engine: "forge",
        };
      }
    } else if (response.status === 429 || response.status === 401 || response.status === 403) {
      forgeImageUnavailableUntil = Date.now() + 15 * 60_000;
    }
  }

  throw new Error("Local cinematic studio cutout preferred");
}
