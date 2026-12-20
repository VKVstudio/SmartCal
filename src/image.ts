const ALLOWED_EXT = [".jpg", ".jpeg", ".png", ".webp", ".heic", ".heif"];
const ALLOWED_MIME = ["image/jpeg", "image/jpg", "image/png", "image/webp", "image/heic", "image/heif"];

export const HEIC_UNSUPPORTED =
  "Этот браузер не умеет открыть HEIC/HEIF. Сохраните фото как JPEG или PNG и выберите его снова.";
export const BAD_IMAGE_TYPE = "Нужен снимок JPEG, PNG или WebP. HEIC подойдёт, только если браузер умеет его открыть.";

function extensionOf(name: string): string {
  const match = name.toLowerCase().match(/\.[a-z0-9]+$/);
  return match ? match[0] : "";
}

export function isHeicFile(file: File): boolean {
  const ext = extensionOf(file.name);
  const type = (file.type || "").toLowerCase();
  return type.includes("heic") || type.includes("heif") || ext === ".heic" || ext === ".heif";
}

export function validateImageFile(file: File): string | null {
  const ext = extensionOf(file.name);
  const type = (file.type || "").toLowerCase();
  if (type && !type.startsWith("image/") && !ALLOWED_MIME.includes(type)) return BAD_IMAGE_TYPE;
  if (type && ALLOWED_MIME.includes(type)) return null;
  if (ext && ALLOWED_EXT.includes(ext)) return null;
  if (!type && !ext) return null;
  if (type.startsWith("image/")) return null;
  return BAD_IMAGE_TYPE;
}

async function decodeBitmap(file: File): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(file, { imageOrientation: "from-image" } as ImageBitmapOptions);
  } catch {
    try {
      return await createImageBitmap(file);
    } catch {
      if (isHeicFile(file)) throw new Error(HEIC_UNSUPPORTED);
      throw new Error("Не получилось открыть фото. Попробуйте JPEG или PNG.");
    }
  }
}

async function decodeViaCanvas(file: File): Promise<{ width: number; height: number; draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void }> {
  const url = URL.createObjectURL(file);
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error(isHeicFile(file) ? HEIC_UNSUPPORTED : "decode"));
      img.src = url;
    });
    return {
      width: image.naturalWidth || image.width,
      height: image.naturalHeight || image.height,
      draw: (ctx, w, h) => ctx.drawImage(image, 0, 0, w, h),
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Resize photos to ~1152px max side to save mobile traffic and OpenRouter vision tokens. */
export async function compressImage(file: File, maxSide = 1152, quality = 0.8): Promise<Blob> {
  const invalid = validateImageFile(file);
  if (invalid) throw new Error(invalid);

  let width = 0;
  let height = 0;
  let draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void;

  try {
    const bitmap = await decodeBitmap(file);
    width = bitmap.width;
    height = bitmap.height;
    draw = (ctx, w, h) => {
      ctx.drawImage(bitmap, 0, 0, w, h);
      bitmap.close();
    };
  } catch (err) {
    if (err instanceof Error && err.message === HEIC_UNSUPPORTED) throw err;
    const fallback = await decodeViaCanvas(file);
    width = fallback.width;
    height = fallback.height;
    draw = fallback.draw;
  }

  const scale = Math.min(1, maxSide / Math.max(width, height, 1));
  const outW = Math.max(1, Math.round(width * scale));
  const outH = Math.max(1, Math.round(height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas");
  draw(ctx, outW, outH);

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
  if (!blob) throw new Error("Не получилось сжать фото");
  return blob;
}
