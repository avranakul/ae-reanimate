// Render a scene.json without After Effects: PNG frames + an mp4, to compare with the reference before building.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { emptyOfFrames, encode, folder, frameName, framesIn, full, HERE, options, save, seconds, toNumber } from "./kit.ts";
import { loadRuled } from "./rules.ts";
import { launchBrowser } from "./browser.ts";

const HELP = `
preview.ts: draw the scene the way After Effects will be told to build it.

  bun preview.ts --scene <scene.json> --out <dir> [--fps N] [--start T] [--end T] [--width W] [--no-video]
                 [--rules <rules.json | preset>]   default: rules.json beside the scene

Writes <dir>/frames and <dir>/preview.mp4. Use the --fps and --width of the video's frames, then run match.ts.
Not shown: motion blur, 3D perspective, raw effects and raw expressions (each prints a note).
`;
const a = options(HELP, "scene", "out");
let c; try { c = loadRuled(full(a.scene), a.rules); } catch (e: any) { console.error(e.message); process.exit(1); }
for (const w of c.warnings) console.error("note:", w);
const main = c.comps.find((x) => x.name === c.main), fps = toNumber(a.fps, main.fps), start = seconds(a.start), end = Math.min(seconds(a.end, main.duration), main.duration);
const out = folder(full(a.out)), frames = emptyOfFrames(join(out, "frames")), size = a.width ? { width: toNumber(a.width, main.width) } : {};
for (const s of c.assets) {
  if (!existsSync(s.src)) { console.error(`asset "${s.id}" not found: ${s.src}`); process.exit(1); }
  if (s.kind === "video") { s.dir = emptyOfFrames(join(out, `asset-${s.id.replace(/\W/g, "_")}`)); encode("-i", s.src, "-vf", `fps=${main.fps}`, join(s.dir, "%05d.png")); s.frames = framesIn(s.dir).length; }
}
const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch(req) {
  const p = new URL(req.url).pathname.split("/").map(decodeURIComponent);
  if (p[1] === "a") return new Response(Bun.file(c.assets.find((s) => s.id === p[2]).src));
  if (p[1] === "v") return new Response(Bun.file(join(c.assets.find((s) => s.id === p[2]).dir, frameName(Number(p[3]) - 1))));
  if (p[1] === "f") return new Response(Bun.file(c.comps.find((x) => x.name === p[3]).layers.find((l: any) => l.id === p[2]).text.fontFile));
  return new Response("<!doctype html><meta charset=utf-8><body>", { headers: { "content-type": "text/html" } });
} });
const browser = await launchBrowser();
try {
  const page = await browser.newPage(); page.on("pageerror", (e) => console.error("preview error:", e.message));
  await page.goto(`http://127.0.0.1:${server.port}/`); await page.addScriptTag({ content: readFileSync(join(HERE, "inpage", "render.js"), "utf8") });
  const missing: string[] = await page.evaluate((s) => (window as any).initScene(s), { ...c, fps: main.fps } as any);
  for (const m of missing) console.error(`note: font "${m}" is not installed here, so the preview uses a fallback (add text.fontFile to load one)`);
  const n = Math.max(1, Math.round((end - start) * fps));
  for (let i = 0; i < n; i++) { const u: string = await page.evaluate((t) => (window as any).renderAt(t.at, t.width), { at: start + i / fps, ...size }); writeFileSync(join(frames, frameName(i)), Buffer.from(u.slice(22), "base64")); }
  save(join(out, "about.json"), { fps, frames: n, from: start, to: end });
  if (!a["no-video"]) encode("-framerate", fps, "-i", join(frames, "%05d.png"), "-vf", "crop=trunc(iw/2)*2:trunc(ih/2)*2", "-pix_fmt", "yuv420p", "-crf", 16, join(out, "preview.mp4"));
  console.log(`${n} frames at ${fps} fps -> ${frames}`);
} finally { await browser.close(); server.stop(true); }
process.exit(0);
