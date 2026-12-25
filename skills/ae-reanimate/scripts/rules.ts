// The user's rules: what may change, what must not, and how the project is built. Applied before anything is drawn or built.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { EASE, compile, parseColor, type Compiled } from "./scene.ts";

export type Rules = Record<string, any>;
const SPEC: Record<string, { ok: (v: any) => boolean; want: string }> = {
  speed: { ok: (v) => typeof v === "number" && v >= 0.1 && v <= 10, want: "a number, 1 = original, 2 = twice as fast" },
  easing: { ok: (v) => v === "match" || (typeof v === "string" && !!EASE[v]) || (Array.isArray(v) && v.length === 4), want: `"match" or an easing name such as "easy-ease"` },
  overshoot: { ok: (v) => ["keep", "off"].includes(v), want: `"keep" or "off"` },
  motionBlur: { ok: (v) => ["match", "on", "off"].includes(v), want: `"match", "on" or "off"` },
  expressions: { ok: (v) => ["allow", "none"].includes(v), want: `"allow" or "none"` },
  colors: { ok: (v) => !!v && typeof v === "object" && !Array.isArray(v), want: `{"#old": "#new"}` },
  fonts: { ok: (v) => !!v && typeof v === "object" && !Array.isArray(v), want: `{"Old-Font": "New-Font"} ("*" = every font)` },
  autoControls: { ok: (v) => typeof v === "boolean", want: "true or false" },
  only: { ok: (v) => Array.isArray(v), want: "a list of layer ids" }, skip: { ok: (v) => Array.isArray(v), want: "a list of layer ids" },
  noEffects: { ok: (v) => v === true || Array.isArray(v), want: `true, or a list such as ["glow"]` },
  maxKeysPerMove: { ok: (v) => v >= 2, want: "a number, 2 or more" }, maxLayers: { ok: (v) => v >= 1, want: "a number" },
  labels: { ok: (v) => !!v && typeof v === "object", want: `{"text": 9, "shape": 11}` }, prefix: { ok: (v) => typeof v === "string", want: "text" },
  reference: { ok: (v) => typeof v === "boolean", want: "true or false" },
  project: { ok: (v) => ["new", "current"].includes(v), want: `"new" or "current"` },
  askBefore: { ok: (v) => Array.isArray(v) && v.every((x: any) => ["spec", "preview", "build"].includes(x)), want: `a list of "spec", "preview", "build"` },
  mustMatch: { ok: (v) => Array.isArray(v), want: "a list of sentences" }, neverChange: { ok: (v) => Array.isArray(v), want: "a list of sentences" }, notes: { ok: (v) => Array.isArray(v), want: "a list of sentences" },
};
export const PRESETS: Record<string, Rules> = {
  exact: { easing: "match", overshoot: "keep", motionBlur: "match", expressions: "allow" },
  editor: { easing: "match", autoControls: true, expressions: "allow" },
  "keyframes-only": { easing: "match", expressions: "none" },
  simple: { easing: "easy-ease", overshoot: "off", expressions: "none", noEffects: ["glow", "directionalBlur", "raw"], maxKeysPerMove: 3 },
};

/** rules.json beside the scene, or the file given; "preset" is the base and the file's own keys win */
export function readRules(scenePath: string, given?: string): { rules: Rules; from: string } {
  if (given && PRESETS[given]) return { rules: { ...PRESETS[given] }, from: `preset ${given}` };
  const p = given ? resolve(given) : join(dirname(resolve(scenePath)), "rules.json");
  if (!existsSync(p)) { if (given) throw new Error(`no rules file or preset "${given}" (presets: ${Object.keys(PRESETS).join(", ")})`); return { rules: {}, from: "" }; }
  const { preset, ...own } = JSON.parse(readFileSync(p, "utf8")); if (preset && !PRESETS[preset]) throw new Error(`rules.preset: one of ${Object.keys(PRESETS).join(", ")}`);
  const rules = { ...(preset ? PRESETS[preset] : {}), ...own }, bad: string[] = [];
  for (const [k, v] of Object.entries(rules)) { if (!SPEC[k]) bad.push(`rules.${k}: unknown rule (${Object.keys(SPEC).join(", ")})`); else if (!SPEC[k].ok(v)) bad.push(`rules.${k}: use ${SPEC[k].want}`); }
  if (bad.length) throw new Error(bad.join("\n")); return { rules, from: p };
}

