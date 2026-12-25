// scene.json -> compiled scene. The compiled form is what both the After Effects runtime and the browser
// preview consume, so what you check in the preview is what After Effects is told to build.
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

export type Seg = ["L"] | ["H"] | ["B", number, number, number, number];
export type Key = { t: number; v: any; o?: number[]; i?: number[] };
export type Prop = { v?: any; k?: Key[]; s?: Seg[]; loop?: string; link?: string; expr?: string; sep?: boolean };
type Kind = "num" | "vec" | "spatial" | "position" | "color" | "path";

export const EASE: Record<string, number[]> = {
  "ease": [0.25, 0.1, 0.25, 1], "ease-in": [0.42, 0, 1, 1], "ease-out": [0, 0, 0.58, 1], "ease-in-out": [0.42, 0, 0.58, 1],
  "easy-ease": [1 / 3, 0, 2 / 3, 1],
  easeInSine: [0.12, 0, 0.39, 0], easeOutSine: [0.61, 1, 0.88, 1], easeInOutSine: [0.37, 0, 0.63, 1],
  easeInQuad: [0.11, 0, 0.5, 0], easeOutQuad: [0.5, 1, 0.89, 1], easeInOutQuad: [0.45, 0, 0.55, 1],
  easeInCubic: [0.32, 0, 0.67, 0], easeOutCubic: [0.33, 1, 0.68, 1], easeInOutCubic: [0.65, 0, 0.35, 1],
  easeInQuart: [0.5, 0, 0.75, 0], easeOutQuart: [0.25, 1, 0.5, 1], easeInOutQuart: [0.76, 0, 0.24, 1],
  easeInQuint: [0.64, 0, 0.78, 0], easeOutQuint: [0.22, 1, 0.36, 1], easeInOutQuint: [0.83, 0, 0.17, 1],
  easeInExpo: [0.7, 0, 0.84, 0], easeOutExpo: [0.16, 1, 0.3, 1], easeInOutExpo: [0.87, 0, 0.13, 1],
  easeInCirc: [0.55, 0, 1, 0.45], easeOutCirc: [0, 0.55, 0.45, 1], easeInOutCirc: [0.85, 0, 0.15, 1],
  easeInBack: [0.36, 0, 0.66, -0.56], easeOutBack: [0.34, 1.56, 0.64, 1], easeInOutBack: [0.68, -0.6, 0.32, 1.6],
};

/** y of a CSS-style cubic-bezier at x */
export function bezierAt(b: number[], x: number): number {
  if (x <= 0) return 0; if (x >= 1) return 1;
  let lo = 0, hi = 1, u = x;
  for (let n = 0; n < 40; n++) { u = (lo + hi) / 2; const X = 3 * (1 - u) ** 2 * u * b[0] + 3 * (1 - u) * u * u * b[2] + u ** 3; if (X < x) lo = u; else hi = u; }
  return 3 * (1 - u) ** 2 * u * b[1] + 3 * (1 - u) * u * u * b[3] + u ** 3;
}

/** Split a bezier at the points where its value turns round, so each piece is monotonic (exact, de Casteljau). */
export function splitMonotonic(b: number[]): { x0: number; x1: number; y0: number; y1: number; b: number[] }[] {
  const Y = [0, b[1], b[3], 1], X = [0, b[0], b[2], 1];
  const d = [Y[1] - Y[0], Y[2] - Y[1], Y[3] - Y[2]];
  const A = d[0] - 2 * d[1] + d[2], B = 2 * (d[1] - d[0]), C = d[0];
  const roots = (Math.abs(A) < 1e-9 ? (Math.abs(B) < 1e-9 ? [] : [-C / B]) : (() => { const D = B * B - 4 * A * C; return D <= 0 ? [] : [(-B - Math.sqrt(D)) / (2 * A), (-B + Math.sqrt(D)) / (2 * A)]; })())
    .filter((r) => r > 1e-4 && r < 1 - 1e-4).sort((p, q) => p - q);
  const cut = (P: number[], u: number) => {
    const m = (p: number, q: number) => p + (q - p) * u;
    const a = m(P[0], P[1]), c = m(P[1], P[2]), e = m(P[2], P[3]), f = m(a, c), g = m(c, e), h = m(f, g);
    return [[P[0], a, f, h], [h, g, e, P[3]]];
  };
  const out: any[] = []; let px = X, py = Y, used = 0;
  const push = (x: number[], y: number[]) => {
    const n = (P: number[], v: number) => (P[3] === P[0] ? 0 : (v - P[0]) / (P[3] - P[0]));
    out.push({ x0: x[0], x1: x[3], y0: y[0], y1: y[3], b: [n(x, x[1]), n(y, y[1]), n(x, x[2]), n(y, y[2])] });
  };
  for (const r of roots) { const u = (r - used) / (1 - used); const cx = cut(px, u), cy = cut(py, u); push(cx[0], cy[0]); px = cx[1]; py = cy[1]; used = r; }
  push(px, py);
  return out;
}

