/**
 * Crisp integer-snapped pixel-art drawing utilities and Bayer 4x4 ordered dithering.
 * Guarantees ZERO anti-aliased subpixel mushiness.
 */

export const BAYER_4X4: readonly (readonly number[])[] = [
  [0 / 16, 8 / 16, 2 / 16, 10 / 16],
  [12 / 16, 4 / 16, 14 / 16, 6 / 16],
  [3 / 16, 11 / 16, 1 / 16, 9 / 16],
  [15 / 16, 7 / 16, 13 / 16, 5 / 16],
];

export function px(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  color: string,
  w = 1,
  h = 1,
): void {
  ctx.fillStyle = color;
  ctx.fillRect(Math.floor(x), Math.floor(y), Math.floor(w), Math.floor(h));
}

export function pLine(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  color: string,
  thickness = 1,
): void {
  let ix0 = Math.round(x0);
  let iy0 = Math.round(y0);
  const ix1 = Math.round(x1);
  const iy1 = Math.round(y1);
  const dx = Math.abs(ix1 - ix0);
  const dy = Math.abs(iy1 - iy0);
  const sx = ix0 < ix1 ? 1 : -1;
  const sy = iy0 < iy1 ? 1 : -1;
  let err = dx - dy;

  ctx.fillStyle = color;
  while (true) {
    ctx.fillRect(ix0, iy0, thickness, thickness);
    if (ix0 === ix1 && iy0 === iy1) break;
    const e2 = 2 * err;
    if (e2 > -dy) {
      err -= dy;
      ix0 += sx;
    }
    if (e2 < dx) {
      err += dx;
      iy0 += sy;
    }
  }
}

export function pEllipse(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  color: string,
): void {
  const icx = Math.round(cx);
  const icy = Math.round(cy);
  const irx = Math.max(1, Math.round(rx));
  const iry = Math.max(1, Math.round(ry));
  ctx.fillStyle = color;
  for (let dy = -iry; dy <= iry; dy++) {
    const ny = dy / iry;
    const span = Math.floor(irx * Math.sqrt(Math.max(0, 1 - ny * ny)));
    ctx.fillRect(icx - span, icy + dy, span * 2 + 1, 1);
  }
}

/**
 * Draws a Bayer 4x4 ordered-dithered horizontal gradient band between two colors.
 */
export function ditherVerticalBand(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  topColor: string,
  bottomColor: string,
): void {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iw = Math.ceil(w);
  const ih = Math.ceil(h);
  ctx.fillStyle = topColor;
  ctx.fillRect(ix, iy, iw, ih);
  ctx.fillStyle = bottomColor;
  for (let row = 0; row < ih; row++) {
    const t = row / Math.max(1, ih - 1);
    const bRow = BAYER_4X4[(iy + row) & 3]!;
    for (let col = 0; col < iw; col++) {
      if (t > bRow[(ix + col) & 3]!) {
        ctx.fillRect(ix + col, iy + row, 1, 1);
      }
    }
  }
}

/**
 * Draws a crisp 1px gothic ink outline around non-transparent pixels in an offscreen sprite canvas.
 */
let outlineScratchBuf = new Uint8ClampedArray(0);

export function applyInkOutline(
  canvas: HTMLCanvasElement,
  outlineRgba: [number, number, number, number] = [11, 8, 9, 255],
  regionW?: number,
  regionH?: number,
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = Math.min(canvas.width, regionW ?? canvas.width);
  const h = Math.min(canvas.height, regionH ?? canvas.height);
  const img = ctx.getImageData(0, 0, w, h);
  const src = img.data;
  if (outlineScratchBuf.length < src.length) {
    outlineScratchBuf = new Uint8ClampedArray(src.length);
  }
  outlineScratchBuf.set(src);

  const idx = (x: number, y: number) => (y * w + x) * 4;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = idx(x, y);
      if (src[i + 3]! > 20) continue;
      if (
        src[idx(x - 1, y) + 3]! > 20 ||
        src[idx(x + 1, y) + 3]! > 20 ||
        src[idx(x, y - 1) + 3]! > 20 ||
        src[idx(x, y + 1) + 3]! > 20
      ) {
        outlineScratchBuf[i] = outlineRgba[0];
        outlineScratchBuf[i + 1] = outlineRgba[1];
        outlineScratchBuf[i + 2] = outlineRgba[2];
        outlineScratchBuf[i + 3] = outlineRgba[3];
      }
    }
  }
  src.set(outlineScratchBuf.subarray(0, src.length));
  ctx.putImageData(img, 0, 0);
}