/**
 * Keyframes the way an editor sets them: a key only where the motion changes, the speed in the graph.
 * Dense keys stop the build. Keys of one layer that sit one frame apart are the same beat, so they are put together.
 */
export function humanKeys(s: any, max = 4): { errors: string[]; fixed: string[]; notes: string[] } {
  const errors: string[] = [], fixed: string[] = [], notes: string[] = [], fps = s.comp.fps, f = (t: number) => Math.round(t * fps);
  for (const c of [s, ...Object.values<any>(s.precomps || {})]) for (const l of c.layers || []) {
    const props: { at: string; o: any }[] = []; const go = (o: any, at: string) => { if (!o || typeof o !== "object") return; if (Array.isArray(o.keys)) { props.push({ at: at.replace(/^\./, ""), o }); return; } for (const k of Object.keys(o)) go(o[k], Array.isArray(o) ? `${at}[${k}]` : `${at}.${k}`); }; go(l, "");
    const beats: { t: number; n: number }[] = []; // most used times first, so a stray key joins the others
    for (const p of props) for (const k of p.o.keys) { const b = beats.find((b) => f(b.t) === f(k.t)); if (b) b.n++; else beats.push({ t: k.t, n: 1 }); } beats.sort((a, b) => b.n - a.n || a.t - b.t);
    for (const p of props) for (const k of p.o.keys) { const b = beats.find((b) => Math.abs(f(b.t) - f(k.t)) <= 1)!; if (f(b.t) !== f(k.t) && !p.o.keys.some((q: any) => q !== k && f(q.t) === f(b.t))) { fixed.push(`${l.id}.${p.at}: key moved 1 frame to line up at ${b.t.toFixed(2)}s`); k.t = b.t; } }
    for (const { at, o } of props) {
      const K = o.keys, name = `${l.id}.${at}`; let run = 1, worst = 1;
      for (let i = 1; i < K.length; i++) { run = JSON.stringify(K[i].v) === JSON.stringify(K[i - 1].v) ? 1 : run + 1; worst = Math.max(worst, run); }
      const span = f(K[K.length - 1].t) - f(K[0].t);
      if (worst > max) errors.push(`${name}: ${worst} keys in one move, an editor would use ${max} or fewer. Key only where the direction or the target changes and shape the speed with "ease" (fit.ts --max-keys ${max})`);
      else if (K.length > 4 && span / (K.length - 1) < 3) errors.push(`${name}: ${K.length} keys only ${(span / (K.length - 1)).toFixed(1)} frames apart. That is a trace, not keyframing: use fewer keys and "ease"`);
      if (K.length > 2 && !o.loop && K.slice(0, -1).every((k: any) => k.ease === undefined || k.ease === "linear")) notes.push(`${name}: ${K.length} linear keys in a row; one move with a graph is probably what the original does`);
    }
  }
  return { errors, fixed, notes };
}

const hexOf = (c: any) => { try { return "#" + parseColor(c).slice(0, 3).map((v) => Math.round(v * 255).toString(16).padStart(2, "0")).join(""); } catch { return ""; } };

