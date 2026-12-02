import { useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";

export interface HeroProduct360Props {
  imageUrl: string;
  galleryImages?: string[];
  name: string;
  brand: string;
  category: string;
  colorway?: string | null;
  nutritionFacts?: string | null;
  slug: string;
}

interface ProfilePoint {
  r: number;
  y: number;
  v: number; // 0 = top of lid, 1 = bottom of base
  mat: number; // 0 = real-photo body/label/back, 1 = glossy neck collar, 2 = real-color machined lid
}

interface Precision3DModel {
  profile: ProfilePoint[];
  textureCanvas: HTMLCanvasElement;
  maxRadius: number;
  capColor: [number, number, number];
  capIsMetallic: boolean;
  bodyIsDark: boolean;
}

const precisionCache = new Map<string, Precision3DModel>();
const precisionInFlight = new Map<string, Promise<Precision3DModel | null>>();

function getHeroCacheKey(
  imageUrl: string,
  brand: string,
  galleryImages?: string[],
  name = "",
  category = ""
) {
  const extraKey = (galleryImages || []).slice(0, 3).join(",");
  return `360v9|${imageUrl}|${extraKey}|${brand}|${category}|${name}`;
}

function loadImageElement(src: string, highPriority = false): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.decoding = "async";
    if (highPriority) {
      (img as HTMLImageElement & { fetchPriority?: string }).fetchPriority = "high";
    }
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

/**
 * Starts downloading the hero product photo and pre-building its 4K 3D cylinder
 * model BEFORE React even finishes mounting, sharing the same in-flight promise
 * with <HeroProduct360 /> so the spinning tub appears instantly on browser open!
 */
export function prewarmHeroProduct360(props: HeroProduct360Props): Promise<Precision3DModel | null> {
  if (typeof window === "undefined" || !props.imageUrl) return Promise.resolve(null);
  if (isNonCylindricalAccessory(props.category, props.name)) return Promise.resolve(null);

  const cacheKey = getHeroCacheKey(
    props.imageUrl,
    props.brand,
    props.galleryImages,
    props.name,
    props.category
  );
  const existing = precisionCache.get(cacheKey);
  if (existing) return Promise.resolve(existing);

  const inFlight = precisionInFlight.get(cacheKey);
  if (inFlight) return inFlight;

  const extraUrls = Array.from(
    new Set(
      (props.galleryImages || [])
        .map((u) => u?.trim())
        .filter((u): u is string => Boolean(u) && u !== props.imageUrl)
    )
  ).slice(0, 3);

  const task = Promise.all([
    loadImageElement(props.imageUrl, true),
    ...extraUrls.map((u) => loadImageElement(u, false)),
  ])
    .then(([mainImg, ...extraImgs]) => {
      if (!mainImg) return null;
      const validExtras = extraImgs.filter((im): im is HTMLImageElement => Boolean(im));
      const built = buildPrecision3DModel(mainImg, props, validExtras);
      if (built) {
        precisionCache.set(cacheKey, built);
      }
      return built;
    })
    .finally(() => {
      precisionInFlight.delete(cacheKey);
    });

  precisionInFlight.set(cacheKey, task);
  return task;
}

function isNonCylindricalAccessory(category: string, name: string): boolean {
  const hay = `${category} ${name}`.toLowerCase();
  if (hay.includes("شيكر") || hay.includes("shaker")) return false;
  return (
    category === "إكسسوارات الجيم" ||
    hay.includes("شدادات") ||
    hay.includes("حزام") ||
    hay.includes("معصم") ||
    hay.includes("كوع") ||
    hay.includes("strap") ||
    hay.includes("wrap") ||
    hay.includes("belt")
  );
}

/**
 * Measures the EXACT real proportions of the uploaded container (cap width, cap height,
 * shoulder curve, body width, bottom taper, real cap color, real body surface color)
 * from FULL NATIVE HD resolution (zero downscale blur!), constructs a mathematically
 * smooth CNC-precision 3D lathe mesh matching that exact container, and projects a
 * 4K (4096x1024) razor-sharp real-photo front + clean streak-free luxury 360° wrap.
 */
interface MeasuredContainerBox {
  hdData: Uint8ClampedArray;
  hdW: number;
  hdH: number;
  hasAlpha: boolean;
  cxHd: number;
  bodyHalfHd: number;
  topHd: number;
  jarHHd: number;
  capRatioRaw: number;
  lowerRatioRaw: number;
  bodyWPx: number;
  jarHPx: number;
  /** Per-row smooth outline (192 samples top->bottom): half-width & center in full-HD px */
  profHalfHd: Float32Array;
  profCxHd: Float32Array;
  /** Per-row actual opaque interior bounds in full-HD px (prevents transparent fringe bleed on PNGs) */
  profOpaqueMinHd: Float32Array;
  profOpaqueMaxHd: Float32Array;
  /** Safe horizontal sampling scale (0.84 on rim-lit dark studio shots, 0.90 on graphic labels) */
  safeEdgeScale: number;
  /** Detected clean printed-label interior horizontal bounds (fraction of profHalfHd, left < 0, right > 0) */
  labelLeftFrac: number;
  labelRightFrac: number;
  /** Detected clean cap/lid interior horizontal bounds (fraction of profHalfHd, left < 0, right > 0) */
  capLeftFrac: number;
  capRightFrac: number;
  /** Detected vertical bounds of the active printed label artwork (trims exposed bare plastic below lid & base) */
  labelTopFrac: number;
  labelBotFrac: number;
  capFrac: number;
  shoulderEndFrac: number;
}

/**
 * Measures the EXACT physical container silhouette (left/right walls, lid top, base bottom,
 * and cap width) directly on a 260px proxy WITHOUT ever flood-fill chewing dark plastic tubs!
 * Keeps untouched full-HD pixels in `hdData` so dark/black Creatine & Whey tubs stay 100% solid.
 */
function measureContainerFromImage(
  img: HTMLImageElement,
  lockCylinder = true
): MeasuredContainerBox | null {
  const natW = img.naturalWidth;
  const natH = img.naturalHeight;
  if (!natW || !natH) return null;

  // Preserve up to 1800px native source resolution for ultra-pure crystal-clear 4K label unwrapping
  const hdScale = Math.min(1, 1800 / Math.max(natW, natH));
  const hdW = Math.round(natW * hdScale);
  const hdH = Math.round(natH * hdScale);

  const hdCanvas = document.createElement("canvas");
  hdCanvas.width = hdW;
  hdCanvas.height = hdH;
  const hdCtx = hdCanvas.getContext("2d", { willReadFrequently: true });
  if (!hdCtx) return null;
  hdCtx.imageSmoothingEnabled = true;
  hdCtx.imageSmoothingQuality = "high";
  hdCtx.drawImage(img, 0, 0, hdW, hdH);

  let hdData: Uint8ClampedArray;
  try {
    hdData = hdCtx.getImageData(0, 0, hdW, hdH).data;
  } catch {
    return null;
  }

  const pw = 260;
  const ph = Math.max(120, Math.round((natH / natW) * pw));
  const pCanvas = document.createElement("canvas");
  pCanvas.width = pw;
  pCanvas.height = ph;
  const pctx = pCanvas.getContext("2d", { willReadFrequently: true });
  if (!pctx) return null;
  pctx.drawImage(img, 0, 0, pw, ph);
  const pd = pctx.getImageData(0, 0, pw, ph).data;

  let transparentPx = 0;
  let sampledPx = 0;
  for (let y = 0; y < ph; y += 2) {
    const rowOff = y * pw;
    for (let x = 0; x < pw; x += 2) {
      sampledPx++;
      if (pd[(rowOff + x) * 4 + 3] < 200) transparentPx++;
    }
  }
  const hasAlpha = transparentPx > sampledPx / 35;

  const lum = (r: number, g: number, b: number) => 0.299 * r + 0.587 * g + 0.114 * b;

  const corners = [
    [4, 4],
    [pw - 5, 4],
    [4, 18],
    [pw - 5, 18],
    [Math.floor(pw / 2), 4],
  ];
  let bgR = 0;
  let bgG = 0;
  let bgB = 0;
  for (const [cx, cy] of corners) {
    const idx = (cy * pw + cx) * 4;
    bgR += pd[idx];
    bgG += pd[idx + 1];
    bgB += pd[idx + 2];
  }
  bgR /= corners.length;
  bgG /= corners.length;
  bgB /= corners.length;
  const bgLum = lum(bgR, bgG, bgB);

  const pLum = new Float32Array(pw * ph);
  for (let i = 0; i < pw * ph; i++) {
    const i4 = i * 4;
    pLum[i] = lum(pd[i4], pd[i4 + 1], pd[i4 + 2]);
  }

  // Detect bright marble plinth or white shadow ring near bottom
  let plinthY = ph - 2;
  if (!hasAlpha && bgLum <= 185) {
    const xA = Math.floor(pw * 0.16);
    const xB = Math.floor(pw * 0.84);
    for (let y = Math.floor(ph * 0.68); y < ph - 2; y++) {
      let brightWide = 0;
      const rowOff = y * pw;
      for (let x = xA; x < xB; x++) {
        if (pLum[rowOff + x] > 145) brightWide++;
      }
      if (brightWide > Math.floor(pw * 0.36)) {
        plinthY = y;
        break;
      }
    }
  }

  const leftE = new Int16Array(ph).fill(-1);
  const rightE = new Int16Array(ph).fill(-1);
  const halfW = Math.floor(pw / 2);

  if (hasAlpha) {
    for (let y = 2; y < ph - 2; y++) {
      const rowOff = y * pw;
      let lx = -1;
      let rx = -1;
      for (let x = 2; x < pw - 2; x++) {
        if (pd[(rowOff + x) * 4 + 3] > 205) {
          lx = x;
          break;
        }
      }
      for (let x = pw - 3; x >= 2; x--) {
        if (pd[(rowOff + x) * 4 + 3] > 205) {
          rx = x;
          break;
        }
      }
      if (lx !== -1 && rx !== -1 && rx - lx > pw * 0.14) {
        leftE[y] = lx;
        rightE[y] = rx;
      }
    }
  } else if (bgLum > 185) {
    for (let y = 2; y < ph - 2; y++) {
      const rowOff = y * pw;
      let lx = -1;
      let rx = -1;
      for (let x = 3; x < halfW; x++) {
        const i4 = (rowOff + x) * 4;
        const d0 = Math.hypot(pd[i4] - bgR, pd[i4 + 1] - bgG, pd[i4 + 2] - bgB);
        if (d0 > 32) {
          // Reject faint thin background watermarks: require strong contrast or a sustained run
          let sustained = 0;
          for (let k = 0; k < 7 && x + k < halfW; k++) {
            const k4 = (rowOff + x + k) * 4;
            const dk = Math.hypot(pd[k4] - bgR, pd[k4 + 1] - bgG, pd[k4 + 2] - bgB);
            if (dk > 36) sustained++;
          }
          if (d0 > 58 || sustained >= 5) {
            lx = x;
            break;
          }
        }
      }
      for (let x = pw - 4; x > halfW; x--) {
        const i4 = (rowOff + x) * 4;
        const d0 = Math.hypot(pd[i4] - bgR, pd[i4 + 1] - bgG, pd[i4 + 2] - bgB);
        if (d0 > 32) {
          let sustained = 0;
          for (let k = 0; k < 7 && x - k > halfW; k++) {
            const k4 = (rowOff + x - k) * 4;
            const dk = Math.hypot(pd[k4] - bgR, pd[k4 + 1] - bgG, pd[k4 + 2] - bgB);
            if (dk > 36) sustained++;
          }
          if (d0 > 58 || sustained >= 5) {
            rx = x;
            break;
          }
        }
      }
      if (lx !== -1 && rx !== -1 && rx - lx > pw * 0.14) {
        leftE[y] = lx;
        rightE[y] = rx;
      }
    }
  } else {
    const isWide = natW / natH > 1.25;
    const minX = Math.floor(pw * (isWide ? 0.24 : 0.14));
    const maxX = Math.floor(pw * (isWide ? 0.76 : 0.86));

    // Compute vertical-wall column edge energy across the middle body band (rejects scattered bokeh!)
    const colEdge = new Float32Array(pw);
    const yBandA = Math.floor(ph * 0.34);
    const yBandB = Math.min(plinthY - 4, Math.floor(ph * 0.68));
    for (let y = yBandA; y <= yBandB; y++) {
      const rowOff = y * pw;
      for (let x = minX; x <= maxX; x++) {
        const iL = (rowOff + Math.max(0, x - 2)) * 4;
        const iR = (rowOff + Math.min(pw - 1, x + 2)) * 4;
        const dLum = Math.abs(pLum[rowOff + Math.min(pw - 1, x + 2)] - pLum[rowOff + Math.max(0, x - 2)]);
        const dCol = Math.hypot(pd[iR] - pd[iL], pd[iR + 1] - pd[iL + 1], pd[iR + 2] - pd[iL + 2]);
        colEdge[x] += dLum + dCol * 0.35;
      }
    }
    const bandRows = Math.max(1, yBandB - yBandA + 1);
    for (let x = minX; x <= maxX; x++) colEdge[x] /= bandRows;

    let maxColL = 0;
    let maxColR = 0;
    for (let x = minX; x < halfW - 14; x++) if (colEdge[x] > maxColL) maxColL = colEdge[x];
    for (let x = halfW + 14; x <= maxX; x++) if (colEdge[x] > maxColR) maxColR = colEdge[x];

    let wallL = -1;
    let wallR = -1;
    if (maxColL > 10) {
      const thrL = Math.max(8, maxColL * 0.44);
      for (let x = minX; x < halfW - 14; x++) {
        if (colEdge[x] >= thrL) {
          wallL = x + 1;
          break;
        }
      }
    }
    if (maxColR > 10) {
      const thrR = Math.max(8, maxColR * 0.44);
      for (let x = maxX; x > halfW + 14; x--) {
        if (colEdge[x] >= thrR) {
          wallR = x - 1;
          break;
        }
      }
    }

    for (let y = 3; y < plinthY; y++) {
      const rowOff = y * pw;
      const iL0 = (rowOff + 2) * 4;
      const iL1 = (rowOff + 5) * 4;
      const iL2 = (rowOff + 8) * 4;
      const rL = (pd[iL0] + pd[iL1] + pd[iL2]) / 3;
      const gL = (pd[iL0 + 1] + pd[iL1 + 1] + pd[iL2 + 1]) / 3;
      const bL = (pd[iL0 + 2] + pd[iL1 + 2] + pd[iL2 + 2]) / 3;

      const iR0 = (rowOff + pw - 3) * 4;
      const iR1 = (rowOff + pw - 6) * 4;
      const iR2 = (rowOff + pw - 9) * 4;
      const rR = (pd[iR0] + pd[iR1] + pd[iR2]) / 3;
      const gR = (pd[iR0 + 1] + pd[iR1 + 1] + pd[iR2 + 1]) / 3;
      const bR = (pd[iR0 + 2] + pd[iR1 + 2] + pd[iR2 + 2]) / 3;

      const searchMinX = wallL !== -1 ? Math.max(minX, wallL - 3) : minX;
      const searchMaxX = wallR !== -1 ? Math.min(maxX, wallR + 3) : maxX;

      let lx = -1;
      for (let x = searchMinX; x < halfW - 6; x++) {
        const gx = Math.abs(pLum[rowOff + x + 2] - pLum[rowOff + x - 2]);
        const i4 = (rowOff + x) * 4;
        const cdist = Math.hypot(pd[i4] - rL, pd[i4 + 1] - gL, pd[i4 + 2] - bL);
        if (gx > 20 || cdist > 38) {
          let sustained = 0;
          for (let k = 0; k < 10 && x + k < pw; k++) {
            const k4 = (rowOff + x + k) * 4;
            const kd = Math.hypot(pd[k4] - rL, pd[k4 + 1] - gL, pd[k4 + 2] - bL);
            const kg = Math.abs(
              pLum[rowOff + Math.min(pw - 1, x + k + 1)] - pLum[rowOff + Math.max(0, x + k - 1)]
            );
            if (kd > 28 || kg > 14) sustained++;
          }
          if (sustained >= 6) {
            lx = x;
            break;
          }
        }
      }

      let rx = -1;
      for (let x = searchMaxX; x > halfW + 6; x--) {
        const gx = Math.abs(pLum[rowOff + x - 2] - pLum[rowOff + x + 2]);
        const i4 = (rowOff + x) * 4;
        const cdist = Math.hypot(pd[i4] - rR, pd[i4 + 1] - gR, pd[i4 + 2] - bR);
        if (gx > 20 || cdist > 38) {
          let sustained = 0;
          for (let k = 0; k < 10 && x - k >= 0; k++) {
            const k4 = (rowOff + x - k) * 4;
            const kd = Math.hypot(pd[k4] - rR, pd[k4 + 1] - gR, pd[k4 + 2] - bR);
            const kg = Math.abs(
              pLum[rowOff + Math.min(pw - 1, x - k + 1)] - pLum[rowOff + Math.max(0, x - k - 1)]
            );
            if (kd > 28 || kg > 14) sustained++;
          }
          if (sustained >= 6) {
            rx = x;
            break;
          }
        }
      }

      if (lx !== -1 && rx !== -1 && rx - lx > pw * 0.14) {
        leftE[y] = lx;
        rightE[y] = rx;
      }
    }
  }

  // Robust middle body wall measurements
  const midLs: number[] = [];
  const midRs: number[] = [];
  for (let y = Math.floor(ph * 0.34); y <= Math.floor(ph * 0.66); y++) {
    if (leftE[y] !== -1 && rightE[y] !== -1) {
      midLs.push(leftE[y]);
      midRs.push(rightE[y]);
    }
  }
  if (midLs.length < 4) return null;

  midLs.sort((a, b) => a - b);
  midRs.sort((a, b) => a - b);
  let bodyL = midLs[Math.floor(midLs.length * 0.6)];
  let bodyRpx = midRs[Math.floor(midRs.length * 0.4)];

  // On light backgrounds (e.g. white studio shots with faint gray text/logo watermarks),
  // tighten bodyL/bodyRpx inward past sparse watermark columns (< 68% solid vertical occupancy).
  if (!hasAlpha && bgLum > 185 && bodyRpx - bodyL > pw * 0.22) {
    const yStart = Math.floor(ph * 0.34);
    const yEnd = Math.floor(ph * 0.66);
    const totalRows = Math.max(1, yEnd - yStart + 1);
    const colIsSolid = (x: number) => {
      let hits = 0;
      for (let y = yStart; y <= yEnd; y++) {
        const i4 = (y * pw + x) * 4;
        const d = Math.hypot(pd[i4] - bgR, pd[i4 + 1] - bgG, pd[i4 + 2] - bgB);
        if (d > 38) hits++;
      }
      return hits / totalRows >= 0.68;
    };
    let tightL = bodyL;
    while (tightL < halfW - 14 && !colIsSolid(tightL)) tightL++;
    let tightR = bodyRpx;
    while (tightR > halfW + 14 && !colIsSolid(tightR)) tightR--;
    if (tightR - tightL > pw * 0.18) {
      bodyL = tightL;
      bodyRpx = tightR;
    }
  }

  const bodyWPx = Math.max(20, bodyRpx - bodyL);
  const centerX = (bodyL + bodyRpx) * 0.5;

  // Detect exact topY & botY strictly inside the container's central column strip
  let topY = 2;
  let botY = ph - 3;

  if (hasAlpha) {
    for (let y = 2; y < ph - 4; y++) {
      if (leftE[y] !== -1 && rightE[y] - leftE[y] >= bodyWPx * 0.35) {
        topY = y;
        break;
      }
    }
    for (let y = ph - 3; y > topY + 20; y--) {
      if (leftE[y] !== -1 && rightE[y] - leftE[y] >= bodyWPx * 0.52) {
        botY = y;
        break;
      }
    }
    // Trim 1.5% bottom soft shadow edge on PNG cutouts
    botY = Math.max(topY + 30, botY - Math.max(2, Math.round((botY - topY) * 0.015)));
  } else {
    const cA = Math.max(2, Math.floor(centerX - bodyWPx * 0.26));
    const cB = Math.min(pw - 3, Math.ceil(centerX + bodyWPx * 0.26));
    const span = Math.max(1, cB - cA + 1);

    let topBgR = 0;
    let topBgG = 0;
    let topBgB = 0;
    for (const yRef of [2, 4]) {
      const rOff = yRef * pw;
      for (let x = cA; x <= cB; x++) {
        const i4 = (rOff + x) * 4;
        topBgR += pd[i4];
        topBgG += pd[i4 + 1];
        topBgB += pd[i4 + 2];
      }
    }
    topBgR /= 2 * span;
    topBgG /= 2 * span;
    topBgB /= 2 * span;

    const rowHitsTop = (y: number) => {
      const rOff = y * pw;
      const rPrev = Math.max(0, y - 2) * pw;
      const rNext = Math.min(ph - 1, y + 2) * pw;
      let hits = 0;
      for (let x = cA; x <= cB; x += 2) {
        const i4 = (rOff + x) * 4;
        const d = Math.hypot(pd[i4] - topBgR, pd[i4 + 1] - topBgG, pd[i4 + 2] - topBgB);
        const gy = Math.abs(pLum[rNext + x] - pLum[rPrev + x]);
        if (d > 30 || gy > 24) hits++;
      }
      return hits;
    };

    const reqHits = Math.max(4, Math.floor(span * 0.24));
    for (let y = 3; y < Math.floor(ph * 0.45); y++) {
      if (rowHitsTop(y) >= reqHits && rowHitsTop(y + 1) >= reqHits) {
        topY = y;
        break;
      }
    }

    botY = Math.min(plinthY, ph - 3);
    for (let y = Math.floor(topY + (botY - topY) * 0.65); y < botY; y++) {
      if (leftE[y] !== -1 && rightE[y] - leftE[y] > bodyWPx * 1.12 + 6) {
        botY = y - 1;
        break;
      }
    }

    // Detect dark or light horizontal pedestal / table slab extending outside BOTH jar walls (e.g. black-gold marble slab)
    if (plinthY === ph - 2) {
      const outSpan = Math.max(8, Math.round(bodyWPx * 0.25));
      const outLA = Math.max(2, bodyL - outSpan - 5);
      const outLB = Math.max(outLA + 4, bodyL - 5);
      const outRA = Math.min(pw - 7, bodyRpx + 5);
      const outRB = Math.min(pw - 3, bodyRpx + outSpan + 5);
      if (outLB > outLA + 2 && outRB > outRA + 2) {
        let refLR = 0, refLG = 0, refLB = 0, refLC = 0;
        let refRR = 0, refRG = 0, refRB = 0, refRC = 0;
        for (let y = Math.floor(ph * 0.38); y <= Math.floor(ph * 0.62); y += 2) {
          const rOff = y * pw;
          for (let x = outLA; x <= outLB; x += 2) {
            const i4 = (rOff + x) * 4;
            refLR += pd[i4]; refLG += pd[i4 + 1]; refLB += pd[i4 + 2]; refLC++;
          }
          for (let x = outRA; x <= outRB; x += 2) {
            const i4 = (rOff + x) * 4;
            refRR += pd[i4]; refRG += pd[i4 + 1]; refRB += pd[i4 + 2]; refRC++;
          }
        }
        if (refLC > 0 && refRC > 0) {
          refLR /= refLC; refLG /= refLC; refLB /= refLC;
          refRR /= refRC; refRG /= refRC; refRB /= refRC;
          const slabStart = Math.floor(topY + (botY - topY) * 0.62);
          for (let y = slabStart; y < botY - 2; y++) {
            const rOff = y * pw;
            let diffL = 0, cntL = 0;
            for (let x = outLA; x <= outLB; x += 2) {
              const i4 = (rOff + x) * 4;
              diffL += Math.hypot(pd[i4] - refLR, pd[i4 + 1] - refLG, pd[i4 + 2] - refLB);
              cntL++;
            }
            let diffR = 0, cntR = 0;
            for (let x = outRA; x <= outRB; x += 2) {
              const i4 = (rOff + x) * 4;
              diffR += Math.hypot(pd[i4] - refRR, pd[i4 + 1] - refRG, pd[i4 + 2] - refRB);
              cntR++;
            }
            if (cntL > 0 && cntR > 0 && diffL / cntL > 22 && diffR / cntR > 22) {
              // Confirm slab persists below y (not a stray bokeh spot)
              const rNext = Math.min(ph - 1, y + 3) * pw;
              let nextL = 0, nextR = 0;
              for (let x = outLA; x <= outLB; x += 2) {
                const i4 = (rNext + x) * 4;
                nextL += Math.hypot(pd[i4] - refLR, pd[i4 + 1] - refLG, pd[i4 + 2] - refLB);
              }
              for (let x = outRA; x <= outRB; x += 2) {
                const i4 = (rNext + x) * 4;
                nextR += Math.hypot(pd[i4] - refRR, pd[i4 + 1] - refRG, pd[i4 + 2] - refRB);
              }
              if (nextL / cntL > 20 && nextR / cntR > 20) {
                botY = Math.min(botY, y + 2);
                break;
              }
            }
          }
        }
      }
    }

    if (plinthY === ph - 2) {
      let botBgR = 0;
      let botBgG = 0;
      let botBgB = 0;
      const bOff = (ph - 3) * pw;
      for (let x = cA; x <= cB; x++) {
        const i4 = (bOff + x) * 4;
        botBgR += pd[i4];
        botBgG += pd[i4 + 1];
        botBgB += pd[i4 + 2];
      }
      botBgR /= span;
      botBgG /= span;
      botBgB /= span;

      while (botY > topY + 30) {
        const rOff = botY * pw;
        let hits = 0;
        let paleShadow = 0;
        let tested = 0;
        for (let x = cA; x <= cB; x += 2) {
          tested++;
          const i4 = (rOff + x) * 4;
          if (Math.hypot(pd[i4] - botBgR, pd[i4 + 1] - botBgG, pd[i4 + 2] - botBgB) > 22) {
            hits++;
          }
          if (pLum[rOff + x] > 180) paleShadow++;
        }
        // Trim bright white drop-shadow halo beneath a dark jar (e.g. dy.jpg)
        if (hits >= Math.max(3, Math.floor(span / 6)) && paleShadow < tested * 0.55) break;
        botY--;
      }
    }
    // Trim 1.2% bottom rim edge cleanly so white shadow slivers never bleed onto the base
    botY = Math.max(topY + 30, botY - Math.max(1, Math.round((botY - topY) * 0.012)));
  }

  const jarHPx = Math.max(30, botY - topY);

  // Measure cap width strictly inside [bodyL - 2 .. bodyRpx + 2] in top 3%..11% of jar
  const capWs: number[] = [];
  for (let y = Math.round(topY + jarHPx * 0.03); y <= Math.round(topY + jarHPx * 0.11); y++) {
    if (y < 0 || y >= ph) continue;
    if (hasAlpha) {
      if (leftE[y] !== -1 && rightE[y] !== -1) {
        capWs.push(Math.min(bodyWPx * 1.02, rightE[y] - leftE[y]));
      }
    } else {
      const rOff = y * pw;
      const iL = (rOff + 2) * 4;
      const iR = (rOff + pw - 3) * 4;
      const rL = pd[iL], gL = pd[iL + 1], bL = pd[iL + 2];
      const rR = pd[iR], gR = pd[iR + 1], bR = pd[iR + 2];
      let cl = -1;
      for (let x = Math.max(2, bodyL - 2); x < Math.floor(centerX); x++) {
        const i4 = (rOff + x) * 4;
        const gx = Math.abs(pLum[rOff + Math.min(pw - 1, x + 2)] - pLum[rOff + Math.max(0, x - 2)]);
        if (Math.hypot(pd[i4] - rL, pd[i4 + 1] - gL, pd[i4 + 2] - bL) > 30 || gx > 18) {
          cl = x;
          break;
        }
      }
      let cr = -1;
      for (let x = Math.min(pw - 3, bodyRpx + 2); x > Math.floor(centerX); x--) {
        const i4 = (rOff + x) * 4;
        const gx = Math.abs(pLum[rOff + Math.min(pw - 1, x + 2)] - pLum[rOff + Math.max(0, x - 2)]);
        if (Math.hypot(pd[i4] - rR, pd[i4 + 1] - gR, pd[i4 + 2] - bR) > 30 || gx > 18) {
          cr = x;
          break;
        }
      }
      if (cl !== -1 && cr !== -1 && cr > cl + 10) {
        capWs.push(Math.min(bodyWPx * 1.02, cr - cl));
      }
    }
  }
  capWs.sort((a, b) => a - b);
  const capWPx = capWs.length > 0 ? capWs[Math.floor(capWs.length * 0.72)] : bodyWPx * 0.85;

  const botWs: number[] = [];
  for (let y = Math.round(topY + jarHPx * 0.74); y <= Math.round(topY + jarHPx * 0.88); y++) {
    if (y >= 0 && y < ph && leftE[y] !== -1 && rightE[y] !== -1) {
      botWs.push(Math.min(bodyWPx * 1.02, rightE[y] - leftE[y]));
    }
  }
  botWs.sort((a, b) => a - b);
  const lowerWPx = botWs.length > 0 ? botWs[Math.floor(botWs.length * 0.5)] : bodyWPx;

  // Detect baked-in bright studio rim highlight along the outer 12% of dark studio tubs (whey.jpg / cre.jpg)
  // vs full edge-to-edge graphic labels (dy.jpg / dy.png)
  let safeEdgeScale = 0.96;
  if (!hasAlpha && bgLum <= 185) {
    let innerLumSum = 0;
    let innerCnt = 0;
    let rimLumSum = 0;
    let rimCnt = 0;
    const halfB = bodyWPx * 0.5;
    for (let y = Math.round(topY + jarHPx * 0.35); y <= Math.round(topY + jarHPx * 0.72); y += 2) {
      if (y < 0 || y >= ph) continue;
      const rOff = y * pw;
      for (const sgn of [-1, 1]) {
        const ix = Math.max(0, Math.min(pw - 1, Math.round(centerX + sgn * halfB * 0.74)));
        const rx1 = Math.max(0, Math.min(pw - 1, Math.round(centerX + sgn * halfB * 0.94)));
        const rx2 = Math.max(0, Math.min(pw - 1, Math.round(centerX + sgn * halfB * 0.98)));
        innerLumSum += pLum[rOff + ix];
        innerCnt++;
        rimLumSum += Math.max(pLum[rOff + rx1], pLum[rOff + rx2]);
        rimCnt++;
      }
    }
    const avgInner = innerCnt > 0 ? innerLumSum / innerCnt : 50;
    const avgRim = rimCnt > 0 ? rimLumSum / rimCnt : 50;
    if (avgInner < 75 && avgRim > avgInner + 14) {
      // Rim-lit dark matte studio tub: stay cleanly inside the rim-light halo so sides stay silky matte black!
      safeEdgeScale = 0.84;
    } else {
      safeEdgeScale = 0.94;
    }
  }

  // ---- Build 100% SMOOTH ANALYTIC PROFILE (ZERO wavy bokeh bumps, ZERO mushroom cap flare!) ----
  const PN = 192;
  const profHalfHd = new Float32Array(PN);
  const profCxHd = new Float32Array(PN);
  const cxHdVal = (centerX / pw) * hdW;
  const bodyHalfHdVal = ((bodyWPx * 0.5) / pw) * hdW;

  const capRatio = Math.max(0.62, Math.min(1.01, capWPx / Math.max(1, bodyWPx)));
  const isWideFlush = capRatio >= 0.89;
  const capFrac = isWideFlush ? 0.145 : 0.125;
  const neckFrac = capFrac + 0.018;
  const shoulderEndFrac = isWideFlush ? neckFrac + 0.016 : 0.29;
  const lowerTaper = lockCylinder
    ? 1.0
    : Math.max(0.84, Math.min(0.96, lowerWPx / Math.max(1, bodyWPx)));

  for (let i = 0; i < PN; i++) {
    const f = i / (PN - 1);
    let rFrac = 1.0;
    if (f <= capFrac) {
      rFrac = capRatio;
    } else if (f <= neckFrac) {
      rFrac = isWideFlush ? Math.min(1.0, capRatio) * 0.975 : Math.min(1.0, capRatio * 0.965);
    } else if (f <= shoulderEndFrac) {
      if (isWideFlush) {
        const t = (f - neckFrac) / Math.max(0.001, shoulderEndFrac - neckFrac);
        const baseN = Math.min(1.0, capRatio) * 0.975;
        rFrac = baseN + (1.0 - baseN) * t;
      } else {
        const t = (f - neckFrac) / Math.max(0.001, shoulderEndFrac - neckFrac);
        const curve = Math.pow(Math.sin(t * (Math.PI * 0.5)), 0.65);
        const nR = Math.min(1.0, capRatio * 0.965);
        rFrac = nR + (1.0 - nR) * curve;
      }
    } else {
      const tb = (f - shoulderEndFrac) / Math.max(0.001, 1.0 - shoulderEndFrac);
      rFrac = 1.0 + (lowerTaper - 1.0) * tb;
    }
    profHalfHd[i] = bodyHalfHdVal * rFrac;
    profCxHd[i] = cxHdVal;
  }

  const topHdVal = (topY / ph) * hdH;
  const jarHHdVal = (jarHPx / ph) * hdH;

  // Per-row actual opaque bounds in full-HD px (clamps sampling inside solid PNG pixels)
  const profOpaqueMinHd = new Float32Array(PN);
  const profOpaqueMaxHd = new Float32Array(PN);
  for (let i = 0; i < PN; i++) {
    const f = i / (PN - 1);
    const py = Math.max(0, Math.min(ph - 1, Math.round(topY + f * jarHPx)));
    const fallbackMin = profCxHd[i] - profHalfHd[i] * safeEdgeScale;
    const fallbackMax = profCxHd[i] + profHalfHd[i] * safeEdgeScale;
    if (hasAlpha && leftE[py] !== -1 && rightE[py] !== -1 && rightE[py] - leftE[py] > pw * 0.14) {
      const insetPx = Math.max(2.5, (rightE[py] - leftE[py]) * (hdW / pw) * 0.025);
      const minX = (leftE[py] / pw) * hdW + insetPx;
      const maxX = (rightE[py] / pw) * hdW - insetPx;
      if (maxX > minX + 12) {
        profOpaqueMinHd[i] = minX;
        profOpaqueMaxHd[i] = maxX;
      } else {
        profOpaqueMinHd[i] = fallbackMin;
        profOpaqueMaxHd[i] = fallbackMax;
      }
    } else {
      profOpaqueMinHd[i] = fallbackMin;
      profOpaqueMaxHd[i] = fallbackMax;
    }
  }

  // ---- Universal Printed-Label & Cap Interior Edge Detector ----
  // Automatically trims bare curved plastic margins, dark grazing rim falloff, studio rim
  // glare, alpha halos, and background bleed on ANY uploaded product photo so the 360° wrap
  // shows complete continuous cover artwork with ZERO vertical dark/blank gap!
  const detectCleanHorizontalBounds = (
    fStart: number,
    fEnd: number,
    maxOuter: number,
    minInner: number
  ): [number, number] => {
    const STEPS = 99; // nx from -0.98 to +0.98 in steps of 0.02
    const ROW_SAMPLES = 32;
    const alphaOk = new Float32Array(STEPS);
    const avgSat = new Float32Array(STEPS);
    const avgDetail = new Float32Array(STEPS);
    const avgLum = new Float32Array(STEPS);
    const avgR = new Float32Array(STEPS);
    const avgG = new Float32Array(STEPS);
    const avgB = new Float32Array(STEPS);
    const avgBgDist = new Float32Array(STEPS);

    const dyHd = Math.max(2, Math.round((jarHHdVal * (fEnd - fStart)) / (ROW_SAMPLES * 1.6)));
    for (let si = 0; si < STEPS; si++) {
      const nx = -0.98 + si * 0.02;
      let aOk = 0;
      let satSum = 0;
      let detSum = 0;
      let lumSum = 0;
      let rSum = 0;
      let gSum = 0;
      let bSum = 0;
      let bgSum = 0;
      let cnt = 0;

      for (let ri = 0; ri < ROW_SAMPLES; ri++) {
        const fy = fStart + ((ri + 0.5) / ROW_SAMPLES) * (fEnd - fStart);
        const py = Math.max(0, Math.min(hdH - 1, Math.round(topHdVal + fy * jarHHdVal)));
        const rowCx = sampleProfile(profCxHd, fy);
        const rowHalf = sampleProfile(profHalfHd, fy);
        const px = Math.max(0, Math.min(hdW - 1, Math.round(rowCx + nx * rowHalf)));
        const idx = (py * hdW + px) * 4;
        const r = hdData[idx];
        const g = hdData[idx + 1];
        const b = hdData[idx + 2];
        const a = hdData[idx + 3];

        if (!hasAlpha || a >= 235) aOk++;
        const mx = r > g ? (r > b ? r : b) : g > b ? g : b;
        const mn = r < g ? (r < b ? r : b) : g < b ? g : b;
        satSum += mx - mn;
        const l0 = lum(r, g, b);
        lumSum += l0;
        rSum += r;
        gSum += g;
        bSum += b;
        if (!hasAlpha) {
          bgSum += Math.hypot(r - bgR, g - bgG, b - bgB);
        }

        const pyUp = Math.max(0, py - dyHd);
        const pyDn = Math.min(hdH - 1, py + dyHd);
        const iUp = (pyUp * hdW + px) * 4;
        const iDn = (pyDn * hdW + px) * 4;
        const lUp = lum(hdData[iUp], hdData[iUp + 1], hdData[iUp + 2]);
        const lDn = lum(hdData[iDn], hdData[iDn + 1], hdData[iDn + 2]);
        const cDiff =
          Math.abs(hdData[iDn] - hdData[iUp]) +
          Math.abs(hdData[iDn + 1] - hdData[iUp + 1]) +
          Math.abs(hdData[iDn + 2] - hdData[iUp + 2]);
        detSum += Math.abs(lDn - lUp) + cDiff * 0.22;
        cnt++;
      }
      const inv = 1 / Math.max(1, cnt);
      alphaOk[si] = aOk * inv;
      avgSat[si] = satSum * inv;
      avgDetail[si] = detSum * inv;
      avgLum[si] = lumSum * inv;
      avgR[si] = rSum * inv;
      avgG[si] = gSum * inv;
      avgB[si] = bSum * inv;
      avgBgDist[si] = bgSum * inv;
    }

    const scanSide = (sgn: -1 | 1): number => {
      // Measure reference label richness strictly in the outer-mid interior [0.40 .. 0.66]
      // so minimalist centered-logo tubs are NOT mistaken for bare plastic sides!
      let rSat = 0;
      let rDet = 0;
      let rLum = 0;
      let rR = 0;
      let rG = 0;
      let rB = 0;
      let rCnt = 0;
      for (let mag = 0.40; mag <= 0.661; mag += 0.02) {
        const si = Math.max(0, Math.min(STEPS - 1, Math.round((sgn * mag + 0.98) / 0.02)));
        rSat += avgSat[si];
        rDet += avgDetail[si];
        rLum += avgLum[si];
        rR += avgR[si];
        rG += avgG[si];
        rB += avgB[si];
        rCnt++;
      }
      const invR = 1 / Math.max(1, rCnt);
      rSat *= invR;
      rDet *= invR;
      rLum *= invR;
      rR *= invR;
      rG *= invR;
      rB *= invR;

      const isOuterMarginDefect = (mag: number): boolean => {
        const si = Math.max(0, Math.min(STEPS - 1, Math.round((sgn * mag + 0.98) / 0.02)));
        const inSi = Math.max(0, Math.min(STEPS - 1, Math.round((sgn * (mag - 0.06) + 0.98) / 0.02)));

        if (hasAlpha && alphaOk[si] < 0.94) return true;
        if (!hasAlpha && avgBgDist[si] < 26) return true;

        // Bright studio rim highlight or white background halo
        if (avgLum[si] > rLum + 22 && avgLum[si] > avgLum[inSi] + 12) return true;
        if (rLum < 72 && avgLum[si] > rLum + 16 && avgDetail[si] < 10) return true;

        // Severe dark grazing shadow or bare dark plastic margin outside a brighter label
        if (rLum > 52 && avgLum[si] < rLum * 0.54) return true;

        // Bare plastic margin outside a colorful or graphic printed label
        const hasGraphicLabel = rSat > 22 || rDet > 11;
        if (hasGraphicLabel) {
          if (rSat > 22 && avgSat[si] < rSat * 0.44 && avgDetail[si] < Math.max(10, rDet * 0.65)) {
            return true;
          }
          if (rDet > 11 && avgDetail[si] < rDet * 0.38 && avgSat[si] < Math.max(18, rSat * 0.58)) {
            return true;
          }
          const colJump = Math.hypot(avgR[si] - rR, avgG[si] - rG, avgB[si] - rB);
          if (colJump > 48 && avgDetail[si] < 9.5 && avgSat[si] < 22) {
            return true;
          }
        }
        return false;
      };

      let found = minInner;
      const startMag = Math.min(0.94, maxOuter + 0.04);
      for (let mag = startMag; mag >= minInner; mag -= 0.02) {
        if (!isOuterMarginDefect(mag) && !isOuterMarginDefect(Math.max(minInner, mag - 0.02))) {
          found = mag;
          break;
        }
      }
      // Step 2.5% cleanly inside the detected artwork edge so anti-aliased bare plastic never leaks
      const inset = Math.max(minInner, Math.min(maxOuter, found - 0.025));
      return sgn * inset;
    };

    return [scanSide(-1), scanSide(1)];
  };

  const labelMaxOuter = Math.min(0.90, safeEdgeScale);
  const [labelLeftFrac, labelRightFrac] = detectCleanHorizontalBounds(
    Math.max(0.24, shoulderEndFrac + 0.04),
    0.86,
    labelMaxOuter,
    0.68
  );
  const [capLeftFrac, capRightFrac] = detectCleanHorizontalBounds(
    0.025,
    Math.max(0.06, capFrac * 0.86),
    Math.min(0.84, safeEdgeScale),
    0.62
  );

  // ---- Universal Vertical Printed-Label Bounds Detector ----
  // Automatically trims bare exposed plastic neck/shoulder bands right under the lid
  // (e.g. dark plastic gap between cap & artwork) and bare base lips on ANY product photo
  // so the printed artwork covers 100% of the 3D cylinder body cleanly from collar to base!
  let capAvgR = 0;
  let capAvgG = 0;
  let capAvgB = 0;
  let capAvgCnt = 0;
  for (let fy = 0.03; fy <= Math.min(0.11, capFrac * 0.78); fy += 0.015) {
    const py = Math.max(0, Math.min(hdH - 1, Math.round(topHdVal + fy * jarHHdVal)));
    const rCx = sampleProfile(profCxHd, fy);
    const rHalf = sampleProfile(profHalfHd, fy);
    for (let nx = -0.45; nx <= 0.451; nx += 0.15) {
      const px = Math.max(0, Math.min(hdW - 1, Math.round(rCx + nx * rHalf)));
      const idx = (py * hdW + px) * 4;
      capAvgR += hdData[idx];
      capAvgG += hdData[idx + 1];
      capAvgB += hdData[idx + 2];
      capAvgCnt++;
    }
  }
  if (capAvgCnt > 0) {
    capAvgR /= capAvgCnt;
    capAvgG /= capAvgCnt;
    capAvgB /= capAvgCnt;
  }

  const V_STEPS = 110;
  const vStart = Math.max(0.10, capFrac * 0.88);
  const vEnd = 0.985;
  const rowSat = new Float32Array(V_STEPS);
  const rowHDet = new Float32Array(V_STEPS);
  const rowLum = new Float32Array(V_STEPS);
  const rowR = new Float32Array(V_STEPS);
  const rowG = new Float32Array(V_STEPS);
  const rowB = new Float32Array(V_STEPS);

  const dxHd = Math.max(2, Math.round(bodyHalfHdVal * 0.022));
  for (let vi = 0; vi < V_STEPS; vi++) {
    const fy = vStart + (vi / (V_STEPS - 1)) * (vEnd - vStart);
    const py = Math.max(0, Math.min(hdH - 1, Math.round(topHdVal + fy * jarHHdVal)));
    const rCx = sampleProfile(profCxHd, fy);
    const rHalf = sampleProfile(profHalfHd, fy);
    let sSum = 0;
    let dSum = 0;
    let lSum = 0;
    let rSum = 0;
    let gSum = 0;
    let bSum = 0;
    let cnt = 0;

    for (let nx = -0.62; nx <= 0.621; nx += 0.04) {
      const px = Math.max(0, Math.min(hdW - 1, Math.round(rCx + nx * rHalf)));
      const idx = (py * hdW + px) * 4;
      const r = hdData[idx];
      const g = hdData[idx + 1];
      const b = hdData[idx + 2];
      const mx = r > g ? (r > b ? r : b) : g > b ? g : b;
      const mn = r < g ? (r < b ? r : b) : g < b ? g : b;
      sSum += mx - mn;
      lSum += lum(r, g, b);
      rSum += r;
      gSum += g;
      bSum += b;

      const pxL = Math.max(0, px - dxHd);
      const pxR = Math.min(hdW - 1, px + dxHd);
      const iL = (py * hdW + pxL) * 4;
      const iR = (py * hdW + pxR) * 4;
      const lL = lum(hdData[iL], hdData[iL + 1], hdData[iL + 2]);
      const lR = lum(hdData[iR], hdData[iR + 1], hdData[iR + 2]);
      const cDiff =
        Math.abs(hdData[iR] - hdData[iL]) +
        Math.abs(hdData[iR + 1] - hdData[iL + 1]) +
        Math.abs(hdData[iR + 2] - hdData[iL + 2]);
      dSum += Math.abs(lR - lL) + cDiff * 0.22;
      cnt++;
    }
    const inv = 1 / Math.max(1, cnt);
    rowSat[vi] = sSum * inv;
    rowHDet[vi] = dSum * inv;
    rowLum[vi] = lSum * inv;
    rowR[vi] = rSum * inv;
    rowG[vi] = gSum * inv;
    rowB[vi] = bSum * inv;
  }

  // Reference body label stats across the guaranteed central artwork zone [0.36 .. 0.74]
  let refVSumSat = 0;
  let refVSumDet = 0;
  let refVSumLum = 0;
  let refVSumR = 0;
  let refVSumG = 0;
  let refVSumB = 0;
  let refVCnt = 0;
  for (let vi = 0; vi < V_STEPS; vi++) {
    const fy = vStart + (vi / (V_STEPS - 1)) * (vEnd - vStart);
    if (fy >= 0.36 && fy <= 0.74) {
      refVSumSat += rowSat[vi];
      refVSumDet += rowHDet[vi];
      refVSumLum += rowLum[vi];
      refVSumR += rowR[vi];
      refVSumG += rowG[vi];
      refVSumB += rowB[vi];
      refVCnt++;
    }
  }
  const invRV = 1 / Math.max(1, refVCnt);
  const refVSat = refVSumSat * invRV;
  const refVDet = refVSumDet * invRV;
  const refVLum = refVSumLum * invRV;
  const refVR = refVSumR * invRV;
  const refVG = refVSumG * invRV;
  const refVB = refVSumB * invRV;
  const capVsBodyDist = Math.hypot(capAvgR - refVR, capAvgG - refVG, capAvgB - refVB);

  const isBarePlasticRow = (vi: number): boolean => {
    const detLow = rowHDet[vi] < Math.max(7.2, refVDet * 0.34);
    const satLow = rowSat[vi] < Math.max(18, refVSat * 0.42);
    // Still part of a distinct colored cap overhang (e.g. blue/gold/white cap)
    if (
      capVsBodyDist > 42 &&
      Math.hypot(rowR[vi] - capAvgR, rowG[vi] - capAvgG, rowB[vi] - capAvgB) < 38 &&
      detLow
    ) {
      return true;
    }
    if (!detLow) return false;
    // Bare dark/neutral shoulder plastic above a colorful or graphic label
    if (refVSat > 20 && satLow) return true;
    if (refVLum > 52 && rowLum[vi] < refVLum * 0.56) return true;
    const colDist = Math.hypot(rowR[vi] - refVR, rowG[vi] - refVG, rowB[vi] - refVB);
    if (colDist > 38 && satLow) return true;
    // Uniform empty black/dark neck ring directly beneath lid on minimalist tubs
    if (rowHDet[vi] < 4.8 && rowSat[vi] < 14 && rowLum[vi] < 58) return true;
    return false;
  };

  // Scan downward from under the cap to find exact top edge of printed artwork
  const minLabelTop = Math.max(0.135, capFrac + 0.006);
  let detectedTop = minLabelTop;
  for (let vi = 0; vi < V_STEPS; vi++) {
    const fy = vStart + (vi / (V_STEPS - 1)) * (vEnd - vStart);
    if (fy < minLabelTop) continue;
    if (fy > 0.32) {
      detectedTop = 0.28;
      break;
    }
    const nextVi = Math.min(V_STEPS - 1, vi + 1);
    if (!isBarePlasticRow(vi) && !isBarePlasticRow(nextVi)) {
      detectedTop = fy;
      break;
    }
  }
  // Keep a crisp 1% breathing margin above the top letters/border so typography is never clipped
  const labelTopFrac = Math.max(minLabelTop, Math.min(0.30, detectedTop - 0.01));

  // Scan upward from the base to trim exposed bare plastic bottom lip while preserving bottom text
  let detectedBot = 0.968;
  for (let vi = V_STEPS - 1; vi >= 0; vi--) {
    const fy = vStart + (vi / (V_STEPS - 1)) * (vEnd - vStart);
    if (fy < 0.87) {
      detectedBot = 0.955;
      break;
    }
    const prevVi = Math.max(0, vi - 1);
    if (!isBarePlasticRow(vi) && !isBarePlasticRow(prevVi)) {
      detectedBot = fy;
      break;
    }
  }
  const labelBotFrac = Math.max(0.88, Math.min(0.975, detectedBot + 0.01));

  return {
    hdData,
    hdW,
    hdH,
    hasAlpha,
    cxHd: cxHdVal,
    bodyHalfHd: bodyHalfHdVal,
    topHd: topHdVal,
    jarHHd: jarHHdVal,
    capRatioRaw: capRatio,
    lowerRatioRaw: lowerWPx / Math.max(1, bodyWPx),
    bodyWPx,
    jarHPx,
    profHalfHd,
    profCxHd,
    profOpaqueMinHd,
    profOpaqueMaxHd,
    safeEdgeScale,
    labelLeftFrac,
    labelRightFrac,
    capLeftFrac,
    capRightFrac,
    labelTopFrac,
    labelBotFrac,
    capFrac,
    shoulderEndFrac,
  };
}

function sampleProfile(arr: Float32Array, f: number): number {
  const n = arr.length;
  const x = Math.max(0, Math.min(1, f)) * (n - 1);
  const i0 = Math.floor(x);
  const i1 = Math.min(n - 1, i0 + 1);
  return arr[i0] + (arr[i1] - arr[i0]) * (x - i0);
}

function buildPrecision3DModel(
  img: HTMLImageElement,
  props: HeroProduct360Props,
  extraImgs: HTMLImageElement[] = []
): Precision3DModel | null {
  const hay = `${props.category} ${props.name} ${props.colorway || ""}`.toLowerCase();
  const isShaker = hay.includes("شيكر") || hay.includes("shaker");

  const mainBox = measureContainerFromImage(img, !isShaker);
  if (!mainBox) return null;

  const { hdData, hdW, hdH, hasAlpha, bodyHalfHd, topHd, jarHHd } = mainBox;

  // =========================================================================
  // 1) EXACT-OUTLINE GEOMETRY: the 3D lathe follows THIS container's measured
  //    silhouette row-by-row (lid width, shoulder curve, straight body wall),
  //    and the texture is un-projected using the SAME per-row width, so the photo
  //    covers lid + shoulder + body edge-to-edge with zero background leakage.
  // =========================================================================
  const trueAspect = Math.max(0.46, Math.min(1.16, mainBox.bodyWPx / Math.max(1, mainBox.jarHPx)));
  const isCompactJar =
    !isShaker &&
    (/كرياتين|creatine|بري وورك|pre[\s-]*workout|سيترولين|citrulline|bcaa|eaa|أحماض|فيتامين|vitamin|حوارق|burner|300\s*g|300\s*جم|250\s*g|400\s*g|500\s*g|60\s*حصة|60\s*serv/.test(
      hay
    ) ||
      trueAspect >= 0.84);
  const isLargeTub =
    !isShaker &&
    !isCompactJar &&
    /2\.27|2\s*kg|2\s*كجم|5\s*lb|1\.8\s*kg|ماس|mass|واي|whey|أيزو|iso/.test(hay);

  const maxH = isLargeTub ? 1.92 : isCompactJar ? 1.66 : 1.78;
  const maxD = isLargeTub ? 1.48 : isCompactJar ? 1.42 : 1.44;

  let H_WORLD = maxH;
  let diameter = H_WORLD * trueAspect;
  if (diameter > maxD) {
    diameter = maxD;
    H_WORLD = diameter / trueAspect;
  }
  const bodyR = diameter * 0.5;
  const worldPerHd = bodyR / Math.max(1, bodyHalfHd);
  const rAt = (f: number) => sampleProfile(mainBox.profHalfHd, f) * worldPerHd;

  let maxRadius = 0;
  for (let i = 0; i <= 48; i++) maxRadius = Math.max(maxRadius, rAt(i / 48));

  const yBot = -0.9;
  const yFromFrac = (fFromTop: number) => yBot + H_WORLD * (1.0 - fFromTop);
  const profile: ProfilePoint[] = [];

  // ---- STUDIO-CGI CNC-SCULPTED 3D CONTAINER PROFILE ----
  // 1) Flat closed base + smooth 8-step chamfered bottom bevel (grounded contact silhouette)
  const isWideFlushCap = mainBox.capRatioRaw >= 0.88;
  const capBottomF = isWideFlushCap ? 0.132 : 0.122;
  const collarEndF = capBottomF + 0.015;
  const bodyTopF = collarEndF + (isWideFlushCap ? 0.008 : 0.055);
  const bodyBotF = 0.962;
  const lowerTaperWorld = isShaker
    ? Math.max(0.84, Math.min(0.96, mainBox.lowerRatioRaw))
    : 1.0;
  const bodyRAt = (f: number) => {
    const tb = Math.max(0, Math.min(1, (f - bodyTopF) / Math.max(0.001, 1.0 - bodyTopF)));
    return bodyR * (1.0 + (lowerTaperWorld - 1.0) * tb);
  };
  const rBase = bodyRAt(bodyBotF);

  profile.push({ r: 0.0, y: yBot, v: 0.998, mat: 0 });
  profile.push({ r: rBase * 0.86, y: yBot, v: 0.996, mat: 0 });
  for (let i = 1; i <= 6; i++) {
    const ang = (i / 6) * (Math.PI * 0.5);
    const f = 1.0 - (1.0 - bodyBotF) * (1.0 - Math.cos(ang));
    const r = rBase * (0.86 + 0.14 * Math.sin(ang));
    const vBody = Math.min(1.0, 0.96 + (1.0 - i / 6) * 0.04);
    profile.push({ r, y: yFromFrac(f), v: vBody, mat: 0 });
  }

  // 2) Full-Coverage 4K Label Body (mat = 0): v = 1.0 (bottom of label) -> v = 0.0 (top of label
  //    flush under the sculpted lid collar — ZERO bare exposed plastic shoulder gap!)
  const bodySteps = 44;
  for (let i = 0; i <= bodySteps; i++) {
    const t = i / bodySteps; // 0 = bottom -> 1 = top
    const f = bodyBotF - t * (bodyBotF - bodyTopF);
    profile.push({ r: bodyRAt(f), y: yFromFrac(f), v: 1.0 - t, mat: 0 });
  }

  // Sleek upper body lip curving cleanly into the recessed screw-collar (still full-bleed label v -> 0)
  const collarR = bodyR * (isWideFlushCap ? 0.958 : Math.min(0.95, mainBox.capRatioRaw * 0.945));
  const shoulderSteps = isWideFlushCap ? 4 : 10;
  for (let i = 1; i <= shoulderSteps; i++) {
    const t = i / shoulderSteps; // 0 = bodyTopF -> 1 = collarEndF
    const f = bodyTopF - t * (bodyTopF - collarEndF);
    const curve = Math.cos(t * Math.PI * 0.5);
    const r = collarR + (bodyRAt(bodyTopF) - collarR) * Math.pow(curve, 0.72);
    profile.push({ r, y: yFromFrac(f), v: Math.max(0.0, (1 - t) * 0.015), mat: 0 });
  }

  // 3) Glossy Recessed Screw-Ring Collar (mat = 1) — tight physical depth shadow beneath the lid!
  profile.push({ r: collarR, y: yFromFrac(collarEndF), v: 1.0, mat: 1 });
  profile.push({ r: collarR * 0.988, y: yFromFrac(collarEndF - 0.005), v: 0.55, mat: 1 });
  profile.push({ r: collarR * 0.988, y: yFromFrac(capBottomF + 0.002), v: 0.15, mat: 1 });
  profile.push({ r: collarR, y: yFromFrac(capBottomF), v: 0.0, mat: 1 });

  // 4) Sculpted CNC-Molded 3D Knurled Lid (mat = 2) with authentic overhang + beveled chamfers!
  const lidR = bodyR * (isWideFlushCap ? Math.max(1.012, Math.min(1.028, mainBox.capRatioRaw * 1.015)) : Math.max(0.70, mainBox.capRatioRaw));
  // Bottom lid lip (underside overhang bevel)
  profile.push({ r: collarR, y: yFromFrac(capBottomF), v: 1.0, mat: 2 });
  profile.push({ r: lidR * 0.988, y: yFromFrac(capBottomF), v: 0.97, mat: 2 });
  profile.push({ r: lidR, y: yFromFrac(capBottomF - 0.009), v: 0.91, mat: 2 });
  // Vertical knurled grip wall of the lid
  const lidWallSteps = 12;
  for (let i = 1; i <= lidWallSteps; i++) {
    const t = i / lidWallSteps;
    const f = (capBottomF - 0.009) - t * (capBottomF - 0.009 - 0.022);
    profile.push({ r: lidR, y: yFromFrac(f), v: 0.91 - t * 0.70, mat: 2 });
  }
  // Smooth 6-step rounded CNC crown chamfer + slightly recessed precision lid top deck
  for (let i = 1; i <= 6; i++) {
    const ang = (i / 6) * (Math.PI * 0.5);
    const f = 0.022 * (1.0 - Math.sin(ang));
    const r = lidR * (0.935 + 0.065 * Math.cos(ang));
    profile.push({ r, y: yFromFrac(f), v: 0.21 * (1.0 - i / 6), mat: 2 });
  }
  profile.push({ r: lidR * 0.86, y: yFromFrac(0.002), v: 0.01, mat: 2 });
  profile.push({ r: 0.0, y: yFromFrac(0.002), v: 0.0, mat: 2 });

  // =========================================================================
  // 2) SAMPLE CLEAN REAL BODY & TRUE-CHROMA LID COLORS FROM FULL-HD PHOTO
  // =========================================================================
  const readHdPixel = (fx: number, fy: number): [number, number, number] => {
    const x0 = Math.max(0, Math.min(hdW - 1, Math.floor(fx)));
    const y0 = Math.max(0, Math.min(hdH - 1, Math.floor(fy)));
    const x1 = Math.min(hdW - 1, x0 + 1);
    const y1 = Math.min(hdH - 1, y0 + 1);
    const tx = fx - x0;
    const ty = fy - y0;
    const i00 = (y0 * hdW + x0) * 4;
    const i10 = (y0 * hdW + x1) * 4;
    const i01 = (y1 * hdW + x0) * 4;
    const i11 = (y1 * hdW + x1) * 4;
    return [
      (hdData[i00] * (1 - tx) + hdData[i10] * tx) * (1 - ty) +
        (hdData[i01] * (1 - tx) + hdData[i11] * tx) * ty,
      (hdData[i00 + 1] * (1 - tx) + hdData[i10 + 1] * tx) * (1 - ty) +
        (hdData[i01 + 1] * (1 - tx) + hdData[i11 + 1] * tx) * ty,
      (hdData[i00 + 2] * (1 - tx) + hdData[i10 + 2] * tx) * (1 - ty) +
        (hdData[i01 + 2] * (1 - tx) + hdData[i11 + 2] * tx) * ty,
    ];
  };

  const bodySamples: Array<[number, number, number, number]> = [];
  for (let fy = mainBox.labelTopFrac + 0.05; fy <= mainBox.labelBotFrac - 0.05; fy += 0.035) {
    const py = topHd + fy * jarHHd;
    const cxRow = sampleProfile(mainBox.profCxHd, fy);
    const halfRow = sampleProfile(mainBox.profHalfHd, fy);
    for (let fx = -0.6; fx <= 0.6; fx += 0.08) {
      const [r, g, b] = readHdPixel(cxRow + fx * halfRow, py);
      bodySamples.push([r, g, b, 0.299 * r + 0.587 * g + 0.114 * b]);
    }
  }
  bodySamples.sort((a, b) => a[3] - b[3]);
  const bodyPick = bodySamples[Math.floor(bodySamples.length * 0.25)] || [16, 18, 22, 18];
  const bodyColor: [number, number, number] = [bodyPick[0], bodyPick[1], bodyPick[2]];
  const bodyIsDark = bodyPick[3] < 115;

  // Median-filtered core lid color sampling (rejects blown-out glare & dark rim shadows -> exact pure cap pigment!)
  const capSamples: Array<[number, number, number, number]> = [];
  const capSampleEnd = Math.min(0.105, mainBox.capFrac * 0.74);
  for (let fy = 0.028; fy <= capSampleEnd; fy += 0.01) {
    const py = topHd + fy * jarHHd;
    const cxRow = sampleProfile(mainBox.profCxHd, fy);
    const halfRow = sampleProfile(mainBox.profHalfHd, fy);
    for (let fx = -0.46; fx <= 0.46; fx += 0.08) {
      const [r, g, b] = readHdPixel(cxRow + fx * halfRow, py);
      capSamples.push([r, g, b, 0.299 * r + 0.587 * g + 0.114 * b]);
    }
  }
  capSamples.sort((a, b) => a[3] - b[3]);
  const trimLo = Math.floor(capSamples.length * 0.22);
  const trimHi = Math.max(trimLo + 1, Math.floor(capSamples.length * 0.78));
  let capRSum = 0;
  let capGSum = 0;
  let capBSum = 0;
  let capCnt = 0;
  for (let i = trimLo; i < trimHi; i++) {
    capRSum += capSamples[i][0];
    capGSum += capSamples[i][1];
    capBSum += capSamples[i][2];
    capCnt++;
  }
  const capCol255: [number, number, number] =
    capCnt > 0 ? [capRSum / capCnt, capGSum / capCnt, capBSum / capCnt] : [28, 30, 35];
  const capLum = 0.299 * capCol255[0] + 0.587 * capCol255[1] + 0.114 * capCol255[2];
  const capChroma =
    Math.max(capCol255[0], capCol255[1], capCol255[2]) -
    Math.min(capCol255[0], capCol255[1], capCol255[2]);
  // Accurately identify metallic gold or brushed silver caps (never misclassify blue/red/black molded polymer!)
  const isGoldCap =
    capLum > 82 &&
    capCol255[0] > capCol255[1] &&
    capCol255[1] > capCol255[2] + 16 &&
    capCol255[0] - capCol255[2] > 32;
  const isSilverCap = capLum > 128 && capChroma < 16;
  const capIsMetallic = isGoldCap || isSilverCap;

  // =========================================================================
  // 3) BUILD ULTRA-PURE 4K (4096 x 1024) FULL-COVERAGE LABEL WRAP TEXTURE
  //    100% of all 1024 vertical pixels are dedicated strictly to the active
  //    printed label [labelTopFrac..labelBotFrac] (+22% extra clarity!), with
  //    non-singular arc unwrapping, C¹ cosine seam crossfade, and subtle
  //    halo-free studio sharpening so EVERY letter & graphic is razor-crisp!
  // =========================================================================
  const TW = 4096;
  const TH = 1024;
  const HW = TW >> 1;
  const texCanvas = document.createElement("canvas");
  texCanvas.width = TW;
  texCanvas.height = TH;
  const tctx = texCanvas.getContext("2d")!;
  const outImg = tctx.createImageData(TW, TH);
  const out32 = new Uint32Array(outImg.data.buffer);

  const ARC_ALPHA = 0.96;
  const INV_SIN_ALPHA = 1 / Math.sin(ARC_ALPHA);
  const BLEND_PX = 96; // ~8.4° on each side of ±90° -> C¹ seamless texture-preserving overlap

  const arcUnwrap = (normU: number): number => {
    const folded = normU > 1 ? 2 - normU : normU < -1 ? -2 - normU : normU;
    return Math.sin(folded * ARC_ALPHA) * INV_SIN_ALPHA;
  };

  const coreArcTable = new Float32Array(HW);
  for (let hx = 0; hx < HW; hx++) {
    coreArcTable[hx] = arcUnwrap((hx - 1024) / 1024);
  }

  const clampByte = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v));
  const bodyPack =
    (255 << 24) |
    (clampByte(bodyColor[2]) << 16) |
    (clampByte(bodyColor[1]) << 8) |
    clampByte(bodyColor[0]);
  out32.fill(bodyPack);

  const backBox =
    extraImgs.length > 0 ? measureContainerFromImage(extraImgs[0], !isShaker) || mainBox : mainBox;

  const sampleArcAt = (
    box: MeasuredContainerBox,
    vLabel: number, // 0 = exact top of printed label -> 1 = exact bottom of printed label
    arcCoord: number, // -1 (clean left artwork edge) .. +1 (clean right artwork edge)
    subR: number,
    subG: number,
    subB: number
  ): [number, number, number] => {
    const sData = box.hdData;
    const sW = box.hdW;
    const sMaxX = sW - 1;
    const sMaxY = box.hdH - 1;

    // Map vLabel ∈ [0..1] exclusively across the active printed label [labelTopFrac..labelBotFrac]
    const f = box.labelTopFrac + vLabel * (box.labelBotFrac - box.labelTopFrac);
    const srcYf = box.topHd + f * box.jarHHd;
    const y0 = srcYf < 0 ? 0 : srcYf > sMaxY ? sMaxY : srcYf | 0;
    const y1 = y0 < sMaxY ? y0 + 1 : sMaxY;
    const tyF = srcYf - y0;
    const invTy = 1 - tyF;

    const mappedFrac =
      box.labelLeftFrac + (arcCoord * 0.5 + 0.5) * (box.labelRightFrac - box.labelLeftFrac);
    const rowHalf = Math.max(8, sampleProfile(box.profHalfHd, f));
    const rowCx = sampleProfile(box.profCxHd, f);
    let fx = rowCx + rowHalf * mappedFrac;

    // Clamp strictly inside solid opaque PNG interior so transparent edges never inject dark stripes
    if (box.hasAlpha) {
      const opMin = sampleProfile(box.profOpaqueMinHd, f);
      const opMax = sampleProfile(box.profOpaqueMaxHd, f);
      if (fx < opMin) fx = opMin;
      else if (fx > opMax) fx = opMax;
    }

    const x0 = fx < 0 ? 0 : fx > sMaxX ? sMaxX : fx | 0;
    const x1 = x0 < sMaxX ? x0 + 1 : sMaxX;
    const txF = fx - x0;
    const invTx = 1 - txF;

    const w00 = invTx * invTy;
    const w10 = txF * invTy;
    const w01 = invTx * tyF;
    const w11 = txF * tyF;

    const i00 = (y0 * sW + x0) * 4;
    const i10 = (y0 * sW + x1) * 4;
    const i01 = (y1 * sW + x0) * 4;
    const i11 = (y1 * sW + x1) * 4;

    let pr = sData[i00] * w00 + sData[i10] * w10 + sData[i01] * w01 + sData[i11] * w11;
    let pg = sData[i00 + 1] * w00 + sData[i10 + 1] * w10 + sData[i01 + 1] * w01 + sData[i11 + 1] * w11;
    let pb = sData[i00 + 2] * w00 + sData[i10 + 2] * w10 + sData[i01 + 2] * w01 + sData[i11 + 2] * w11;

    if (box.hasAlpha) {
      const pa =
        (sData[i00 + 3] * w00 + sData[i10 + 3] * w10 + sData[i01 + 3] * w01 + sData[i11 + 3] * w11) /
        255;
      const inv = 1 - pa;
      pr = pr * pa + subR * inv;
      pg = pg * pa + subG * inv;
      pb = pb * pa + subB * inv;
    }
    return [pr, pg, pb];
  };

  const pack = (r: number, g: number, b: number) =>
    (255 << 24) |
    ((b < 0 ? 0 : b > 255 ? 255 : (b + 0.5) | 0) << 16) |
    ((g < 0 ? 0 : g > 255 ? 255 : (g + 0.5) | 0) << 8) |
    (r < 0 ? 0 : r > 255 ? 255 : (r + 0.5) | 0);

  const blendLen = BLEND_PX * 2;
  const blendW = new Float32Array(blendLen);
  const blendArcOut = new Float32Array(blendLen);
  const blendArcIn = new Float32Array(blendLen);
  for (let bi = 0; bi < blendLen; bi++) {
    const d = bi - BLEND_PX;
    const p = (d + BLEND_PX) / blendLen;
    blendW[bi] = 0.5 - 0.5 * Math.cos(Math.PI * p);
    blendArcOut[bi] = arcUnwrap(1 + d / 1024);
    blendArcIn[bi] = arcUnwrap(-1 + d / 1024);
  }

  const sameBack = backBox === mainBox;
  const subR = bodyColor[0];
  const subG = bodyColor[1];
  const subB = bodyColor[2];

  for (let ty = 0; ty < TH; ty++) {
    const vLabel = ty / (TH - 1);
    const row32Off = ty * TW;

    // 1) Crisp unblended core of Front (x = BLEND_PX .. HW - BLEND_PX - 1) and Back
    for (let hx = BLEND_PX; hx < HW - BLEND_PX; hx++) {
      const arc = coreArcTable[hx];
      const [fr, fg, fb] = sampleArcAt(mainBox, vLabel, arc, subR, subG, subB);
      const packedF = pack(fr, fg, fb);
      out32[row32Off + hx] = packedF;
      if (sameBack) {
        out32[row32Off + HW + hx] = packedF;
      } else {
        const [br, bg, bb] = sampleArcAt(backBox, vLabel, arc, subR, subG, subB);
        out32[row32Off + HW + hx] = pack(br, bg, bb);
      }
    }

    // 2) C¹ cosine overlap cross-fade across BOTH ±90° joins (x ≈ HW and x ≈ 0 / TW)
    for (let bi = 0; bi < blendLen; bi++) {
      const w = blendW[bi];
      const invW = 1 - w;
      const arcOut = blendArcOut[bi];
      const arcIn = blendArcIn[bi];

      const [fOr, fOg, fOb] = sampleArcAt(mainBox, vLabel, arcOut, subR, subG, subB);
      const [bIr, bIg, bIb] = sameBack
        ? sampleArcAt(mainBox, vLabel, arcIn, subR, subG, subB)
        : sampleArcAt(backBox, vLabel, arcIn, subR, subG, subB);
      const rJoinPacked = pack(fOr * invW + bIr * w, fOg * invW + bIg * w, fOb * invW + bIb * w);
      out32[row32Off + (HW - BLEND_PX + bi)] = rJoinPacked;

      const xLeft = (TW - BLEND_PX + bi) % TW;
      if (sameBack) {
        out32[row32Off + xLeft] = rJoinPacked;
      } else {
        const [bOr, bOg, bOb] = sampleArcAt(backBox, vLabel, arcOut, subR, subG, subB);
        const [fIr, fIg, fIb] = sampleArcAt(mainBox, vLabel, arcIn, subR, subG, subB);
        out32[row32Off + xLeft] = pack(bOr * invW + fIr * w, bOg * invW + fIg * w, bOb * invW + fIb * w);
      }
    }
  }

  tctx.putImageData(outImg, 0, 0);

  return {
    profile,
    textureCanvas: texCanvas,
    maxRadius,
    capColor: [capCol255[0] / 255, capCol255[1] / 255, capCol255[2] / 255],
    capIsMetallic,
    bodyIsDark,
  };
}

