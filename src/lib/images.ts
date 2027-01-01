// Browser-only image helpers: perceptual hashing (duplicate detection) and
// watermarking. Only ever imported from client components ("use client").

/**
 * Perceptual dHash of an image: 64 bits describing whether each pixel is
 * brighter than its right neighbour. Same picture → same hash, even after
 * re-compression or resizing. Dimensions are prepended so different crops of
 * similar scenes don't collide.
 */
export async function imageHash(file: File): Promise<string> {
  const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  const W = 9;
  const H = 8;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("Canvas unavailable.");
  ctx.drawImage(bmp, 0, 0, W, H);
  // A blank decode (broken GPU/decoder path) would fingerprint every
  // same-sized photo identically — return "no hash" instead.
  if (canvasIsBlank(ctx, W, H)) {
    bmp.close();
    return "";
  }
  const { data } = ctx.getImageData(0, 0, W, H);

  const gray: number[] = [];
  for (let i = 0; i < W * H; i++) {
    const o = i * 4;
    gray.push(0.299 * data[o] + 0.587 * data[o + 1] + 0.114 * data[o + 2]);
  }

  let bits = "";
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W - 1; x++) {
      bits += gray[y * W + x] > gray[y * W + x + 1] ? "1" : "0";
    }
  }

  const dims = `${bmp.width}x${bmp.height}`;
  bmp.close();
  return `${dims}:${bits}`;
}

/**
 * Jiji-style centre badge (Tony, 1 Jan): ONE mark, dead centre —
 * "Posted on Tonlists" with the seller's name under it, white with a
 * dark outline so it reads on light and dark photos alike. Returns a
 * JPEG blob (EXIF orientation respected).
 *
 * The photo is decoded through two different paths before giving up.
 * Some devices hand back an ImageBitmap that rasterises to nothing (or
 * a zero-sized one), which made the blank-canvas guard reject every
 * upload and ship it unmarked — "the trademark is no more". A plain
 * <img> is a different decoder, so the badge still lands there. Only
 * when neither path yields a real picture does the original file go
 * through untouched: a photo with no watermark beats a blank one.
 */
export async function watermarkImage(
  file: File,
  sellerName = "",
): Promise<Blob> {
  const painted = await paintPhoto(file);
  if (!painted) return file;
  const { canvas, ctx } = painted;

  const { width: w, height: h } = canvas;
  const name = sellerName.trim().slice(0, 40);
  const lines = name ? ["Posted on Tonlists", name] : ["Posted on Tonlists"];

  let fontSize = Math.max(16, Math.round(Math.min(w, h) / 12));

  ctx.save();
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";

  // Shrink until the longest line fits ~85% of the photo (long names,
  // small photos); the loop's last pass also sets the font we draw with.
  for (;;) {
    ctx.font = `bold ${fontSize}px system-ui, sans-serif`;
    const widest = Math.max(...lines.map((l) => ctx.measureText(l).width));
    if (widest <= w * 0.85 || fontSize <= 10) break;
    fontSize = Math.round(fontSize * 0.92);
  }

  ctx.lineWidth = Math.max(2, fontSize / 8);
  ctx.strokeStyle = "rgba(0,0,0,0.55)";
  ctx.fillStyle = "rgba(255,255,255,0.80)";

  const lineHeight = fontSize * 1.3;
  const blockTop = h / 2 - ((lines.length - 1) * lineHeight) / 2;
  lines.forEach((line, i) => {
    const y = blockTop + i * lineHeight;
    ctx.strokeText(line, w / 2, y);
    ctx.fillText(line, w / 2, y);
  });
  ctx.restore();

  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/jpeg", 0.85),
  );
  if (!blob) throw new Error("Could not process this photo.");
  return blob;
}

/**
 * Decode `file` onto a canvas that is known to hold real pixels, trying
 * the ImageBitmap decoder first and a plain <img> element second. The
 * two use entirely different code paths, so a device whose ImageBitmap
 * rasterises to nothing (or hands back a zero-sized bitmap) still gets
 * a badge from the second attempt.
 *
 * Returns null only when every decoder failed — the caller then sends
 * the original photo through unmarked rather than a blank canvas.
 */
