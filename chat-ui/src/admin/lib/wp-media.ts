import { wpFetch } from "./api";

// Widget images (avatar, launcher icon) and operator profile photos are uploaded to the site's media
// library over the core REST API, so the URL stored is a normal attachment URL.

const IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);

export function isImageFile(file: File): boolean {
  return IMAGE_TYPES.has(file.type);
}

/** Whether the browser can show the address as an image. One that never answers counts as no. */
export function imageLoads(url: string, timeoutMs = 10_000): Promise<boolean> {
  return new Promise((resolve) => {
    const probe = new Image();
    const timer = window.setTimeout(() => resolve(false), timeoutMs);
    const settle = (loads: boolean) => { window.clearTimeout(timer); resolve(loads); };
    probe.onload = () => settle(true);
    probe.onerror = () => settle(false);
    probe.src = url;
  });
}

function safeFilename(name: string): string {
  const cleaned = name.replace(/[^A-Za-z0-9._-]+/g, "_").replace(/^[._-]+/, "");
  return cleaned || "image";
}

/**
 * Longest side kept for an uploaded avatar, logo or launcher image. The
 * widget draws them at 40-64 px; 512 covers a 2x screen with room to spare.
 * A 4 MB phone photo used to go to every visitor of the site at full size.
 */
export const WIDGET_IMAGE_MAX_SIDE = 512;

/** Types redrawn smaller (a GIF may be animated: it is kept as it is). */
const RESIZABLE = new Set(["image/png", "image/jpeg", "image/webp"]);

/**
 * The image scaled down to WIDGET_IMAGE_MAX_SIDE on its longest side, in its
 * own format (PNG and WebP keep their transparency). The original when it is
 * already small enough, when the browser cannot redraw it, or when the
 * redrawn file would not be smaller.
 */
export async function downscaleImage(file: File, maxSide = WIDGET_IMAGE_MAX_SIDE): Promise<File> {
  if (!RESIZABLE.has(file.type) || typeof createImageBitmap !== "function" || typeof document === "undefined") return file;
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return file;
  }
  try {
    const scale = maxSide / Math.max(bitmap.width, bitmap.height);
    if (!(scale < 1)) return file;
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) return file;
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => {
      try {
        canvas.toBlob(resolve, file.type, 0.9);
      } catch {
        resolve(null);
      }
    });
    // A browser that cannot encode the type hands back PNG: keep the original then.
    if (!blob || blob.type !== file.type || blob.size >= file.size) return file;
    return new File([blob], file.name, { type: file.type, lastModified: file.lastModified });
  } finally {
    bitmap.close?.();
  }
}

/** Uploads one image to the media library over the core REST API, scaled down for the widget. */
export async function uploadImageFile(file: File): Promise<string> {
  const upload = await downscaleImage(file);
  const { data } = await wpFetch<{ source_url?: string }>("/wp/v2/media", {
    method: "POST",
    body: upload,
    headers: {
      "Content-Type": upload.type,
      // WordPress reads the name verbatim (no percent decoding), so keep it ASCII.
      "Content-Disposition": `attachment; filename="${safeFilename(file.name)}"`,
    },
  });
  if (typeof data.source_url !== "string" || !data.source_url) throw new Error("The upload didn't work.");
  return data.source_url;
}