function buildLatheGeometry(profile: ProfilePoint[], segments = 96) {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const materials: number[] = [];
  const indices: number[] = [];

  const profNormals: Array<{ nr: number; ny: number }> = [];
  for (let i = 0; i < profile.length; i++) {
    const prev = profile[Math.max(0, i - 1)];
    const next = profile[Math.min(profile.length - 1, i + 1)];
    const cur = profile[i];

    let dr = next.r - prev.r;
    let dy = next.y - prev.y;
    if (i > 0 && cur.mat !== prev.mat) {
      dr = next.r - cur.r;
      dy = next.y - cur.y;
    } else if (i < profile.length - 1 && cur.mat !== next.mat) {
      dr = cur.r - prev.r;
      dy = cur.y - prev.y;
    }
    const len = Math.hypot(dr, dy) || 1;
    profNormals.push({ nr: dy / len, ny: -dr / len });
  }

  for (let i = 0; i < profile.length; i++) {
    const p = profile[i];
    const n = profNormals[i];
    for (let s = 0; s <= segments; s++) {
      const u = s / segments;
      const theta = (u - 0.25) * Math.PI * 2;
      const sinT = Math.sin(theta);
      const cosT = Math.cos(theta);

      positions.push(p.r * sinT, p.y, p.r * cosT);
      normals.push(n.nr * sinT, n.ny, n.nr * cosT);
      uvs.push(u, p.v);
      materials.push(p.mat);
    }
  }

  const ring = segments + 1;
  for (let i = 0; i < profile.length - 1; i++) {
    if (profile[i].mat !== profile[i + 1].mat) continue;
    for (let s = 0; s < segments; s++) {
      const a = i * ring + s;
      const b = (i + 1) * ring + s;
      const c = (i + 1) * ring + (s + 1);
      const d = i * ring + (s + 1);
      indices.push(a, d, b);
      indices.push(b, d, c);
    }
  }

  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    uvs: new Float32Array(uvs),
    materials: new Float32Array(materials),
    indices: new Uint16Array(indices),
  };
}