export function applyRules(input: any, R: Rules): { scene: any; done: string[]; notes: string[] } {
  const s = structuredClone(input), done: string[] = [], errors: string[] = [];
  const comps: any[] = [s, ...Object.values<any>(s.precomps || {})], layers = () => comps.flatMap((c) => c.layers || []);
  const every = (f: (o: any, k: string) => void) => { const go = (o: any) => { if (!o || typeof o !== "object") return; for (const k of Object.keys(o)) { f(o, k); go(o[k]); } }; for (const c of comps) go(c.layers); };

  for (const mode of ["only", "skip"] as const) if (R[mode]?.length) {
    const ids = new Set(layers().map((l) => l.id)); for (const id of R[mode]) if (!ids.has(id)) errors.push(`rules.${mode}: no layer with id "${id}"`);
    const main = s.layers as any[], by = new Map(main.map((l) => [l.id, l])), need = new Set<string>();
    const add = (id: string) => { const l = by.get(id); if (!l || need.has(id)) return; need.add(id); if (l.parent) add(l.parent); if (l.matte) add(l.matte.layer ?? l.matte); }; // what a kept layer depends on stays too
    if (mode === "only") { R.only.forEach(add); s.layers = main.filter((l) => need.has(l.id)); }
    else { for (const c of comps) c.layers = (c.layers || []).filter((l: any) => !R.skip.includes(l.id)); for (const c of comps) for (const l of c.layers) for (const d of [l.parent, l.matte?.layer ?? l.matte]) if (d && R.skip.includes(d)) errors.push(`rules.skip: "${d}" is needed by "${l.id}"`); }
    done.push(`${mode} ${R[mode].join(", ")}`);
  }
  const v = R.speed; if (v && v !== 1) {
    s.comp.duration /= v; for (const c of comps) if (c !== s && c.duration) c.duration /= v; for (const c of comps) for (const m of c.markers || []) m.t /= v;
    for (const l of layers()) { for (const k of ["in", "out", "start"]) if (typeof l[k] === "number") l[k] /= v; for (const r of l.text?.reveals || []) { r.start = (r.start ?? 0) / v; r.stagger = (r.stagger ?? 0.03) / v; r.duration = (r.duration ?? 0.5) / v; } }
    every((o, k) => { if (k === "keys" && Array.isArray(o.keys)) for (const q of o.keys) q.t /= v; });
    done.push(`speed x${v}`); if (Object.values<any>(s.assets || {}).some((a) => /\.(mp4|mov|avi)$/i.test(a.file ?? a))) done.push("video assets keep their own speed");
  }
  const resolved = (e: any): any => { const x = s.easings?.[e] ?? e; const m = String(x).match(/cubic-bezier\(([^)]+)\)/); return Array.isArray(x) ? x : m ? m[1].split(",").map(Number) : EASE[x] ?? null; };
  if ((R.easing && R.easing !== "match") || R.overshoot === "off") {
    const fix = (e: any) => { if (e === undefined || e === "linear" || e === "hold") return e; let b = R.easing && R.easing !== "match" ? R.easing : e; if (R.overshoot === "off") { const q = resolved(b); if (q && (q[1] < 0 || q[1] > 1 || q[3] < 0 || q[3] > 1)) b = [q[0], Math.min(1, Math.max(0, q[1])), q[2], Math.min(1, Math.max(0, q[3]))]; } return b; };
    every((o, k) => { if (k === "ease") o.ease = fix(o.ease); });
    if (R.easing && R.easing !== "match") done.push(`every eased move uses ${JSON.stringify(R.easing)}`); if (R.overshoot === "off") done.push("no overshoot");
  }
  if (R.colors) {
    const map = new Map(Object.entries(R.colors).map(([a, b]) => { if (!hexOf(a) || !hexOf(b)) errors.push(`rules.colors: bad colour in "${a}": "${b}"`); return [hexOf(a), b]; })), used = new Set<string>();
    const swap = (o: any, k: string) => { if (typeof o[k] !== "string" || !/^(#|rgb)/i.test(o[k])) return; const h = hexOf(o[k]); if (map.has(h)) { used.add(h); o[k] = map.get(h); } };
    every(swap); swap(s.comp, "background"); for (const c of comps) if (c !== s) swap(c, "background"); for (const c of s.controls || []) swap(c, "value");
    for (const a of map.keys()) if (a && !used.has(a)) errors.push(`rules.colors: ${a} is not used in the scene`); done.push(`${used.size} colour(s) replaced`);
  }
  if (R.fonts) for (const l of layers()) if (l.text) { const to = R.fonts[l.text.font] ?? R.fonts["*"]; if (to) { const t = typeof to === "string" ? { font: to } : to; if (t.font !== l.text.font) { done.push(`${l.id}: font ${l.text.font} -> ${t.font}`); delete l.text.fontFile; Object.assign(l.text, { family: t.font.replace(/(PS)?(MT)?(-.*)?$/, "").replace(/([a-z])([A-Z])/g, "$1 $2"), weight: /bold/i.test(t.font) ? 700 : 400 }, t); } } }
  if (R.noEffects) for (const l of layers()) if (l.effects) { const n = l.effects.length; l.effects = R.noEffects === true ? [] : l.effects.filter((e: any) => !R.noEffects.includes(e.type)); if (l.effects.length < n) done.push(`${l.id}: ${n - l.effects.length} effect(s) removed`); }
  if (R.motionBlur === "on" || R.motionBlur === "off") { for (const l of layers()) l.motionBlur = R.motionBlur === "on" && !["null", "adjustment"].includes(l.type); done.push(`motion blur ${R.motionBlur}`); }
  if (R.labels) for (const l of layers()) { const t = l.type || (l.shapes ? "shape" : l.text ? "text" : l.asset ? "footage" : "precomp"); if (R.labels[t]) l.label = R.labels[t]; }
  if (R.prefix) for (const l of layers()) l.name = R.prefix + (l.name || l.id);
  if (R.autoControls && R.expressions !== "none") { // a flat colour used more than once becomes one control
    const uses = new Map<string, [any, string][]>(); const see = (o: any, k: string) => { if (typeof o?.[k] === "string") { const h = hexOf(o[k]); if (h) uses.set(h, [...(uses.get(h) || []), [o, k]]); } };
    for (const l of layers()) for (const q of l.shapes || []) { if (typeof q.fill === "string") see(q, "fill"); else see(q.fill, "color"); see(q.stroke, "color"); }
    let n = 0; for (const [h, u] of uses) if (u.length > 1) { s.controls = s.controls || []; let c = s.controls.find((c: any) => typeof c.value !== "number" && hexOf(c.value) === h); if (!c) { let name; do name = `Color ${++n}`; while (s.controls.some((c: any) => c.name === name)); c = { name, value: h }; s.controls.push(c); } for (const [o, k] of u) o[k] = { link: c.name }; done.push(`control "${c.name}" drives ${u.length} ${h} parts`); }
  }
  if (R.maxLayers && layers().length > R.maxLayers) errors.push(`rules.maxLayers: the scene has ${layers().length} layers, the limit is ${R.maxLayers}. Merge shapes that move together into one layer`);
  const h = humanKeys(s, R.maxKeysPerMove ?? 4); errors.push(...h.errors); done.push(...h.fixed);
  if (errors.length) throw new Error(errors.join("\n"));
  if (R.expressions === "none") { s.expressions = "none"; done.push("no expressions: loops, colours and text reveals are plain keyframes (a counter keeps one, to show its slider)"); }
  return { scene: s, done, notes: h.notes };
}

export function loadRuled(scenePath: string, given?: any): Compiled & { rules: Rules; ruleLog: string[] } {
  const { rules, from } = readRules(scenePath, given && given !== true ? String(given) : undefined);
  const { scene, done, notes } = applyRules(JSON.parse(readFileSync(scenePath, "utf8")), rules);
  if (from || done.length) console.error(`rules: ${from || "human keyframes"}${done.length ? "\n  - " + done.join("\n  - ") : " (nothing to change)"}`);
  for (const n of notes) console.error("note:", n);
  return { ...compile(scene, dirname(resolve(scenePath))), rules, ruleLog: done };
}
