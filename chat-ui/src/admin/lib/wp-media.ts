import { wpFetch } from "./api";

// The admin SPA runs inside wp-admin, where class-ar-admin-ui.php enqueues the
// media library (wp_enqueue_media). The picker below is the same frame the
// post editor opens, so uploads land in the site's media library and the URL
// we store is a normal attachment URL. The REST fallback covers the case where
// wp.media failed to load (or the standalone dev harness).

type MediaSize = { url?: string; width?: number; height?: number };
type MediaAttachment = { url?: string; mime?: string; width?: number; height?: number; sizes?: Record<string, MediaSize> };
type MediaSelection = { first(): { toJSON(): MediaAttachment } };
type MediaFrame = {
  on(event: string, callback: () => void): void;
  open(): void;
  state(): { get(key: "selection"): MediaSelection };
};
type WpMedia = (options: Record<string, unknown>) => MediaFrame;

function mediaApi(): WpMedia | null {
  const wp = (window as Window & { wp?: { media?: unknown } }).wp;
  return typeof wp?.media === "function" ? (wp.media as WpMedia) : null;
}

export function hasMediaLibrary(): boolean {
  return mediaApi() !== null;
}

/**
 * The attachment's URL at the smallest size WordPress made that still covers
 * WIDGET_IMAGE_MAX_SIDE, with the original's proportions (so a square crop
 * such as `thumbnail` never cuts a logo). The original when there is none.
 */
export function widgetSizedUrl(attachment: MediaAttachment): string | null {
  const original = typeof attachment.url === "string" && attachment.url ? attachment.url : null;
  const { width, height } = attachment;
  if (!original || !width || !height || !attachment.sizes) return original;
  // WordPress's smaller copies of a GIF are single frames: keep the animation.
  if (attachment.mime === "image/gif" || /\.gif$/i.test(original)) return original;
  const ratio = width / height;
  let best: { url: string; side: number } | null = null;
  for (const size of Object.values(attachment.sizes)) {
    if (!size?.url || !size.width || !size.height) continue;
    if (Math.abs(size.width / size.height - ratio) > ratio * 0.02) continue;
    const side = Math.max(size.width, size.height);
    if (side < WIDGET_IMAGE_MAX_SIDE) continue;
    if (!best || side < best.side) best = { url: size.url, side };
  }
  return best?.url ?? original;
}

/**
 * Opens the WordPress media library restricted to images. Resolves with the
 * chosen attachment URL, or null when the frame is dismissed. Returns null
 * synchronously when the library is not loaded so the caller can fall back.
 */
export function pickImageFromLibrary(labels: { title: string; button: string }): Promise<string | null> | null {
  const media = mediaApi();
  if (!media) return null;
  return new Promise((resolve) => {
    let settled = false;
    const done = (url: string | null) => {
      if (settled) return;
      settled = true;
      resolve(url);
    };
    const frame = media({
      title: labels.title,
      button: { text: labels.button },
      library: { type: "image" },
      multiple: false,
    });
    frame.on("select", () => {
      const attachment = frame.state().get("selection").first().toJSON();
      done(widgetSizedUrl(attachment));
    });
    // The toolbar closes the frame and only then triggers "select", both in
    // the same tick, so a dismissal is settled one macrotask later: a real
    // selection lands first and wins, an Escape or backdrop click resolves null.
    frame.on("close", () => {
      setTimeout(() => done(null), 0);
    });
    frame.open();
  });
}

const IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);

export function isImageFile(file: File): boolean {
  return IMAGE_TYPES.has(file.type);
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
