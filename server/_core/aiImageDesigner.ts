import fs from "node:fs";
import path from "node:path";
import type {
  AiDesignAspectRatio,
  AiGeneratedImagePayload,
  HomeCampaignThemeId,
} from "@shared/aiCommanderTypes";
import { getAdminProductsWithInventory } from "../db";
import { storageGetSignedUrl } from "../storage";
import { getGeminiApiKeyInfo } from "./aiProductStudio";
import { ENV } from "./env";

const GEMINI_INTERACTIONS_URL = "https://generativelanguage.googleapis.com/v1beta/interactions";
const GEMINI_API_REVISION = "2026-05-20";

export const DESIGN_IMAGE_MODELS = [
  "gemini-nano-banana-2.1",
  "gemini-3-pro-image",
  "gemini-3.1-flash-lite-image",
] as const;

const FORGE_IMAGE_MODELS = [
  { model: "MODEL_GPT_IMAGE_2", quality: "high", label: "GPT Image 2" },
  { model: "MODEL_GEMINI_3_1_FLASH_IMAGE", quality: undefined, label: "Gemini 3.1 Flash Image (Forge)" },
] as const;

let geminiPixelQuotaKey = "";
let geminiPixelQuotaUntil = 0;
let forgeImageUnavailableUntil = 0;

export function resetAiImageDesignerCache(): void {
  geminiPixelQuotaKey = "";
  geminiPixelQuotaUntil = 0;
  forgeImageUnavailableUntil = 0;
}

export interface InlineImageInput {
  base64: string;
  mimeType: string;
}

export interface AiImageDesignRequest {
  /** "generate" creates a brand new cinematic artwork; "edit" surgically modifies sourceImage / previousInteractionId */
  mode: "generate" | "edit";
  /** Owner's Arabic or English instruction (e.g. "شيل العلبة اللي ع اليمين" or "اعمل إعلان كرياتين ببرق أزرق") */
  prompt: string;
  aspectRatio?: AiDesignAspectRatio;
  imageSize?: "1K" | "2K";
  theme?: HomeCampaignThemeId;
  headline?: string;
  highlight?: string;
  discountBadge?: string;
  couponCode?: string;
  /** Real store product IDs to attach as visual reference photos */
  productIds?: number[];
  /** Optional current image being edited (required for edit mode unless previousInteractionId succeeds) */
  sourceImage?: InlineImageInput | null;
  /** Optional style inspiration reference image ("اعمل صورة زي دي") */
  styleReference?: InlineImageInput | null;
  /** Optional Gemini Interactions ID from the previous turn for pinpoint multi-turn conversational editing */
  previousInteractionId?: string | null;
  /** Optional variation seed so fresh generations look distinctly different */
  variationSeed?: number;
}

export type AiImageDesignResponse =
  | {
      ok: true;
      image: AiGeneratedImagePayload;
    }
  | {
      ok: false;
      reason: string;
      quotaBlocked: boolean;
    };

function normalizeBase64(raw: string): { base64: string; mimeType?: string } {
  const trimmed = raw.trim();
  const dataUrlMatch = trimmed.match(/^data:(image\/[a-z0-9.+-]+);base64,(.+)$/i);
  if (dataUrlMatch) {
    return { mimeType: dataUrlMatch[1], base64: dataUrlMatch[2] };
  }
  return { base64: trimmed };
}