async function paintPhoto(
  file: File,
): Promise<{ canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null> {
  // Fast path: ImageBitmap, honouring EXIF via imageOrientation.
  try {
    const bmp = await createImageBitmap(file, {
      imageOrientation: "from-image",
    });
    try {
      const painted = rasterise(bmp, bmp.width, bmp.height);
      if (painted) return painted;
    } finally {
      bmp.close();
    }
  } catch {
    // Fall through to the <img> decoder below.
  }

  // Second path: a plain <img>. Different decoder entirely, and browsers
  // apply EXIF orientation when it is drawn to a canvas.
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = "async";
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("Photo could not be decoded."));
      img.src = url;
    });
    return rasterise(img, img.naturalWidth, img.naturalHeight);
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Draw `src` onto a fresh canvas and prove the pixels actually landed.
 *
 * The proof is a known-colour probe painted first and then covered by
 * the photo: if it reads back red, getImageData works on a canvas of
 * THIS size — a 2×2 probe said nothing about a full-size one, which is
 * how the guard used to false-positive and skip the watermark — and a
 * canvas still flat after the photo lands is a dead decode. When the
 * probe cannot be read back the blank check is skipped, because on such
 * a device trusting the rasteriser is the only way a badge ever draws.
 *
 * willReadFrequently matches imageHash: these canvases are read, so
 * they should not be GPU-backed.
 */
function rasterise(
  src: CanvasImageSource,
  w: number,
  h: number,
): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null {
  if (!(w > 0) || !(h > 0)) return null;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;

  let readable = false;
  try {
    ctx.fillStyle = "#ff0000";
    ctx.fillRect(0, 0, w, h);
    const probe = ctx.getImageData(0, 0, 1, 1).data;
    readable =
      probe[0] === 255 && probe[1] === 0 && probe[2] === 0 && probe[3] === 255;
  } catch {
    readable = false;
  }

  ctx.drawImage(src, 0, 0);

  if (readable && canvasIsBlank(ctx, w, h)) return null;
  return { canvas, ctx };
}

/**
 * Low-data mode (0026): re-encode a watermarked photo as WebP at a
 * capped size — a phone JPEG shrinks ~80%, which matters on Nigerian
 * mobile data. Browsers that can't encode WebP (or fail) just get the
 * input blob back and the upload proceeds as JPEG.
 */
export async function toWebp(
  jpeg: Blob,
  maxSide = 1600,
  quality = 0.8,
): Promise<{ blob: Blob; ext: "webp" | "jpg" | "png" }> {
  const fallback = { blob: jpeg, ext: blobExt(jpeg) };
  try {
    const bmp = await createImageBitmap(jpeg);
    const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bmp.width * scale));
    canvas.height = Math.max(1, Math.round(bmp.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) return fallback;
    ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    bmp.close();
    // The decode can silently produce no pixels on some devices — keep
    // the input rather than compressing a blank canvas to WebP.
    if (canvasIsBlank(ctx, canvas.width, canvas.height)) return fallback;
    const out = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/webp", quality),
    );
    if (!out || out.type !== "image/webp") return fallback;
    return { blob: out, ext: "webp" };
  } catch {
    return fallback;
  }
}

/** Extension matching a blob's declared type (upload fallback paths). */
function blobExt(b: Blob): "webp" | "jpg" | "png" {
  if (b.type === "image/png") return "png";
  if (b.type === "image/webp") return "webp";
  return "jpg";
}

/**
 * True when a canvas draw produced nothing usable. Some devices (a
 * broken GPU/decoder path) hand back a canvas with the correct
 * dimensions but every pixel untouched: a real photo always differs
 * somewhere across a spread of samples, an unpainted canvas never does.
 * A false positive is harmless — the caller falls back to the source
 * bytes, which are still a real picture.
 */
function canvasIsBlank(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
): boolean {
  if (w < 1 || h < 1) return true;
  const xs = [0, w >> 2, w >> 1, w - (w >> 2), w - 1];
  const ys = [0, h >> 2, h >> 1, h - (h >> 2), h - 1];
  let ref: number[] | null = null;
  for (const y of ys) {
    for (const x of xs) {
      const { data } = ctx.getImageData(x, y, 1, 1);
      const px = [data[0], data[1], data[2], data[3]];
      if (ref === null) {
        ref = px;
      } else {
        for (let i = 0; i < 4; i++) {
          if (Math.abs(px[i] - ref[i]) > 4) return false;
        }
      }
    }
  }
  return true;
}
