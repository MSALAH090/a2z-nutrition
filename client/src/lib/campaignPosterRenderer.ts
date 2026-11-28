import type {
  AiPosterBadgeStyle,
  AiPosterBlueprint,
  AiPosterComposition,
  AiPosterFx,
  AiPosterStaging,
  HomeCampaignConfig,
  HomeCampaignThemeId,
} from "@shared/aiCommanderTypes";
import { resolvePrebuiltProductCutoutUrl } from "@/lib/studioCutoutEngine";

export interface PosterProductSource {
  id: number;
  name: string;
  imageUrl: string;
  nicheImageUrl?: string | null;
}

export interface RenderedCampaignPoster {
  dataUrl: string;
  base64: string;
  mimeType: "image/jpeg";
  ext: "jpg";
  conceptNameAr: string;
}

export interface RenderPosterOptions {
  blueprint?: AiPosterBlueprint | null;
  creativeDirection?: string;
  variationSeed?: number;
}

interface PaletteSpec {
  bgTop: string;
  bgMid: string;
  bgBottom: string;
  accentHex: string;
  secondaryHex: string;
  glowHex: string;
  badgeFill: string;
  badgeText: string;
  watermark: string;
}

const THEME_PALETTES: Record<HomeCampaignThemeId, PaletteSpec> = {
  black_friday: {
    bgTop: "#20060a",
    bgMid: "#0d0609",
    bgBottom: "#050507",
    accentHex: "#f5c542",
    secondaryHex: "#ef4444",
    glowHex: "#ef4444",
    badgeFill: "#dc2626",
    badgeText: "#ffffff",
    watermark: "BLACK FRIDAY",
  },
  ramadan_gold: {
    bgTop: "#1a1408",
    bgMid: "#091511",
    bgBottom: "#050708",
    accentHex: "#f6c95b",
    secondaryHex: "#10b981",
    glowHex: "#f6c95b",
    badgeFill: "#d97706",
    badgeText: "#140d02",
    watermark: "RAMADAN GOLD",
  },
  summer_ember: {
    bgTop: "#261206",
    bgMid: "#120a07",
    bgBottom: "#060608",
    accentHex: "#fb923c",
    secondaryHex: "#facc15",
    glowHex: "#fb923c",
    badgeFill: "#ea580c",
    badgeText: "#ffffff",
    watermark: "SUMMER SHRED",
  },
  flash_sale: {
    bgTop: "#211905",
    bgMid: "#14070e",
    bgBottom: "#050507",
    accentHex: "#facc15",
    secondaryHex: "#f43f5e",
    glowHex: "#facc15",
    badgeFill: "#eab308",
    badgeText: "#140e02",
    watermark: "FLASH SALE",
  },
  platinum_noir: {
    bgTop: "#171d28",
    bgMid: "#0c1017",
    bgBottom: "#050608",
    accentHex: "#e2e8f0",
    secondaryHex: "#94a3b8",
    glowHex: "#cbd5e1",
    badgeFill: "#e2e8f0",
    badgeText: "#090c12",
    watermark: "PLATINUM VIP",
  },
  default: {
    bgTop: "#1f1709",
    bgMid: "#0d0c10",
    bgBottom: "#050608",
    accentHex: "#f2ca50",
    secondaryHex: "#d97706",
    glowHex: "#f2ca50",
    badgeFill: "#f2ca50",
    badgeText: "#171102",
    watermark: "SOLE ELITE",
  },
};

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace("#", "").trim();
  if (clean.length !== 6) return `rgba(245, 197, 66, ${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) {
    return `rgba(245, 197, 66, ${alpha})`;
  }
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/**
 * Smart Arabic & English creative prompt interpreter used whenever Gemini Art Director is offline
 * so EVERY click of "ابتكار تصميم جديد" or ANY custom Arabic description ALWAYS generates a
 * dramatically distinct, tailor-made luxury poster!
 */
export function buildLocalCreativeBlueprint(
  campaign: HomeCampaignConfig,
  creativeDirection = "",
  variationSeed = 0
): AiPosterBlueprint {
  const base = THEME_PALETTES[campaign.theme] || THEME_PALETTES.default;
  const text = creativeDirection.toLowerCase();

  const compositions: AiPosterComposition[] = [
    "obsidian_arch",
    "diagonal_slash",
    "monolith_spotlight",
    "cosmic_halo",
    "royal_frame",
    "floating_kinetic",
    "twin_pillars",
    "hero_pedestal",
  ];
  const badgeStyles: AiPosterBadgeStyle[] = [
    "metallic_seal",
    "ribbon_tag",
    "diamond_crest",
    "minimal_pill",
  ];
  const stagings: AiPosterStaging[] = ["trio_v", "solo_giant", "duo_power", "cascade_stagger"];
  const conceptTitles = [
    "القوس الذهبي الفاخر",
    "الوميض السينمائي الحاد",
    "منصة البازلت الملكية",
    "الهالة الكونية الذهبية",
    "الإطار الملكي للنخبة",
    "الإضاءة الحركية العائمة",
    "أعمدة الأوبسيديان الفاخرة",
    "مسرح العرض الاستوديو",
  ];

  const idx = Math.abs(variationSeed) % compositions.length;
  let composition = compositions[idx];
  let staging: AiPosterStaging = stagings[Math.abs(variationSeed) % stagings.length];
  let badgeStyle = badgeStyles[Math.abs(variationSeed) % badgeStyles.length];
  let typographyLayout: AiPosterBlueprint["typographyLayout"] =
    variationSeed % 3 === 1
      ? "top_bold_bottom_code"
      : variationSeed % 3 === 2
        ? "split_cinematic"
        : "bottom_editorial";
  let backdropStyle: AiPosterBlueprint["backdropStyle"] = "smoke_studio";
  let conceptNameAr = conceptTitles[idx];
  let watermarkText = base.watermark;

  const palette = {
    bgTop: base.bgTop,
    bgMid: base.bgMid,
    bgBottom: base.bgBottom,
    accentHex: base.accentHex,
    secondaryHex: base.secondaryHex,
    glowHex: base.glowHex,
    badgeFill: base.badgeFill,
    badgeText: base.badgeText,
  };

  const fxSet = new Set<AiPosterFx>();
  if (idx % 2 === 0) fxSet.add("gold_rings");
  else fxSet.add("diamond_sparkles");
  fxSet.add("lens_flare");

  // Interpret Arabic / English visual keywords directly from the owner's prompt
  if (/نار|لهب|حريق|جمر|بركان|fire|flame|ember|lava/.test(text)) {
    palette.bgTop = "#2a0905";
    palette.bgMid = "#130607";
    palette.accentHex = "#f59e0b";
    palette.secondaryHex = "#ef4444";
    palette.glowHex = "#f97316";
    palette.badgeFill = "#dc2626";
    palette.badgeText = "#ffffff";
    backdropStyle = "crimson_ember";
    fxSet.add("fire_embers");
    fxSet.add("smoke_mist");
    conceptNameAr = "لهب النار والذهب السينمائي";
    watermarkText = "IGNITE POWER";
  }

  if (/أزرق|ازرق|ثلج|جليد|بارد|سماوي|ice|blue|frost|cyan/.test(text)) {
    palette.bgTop = "#071c2e";
    palette.bgMid = "#07101c";
    palette.accentHex = "#38bdf8";
    palette.secondaryHex = "#e0f2fe";
    palette.glowHex = "#0ea5e9";
    palette.badgeFill = "#0284c7";
    palette.badgeText = "#ffffff";
    backdropStyle = "ice_crystal";
    fxSet.add("diamond_sparkles");
    fxSet.add("laser_beams");
    conceptNameAr = "الطاقة الثلجية الكريستالية";
    watermarkText = "ICE SHRED";
  }

  if (/أخضر|اخضر|زمرد|طبيع|غاب|emerald|green/.test(text)) {
    palette.bgTop = "#062119";
    palette.bgMid = "#06120e";
    palette.accentHex = "#34d399";
    palette.secondaryHex = "#f6c95b";
    palette.glowHex = "#10b981";
    palette.badgeFill = "#059669";
    palette.badgeText = "#ffffff";
    conceptNameAr = "الزمرد الملكي الفاخر";
    watermarkText = "PURE ELITE";
  }

  if (/أحمر|احمر|قرمزي|دموي|red|crimson/.test(text)) {
    palette.bgTop = "#29050b";
    palette.bgMid = "#120508";
    palette.accentHex = "#f43f5e";
    palette.secondaryHex = "#f5c542";
    palette.glowHex = "#ef4444";
    palette.badgeFill = "#e11d48";
    palette.badgeText = "#ffffff";
    backdropStyle = "crimson_ember";
    fxSet.add("laser_beams");
    conceptNameAr = "الهالة القرمزية النارية";
  }

  if (/بنفسجي|موف|أرجواني|purple|violet|neon/.test(text)) {
    palette.bgTop = "#1b092b";
    palette.bgMid = "#0d0717";
    palette.accentHex = "#c084fc";
    palette.secondaryHex = "#f472b6";
    palette.glowHex = "#a855f7";
    palette.badgeFill = "#9333ea";
    palette.badgeText = "#ffffff";
    backdropStyle = "neon_laser";
    fxSet.add("laser_beams");
    fxSet.add("geometric_grid");
    conceptNameAr = "نيون الأرجواني المستقبلي";
    watermarkText = "CYBER DROP";
  }

  if (/برق|صاعق|كهرب|شحن|طاقة|lightning|thunder|volt|electric/.test(text)) {
    fxSet.add("lightning_bolts");
    fxSet.add("lens_flare");
    composition = "diagonal_slash";
    conceptNameAr = "صاعقة الطاقة القصوى";
    watermarkText = "HIGH VOLTAGE";
  }

  if (/ليزر|أشعة|اشعه|شعاع|laser|beam/.test(text)) {
    fxSet.add("laser_beams");
    fxSet.add("geometric_grid");
    backdropStyle = "neon_laser";
  }

  if (/صخر|بازلت|حجر|رخام|جبل|rock|basalt|stone|marble/.test(text)) {
    backdropStyle = "volcanic_rock";
    fxSet.add("basalt_cracks");
    composition = "monolith_spotlight";
    conceptNameAr = "صخر البازلت البركاني الذهبي";
  }

  if (/رمضان|هلال|فانوس|عيد|ramadan|crescent|eid/.test(text) || campaign.theme === "ramadan_gold") {
    backdropStyle = "ramadan_nights";
    fxSet.add("crescent_lantern");
    fxSet.add("diamond_sparkles");
    composition = "obsidian_arch";
    conceptNameAr = "ليالي رمضان والذهب الملكي";
    watermarkText = "RAMADAN";
  }

  if (/فضي|بلاتين|أبيض|ابيض|silver|platinum/.test(text)) {
    palette.bgTop = "#181e2a";
    palette.accentHex = "#e2e8f0";
    palette.secondaryHex = "#94a3b8";
    palette.glowHex = "#f1f5f9";
    palette.badgeFill = "#e2e8f0";
    palette.badgeText = "#090c12";
    conceptNameAr = "إصدار البلاتينيوم الفاخر";
  }

  if (/ذهب|ملكي|فخم|تاج|gold|royal|luxury/.test(text)) {
    palette.accentHex = "#f5c542";
    fxSet.add("gold_rings");
    fxSet.add("diamond_sparkles");
    if (!/صخر|برق|رمضان/.test(text)) {
      composition = variationSeed % 2 === 0 ? "royal_frame" : "cosmic_halo";
    }
  }

  if (/دخان|ضباب|غموض|سينما|smoke|mist|cinematic/.test(text)) {
    fxSet.add("smoke_mist");
    fxSet.add("lens_flare");
  }

  if (/مينيمال|بسيط|هادئ|هادي|نظيف|نضيف|minimal|clean/.test(text)) {
    backdropStyle = "luxury_minimal";
    composition = "royal_frame";
    badgeStyle = "minimal_pill";
    fxSet.clear();
    fxSet.add("lens_flare");
    conceptNameAr = "الأناقة الملكية الهادئة";
  }

  if (/علبة واحدة|علبه واحده|منتج واحد|فقط|solo|single|1\s*bottle/.test(text)) {
    staging = "solo_giant";
  } else if (/علبتين|منتجين|اثنين|اتنين|duo|two/.test(text)) {
    staging = "duo_power";
  } else if (/3\s*علب|ثلاث|تلات|باقة|باقه|bundle|trio/.test(text)) {
    staging = "trio_v";
  }

  // Extract explicit percentage or coupon if owner wrote one directly in the creative box
  const pctMatch = creativeDirection.match(/(\d{1,2})\s*%/);
  const badgeOverride = pctMatch ? `خصم ${pctMatch[1]}%` : undefined;

  return {
    conceptNameAr,
    composition,
    staging,
    backdropStyle,
    fx: Array.from(fxSet).slice(0, 4),
    badgeStyle,
    typographyLayout,
    watermarkText,
    palette,
    badgeOverride,
    variationSeed,
  };
}

function loadImageSafe(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (!src) {
      resolve(null);
      return;
    }
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function loadSvgOverlay(svgInnerMarkup: string, w: number, h: number): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const fullSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${svgInnerMarkup}</svg>`;
    const blob = new Blob([fullSvg], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(null);
    };
    img.src = url;
  });
}

