export type PreparedImageUpload = {
  fileBase64: string;
  fileName: string;
  mimeType: "image/jpeg" | "image/png" | "image/webp" | "image/gif";
};

const MAX_DIMENSION = 1600;
const TARGET_RAW_BYTES = 1_100_000;

function readAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("تعذر قراءة ملف الصورة"));
    reader.readAsDataURL(file);
  });
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("تعذر فك تشفير الصورة"));
    img.src = src;
  });
}

/**
 * Prepares any user-picked photo (including large 48MP iPhone photos) for fast,
 * reliable upload within Vercel's 4.5MB serverless payload limit.
 * Preserves GIF animation and PNG transparency when small; resizes & compresses large photos.
 */
export async function prepareImageForUpload(file: File): Promise<PreparedImageUpload> {
  const rawType = (file.type || "").toLowerCase();
  const isGif = rawType === "image/gif";
  const isPng = rawType === "image/png";
  const isWebp = rawType === "image/webp";
  const isJpeg = rawType === "image/jpeg" || rawType === "image/jpg";

  // Small GIF or already-compact supported image: pass through directly
  if (isGif && file.size <= 3_000_000) {
    const dataUrl = await readAsDataUrl(file);
    return {
      fileBase64: dataUrl.split(",")[1] || "",
      fileName: file.name || "image.gif",
      mimeType: "image/gif",
    };
  }

  if ((isJpeg || isPng || isWebp) && file.size <= TARGET_RAW_BYTES) {
    const dataUrl = await readAsDataUrl(file);
    return {
      fileBase64: dataUrl.split(",")[1] || "",
      fileName: file.name || "image.jpg",
      mimeType: isPng ? "image/png" : isWebp ? "image/webp" : "image/jpeg",
    };
  }

  // Re-encode via canvas to cap dimensions and keep payload well under Vercel's 4.5MB limit
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadImageElement(objectUrl);
    const scale = Math.min(1, MAX_DIMENSION / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const width = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
    const height = Math.max(1, Math.round((img.naturalHeight || 1) * scale));

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas unavailable");

    if (isPng) {
      ctx.drawImage(img, 0, 0, width, height);
      const pngDataUrl = canvas.toDataURL("image/png");
      const pngB64 = pngDataUrl.split(",")[1] || "";
      if (pngB64.length * 0.75 <= 2_600_000) {
        return {
          fileBase64: pngB64,
          fileName: (file.name || "image").replace(/\.[^.]+$/, "") + ".png",
          mimeType: "image/png",
        };
      }
    }

    // Standard high-quality JPEG compression (crisp product look, ~200KB-600KB)
    ctx.fillStyle = "#0b0d12";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    let quality = 0.88;
    let dataUrl = canvas.toDataURL("image/jpeg", quality);
    let b64 = dataUrl.split(",")[1] || "";
    while (b64.length * 0.75 > 2_200_000 && quality > 0.55) {
      quality -= 0.1;
      dataUrl = canvas.toDataURL("image/jpeg", quality);
      b64 = dataUrl.split(",")[1] || "";
    }

    return {
      fileBase64: b64,
      fileName: (file.name || "image").replace(/\.[^.]+$/, "") + ".jpg",
      mimeType: "image/jpeg",
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
