// Puts frames on one labelled sheet, without a browser.
import { readFileSync, writeFileSync } from "node:fs";
import { PNG } from "pngjs";

export const picture = (file: string): PNG => PNG.sync.read(readFileSync(file));
/** 3 x 5 pixel letters, one number per row */
const GLYPH: Record<string, number[]> = { "0": [7, 5, 5, 5, 7], "1": [2, 6, 2, 2, 7], "2": [7, 1, 7, 4, 7], "3": [7, 1, 3, 1, 7], "4": [5, 5, 7, 1, 1], "5": [7, 4, 7, 1, 7], "6": [7, 4, 7, 5, 7], "7": [7, 1, 2, 2, 2], "8": [7, 5, 7, 5, 7], "9": [7, 5, 7, 1, 7], ".": [0, 0, 0, 0, 2], "%": [5, 1, 2, 4, 5], "#": [5, 7, 5, 7, 5], s: [0, 3, 6, 3, 6] };
function write(to: PNG, text: string, x0: number, y0: number, scale = 2) {
  [...text].forEach((ch, n) => (GLYPH[ch] ?? []).forEach((row, r) => { for (let c = 0; c < 3; c++) if (row & (4 >> c)) for (let i = 0; i < scale * scale; i++) { const x = x0 + (n * 4 + c) * scale + (i % scale), y = y0 + r * scale + Math.floor(i / scale), p = (y * to.width + x) * 4; if (x < to.width && y < to.height) to.data.fill(215, p, p + 3); } }));
}
/** smaller copy, every pixel the average of the ones it covers */
export function shrink(src: PNG, width: number): PNG {
  const k = src.width / Math.min(width, src.width), out = new PNG({ width: Math.round(src.width / k), height: Math.max(1, Math.round(src.height / k)) });
  for (let y = 0; y < out.height; y++) for (let x = 0; x < out.width; x++) {
    const sum = [0, 0, 0]; let n = 0;
    for (let v = Math.floor(y * k); v < Math.min(src.height, Math.max(Math.floor(y * k) + 1, (y + 1) * k)); v++) for (let u = Math.floor(x * k); u < Math.min(src.width, Math.max(Math.floor(x * k) + 1, (x + 1) * k)); u++) { const p = (v * src.width + u) * 4; sum[0] += src.data[p]; sum[1] += src.data[p + 1]; sum[2] += src.data[p + 2]; n++; }
    const q = (y * out.width + x) * 4; for (let i = 0; i < 3; i++) out.data[q + i] = sum[i] / n; out.data[q + 3] = 255;
  }
  return out;
}
/** cells left to right, top to bottom; a labelled strip above each */
export function sheet(file: string, cells: { image: PNG; label: string }[], columns: number) {
  const gap = 6, strip = 16, w = Math.max(...cells.map((c) => c.image.width)), h = Math.max(...cells.map((c) => c.image.height)), rows = Math.ceil(cells.length / columns);
  const out = new PNG({ width: columns * (w + gap) + gap, height: rows * (h + strip + gap) + gap }); for (let i = 0; i < out.data.length; i += 4) out.data.writeUInt32BE(0x1e1e22ff, i);
  cells.forEach(({ image, label }, n) => { const x = gap + (n % columns) * (w + gap), y = gap + Math.floor(n / columns) * (h + strip + gap); write(out, label, x, y + 2); PNG.bitblt(image, out, 0, 0, image.width, image.height, x, y + strip); });
  writeFileSync(file, PNG.sync.write(out));
}