/** the part of a bezier between two x positions, as a bezier of its own, with the values it starts and ends at */
export function sliceBezier(b: number[], x0: number, x1: number) {
  const at = (x: number) => { let lo = 0, hi = 1, u = x; for (let n = 0; n < 40; n++) { u = (lo + hi) / 2; const X = 3 * (1 - u) ** 2 * u * b[0] + 3 * (1 - u) * u * u * b[2] + u ** 3; if (X < x) lo = u; else hi = u; } return u; };
  const u0 = x0 <= 0 ? 0 : at(x0), u1 = x1 >= 1 ? 1 : at(x1), bl = (P: number[], a: number, c: number, d: number) => { const m = (p: number, q: number, u: number) => p + (q - p) * u; const L1 = [0, 1, 2].map((i) => m(P[i], P[i + 1], a)), L2 = [0, 1].map((i) => m(L1[i], L1[i + 1], c)); return m(L2[0], L2[1], d); };
  const cut = (P: number[]) => [bl(P, u0, u0, u0), bl(P, u0, u0, u1), bl(P, u0, u1, u1), bl(P, u1, u1, u1)], X = cut([0, b[0], b[2], 1]), Y = cut([0, b[1], b[3], 1]), n = (P: number[], v: number) => (Math.abs(P[3] - P[0]) < 1e-9 ? 0 : (v - P[0]) / (P[3] - P[0]));
  return { y0: Y[0], y1: Y[3], b: [n(X, X[1]), n(Y, Y[1]), n(X, X[2]), n(Y, Y[2])] };
}
/** value of a numeric compiled property at a time */
export function valueAt(P: Prop, t: number): number {
  if (!P.k) return P.v; const k = P.k; if (t <= k[0].t) return k[0].v; if (t >= k[k.length - 1].t) return k[k.length - 1].v; let j = 0; while (k[j + 1].t <= t + 1e-9) j++;
  const s = P.s![j], x = (t - k[j].t) / (k[j + 1].t - k[j].t); return s[0] === "H" ? k[j].v : k[j].v + (k[j + 1].v - k[j].v) * (s[0] === "B" ? bezierAt(s.slice(1) as number[], x) : x);
}
/** write a loop out as real keys up to the end of the comp */
function unroll(P: Prop, end: number, frame: number): Prop {
  const k = P.k!, s = P.s!, a = k[0].t, z = k[k.length - 1].t, d = z - a, K = [...k], S: Seg[] = [...s];
  const mix = (p: any, q: any, y: number): any => (typeof p === "number" ? +(p + (q - p) * y).toFixed(4) : p.map((v: number, i: number) => +(v + (q[i] - v) * y).toFixed(4)));
  const jump = P.loop === "cycle" && JSON.stringify(k[0].v) !== JSON.stringify(k[k.length - 1].v);
  if (jump) { // the restart happens in one frame: hold the value of the frame before it
    const n = k.length - 1, A = k[n - 1], B = k[n], sg = s[n - 1], x = Math.max(0, 1 - frame / (B.t - A.t));
    if (B.t - A.t > frame * 1.5 && sg[0] !== "H") { const q = sg[0] === "B" ? sliceBezier(sg.slice(1) as number[], 0, x) : { y1: x, b: [] as number[] }; K[n] = { t: B.t - frame, v: mix(A.v, B.v, q.y1) }; S[n - 1] = sg[0] === "B" ? (["B", ...q.b] as Seg) : sg; }
    else K.pop(), S.pop();
    const unitK = [...K], unitS = [...S]; for (let c = 1; a + c * d < end; c++) { S.push(["H"]); unitK.forEach((q) => K.push({ ...q, t: q.t + c * d })); S.push(...unitS); }
    return { k: K, s: S };
  }
  for (let c = 1; a + c * d < end; c++) {
    const back = P.loop === "pingpong" && c % 2 === 1, n = k.length - 1;
    for (let i = 0; i < n; i++) { const g = back ? s[n - 1 - i] : s[i]; S.push(back && g[0] === "B" ? ["B", 1 - g[3], 1 - g[4], 1 - g[1], 1 - g[2]] : g); const q = back ? k[n - 1 - i] : k[i + 1]; K.push({ v: q.v, t: (back ? a + z - q.t : q.t) + c * d }); }
  }
  return { k: K, s: S };
}

export function parseColor(c: any): number[] {
  if (Array.isArray(c)) return [c[0], c[1], c[2], c[3] ?? 1];
  const s = String(c).trim();
  let m = s.match(/^#([0-9a-f]{3,8})$/i);
  if (m) { let h = m[1]; if (h.length <= 4) h = [...h].map((x) => x + x).join(""); if (h.length === 6 || h.length === 8) { const n = [0, 2, 4, 6].map((i) => (i < h.length ? parseInt(h.slice(i, i + 2), 16) / 255 : 1)); return n.map((v) => +v.toFixed(5)); } }
  m = s.match(/^rgba?\(([^)]+)\)$/i);
  if (m) { const p = m[1].split(/[\s,\/]+/).filter(Boolean).map(parseFloat); return [p[0] / 255, p[1] / 255, p[2] / 255, p[3] ?? 1]; }
  throw new Error(`bad colour "${c}": use #rrggbb, rgb() or [r,g,b] with 0..1 values`);
}

