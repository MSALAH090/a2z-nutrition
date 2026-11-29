export type StudioStyle = "obsidian_gold" | "marble_pedestal" | "pure_black" | "clean_cutout" | "basalt_niche";

export interface AiSegmentationHints {
  box2d?: [number, number, number, number];
}

export interface PreparedStudioSource {
  /** Compact 768px JPEG (~70KB) for ultra-fast Gemini Vision analysis (never hangs!) */
  aiBase64: string;
  aiMimeType: "image/jpeg";
  /** Crisp native HD canvas (up to 1400px) preserving original alpha transparency intact */
  hdCanvas: HTMLCanvasElement;
  /** True when the uploaded image ALREADY has a transparent/cutout background */
  alreadyTransparent: boolean;
  originalDataUrl: string;
}

export interface ExtractedProductCutout {
  /** Tightly cropped, background-free, rim-decontaminated product canvas (transparent alpha) */
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
  /** True if original cutout alpha was preserved directly without re-running background removal */
  preservedOriginalAlpha: boolean;
}

export interface RenderedStudioOutput {
  base64: string;
  dataUrl: string;
  mimeType: "image/jpeg" | "image/png";
  ext: "jpg" | "png";
}

function srgbToLab(r255: number, g255: number, b255: number): [number, number, number] {
  let r = r255 / 255;
  let g = g255 / 255;
  let b = b255 / 255;

  r = r > 0.04045 ? Math.pow((r + 0.055) / 1.055, 2.4) : r / 12.92;
  g = g > 0.04045 ? Math.pow((g + 0.055) / 1.055, 2.4) : g / 12.92;
  b = b > 0.04045 ? Math.pow((b + 0.055) / 1.055, 2.4) : b / 12.92;

  const x = (r * 0.4124564 + g * 0.3575761 + b * 0.1804375) / 0.95047;
  const y = r * 0.2126729 + g * 0.7151522 + b * 0.072175;
  const z = (r * 0.0193339 + g * 0.119192 + b * 0.9503041) / 1.08883;

  const fx = x > 0.008856 ? Math.cbrt(x) : 7.787 * x + 16 / 116;
  const fy = y > 0.008856 ? Math.cbrt(y) : 7.787 * y + 16 / 116;
  const fz = z > 0.008856 ? Math.cbrt(z) : 7.787 * z + 16 / 116;

  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

/**
 * Reliably detects whether an uploaded PNG/WebP ALREADY has a transparent/cutout background
 * by inspecting all 4 corners, border ring, AND global transparent pixel ratio.
 */
function detectAlreadyTransparentCanvas(canvas: HTMLCanvasElement): boolean {
  const w = canvas.width;
  const h = canvas.height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx || !w || !h) return false;

  const data = ctx.getImageData(0, 0, w, h).data;

  // 1) Check 4 corner patches (3x3 inset from each corner)
  const corners = [
    [2, 2],
    [w - 3, 2],
    [2, h - 3],
    [w - 3, h - 3],
  ];
  let transparentCorners = 0;
  for (const [cx, cy] of corners) {
    const a = data[(Math.max(0, cy) * w + Math.max(0, cx)) * 4 + 3];
    if (a < 180) transparentCorners++;
  }
  if (transparentCorners >= 2) return true;

  // 2) Check border perimeter & global transparent ratio (fast strided scan)
  let borderTotal = 0;
  let borderTrans = 0;
  for (let x = 0; x < w; x += 2) {
    borderTotal += 2;
    if (data[x * 4 + 3] < 180) borderTrans++;
    if (data[((h - 1) * w + x) * 4 + 3] < 180) borderTrans++;
  }
  for (let y = 0; y < h; y += 2) {
    borderTotal += 2;
    if (data[y * w * 4 + 3] < 180) borderTrans++;
    if (data[(y * w + (w - 1)) * 4 + 3] < 180) borderTrans++;
  }
  if (borderTotal > 0 && borderTrans / borderTotal >= 0.08) return true;

  let sampled = 0;
  let transCount = 0;
  const step = Math.max(2, Math.floor(Math.max(w, h) / 140));
  for (let y = 0; y < h; y += step) {
    const row = y * w;
    for (let x = 0; x < w; x += step) {
      sampled++;
      if (data[(row + x) * 4 + 3] < 180) transCount++;
    }
  }
  return sampled > 0 && transCount / sampled >= 0.02;
}

/**
 * Decodes an uploaded File once, detects if it's ALREADY transparent, and produces:
 * 1) A compact <= 768px JPEG (~65-95KB) for ultra-fast Gemini Vision (~1.5s, never hangs!).
 * 2) A crisp <= 1400px native HD canvas keeping original transparency 100% untouched.
 */
export async function prepareImageForAiStudio(file: File): Promise<PreparedStudioSource> {
  const bitmap =
    typeof createImageBitmap === "function"
      ? await createImageBitmap(file).catch(() => null)
      : null;

  let natW = 0;
  let natH = 0;
  let drawSource: CanvasImageSource;

  if (bitmap) {
    natW = bitmap.width;
    natH = bitmap.height;
    drawSource = bitmap;
  } else {
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = () => reject(new Error("تعذر قراءة الصورة"));
      reader.readAsDataURL(file);
    });
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("تعذر فك ضغط الصورة"));
      el.src = dataUrl;
    });
    natW = img.naturalWidth || 900;
    natH = img.naturalHeight || 900;
    drawSource = img;
  }

  // 1) Native 2K source canvas (preserves original alpha channel 100% + razor-sharp label typography)
  const hdScale = Math.min(1, 2048 / Math.max(natW, natH));
  const hdW = Math.max(64, Math.round(natW * hdScale));
  const hdH = Math.max(64, Math.round(natH * hdScale));
  const hdCanvas = document.createElement("canvas");
  hdCanvas.width = hdW;
  hdCanvas.height = hdH;
  const hdCtx = hdCanvas.getContext("2d", { willReadFrequently: true });
  if (!hdCtx) throw new Error("تعذر تهيئة معالج الصور");
  hdCtx.clearRect(0, 0, hdW, hdH);
  hdCtx.drawImage(drawSource, 0, 0, hdW, hdH);

  if (bitmap) {
    bitmap.close();
  }

  const alreadyTransparent =
    file.type === "image/png" || file.type === "image/webp"
      ? detectAlreadyTransparentCanvas(hdCanvas)
      : false;

  // 2) Ultra-lightweight 768px JPEG (~70KB) for blazing-fast Gemini Vision (never uploads 2MB PNGs!)
  const aiScale = Math.min(1, 768 / Math.max(hdW, hdH));
  const aiW = Math.max(64, Math.round(hdW * aiScale));
  const aiH = Math.max(64, Math.round(hdH * aiScale));
  const aiCanvas = document.createElement("canvas");
  aiCanvas.width = aiW;
  aiCanvas.height = aiH;
  const aiCtx = aiCanvas.getContext("2d")!;
  // Fill neutral studio slate behind transparent PNGs so Gemini reads black OR white labels clearly
  aiCtx.fillStyle = "#22252c";
  aiCtx.fillRect(0, 0, aiW, aiH);
  aiCtx.drawImage(hdCanvas, 0, 0, aiW, aiH);

  const aiDataUrl = aiCanvas.toDataURL("image/jpeg", 0.84);
  const originalDataUrl = alreadyTransparent
    ? hdCanvas.toDataURL("image/png")
    : hdCanvas.toDataURL("image/jpeg", 0.9);

  return {
    aiBase64: aiDataUrl.split(",")[1] || "",
    aiMimeType: "image/jpeg",
    hdCanvas,
    alreadyTransparent,
    originalDataUrl,
  };
}

function fitKMeansLab(
  samples: Array<[number, number, number]>,
  kCount: number
): Array<[number, number, number]> {
  if (samples.length === 0) return [[15, 0, 0]];
  const k = Math.min(kCount, samples.length);
  const centers: Array<[number, number, number]> = [];
  for (let i = 0; i < k; i++) {
    const idx = Math.floor(((i + 0.5) / k) * samples.length);
    centers.push([...samples[idx]]);
  }

  for (let iter = 0; iter < 5; iter++) {
    const sums = Array.from({ length: k }, () => [0, 0, 0, 0]);
    for (const [l, a, b] of samples) {
      let best = 0;
      let bestD = Infinity;
      for (let c = 0; c < k; c++) {
        const dl = l - centers[c][0];
        const da = a - centers[c][1];
        const db = b - centers[c][2];
        const d = dl * dl + da * da + db * db;
        if (d < bestD) {
          bestD = d;
          best = c;
        }
      }
      sums[best][0] += l;
      sums[best][1] += a;
      sums[best][2] += b;
      sums[best][3] += 1;
    }
    for (let c = 0; c < k; c++) {
      if (sums[c][3] > 0) {
        centers[c] = [
          sums[c][0] / sums[c][3],
          sums[c][1] / sums[c][3],
          sums[c][2] / sums[c][3],
        ];
      }
    }
  }
  return centers;
}

function minLabClusterDist(
  l: number,
  a: number,
  b: number,
  clusters: Array<[number, number, number]>,
  shadowAware = false
): number {
  let best = Infinity;
  for (let i = 0; i < clusters.length; i++) {
    const [cl, ca, cb] = clusters[i];
    const dl = l - cl;
    const da = a - ca;
    const db = b - cb;
    const chroma = Math.hypot(da, db);
    const effDl = shadowAware && dl < 0 && chroma < 14 ? dl * 0.44 : dl * 0.82;
    const d = Math.hypot(effDl, chroma);
    if (d < best) best = d;
  }
  return best;
}

function dilateBinaryMask(mask: Uint8Array, w: number, h: number, radius: number): Uint8Array {
  if (radius <= 0) return new Uint8Array(mask);
  const horiz = new Uint8Array(w * h);
  const out = new Uint8Array(w * h);

  for (let y = 0; y < h; y++) {
    const row = y * w;
    let count = 0;
    for (let x = 0; x <= Math.min(w - 1, radius); x++) {
      if (mask[row + x]) count++;
    }
    for (let x = 0; x < w; x++) {
      horiz[row + x] = count > 0 ? 1 : 0;
      const addX = x + radius + 1;
      const remX = x - radius;
      if (addX < w && mask[row + addX]) count++;
      if (remX >= 0 && mask[row + remX]) count--;
    }
  }

  for (let x = 0; x < w; x++) {
    let count = 0;
    for (let y = 0; y <= Math.min(h - 1, radius); y++) {
      if (horiz[y * w + x]) count++;
    }
    for (let y = 0; y < h; y++) {
      out[y * w + x] = count > 0 ? 1 : 0;
      const addY = y + radius + 1;
      const remY = y - radius;
      if (addY < h && horiz[addY * w + x]) count++;
      if (remY >= 0 && horiz[remY * w + x]) count--;
    }
  }
  return out;
}

function erodeBinaryMask(mask: Uint8Array, w: number, h: number, radius: number): Uint8Array {
  const inv = new Uint8Array(w * h);
  for (let i = 0; i < mask.length; i++) inv[i] = mask[i] ? 0 : 1;
  const dilInv = dilateBinaryMask(inv, w, h, radius);
  const out = new Uint8Array(w * h);
  for (let i = 0; i < mask.length; i++) out[i] = dilInv[i] ? 0 : 1;
  return out;
}

