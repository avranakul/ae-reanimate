// The stills After Effects saved while building, next to the video.
import { readdirSync } from "node:fs";
import path from "node:path";
import { framesIn, full, options, rateOf, seconds, toNumber } from "./kit.ts";
import { match } from "./match.ts";

const o = options(`
verify-ae.ts: does the project After Effects built look like the video?

  bun verify-ae.ts --check "<project folder>/check" --frames ref/frames --out verify [--origin T]

  --frames   frames of the video (extract.ts) or of the preview (preview.ts)
  --origin   time in those frames where the comp starts, default 0
`, "check", "frames", "out");
const dir = full(o.frames), fps = toNumber(o.fps, rateOf(dir)), frames = framesIn(dir), pairs: { still: string; frame: string; t: number }[] = [];
for (const f of readdirSync(full(o.check)).sort()) { const ms = /^t_(\d+)\.png$/.exec(f)?.[1]; if (!ms) continue; const t = +ms / 1000, frame = frames[Math.round((t + seconds(o.origin)) * fps)]; if (frame) pairs.push({ still: path.join(full(o.check), f), frame, t }); }
if (!pairs.length) { console.error("no stills match these frames: is the check folder empty, or is --origin wrong?"); process.exit(1); }
const r = match(pairs.map((p) => p.frame), pairs.map((p) => p.still), pairs.map((p) => p.t), full(o.out));
console.log(`different pixels: ${r.percent}% on average, over ${r.frames} stills\nlargest: ${r.worst.map((w) => `${w.percent}% at ${w.time.toFixed(2)}s`).join(", ")}\n${r.sheets.join("\n")}`);