export function resolveLocalProductImageAsBase64(
  imageUrl?: string | null,
  nicheImageUrl?: string | null
): { data: string; mimeType: string } | null {
  const candidates: string[] = [];
  if (nicheImageUrl && nicheImageUrl.trim()) candidates.push(nicheImageUrl.trim());
  if (imageUrl && imageUrl.trim()) {
    const clean = imageUrl.split("?")[0]?.split("#")[0] || "";
    const match = clean.match(/\/products\/([^/]+)\.(?:jpe?g|png|webp)$/i);
    if (match) {
      candidates.push(`/products-cutout/${match[1].toLowerCase()}.png`);
    }
    candidates.push(clean);
  }

  const cwd = process.cwd();
  const allowedBaseDirs = [
    path.resolve(cwd, "client", "public"),
    path.resolve(cwd, "dist", "public"),
    path.resolve(cwd, "uploads"),
  ];

  for (const raw of candidates) {
    if (raw.startsWith("data:image/")) {
      const m = raw.match(/^data:(image\/[a-z0-9.+-]+);base64,(.+)$/i);
      if (m) return { mimeType: m[1], data: m[2] };
      continue;
    }
    if (!raw.startsWith("/")) continue;
    const rel = raw.replace(/^\/+/, "");
    const possiblePaths = [
      path.resolve(cwd, "client", "public", rel),
      path.resolve(cwd, "dist", "public", rel),
      path.resolve(cwd, rel),
    ];

    for (const absPath of possiblePaths) {
      const withinAllowed = allowedBaseDirs.some(
        (dir) => absPath === dir || absPath.startsWith(`${dir}${path.sep}`)
      );
      if (!withinAllowed) continue;
      try {
        if (fs.existsSync(absPath) && fs.statSync(absPath).isFile()) {
          const buf = fs.readFileSync(absPath);
          if (buf.length > 0 && buf.length < 10 * 1024 * 1024) {
            const lower = absPath.toLowerCase();
            const mimeType = lower.endsWith(".png")
              ? "image/png"
              : lower.endsWith(".webp")
                ? "image/webp"
                : "image/jpeg";
            return { data: buf.toString("base64"), mimeType };
          }
        }
      } catch {
        // try next candidate
      }
    }
  }
  return null;
}

function isSafeRemoteImageUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== "https:") return false;
    const host = u.hostname.toLowerCase();
    if (
      host === "localhost" ||
      host.endsWith(".local") ||
      host.startsWith("127.") ||
      host.startsWith("10.") ||
      host.startsWith("192.168.") ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
      host === "169.254.169.254" ||
      host === "::1"
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

async function fetchRemoteImageAsBase64(
  url: string
): Promise<{ data: string; mimeType: string } | null> {
  if (!isSafeRemoteImageUrl(url)) return null;
  try {
    const resp = await fetch(url, { signal: AbortSignal.timeout(7_500) });
    if (!resp.ok) return null;
    const contentType = (resp.headers.get("content-type") || "").toLowerCase();
    const arrBuf = await resp.arrayBuffer();
    if (arrBuf.byteLength === 0 || arrBuf.byteLength > 9 * 1024 * 1024) {
      return null;
    }
    const buf = Buffer.from(arrBuf);
    const mimeType = contentType.includes("png")
      ? "image/png"
      : contentType.includes("webp")
        ? "image/webp"
        : "image/jpeg";
    return { data: buf.toString("base64"), mimeType };
  } catch {
    return null;
  }
}

/**
 * Full product image resolver supporting local disk, data URLs,
 * Forge Cloud Storage (`/manus-storage/*`), AND safe public HTTPS URLs.
 * Allows Gemini Image Generation to composite ACTUAL uploaded store tubs!
 */
export async function resolveProductImageAsBase64(
  imageUrl?: string | null,
  nicheImageUrl?: string | null
): Promise<{ data: string; mimeType: string } | null> {
  const local = resolveLocalProductImageAsBase64(imageUrl, nicheImageUrl);
  if (local) return local;

  const candidates = [nicheImageUrl, imageUrl]
    .map((v) => String(v ?? "").trim())
    .filter(Boolean);

  for (const raw of candidates) {
    if (raw.startsWith("/manus-storage/")) {
      const relKey = raw.replace(/^\/manus-storage\//, "").split("?")[0];
      if (!relKey) continue;
      try {
        const signed = await storageGetSignedUrl(relKey);
        const fetched = await fetchRemoteImageAsBase64(signed);
        if (fetched) return fetched;
      } catch {
        // try next candidate
      }
      continue;
    }

    if (raw.startsWith("https://")) {
      const fetched = await fetchRemoteImageAsBase64(raw);
      if (fetched) return fetched;
    }
  }

  return null;
}

export function extractImageAndMetaFromGeminiResponse(payload: any): {
  data: string;
  mimeType: string;
  interactionId: string | null;
  textNote?: string;
} | null {
  const root = payload?.interaction ?? payload;
  const interactionId =
    typeof root?.id === "string" && root.id.trim()
      ? root.id.trim()
      : typeof payload?.id === "string" && payload.id.trim()
        ? payload.id.trim()
        : null;

  const textParts: string[] = [];
  if (typeof root?.output_text === "string" && root.output_text.trim()) {
    textParts.push(root.output_text.trim());
  }

  if (root?.output_image?.data) {
    return {
      data: root.output_image.data,
      mimeType: root.output_image.mime_type || "image/png",
      interactionId,
      textNote: textParts.join(" ").trim() || undefined,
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
            interactionId,
            textNote: textParts.join(" ").trim() || undefined,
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
        interactionId,
        textNote: textParts.join(" ").trim() || undefined,
      };
    }
  }

  const candidates = Array.isArray(payload?.candidates) ? payload.candidates : [];
  for (const cand of candidates) {
    const parts = cand?.content?.parts;
    if (Array.isArray(parts)) {
      for (const p of parts) {
        const inline = p?.inlineData || p?.inline_data;
        if (inline?.data) {
          return {
            data: inline.data,
            mimeType: inline.mimeType || inline.mime_type || "image/png",
            interactionId,
            textNote: textParts.join(" ").trim() || undefined,
          };
        }
      }
    }
  }

  return null;
}

const THEME_VISUAL_DIRECTION: Record<HomeCampaignThemeId, string> = {
  black_friday:
    "Ultra-luxury Black Friday commercial CGI campaign art for A2Z Nutrition: dark volcanic obsidian & fractured basalt architecture, dramatic molten 24K gold and deep crimson volumetric light shafts, floating glowing embers, cinematic depth of field.",
  ramadan_gold:
    "Ultra-luxury Ramadan Nights commercial CGI campaign art for A2Z Nutrition: deep midnight obsidian & royal emerald stone, sculptural 24K brushed gold crescent aura, warm lantern bokeh, serene architectural grandeur.",
  summer_ember:
    "Ultra-luxury Summer Shred commercial CGI campaign art for A2Z Nutrition: dark volcanic stone bathed in molten solar amber & brushed gold kinetic light rays, crisp athletic energy, ultra-sharp editorial contrast.",
  flash_sale:
    "Ultra-luxury Flash Sale commercial CGI campaign art for A2Z Nutrition: pitch obsidian arena sliced by high-voltage electric gold & ruby light streaks, shattering stone energy, high-contrast minimalist drama.",
  platinum_noir:
    "Ultra-luxury Platinum VIP commercial CGI campaign art for A2Z Nutrition: architectural dark basalt monolith with brushed titanium silver & icy platinum volumetric spotlight halo, museum flagship lighting.",
  default:
    "Ultra-luxury A2Z Nutrition flagship commercial CGI art: deep volcanic obsidian & honed black basalt arena (#07090d) with sculptural 24K brushed gold rim lighting, cinematic volumetric smoke/haze, studio reflections.",
};

function buildEditPrompt(params: {
  userInstruction: string;
  newProductNames: string[];
  hasSourceImage: boolean;
  isChainedTurn: boolean;
}): string {
  const parts: string[] = [
    "PRECISION COMMERCIAL IMAGE EDITING FOR A2Z NUTRITION:",
    params.isChainedTurn
      ? "Apply ONLY the owner's requested edit to the image generated in the previous turn."
      : "Image 1 is the EXACT SOURCE IMAGE TO EDIT. Preserve its overall scene, framing, lighting, style, branding, and every untouched element verbatim.",
    `OWNER'S EXACT EDIT INSTRUCTION (EXECUTE COMPLETELY AND ACCURATELY): "${params.userInstruction.trim()}"`,
    "EDITING RULES:",
    "- If the user asks to REMOVE an object, tub, bottle, text, badge, or element (e.g. 'شيل العلبة دي', 'امسح', 'احذف'): remove it 100% cleanly and seamlessly inpaint/reconstruct the surface, pedestal, shadow, and background behind it with zero artifacts or ghosts.",
    "- If the user asks to REPLACE/SWAP/ADD a product, color, lighting, prop, or text: integrate the change with matching studio perspective, physical shadows, reflections, and color grading.",
    "- If Arabic or English text is requested, render it crisp, legible, properly connected right-to-left (Arabic), with zero spelling errors or garbled characters.",
  ];

  if (params.newProductNames.length > 0) {
    parts.push(
      `ADDITIONAL REFERENCE PRODUCT IMAGE(S) ATTACHED (${params.newProductNames.join(", ")}): Preserve every label letter, logo, color, and cap proportion of these real supplement container(s) faithfully if the instruction asks to insert or swap them into the scene.`
    );
  }

  return parts.join("\n\n");
}

function buildGeneratePrompt(params: {
  userInstruction: string;
  theme?: HomeCampaignThemeId;
  headline?: string;
  highlight?: string;
  discountBadge?: string;
  couponCode?: string;
  aspectRatio: AiDesignAspectRatio;
  productNames: string[];
  hasStyleReference: boolean;
  variationSeed?: number;
}): string {
  const themeStyle =
    params.theme && THEME_VISUAL_DIRECTION[params.theme]
      ? THEME_VISUAL_DIRECTION[params.theme]
      : THEME_VISUAL_DIRECTION.default;

  const ratioLabel =
    params.aspectRatio === "16:9"
      ? "16:9 widescreen cinema banner"
      : params.aspectRatio === "1:1"
        ? "1:1 square luxury studio ad"
        : params.aspectRatio === "9:16"
          ? "9:16 vertical story / reel poster"
          : "4:5 portrait flagship campaign poster";

  const headlineLine = [params.headline, params.highlight].filter(Boolean).join(" ").trim();
  const copyLines = [
    headlineLine ? `- Hero headline (clean editorial typography): "${headlineLine}"` : "",
    params.discountBadge ? `- Sleek metallic offer badge: "${params.discountBadge}"` : "",
    params.couponCode ? `- Subtle minimalist pill with exact code: "CODE: ${params.couponCode.toUpperCase()}"` : "",
  ].filter(Boolean);

  const parts: string[] = [
    `CREATE AN 8K CINEMATIC COMMERCIAL CGI & MEDIUM-FORMAT STUDIO ARTWORK (${ratioLabel}) FOR A2Z NUTRITION (LUXURY SPORTS NUTRITION BRAND).`,
    params.hasStyleReference
      ? "STYLE & COMPOSITION REFERENCE (IMAGE 1): Study the attached reference image's exact visual aesthetic, cinematic lighting, dramatic 3D CGI atmosphere, color grading, and composition energy. Create a fresh, original masterpiece in THIS EXACT VISUAL LEAGUE tailored to A2Z Nutrition and the owner's prompt below — do NOT copy competitor logos or watermarks."
      : themeStyle,
    `OWNER'S CREATIVE BRIEF (TOP PRIORITY — OBEY EVERY DETAIL, SCENE, CHARACTER, LIGHTING, COLOR, TEXT, AND OBJECT): "${params.userInstruction.trim()}"`,
  ];

  if (params.productNames.length > 0) {
    parts.push(
      `REAL STORE PRODUCT(S) ATTACHED AS REFERENCE (${params.productNames.join(", ")}): Feature these EXACT physical product container(s) faithfully — preserve every label word, logo, color, cap, and proportion with tack-sharp commercial photography clarity, realistic contact shadows, reflections, and matching scene rim lighting.`
    );
  } else {
    parts.push(
      "If the owner's prompt focuses on a pure cinematic scene/character/concept (like a superhero, futuristic athlete, dark obsidian laboratory, or dramatic abstract banner) without mentioning specific bottles, focus purely on creating an unforgettable 8K CGI masterpiece with no unwanted random bottles."
    );
  }

  if (copyLines.length > 0) {
    parts.push(
      `INTEGRATED LUXURY OFFER COPY (ONLY RENDER CLEAN, PROPERLY CONNECTED TEXT WITH BREATHING ROOM):\n${copyLines.join("\n")}`
    );
  }

  if (typeof params.variationSeed === "number" && params.variationSeed > 0) {
    parts.push(`CREATIVE VARIATION #${params.variationSeed}: Make the angle, lighting composition, and artistic staging fresh and distinct.`);
  }

  return parts.join("\n\n");
}

function niceEngineName(raw: string): string {
  if (raw.includes("nano-banana")) return "Gemini Nano Banana 2.1";
  if (raw.includes("3-pro-image")) return "Gemini 3 Pro Image";
  if (raw.includes("flash-lite-image")) return "Gemini 3.1 Flash Lite Image";
  if (raw.includes("GPT_IMAGE_2") || raw.includes("GPT Image 2")) return "GPT Image 2";
  return raw;
}

function toExt(mimeType: string): "png" | "jpg" | "webp" {
  const lower = mimeType.toLowerCase();
  if (lower.includes("png")) return "png";
  if (lower.includes("webp")) return "webp";
  return "jpg";
}

/**
 * Full-capability Generative AI Image Design & Conversational Editing Engine.
 * Supports:
 *  - Text-to-image 8K CGI commercial banners & campaign posters (4:5, 16:9, 1:1, 9:16)
 *  - Multi-reference product staging (up to 4 real SOLE store bottles)
 *  - Style-reference replication ("اعمل صورة زي دي للعرض بتاعي")
 *  - Surgical conversational image editing ("شيل العلبة دي من الصورة", "غيّر الإضاءة", "بدّل المنتج")
 *    using Gemini Nano Banana 2.1 multi-turn `previous_interaction_id`, classic `generateContent`,
 *    and Forge `MODEL_GPT_IMAGE_2` / `MODEL_GEMINI_3_1_FLASH_IMAGE`.
 */
export async function generateOrEditAiImage(
  req: AiImageDesignRequest
): Promise<AiImageDesignResponse> {
  const aspectRatio: AiDesignAspectRatio = req.aspectRatio || "4:5";
  const imageSize = req.imageSize || "1K";
  const { apiKey } = await getGeminiApiKeyInfo();
  const keyPrefix = apiKey.slice(0, 12);

  // Load real product reference cutouts only when productIds are requested
  const refImages: Array<{ id: number; name: string; data: string; mimeType: string }> = [];
  if (Array.isArray(req.productIds) && req.productIds.length > 0) {
    try {
      const allProducts = await Promise.race([
        getAdminProductsWithInventory(),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error("DB timeout")), 3000)),
      ]);
      const byId = new Map(allProducts.map((p) => [p.id, p]));
      const resolvedEntries = await Promise.all(
        req.productIds.slice(0, 4).map(async (pid) => {
          const prod = byId.get(pid);
          if (!prod) return null;
          const resolved = await resolveProductImageAsBase64(
            prod.imageUrl,
            prod.nicheImageUrl
          );
          if (!resolved) return null;
          return {
            id: prod.id,
            name: prod.name,
            data: resolved.data,
            mimeType: resolved.mimeType,
          };
        })
      );
      for (const entry of resolvedEntries) {
        if (entry) refImages.push(entry);
      }
    } catch {
      // Non-fatal: continue without DB cutouts if DB is temporarily unreachable
    }
  }

  const normalizedSource = req.sourceImage?.base64
    ? (() => {
        const n = normalizeBase64(req.sourceImage!.base64);
        return { data: n.base64, mimeType: n.mimeType || req.sourceImage!.mimeType || "image/png" };
      })()
    : null;

  const normalizedStyleRef = req.styleReference?.base64
    ? (() => {
        const n = normalizeBase64(req.styleReference!.base64);
        return { data: n.base64, mimeType: n.mimeType || req.styleReference!.mimeType || "image/jpeg" };
      })()
    : null;

  const isEdit = req.mode === "edit" && Boolean(normalizedSource || req.previousInteractionId);
  const fullPrompt = isEdit
    ? buildEditPrompt({
        userInstruction: req.prompt,
        newProductNames: refImages.map((r) => r.name),
        hasSourceImage: Boolean(normalizedSource),
        isChainedTurn: Boolean(req.previousInteractionId && !normalizedSource),
      })
    : buildGeneratePrompt({
        userInstruction: req.prompt,
        theme: req.theme,
        headline: req.headline,
        highlight: req.highlight,
        discountBadge: req.discountBadge,
        couponCode: req.couponCode,
        aspectRatio,
        productNames: refImages.map((r) => r.name),
        hasStyleReference: Boolean(normalizedStyleRef),
        variationSeed: req.variationSeed,
      });

  let lastReason = "تعذر توليد أو تعديل الصورة بالذكاء الاصطناعي السحابي حالياً.";
  let quotaBlocked = false;

  const skipGemini =
    !apiKey || (geminiPixelQuotaKey === keyPrefix && Date.now() < geminiPixelQuotaUntil);

  // Build inline images array for full-context requests
  const inlineImagesForFullCall: Array<{ data: string; mimeType: string }> = [];
  if (isEdit && normalizedSource) {
    inlineImagesForFullCall.push(normalizedSource);
  } else if (!isEdit && normalizedStyleRef) {
    inlineImagesForFullCall.push(normalizedStyleRef);
  }
  for (const r of refImages) {
    inlineImagesForFullCall.push({ data: r.data, mimeType: r.mimeType });
  }

  // =========================================================================
  // TIER 1: Gemini Native Image Generation & Multi-Turn Editing (Interactions API)
  // =========================================================================
  if (apiKey && !skipGemini) {
    // 1A: If editing an existing Nano Banana 2.1 interaction, try chained multi-turn edit FIRST!
    if (isEdit && req.previousInteractionId) {
      try {
        const chainedBlocks: Array<Record<string, unknown>> = [
          { type: "text", text: buildEditPrompt({
            userInstruction: req.prompt,
            newProductNames: refImages.map((r) => r.name),
            hasSourceImage: Boolean(normalizedSource),
            isChainedTurn: true,
          }) },
        ];
        for (const r of refImages) {
          chainedBlocks.push({ type: "image", data: r.data, mime_type: r.mimeType });
        }
        const res = await fetch(GEMINI_INTERACTIONS_URL, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": apiKey,
            "Api-Revision": GEMINI_API_REVISION,
          },
          body: JSON.stringify({
            model: "gemini-nano-banana-2.1",
            store: true,
            previous_interaction_id: req.previousInteractionId,
            input: chainedBlocks,
            response_format: {
              type: "image",
              aspect_ratio: aspectRatio,
              image_size: imageSize,
            },
          }),
          signal: AbortSignal.timeout(45_000),
        });
        if (res.ok) {
          const payload = await res.json();
          const extracted = extractImageAndMetaFromGeminiResponse(payload);
          if (extracted?.data) {
            return {
              ok: true,
              image: {
                dataUrl: `data:${extracted.mimeType};base64,${extracted.data}`,
                base64: extracted.data,
                mimeType: extracted.mimeType,
                ext: toExt(extracted.mimeType),
                engine: "Gemini Nano Banana 2.1",
                interactionId: extracted.interactionId,
                aspectRatio,
                mode: "edit",
                prompt: req.prompt,
                productIds: req.productIds,
                note: extracted.textNote,
              },
            };
          }
        }
      } catch {
        // Fall through seamlessly to direct image-in-input editing below
      }
    }

    // 1B: Direct Interactions API with explicit image(s) in input
    const interactionInput: Array<Record<string, unknown>> = [{ type: "text", text: fullPrompt }];
    for (const img of inlineImagesForFullCall) {
      interactionInput.push({ type: "image", data: img.data, mime_type: img.mimeType });
    }

    let interactionsSchemaRejected = false;

    for (const model of DESIGN_IMAGE_MODELS) {
      // Skip flash-lite-image when doing multi-reference or surgical editing unless earlier models failed
      try {
        const res = await fetch(GEMINI_INTERACTIONS_URL, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": apiKey,
            "Api-Revision": GEMINI_API_REVISION,
          },
          body: JSON.stringify({
            model,
            store: true,
            input: interactionInput,
            response_format: {
              type: "image",
              aspect_ratio: aspectRatio,
              image_size: imageSize,
            },
          }),
          signal: AbortSignal.timeout(45_000),
        });

        if (!res.ok) {
          const errBody = await res.text().catch(() => "");
          lastReason = `Gemini Image (${res.status}): ${errBody.slice(0, 180)}`;
          if (res.status === 429 && (errBody.includes("limit: 0") || errBody.includes("RESOURCE_EXHAUSTED"))) {
            quotaBlocked = true;
            geminiPixelQuotaKey = keyPrefix;
            geminiPixelQuotaUntil = Date.now() + 3 * 60_000;
            break;
          }
          if (res.status === 401 || res.status === 403) break;
          if (res.status === 404 || res.status === 400) {
            interactionsSchemaRejected = true;
          }
          continue;
        }

        const payload = await res.json();
        const extracted = extractImageAndMetaFromGeminiResponse(payload);
        if (extracted?.data) {
          return {
            ok: true,
            image: {
              dataUrl: `data:${extracted.mimeType};base64,${extracted.data}`,
              base64: extracted.data,
              mimeType: extracted.mimeType,
              ext: toExt(extracted.mimeType),
              engine: niceEngineName(model),
              interactionId: extracted.interactionId,
              aspectRatio,
              mode: isEdit ? "edit" : "generate",
              prompt: req.prompt,
              productIds: req.productIds,
              note: extracted.textNote,
            },
          };
        }
      } catch (err: any) {
        lastReason = err?.message || "انتهت مهلة التوليد من Gemini";
      }
    }

    // 1C: Classic generateContent endpoint fallback (if Interactions returned 400/404 and key is not quota-blocked)
    if (interactionsSchemaRejected && !quotaBlocked) {
      const classicParts: Array<Record<string, unknown>> = [{ text: fullPrompt }];
      for (const img of inlineImagesForFullCall) {
        classicParts.push({ inline_data: { mime_type: img.mimeType, data: img.data } });
      }
      for (const model of DESIGN_IMAGE_MODELS) {
        try {
          const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
          const res = await fetch(url, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "x-goog-api-key": apiKey,
            },
            body: JSON.stringify({
              contents: [{ role: "user", parts: classicParts }],
              generationConfig: {
                responseModalities: ["TEXT", "IMAGE"],
                imageConfig: { aspectRatio },
              },
            }),
            signal: AbortSignal.timeout(45_000),
          });
          if (!res.ok) {
            const errBody = await res.text().catch(() => "");
            if (res.status === 429 && (errBody.includes("limit: 0") || errBody.includes("RESOURCE_EXHAUSTED"))) {
              quotaBlocked = true;
              geminiPixelQuotaKey = keyPrefix;
              geminiPixelQuotaUntil = Date.now() + 3 * 60_000;
              break;
            }
            if (res.status === 401 || res.status === 403) break;
            continue;
          }
          const payload = await res.json();
          const extracted = extractImageAndMetaFromGeminiResponse(payload);
          if (extracted?.data) {
            return {
              ok: true,
              image: {
                dataUrl: `data:${extracted.mimeType};base64,${extracted.data}`,
                base64: extracted.data,
                mimeType: extracted.mimeType,
                ext: toExt(extracted.mimeType),
                engine: niceEngineName(model),
                interactionId: null,
                aspectRatio,
                mode: isEdit ? "edit" : "generate",
                prompt: req.prompt,
                productIds: req.productIds,
                note: extracted.textNote,
              },
            };
          }
        } catch {
          continue;
        }
      }
    }
  } else if (apiKey && skipGemini) {
    quotaBlocked = true;
    lastReason = "مفتاح Gemini الحالي وصل للحد المجاني لإنشاء الصور (Free Tier limit: 0).";
  }

  // =========================================================================
  // TIER 2: Forge Image Service (MODEL_GPT_IMAGE_2 + MODEL_GEMINI_3_1_FLASH_IMAGE)
  // =========================================================================
  if (ENV.forgeApiUrl && ENV.forgeApiKey && Date.now() >= forgeImageUnavailableUntil) {
    const baseUrl = ENV.forgeApiUrl.endsWith("/") ? ENV.forgeApiUrl : `${ENV.forgeApiUrl}/`;
    const fullUrl = new URL("images.v1.ImageService/GenerateImage", baseUrl).toString();
    const forgeOriginalImages = inlineImagesForFullCall.map((img) => ({
      b64Json: img.data,
      mimeType: img.mimeType,
    }));

    for (const candidate of FORGE_IMAGE_MODELS) {
      try {
        const response = await fetch(fullUrl, {
          method: "POST",
          headers: {
            accept: "application/json",
            "content-type": "application/json",
            "connect-protocol-version": "1",
            authorization: `Bearer ${ENV.forgeApiKey}`,
          },
          body: JSON.stringify({
            prompt: fullPrompt,
            original_images: forgeOriginalImages,
            model: candidate.model,
            ...(candidate.quality ? { quality: candidate.quality } : {}),
          }),
          signal: AbortSignal.timeout(45_000),
        });

        if (response.ok) {
          const result = (await response.json()) as {
            image?: { b64Json?: string; mimeType?: string };
          };
          if (result?.image?.b64Json) {
            const mimeType = result.image.mimeType || "image/png";
            return {
              ok: true,
              image: {
                dataUrl: `data:${mimeType};base64,${result.image.b64Json}`,
                base64: result.image.b64Json,
                mimeType,
                ext: toExt(mimeType),
                engine: candidate.label,
                interactionId: null,
                aspectRatio,
                mode: isEdit ? "edit" : "generate",
                prompt: req.prompt,
                productIds: req.productIds,
              },
            };
          }
        } else {
          const forgeErr = await response.text().catch(() => "");
          lastReason = `Forge Image (${response.status}): ${forgeErr.slice(0, 160)}`;
          if (response.status === 401 || response.status === 403) {
            forgeImageUnavailableUntil = Date.now() + 5 * 60_000;
            break;
          }
          if (response.status === 429 || forgeErr.includes("exhausted")) {
            quotaBlocked = true;
            forgeImageUnavailableUntil = Date.now() + 3 * 60_000;
            break;
          }
        }
      } catch (err: any) {
        lastReason = err?.message || "انتهت مهلة خدمة توليد الصور";
      }
    }
  }

  return {
    ok: false,
    reason: quotaBlocked
      ? "مفتاح Gemini الحالي على الباقة المجانية (limit: 0 لنماذج توليد الصور). فعّل الفوترة (Pay-as-you-go) في Google AI Studio لنفس المفتاح لفتح التوليد والتعديل الاحترافي الكامل (Nano Banana 2.1 / Gemini 3 Pro Image)."
      : lastReason,
    quotaBlocked,
  };
}
