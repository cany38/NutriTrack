/**
 * Shrinks a meal photo before it is analyzed and stored.
 *
 * A phone camera writes 3 to 12 MB per shot, above the 8 MB request limit and
 * far more than Gemini needs to tell rice from pasta. Scaling the longest edge
 * to 1600 px and re-encoding as JPEG keeps a few hundred kilobytes, which also
 * keeps IndexedDB and the sync payload small.
 */

export const MAX_PHOTO_EDGE = 1600;
export const PHOTO_QUALITY = 0.85;
export const MAX_SOURCE_BYTES = 40 * 1024 * 1024;

export interface PreparedPhoto {
  dataUrl: string;
  base64: string;
  mime: string;
}

export function scaledSize(width: number, height: number, maxEdge = MAX_PHOTO_EDGE): { width: number; height: number } {
  const longest = Math.max(width, height);
  if (longest <= maxEdge || longest === 0) return { width, height };
  const scale = maxEdge / longest;
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

function readAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error("read failed"));
    reader.readAsDataURL(blob);
  });
}

function split(dataUrl: string, fallbackMime: string): PreparedPhoto {
  const match = /^data:([^;,]+);base64,(.*)$/.exec(dataUrl);
  return { dataUrl, base64: match?.[2] ?? "", mime: match?.[1] ?? fallbackMime };
}

export async function prepareMealPhoto(file: Blob): Promise<PreparedPhoto> {
  if (typeof createImageBitmap !== "function" || typeof document === "undefined") {
    return split(await readAsDataUrl(file), file.type);
  }
  const bitmap = await createImageBitmap(file);
  try {
    const { width, height } = scaledSize(bitmap.width, bitmap.height);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) return split(await readAsDataUrl(file), file.type);
    // JPEG has no transparency; a white plate edge reads better than black.
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, width, height);
    context.drawImage(bitmap, 0, 0, width, height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", PHOTO_QUALITY));
    if (!blob) return split(await readAsDataUrl(file), file.type);
    return split(await readAsDataUrl(blob), "image/jpeg");
  } finally {
    bitmap.close();
  }
}