const VERT_SHADER = `
  attribute vec3 aPos;
  attribute vec3 aNorm;
  attribute vec2 aUv;
  attribute float aMat;

  uniform mat4 uMvp;
  uniform mat3 uNormalMat;
  uniform mat4 uModel;

  varying vec3 vWorldNormal;
  varying vec3 vWorldPos;
  varying vec2 vUv;
  varying float vMat;

  void main() {
    vWorldNormal = normalize(uNormalMat * aNorm);
    vec4 wp = uModel * vec4(aPos, 1.0);
    vWorldPos = wp.xyz;
    vUv = aUv;
    vMat = aMat;
    gl_Position = uMvp * vec4(aPos, 1.0);
  }
`;

// Studio-CGI Commercial 4K PBR Shader: GPU micro-sharpened print clarity + sculpted knurled 3D lid + collar AO
const FRAG_SHADER = `
  precision highp float;

  varying vec3 vWorldNormal;
  varying vec3 vWorldPos;
  varying vec2 vUv;
  varying float vMat;

  uniform sampler2D uTex;
  uniform vec3 uCamPos;
  uniform vec3 uCapColor;
  uniform float uCapMetallic;

  vec3 brushedMetalCap(vec3 baseTint, vec3 R, float brush) {
    float leftBox = pow(max(0.0, dot(R, normalize(vec3(-0.72, 0.36, 0.59)))), 11.0);
    float rightBox = pow(max(0.0, dot(R, normalize(vec3(0.84, 0.24, 0.48)))), 16.0);
    float darkBand = smoothstep(-0.35, 0.50, sin(R.x * 4.8 + R.z * 2.2));
    float topGlow = smoothstep(0.42, 0.96, R.y) * 0.52;

    vec3 shadowCol = baseTint * 0.34;
    vec3 midCol = baseTint * 1.16;
    vec3 hiCol = mix(baseTint * 1.48, vec3(1.0, 0.96, 0.84), 0.64);

    vec3 col = mix(shadowCol, midCol, darkBand);
    col = mix(col, hiCol, clamp(leftBox * 0.88 + rightBox * 0.54 + topGlow, 0.0, 1.0));
    col *= (0.94 + brush * 0.10);
    return col;
  }

  void main() {
    vec3 N = normalize(vWorldNormal);
    vec3 V = normalize(uCamPos - vWorldPos);

    // Three-point commercial studio softbox lighting harmonized with overhead golden spotlight
    vec3 Lkey  = normalize(vec3(-1.18, 0.88, 1.92));
    vec3 Lfill = normalize(vec3(1.65, 0.45, 1.15));
    vec3 Ltop  = normalize(vec3(0.0, 2.55, 0.95));
    vec3 LrimR = normalize(vec3(2.35, 0.28, -0.25));
    vec3 LrimL = normalize(vec3(-2.35, 0.32, -0.20));

    float ndv = max(dot(N, V), 0.0);
    float fresnel = pow(1.0 - ndv, 3.4);

    vec3 color;

    if (vMat > 1.5) {
      // MATERIAL 2: Precision Sculpted 3D Knurled Lid (100 crisp physical grip flutes + CNC bevel highlights)
      float wallMask = smoothstep(0.20, 0.32, vUv.y) * smoothstep(0.95, 0.85, vUv.y) * (1.0 - smoothstep(0.22, 0.52, abs(N.y)));
      float ribAngle = vUv.x * 628.31853; // 100 precision grip flutes around 360°
      float ribSlope = cos(ribAngle) * wallMask;
      float ribValley = 0.5 + 0.5 * sin(ribAngle);
      vec3 T = normalize(vec3(-N.z, 0.0, N.x) + vec3(0.0001, 0.0, 0.0));
      vec3 Ncap = normalize(N + T * (ribSlope * 0.17));
      vec3 Rcap = reflect(-V, Ncap);

      vec3 Hkey = normalize(Lkey + V);
      vec3 Hfill = normalize(Lfill + V);
      vec3 Htop = normalize(Ltop + V);

      float ndlKey = max(dot(Ncap, Lkey), 0.0);
      float ndlFill = max(dot(Ncap, Lfill), 0.0);
      float ndlTop = max(dot(Ncap, Ltop), 0.0);
      float specKey = pow(max(dot(Ncap, Hkey), 0.0), 68.0);
      float specBroad = pow(max(dot(Ncap, Hkey), 0.0), 16.0);
      float specFill = pow(max(dot(Ncap, Hfill), 0.0), 42.0);
      float specTop = pow(max(dot(Ncap, Htop), 0.0), 38.0);
      float stripL = pow(max(0.0, dot(normalize(vec3(Rcap.x, Rcap.y * 0.25, Rcap.z)), normalize(vec3(-0.68, 0.10, 0.72)))), 26.0);
      float ribAO = mix(1.0, 0.88 + 0.12 * ribValley, wallMask);
      float crownGlow = smoothstep(0.28, 0.88, N.y) * 0.16;

      if (uCapMetallic > 0.5) {
        float fineBrush = sin(vUv.y * 420.0) * 0.5 + sin(vUv.y * 860.0) * 0.25;
        vec3 metal = brushedMetalCap(uCapColor, Rcap, fineBrush);
        color = metal * (0.64 + 0.42 * ndlKey + 0.16 * ndlFill + 0.20 * ndlTop) * ribAO;
        color += vec3(1.0, 0.96, 0.85) * (specKey * 0.82 + specTop * 0.36 + stripL * 0.22);
      } else {
        // Photorealistic injection-molded satin-gloss polymer lid (pure pigment + dual studio softboxes)
        vec3 baseCap = uCapColor * (0.48 + 0.52 * ndlKey + 0.22 * ndlFill + 0.22 * ndlTop + crownGlow) * ribAO;
        vec3 clearcoat = vec3(0.98, 0.97, 0.95) * (specKey * 0.58 + specBroad * 0.14 + specFill * 0.18 + specTop * 0.28 + stripL * 0.24);
        color = baseCap + clearcoat;
      }
      // Subtle warm gold overhead bounce rim on the cap bevel
      color += vec3(0.96, 0.82, 0.46) * fresnel * 0.22;
    } else if (vMat > 0.5) {
      // MATERIAL 1: Machined Dark Glossy Recessed Screw-Ring Collar (crisp physical depth under lid)
      vec3 Hkey = normalize(Lkey + V);
      float ndlKey = max(dot(N, Lkey), 0.0);
      float sharpSpec = pow(max(dot(N, Hkey), 0.0), 96.0);
      float grooveAO = mix(0.42, 0.92, smoothstep(0.0, 0.45, vUv.y) * smoothstep(1.0, 0.55, vUv.y));
      color = vec3(0.028, 0.030, 0.036) * (0.45 + 0.75 * ndlKey) * grooveAO;
      color += vec3(0.92, 0.84, 0.62) * sharpSpec * 0.46;
      color += vec3(0.92, 0.76, 0.38) * fresnel * 0.26;
    } else {
      // MATERIAL 0: Ultra-Pure 4K GPU-Sharpened Printed Label Sleeve (zero milky haze, razor-crisp typography)
      vec2 texel = vec2(1.0 / 4096.0, 1.0 / 1024.0);
      vec3 c0 = texture2D(uTex, vUv).rgb;
      vec3 nL = texture2D(uTex, vec2(vUv.x - texel.x, vUv.y)).rgb;
      vec3 nR = texture2D(uTex, vec2(vUv.x + texel.x, vUv.y)).rgb;
      vec3 nU = texture2D(uTex, vec2(vUv.x, clamp(vUv.y - texel.y, 0.001, 0.999))).rgb;
      vec3 nD = texture2D(uTex, vec2(vUv.x, clamp(vUv.y + texel.y, 0.001, 0.999))).rgb;
      vec3 detail = clamp(c0 - 0.25 * (nL + nR + nU + nD), vec3(-0.13), vec3(0.13));
      vec3 texCol = clamp(c0 + detail * 0.62, 0.0, 1.0);

      // Gentle print-grade purity: clean rich blacks + natural ink saturation without clipping
      float luma = dot(texCol, vec3(0.299, 0.587, 0.114));
      texCol = clamp(mix(vec3(luma), texCol, 1.07), 0.0, 1.0);

      // Detect gold/warm metallic ink accents on the label for crisp foil gleam
      float foil = smoothstep(0.14, 0.44, texCol.r - texCol.b * 0.58) * smoothstep(0.24, 0.56, texCol.r);

      vec3 R = reflect(-V, N);
      vec3 Hkey = normalize(Lkey + V);
      vec3 HrimR = normalize(LrimR + V);
      vec3 HrimL = normalize(LrimL + V);

      float ndlKey = max(dot(N, Lkey), 0.0);
      float ndlFill = max(dot(N, Lfill), 0.0);
      float ndlTop = max(dot(N, Ltop), 0.0);

      // True cylindrical studio shading: front stays bright & pure, sides curve smoothly into 3D depth
      float wrapLit = 0.66 + 0.34 * ndlKey + 0.14 * ndlFill + 0.08 * ndlTop;
      // Physical contact Ambient Occlusion right beneath the overhanging lid & along the rounded base
      float topAO = mix(0.70, 1.0, smoothstep(0.0, 0.065, vUv.y));
      float botAO = mix(0.74, 1.0, smoothstep(1.0, 0.925, vUv.y));
      color = texCol * (wrapLit * topAO * botAO);

      // Crisp narrow studio softbox laminated-label clearcoat strip (replaces old washed-out haze!)
      float softboxStrip = pow(max(0.0, dot(normalize(vec3(R.x, R.y * 0.16, R.z)), normalize(vec3(-0.62, 0.05, 0.78)))), 42.0);
      float microClearcoat = pow(max(dot(N, Hkey), 0.0), 110.0);
      float specFoil = pow(max(dot(N, Hkey), 0.0), 56.0);
      color += vec3(0.95, 0.94, 0.92) * (softboxStrip * 0.14 + microClearcoat * 0.16) * (1.0 - foil * 0.5);
      color += vec3(1.0, 0.93, 0.72) * specFoil * (0.48 * foil);

      // Dual studio contour rim highlights sculpting razor-sharp 3D edges against the volcanic basalt backdrop
      float rimR = pow(max(dot(N, HrimR), 0.0), 26.0);
      float rimL = pow(max(dot(N, HrimL), 0.0), 28.0);
      color += vec3(0.96, 0.80, 0.42) * fresnel * (0.28 + rimR * 0.42 + rimL * 0.24);
    }

    gl_FragColor = vec4(clamp(color, 0.0, 1.0), 1.0);
  }
`;