/**
 * Extracts a tightly-cropped, background-free product cutout.
 * - If the image is ALREADY transparent (`alreadyTransparent`), it NEVER re-runs background
 *   removal: it preserves 100.0% of the original alpha/edges and only trims empty margin (<8ms!).
 * - Otherwise, uses Gemini's `box2d` + Row-Adaptive CIELAB GrabCut + Sobel edge lock + rim decontamination.
 */
export function extractProductCutout(
  hdCanvas: HTMLCanvasElement,
  hints?: AiSegmentationHints,
  alreadyTransparent?: boolean
): ExtractedProductCutout | null {
  const hdW = hdCanvas.width;
  const hdH = hdCanvas.height;
  const hdCtx = hdCanvas.getContext("2d", { willReadFrequently: true });
  if (!hdCtx || !hdW || !hdH) return null;

  const hdImgData = hdCtx.getImageData(0, 0, hdW, hdH);
  const hdPixels = hdImgData.data;

  // Stage 0: Already-transparent PNG/WebP -> SKIP background removal completely! Preserve 100% original cutout!
  const isPreCut = alreadyTransparent ?? detectAlreadyTransparentCanvas(hdCanvas);
  if (isPreCut) {
    let minX = hdW;
    let minY = hdH;
    let maxX = 0;
    let maxY = 0;
    for (let y = 0; y < hdH; y++) {
      const row = y * hdW;
      for (let x = 0; x < hdW; x++) {
        if (hdPixels[(row + x) * 4 + 3] > 14) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (maxX > minX + 12 && maxY > minY + 12) {
      const cw = maxX - minX + 1;
      const ch = maxY - minY + 1;
      const cut = document.createElement("canvas");
      cut.width = cw;
      cut.height = ch;
      cut.getContext("2d")!.drawImage(hdCanvas, minX, minY, cw, ch, 0, 0, cw, ch);
      return { canvas: cut, width: cw, height: ch, preservedOriginalAlpha: true };
    }
  }

  // Stage 1: Downsample to ~520px working buffer for ultra-fast (<30ms) CIELAB + Sobel analysis
  const segScale = Math.min(1, 520 / Math.max(hdW, hdH));
  const w = Math.max(80, Math.round(hdW * segScale));
  const h = Math.max(80, Math.round(hdH * segScale));
  const total = w * h;

  const segCanvas = document.createElement("canvas");
  segCanvas.width = w;
  segCanvas.height = h;
  const sctx = segCanvas.getContext("2d", { willReadFrequently: true })!;
  sctx.drawImage(hdCanvas, 0, 0, w, h);
  const sd = sctx.getImageData(0, 0, w, h).data;

  const labL = new Float32Array(total);
  const labA = new Float32Array(total);
  const labB = new Float32Array(total);
  for (let p = 0; p < total; p++) {
    const i4 = p * 4;
    const [l, a, b] = srgbToLab(sd[i4], sd[i4 + 1], sd[i4 + 2]);
    labL[p] = l;
    labA[p] = a;
    labB[p] = b;
  }

  const grad = new Float32Array(total);
  for (let y = 1; y < h - 1; y++) {
    const r0 = (y - 1) * w;
    const r1 = y * w;
    const r2 = (y + 1) * w;
    for (let x = 1; x < w - 1; x++) {
      const gxL =
        -labL[r0 + x - 1] + labL[r0 + x + 1] - 2 * labL[r1 + x - 1] + 2 * labL[r1 + x + 1] - labL[r2 + x - 1] + labL[r2 + x + 1];
      const gyL =
        -labL[r0 + x - 1] - 2 * labL[r0 + x] - labL[r0 + x + 1] + labL[r2 + x - 1] + 2 * labL[r2 + x] + labL[r2 + x + 1];
      const gxA = -labA[r1 + x - 1] + labA[r1 + x + 1];
      const gyA = -labA[r0 + x] + labA[r2 + x];
      const gxB = -labB[r1 + x - 1] + labB[r1 + x + 1];
      const gyB = -labB[r0 + x] + labB[r2 + x];
      grad[r1 + x] = Math.hypot(gxL, gyL) * 0.25 + Math.hypot(gxA, gyA) * 0.85 + Math.hypot(gxB, gyB) * 0.85;
    }
  }

  // Stage 2: AI box2d ROI + Protected Inner Core
  const hasBox = Boolean(
    hints?.box2d &&
    hints.box2d[2] - hints.box2d[0] >= 80 &&
    hints.box2d[3] - hints.box2d[1] >= 80
  );

  const bx0 = hasBox ? Math.round((hints!.box2d![1] / 1000) * (w - 1)) : Math.round(w * 0.04);
  const by0 = hasBox ? Math.round((hints!.box2d![0] / 1000) * (h - 1)) : Math.round(h * 0.04);
  const bx1 = hasBox ? Math.round((hints!.box2d![3] / 1000) * (w - 1)) : Math.round(w * 0.96);
  const by1 = hasBox ? Math.round((hints!.box2d![2] / 1000) * (h - 1)) : Math.round(h * 0.96);
  const bw = Math.max(24, bx1 - bx0);
  const bh = Math.max(24, by1 - by0);

  const padX = Math.max(4, Math.round(bw * 0.035));
  const padY = Math.max(4, Math.round(bh * 0.035));
  const rx0 = hasBox ? Math.max(0, bx0 - padX) : 0;
  const ry0 = hasBox ? Math.max(0, by0 - padY) : 0;
  const rx1 = hasBox ? Math.min(w - 1, bx1 + padX) : w - 1;
  const ry1 = hasBox ? Math.min(h - 1, by1 + padY) : h - 1;

  const allowedMask = new Uint8Array(total);
  for (let y = ry0; y <= ry1; y++) {
    const row = y * w;
    for (let x = rx0; x <= rx1; x++) {
      allowedMask[row + x] = 1;
    }
  }

  const coreMask = new Uint8Array(total);
  const cx0 = Math.round(bx0 + bw * 0.24);
  const cx1 = Math.round(bx1 - bw * 0.24);
  const cy0 = Math.round(by0 + bh * 0.16);
  const cy1 = Math.round(by1 - bh * 0.15);
  for (let y = cy0; y <= cy1; y++) {
    const row = y * w;
    for (let x = cx0; x <= cx1; x++) {
      coreMask[row + x] = 1;
    }
  }

  // Stage 3: Row-Adaptive Left/Right Background + Global K-Means Background & Foreground Models
  const ringZone = dilateBinaryMask(allowedMask, w, h, Math.max(10, Math.round(Math.max(w, h) * 0.06)));
  const bgSamples: Array<[number, number, number]> = [];
  const fgSamples: Array<[number, number, number]> = [];

  const rawLeftL = new Float32Array(h);
  const rawLeftA = new Float32Array(h);
  const rawLeftB = new Float32Array(h);
  const rawLeftCnt = new Uint16Array(h);
  const rawRightL = new Float32Array(h);
  const rawRightA = new Float32Array(h);
  const rawRightB = new Float32Array(h);
  const rawRightCnt = new Uint16Array(h);
  const rawLeftRGB = new Float32Array(h * 3);
  const rawRightRGB = new Float32Array(h * 3);
  const midX = (bx0 + bx1) * 0.5;

  for (let y = 0; y < h; y++) {
    const row = y * w;
    const isBorderY = y < 4 || y >= h - 4;
    for (let x = 0; x < w; x++) {
      const p = row + x;
      const isBorderX = x < 4 || x >= w - 4;
      const isBgSample = (!allowedMask[p] && ringZone[p]) || (!hasBox && (isBorderX || isBorderY));

      if (isBgSample) {
        if ((x + y) % 3 === 0) bgSamples.push([labL[p], labA[p], labB[p]]);
        const i4 = p * 4;
        if (x <= midX) {
          rawLeftL[y] += labL[p];
          rawLeftA[y] += labA[p];
          rawLeftB[y] += labB[p];
          rawLeftRGB[y * 3] += sd[i4];
          rawLeftRGB[y * 3 + 1] += sd[i4 + 1];
          rawLeftRGB[y * 3 + 2] += sd[i4 + 2];
          rawLeftCnt[y]++;
        }
        if (x >= midX) {
          rawRightL[y] += labL[p];
          rawRightA[y] += labA[p];
          rawRightB[y] += labB[p];
          rawRightRGB[y * 3] += sd[i4];
          rawRightRGB[y * 3 + 1] += sd[i4 + 1];
          rawRightRGB[y * 3 + 2] += sd[i4 + 2];
          rawRightCnt[y]++;
        }
      } else if (coreMask[p] && (x + y) % 4 === 0) {
        fgSamples.push([labL[p], labA[p], labB[p]]);
      }
    }
  }

  if (bgSamples.length < 16) {
    for (let y = 0; y < h; y++) {
      for (const x of [0, 1, w - 2, w - 1]) {
        const p = y * w + x;
        bgSamples.push([labL[p], labA[p], labB[p]]);
      }
    }
  }

  const bgClusters = fitKMeansLab(bgSamples, 6);
  const fgClusters = fitKMeansLab(fgSamples, 6);

  const bgRowLeftL = new Float32Array(h);
  const bgRowLeftA = new Float32Array(h);
  const bgRowLeftB = new Float32Array(h);
  const bgRowRightL = new Float32Array(h);
  const bgRowRightA = new Float32Array(h);
  const bgRowRightB = new Float32Array(h);
  const bgRowLeftRGB = new Float32Array(h * 3);
  const bgRowRightRGB = new Float32Array(h * 3);
  const fallbackBg = bgClusters[0] || [18, 0, 0];

  for (let y = 0; y < h; y++) {
    let lL = 0, lA = 0, lB = 0, lR = 0, lG = 0, lBl = 0, lC = 0;
    let rL = 0, rA = 0, rB = 0, rR = 0, rG = 0, rBl = 0, rC = 0;
    const yA = Math.max(0, y - 20);
    const yB = Math.min(h - 1, y + 20);
    for (let yy = yA; yy <= yB; yy++) {
      if (rawLeftCnt[yy] > 0) {
        lL += rawLeftL[yy];
        lA += rawLeftA[yy];
        lB += rawLeftB[yy];
        lR += rawLeftRGB[yy * 3];
        lG += rawLeftRGB[yy * 3 + 1];
        lBl += rawLeftRGB[yy * 3 + 2];
        lC += rawLeftCnt[yy];
      }
      if (rawRightCnt[yy] > 0) {
        rL += rawRightL[yy];
        rA += rawRightA[yy];
        rB += rawRightB[yy];
        rR += rawRightRGB[yy * 3];
        rG += rawRightRGB[yy * 3 + 1];
        rBl += rawRightRGB[yy * 3 + 2];
        rC += rawRightCnt[yy];
      }
    }
    if (lC > 0) {
      bgRowLeftL[y] = lL / lC;
      bgRowLeftA[y] = lA / lC;
      bgRowLeftB[y] = lB / lC;
      bgRowLeftRGB[y * 3] = lR / lC;
      bgRowLeftRGB[y * 3 + 1] = lG / lC;
      bgRowLeftRGB[y * 3 + 2] = lBl / lC;
    } else {
      bgRowLeftL[y] = fallbackBg[0];
      bgRowLeftA[y] = fallbackBg[1];
      bgRowLeftB[y] = fallbackBg[2];
      bgRowLeftRGB[y * 3] = 20;
      bgRowLeftRGB[y * 3 + 1] = 20;
      bgRowLeftRGB[y * 3 + 2] = 24;
    }
    if (rC > 0) {
      bgRowRightL[y] = rL / rC;
      bgRowRightA[y] = rA / rC;
      bgRowRightB[y] = rB / rC;
      bgRowRightRGB[y * 3] = rR / rC;
      bgRowRightRGB[y * 3 + 1] = rG / rC;
      bgRowRightRGB[y * 3 + 2] = rBl / rC;
    } else {
      bgRowRightL[y] = bgRowLeftL[y];
      bgRowRightA[y] = bgRowLeftA[y];
      bgRowRightB[y] = bgRowLeftB[y];
      bgRowRightRGB[y * 3] = bgRowLeftRGB[y * 3];
      bgRowRightRGB[y * 3 + 1] = bgRowLeftRGB[y * 3 + 1];
      bgRowRightRGB[y * 3 + 2] = bgRowLeftRGB[y * 3 + 2];
    }
  }

  let minFgBgSep = Infinity;
  for (const [fl, fa, fb] of fgClusters) {
    const d = minLabClusterDist(fl, fa, fb, bgClusters, false);
    if (d < minFgBgSep) minFgBgSep = d;
  }
  const lowContrastContainer = minFgBgSep < 15;
  const baseTol = lowContrastContainer ? 13.5 : 22.0;
  const edgeStop = lowContrastContainer ? 7.5 : 13.5;

  // Stage 4: Edge-Locked CIELAB Flood-Fill from Exterior
  const fgMask = new Uint8Array(allowedMask);
  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);
  let qHead = 0;
  let qTail = 0;
  const pushSeed = (p: number) => {
    if (!visited[p]) {
      visited[p] = 1;
      queue[qTail++] = p;
    }
  };
  for (let p = 0; p < total; p++) {
    if (!fgMask[p]) pushSeed(p);
  }
  if (qTail === 0) {
    for (let x = 0; x < w; x++) {
      pushSeed(x);
      pushSeed((h - 1) * w + x);
    }
    for (let y = 0; y < h; y++) {
      pushSeed(y * w);
      pushSeed(y * w + (w - 1));
    }
  }

  const bottomShadowY = by0 + bh * 0.68;
  while (qHead < qTail) {
    const p = queue[qHead++];
    const x = p % w;
    const y = (p - x) / w;

    if (fgMask[p]) {
      if (coreMask[p]) continue;
      const isInsideBox = x > bx0 + 3 && x < bx1 - 3 && y > by0 + 3 && y < by1 - 3;
      if (isInsideBox && grad[p] > edgeStop) continue;

      const l = labL[p];
      const a = labA[p];
      const b = labB[p];
      const isLowerZone = y >= bottomShadowY;
      const sideT = Math.max(0, Math.min(1, (x - bx0) / Math.max(1, bw)));
      const rowBgL = bgRowLeftL[y] * (1 - sideT) + bgRowRightL[y] * sideT;
      const rowBgA = bgRowLeftA[y] * (1 - sideT) + bgRowRightA[y] * sideT;
      const rowBgB = bgRowLeftB[y] * (1 - sideT) + bgRowRightB[y] * sideT;

      const dlRow = l - rowBgL;
      const chromaRow = Math.hypot(a - rowBgA, b - rowBgB);
      const effDlRow = isLowerZone && dlRow < 0 && chromaRow < 14 ? dlRow * 0.42 : dlRow * 0.82;
      const dRow = Math.hypot(effDlRow, chromaRow);
      const dCluster = minLabClusterDist(l, a, b, bgClusters, isLowerZone);
      const dBg = Math.min(dRow, dCluster * 1.04);
      const dFg = minLabClusterDist(l, a, b, fgClusters, false);

      const localTol = isInsideBox ? baseTol * 0.84 : baseTol * 1.18;
      const matchesBg =
        dBg < localTol &&
        (!isInsideBox || dBg < dFg * 0.92 || (!lowContrastContainer && dBg < baseTol * 0.64));
      if (!matchesBg) continue;
      fgMask[p] = 0;
    }

    if (x + 1 < w && !visited[p + 1]) pushSeed(p + 1);
    if (x - 1 >= 0 && !visited[p - 1]) pushSeed(p - 1);
    if (y + 1 < h && !visited[p + w]) pushSeed(p + w);
    if (y - 1 >= 0 && !visited[p - w]) pushSeed(p - w);
  }

  // Stage 5: Central Connected Component + 100% Interior Hole Sealing
  const compVisited = new Uint8Array(total);
  const keptFg = new Uint8Array(total);
  const compQueue = new Int32Array(total);
  const centerX0 = Math.round(bx0 + bw * 0.18);
  const centerX1 = Math.round(bx1 - bw * 0.18);
  const centerY0 = Math.round(by0 + bh * 0.14);
  const centerY1 = Math.round(by1 - bh * 0.14);

  for (let y = centerY0; y <= centerY1; y++) {
    const row = y * w;
    for (let x = centerX0; x <= centerX1; x++) {
      const start = row + x;
      if (!fgMask[start] || compVisited[start]) continue;
      let ch = 0, ct = 0;
      compVisited[start] = 1;
      compQueue[ct++] = start;
      while (ch < ct) {
        const cur = compQueue[ch++];
        keptFg[cur] = 1;
        const cx = cur % w;
        const cy = (cur - cx) / w;
        if (cx + 1 < w && fgMask[cur + 1] && !compVisited[cur + 1]) {
          compVisited[cur + 1] = 1;
          compQueue[ct++] = cur + 1;
        }
        if (cx - 1 >= 0 && fgMask[cur - 1] && !compVisited[cur - 1]) {
          compVisited[cur - 1] = 1;
          compQueue[ct++] = cur - 1;
        }
        if (cy + 1 < h && fgMask[cur + w] && !compVisited[cur + w]) {
          compVisited[cur + w] = 1;
          compQueue[ct++] = cur + w;
        }
        if (cy - 1 >= 0 && fgMask[cur - w] && !compVisited[cur - w]) {
          compVisited[cur - w] = 1;
          compQueue[ct++] = cur - w;
        }
      }
    }
  }

  const closedFg = erodeBinaryMask(dilateBinaryMask(keptFg, w, h, 2), w, h, 2);
  const extBg = new Uint8Array(total);
  qHead = 0;
  qTail = 0;
  const pushExt = (p: number) => {
    if (!extBg[p] && !closedFg[p]) {
      extBg[p] = 1;
      queue[qTail++] = p;
    }
  };
  for (let x = 0; x < w; x++) {
    pushExt(x);
    pushExt((h - 1) * w + x);
  }
  for (let y = 0; y < h; y++) {
    pushExt(y * w);
    pushExt(y * w + (w - 1));
  }
  while (qHead < qTail) {
    const p = queue[qHead++];
    const x = p % w;
    const y = (p - x) / w;
    if (x + 1 < w) pushExt(p + 1);
    if (x - 1 >= 0) pushExt(p - 1);
    if (y + 1 < h) pushExt(p + w);
    if (y - 1 >= 0) pushExt(p - w);
  }

  const alphaLow = new Float32Array(total);
  const alphaSmooth = new Float32Array(total);
  for (let p = 0; p < total; p++) alphaLow[p] = extBg[p] ? 0 : 255;

  for (let pass = 0; pass < 2; pass++) {
    const srcArr = pass === 0 ? alphaLow : alphaSmooth;
    const dstArr = pass === 0 ? alphaSmooth : alphaLow;
    for (let y = 1; y < h - 1; y++) {
      const r0 = (y - 1) * w;
      const r1 = y * w;
      const r2 = (y + 1) * w;
      for (let x = 1; x < w - 1; x++) {
        const p = r1 + x;
        const avg =
          (srcArr[p] * 4 +
            (srcArr[p - 1] + srcArr[p + 1] + srcArr[r0 + x] + srcArr[r2 + x]) * 2 +
            srcArr[r0 + x - 1] +
            srcArr[r0 + x + 1] +
            srcArr[r2 + x - 1] +
            srcArr[r2 + x + 1]) /
          16;
        const norm = Math.max(0, Math.min(1, (avg / 255 - 0.36) / 0.48));
        dstArr[p] = norm * norm * (3 - 2 * norm) * 255;
      }
    }
  }

  // Stage 6: Full-HD Alpha Upsample + Rim Decontamination + Tight Silhouette Crop
  const outImgData = new ImageData(new Uint8ClampedArray(hdPixels), hdW, hdH);
  const od = outImgData.data;
  let minX = hdW, minY = hdH, maxX = 0, maxY = 0;
  const scaleX = (w - 1) / Math.max(1, hdW - 1);
  const scaleY = (h - 1) / Math.max(1, hdH - 1);

  for (let y = 0; y < hdH; y++) {
    const fy = y * scaleY;
    const y0 = Math.floor(fy);
    const y1 = Math.min(h - 1, y0 + 1);
    const ty = fy - y0;
    const rowY = Math.min(h - 1, Math.round(fy));
    const r0 = y0 * w;
    const r1 = y1 * w;
    const lBgR = bgRowLeftRGB[rowY * 3], lBgG = bgRowLeftRGB[rowY * 3 + 1], lBgB = bgRowLeftRGB[rowY * 3 + 2];
    const rBgR = bgRowRightRGB[rowY * 3], rBgG = bgRowRightRGB[rowY * 3 + 1], rBgB = bgRowRightRGB[rowY * 3 + 2];

    for (let x = 0; x < hdW; x++) {
      const fx = x * scaleX;
      const x0 = Math.floor(fx);
      const x1 = Math.min(w - 1, x0 + 1);
      const tx = fx - x0;

      const aVal = Math.round(
        (alphaLow[r0 + x0] * (1 - tx) + alphaLow[r0 + x1] * tx) * (1 - ty) +
        (alphaLow[r1 + x0] * (1 - tx) + alphaLow[r1 + x1] * tx) * ty
      );

      const i4 = (y * hdW + x) * 4;
      if (aVal < 8) {
        od[i4 + 3] = 0;
        continue;
      }
      if (aVal < 244) {
        const af = Math.max(0.22, aVal / 255);
        const isRight = x > hdW * 0.5;
        const bgR = isRight ? rBgR : lBgR;
        const bgG = isRight ? rBgG : lBgG;
        const bgB = isRight ? rBgB : lBgB;
        const cleanR = (od[i4] - (1 - af) * bgR) / af;
        const cleanG = (od[i4 + 1] - (1 - af) * bgG) / af;
        const cleanB = (od[i4 + 2] - (1 - af) * bgB) / af;
        od[i4] = Math.max(0, Math.min(255, Math.round(Math.max(od[i4] - 52, Math.min(od[i4] + 52, cleanR)))));
        od[i4 + 1] = Math.max(0, Math.min(255, Math.round(Math.max(od[i4 + 1] - 52, Math.min(od[i4 + 1] + 52, cleanG)))));
        od[i4 + 2] = Math.max(0, Math.min(255, Math.round(Math.max(od[i4 + 2] - 52, Math.min(od[i4 + 2] + 52, cleanB)))));
      }
      od[i4 + 3] = aVal;
      if (aVal > 32) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX <= minX + 24 || maxY <= minY + 24) {
    if (hasBox) {
      const fx0 = Math.max(0, Math.round((hints!.box2d![1] / 1000) * hdW));
      const fy0 = Math.max(0, Math.round((hints!.box2d![0] / 1000) * hdH));
      const fw = Math.min(hdW - fx0, Math.round(((hints!.box2d![3] - hints!.box2d![1]) / 1000) * hdW));
      const fh = Math.min(hdH - fy0, Math.round(((hints!.box2d![2] - hints!.box2d![0]) / 1000) * hdH));
      const fallbackCut = document.createElement("canvas");
      fallbackCut.width = Math.max(32, fw);
      fallbackCut.height = Math.max(32, fh);
      fallbackCut.getContext("2d")!.drawImage(hdCanvas, fx0, fy0, fw, fh, 0, 0, fw, fh);
      return { canvas: fallbackCut, width: fallbackCut.width, height: fallbackCut.height, preservedOriginalAlpha: false };
    }
    return null;
  }

  const fullMasked = document.createElement("canvas");
  fullMasked.width = hdW;
  fullMasked.height = hdH;
  fullMasked.getContext("2d")!.putImageData(outImgData, 0, 0);

  const cropW = maxX - minX + 1;
  const cropH = maxY - minY + 1;
  const cutCanvas = document.createElement("canvas");
  cutCanvas.width = cropW;
  cutCanvas.height = cropH;
  cutCanvas.getContext("2d")!.drawImage(fullMasked, minX, minY, cropW, cropH, 0, 0, cropW, cropH);

  return { canvas: cutCanvas, width: cropW, height: cropH, preservedOriginalAlpha: false };
}

/* ============================================================================
 * 2K COMMERCIAL LUXURY STUDIO ART ENGINE (2048x2048 DSLR / Medium-Format Grade)
 * - Unsharp-mask 2K micro-clarity on bottle typography & foils
 * - 3D cylindrical softbox chiaroscuro sculpting & anti-halo edge cleaning
 * - Seamless Gaussian studio cyclorama + micro film-grain anti-banding
 * - Wet honed-obsidian floor with blurred perspective mirror reflection
 * - Sleek architectural honed-basalt gallery plinth (zero cartoon cylinders!)
 * ============================================================================ */

/**
 * Generates an ultra-refined honed dark basalt / Nero Marquina stone texture
 * with subtle natural mineral grain and whisper-thin hairline veins (never loud cartoon stripes).
 */
function createArchitecturalStoneTexture(tw: number, th: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = tw;
  c.height = th;
  const ctx = c.getContext("2d")!;
  const img = ctx.createImageData(tw, th);
  const d = img.data;

  let seed = 1337;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return (seed & 0xffff) / 0xffff;
  };

  for (let y = 0; y < th; y++) {
    const ny = y / th;
    for (let x = 0; x < tw; x++) {
      const nx = x / tw;
      const warp1 =
        Math.sin(nx * 5.4 + ny * 2.8) * 0.52 +
        Math.sin(nx * 13.2 - ny * 8.6 + 1.1) * 0.26 +
        Math.cos(nx * 26.0 + ny * 19.0) * 0.1;
      const warp2 =
        Math.cos(nx * 7.8 - ny * 10.4 + warp1 * 1.9) * 0.44 +
        Math.sin(nx * 17.6 + ny * 14.2 - warp1 * 1.3) * 0.22;

      const v1 = Math.abs(Math.sin((nx * 2.6 + ny * 1.6 + warp1 * 0.55) * Math.PI));
      const v2 = Math.abs(Math.sin((nx * 4.8 - ny * 2.1 + warp2 * 0.48) * Math.PI));

      const mineralVein = Math.pow(1 - Math.min(1, v1), 15.0);
      const subtleGoldHairline = Math.pow(1 - Math.min(1, v2), 26.0);
      const stoneCloud = 0.5 + 0.5 * Math.sin(nx * 4.2 + ny * 4.8 + warp1);
      const microGrain = (rand() - 0.5) * 4.2;

      // Architectural honed dark obsidian-basalt with understated mineral sheen
      const base = 13 + stoneCloud * 8 + microGrain;
      const r = base + mineralVein * 24 + subtleGoldHairline * 78;
      const g = base + 0.5 + mineralVein * 23 + subtleGoldHairline * 62;
      const b = base + 2.5 + mineralVein * 25 + subtleGoldHairline * 26;

      const i4 = (y * tw + x) * 4;
      d[i4] = r < 0 ? 0 : r > 255 ? 255 : (r + 0.5) | 0;
      d[i4 + 1] = g < 0 ? 0 : g > 255 ? 255 : (g + 0.5) | 0;
      d[i4 + 2] = b < 0 ? 0 : b > 255 ? 255 : (b + 0.5) | 0;
      d[i4 + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

/**
 * Adds ultra-subtle photographic micro-grain across dark studio gradients so 2K JPEGs
 * look like real medium-format DSLR shots with zero 8-bit color banding.
 */
function createStudioGrainTile(tileSize = 256): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = tileSize;
  c.height = tileSize;
  const ctx = c.getContext("2d")!;
  const img = ctx.createImageData(tileSize, tileSize);
  const d = img.data;
  let seed = 424242;
  for (let i = 0; i < d.length; i += 4) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const v = 122 + ((seed >>> 24) % 13); // narrow mid-grey range around 128
    d[i] = v;
    d[i + 1] = v;
    d[i + 2] = v;
    d[i + 3] = 16; // whisper-subtle film texture
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

/**
 * Applies true 2K DSLR Studio Micro-Clarity (unsharp mask) + 3D Cylindrical Softbox Sculpting
 * strictly inside opaque product pixels:
 * - Razor-sharp label typography, nutrition text, and metallic embossing
 * - Anti-halo edge decontamination (eliminates bright sticker fringe on dark studio)
 * - Soft curved left-front studio softbox highlight + natural cylindrical flank rolloff
 * - Crisp inner Fresnel champagne-silver rim light (never a muddy blurred halo!)
 * - Grounding bottom contact ambient occlusion along the lower 12% rim
 */
function build2kStudioRelitProductCanvas(
  cutout: ExtractedProductCutout,
  targetW: number,
  targetH: number
): HTMLCanvasElement {
  // Work at crisp high resolution (up to 1536px) so unsharp mask stays < 45ms and tack-sharp at 2K
  const workScale = Math.min(1, 1536 / Math.max(1, targetW, targetH));
  const w = Math.max(64, Math.round(targetW * workScale));
  const h = Math.max(64, Math.round(targetH * workScale));

  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(cutout.canvas, 0, 0, cutout.width, cutout.height, 0, 0, w, h);

  const imgData = ctx.getImageData(0, 0, w, h);
  const src = imgData.data;
  const out = new Uint8ClampedArray(src.length);

  // Measure average foreground luminance to adapt studio exposure cleanly for both white & obsidian tubs
  let lumSum = 0;
  let lumCnt = 0;
  const sampleStep = Math.max(1, Math.floor(Math.sqrt((w * h) / 3600)));
  for (let y = 0; y < h; y += sampleStep) {
    const row = y * w;
    for (let x = 0; x < w; x += sampleStep) {
      const i4 = (row + x) * 4;
      if (src[i4 + 3] > 210) {
        lumSum += 0.299 * src[i4] + 0.587 * src[i4 + 1] + 0.114 * src[i4 + 2];
        lumCnt++;
      }
    }
  }
  const avgLum = lumCnt > 0 ? lumSum / lumCnt : 110;
  const brightNorm = Math.max(0, Math.min(1, (avgLum - 135) / 95));
  const darkNorm = Math.max(0, Math.min(1, (82 - avgLum) / 50));

  const exposure = brightNorm > 0 ? 1.0 - brightNorm * 0.08 : darkNorm > 0 ? 1.0 + darkNorm * 0.07 : 1.01;
  const contrast = 1.06 + darkNorm * 0.04;
  const saturation = brightNorm > 0 ? 1.02 : 1.06;
  const sharpAmount = 0.44;
  const flankStrength = 0.18 + brightNorm * 0.08;
  const baseAoStrength = 0.2 + brightNorm * 0.08;

  const invWm1 = 1 / Math.max(1, w - 1);
  const invHm1 = 1 / Math.max(1, h - 1);

  for (let y = 0; y < h; y++) {
    const ny = y * invHm1;
    const row = y * w;
    const rowUp = Math.max(0, y - 1) * w;
    const rowDn = Math.min(h - 1, y + 1) * w;

    // Subtle overhead key-light crown polish across top cap & shoulders
    const crownSpot = ny < 0.24 ? Math.pow(1 - ny / 0.24, 1.55) : 0;
    // Physical base ambient occlusion anchoring bottom edge onto studio floor
    let baseAO = 1.0;
    if (ny > 0.84) {
      const bt = (ny - 0.84) / 0.16;
      baseAO = 1.0 - bt * bt * (3 - 2 * bt) * baseAoStrength;
    }

    for (let x = 0; x < w; x++) {
      const i4 = (row + x) * 4;
      const a = src[i4 + 3];
      if (a < 10) {
        out[i4 + 3] = 0;
        continue;
      }

      let r = src[i4];
      let g = src[i4 + 1];
      let b = src[i4 + 2];

      // 1) True 2K Unsharp Mask strictly on interior opaque pixels (tack-sharp typography without edge ringing)
      if (a > 220 && x > 0 && x < w - 1 && y > 0 && y < h - 1) {
        const iL = (row + x - 1) * 4;
        const iR = (row + x + 1) * 4;
        const iU = (rowUp + x) * 4;
        const iD = (rowDn + x) * 4;
        if (src[iL + 3] > 210 && src[iR + 3] > 210 && src[iU + 3] > 210 && src[iD + 3] > 210) {
          const blurR = (src[iL] + src[iR] + src[iU] + src[iD]) * 0.25;
          const blurG = (src[iL + 1] + src[iR + 1] + src[iU + 1] + src[iD + 1]) * 0.25;
          const blurB = (src[iL + 2] + src[iR + 2] + src[iU + 2] + src[iD + 2]) * 0.25;
          const dr = Math.max(-28, Math.min(28, r - blurR));
          const dg = Math.max(-28, Math.min(28, g - blurG));
          const db = Math.max(-28, Math.min(28, b - blurB));
          r += dr * sharpAmount;
          g += dg * sharpAmount;
          b += db * sharpAmount;
        }
      }

      // 2) Anti-halo edge decontamination for clean dark-studio silhouette fusion
      if (a < 236) {
        const edgeLum = 0.299 * r + 0.587 * g + 0.114 * b;
        if (edgeLum > 155) {
          const atten = 0.6 + 0.4 * (a / 236);
          r *= atten;
          g *= atten;
          b *= atten;
        }
        if (a < 22) {
          out[i4 + 3] = 0;
          continue;
        }
      }

      // 3) Studio DSLR tone curve (balanced exposure + rich micro-contrast + clean color)
      r *= exposure;
      g *= exposure;
      b *= exposure;

      r = (r - 122) * contrast + 122;
      g = (g - 122) * contrast + 122;
      b = (b - 122) * contrast + 122;

      const luma = 0.299 * r + 0.587 * g + 0.114 * b;
      r = luma + (r - luma) * saturation;
      g = luma + (g - luma) * saturation;
      b = luma + (b - luma) * saturation;

      // 4) 3D Cylindrical studio softbox shading & grounding AO
      const nx = x * invWm1 * 2 - 1; // -1 .. +1
      const edge2 = nx * nx;
      const sideShade = 1.0 - Math.pow(edge2, 1.8) * flankStrength;
      const shade = sideShade * baseAO;
      r *= shade;
      g *= shade;
      b *= shade;

      // 5) Overhead softbox crown kiss (clean neutral-warm studio key light)
      if (crownSpot > 0.001) {
        const cf = crownSpot * (1 - 0.55 * edge2) * (brightNorm > 0.4 ? 10 : 18);
        r += cf * 1.04;
        g += cf * 0.99;
        b += cf * 0.9;
      }

      // 6) Signature vertical commercial studio strip-box highlight along left-front curvature
      const specDx = (nx + 0.42) * 7.8;
      if (specDx > -3.0 && specDx < 3.0) {
        const sheen = Math.exp(-specDx * specDx) * (1 - ny * 0.45) * (brightNorm > 0.4 ? 9 : 15);
        r += sheen * 1.02;
        g += sheen;
        b += sheen * 0.95;
      }

      // 7) Hairline champagne Fresnel rim strictly on the outer 7% flanks (sculpts dark black bottles!)
      if (edge2 > 0.84) {
        const rimT = (edge2 - 0.84) / 0.16;
        const rimGain = rimT * rimT * (1 - ny * 0.35) * (darkNorm > 0.25 ? 24 : 13);
        r += rimGain * 1.06;
        g += rimGain * 0.93;
        b += rimGain * 0.68;
      }

      out[i4] = r < 0 ? 0 : r > 255 ? 255 : (r + 0.5) | 0;
      out[i4 + 1] = g < 0 ? 0 : g > 255 ? 255 : (g + 0.5) | 0;
      out[i4 + 2] = b < 0 ? 0 : b > 255 ? 255 : (b + 0.5) | 0;
      out[i4 + 3] = a;
    }
  }

  ctx.putImageData(new ImageData(out, w, h), 0, 0);
  return c;
}

/**
 * Draws a physically realistic blurred vertically-faded mirror reflection of the product
 * onto a honed wet-obsidian table or dark architectural gallery plinth.
 */
function drawFadedProductReflection(
  ctx: CanvasRenderingContext2D,
  productCanvas: HTMLCanvasElement,
  fx: number,
  fw: number,
  fh: number,
  floorContactY: number,
  opacity: number,
  verticalSquash = 0.32,
  blurPx = 3.5
) {
  const refH = Math.max(40, Math.round(fh * verticalSquash));
  const tmp = document.createElement("canvas");
  tmp.width = fw;
  tmp.height = refH;
  const tctx = tmp.getContext("2d")!;
  tctx.imageSmoothingEnabled = true;
  tctx.imageSmoothingQuality = "high";

  tctx.save();
  tctx.translate(0, refH);
  tctx.scale(1, -verticalSquash);
  tctx.drawImage(productCanvas, 0, 0, productCanvas.width, productCanvas.height, 0, -(fh - refH / verticalSquash), fw, fh);
  tctx.restore();

  tctx.globalCompositeOperation = "destination-in";
  const maskGrad = tctx.createLinearGradient(0, 0, 0, refH);
  maskGrad.addColorStop(0, `rgba(0,0,0,${opacity})`);
  maskGrad.addColorStop(0.28, `rgba(0,0,0,${opacity * 0.45})`);
  maskGrad.addColorStop(0.68, `rgba(0,0,0,${opacity * 0.08})`);
  maskGrad.addColorStop(1, "rgba(0,0,0,0)");
  tctx.fillStyle = maskGrad;
  tctx.fillRect(0, 0, fw, refH);

  ctx.save();
  if (blurPx > 0) {
    ctx.filter = `blur(${blurPx}px)`;
  }
  ctx.drawImage(tmp, fx, floorContactY - 5);
  ctx.restore();
}

/**
 * Draws a three-tier physically grounded studio contact shadow (penumbra + footprint + pitch-black AO seal).
 */
function drawPhysicalContactShadow(
  ctx: CanvasRenderingContext2D,
  cx: number,
  contactY: number,
  fw: number,
  size: number
) {
  const baseRx = Math.max(size * 0.14, Math.min(size * 0.38, fw * 0.48));
  const baseRy = Math.max(14, Math.round(baseRx * 0.15));

  // Tier 1: Wide diffused studio penumbra cast gently to the right-back
  const softSh = ctx.createRadialGradient(cx + size * 0.015, contactY + size * 0.004, 4, cx + size * 0.015, contactY + size * 0.004, baseRx * 1.42);
  softSh.addColorStop(0, "rgba(0, 0, 0, 0.78)");
  softSh.addColorStop(0.52, "rgba(0, 0, 0, 0.34)");
  softSh.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = softSh;
  ctx.beginPath();
  ctx.ellipse(cx + size * 0.015, contactY + size * 0.004, baseRx * 1.42, baseRy * 1.48, 0, 0, Math.PI * 2);
  ctx.fill();

  // Tier 2: Crisp footprint shadow
  const midSh = ctx.createRadialGradient(cx, contactY + 2, 2, cx, contactY + 2, baseRx * 1.06);
  midSh.addColorStop(0, "rgba(0, 0, 0, 0.94)");
  midSh.addColorStop(0.62, "rgba(0, 0, 0, 0.62)");
  midSh.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = midSh;
  ctx.beginPath();
  ctx.ellipse(cx, contactY + 2, baseRx * 1.06, baseRy * 0.82, 0, 0, Math.PI * 2);
  ctx.fill();

  // Tier 3: Razor-tight pitch-black AO contact seal
  const aoSh = ctx.createRadialGradient(cx, contactY, 2, cx, contactY, baseRx * 0.88);
  aoSh.addColorStop(0, "rgba(0, 0, 0, 1)");
  aoSh.addColorStop(0.72, "rgba(0, 0, 0, 0.78)");
  aoSh.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = aoSh;
  ctx.beginPath();
  ctx.ellipse(cx, contactY, baseRx * 0.88, baseRy * 0.36, 0, 0, Math.PI * 2);
  ctx.fill();
}

/**
 * Renders a genuine 2K (2048x2048) luxury commercial DSLR studio photograph matching
 * SOLE Nutrition's high-end obsidian & champagne-gold gallery aesthetic!
 */
export function renderStudioComposition(
  cutout: ExtractedProductCutout,
  style: StudioStyle,
  size = 2048
): RenderedStudioOutput {
  const out = document.createElement("canvas");
  out.width = size;
  out.height = size;
  const ctx = out.getContext("2d")!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  // Mode 1: Pure Transparent PNG Cutout (2K preserved alpha + tight centered framing for 360° & store)
  if (style === "clean_cutout") {
    ctx.clearRect(0, 0, size, size);
    const targetMax = size * 0.84;
    const fit = Math.min(targetMax / cutout.width, targetMax / cutout.height);
    const fw = Math.round(cutout.width * fit);
    const fh = Math.round(cutout.height * fit);
    const fx = Math.round((size - fw) / 2);
    const fy = Math.round((size - fh) / 2);
    ctx.drawImage(cutout.canvas, 0, 0, cutout.width, cutout.height, fx, fy, fw, fh);
    const pngUrl = out.toDataURL("image/png");
    return {
      base64: pngUrl.split(",")[1] || "",
      dataUrl: pngUrl,
      mimeType: "image/png",
      ext: "png",
    };
  }

  // Mode 2: Pure Solid Black Background (#000000) — 2K crisp cutout centered cleanly
  if (style === "pure_black") {
    ctx.fillStyle = "#000000";
    ctx.fillRect(0, 0, size, size);
    const targetMax = size * 0.82;
    const fit = Math.min(targetMax / cutout.width, targetMax / cutout.height);
    const fw = Math.round(cutout.width * fit);
    const fh = Math.round(cutout.height * fit);
    const fx = Math.round((size - fw) / 2);
    const fy = Math.round((size - fh) / 2);
    const polished = build2kStudioRelitProductCanvas(cutout, fw, fh);
    ctx.drawImage(polished, 0, 0, polished.width, polished.height, fx, fy, fw, fh);
    const jpegUrl = out.toDataURL("image/jpeg", 0.94);
    return {
      base64: jpegUrl.split(",")[1] || "",
      dataUrl: jpegUrl,
      mimeType: "image/jpeg",
      ext: "jpg",
    };
  }

  // =========================================================================
  // 1. 2K ARCHITECTURAL OBSIDIAN STUDIO CYCLORAMA BACKDROP (ZERO HARD BEAM EDGES!)
  // =========================================================================
  const cycBg = ctx.createRadialGradient(
    size * 0.5,
    size * 0.36,
    size * 0.04,
    size * 0.5,
    size * 0.48,
    size * 0.78
  );
  cycBg.addColorStop(0, "#1d2029");
  cycBg.addColorStop(0.32, "#11131a");
  cycBg.addColorStop(0.68, "#080a0f");
  cycBg.addColorStop(1, "#030406");
  ctx.fillStyle = cycBg;
  ctx.fillRect(0, 0, size, size);

  // Seamless feathered overhead softbox cone (pure smooth Gaussian falloff — zero polygon V-lines!)
  ctx.save();
  ctx.globalCompositeOperation = "screen";

  ctx.save();
  ctx.translate(size * 0.5, size * 0.14);
  ctx.scale(1.12, 1.65);
  const topSoftbox = ctx.createRadialGradient(0, 0, 0, 0, 0, size * 0.44);
  topSoftbox.addColorStop(0, "rgba(255, 238, 198, 0.14)");
  topSoftbox.addColorStop(0.34, "rgba(232, 194, 110, 0.075)");
  topSoftbox.addColorStop(0.68, "rgba(180, 148, 86, 0.022)");
  topSoftbox.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = topSoftbox;
  ctx.fillRect(-size * 0.5, -size * 0.25, size, size);
  ctx.restore();

  // Warm sculpted champagne key aura behind the hero silhouette
  const heroBackAura = ctx.createRadialGradient(
    size * 0.5,
    size * 0.47,
    size * 0.02,
    size * 0.5,
    size * 0.47,
    size * 0.42
  );
  heroBackAura.addColorStop(0, "rgba(246, 208, 122, 0.22)");
  heroBackAura.addColorStop(0.42, "rgba(214, 168, 72, 0.07)");
  heroBackAura.addColorStop(0.78, "rgba(140, 108, 42, 0.015)");
  heroBackAura.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = heroBackAura;
  ctx.fillRect(0, 0, size, size);

  // Subtle cool titanium-slate counter-rim from upper-right for 3D depth separation
  const coolRim = ctx.createRadialGradient(
    size * 0.84,
    size * 0.24,
    0,
    size * 0.84,
    size * 0.24,
    size * 0.44
  );
  coolRim.addColorStop(0, "rgba(142, 174, 218, 0.11)");
  coolRim.addColorStop(0.55, "rgba(92, 122, 168, 0.03)");
  coolRim.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = coolRim;
  ctx.fillRect(0, 0, size, size);
  ctx.restore();

  // Subtle photographic film micro-grain (eliminates 8-bit dark gradient banding completely!)
  const grainTile = createStudioGrainTile(256);
  const grainPattern = ctx.createPattern(grainTile, "repeat");
  if (grainPattern) {
    ctx.save();
    ctx.globalCompositeOperation = "overlay";
    ctx.fillStyle = grainPattern;
    ctx.fillRect(0, 0, size, size);
    ctx.restore();
  }

  // Heroic, bold product sizing so labels read crisp & unmistakable even in 2-column mobile grid!
  const targetMax = style === "marble_pedestal" ? size * 0.72 : size * 0.78;
  const fit = Math.min(targetMax / cutout.width, targetMax / cutout.height);
  const fw = Math.round(cutout.width * fit);
  const fh = Math.round(cutout.height * fit);
  const polishedProduct = build2kStudioRelitProductCanvas(cutout, fw, fh);

  if (style === "marble_pedestal") {
    // =========================================================================
    // 2A. SLEEK ARCHITECTURAL HONED-BASALT MONOLITHIC GALLERY SLAB (2K LUXURY)
    // =========================================================================
    const horizonY = size * 0.76;
    const floorGrad = ctx.createLinearGradient(0, horizonY - size * 0.03, 0, size);
    floorGrad.addColorStop(0, "rgba(10, 12, 17, 0)");
    floorGrad.addColorStop(0.18, "#0c0e14");
    floorGrad.addColorStop(0.6, "#06080c");
    floorGrad.addColorStop(1, "#020305");
    ctx.fillStyle = floorGrad;
    ctx.fillRect(0, horizonY - size * 0.03, size, size - horizonY + size * 0.03);

    // Wide, low-profile architectural dark stone podium slab (luxury watch/perfume campaign style!)
    const slabW = Math.round(Math.max(size * 0.62, Math.min(size * 0.8, fw * 1.48)));
    const slabLeft = Math.round((size - slabW) / 2);
    const slabTopY = Math.round(size * 0.772);
    const slabDepthTop = Math.round(size * 0.056);
    const slabFrontH = Math.round(size * 0.095);
    const insetX = Math.round(size * 0.048);

    const stoneTex = createArchitecturalStoneTexture(512, 256);

    // Ground shadow cast beneath the architectural slab
    const slabShadow = ctx.createRadialGradient(
      size * 0.5,
      slabTopY + slabDepthTop + slabFrontH,
      slabW * 0.25,
      size * 0.5,
      slabTopY + slabDepthTop + slabFrontH,
      slabW * 0.66
    );
    slabShadow.addColorStop(0, "rgba(0, 0, 0, 0.96)");
    slabShadow.addColorStop(0.65, "rgba(0, 0, 0, 0.55)");
    slabShadow.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = slabShadow;
    ctx.beginPath();
    ctx.ellipse(size * 0.5, slabTopY + slabDepthTop + slabFrontH, slabW * 0.62, size * 0.048, 0, 0, Math.PI * 2);
    ctx.fill();

    // Front vertical face of the dark honed-basalt slab
    const frontTopY = slabTopY + slabDepthTop;
    ctx.save();
    ctx.beginPath();
    ctx.rect(slabLeft, frontTopY, slabW, slabFrontH);
    ctx.clip();
    ctx.drawImage(stoneTex, slabLeft, frontTopY, slabW, slabFrontH);

    // Subtle directional lighting across the slab front face
    const frontShade = ctx.createLinearGradient(slabLeft, frontTopY, slabLeft + slabW, frontTopY);
    frontShade.addColorStop(0, "rgba(0, 0, 0, 0.68)");
    frontShade.addColorStop(0.28, "rgba(255, 240, 206, 0.06)");
    frontShade.addColorStop(0.55, "rgba(0, 0, 0, 0.16)");
    frontShade.addColorStop(1, "rgba(0, 0, 0, 0.78)");
    ctx.fillStyle = frontShade;
    ctx.fillRect(slabLeft, frontTopY, slabW, slabFrontH);

    const frontVertShade = ctx.createLinearGradient(0, frontTopY, 0, frontTopY + slabFrontH);
    frontVertShade.addColorStop(0, "rgba(0, 0, 0, 0.18)");
    frontVertShade.addColorStop(0.45, "rgba(0, 0, 0, 0.34)");
    frontVertShade.addColorStop(1, "rgba(0, 0, 0, 0.85)");
    ctx.fillStyle = frontVertShade;
    ctx.fillRect(slabLeft, frontTopY, slabW, slabFrontH);
    ctx.restore();

    // Top foreshortened perspective deck of the basalt slab
    const contactY = Math.round(slabTopY + slabDepthTop * 0.58);
    const fx = Math.round((size - fw) / 2);
    const fy = Math.round(contactY - fh + 8);

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(slabLeft + insetX, slabTopY);
    ctx.lineTo(slabLeft + slabW - insetX, slabTopY);
    ctx.lineTo(slabLeft + slabW, frontTopY);
    ctx.lineTo(slabLeft, frontTopY);
    ctx.closePath();
    ctx.clip();

    ctx.drawImage(stoneTex, slabLeft, slabTopY, slabW, slabDepthTop);

    // Overhead spotlight sheen pool on the polished dark basalt deck
    const deckPool = ctx.createRadialGradient(
      size * 0.5,
      contactY,
      size * 0.02,
      size * 0.5,
      contactY,
      slabW * 0.54
    );
    deckPool.addColorStop(0, "rgba(255, 236, 186, 0.18)");
    deckPool.addColorStop(0.5, "rgba(220, 185, 110, 0.05)");
    deckPool.addColorStop(1, "rgba(0, 0, 0, 0.58)");
    ctx.fillStyle = deckPool;
    ctx.fillRect(slabLeft, slabTopY, slabW, slabDepthTop);

    // Subtle blurred reflection clipped cleanly to the basalt deck
    drawFadedProductReflection(ctx, polishedProduct, fx, fw, fh, contactY, 0.24, 0.22, 4.0);
    ctx.restore();

    // Razor-thin champagne-gold specular chamfer along the front top edge of the slab
    const chamferGrad = ctx.createLinearGradient(slabLeft, frontTopY, slabLeft + slabW, frontTopY);
    chamferGrad.addColorStop(0, "rgba(240, 208, 128, 0)");
    chamferGrad.addColorStop(0.22, "rgba(240, 208, 128, 0.28)");
    chamferGrad.addColorStop(0.5, "rgba(255, 240, 198, 0.62)");
    chamferGrad.addColorStop(0.78, "rgba(240, 208, 128, 0.28)");
    chamferGrad.addColorStop(1, "rgba(240, 208, 128, 0)");
    ctx.fillStyle = chamferGrad;
    ctx.fillRect(slabLeft, frontTopY - 1, slabW, 2.2);

    // Three-tier physical contact shadow + 2K studio-relit product
    drawPhysicalContactShadow(ctx, size * 0.5, contactY, fw, size);
    ctx.drawImage(polishedProduct, 0, 0, polishedProduct.width, polishedProduct.height, fx, fy, fw, fh);
  } else {
    // =========================================================================
    // 2B. FLAGSHIP 2K WET-OBSIDIAN ARCHITECTURAL MIRROR STAGE (obsidian_gold)
    // =========================================================================
    const horizonY = size * 0.745;

    // Seamless studio floor transition (soft feathered depth — zero artificial hard line!)
    const floorGrad = ctx.createLinearGradient(0, horizonY - size * 0.04, 0, size);
    floorGrad.addColorStop(0, "rgba(12, 14, 20, 0)");
    floorGrad.addColorStop(0.16, "rgba(16, 18, 25, 0.86)");
    floorGrad.addColorStop(0.38, "#0b0d13");
    floorGrad.addColorStop(0.78, "#050609");
    floorGrad.addColorStop(1, "#020305");
    ctx.fillStyle = floorGrad;
    ctx.fillRect(0, horizonY - size * 0.04, size, size - horizonY + size * 0.04);

    // Soft overhead spotlight pool reflecting off the wet-obsidian studio floor
    ctx.save();
    ctx.translate(size * 0.5, size * 0.845);
    ctx.scale(1.65, 0.55);
    const floorPool = ctx.createRadialGradient(0, 0, size * 0.01, 0, 0, size * 0.32);
    floorPool.addColorStop(0, "rgba(246, 212, 132, 0.16)");
    floorPool.addColorStop(0.45, "rgba(196, 158, 78, 0.055)");
    floorPool.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = floorPool;
    ctx.fillRect(-size * 0.4, -size * 0.4, size * 0.8, size * 0.8);
    ctx.restore();

    // Whisper-subtle diffused horizon specular sheen
    const horizonSheen = ctx.createLinearGradient(size * 0.14, 0, size * 0.86, 0);
    horizonSheen.addColorStop(0, "rgba(245, 215, 142, 0)");
    horizonSheen.addColorStop(0.35, "rgba(245, 215, 142, 0.09)");
    horizonSheen.addColorStop(0.5, "rgba(255, 240, 198, 0.22)");
    horizonSheen.addColorStop(0.65, "rgba(245, 215, 142, 0.09)");
    horizonSheen.addColorStop(1, "rgba(245, 215, 142, 0)");
    ctx.fillStyle = horizonSheen;
    ctx.fillRect(size * 0.14, horizonY, size * 0.72, 2);

    const contactY = Math.round(size * 0.858);
    const fx = Math.round((size - fw) / 2);
    const fy = Math.round(contactY - fh + 8);

    // 1) Authentic blurred wet-obsidian mirror reflection
    drawFadedProductReflection(ctx, polishedProduct, fx, fw, fh, contactY, 0.3, 0.28, 3.8);

    // 2) Three-tier physical contact shadow
    drawPhysicalContactShadow(ctx, size * 0.5, contactY, fw, size);

    // 3) Tack-sharp 2K Studio-Relit Hero Product
    ctx.drawImage(polishedProduct, 0, 0, polishedProduct.width, polishedProduct.height, fx, fy, fw, fh);
  }

  // Refined dark-gallery optical corner vignette (lens falloff like an 85mm f/2.8 medium-format prime)
  const vig = ctx.createRadialGradient(
    size * 0.5,
    size * 0.46,
    size * 0.36,
    size * 0.5,
    size * 0.5,
    size * 0.8
  );
  vig.addColorStop(0, "rgba(0, 0, 0, 0)");
  vig.addColorStop(0.72, "rgba(0, 0, 0, 0.16)");
  vig.addColorStop(1, "rgba(0, 0, 0, 0.52)");
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, size, size);

  const jpegUrl = out.toDataURL("image/jpeg", 0.94);
  return {
    base64: jpegUrl.split(",")[1] || "",
    dataUrl: jpegUrl,
    mimeType: "image/jpeg",
    ext: "jpg",
  };
}

/**
 * Parses an `"r, g, b"` niche spotlight tint string into numeric `[r, g, b]` channels.
 */
function parseRgbTint(tintRgb?: string): [number, number, number] {
  if (!tintRgb) return [248, 224, 178];
  const parts = tintRgb.split(",").map((s) => Number(s.trim()));
  if (parts.length === 3 && parts.every((n) => Number.isFinite(n))) {
    return [parts[0], parts[1], parts[2]];
  }
  return [248, 224, 178];
}

/**
 * Applies museum-grade automatic studio relighting strictly inside opaque product pixels:
 * - Adaptive exposure harmonization: tones down overly bright/neon white e-commerce cutouts
 *   into physical gallery alabaster while giving dark obsidian jars crisp micro-clarity.
 * - Rim anti-halo decontamination: eliminates bright white sticker fringes on dark basalt.
 * - True 3D cylindrical flank chiaroscuro shading + overhead pin-spotlight crown tinted to
 *   match the exact basalt alcove lamp + bottom stone-ledge grounding ambient occlusion.
 */
function applyMuseumGalleryRelighting(
  sourceCanvas: HTMLCanvasElement,
  tintRgb?: string,
  maxDim = 880
): { canvas: HTMLCanvasElement; width: number; height: number } {
  const srcW = sourceCanvas.width;
  const srcH = sourceCanvas.height;
  const scale = Math.min(1, maxDim / Math.max(1, srcW, srcH));
  const fw = Math.max(32, Math.round(srcW * scale));
  const fh = Math.max(32, Math.round(srcH * scale));

  const out = document.createElement("canvas");
  out.width = fw;
  out.height = fh;
  const ctx = out.getContext("2d", { willReadFrequently: true });
  if (!ctx) return { canvas: sourceCanvas, width: srcW, height: srcH };
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.clearRect(0, 0, fw, fh);
  ctx.drawImage(sourceCanvas, 0, 0, srcW, srcH, 0, 0, fw, fh);

  const imgData = ctx.getImageData(0, 0, fw, fh);
  const d = imgData.data;

  // 1) Measure mean foreground luminance strictly on solid opaque product pixels
  let lumSum = 0;
  let lumCnt = 0;
  const step = Math.max(1, Math.floor(Math.sqrt((fw * fh) / 4000)));
  for (let y = 0; y < fh; y += step) {
    const row = y * fw;
    for (let x = 0; x < fw; x += step) {
      const i4 = (row + x) * 4;
      if (d[i4 + 3] > 210) {
        lumSum += 0.299 * d[i4] + 0.587 * d[i4 + 1] + 0.114 * d[i4 + 2];
        lumCnt++;
      }
    }
  }
  const avgLum = lumCnt > 0 ? lumSum / lumCnt : 95;

  // 2) Adaptive gallery tone-mapping parameters (harmonizes bright white tubs & dark obsidian tubs)
  const brightNorm = Math.max(0, Math.min(1, (avgLum - 122) / 96));
  const darkNorm = Math.max(0, Math.min(1, (86 - avgLum) / 52));
  const exposureScale =
    brightNorm > 0
      ? 1.0 - brightNorm * 0.21
      : darkNorm > 0
        ? 1.0 + darkNorm * 0.08
        : 0.96;
  const contrastBoost = 1.06 + brightNorm * 0.08 + darkNorm * 0.05;
  const satScale = brightNorm > 0 ? 1.0 - brightNorm * 0.15 : 1.04;
  const sideDarkStrength = 0.34 + brightNorm * 0.14;
  const baseDarkStrength = 0.32 + brightNorm * 0.14;
  const [tintR, tintG, tintB] = parseRgbTint(tintRgb);

  const invWm1 = 1 / Math.max(1, fw - 1);
  const invHm1 = 1 / Math.max(1, fh - 1);

  for (let y = 0; y < fh; y++) {
    const ny = y * invHm1; // 0 = lid top .. 1 = jar base
    // Overhead pin-spotlight crown falloff (strongest across upper 26% cap & shoulder)
    const topSpot = ny < 0.28 ? Math.pow(1 - ny / 0.28, 1.45) : 0;
    // Bottom carved-stone shelf Ambient Occlusion (anchors base physically onto dark stone ledge)
    let baseAO = 1.0;
    if (ny > 0.78) {
      const bt = (ny - 0.78) / 0.22;
      const smoothBt = bt * bt * (3 - 2 * bt);
      baseAO = 1.0 - smoothBt * baseDarkStrength;
    }

    const row = y * fw;
    for (let x = 0; x < fw; x++) {
      const i4 = (row + x) * 4;
      const a = d[i4 + 3];
      if (a < 10) {
        d[i4 + 3] = 0;
        continue;
      }

      let r = d[i4];
      let g = d[i4 + 1];
      let b = d[i4 + 2];

      // Anti-halo rim decontamination: kills glowing white cutout fringes against dark rock
      if (a < 236) {
        const edgeLum = 0.299 * r + 0.587 * g + 0.114 * b;
        if (edgeLum > 145) {
          const haloAtten = 0.54 + 0.46 * (a / 236);
          r *= haloAtten;
          g *= haloAtten;
          b *= haloAtten;
        }
        if (a < 24) {
          d[i4 + 3] = 0;
          continue;
        }
      }

      // Adaptive gallery exposure + crisp editorial contrast + refined saturation
      r *= exposureScale;
      g *= exposureScale;
      b *= exposureScale;

      r = (r - 118) * contrastBoost + 118;
      g = (g - 118) * contrastBoost + 118;
      b = (b - 118) * contrastBoost + 118;

      const luma = 0.299 * r + 0.587 * g + 0.114 * b;
      r = luma + (r - luma) * satScale;
      g = luma + (g - luma) * satScale;
      b = luma + (b - luma) * satScale;

      // Cylindrical 3D chiaroscuro side-wall wrap (turns flat e-commerce photos into sculpted 3D jars!)
      const nx = x * invWm1 * 2 - 1; // -1 .. +1
      const edge2 = nx * nx;
      const sideShade = 1.0 - Math.pow(edge2, 1.55) * sideDarkStrength;
      const lightMul = sideShade * baseAO;
      r *= lightMul;
      g *= lightMul;
      b *= lightMul;

      // Overhead pin-spotlight crown kiss tinted with THIS niche's architectural lamp color
      if (topSpot > 0.001) {
        const crownFactor = topSpot * (1 - 0.52 * edge2) * (brightNorm > 0.4 ? 0.10 : 0.15);
        r += tintR * crownFactor;
        g += tintG * crownFactor;
        b += tintB * crownFactor;
      }

      // Subtle vertical luxury studio softbox specular sheen at left-front curvature (nx ≈ -0.44)
      const specDx = (nx + 0.44) * 7.2;
      if (specDx > -3.2 && specDx < 3.2) {
        const sheen = Math.exp(-specDx * specDx) * (1 - ny * 0.52) * (brightNorm > 0.4 ? 11 : 17);
        r += sheen;
        g += sheen * 0.99;
        b += sheen * 0.96;
      }

      d[i4] = r < 0 ? 0 : r > 255 ? 255 : (r + 0.5) | 0;
      d[i4 + 1] = g < 0 ? 0 : g > 255 ? 255 : (g + 0.5) | 0;
      d[i4 + 2] = b < 0 ? 0 : b > 255 ? 255 : (b + 0.5) | 0;
    }
  }

  ctx.putImageData(imgData, 0, 0);
  return { canvas: out, width: fw, height: fh };
}

/**
 * Renders the dedicated Basalt Wall product image as a PURE, TIGHTLY-CROPPED TRANSPARENT PNG
 * cutout of ONLY the bottle/product (zero stone wall, zero pedestal, zero background, zero
 * wasted bottom margin) with museum-grade gallery exposure harmonization & directional
 * cylindrical relighting so the product integrates physically inside the carved basalt niches.
 */
export async function renderBasaltNicheComposition(
  cutout: ExtractedProductCutout,
  tintRgb?: string
): Promise<RenderedStudioOutput> {
  const relit = applyMuseumGalleryRelighting(cutout.canvas, tintRgb, 960);

  // Minimal 2px anti-aliasing margin on top/sides, 0px bottom margin so the jar base sits flush on the stone ledge
  const padSide = 2;
  const padTop = 2;
  const out = document.createElement("canvas");
  out.width = relit.width + padSide * 2;
  out.height = relit.height + padTop;
  const ctx = out.getContext("2d")!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.clearRect(0, 0, out.width, out.height);
  ctx.drawImage(relit.canvas, padSide, padTop);

  const pngUrl = out.toDataURL("image/png");
  return {
    base64: pngUrl.split(",")[1] || "",
    dataUrl: pngUrl,
    mimeType: "image/png",
    ext: "png",
  };
}

export interface BasaltRuntimeVisual {
  /** "cutout": isolated transparent product standing bare on the carved stone shelf;
   *  "staged": dark studio photo blended seamlessly into the lower stone cavity without risking dark-tub erosion */
  mode: "cutout" | "staged";
  src: string;
  aspectRatio: number;
}

const PREBUILT_PRODUCT_CUTOUT_STEMS = new Set<string>([
  "ashwagandha-ksm66-gold",
  "bcaa-recovery-gold",
  "citrulline-malate-gold",
  "collagen-peptides-gold",
  "creatine-hcl-gold",
  "creatine-mono-gold",
  "eaa-hydration-gold",
  "elbow-wraps-pro",
  "glutamine-gold",
  "iso-hydrolyzed-gold",
  "lifting-belt-pro",
  "lifting-straps-pro",
  "magnesium-glycinate-gold",
  "multivitamin-elite-gold",
  "omega3-gold",
  "preworkout-ignition-gold",
  "preworkout-pump-gold",
  "serious-mass-gold",
  "shaker-bottle-gold",
  "vitamin-d3k2-gold",
  "whey-isolate-gold",
  "wrist-wraps-pro",
]);

/**
 * Synchronously resolves any built-in `/products/<stem>.jpg` (or `.png`/`.webp`) to its
 * pre-extracted pedestal-free transparent PNG cutout in `/products-cutout/<stem>.png` (0ms!).
 */
export function resolvePrebuiltProductCutoutUrl(imageUrl: string): string | null {
  if (!imageUrl) return null;
  const clean = imageUrl.split("?")[0]?.split("#")[0] || "";
  if (clean.startsWith("/products-cutout/") && clean.endsWith(".png")) {
    return clean;
  }
  const match = clean.match(/\/products\/([^/]+)\.(?:jpe?g|png|webp)$/i);
  if (!match) return null;
  const stem = match[1].toLowerCase();
  return PREBUILT_PRODUCT_CUTOUT_STEMS.has(stem) ? `/products-cutout/${stem}.png` : null;
}

const runtimeBasaltVisualCache = new Map<string, Promise<BasaltRuntimeVisual>>();
const resolvedBasaltVisualSyncCache = new Map<string, BasaltRuntimeVisual>();

function getBasaltVisualCacheKey(imageUrl: string, tintRgb?: string): string {
  return tintRgb ? `m3|${imageUrl}|${tintRgb}` : `m3|${imageUrl}`;
}

/** Synchronous 0ms lookup for any already-relit basalt cutout so Frame 0 never flickers. */
export function getCachedBasaltRuntimeVisual(
  imageUrl: string,
  tintRgb?: string
): BasaltRuntimeVisual | null {
  if (!imageUrl) return null;
  const exact = resolvedBasaltVisualSyncCache.get(getBasaltVisualCacheKey(imageUrl, tintRgb));
  if (exact) return exact;
  const neutral = resolvedBasaltVisualSyncCache.get(getBasaltVisualCacheKey(imageUrl));
  if (neutral) return neutral;
  return null;
}

/**
 * Inspects ANY product image (prebuilt PNG, Admin-uploaded PNG cutout, white-backdrop JPG,
 * or solid-backdrop photo) once (cached in memory), trims empty margin, extracts a crisp
 * transparent cutout when needed, and applies real-time Museum Gallery Relighting matched to
 * the exact basalt niche spotlight tint so EVERY jar (white, neon, gold, or black) looks
 * physically photographed inside the carved volcanic basalt alcove.
 */
export function prepareBasaltRuntimeVisual(
  imageUrl: string,
  tintRgb?: string
): Promise<BasaltRuntimeVisual> {
  const effectiveSrc = resolvePrebuiltProductCutoutUrl(imageUrl) || imageUrl;
  const fallback: BasaltRuntimeVisual = {
    mode: effectiveSrc.toLowerCase().endsWith(".png") || effectiveSrc.toLowerCase().endsWith(".webp") ? "cutout" : "staged",
    src: effectiveSrc,
    aspectRatio: effectiveSrc === imageUrl ? 1 : 0.78,
  };
  if (!effectiveSrc || typeof window === "undefined") {
    return Promise.resolve(fallback);
  }

  const cacheKey = getBasaltVisualCacheKey(imageUrl, tintRgb);
  const cached = runtimeBasaltVisualCache.get(cacheKey);
  if (cached) return cached;

  const task = (async (): Promise<BasaltRuntimeVisual> => {
    try {
      const img = await new Promise<HTMLImageElement | null>((resolve) => {
        const el = new Image();
        el.crossOrigin = "anonymous";
        el.onload = () => resolve(el);
        el.onerror = () => resolve(null);
        el.src = effectiveSrc;
      });
      if (!img) return fallback;

      const natW = img.naturalWidth || 900;
      const natH = img.naturalHeight || 900;
      const natRatio = natW / Math.max(1, natH);

      const maxDim = 1080;
      const scale = Math.min(1, maxDim / Math.max(natW, natH));
      const w = Math.max(64, Math.round(natW * scale));
      const h = Math.max(64, Math.round(natH * scale));

      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) return { ...fallback, aspectRatio: natRatio };
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(img, 0, 0, w, h);

      // Guard against CORS-tainted canvas
      let pixels: Uint8ClampedArray;
      try {
        pixels = ctx.getImageData(0, 0, w, h).data;
      } catch {
        return { ...fallback, aspectRatio: natRatio };
      }

      // 1) Already transparent PNG/WebP -> tight trim + Museum Gallery Relighting (~6ms!)
      if (detectAlreadyTransparentCanvas(canvas)) {
        const trimmed = extractProductCutout(canvas, undefined, true);
        if (trimmed) {
          const relit = applyMuseumGalleryRelighting(trimmed.canvas, tintRgb, 1080);
          return {
            mode: "cutout",
            src: relit.canvas.toDataURL("image/png"),
            aspectRatio: relit.width / Math.max(1, relit.height),
          };
        }
      }

      // 2) Sample outer perimeter (top & side borders) to detect bright/white or flat-solid backdrops
      const borderPts: Array<[number, number]> = [
        [3, 3],
        [Math.round(w * 0.25), 3],
        [Math.round(w * 0.5), 3],
        [Math.round(w * 0.75), 3],
        [w - 4, 3],
        [3, Math.round(h * 0.25)],
        [w - 4, Math.round(h * 0.25)],
        [3, Math.round(h * 0.5)],
        [w - 4, Math.round(h * 0.5)],
        [3, Math.round(h * 0.72)],
        [w - 4, Math.round(h * 0.72)],
      ];

      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let sumL = 0;
      const samples: Array<[number, number, number]> = [];
      for (const [px, py] of borderPts) {
        const i4 = (Math.max(0, Math.min(h - 1, py)) * w + Math.max(0, Math.min(w - 1, px))) * 4;
        const r = pixels[i4];
        const g = pixels[i4 + 1];
        const b = pixels[i4 + 2];
        samples.push([r, g, b]);
        sumR += r;
        sumG += g;
        sumB += b;
        sumL += srgbToLab(r, g, b)[0];
      }

      const n = samples.length;
      const meanR = sumR / n;
      const meanG = sumG / n;
      const meanB = sumB / n;
      const meanL = sumL / n;
      let variance = 0;
      for (const [r, g, b] of samples) {
        variance += (r - meanR) ** 2 + (g - meanG) ** 2 + (b - meanB) ** 2;
      }
      const borderStdDev = Math.sqrt(variance / (n * 3));

      const isBrightBackdrop = meanL > 66 && borderStdDev < 24;
      const isFlatSolidBackdrop = borderStdDev < 5.5;

      if (isBrightBackdrop || isFlatSolidBackdrop) {
        const extracted = extractProductCutout(canvas, undefined, false);
        if (extracted) {
          // Verify extracted foreground coverage is sensible so dark products are never eaten
          const eCtx = extracted.canvas.getContext("2d", { willReadFrequently: true });
          const eData = eCtx?.getImageData(0, 0, extracted.width, extracted.height).data;
          if (eData) {
            let opaque = 0;
            const totalPx = extracted.width * extracted.height;
            const step = Math.max(1, Math.floor(Math.sqrt(totalPx / 2500)));
            let checked = 0;
            for (let y = 0; y < extracted.height; y += step) {
              for (let x = 0; x < extracted.width; x += step) {
                checked++;
                if (eData[(y * extracted.width + x) * 4 + 3] > 120) opaque++;
              }
            }
            const areaFrac = (extracted.width * extracted.height) / Math.max(1, w * h);
            const fillRatio = checked > 0 ? opaque / checked : 0;
            if (areaFrac >= 0.12 && areaFrac <= 0.94 && fillRatio >= 0.34) {
              const relit = applyMuseumGalleryRelighting(extracted.canvas, tintRgb, 1080);
              return {
                mode: "cutout",
                src: relit.canvas.toDataURL("image/png"),
                aspectRatio: relit.width / Math.max(1, relit.height),
              };
            }
          }
        }
      }

      return { mode: "staged", src: effectiveSrc, aspectRatio: natRatio };
    } catch {
      return fallback;
    }
  })();

  // Keep memory cache bounded cleanly and populate synchronous Frame-0 lookup cache on resolve
  if (runtimeBasaltVisualCache.size > 110) {
    const oldest = runtimeBasaltVisualCache.keys().next().value;
    if (oldest) {
      runtimeBasaltVisualCache.delete(oldest);
      resolvedBasaltVisualSyncCache.delete(oldest);
    }
  }
  const tracked = task.then((resolved) => {
    resolvedBasaltVisualSyncCache.set(cacheKey, resolved);
    return resolved;
  });
  runtimeBasaltVisualCache.set(cacheKey, tracked);
  return tracked;
}

/**
 * Loads any existing product image URL in the browser, extracts a clean pedestal-free bottle
 * cutout (preferring any prebuilt transparent PNG cutout or preserving uploaded PNG alpha
 * 100% untouched), and outputs a pure transparent PNG ready to drop into the Basalt rock wall.
 */
export async function generateBasaltNicheFromImageUrl(
  imageUrl: string
): Promise<RenderedStudioOutput | null> {
  if (!imageUrl || typeof window === "undefined") return null;

  const sourceUrl = resolvePrebuiltProductCutoutUrl(imageUrl) || imageUrl;

  const img = await new Promise<HTMLImageElement | null>((resolve) => {
    const el = new Image();
    el.crossOrigin = "anonymous";
    el.onload = () => resolve(el);
    el.onerror = () => resolve(null);
    el.src = sourceUrl;
  });
  if (!img) return null;

  const natW = img.naturalWidth || 900;
  const natH = img.naturalHeight || 900;
  const hdScale = Math.min(1, 1200 / Math.max(natW, natH));
  const hdW = Math.max(64, Math.round(natW * hdScale));
  const hdH = Math.max(64, Math.round(natH * hdScale));
  const hdCanvas = document.createElement("canvas");
  hdCanvas.width = hdW;
  hdCanvas.height = hdH;
  const ctx = hdCanvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0, hdW, hdH);

  const isTransparent = detectAlreadyTransparentCanvas(hdCanvas);
  const cutout = extractProductCutout(hdCanvas, undefined, isTransparent);
  if (!cutout) return null;
  return renderBasaltNicheComposition(cutout);
}

/**
 * Synchronously resolves the cleanest transparent PNG/WebP product bottle cutout for any
 * storefront product card or product detail view:
 * 1) Admin AI-generated or uploaded transparent cutout (`nicheImageUrl`) -> 0ms!
 * 2) Prebuilt catalog transparent PNG cutout (`/products-cutout/<stem>.png`) -> 0ms!
 * Returns `null` when only an opaque photo exists.
 */
export function resolveStorefrontTransparentCutoutUrl(
  imageUrl?: string | null,
  nicheImageUrl?: string | null
): string | null {
  const niche = (nicheImageUrl || "").trim();
  const cleanNiche = niche.split("?")[0]?.split("#")[0]?.toLowerCase() || "";
  if (
    niche &&
    (niche.startsWith("data:image/png") ||
      niche.startsWith("data:image/webp") ||
      cleanNiche.endsWith(".png") ||
      cleanNiche.endsWith(".webp"))
  ) {
    return niche;
  }
  return imageUrl ? resolvePrebuiltProductCutoutUrl(imageUrl) : null;
}

/**
 * Upgrades any existing product into a permanent 2K (2048x2048) luxury commercial studio
 * photograph using its cleanest transparent cutout (`nicheImageUrl` or `/products-cutout/`),
 * falling back to extracting the bottle from `imageUrl` when needed.
 */
export async function generate2kStudioFromProductImages(
  imageUrl: string,
  nicheImageUrl?: string | null,
  style: Exclude<StudioStyle, "basalt_niche"> = "obsidian_gold"
): Promise<RenderedStudioOutput | null> {
  if (typeof window === "undefined") return null;
  const preferredSrc = resolveStorefrontTransparentCutoutUrl(imageUrl, nicheImageUrl) || imageUrl;
  if (!preferredSrc) return null;

  const img = await new Promise<HTMLImageElement | null>((resolve) => {
    const el = new Image();
    el.crossOrigin = "anonymous";
    el.onload = () => resolve(el);
    el.onerror = () => resolve(null);
    el.src = preferredSrc;
  });
  if (!img) return null;

  const natW = img.naturalWidth || 1080;
  const natH = img.naturalHeight || 1080;
  const hdScale = Math.min(1, 2048 / Math.max(natW, natH));
  const hdW = Math.max(64, Math.round(natW * hdScale));
  const hdH = Math.max(64, Math.round(natH * hdScale));
  const hdCanvas = document.createElement("canvas");
  hdCanvas.width = hdW;
  hdCanvas.height = hdH;
  const ctx = hdCanvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, 0, 0, hdW, hdH);

  const isTransparent = detectAlreadyTransparentCanvas(hdCanvas);
  const cutout = extractProductCutout(hdCanvas, undefined, isTransparent);
  if (!cutout) return null;
  return renderStudioComposition(cutout, style, 2048);
}
