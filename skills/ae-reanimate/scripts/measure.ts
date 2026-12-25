// Measure where one element is on every frame of a video: position, size, angle, opacity, colour -> track.json
import { existsSync } from "node:fs";
import { box, framesIn, full, load, options, rateOf, save, toNumber } from "./kit.ts";
import { picture as read } from "./paint.ts";

const HELP = `
measure.ts: follow one element through extracted frames.

  bun measure.ts --frames <dir> --out <track.json> --name <element> [options]

  --region x,y,w,h   only look here. Choose an area the element stays inside and nothing else crosses
  --key "#RRGGBB"    the element's own colour: best for flat-coloured shapes and text, also gives opacity
  --bg "#RRGGBB"     background colour; everything that differs is the element (default: the region's corner)
  --bg-frame N       use frame N (1-based, element absent) as the background, for pictures and gradients
  --tol N            how different a pixel must be, 0..255, default 24
  --from N --to N    first and last frame to measure

Adds the element to <track.json> (existing elements are kept). Per frame: x y w h cx cy (px in the frame),
angle (degrees, elongated elements only), opacity (0..1, relative to its strongest frame), color.
Then run fit.ts on it. Frames where the element is not visible are left out.
`;
const a = options(HELP, "frames", "out", "name");
const dir = full(a.frames), files = framesIn(dir), fps = toNumber(a.fps, rateOf(dir)); if (!files.length) throw new Error("there are no frames in that folder");
const hex = (s: any) => { const m = String(s).replace("#", "").match(/^[0-9a-f]{6}$/i); if (!m) throw new Error(`bad colour ${s}, use #RRGGBB`); return [0, 2, 4].map((i) => parseInt(m[0].slice(i, i + 2), 16)); };
const first = read(files[0]);
const area = box(a.region), R = area ? { x: area.x, y: area.y, width: area.w, height: area.h } : { x: 0, y: 0, width: first.width, height: first.height };
if (R.x < 0 || R.y < 0 || R.x + R.width > first.width || R.y + R.height > first.height) throw new Error(`region is outside the ${first.width}x${first.height} frame`);
const tol = toNumber(a.tol, 24), key = a.key ? hex(a.key) : null, bgPic = a["bg-frame"] ? read(files[toNumber(a["bg-frame"], 1) - 1]) : null;
const corner = (R.y * first.width + R.x) * 4, bg = a.bg ? hex(a.bg) : [first.data[corner], first.data[corner + 1], first.data[corner + 2]];
const from = toNumber(a.from, 1), to = Math.min(toNumber(a.to, files.length), files.length);
const rows: any[] = [];
for (let n = from; n <= to; n++) {
  const img = read(files[n - 1]), W = img.width, m = new Float32Array(R.width * R.height); let peak = 0; const hist = new Uint32Array(1025);
  for (let y = 0; y < R.height; y++) for (let x = 0; x < R.width; x++) {
    const i = ((y + R.y) * W + x + R.x) * 4, B = bgPic ? [bgPic.data[i], bgPic.data[i + 1], bgPic.data[i + 2]] : bg; const d = [img.data[i] - B[0], img.data[i + 1] - B[1], img.data[i + 2] - B[2]];
    let v = 0; const mag = Math.hypot(d[0], d[1], d[2]);
    if (mag >= tol / 2) {
      if (key) { // how far along the line background -> key colour this pixel is; other colours are rejected
        const k = [key[0] - B[0], key[1] - B[1], key[2] - B[2]], kk = k[0] ** 2 + k[1] ** 2 + k[2] ** 2, p = kk ? (d[0] * k[0] + d[1] * k[1] + d[2] * k[2]) / kk : 0;
        const off = Math.hypot(d[0] - p * k[0], d[1] - p * k[1], d[2] - p * k[2]); if (p > 0 && off < Math.max(9, 0.22 * mag)) v = Math.min(1, p);
      } else v = Math.min(1, mag / 441);
    }
    m[y * R.width + x] = v; if (v) hist[Math.round(v * 1024)]++;
  }
  let count = 0; for (let b = 1024; b > 0; b--) { count += hist[b]; if (count >= 8) { peak = b / 1024; break; } } // strongest level held by at least a few pixels
  if (peak * (key ? 255 : 441) < tol * (key ? 0.35 : 1)) continue;
  const col = new Float32Array(R.width), row = new Float32Array(R.height); let sw = 0, sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0; const c = [0, 0, 0]; let cw = 0;
  for (let y = 0; y < R.height; y++) for (let x = 0; x < R.width; x++) {
    const v = Math.min(1, m[y * R.width + x] / peak); if (v < 0.08) continue; if (v > col[x]) col[x] = v; if (v > row[y]) row[y] = v;
    sw += v; sx += v * x; sy += v * y; sxx += v * x * x; syy += v * y * y; sxy += v * x * y; if (v > 0.9) { const i = ((y + R.y) * W + x + R.x) * 4; cw++; for (let q = 0; q < 3; q++) c[q] += img.data[i + q]; }
  }
  if (sw < 3) continue;
  // sub-pixel edges: a half-covered edge column counts as half a pixel
  const edge = (p: Float32Array) => { let lo = 0; while (lo < p.length && p[lo] < 0.12) lo++; let hi = p.length - 1; while (hi > lo && p[hi] < 0.12) hi--; return [lo + (p[lo] < 0.95 ? 1 - p[lo] : 0), hi + (p[hi] < 0.95 ? p[hi] : 1)]; };
  const [x0, x1] = edge(col), [y0, y1] = edge(row), mx = sx / sw, my = sy / sw, vx = sxx / sw - mx * mx, vy = syy / sw - my * my, vxy = sxy / sw - mx * my, spread = Math.hypot(vx - vy, 2 * vxy) / (vx + vy || 1);
  rows.push({ t: ((n - 1) / fps) * 1000, x: R.x + x0, y: R.y + y0, w: x1 - x0, h: y1 - y0, cx: R.x + (x0 + x1) / 2, cy: R.y + (y0 + y1) / 2, mx: R.x + mx + 0.5, my: R.y + my + 0.5, angle: spread > 0.15 ? (Math.atan2(2 * vxy, vx - vy) * 90) / Math.PI : 0, opacity: peak, color: "#" + c.map((v) => Math.round(v / (cw || 1)).toString(16).padStart(2, "0")).join(""), touches: x0 <= 0 || y0 <= 0 || x1 >= R.width || y1 >= R.height });
}
if (!rows.length) { console.error("the element was not found: check --region, --key and --tol on one frame"); process.exit(1); }
if (!key) { const top = Math.max(...rows.map((r) => r.opacity)); for (const r of rows) r.opacity /= top; }
for (let i = 1; i < rows.length; i++) { while (rows[i].angle - rows[i - 1].angle > 90) rows[i].angle -= 180; while (rows[i].angle - rows[i - 1].angle < -90) rows[i].angle += 180; }
const outP = full(a.out), track = existsSync(outP) ? load(outP) : { kind: "measured", fps, samples: files.map((_, i) => ({ t: (i / fps) * 1000, els: {} })) };
const allTouch = rows.every((r) => r.touches);
for (const r of rows) { const s = track.samples.find((s: any) => Math.abs(s.t - r.t) < 1e-3); const { t, touches, ...e } = r; if (touches && !allTouch) e.cut = true; for (const k of Object.keys(e)) if (typeof e[k] === "number") e[k] = +e[k].toFixed(k === "opacity" ? 4 : 2); s.els[String(a.name)] = { ...e }; }
save(outP, track);
const L = rows[rows.length - 1], F = rows[0], s = (r: any) => `x ${r.x.toFixed(1)} y ${r.y.toFixed(1)} w ${r.w.toFixed(1)} h ${r.h.toFixed(1)} opacity ${r.opacity.toFixed(2)} ${r.color}`;
console.log(`${a.name}: seen on ${rows.length} of ${to - from + 1} frames\n  first ${(F.t / 1000).toFixed(3)}s  ${s(F)}\n  last  ${(L.t / 1000).toFixed(3)}s  ${s(L)}`);
const tch = rows.filter((r) => r.touches).length; if (tch) console.log(`  note: it touches the edge of the region on ${tch} frames, so its size there may be cut off (fit.ts skips those frames)`);
