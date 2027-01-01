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
 * The blank-canvas guard still protects against dead decodes, but it
 * now only runs when the device's pixel readback is trustworthy: a
 * broken readback used to false-positive here and silently ship the
 * photo with NO watermark at all ("the trademark is no more").
 */
export async function watermarkImage(
  file: File,
  sellerName = "",
): Promise<Blob> {
  const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  const canvas = document.createElement("canvas");
  canvas.width = bmp.width;
  canvas.height = bmp.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas unavailable.");

  ctx.drawImage(bmp, 0, 0);
  bmp.close();

  // Some devices decode to a canvas with the right size but no pixels
  // (fully transparent). Rather than watermarking and shipping a blank
  // picture, send the original file through untouched — but only when
  // the check itself can be trusted (see readbackHealthy below).
  if (readbackHealthy() && canvasIsBlank(ctx, canvas.width, canvas.height)) {
    return file;
  }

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
 * True when getImageData returns what was actually drawn. On some
 * devices readback hands back all-transparent pixels for a perfectly
 * good canvas — canvasIsBlank would then false-positive and skip the
 * watermark. A tiny probe canvas with known pixels distinguishes the
 * two cases; when readback is broken we skip the blank check and
 * watermark anyway (a missing watermark is the bug we're fixing).
 */
function readbackHealthy(): boolean {
  try {
    const c = document.createElement("canvas");
    c.width = 2;
    c.height = 2;
    const x = c.getContext("2d");
    if (!x) return false;
    x.fillStyle = "#ff0000";
    x.fillRect(0, 0, 2, 2);
    const d = x.getImageData(0, 0, 1, 1).data;
    return d[0] === 255 && d[1] === 0 && d[2] === 0 && d[3] === 255;
  } catch {
    return false;
  }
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