function mat4Perspective(fovRad: number, aspect: number, near: number, far: number): Float32Array {
  const f = 1.0 / Math.tan(fovRad / 2);
  const nf = 1 / (near - far);
  return new Float32Array([
    f / aspect, 0, 0, 0,
    0, f, 0, 0,
    0, 0, (far + near) * nf, -1,
    0, 0, 2 * far * near * nf, 0,
  ]);
}

function mat4Multiply(a: Float32Array, b: Float32Array): Float32Array {
  const out = new Float32Array(16);
  for (let col = 0; col < 4; col++) {
    for (let row = 0; row < 4; row++) {
      out[col * 4 + row] =
        a[0 * 4 + row] * b[col * 4 + 0] +
        a[1 * 4 + row] * b[col * 4 + 1] +
        a[2 * 4 + row] * b[col * 4 + 2] +
        a[3 * 4 + row] * b[col * 4 + 3];
    }
  }
  return out;
}

function mat4Translate(x: number, y: number, z: number): Float32Array {
  return new Float32Array([
    1, 0, 0, 0,
    0, 1, 0, 0,
    0, 0, 1, 0,
    x, y, z, 1,
  ]);
}

function mat4RotateX(rad: number): Float32Array {
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return new Float32Array([
    1, 0, 0, 0,
    0, c, s, 0,
    0, -s, c, 0,
    0, 0, 0, 1,
  ]);
}