export type Shape = { v: number[][]; i: number[][]; o: number[][]; c: boolean };
/** SVG path data -> After Effects shapes (vertices + relative tangents), one per sub-path */
export function svgToShapes(d: string): Shape[] {
  const tok = d.match(/[a-zA-Z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) || [];
  const argc: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };
  const out: Shape[] = []; let cur: Shape | null = null;
  let x = 0, y = 0, sx = 0, sy = 0, cx = 0, cy = 0, prev = "", i = 0, cmd = "";
  const add = (c1x: number, c1y: number, c2x: number, c2y: number, nx: number, ny: number) => {
    if (!cur) { cur = { v: [[x, y]], i: [[0, 0]], o: [[0, 0]], c: false }; out.push(cur); }
    cur.o[cur.o.length - 1] = [c1x - x, c1y - y];
    cur.v.push([nx, ny]); cur.i.push([c2x - nx, c2y - ny]); cur.o.push([0, 0]); x = nx; y = ny;
  };
  while (i < tok.length) {
    if (/[a-zA-Z]/.test(tok[i])) { cmd = tok[i++]; } else if (cmd === "M") cmd = "L"; else if (cmd === "m") cmd = "l"; else if (/z/i.test(cmd) || !cmd) throw new Error("bad path data");
    const U = cmd.toUpperCase(), rel = cmd !== U, n = argc[U];
    if (n === undefined) throw new Error(`bad path command ${cmd}`);
    let a: number[];
    if (U === "A") {
      // arc flags may be packed ("a1 1 0 0110 10"): peel them one character at a time
      a = [];
      for (let k = 0; k < 7; k++) {
        if ((k === 3 || k === 4) && tok[i] && tok[i].length > 1) { a.push(Number(tok[i][0])); tok[i] = tok[i].slice(1); }
        else a.push(Number(tok[i++]));
      }
    } else { a = tok.slice(i, i + n).map(Number); i += n; }
    if (a.length < n || a.some((v) => !Number.isFinite(v))) throw new Error(`path command ${cmd} is missing numbers`);
    const ox = rel ? x : 0, oy = rel ? y : 0;
    if (U === "M") { x = a[0] + ox; y = a[1] + oy; sx = x; sy = y; cur = { v: [[x, y]], i: [[0, 0]], o: [[0, 0]], c: false }; out.push(cur); }
    else if (U === "L") add(x, y, a[0] + ox, a[1] + oy, a[0] + ox, a[1] + oy);
    else if (U === "H") add(x, y, a[0] + ox, y, a[0] + ox, y);
    else if (U === "V") add(x, y, x, a[0] + oy, x, a[0] + oy);
    else if (U === "C") { cx = a[2] + ox; cy = a[3] + oy; add(a[0] + ox, a[1] + oy, cx, cy, a[4] + ox, a[5] + oy); }
    else if (U === "S") { const c1 = /[CS]/.test(prev) ? [2 * x - cx, 2 * y - cy] : [x, y]; cx = a[0] + ox; cy = a[1] + oy; add(c1[0], c1[1], cx, cy, a[2] + ox, a[3] + oy); }
    else if (U === "Q" || U === "T") {
      const q = U === "Q" ? [a[0] + ox, a[1] + oy] : /[QT]/.test(prev) ? [2 * x - cx, 2 * y - cy] : [x, y];
      const e = U === "Q" ? [a[2] + ox, a[3] + oy] : [a[0] + ox, a[1] + oy];
      const X = x, Y = y; cx = q[0]; cy = q[1];
      add(X + (2 / 3) * (q[0] - X), Y + (2 / 3) * (q[1] - Y), e[0] + (2 / 3) * (q[0] - e[0]), e[1] + (2 / 3) * (q[1] - e[1]), e[0], e[1]);
    } else if (U === "A") {
      const ex = a[5] + ox, ey = a[6] + oy; let rx = Math.abs(a[0]), ry = Math.abs(a[1]); const ph = (a[2] * Math.PI) / 180;
      if (!rx || !ry) add(x, y, ex, ey, ex, ey);
      else if (ex !== x || ey !== y) {
        const co = Math.cos(ph), si = Math.sin(ph), dx = (x - ex) / 2, dy = (y - ey) / 2, x1 = co * dx + si * dy, y1 = -si * dx + co * dy;
        const L = (x1 / rx) ** 2 + (y1 / ry) ** 2; if (L > 1) { rx *= Math.sqrt(L); ry *= Math.sqrt(L); }
        const den = (rx * y1) ** 2 + (ry * x1) ** 2; const k = (a[3] === a[4] ? -1 : 1) * Math.sqrt(Math.max(0, ((rx * ry) ** 2 - den) / den));
        const c1 = (k * rx * y1) / ry, c2 = (-k * ry * x1) / rx, mx = co * c1 - si * c2 + (x + ex) / 2, my = si * c1 + co * c2 + (y + ey) / 2;
        const t1 = Math.atan2((y1 - c2) / ry, (x1 - c1) / rx); let dt = Math.atan2((-y1 - c2) / ry, (-x1 - c1) / rx) - t1;
        if (a[4] && dt < 0) dt += 2 * Math.PI; if (!a[4] && dt > 0) dt -= 2 * Math.PI;
        const parts = Math.max(1, Math.ceil(Math.abs(dt) / (Math.PI / 2) - 1e-6)), st = dt / parts, h = (4 / 3) * Math.tan(st / 4);
        const P = (u: number, w: number) => [mx + rx * co * u - ry * si * w, my + rx * si * u + ry * co * w];
        for (let q = 0; q < parts; q++) {
          const A = t1 + q * st, B = A + st;
          const p1 = P(Math.cos(A) - h * Math.sin(A), Math.sin(A) + h * Math.cos(A)), p2 = P(Math.cos(B) + h * Math.sin(B), Math.sin(B) - h * Math.cos(B)), p3 = q === parts - 1 ? [ex, ey] : P(Math.cos(B), Math.sin(B));
          add(p1[0], p1[1], p2[0], p2[1], p3[0], p3[1]);
        }
      }
    } else if (U === "Z" && cur) {
      const c: Shape = cur; const n1 = c.v.length - 1;
      if (n1 > 0 && Math.hypot(c.v[n1][0] - sx, c.v[n1][1] - sy) < 1e-3) { c.i[0] = c.i[n1]; c.v.pop(); c.i.pop(); c.o.pop(); }
      c.c = true; x = sx; y = sy; cur = null;
    }
    prev = U;
  }
  const r = (p: number[][]) => p.map((q) => q.map((v) => +v.toFixed(3)));
  return out.filter((s) => s.v.length > 1).map((s) => ({ v: r(s.v), i: r(s.i), o: r(s.o), c: s.c }));
}

// ---- compile -------------------------------------------------------------------------------------------------
export type Compiled = { comps: any[]; assets: any[]; controls: any[]; warnings: string[]; main: string };

