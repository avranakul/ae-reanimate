// Small things every ae-reanimate tool needs.
import fs from "node:fs";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";

export const HERE = import.meta.dir;

/** Command line as an object. Prints the help text and stops when a needed option is absent. */
export function options(help: string, ...needed: string[]): Record<string, any> {
  const words = process.argv.slice(2), got: Record<string, any> = {};
  while (words.length) {
    const w = words.shift()!;
    if (w[0] !== "-" || w[1] !== "-") throw new Error(`unexpected "${w}": quote paths that contain spaces`);
    const [name, inline] = w.slice(2).split(/=(.*)/s);
    got[name] = inline ?? (words.length && !words[0].startsWith("--") ? words.shift() : true);
  }
  const absent = needed.filter((k) => got[k] === undefined || got[k] === true);
  if (got.help || absent.length) { console.log(help.trim()); if (!got.help) console.error(`\nmissing: ${absent.map((k) => "--" + k).join(", ")}`); process.exit(got.help ? 0 : 1); }
  return got;
}
export const toNumber = (v: any, otherwise: number) => (typeof v === "string" && v !== "" && !Number.isNaN(+v) ? +v : otherwise);
/** 12.5, "12.5s", "800ms", "1:05.2" or "1:02:03" as seconds */
export function seconds(v: any, otherwise = 0): number {
  if (typeof v !== "string") return otherwise;
  const total = /ms$/.test(v) ? parseFloat(v) / 1000 : v.replace(/s$/, "").split(":").reduce((sum, part) => sum * 60 + parseFloat(part), 0);
  if (Number.isNaN(total)) throw new Error(`"${v}" is not a time`); return total;
}
export type Box = { x: number; y: number; w: number; h: number };
export function box(v: any): Box | null {
  if (typeof v !== "string") return null;
  const n = v.split(/[ ,]+/).map(parseFloat); if (n.length !== 4 || n.includes(NaN) || n[2] <= 0 || n[3] <= 0) throw new Error(`"${v}" is not a box, write x,y,width,height`);
  return { x: n[0], y: n[1], w: n[2], h: n[3] };
}

export const full = (p: any) => path.resolve(String(p));
export const folder = (...p: string[]) => { const d = path.join(...p); fs.mkdirSync(d, { recursive: true }); return d; };
export const load = (p: string) => JSON.parse(fs.readFileSync(p, "utf8"));
export const save = (p: string, data: unknown) => fs.writeFileSync(p, JSON.stringify(data, null, 1));

/** frames are named by position: 00001.png is the first */
export const frameName = (index: number) => `${100001 + index}.png`.slice(1);
export const framesIn = (dir: string) => fs.readdirSync(dir).filter((f) => f.toLowerCase().endsWith(".png")).sort().map((f) => path.join(dir, f));
export function emptyOfFrames(dir: string) { for (const f of framesIn(folder(dir))) fs.unlinkSync(f); return dir; }
/** frame rate noted by the tool that made the frames */
export function rateOf(dir: string, otherwise = 30): number { for (const d of [dir, path.dirname(dir)]) { const p = path.join(d, "about.json"); if (fs.existsSync(p)) return load(p).fps; } return otherwise; }

let known = "";
export function ffmpegFile(): string {
  if (known) return known;
  const file = "ffmpeg" + (process.platform === "win32" ? ".exe" : "");
  for (const candidate of [process.env.FFMPEG, path.join(HERE, "node_modules/ffmpeg-static", file), file]) if (candidate && !spawnSync(candidate, ["-version"]).error) return (known = candidate);
  throw new Error("ffmpeg is missing: run setup.ts first");
}
export function encode(...args: (string | number)[]) {
  try { execFileSync(ffmpegFile(), ["-v", "error", "-y", ...args.map(String)], { stdio: ["ignore", "ignore", "pipe"] }); }
  catch (e: any) { throw new Error("ffmpeg: " + String(e.stderr || e.message).trim()); }
}