function mat4RotateY(rad: number): Float32Array {
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return new Float32Array([
    c, 0, -s, 0,
    0, 1, 0, 0,
    s, 0, c, 0,
    0, 0, 0, 1,
  ]);
}

function mat3FromMat4(m: Float32Array): Float32Array {
  return new Float32Array([
    m[0], m[1], m[2],
    m[4], m[5], m[6],
    m[8], m[9], m[10],
  ]);
}

export function HeroProduct360(props: HeroProduct360Props) {
  const { name, brand, category, colorway, nutritionFacts, slug, imageUrl, galleryImages } = props;
  const galleryKey = (galleryImages || []).slice(0, 3).join(",");
  const [, setLocation] = useLocation();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [modelReady, setModelReady] = useState(() =>
    Boolean(precisionCache.get(getHeroCacheKey(imageUrl, brand, galleryImages, name, category)))
  );
  const [fallbackMode, setFallbackMode] = useState(() => isNonCylindricalAccessory(category, name));

  const interaction = useRef({
    isDragging: false,
    lastX: 0,
    moved: 0,
    angleY: -0.18,
    velocity: 0,
    isHovered: false,
  });

  useEffect(() => {
    if (isNonCylindricalAccessory(category, name)) {
      setFallbackMode(true);
      setModelReady(false);
      return;
    }

    const canvas = canvasRef.current;
    if (!canvas) return;

    const gl = canvas.getContext("webgl", {
      alpha: true,
      antialias: true,
      premultipliedAlpha: true,
      powerPreference: "high-performance",
    });

    if (!gl) {
      setFallbackMode(true);
      return;
    }
    setFallbackMode(false);

    const compileShader = (type: number, source: string) => {
      const sh = gl.createShader(type);
      if (!sh) return null;
      gl.shaderSource(sh, source);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        console.error("[HeroProduct360] Shader error:", gl.getShaderInfoLog(sh));
        gl.deleteShader(sh);
        return null;
      }
      return sh;
    };

    const vs = compileShader(gl.VERTEX_SHADER, VERT_SHADER);
    const fs = compileShader(gl.FRAGMENT_SHADER, FRAG_SHADER);
    if (!vs || !fs) {
      setFallbackMode(true);
      return;
    }

    const program = gl.createProgram()!;
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      setFallbackMode(true);
      return;
    }
    gl.useProgram(program);

    const uMvp = gl.getUniformLocation(program, "uMvp");
    const uModel = gl.getUniformLocation(program, "uModel");
    const uNormalMat = gl.getUniformLocation(program, "uNormalMat");
    const uCamPos = gl.getUniformLocation(program, "uCamPos");
    const uTex = gl.getUniformLocation(program, "uTex");
    const uCapColor = gl.getUniformLocation(program, "uCapColor");
    const uCapMetallic = gl.getUniformLocation(program, "uCapMetallic");

    gl.uniform1i(uTex, 0);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
    gl.clearColor(0, 0, 0, 0);

    const texture = gl.createTexture()!;
    const anisoExt =
      gl.getExtension("EXT_texture_filter_anisotropic") ||
      gl.getExtension("WEBKIT_EXT_texture_filter_anisotropic");

    let posBuf: WebGLBuffer | null = null;
    let normBuf: WebGLBuffer | null = null;
    let uvBuf: WebGLBuffer | null = null;
    let matBuf: WebGLBuffer | null = null;
    let idxBuf: WebGLBuffer | null = null;
    let indexCount = 0;
    let activeMaxRadius = 0.78;
    let activeCapColor: [number, number, number] = [0.75, 0.62, 0.34];
    let activeCapMetallic = 1.0;

    const bindAttr = (data: Float32Array, attrib: string, size: number) => {
      const buf = gl.createBuffer()!;
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      const loc = gl.getAttribLocation(program, attrib);
      if (loc >= 0) {
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
      }
      return buf;
    };

    const mountModel = (built: Precision3DModel) => {
      const mesh = buildLatheGeometry(built.profile, 128);
      posBuf = bindAttr(mesh.positions, "aPos", 3);
      normBuf = bindAttr(mesh.normals, "aNorm", 3);
      uvBuf = bindAttr(mesh.uvs, "aUv", 2);
      matBuf = bindAttr(mesh.materials, "aMat", 1);

      idxBuf = gl.createBuffer()!;
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idxBuf);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.indices, gl.STATIC_DRAW);
      indexCount = mesh.indices.length;
      activeMaxRadius = built.maxRadius;
      activeCapColor = built.capColor;
      activeCapMetallic = built.capIsMetallic ? 1.0 : 0.0;

      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, built.textureCanvas);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      if (anisoExt) {
        const maxAniso = gl.getParameter(anisoExt.MAX_TEXTURE_MAX_ANISOTROPY_EXT) || 4;
        gl.texParameterf(gl.TEXTURE_2D, anisoExt.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(16, maxAniso));
      }
      setModelReady(true);
    };

    let disposed = false;
    const cacheKey = getHeroCacheKey(imageUrl, brand, galleryImages, name, category);
    const cached = precisionCache.get(cacheKey);
    if (cached) {
      mountModel(cached);
    } else {
      setModelReady(false);
      void prewarmHeroProduct360({
        imageUrl,
        galleryImages,
        name,
        brand,
        category,
        colorway,
        nutritionFacts,
        slug,
      }).then((built) => {
        if (disposed) return;
        if (built) {
          mountModel(built);
        } else {
          setFallbackMode(true);
        }
      });
    }

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 3);
      const rect = canvas.getBoundingClientRect();
      const targetW = Math.max(1, Math.round(rect.width * dpr));
      const targetH = Math.max(1, Math.round(rect.height * dpr));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      gl.viewport(0, 0, canvas.width, canvas.height);
    };
    resize();

    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    const reducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let rafId = 0;
    let lastTime = performance.now();
    let isInViewport = true;

    const startLoop = () => {
      if (disposed || rafId !== 0) return;
      lastTime = performance.now();
      rafId = requestAnimationFrame(render);
    };

    const stopLoop = () => {
      if (rafId !== 0) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    const io =
      typeof IntersectionObserver !== "undefined"
        ? new IntersectionObserver(
            (entries) => {
              isInViewport = entries[0]?.isIntersecting ?? true;
              if (isInViewport && !document.hidden) {
                startLoop();
              } else {
                stopLoop();
              }
            },
            { threshold: 0.05 }
          )
        : null;
    io?.observe(canvas);

    const onVisChange = () => {
      if (document.hidden) stopLoop();
      else if (isInViewport) startLoop();
    };
    document.addEventListener("visibilitychange", onVisChange);

    const render = (now: number) => {
      rafId = 0;
      if (disposed || !isInViewport || document.hidden) return;
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;

      const s = interaction.current;
      if (!s.isDragging) {
        if (Math.abs(s.velocity) > 0.002) {
          s.angleY += s.velocity * dt * 60;
          s.velocity *= Math.pow(0.92, dt * 60);
        } else if (!reducedMotion) {
          // Silky continuous automatic 360° luxury turntable spin (steady, zero clipping!)
          const speed = s.isHovered ? 0.22 : 0.56;
          s.angleY += speed * dt;
        }
      }

      if (indexCount > 0) {
        // 85mm Telephoto Studio Lens (24° FOV) -> zero perspective cone distortion, razor-straight vertical cylinder walls!
        const camZ = Math.max(6.25, activeMaxRadius * 7.8);
        const camY = 0.08;
        const viewMat = mat4Multiply(mat4RotateX(0.032), mat4Translate(0, -camY, -camZ));

        const aspect = canvas.width / Math.max(1, canvas.height);
        const projMat = mat4Perspective((24 * Math.PI) / 180, aspect, 0.1, 24);

        const modelMat = mat4RotateY(s.angleY);
        const mvpMat = mat4Multiply(projMat, mat4Multiply(viewMat, modelMat));
        const normalMat = mat3FromMat4(modelMat);

        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        gl.uniformMatrix4fv(uMvp, false, mvpMat);
        gl.uniformMatrix4fv(uModel, false, modelMat);
        gl.uniformMatrix3fv(uNormalMat, false, normalMat);
        gl.uniform3f(uCamPos, 0, camY, camZ);
        gl.uniform3f(uCapColor, activeCapColor[0], activeCapColor[1], activeCapColor[2]);
        gl.uniform1f(uCapMetallic, activeCapMetallic);

        gl.drawElements(gl.TRIANGLES, indexCount, gl.UNSIGNED_SHORT, 0);
      }

      rafId = requestAnimationFrame(render);
    };

    startLoop();

    return () => {
      disposed = true;
      stopLoop();
      io?.disconnect();
      document.removeEventListener("visibilitychange", onVisChange);
      ro.disconnect();
      gl.deleteTexture(texture);
      if (posBuf) gl.deleteBuffer(posBuf);
      if (normBuf) gl.deleteBuffer(normBuf);
      if (uvBuf) gl.deleteBuffer(uvBuf);
      if (matBuf) gl.deleteBuffer(matBuf);
      if (idxBuf) gl.deleteBuffer(idxBuf);
      gl.deleteProgram(program);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
    };
  }, [name, brand, category, colorway, nutritionFacts, slug, imageUrl, galleryKey]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const s = interaction.current;
    s.isDragging = true;
    s.lastX = e.clientX;
    s.moved = 0;
    s.velocity = 0;
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const s = interaction.current;
    if (!s.isDragging) return;
    const dx = e.clientX - s.lastX;
    s.lastX = e.clientX;
    s.moved += Math.abs(dx);
    s.angleY += dx * 0.012;
    s.velocity = dx * 0.008;
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const s = interaction.current;
    if (!s.isDragging) return;
    s.isDragging = false;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    if (s.moved < 8) {
      setLocation(`/products/${slug}`);
    }
  };

  return (
    <div className="relative order-1 md:order-2 flex w-full flex-col items-center justify-center select-none">
      {/* Unified Pixel-Locked 1280x986 IMAX Armored Guardian + 360° Levitating Tub Stage (0px Drift on All Screens) */}
      <div
        role="button"
        tabIndex={0}
        aria-label={`${name} - عرض ثلاثي الأبعاد 360 درجة`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onPointerEnter={() => {
          interaction.current.isHovered = true;
        }}
        onPointerLeave={() => {
          interaction.current.isHovered = false;
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            setLocation(`/products/${slug}`);
          } else if (e.key === "ArrowLeft") {
            interaction.current.angleY -= 0.45;
          } else if (e.key === "ArrowRight") {
            interaction.current.angleY += 0.45;
          }
        }}
        className="relative flex w-full max-w-[395px] sm:max-w-[445px] md:max-w-[480px] lg:max-w-[535px] aspect-[991/1024] cursor-grab items-center justify-center active:cursor-grabbing focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 rounded-3xl"
        style={{ touchAction: "pan-y" }}
      >
        {/* 1. 2K IMAX Matte-Black & 24K Gold Armored Guardian Extending Both Repulsor Gauntlets */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-0 overflow-hidden"
          style={{
            WebkitMaskImage:
              "radial-gradient(ellipse 52% 52% at 50% 49%, #000 72%, rgba(0,0,0,0.72) 86%, transparent 100%)",
            maskImage:
              "radial-gradient(ellipse 52% 52% at 50% 49%, #000 72%, rgba(0,0,0,0.72) 86%, transparent 100%)",
          }}
        >
          <img
            src="/textures/hero-levitation-guardian.jpg?v=3"
            alt=""
            width={991}
            height={1024}
            fetchPriority="high"
            decoding="sync"
            draggable={false}
            className="h-full w-full object-cover object-center opacity-[0.98]"
          />
        </div>

        {/* 2. Magnetic Repulsor Energy Bridge Connecting Left & Right Glowing Palms Into the Spinning Tub */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute left-1/2 top-[67%] z-[4] h-[28%] w-[76%] -translate-x-1/2 -translate-y-1/2"
          style={{
            background:
              "radial-gradient(ellipse 52% 46% at 50% 48%, rgba(255,214,102,0.30) 0%, rgba(242,184,52,0.12) 48%, transparent 78%), linear-gradient(90deg, rgba(255,220,120,0.22) 0%, rgba(255,212,96,0.06) 24%, rgba(255,224,132,0.18) 50%, rgba(255,212,96,0.06) 76%, rgba(255,220,120,0.22) 100%)",
            WebkitMaskImage:
              "radial-gradient(ellipse 50% 48% at 50% 50%, #000 45%, transparent 100%)",
            maskImage:
              "radial-gradient(ellipse 50% 48% at 50% 50%, #000 45%, transparent 100%)",
            mixBlendMode: "screen",
          }}
        />

        {/* 3. Concentric Holographic Golden Levitation Ring Hovering Between Lower Fingertips (y = 86.5%) */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute left-1/2 top-[86.5%] z-[5] h-[44%] aspect-square -translate-x-1/2 -translate-y-1/2"
          style={{
            transform: "perspective(850px) rotateX(78deg)",
          }}
        >
          {/* Outer Glowing Golden Repulsor Halo */}
          <div
            className="absolute inset-0 rounded-full border-2 border-primary/65"
            style={{
              boxShadow:
                "0 0 32px rgba(245, 205, 88, 0.45), inset 0 0 24px rgba(245, 205, 88, 0.25)",
            }}
          />
          {/* Slowly Rotating Segmented Holographic Tech Ring */}
          <div
            className="hero-ring-spin absolute inset-2.5 rounded-full border border-dashed border-amber-200/70"
            style={{
              boxShadow: "0 0 14px rgba(255, 224, 128, 0.35)",
            }}
          />
          {/* Inner Energy Core Disc */}
          <div
            className="absolute inset-6 rounded-full"
            style={{
              background:
                "radial-gradient(circle, rgba(255,236,162,0.42) 0%, rgba(245,198,72,0.14) 48%, transparent 78%)",
            }}
          />
        </div>

        {/* 4. Grounding Levitation Shadow Beneath the Spinning Tub Base */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute left-1/2 top-[87%] z-[6] h-[4.5%] w-[28%] -translate-x-1/2 -translate-y-1/2 rounded-full"
          style={{
            background:
              "radial-gradient(ellipse at center, rgba(0,0,0,0.88) 0%, rgba(0,0,0,0.36) 54%, transparent 80%)",
          }}
        />

        {/* 5. Real-Time 120fps 4K Transparent WebGL 360° Tub — Locked Directly Between Both Armored Gauntlets */}
        <div className="hero-tub-levitate pointer-events-none absolute left-1/2 top-[22%] z-10 flex h-[80%] aspect-square -translate-x-1/2 items-center justify-center">
          {!fallbackMode && (
            <canvas
              ref={canvasRef}
              className={`relative h-full w-full transition-opacity duration-200 [filter:drop-shadow(0_12px_22px_rgba(0,0,0,0.82))_drop-shadow(0_0_20px_rgba(245,205,88,0.26))] ${
                modelReady ? "opacity-100" : "opacity-0"
              }`}
            />
          )}

          {/* Instant Frameless Preview while 4K model mounts (or for non-tub gear like straps/belts) */}
          {(fallbackMode || !modelReady) && (
            <div
              className="pointer-events-none absolute inset-0 flex items-center justify-center"
              style={{
                maskImage:
                  "radial-gradient(ellipse 46% 48% at 50% 50%, #000 58%, rgba(0,0,0,0.75) 74%, transparent 94%)",
                WebkitMaskImage:
                  "radial-gradient(ellipse 46% 48% at 50% 50%, #000 58%, rgba(0,0,0,0.75) 74%, transparent 94%)",
              }}
            >
              <img
                src={imageUrl}
                alt={name}
                crossOrigin="anonymous"
                fetchPriority="high"
                decoding="async"
                className="h-[76%] w-[76%] object-contain"
              />
            </div>
          )}
        </div>

        {/* 6. Foreground Optical Golden Repulsor Glow Wrapping Gently Over the Lower Rim of the Tub */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute left-1/2 top-[85%] z-20 h-[16%] w-[46%] -translate-x-1/2 -translate-y-1/2 rounded-full"
          style={{
            background:
              "radial-gradient(ellipse 68% 50% at 50% 50%, rgba(255,232,148,0.28) 0%, rgba(245,200,76,0.08) 54%, transparent 82%)",
            mixBlendMode: "screen",
          }}
        />
      </div>
    </div>
  );
}