const LAYER_KEYS = "id name type in out start parent blend label threeD motionBlur hidden guide matte clip position x y z anchor scale rotation rotationX rotationY opacity shapes text size color asset comp masks effects comment shy".split(" ");
const BLEND = "normal multiply screen overlay darken lighten colorDodge colorBurn hardLight softLight difference exclusion add hue saturation color luminosity".split(" ");
const near = (word: string, list: string[]) => list.find((k) => k.toLowerCase() === word.toLowerCase()) || list.find((k) => k.toLowerCase().startsWith(word.toLowerCase().slice(0, 3)));

export function compile(scene: any, baseDir = "."): Compiled {
  const errors: string[] = [], warnings: string[] = [];
  const C = scene.comp || {};
  for (const k of ["width", "height", "fps", "duration"]) if (!(C[k] > 0)) errors.push(`comp.${k} is required`);
  if (errors.length) throw new Error(errors.join("\n"));
  const plain = scene.expressions === "none"; let until = C.duration;
  const fps = C.fps, snap = scene.snap !== false;
  const T = (t: any, at: string) => { if (typeof t !== "number" || !Number.isFinite(t)) { errors.push(`${at}: time must be a number of seconds`); return 0; } return snap ? Math.round(t * fps) / fps : t; };
  const controls = (scene.controls || []).map((c: any) => ({ name: c.name, type: c.type || (typeof c.value === "number" ? "slider" : "color"), value: typeof c.value === "number" ? c.value : parseColor(c.value) }));
  const easings: Record<string, any> = { ...EASE };
  for (const [k, v] of Object.entries(scene.easings || {})) { const q = seg(v, `easings.${k}`); easings[k] = q[0] === "B" ? q.slice(1) : [1 / 3, 1 / 3, 2 / 3, 2 / 3]; }

  function seg(e: any, at: string): Seg {
    if (e === undefined || e === "linear") return ["L"];
    if (e === "hold") return ["H"];
    let b: number[] | undefined;
    if (Array.isArray(e)) b = e.map(Number);
    else { const m = String(e).match(/cubic-bezier\(([^)]+)\)/); b = m ? m[1].split(",").map(Number) : easings[String(e)]; }
    if (!b || b.length !== 4 || b.some((v) => !Number.isFinite(v))) { errors.push(`${at}: unknown easing ${JSON.stringify(e)}`); return ["L"]; }
    if (b[0] < 0 || b[0] > 1 || b[2] < 0 || b[2] > 1) { errors.push(`${at}: the x values of a cubic-bezier must be 0..1`); return ["L"]; }
    return ["B", b[0], b[1], b[2], b[3]];
  }

  function value(v: any, kind: Kind, at: string): any {
    if (kind === "color") { try { return parseColor(v); } catch (e: any) { errors.push(`${at}: ${e.message}`); return [0, 0, 0, 1]; } }
    if (kind === "path") { try { const s = svgToShapes(String(v)); if (!s.length) throw new Error("empty path"); return s; } catch (e: any) { errors.push(`${at}: ${e.message}`); return []; } }
    if (kind === "num") { if (typeof v !== "number") errors.push(`${at}: expected a number, got ${JSON.stringify(v)}`); return v; }
    if (typeof v === "number") return [v, v];
    if (!Array.isArray(v) || v.length < 2 || v.some((n) => typeof n !== "number")) { errors.push(`${at}: expected [x, y], got ${JSON.stringify(v)}`); return [0, 0]; }
    return v;
  }

  function prop(p: any, kind: Kind, at: string): Prop {
    if (p === null || typeof p !== "object" || Array.isArray(p)) return { v: value(p, kind, at) };
    const out: Prop = {};
    if (p.link) { const c = controls.find((c: any) => c.name === p.link); if (!c) errors.push(`${at}: no control named "${p.link}"`); else { if (!plain) out.link = p.link; out.v = c.value; } return out; }
    if (p.expression && plain) errors.push(`${at}: the rules say no expressions; use keys`);
    if (p.expression) { out.expr = String(p.expression); warnings.push(`${at}: raw expression, not shown in the preview`); }
    if (!p.keys) { if (p.value === undefined) { errors.push(`${at}: needs "keys", "value" or "link"`); return { v: 0 }; } out.v = value(p.value, kind, at); return out; }
    if (!Array.isArray(p.keys) || !p.keys.length) { errors.push(`${at}: keys is empty`); return { v: 0 }; }
    let ks: Key[] = [], ss: Seg[] = [];
    p.keys.forEach((k: any, n: number) => {
      if (k.v === undefined) errors.push(`${at}.keys[${n}]: missing "v"`);
      const key: Key = { t: T(k.t, `${at}.keys[${n}]`), v: value(k.v, kind, `${at}.keys[${n}]`) };
      if (k.out) key.o = k.out; if (k.in) key.i = k.in;
      if ((k.out || k.in) && kind !== "position" && kind !== "spatial") errors.push(`${at}.keys[${n}]: in/out path handles only work on position`);
      if (n && key.t <= ks[ks.length - 1].t) {
        if (key.t < ks[ks.length - 1].t || p.keys[n].t < p.keys[n - 1].t) { errors.push(`${at}.keys[${n}]: keys must go forward in time`); return; }
        warnings.push(`${at}: keys ${n - 1} and ${n} land on the same frame; the later value wins (raise comp.fps to keep both)`);
        ks[ks.length - 1] = key; ss[ss.length - 1] = seg(k.ease, `${at}.keys[${n}]`); return;
      }
      ks.push(key); ss.push(seg(k.ease, `${at}.keys[${n}]`));
    });
    ss.pop();
    if (kind === "path") {
      const n0 = ks[0].v.length, c0 = ks[0].v.map((s: Shape) => s.v.length).join();
      if (ks.some((k) => k.v.length !== n0 || k.v.map((s: Shape) => s.v.length).join() !== c0)) errors.push(`${at}: every path key needs the same number of points in the same order`);
    }
    const over = (s: Seg) => s[0] === "B" && splitMonotonic(s.slice(1) as number[]).some((q) => q.y1 < -1e-3 || q.y1 > 1.001);
    const curved = ks.some((k) => k.o || k.i);
    if ((kind === "position" || kind === "spatial") && ss.some(over)) {
      if (curved) errors.push(`${at}: a curved motion path cannot overshoot; add an extra key for the overshoot`);
      else if (kind === "position") out.sep = true; // After Effects can only overshoot position on separated X/Y
      else {
        // other spatial properties cannot be separated: put real keys on the overshoot peaks instead
        const K: Key[] = [ks[0]], S: Seg[] = [];
        ss.forEach((s, n) => {
          const a = ks[n], b = ks[n + 1];
          if (over(s)) for (const q of splitMonotonic(s.slice(1) as number[]).slice(0, -1)) { K.push({ t: a.t + (b.t - a.t) * q.x1, v: a.v.map((v: number, d: number) => +(v + (b.v[d] - v) * q.y1).toFixed(4)) }); }
          if (over(s)) for (const q of splitMonotonic(s.slice(1) as number[])) S.push(["B", ...(q.b as [number, number, number, number])]); else S.push(s);
          K.push(b);
        });
        ks = K; ss = S;
      }
    }
    if (ks.length === 1) { out.v = ks[0].v; return out; }
    out.k = ks; out.s = ss;
    if (p.loop) { if (p.loop !== "cycle" && p.loop !== "pingpong") errors.push(`${at}.loop: use "cycle" or "pingpong"`); out.loop = p.loop; }
    if (out.loop && plain) { if (kind === "path") errors.push(`${at}: a looping path needs an expression; write its keys out`); else return { ...unroll(out, until, 1 / fps), ...(out.sep ? { sep: true } : {}) }; }
    return out;
  }

  const assets: any[] = Object.entries(scene.assets || {}).map(([id, a]: any) => ({ id, src: resolve(baseDir, a.file ?? a), file: "", kind: /\.(mp4|mov|webm|avi|mkv|gif)$/i.test(a.file ?? a) ? "video" : /\.(wav|mp3|aac|m4a)$/i.test(a.file ?? a) ? "audio" : "image" }));
  const nameOf = new Set<string>();
  const compDefs: Record<string, any> = scene.precomps || {};

  function shape(s: any, at: string) {
    const o: any = { name: s.name || "Shape" };
    const known = "name rect ellipse path fill stroke trim position anchor scale rotation opacity".split(" ");
    for (const k of Object.keys(s)) if (!known.includes(k)) errors.push(`${at}.${k}: unknown key${near(k, known) ? `, did you mean "${near(k, known)}"?` : ""}`);
    if (s.rect) o.rect = { size: prop(s.rect.size, "vec", `${at}.rect.size`), radius: prop(s.rect.radius ?? 0, "num", `${at}.rect.radius`) };
    else if (s.ellipse) o.ellipse = { size: prop(s.ellipse.size, "vec", `${at}.ellipse.size`) };
    else if (s.path !== undefined) {
      const p = prop(s.path, "path", `${at}.path`); const n = (p.k ? p.k[0].v : p.v).length;
      o.paths = Array.from({ length: n }, (_, q) => (p.k ? { ...p, k: p.k.map((k) => ({ t: k.t, v: k.v[q] })) } : { v: p.v[q] }));
    } else errors.push(`${at}: needs rect, ellipse or path`);
    const isProp = (c: any) => c && typeof c === "object" && !Array.isArray(c) && (c.keys || c.link || c.value !== undefined);
    if (s.fill !== undefined) { const f = isProp(s.fill) || typeof s.fill !== "object" || Array.isArray(s.fill) ? { color: s.fill } : s.fill; o.fill = { color: prop(f.color, "color", `${at}.fill`), opacity: prop(f.opacity ?? 100, "num", `${at}.fill.opacity`), evenOdd: f.rule === "evenodd" }; }
    if (s.stroke) {
      const k = s.stroke; const cap = ["butt", "round", "square"].indexOf(k.cap ?? "butt") + 1, join = ["miter", "round", "bevel"].indexOf(k.join ?? "miter") + 1;
      if (!cap) errors.push(`${at}.stroke.cap: butt, round or square`); if (!join) errors.push(`${at}.stroke.join: miter, round or bevel`);
      if (k.dash && k.dash.length > 6) errors.push(`${at}.stroke.dash: at most 6 numbers`);
      o.stroke = { color: prop(k.color, "color", `${at}.stroke.color`), width: prop(k.width ?? 1, "num", `${at}.stroke.width`), opacity: prop(k.opacity ?? 100, "num", `${at}.stroke.opacity`), cap, join, dash: k.dash, dashOffset: k.dash ? prop(k.dashOffset ?? 0, "num", `${at}.stroke.dashOffset`) : undefined };
    }
    if (s.trim) o.trim = { start: prop(s.trim.start ?? 0, "num", `${at}.trim.start`), end: prop(s.trim.end ?? 100, "num", `${at}.trim.end`), offset: prop(s.trim.offset ?? 0, "num", `${at}.trim.offset`) };
    if (!s.fill && !s.stroke) warnings.push(`${at}: no fill and no stroke, nothing will be visible`);
    o.position = prop(s.position ?? [0, 0], "spatial", `${at}.position`); o.anchor = prop(s.anchor ?? [0, 0], "spatial", `${at}.anchor`);
    o.scale = prop(s.scale ?? [100, 100], "vec", `${at}.scale`); o.rotation = prop(s.rotation ?? 0, "num", `${at}.rotation`); o.opacity = prop(s.opacity ?? 100, "num", `${at}.opacity`);
    return o;
  }

  const SIG = 1 / 0.3; // After Effects blurriness per px of gaussian sigma
  const mapVals = (p: Prop, f: (v: any) => any): Prop => (p.k ? { ...p, k: p.k.map((k) => ({ ...k, v: f(k.v) })) } : { ...p, v: f(p.v) });
  function effect(e: any, at: string) {
    const P = (k: string, d: any, kind: Kind = "num") => prop(e[k] ?? d, kind, `${at}.${k}`);
    const base = { name: e.name, type: e.type };
    switch (e.type) {
      case "blur": return { ...base, match: "ADBE Gaussian Blur 2", radius: P("radius", 0), props: { "ADBE Gaussian Blur 2-0001": mapVals(P("radius", 0), (v) => v * SIG), "ADBE Gaussian Blur 2-0003": { v: e.edges ? 1 : 0 } } };
      case "shadow": {
        const dx = e.dx ?? 0, dy = e.dy ?? 4, b = P("blur", 16), op = P("opacity", 25);
        return { ...base, match: "ADBE Drop Shadow", dx, dy, blur: b, opacity: op, color: P("color", "#000000", "color"), props: { "ADBE Drop Shadow-0001": P("color", "#000000", "color"), "ADBE Drop Shadow-0002": mapVals(op, (v) => v * 2.55), "ADBE Drop Shadow-0003": { v: ((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360 }, "ADBE Drop Shadow-0004": { v: Math.hypot(dx, dy) }, "ADBE Drop Shadow-0005": mapVals(b, (v) => (v / 2) * SIG) } };
      }
      case "gradient": return { ...base, match: "ADBE Ramp", from: P("from", [0, 0], "spatial"), to: P("to", [0, 100], "spatial"), startColor: P("startColor", "#000", "color"), endColor: P("endColor", "#fff", "color"), radial: !!e.radial, props: { "ADBE Ramp-0001": P("from", [0, 0], "spatial"), "ADBE Ramp-0002": P("startColor", "#000", "color"), "ADBE Ramp-0003": P("to", [0, 100], "spatial"), "ADBE Ramp-0004": P("endColor", "#fff", "color"), "ADBE Ramp-0005": { v: e.radial ? 2 : 1 } } };
      case "fill": return { ...base, match: "ADBE Fill", color: P("color", "#fff", "color"), props: { "ADBE Fill-0002": P("color", "#fff", "color") } };
      case "glow": warnings.push(`${at}: glow is approximate in the preview`); return { ...base, match: "ADBE Glo2", radius: P("radius", 10), props: { "ADBE Glo2-0002": P("threshold", 60), "ADBE Glo2-0003": P("radius", 10), "ADBE Glo2-0004": P("intensity", 1) } };
      case "directionalBlur": warnings.push(`${at}: directionalBlur is not shown in the preview`); return { ...base, match: "ADBE Motion Blur", props: { "ADBE Motion Blur-0001": P("angle", 0), "ADBE Motion Blur-0002": P("length", 10) } };
      case "raw": {
        if (!e.match) errors.push(`${at}: raw effects need "match" (the effect's match name)`);
        warnings.push(`${at}: raw effect ${e.match} is not shown in the preview`);
        const props: any = {};
        for (const [k, v] of Object.entries<any>(e.props || {})) { const sample = v?.keys ? v.keys[0].v : v?.value ?? v; props[k] = prop(v, typeof sample === "string" ? "color" : Array.isArray(sample) ? (sample.length > 2 ? "color" : "spatial") : "num", `${at}.props.${k}`); }
        return { ...base, match: e.match, props };
      }
      default: errors.push(`${at}.type: unknown effect "${e.type}" (blur, shadow, gradient, fill, glow, directionalBlur, raw)`); return null;
    }
  }

  function text(t: any, at: string) {
    if (typeof t.content !== "string" && !t.counter) errors.push(`${at}.content: text is required`);
    const o: any = {
      content: String(t.content ?? "0").replace(/\r?\n/g, "\r"), font: t.font, family: t.family || "sans-serif", weight: t.weight ?? 400, italic: !!t.italic,
      size: t.size ?? 48, color: parseColor(typeof t.color === "object" && !Array.isArray(t.color) ? "#ffffff" : t.color ?? "#ffffff"), tracking: t.tracking ?? 0, leading: t.leading, align: t.align || "left", fontFile: t.fontFile ? resolve(baseDir, t.fontFile) : undefined,
    };
    if (t.color && typeof t.color === "object" && !Array.isArray(t.color)) errors.push(`${at}.color: must be a plain colour; animate or link text colour with a "fill" effect`);
    if (!t.font) errors.push(`${at}.font: the PostScript font name After Effects uses is required (for example "Inter-Bold")`);
    if (!["left", "center", "right"].includes(o.align)) errors.push(`${at}.align: left, center or right`);
    if (t.counter) o.counter = { value: prop(t.counter.value, "num", `${at}.counter.value`), decimals: t.counter.decimals ?? 0, prefix: t.counter.prefix ?? "", suffix: t.counter.suffix ?? "", separator: t.counter.separator ?? "" };
    o.reveals = (t.reveals || []).map((r: any, n: number) => {
      const a = `${at}.reveals[${n}]`; const unit = ["chars", "charsNoSpaces", "words", "lines"].indexOf(r.by ?? "chars") + 1;
      if (!unit) errors.push(`${a}.by: chars, charsNoSpaces, words or lines`);
      const s = seg(r.ease ?? "linear", `${a}.ease`), f = r.from || {};
      if (s[0] === "H") errors.push(`${a}.ease: hold is not possible here; use duration 0`);
      for (const k of Object.keys(f)) if (!["position", "scale", "rotation", "opacity", "blur", "color", "tracking"].includes(k)) errors.push(`${a}.from.${k}: unknown property`);
      if (!Object.keys(f).length) errors.push(`${a}.from: say what the letters start as, e.g. {"opacity": 0, "position": [0, 40]}`);
      return { name: r.name || `Reveal ${n + 1}`, unit, start: r.start ?? 0, stagger: r.stagger ?? 0.03, duration: r.duration ?? 0.5, reverse: !!r.reverse, out: !!r.out, ease: s[0] === "B" ? s.slice(1) : [0, 0, 1, 1], from: { ...f, color: f.color ? parseColor(f.color) : undefined, scale: typeof f.scale === "number" ? [f.scale, f.scale] : f.scale } };
    });
    const str = o.content, count = [0, [...str].length, [...str.replace(/\s/g, "")].length, str.split(/\s+/).filter(Boolean).length, str.split("\r").length];
    for (const r of o.reveals) {
      const n = count[r.unit], bouncy = r.ease[1] < -0.01 || r.ease[1] > 1.01 || r.ease[3] < -0.01 || r.ease[3] > 1.01;
      // One range selector sweeping across the text (two keys on Offset) works when the units do not overlap too much
      const width = n * r.stagger > 0 ? (100 * r.duration) / (n * r.stagger) : Infinity;
      if (n > 1 && !bouncy && r.duration > 0 && width <= 115 && r.start - r.stagger / 2 >= -0.5 / fps) {
        const w = Math.min(100, Math.round(width)), t0 = Math.max(0, T(r.start - r.stagger / 2, at)), t1 = T(r.start + (n - 0.5) * r.stagger + r.duration, at), v = r.reverse ? [100, -w] : [-w, 100];
        r.range = { width: w, shape: r.out !== r.reverse ? 3 : 2, low: r.ease[3] >= 0.95 ? Math.round((1 - r.ease[2]) * 100) : 0, high: r.ease[1] <= 0.05 ? Math.round(r.ease[0] * 100) : 0, offset: { k: [{ t: t0, v: v[0] }, { t: t1, v: v[1] }], s: [["L"]] } };
      } else if (n <= (plain ? 60 : 8)) {
        r.units = Array.from({ length: n }, (_, i) => { const st = r.start + (r.reverse ? n - 1 - i : i) * r.stagger, a = r.out ? 0 : 100, b = 100 - a, t0 = T(st, at), t1 = T(st + r.duration, at); return t1 > t0 ? { k: [{ t: t0, v: a }, { t: t1, v: b }], s: [["B", ...r.ease]] } : t0 > 0 ? { k: [{ t: 0, v: a }, { t: t0, v: b }], s: [["H"]] } : { v: b }; });
      } else if (plain) errors.push(`${at}: "${r.name}" would need ${n} animators without expressions; reveal by words or lines`);
    }
    return o;
  }

  const comps: any[] = [];
  const building = new Set<string>();
  function comp(name: string, def: any): void {
    if (comps.some((c) => c.name === name)) return;
    if (building.has(name)) { errors.push(`precomp "${name}" contains itself`); return; }
    building.add(name);
    until = def.duration ?? C.duration;
    const W = def.width ?? C.width, H = def.height ?? C.height, D = def.duration ?? C.duration;
    const ids = new Map<string, any>(); const layers: any[] = [];
    (def.layers || []).forEach((l: any, n: number) => {
      const at = `${name}.layers[${n}]${l.id ? `(${l.id})` : ""}`;
      for (const k of Object.keys(l)) if (!LAYER_KEYS.includes(k)) errors.push(`${at}.${k}: unknown key${near(k, LAYER_KEYS) ? `, did you mean "${near(k, LAYER_KEYS)}"?` : ""}`);
      const id = l.id || `layer${n + 1}`; if (ids.has(id)) errors.push(`${at}: duplicate id "${id}"`);
      const type = l.type || (l.shapes ? "shape" : l.text ? "text" : l.asset ? "footage" : l.comp ? "precomp" : "");
      if (!["shape", "text", "solid", "footage", "precomp", "null", "adjustment"].includes(type)) errors.push(`${at}.type: shape, text, solid, footage, precomp, null or adjustment`);
      if (l.blend && !BLEND.includes(l.blend)) errors.push(`${at}.blend: one of ${BLEND.join(", ")}`);
      const o: any = { id, name: l.name || id, type, in: l.in === undefined ? 0 : T(l.in, `${at}.in`), out: l.out === undefined ? D : T(l.out, `${at}.out`), start: l.start === undefined ? 0 : T(l.start, `${at}.start`), parent: l.parent, blend: l.blend || "normal", label: l.label, threeD: !!l.threeD || l.rotationX !== undefined || l.rotationY !== undefined || l.z !== undefined, motionBlur: !!l.motionBlur, hidden: !!l.hidden, guide: !!l.guide, comment: l.comment };
      if (o.out <= o.in) errors.push(`${at}: out must be after in`);
      if (o.threeD) warnings.push(`${at}: 3D rotation has no perspective in the preview; check it in After Effects`);
      if ((l.x !== undefined || l.y !== undefined) && l.position !== undefined) errors.push(`${at}: use position, or x and y, not both`);
      if (l.x !== undefined || l.y !== undefined || l.z !== undefined) { const p0 = Array.isArray(l.position) ? l.position : l.parent ? [0, 0] : [W / 2, H / 2]; if (l.position?.keys) errors.push(`${at}: animate x, y and z separately when z is used`); o.x = prop(l.x ?? p0[0], "num", `${at}.x`); o.y = prop(l.y ?? p0[1], "num", `${at}.y`); if (l.z !== undefined) o.z = prop(l.z, "num", `${at}.z`); }
      else o.position = prop(l.position ?? (l.parent ? [0, 0] : [W / 2, H / 2]), "position", `${at}.position`);
      if (l.anchor === "center") o.anchorCenter = true; else if (l.anchor !== undefined) o.anchor = prop(l.anchor, "spatial", `${at}.anchor`);
      o.scale = prop(l.scale ?? [100, 100], "vec", `${at}.scale`); o.rotation = prop(l.rotation ?? 0, "num", `${at}.rotation`); o.opacity = prop(l.opacity ?? 100, "num", `${at}.opacity`);
      if (l.rotationX !== undefined) o.rotationX = prop(l.rotationX, "num", `${at}.rotationX`); if (l.rotationY !== undefined) o.rotationY = prop(l.rotationY, "num", `${at}.rotationY`);
      if (type === "shape") o.shapes = (l.shapes || []).map((s: any, q: number) => shape(s, `${at}.shapes[${q}]`));
      if (type === "text") o.text = text(l.text || {}, `${at}.text`);
      if (type === "solid" || type === "adjustment") { o.size = l.size || [W, H]; o.color = parseColor(l.color ?? "#ffffff"); }
      if (type === "footage") { const a = assets.find((a) => a.id === l.asset); if (!a) errors.push(`${at}.asset: no asset "${l.asset}"`); o.asset = l.asset; }
      if (type === "precomp") { if (!compDefs[l.comp]) errors.push(`${at}.comp: no precomp "${l.comp}"`); else { comp(l.comp, compDefs[l.comp]); until = D; } o.comp = l.comp; }
      if (l.masks) o.masks = l.masks.map((m: any, q: number) => { const p = prop(m.path, "path", `${at}.masks[${q}].path`); return { name: m.name || `Mask ${q + 1}`, path: p.k ? { ...p, k: p.k.map((k) => ({ t: k.t, v: { ...k.v[0], c: true } })) } : { v: { ...p.v[0], c: true } }, mode: m.mode || "add", feather: prop(m.feather ?? [0, 0], "vec", `${at}.masks[${q}].feather`), opacity: prop(m.opacity ?? 100, "num", `${at}.masks[${q}].opacity`), expansion: prop(m.expansion ?? 0, "num", `${at}.masks[${q}].expansion`) }; });
      if (l.effects) o.effects = l.effects.map((e: any, q: number) => effect(e, `${at}.effects[${q}]`)).filter(Boolean);
      if (l.matte) o.matte = { layer: l.matte.layer ?? l.matte, mode: l.matte.mode || "alpha" };
      if (l.clip) {
        if (l.matte) errors.push(`${at}: use clip or matte, not both`);
        const c = l.clip.rect ? { position: [l.clip.rect[0] + l.clip.rect[2] / 2, l.clip.rect[1] + l.clip.rect[3] / 2], size: [l.clip.rect[2], l.clip.rect[3]], radius: l.clip.radius } : l.clip;
        const mid = `${id}__clip`; const a2 = `${at}.clip`;
        const m = { id: mid, name: `${o.name} - clip`, type: "shape", in: o.in, out: o.out, start: 0, parent: l.parent, blend: "normal", label: l.label, isMatte: true, position: prop(c.position, "position", `${a2}.position`), scale: { v: [100, 100] }, rotation: { v: 0 }, opacity: { v: 100 }, shapes: [shape({ name: "Clip", rect: { size: c.size, radius: c.radius ?? 0 }, fill: "#ffffff" }, a2)] };
        o.matte = { layer: mid, mode: "alpha" }; layers.push(m); ids.set(mid, m);
      }
      layers.push(o); ids.set(id, o);
    });
    for (const l of layers) {
      if (l.parent) { const p = ids.get(l.parent); if (!p) errors.push(`${name}(${l.id}).parent: no layer "${l.parent}"`); else { let q = p, hops = 0; while (q && hops++ < 99) { if (q === l) { errors.push(`${name}(${l.id}): parenting loop`); break; } q = ids.get(q.parent); } } }
      if (l.matte) { const m = ids.get(l.matte.layer); if (!m) errors.push(`${name}(${l.id}).matte: no layer "${l.matte.layer}"`); else m.isMatte = true; if (!["alpha", "alphaInverted", "luma", "lumaInverted"].includes(l.matte.mode)) errors.push(`${name}(${l.id}).matte.mode: alpha, alphaInverted, luma or lumaInverted`); }
    }
    comps.push({ name, width: W, height: H, duration: D, fps, background: parseColor(def.background ?? C.background ?? "#000000"), motionBlur: layers.some((l) => l.motionBlur), markers: (def.markers || []).map((m: any) => ({ t: T(m.t, `${name}.markers`), name: String(m.name ?? "") })), layers });
    building.delete(name);
  }
  const main = C.name || "Main";
  comp(main, { ...C, layers: scene.layers, markers: scene.markers });
  for (const k of Object.keys(compDefs)) if (!comps.some((c) => c.name === k)) warnings.push(`precomp "${k}" is never used`);
  const dup = assets.map((a) => a.src.split(/[\\/]/).pop()!);
  assets.forEach((a, n) => { a.file = dup.indexOf(dup[n]) === n ? dup[n] : `${a.id}_${dup[n]}`; });
  if (errors.length) throw new Error(`scene has ${errors.length} problem(s):\n- ` + errors.join("\n- "));
  return { comps, assets, controls: plain ? [] : controls, warnings, main };
}

export function loadScene(path: string): Compiled { return compile(JSON.parse(readFileSync(path, "utf8")), dirname(resolve(path))); }