function resolveBestCutoutUrl(prod: PosterProductSource): string {
  const niche = (prod.nicheImageUrl || "").trim();
  const cleanNiche = niche.split("?")[0]?.toLowerCase() || "";
  if (
    niche &&
    (niche.startsWith("data:image/png") || cleanNiche.endsWith(".png") || cleanNiche.endsWith(".webp"))
  ) {
    return niche;
  }
  return resolvePrebuiltProductCutoutUrl(prod.imageUrl) || prod.imageUrl;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function seededRand(seed: number): () => number {
  let s = (seed + 1337) >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
}

function drawFourPointStar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  outerR: number,
  innerR: number
) {
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const angle = (i * Math.PI) / 4;
    const px = x + Math.cos(angle) * r;
    const py = y + Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
}

function drawCompositionArchitecture(
  ctx: CanvasRenderingContext2D,
  bp: AiPosterBlueprint,
  W: number,
  H: number,
  stageY: number
) {
  const { accentHex, secondaryHex, glowHex } = bp.palette;

  ctx.save();
  if (bp.composition === "obsidian_arch") {
    // Sculptural illuminated luxury architectural arch framing the product stage
    const archW = W * 0.72;
    const archX = (W - archW) / 2;
    const archTop = H * 0.13;
    const archBottom = stageY + 12;
    const r = archW / 2;

    const archGlow = ctx.createRadialGradient(W * 0.5, archTop + r * 0.75, 40, W * 0.5, archTop + r, archW * 0.8);
    archGlow.addColorStop(0, hexToRgba(glowHex, 0.36));
    archGlow.addColorStop(0.6, hexToRgba(secondaryHex, 0.12));
    archGlow.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = archGlow;
    ctx.beginPath();
    ctx.arc(W * 0.5, archTop + r, r, Math.PI, 0, false);
    ctx.lineTo(archX + archW, archBottom);
    ctx.lineTo(archX, archBottom);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = hexToRgba(accentHex, 0.72);
    ctx.lineWidth = 3;
    ctx.shadowColor = hexToRgba(accentHex, 0.8);
    ctx.shadowBlur = 22;
    ctx.stroke();

    // Inner hairline double arch
    ctx.shadowBlur = 0;
    ctx.strokeStyle = hexToRgba(accentHex, 0.25);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(W * 0.5, archTop + r, r - 18, Math.PI, 0, false);
    ctx.lineTo(archX + archW - 18, archBottom);
    ctx.lineTo(archX + 18, archBottom);
    ctx.closePath();
    ctx.stroke();
  } else if (bp.composition === "diagonal_slash") {
    // High-energy kinetic diagonal luxury light slash cutting through obsidian space
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(W * 0.78, 0);
    ctx.lineTo(W, 0);
    ctx.lineTo(W * 0.34, H * 0.82);
    ctx.lineTo(W * 0.08, H * 0.82);
    ctx.closePath();
    const slash = ctx.createLinearGradient(W, 0, 0, H * 0.82);
    slash.addColorStop(0, hexToRgba(accentHex, 0.34));
    slash.addColorStop(0.5, hexToRgba(secondaryHex, 0.22));
    slash.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = slash;
    ctx.fill();

    // Twin razor-sharp accent borders along the diagonal slash
    ctx.strokeStyle = hexToRgba(accentHex, 0.8);
    ctx.lineWidth = 3;
    ctx.shadowColor = hexToRgba(accentHex, 0.8);
    ctx.shadowBlur = 18;
    ctx.beginPath();
    ctx.moveTo(W * 0.78, 0);
    ctx.lineTo(W * 0.08, H * 0.82);
    ctx.stroke();

    ctx.strokeStyle = hexToRgba(secondaryHex, 0.65);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(W * 0.96, 0);
    ctx.lineTo(W * 0.28, H * 0.82);
    ctx.stroke();
    ctx.restore();
  } else if (bp.composition === "monolith_spotlight") {
    // Dramatic dark monolithic stone slab rising behind the hero product with backlit edge halo
    const mW = W * 0.54;
    const mH = H * 0.62;
    const mX = (W - mW) / 2;
    const mY = stageY - mH + 14;

    ctx.shadowColor = hexToRgba(glowHex, 0.65);
    ctx.shadowBlur = 55;
    const monolithGrad = ctx.createLinearGradient(mX, mY, mX + mW, mY + mH);
    monolithGrad.addColorStop(0, "#1c1f28");
    monolithGrad.addColorStop(0.5, "#0d0f15");
    monolithGrad.addColorStop(1, "#06070a");
    drawRoundedRect(ctx, mX, mY, mW, mH, 16);
    ctx.fillStyle = monolithGrad;
    ctx.fill();

    ctx.shadowBlur = 0;
    ctx.strokeStyle = hexToRgba(accentHex, 0.6);
    ctx.lineWidth = 2.5;
    ctx.stroke();
  } else if (bp.composition === "cosmic_halo") {
    // Concentric luminous celestial brushed-gold rings radiating behind the centerpiece
    const cx = W * 0.5;
    const cy = H * 0.44;
    for (const [radius, lw, alpha] of [
      [310, 2.5, 0.55],
      [260, 1.5, 0.28],
      [210, 4, 0.78],
      [160, 1.2, 0.22],
    ]) {
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.strokeStyle = hexToRgba(accentHex, alpha);
      ctx.lineWidth = lw;
      ctx.shadowColor = hexToRgba(glowHex, 0.75);
      ctx.shadowBlur = lw > 2 ? 24 : 8;
      ctx.stroke();
    }
    ctx.shadowBlur = 0;
  } else if (bp.composition === "royal_frame") {
    // Haute-horlogerie / luxury perfume double gold editorial frame with corner chevrons
    const m = 34;
    ctx.strokeStyle = hexToRgba(accentHex, 0.55);
    ctx.lineWidth = 2;
    ctx.strokeRect(m, m, W - m * 2, H - m * 2);
    ctx.strokeStyle = hexToRgba(accentHex, 0.2);
    ctx.lineWidth = 1;
    ctx.strokeRect(m + 12, m + 12, W - (m + 12) * 2, H - (m + 12) * 2);

    // Ornate bright corner brackets
    ctx.strokeStyle = accentHex;
    ctx.lineWidth = 4;
    const c = 44;
    const corners: Array<[number, number, number, number]> = [
      [m, m, 1, 1],
      [W - m, m, -1, 1],
      [m, H - m, 1, -1],
      [W - m, H - m, -1, -1],
    ];
    for (const [cx, cy, dx, dy] of corners) {
      ctx.beginPath();
      ctx.moveTo(cx, cy + dy * c);
      ctx.lineTo(cx, cy);
      ctx.lineTo(cx + dx * c, cy);
      ctx.stroke();
    }
  } else if (bp.composition === "twin_pillars") {
    // Flanking sculptural obsidian & gold vertical museum columns framing the products
    for (const side of [0, 1]) {
      const px = side === 0 ? 48 : W - 148;
      const colGrad = ctx.createLinearGradient(px, 0, px + 100, 0);
      colGrad.addColorStop(0, "rgba(18, 20, 28, 0.85)");
      colGrad.addColorStop(0.5, "rgba(32, 34, 44, 0.45)");
      colGrad.addColorStop(1, "rgba(10, 12, 16, 0.85)");
      ctx.fillStyle = colGrad;
      ctx.fillRect(px, 90, 100, stageY - 90);

      ctx.strokeStyle = hexToRgba(accentHex, 0.55);
      ctx.lineWidth = 2;
      ctx.beginPath();
      const edgeX = side === 0 ? px + 100 : px;
      ctx.moveTo(edgeX, 90);
      ctx.lineTo(edgeX, stageY);
      ctx.stroke();
    }
  } else if (bp.composition === "floating_kinetic") {
    // Dramatic backlit neon/gold oval levitation portal
    const cx = W * 0.5;
    const cy = H * 0.45;
    const portal = ctx.createRadialGradient(cx, cy, 20, cx, cy, 340);
    portal.addColorStop(0, hexToRgba(glowHex, 0.48));
    portal.addColorStop(0.45, hexToRgba(secondaryHex, 0.22));
    portal.addColorStop(0.85, "rgba(0,0,0,0)");
    ctx.fillStyle = portal;
    ctx.fillRect(0, 0, W, H);

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-0.18);
    ctx.strokeStyle = hexToRgba(accentHex, 0.65);
    ctx.lineWidth = 3;
    ctx.shadowColor = hexToRgba(accentHex, 0.8);
    ctx.shadowBlur = 20;
    ctx.beginPath();
    ctx.ellipse(0, 0, 360, 130, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  } else {
    // hero_pedestal: classic dramatic overhead V-spotlight beam
    ctx.beginPath();
    ctx.moveTo(W * 0.34, 0);
    ctx.lineTo(W * 0.66, 0);
    ctx.lineTo(W * 0.94, stageY + 40);
    ctx.lineTo(W * 0.06, stageY + 40);
    ctx.closePath();
    const cone = ctx.createLinearGradient(0, 0, 0, stageY + 40);
    cone.addColorStop(0, hexToRgba(glowHex, 0.38));
    cone.addColorStop(0.55, hexToRgba(secondaryHex, 0.14));
    cone.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = cone;
    ctx.fill();
  }
  ctx.restore();
}

