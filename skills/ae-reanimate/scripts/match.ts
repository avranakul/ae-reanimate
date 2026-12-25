// How close is the rebuild? Pixels that differ, when the motion starts and ends, and sheets to look at.
import path from "node:path";
import { PNG } from "pngjs";
import { emptyOfFrames, folder, framesIn, full, options, rateOf, save, toNumber } from "./kit.ts";
import { picture, sheet, shrink } from "./paint.ts";

const LIMIT = 40; // colour distance (0..765) that counts as different
const apart = (a: PNG, i: number, b: PNG, j: number) => Math.abs(a.data[i] - b.data[j]) + Math.abs(a.data[i + 1] - b.data[j + 1]) + Math.abs(a.data[i + 2] - b.data[j + 2]);

/** share of pixels that differ, forgiving edges that sit up to one pixel over, plus a picture of where */
export function difference(a: PNG, b: PNG): { share: number; map: PNG } {
  const { width: w, height: h } = a, map = new PNG({ width: w, height: h }); let wrong = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4; let bad = apart(a, i, b, i) > LIMIT;
    if (bad) { const find = (from: PNG, to: PNG) => { for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const u = x + dx, v = y + dy; if (u >= 0 && v >= 0 && u < w && v < h && apart(from, i, to, (v * w + u) * 4) <= LIMIT) return true; } return false; }; bad = !(find(a, b) && find(b, a)); }
    if (bad) wrong++; const grey = (b.data[i] + b.data[i + 1] + b.data[i + 2]) / 9; map.data[i] = bad ? 255 : grey; map.data[i + 1] = bad ? 40 : grey; map.data[i + 2] = bad ? 90 : grey; map.data[i + 3] = 255;
  }
  return { share: wrong / (w * h), map };
}

/** first and last moment something moves: change between neighbouring frames, above the video's own noise */
export function movement(small: PNG[], fps: number) {
  const change = small.slice(1).map((p, n) => { let s = 0; for (let i = 0; i < p.data.length; i += 4) { const d = apart(p, i, small[n], i); if (d > 18) s += d; } return s / (p.data.length / 4); });
  const top = Math.max(0, ...change), live = change.map((c, n) => (c > top * 0.01 && c > 0.002 ? n : -1)).filter((n) => n >= 0);
  return { start: live.length ? live[0] / fps : 0, end: live.length ? (live[live.length - 1] + 1) / fps : 0, change };
}

export function match(ref: string[], got: string[], times: number[], out: string, every = 1, fps = 0) {
  const n = Math.min(ref.length, got.length); if (!n) throw new Error("there are no frames to compare");
  const shares: number[] = [], cells: { image: PNG; label: string }[] = [], small: PNG[][] = [[], []];
  for (let i = 0; i < n; i++) {
    const a = picture(ref[i]), b = picture(got[i]);
    if (a.width !== b.width || a.height !== b.height) throw new Error(`frame sizes differ: ${a.width}x${a.height} in the video, ${b.width}x${b.height} in the rebuild. Preview with --width ${a.width}`);
    const d = difference(a, b); shares.push(d.share); if (fps) { small[0].push(shrink(a, 240)); small[1].push(shrink(b, 240)); }
    if (i % every === 0) cells.push({ image: shrink(a, 420), label: `#${i + 1} ${times[i].toFixed(2)}s` }, { image: shrink(b, 420), label: "" }, { image: shrink(d.map, 420), label: `${(d.share * 100).toFixed(1)}%` });
  }
  folder(out); emptyOfFrames(out); const sheets: string[] = [];
  for (let p = 0; p * 24 < cells.length; p++) { const f = path.join(out, `match${p + 1}.png`); sheet(f, cells.slice(p * 24, (p + 1) * 24), 3); sheets.push(f); }
  const mean = shares.reduce((s, v) => s + v, 0) / n, worst = shares.map((v, i) => [v, i]).sort((p, q) => q[0] - p[0]).slice(0, 5).map(([v, i]) => ({ frame: i + 1, time: times[i], percent: +(v * 100).toFixed(2) }));
  const timing = fps ? { video: movement(small[0], fps), rebuild: movement(small[1], fps) } : null;
  const result = { frames: n, percent: +(mean * 100).toFixed(3), worst, timing, sheets }; save(path.join(out, "match.json"), result); return result;
}

if (import.meta.main) {
  const o = options(`
match.ts: compare the rebuild with the video, frame by frame

  bun match.ts --ref ref/frames --got preview/frames --out match [--every 3]

Writes match.json and sheets with three columns: video, rebuild, and what differs (pink).
`, "ref", "got", "out");
  const ref = framesIn(full(o.ref)), got = framesIn(full(o.got)), fps = rateOf(full(o.ref)), other = rateOf(full(o.got), fps);
  if (fps !== other) { console.error(`the video frames are ${fps} fps and the rebuild ${other}: preview with --fps ${fps}`); process.exit(1); }
  if (Math.abs(ref.length - got.length) > 1) console.error(`note: ${ref.length} video frames, ${got.length} rebuilt frames`);
  const r = match(ref, got, ref.map((_, i) => i / fps), full(o.out), toNumber(o.every, 3), fps), t = r.timing!, late = (k: "start" | "end") => { const f = Math.round((t.rebuild[k] - t.video[k]) * fps); return `${t.video[k].toFixed(2)}s, rebuild ${t.rebuild[k].toFixed(2)}s (${f ? Math.abs(f) + " frame" + (Math.abs(f) > 1 ? "s " : " ") + (f > 0 ? "late" : "early") : "same frame"})`; };
  console.log(`different pixels: ${r.percent}% on average, over ${r.frames} frames\nlargest: ${r.worst.map((w) => `${w.percent}% at ${w.time.toFixed(2)}s`).join(", ")}\nmotion starts: video ${late("start")}\nmotion ends:   video ${late("end")}\n${r.sheets.join("\n")}`);
}