function drawProceduralFx(
  ctx: CanvasRenderingContext2D,
  bp: AiPosterBlueprint,
  W: number,
  H: number,
  stageY: number
) {
  const rand = seededRand(bp.variationSeed * 97 + bp.composition.length * 13);
  const { accentHex, secondaryHex, glowHex } = bp.palette;

  for (const fx of bp.fx) {
    ctx.save();
    if (fx === "fire_embers") {
      // Glowing rising fire horizon + luminous floating embers
      const fireBase = ctx.createRadialGradient(W * 0.5, stageY + 30, 30, W * 0.5, stageY - 60, W * 0.62);
      fireBase.addColorStop(0, "rgba(251, 146, 60, 0.52)");
      fireBase.addColorStop(0.42, "rgba(239, 68, 68, 0.24)");
      fireBase.addColorStop(1, "rgba(0, 0, 0, 0)");
      ctx.fillStyle = fireBase;
      ctx.fillRect(0, 0, W, H);

      for (let i = 0; i < 65; i++) {
        const ex = rand() * W;
        const ey = stageY - rand() * (stageY * 0.85) + 40;
        const r = 1.5 + rand() * 4.5;
        ctx.globalAlpha = 0.25 + rand() * 0.75;
        ctx.fillStyle = i % 3 === 0 ? "#fef08a" : i % 2 === 0 ? "#fb923c" : "#ef4444";
        ctx.shadowColor = "#f97316";
        ctx.shadowBlur = 12;
        ctx.beginPath();
        ctx.ellipse(ex, ey, r, r * (1.2 + rand() * 1.4), (rand() - 0.5) * 0.7, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (fx === "lightning_bolts") {
      // High-voltage jagged glowing electric bolts flanking the hero
      const drawBolt = (startX: number, startY: number, endX: number, endY: number, segments: number) => {
        ctx.beginPath();
        ctx.moveTo(startX, startY);
        for (let s = 1; s < segments; s++) {
          const t = s / segments;
          const bx = startX + (endX - startX) * t + (rand() - 0.5) * 95;
          const by = startY + (endY - startY) * t + (rand() - 0.5) * 28;
          ctx.lineTo(bx, by);
        }
        ctx.lineTo(endX, endY);
        ctx.strokeStyle = hexToRgba(accentHex, 0.9);
        ctx.lineWidth = 4;
        ctx.shadowColor = glowHex;
        ctx.shadowBlur = 24;
        ctx.stroke();

        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 1.5;
        ctx.shadowBlur = 8;
        ctx.stroke();
      };
      drawBolt(W * 0.14, 0, W * 0.26, stageY - 20, 10);
      drawBolt(W * 0.86, 0, W * 0.74, stageY - 40, 10);
      drawBolt(W * 0.52, 0, W * 0.48, H * 0.34, 6);
    } else if (fx === "laser_beams") {
      // Crossing kinetic volumetric laser beams
      ctx.globalCompositeOperation = "screen";
      for (let i = 0; i < 4; i++) {
        const y1 = 80 + rand() * 260;
        const y2 = 240 + rand() * 440;
        const x1 = i % 2 === 0 ? 0 : W;
        const x2 = i % 2 === 0 ? W : 0;
        ctx.strokeStyle = hexToRgba(i % 2 === 0 ? accentHex : secondaryHex, 0.42);
        ctx.lineWidth = 2 + rand() * 3;
        ctx.shadowColor = i % 2 === 0 ? accentHex : secondaryHex;
        ctx.shadowBlur = 18;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
      }
    } else if (fx === "crescent_lantern") {
      // Luminous Ramadan golden crescent moon + twin suspended ornate silhouettes
      const cx = W * 0.5;
      const cy = H * 0.25;
      ctx.shadowColor = hexToRgba(accentHex, 0.7);
      ctx.shadowBlur = 30;
      ctx.fillStyle = hexToRgba(accentHex, 0.34);
      ctx.beginPath();
      ctx.arc(cx, cy, 118, 0, Math.PI * 2);
      ctx.fill();

      ctx.shadowBlur = 0;
      ctx.fillStyle = bp.palette.bgTop;
      ctx.beginPath();
      ctx.arc(cx + 38, cy - 18, 102, 0, Math.PI * 2);
      ctx.fill();

      // Delicate hanging lantern cords & glowing golden diamond lanterns
      for (const [lx, ly] of [
        [W * 0.14, 210],
        [W * 0.86, 250],
      ]) {
        ctx.strokeStyle = hexToRgba(accentHex, 0.5);
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(lx, 0);
        ctx.lineTo(lx, ly - 24);
        ctx.stroke();

        ctx.fillStyle = hexToRgba(accentHex, 0.72);
        ctx.shadowColor = accentHex;
        ctx.shadowBlur = 22;
        ctx.beginPath();
        ctx.moveTo(lx, ly - 26);
        ctx.lineTo(lx + 18, ly);
        ctx.lineTo(lx, ly + 28);
        ctx.lineTo(lx - 18, ly);
        ctx.closePath();
        ctx.fill();
      }
    } else if (fx === "smoke_mist") {
      // Layered atmospheric studio dry-ice mist clouds near the plinth
      for (let i = 0; i < 7; i++) {
        const mx = (i / 6) * W;
        const my = stageY - 10 + (rand() - 0.5) * 90;
        const mr = 140 + rand() * 140;
        const cloud = ctx.createRadialGradient(mx, my, 10, mx, my, mr);
        cloud.addColorStop(0, hexToRgba(glowHex, 0.16));
        cloud.addColorStop(0.5, "rgba(255, 255, 255, 0.06)");
        cloud.addColorStop(1, "rgba(0, 0, 0, 0)");
        ctx.fillStyle = cloud;
        ctx.beginPath();
        ctx.arc(mx, my, mr, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (fx === "gold_rings") {
      // Sculptural tilted 3D orbital gold rings sweeping behind products
      ctx.translate(W * 0.5, H * 0.47);
      for (let i = 0; i < 2; i++) {
        ctx.save();
        ctx.rotate(i === 0 ? -0.26 : 0.22);
        ctx.strokeStyle = hexToRgba(accentHex, i === 0 ? 0.55 : 0.28);
        ctx.lineWidth = i === 0 ? 2.5 : 1.5;
        ctx.shadowColor = hexToRgba(accentHex, 0.6);
        ctx.shadowBlur = 14;
        ctx.beginPath();
        ctx.ellipse(0, 0, 380 - i * 40, 115 + i * 24, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    } else if (fx === "basalt_cracks") {
      // Glowing molten mineral fissures across the volcanic dark floor/backdrop
      ctx.strokeStyle = hexToRgba(accentHex, 0.58);
      ctx.lineWidth = 2.5;
      ctx.shadowColor = glowHex;
      ctx.shadowBlur = 16;
      for (let c = 0; c < 4; c++) {
        let cx = c < 2 ? 0 : W;
        let cy = 220 + rand() * (stageY - 220);
        const dir = c < 2 ? 1 : -1;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        for (let s = 0; s < 6; s++) {
          cx += dir * (40 + rand() * 55);
          cy += (rand() - 0.45) * 70;
          ctx.lineTo(cx, cy);
        }
        ctx.stroke();
      }
    } else if (fx === "geometric_grid") {
      // Luxury architectural perspective laser grid on the studio floor
      ctx.strokeStyle = hexToRgba(accentHex, 0.16);
      ctx.lineWidth = 1.2;
      for (let i = -6; i <= 6; i++) {
        ctx.beginPath();
        ctx.moveTo(W * 0.5 + i * 42, stageY - 30);
        ctx.lineTo(W * 0.5 + i * 160, H);
        ctx.stroke();
      }
      for (let r = 0; r < 6; r++) {
        const gy = stageY + r * r * 12;
        if (gy > H) break;
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.lineTo(W, gy);
        ctx.stroke();
      }
    } else if (fx === "diamond_sparkles") {
      for (let i = 0; i < 28; i++) {
        const sx = 45 + rand() * (W - 90);
        const sy = 55 + rand() * (stageY - 40);
        const sr = 4 + rand() * 11;
        ctx.globalAlpha = 0.22 + rand() * 0.65;
        ctx.fillStyle = i % 3 === 0 ? "#ffffff" : accentHex;
        drawFourPointStar(ctx, sx, sy, sr, sr * 0.24);
      }
    } else if (fx === "lens_flare") {
      // Anamorphic luxury cinema light streak across upper horizon
      const fy = H * 0.22 + (bp.variationSeed % 3) * 40;
      const streak = ctx.createLinearGradient(0, fy, W, fy);
      streak.addColorStop(0, "rgba(0,0,0,0)");
      streak.addColorStop(0.32, hexToRgba(accentHex, 0.12));
      streak.addColorStop(0.5, hexToRgba("#ffffff", 0.35));
      streak.addColorStop(0.68, hexToRgba(accentHex, 0.12));
      streak.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = streak;
      ctx.fillRect(0, fy - 2, W, 4);
    }
    ctx.restore();
  }
}

function drawGroundedProduct(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  centerX: number,
  baseY: number,
  maxW: number,
  maxH: number,
  rimHex: string,
  alpha = 1
) {
  const scale = Math.min(maxW / Math.max(1, img.naturalWidth), maxH / Math.max(1, img.naturalHeight));
  const dw = Math.round(img.naturalWidth * scale);
  const dh = Math.round(img.naturalHeight * scale);
  const dx = Math.round(centerX - dw / 2);
  const dy = Math.round(baseY - dh);

  ctx.save();
  ctx.globalAlpha = alpha;

  // Backlit studio rim aura directly behind this specific container
  const aura = ctx.createRadialGradient(centerX, dy + dh * 0.45, dw * 0.12, centerX, dy + dh * 0.48, dw * 0.85);
  aura.addColorStop(0, hexToRgba(rimHex, 0.32));
  aura.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = aura;
  ctx.beginPath();
  ctx.arc(centerX, dy + dh * 0.48, dw * 0.85, 0, Math.PI * 2);
  ctx.fill();

  // Glossy obsidian plinth mirror reflection underneath jar
  ctx.save();
  ctx.beginPath();
  ctx.rect(dx - 20, baseY - 2, dw + 40, Math.round(dh * 0.25));
  ctx.clip();
  ctx.translate(centerX, baseY * 2 - 4);
  ctx.scale(1, -1);
  ctx.globalAlpha = 0.22 * alpha;
  ctx.filter = "blur(3px) brightness(0.72)";
  ctx.drawImage(img, -dw / 2, dy, dw, dh);
  ctx.restore();

  const reflFade = ctx.createLinearGradient(0, baseY - 2, 0, baseY + dh * 0.24);
  reflFade.addColorStop(0, "rgba(6, 6, 9, 0.16)");
  reflFade.addColorStop(0.55, "rgba(6, 6, 9, 0.84)");
  reflFade.addColorStop(1, "rgba(6, 6, 9, 1)");
  ctx.fillStyle = reflFade;
  ctx.fillRect(dx - 20, baseY - 2, dw + 40, Math.round(dh * 0.25));

  // Ground contact AO shadow directly under base
  const ao = ctx.createRadialGradient(centerX, baseY, dw * 0.08, centerX, baseY, dw * 0.62);
  ao.addColorStop(0, "rgba(0, 0, 0, 0.96)");
  ao.addColorStop(0.55, "rgba(0, 0, 0, 0.56)");
  ao.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = ao;
  ctx.beginPath();
  ctx.ellipse(centerX, baseY + 4, dw * 0.56, Math.max(12, dw * 0.11), 0, 0, Math.PI * 2);
  ctx.fill();

  // Crisp studio product cutout
  ctx.shadowColor = "rgba(0, 0, 0, 0.78)";
  ctx.shadowBlur = 30;
  ctx.shadowOffsetY = 14;
  ctx.drawImage(img, dx, dy, dw, dh);
  ctx.restore();
}

function drawDiscountBadge(
  ctx: CanvasRenderingContext2D,
  text: string,
  bp: AiPosterBlueprint,
  W: number
) {
  ctx.save();
  const label = text.slice(0, 18);
  const { badgeFill, badgeText, accentHex } = bp.palette;

  if (bp.badgeStyle === "ribbon_tag") {
    // Sleek angled luxury ribbon banner at top-right
    ctx.translate(W - 146, 152);
    ctx.rotate(0.14);
    drawRoundedRect(ctx, -108, -30, 216, 60, 14);
    ctx.fillStyle = badgeFill;
    ctx.shadowColor = "rgba(0,0,0,0.65)";
    ctx.shadowBlur = 22;
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.45)";
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.shadowBlur = 0;
    ctx.fillStyle = badgeText;
    ctx.font = '900 26px "Cairo", Arial, sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, 0, 2);
  } else if (bp.badgeStyle === "diamond_crest") {
    // Luxury rotated diamond crest medallion
    const sx = W - 122;
    const sy = 166;
    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate(Math.PI / 4);
    drawRoundedRect(ctx, -58, -58, 116, 116, 16);
    ctx.fillStyle = badgeFill;
    ctx.shadowColor = "rgba(0,0,0,0.7)";
    ctx.shadowBlur = 24;
    ctx.fill();
    ctx.strokeStyle = accentHex;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = badgeText;
    ctx.font = '900 23px "Cairo", Arial, sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, sx, sy + 2, 118);
  } else if (bp.badgeStyle === "minimal_pill") {
    ctx.font = '800 24px "Cairo", Arial, sans-serif';
    const pw = Math.max(170, Math.min(270, ctx.measureText(label).width + 52));
    const px = W - pw - 44;
    const py = 122;
    drawRoundedRect(ctx, px, py, pw, 50, 25);
    ctx.fillStyle = badgeFill;
    ctx.shadowColor = "rgba(0,0,0,0.6)";
    ctx.shadowBlur = 18;
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = badgeText;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, px + pw / 2, py + 26);
  } else {
    // metallic_seal: iconic gold/crimson luxury circular seal
    const sx = W - 118;
    const sy = 162;
    ctx.shadowColor = "rgba(0, 0, 0, 0.7)";
    ctx.shadowBlur = 26;
    ctx.beginPath();
    ctx.arc(sx, sy, 70, 0, Math.PI * 2);
    ctx.fillStyle = badgeFill;
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = "rgba(255, 255, 255, 0.5)";
    ctx.stroke();

    ctx.shadowBlur = 0;
    ctx.beginPath();
    ctx.arc(sx, sy, 60, 0, Math.PI * 2);
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = "rgba(255, 255, 255, 0.35)";
    ctx.stroke();

    ctx.fillStyle = badgeText;
    ctx.font = '900 24px "Cairo", Arial, sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, sx, sy + 2, 112);
  }
  ctx.restore();
}

/**
 * Renders a native 4:5 (928x1152) luxury campaign hero poster driven either by:
 * - A live Gemini AI Creative Art Director blueprint (including Gemini-authored SVG backdrop art!)
 * - Or our smart Arabic creative prompt interpreter with 8 distinct studio compositions
 * Composited with the store's real transparent product cutouts & razor-sharp RTL Arabic typography.
 */
export async function renderCampaignHeroPoster(
  campaign: HomeCampaignConfig,
  products: PosterProductSource[],
  options?: RenderPosterOptions
): Promise<RenderedCampaignPoster> {
  const W = 928;
  const H = 1152;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  const bp =
    options?.blueprint ||
    buildLocalCreativeBlueprint(campaign, options?.creativeDirection || "", options?.variationSeed || 0);

  const stageY =
    bp.typographyLayout === "top_bold_bottom_code" ? Math.round(H * 0.81) : Math.round(H * 0.73);

  // 1) Deep Luxury Multi-Stop Gradient Backdrop
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, bp.palette.bgTop);
  bg.addColorStop(0.52, bp.palette.bgMid);
  bg.addColorStop(1, bp.palette.bgBottom);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Optional real basalt photographic rock texture subtly blended into volcanic_rock backdrops!
  if (bp.backdropStyle === "volcanic_rock" || bp.fx.includes("basalt_cracks")) {
    const rockImg = await loadImageSafe("/textures/basalt-empty-wall.jpg");
    if (rockImg) {
      ctx.save();
      ctx.globalAlpha = 0.28;
      ctx.globalCompositeOperation = "luminosity";
      const scale = Math.max(W / rockImg.naturalWidth, H / rockImg.naturalHeight);
      const rw = rockImg.naturalWidth * scale;
      const rh = rockImg.naturalHeight * scale;
      ctx.drawImage(rockImg, (W - rw) / 2, (H - rh) / 2, rw, rh);
      ctx.restore();
    }
  }

  // 2) Ambient Volumetric Backlight Halo
  const backGlow = ctx.createRadialGradient(W * 0.5, H * 0.44, 24, W * 0.5, H * 0.44, W * 0.68);
  backGlow.addColorStop(0, hexToRgba(bp.palette.glowHex, 0.36));
  backGlow.addColorStop(0.45, hexToRgba(bp.palette.secondaryHex, 0.14));
  backGlow.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = backGlow;
  ctx.fillRect(0, 0, W, H);

  // 3) Live Gemini AI-Authored Bespoke SVG Scene Artwork (if provided by Gemini Art Director!)
  if (bp.customSvgMarkup) {
    const svgImg = await loadSvgOverlay(bp.customSvgMarkup, W, H);
    if (svgImg) {
      ctx.save();
      ctx.globalAlpha = 0.9;
      ctx.drawImage(svgImg, 0, 0, W, H);
      ctx.restore();
    }
  }

  // 4) Bespoke Architectural Composition Layer (8 visually distinct layouts)
  drawCompositionArchitecture(ctx, bp, W, H, stageY);

  // Giant subtle editorial watermark
  ctx.save();
  ctx.fillStyle = "rgba(255, 255, 255, 0.045)";
  ctx.font = '800 106px "Cormorant Garamond", Georgia, serif';
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(bp.watermarkText, W * 0.5, bp.typographyLayout === "top_bold_bottom_code" ? H * 0.42 : H * 0.3);
  ctx.restore();

  // 5) Procedural Cinema FX Layers (Fire, Lightning, Lasers, Ramadan Crescent, Smoke, Rings, Cracks)
  drawProceduralFx(ctx, bp, W, H, stageY);

  // 6) Sculpted Reflective Obsidian Pedestal Floor
  const floorGrad = ctx.createLinearGradient(0, stageY - 26, 0, H);
  floorGrad.addColorStop(0, "rgba(18, 20, 26, 0.92)");
  floorGrad.addColorStop(0.28, "rgba(9, 10, 14, 0.98)");
  floorGrad.addColorStop(1, "#040507");
  ctx.fillStyle = floorGrad;
  ctx.fillRect(0, stageY - 10, W, H - stageY + 10);

  ctx.save();
  const rimGrad = ctx.createLinearGradient(W * 0.12, stageY, W * 0.88, stageY);
  rimGrad.addColorStop(0, "rgba(255, 255, 255, 0)");
  rimGrad.addColorStop(0.25, bp.palette.accentHex);
  rimGrad.addColorStop(0.5, "#ffffff");
  rimGrad.addColorStop(0.75, bp.palette.accentHex);
  rimGrad.addColorStop(1, "rgba(255, 255, 255, 0)");
  ctx.strokeStyle = rimGrad;
  ctx.lineWidth = 3;
  ctx.globalAlpha = 0.78;
  ctx.beginPath();
  ctx.ellipse(W * 0.5, stageY, W * 0.42, 38, 0, 0, Math.PI * 2);
  ctx.stroke();

  const plinthTop = ctx.createRadialGradient(W * 0.5, stageY, 18, W * 0.5, stageY, W * 0.42);
  plinthTop.addColorStop(0, "rgba(40, 44, 54, 0.92)");
  plinthTop.addColorStop(0.7, "rgba(14, 16, 22, 0.95)");
  plinthTop.addColorStop(1, "rgba(6, 7, 10, 0.98)");
  ctx.fillStyle = plinthTop;
  ctx.beginPath();
  ctx.ellipse(W * 0.5, stageY, W * 0.42, 38, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // 7) Stage Real Store Transparent Product Cutouts in the Blueprint's Chosen Formation
  const loadedImgs = (
    await Promise.all(products.slice(0, 3).map((p) => loadImageSafe(resolveBestCutoutUrl(p))))
  ).filter((im): im is HTMLImageElement => Boolean(im));

  if (loadedImgs.length > 0) {
    const rim = bp.palette.accentHex;
    if (bp.staging === "solo_giant" || loadedImgs.length === 1) {
      drawGroundedProduct(ctx, loadedImgs[0], W * 0.5, stageY + 14, 410, 520, rim, 1);
    } else if (bp.staging === "duo_power" || loadedImgs.length === 2) {
      drawGroundedProduct(ctx, loadedImgs[0], W * 0.35, stageY + 2, 310, 445, rim, 0.96);
      drawGroundedProduct(ctx, loadedImgs[1], W * 0.65, stageY + 16, 330, 470, rim, 1);
    } else if (bp.staging === "cascade_stagger") {
      drawGroundedProduct(ctx, loadedImgs[2], W * 0.76, stageY - 22, 235, 360, rim, 0.88);
      drawGroundedProduct(ctx, loadedImgs[1], W * 0.27, stageY - 6, 275, 415, rim, 0.95);
      drawGroundedProduct(ctx, loadedImgs[0], W * 0.53, stageY + 18, 345, 485, rim, 1);
    } else {
      // trio_v iconic V-formation
      drawGroundedProduct(ctx, loadedImgs[1], W * 0.24, stageY - 12, 250, 380, rim, 0.93);
      drawGroundedProduct(ctx, loadedImgs[2], W * 0.76, stageY - 12, 250, 380, rim, 0.93);
      drawGroundedProduct(ctx, loadedImgs[0], W * 0.5, stageY + 16, 335, 475, rim, 1);
    }
  }

  // 8) Top Brand Pill + Luxury Discount Badge
  const topLabel = (campaign.badgeText || "SOLE NUTRITION • EXCLUSIVE").slice(0, 42);
  ctx.save();
  ctx.font = '700 22px "Cairo", Arial, sans-serif';
  const pillW = Math.min(W - 96, Math.max(290, ctx.measureText(topLabel).width + 58));
  const pillX = (W - pillW) / 2;
  const pillY = 44;
  drawRoundedRect(ctx, pillX, pillY, pillW, 48, 24);
  ctx.fillStyle = "rgba(8, 9, 13, 0.8)";
  ctx.fill();
  ctx.strokeStyle = bp.palette.accentHex;
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = bp.palette.accentHex;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(topLabel, W * 0.5, pillY + 25);
  ctx.restore();

  const finalDiscountBadge = bp.badgeOverride || campaign.discountBadge;
  if (finalDiscountBadge) {
    drawDiscountBadge(ctx, finalDiscountBadge, bp, W);
  }

  // 9) Integrated Crisp RTL Arabic Editorial Typography & Coupon Inside the Artwork
  const finalHeadline =
    bp.headlineOverride ||
    [campaign.heroHeadline, campaign.heroHighlight].filter(Boolean).join(" ") ||
    "عروض SOLE الحصرية";
  const finalSubtitle = bp.subtitleOverride || campaign.heroSubtitle || "";
  const finalCoupon = bp.couponOverride || campaign.promoCouponCode || "";

  if (bp.typographyLayout === "top_bold_bottom_code") {
    // Dramatic headline at top beneath pill, crisp coupon anchored cleanly at bottom
    const topScrim = ctx.createLinearGradient(0, 96, 0, 290);
    topScrim.addColorStop(0, "rgba(5,5,8,0.72)");
    topScrim.addColorStop(1, "rgba(5,5,8,0)");
    ctx.fillStyle = topScrim;
    ctx.fillRect(0, 96, W, 194);

    ctx.save();
    ctx.direction = "rtl";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#faf8f4";
    ctx.shadowColor = "rgba(0,0,0,0.85)";
    ctx.shadowBlur = 18;
    ctx.font = '900 48px "Cairo", Arial, sans-serif';
    ctx.fillText(finalHeadline.slice(0, 34), W * 0.5, 166, W - 110);
    if (finalSubtitle) {
      ctx.fillStyle = "rgba(235, 230, 222, 0.88)";
      ctx.font = '600 22px "Cairo", Arial, sans-serif';
      ctx.fillText(finalSubtitle.slice(0, 56), W * 0.5, 220, W - 120);
    }
    ctx.restore();
  }

  const bottomScrim = ctx.createLinearGradient(0, H * 0.72, 0, H);
  bottomScrim.addColorStop(0, "rgba(5, 5, 8, 0)");
  bottomScrim.addColorStop(0.32, "rgba(5, 5, 8, 0.82)");
  bottomScrim.addColorStop(1, "rgba(4, 4, 6, 0.99)");
  ctx.fillStyle = bottomScrim;
  ctx.fillRect(0, H * 0.72, W, H * 0.28);

  ctx.save();
  ctx.direction = "rtl";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  if (bp.typographyLayout !== "top_bold_bottom_code") {
    ctx.fillStyle = "#faf8f4";
    ctx.font = '900 48px "Cairo", Arial, sans-serif';
    ctx.shadowColor = "rgba(0,0,0,0.8)";
    ctx.shadowBlur = 14;
    ctx.fillText(finalHeadline.slice(0, 36), W * 0.5, H - 196, W - 88);
    ctx.shadowBlur = 0;

    if (finalSubtitle) {
      ctx.fillStyle = "rgba(232, 228, 220, 0.86)";
      ctx.font = '500 22px "Cairo", Arial, sans-serif';
      ctx.fillText(finalSubtitle.slice(0, 60), W * 0.5, H - 134, W - 104);
    }
  }

  if (finalCoupon) {
    const codeText = `كود الخصم: ${finalCoupon}`;
    ctx.font = '800 25px "Cairo", Arial, sans-serif';
    const cw = Math.min(W - 120, Math.max(290, ctx.measureText(codeText).width + 66));
    const cx = (W - cw) / 2;
    const cy = H - 92;
    drawRoundedRect(ctx, cx, cy, cw, 52, 26);
    ctx.fillStyle = hexToRgba(bp.palette.accentHex, 0.18);
    ctx.fill();
    ctx.strokeStyle = bp.palette.accentHex;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = bp.palette.accentHex;
    ctx.fillText(codeText, W * 0.5, cy + 27);
  } else {
    ctx.fillStyle = bp.palette.accentHex;
    ctx.font = '700 20px "Cormorant Garamond", Georgia, serif';
    ctx.fillText("SOLE NUTRITION • EGYPT EXCLUSIVE", W * 0.5, H - 56);
  }
  ctx.restore();

  // Outer subtle hairline bezel
  ctx.strokeStyle = "rgba(255, 255, 255, 0.14)";
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, W - 4, H - 4);

  const dataUrl = canvas.toDataURL("image/jpeg", 0.92);
  return {
    dataUrl,
    base64: dataUrl.split(",")[1] || "",
    mimeType: "image/jpeg",
    ext: "jpg",
    conceptNameAr: bp.conceptNameAr,
  };
}
