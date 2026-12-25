// Turn a measured curve into the fewest keyframes that reproduce it: the "keys" of a scene.json property.
import { load, options, toNumber } from "./kit.ts";
import { EASE, bezierAt } from "./scene.ts";

const HELP = `
fit.ts: motion curve -> editable keyframes.

  bun fit.ts --track <track.json> --selector <element> --prop <p[,p2]> [options]
  bun fit.ts --series '[[t_ms, value], ...]' [options]

  --prop       x y w h cx cy mx my angle opacity (measure.ts)
               two properties ("cx,cy") give [x, y] keys when they move together, or separate x and y otherwise
  --tol P      allowed error in % of the total change, default 1.5
  --noise V    allowed error in the value's own unit, default 0.6 (0.02 for opacity and scale)
  --from-ms T --to-ms T   only this part of the curve
  --max-keys N accept at most N keys per move, default 4. The tolerance is widened step by step (to 4x) to get there
  --exact V    print measured decimals instead of whole pixels, percent and degrees
  --mul N --add N         convert units on the way out (opacity: --mul 100)
  --origin T   subtract T seconds from every key time

A pause inside a move becomes ONE key with a flat graph when that is close enough, the way an editor would do it.
Prints the keys as JSON to paste into a scene.json, plus the error of the fit.
`;
const a = options(HELP); if (!a.track && !a.series) { console.error("give --track <track.json> --selector <element>, or --series"); process.exit(1); }
type P = [number, number];
const props = String(a.prop ?? "value").split(","), lo = toNumber(a["from-ms"], -Infinity), hi = toNumber(a["to-ms"], Infinity);
const series: P[][] = props.map((p) => {
  if (a.series) return JSON.parse(String(a.series));
  const out: P[] = []; for (const s of load(String(a.track)).samples) { const e = s.els?.[String(a.selector)]; if (!e || (e.cut && /^(x|y|w|h|cx|cy|mx|my|angle)$/.test(p))) continue; const all: any = { ...e, cx: e.cx ?? e.x + e.w / 2, cy: e.cy ?? e.y + e.h / 2 }; if (typeof all[p] !== "number") throw new Error(`no property "${p}"`); out.push([s.t, all[p]]); }
  return out;
}).map((s) => s.filter(([t]) => t >= lo && t <= hi));
if (series[0].length < 3) { console.error("not enough samples for that element"); process.exit(1); }
const mul = toNumber(a.mul, 1), add = toNumber(a.add, 0), origin = toNumber(a.origin, 0);

function fitBezier(pts: P[], flat = false): { b: number[]; err: number } { // pts normalised to 0..1 in time and value
  const cost = (b: number[]) => { if (b[0] < 0 || b[0] > 1 || b[2] < 0 || b[2] > 1 || Math.abs(b[1]) > 3 || Math.abs(b[3]) > 3 || (flat && (b[1] < 0 || b[1] > 1 || b[3] < 0 || b[3] > 1))) return 1e3; let s = 0; for (const [x, y] of pts) s += (bezierAt(b, x) - y) ** 2; return s / pts.length; };
  let best = { b: [1 / 3, 1 / 3, 2 / 3, 2 / 3], c: cost([1 / 3, 1 / 3, 2 / 3, 2 / 3]) };
  for (const start of [EASE["easy-ease"], EASE.easeOutQuint, EASE.easeInCubic, EASE.easeInOutQuart, EASE.easeOutBack]) {
    let S = [start.slice(), ...[0, 1, 2, 3].map((i) => start.map((v, k) => (k === i ? v + (v > 0.6 ? -0.2 : 0.2) : v)))].map((b) => ({ b, c: cost(b) })); // Nelder-Mead
    for (let it = 0; it < 220; it++) {
      S.sort((p, q) => p.c - q.c); if (S[4].c - S[0].c < 1e-10) break; const c = [0, 1, 2, 3].map((k) => (S[0].b[k] + S[1].b[k] + S[2].b[k] + S[3].b[k]) / 4), at = (f: number) => { const b = c.map((v, k) => v + f * (S[4].b[k] - v)); return { b, c: cost(b) }; };
      const r = at(-1); if (r.c < S[0].c) { const e = at(-2); S[4] = e.c < r.c ? e : r; } else if (r.c < S[3].c) S[4] = r; else { const k = at(r.c < S[4].c ? -0.5 : 0.5); if (k.c < Math.min(r.c, S[4].c)) S[4] = k; else S = S.map((p, i) => { if (!i) return p; const b = p.b.map((v, q) => (v + S[0].b[q]) / 2); return { b, c: cost(b) }; }); }
    }
    S.sort((p, q) => p.c - q.c); if (S[0].c < best.c) best = S[0];
  }
  return { b: best.b, err: Math.max(...pts.map(([x, y]) => Math.abs(bezierAt(best.b, x) - y))) };
}
let early = false;
type K = { t: number; v: number; ease?: any };
function solve(s: P[], tolV: number, floor0 = false): { keys: K[]; err: number } {
  const memo = new Map<string, { b: number[] | null; err: number }>();
  const seg = (i: number, j: number) => {
    const id = i + "," + j; let r = memo.get(id); if (r) return r;
    const [t0, v0] = s[i], [t1, v1] = s[j], dv = v1 - v0, dt = t1 - t0; const lin = Math.max(...s.slice(i, j + 1).map(([t, v]) => Math.abs(v0 + (dv * (t - t0)) / dt - v)));
    if (lin <= tolV * 0.5 || j - i < 2) r = { b: null, err: lin };
    else if (Math.abs(dv) < tolV * 2) r = { b: null, err: lin };
    else { const f = fitBezier(s.slice(i, j + 1).map(([t, v]) => [(t - t0) / dt, (v - v0) / dv])); r = { b: f.b, err: f.err * Math.abs(dv) }; if (lin <= tolV && lin < r.err * 1.5) r = { b: null, err: lin }; }
    memo.set(id, r); return r;
  };
  const rec = (i: number, j: number): number[] => {
    if (seg(i, j).err <= tolV || j - i < 3) return [i, j];
    // try splits: turning points first, then evenly spaced, keep the one whose worse half fits best
    const c = new Set<number>(); let mx = i, mn = i; for (let k = i; k <= j; k++) { if (s[k][1] > s[mx][1]) mx = k; if (s[k][1] < s[mn][1]) mn = k; } for (const k of [mx, mn]) if (k > i + 1 && k < j - 1) c.add(k);
    for (let q = 1; q < 10; q++) c.add(Math.round(i + ((j - i) * q) / 10));
    let best = -1, score = Infinity; for (const k of c) { if (k <= i || k >= j) continue; const e = Math.max(seg(i, k).err, seg(k, j).err) * (k === mx || k === mn ? 0.6 : 1); if (e < score) { score = e; best = k; } }
    return [...rec(i, best), ...rec(best, j).slice(1)];
  };
  // moving stretches and rests are fitted separately, so holds become clean keys
  const rest = tolV * 0.35, n = s.length - 1, still: [number, number][] = [];
  for (let i = 0; i < n; ) { let j = i, a0 = s[i][1], b0 = s[i][1]; while (j < n && Math.max(b0, s[j + 1][1]) - Math.min(a0, s[j + 1][1]) <= rest * 2) { j++; a0 = Math.min(a0, s[j][1]); b0 = Math.max(b0, s[j][1]); } if (j - i >= 4 || (j > i && (i === 0 || j === n))) { still.push([i, j]); i = j; } else i++; }
  // two rests in a row are really a slow drift: only the longer one is a rest
  for (let k = 1; k < still.length; ) { if (still[k][0] === still[k - 1][1]) { still.splice(still[k][1] - still[k][0] >= still[k - 1][1] - still[k - 1][0] ? k - 1 : k, 1); k = Math.max(1, k - 1); } else k++; }
  const keys: K[] = [{ t: s[0][0] / 1000, v: s[0][1] }]; let err = 0;
  const mean = (i: number, j: number) => { let q = 0; for (let k = i; k <= j; k++) q += s[k][1]; return q / (j - i + 1); };
  const put = (t: number, v: number, ease?: any) => { const last = keys[keys.length - 1]; if (Math.abs(last.t - t) < 1e-6) last.v = v; else { keys.push({ t, v }); } if (ease !== undefined) keys[keys.length - 2].ease = ease; };
  const move = (i: number, j: number, before: [number, number] | null, after: [number, number] | null) => {
    // First ask whether one well-known easing explains the whole move. Long tails and slow starts hide inside the
    // rests on both sides, and an element that fades in is already moving when it first becomes visible.
    const dt = s[1][0] - s[0][0], span = j - i, v1 = after ? mean(Math.max(after[0], after[1] - 5), after[1]) : s[j][1]; let best: any = null;
    const starts = before ? Array.from({ length: Math.min(8, i - before[0] + 1) }, (_, k) => s[i][0] - k * dt) : i === 0 ? Array.from({ length: 7 }, (_, k) => s[0][0] - k * dt * 0.5) : [s[i][0]];
    const ends = after ? s.slice(j, Math.min(after[1], j + Math.ceil(span * 1.4) + 2) + 1).map((q) => q[0]) : [s[j][0]];
    if (span >= 3) for (const t0 of starts) for (const t1 of ends) for (const [name, b] of Object.entries({ linear: [1 / 3, 1 / 3, 2 / 3, 2 / 3], ...EASE })) {
      const w: P[] = s.filter(([t]) => t >= Math.min(t0, s[i][0]) - 1e-6 && t <= t1 + dt * 3), e = w.map(([t]) => bezierAt(b, (t - t0) / (t1 - t0)));
      let v0 = before ? mean(before[0], Math.max(before[0], Math.min(i, before[0] + 5))) : s[i][1];
      if (!before && i === 0) { let A = 0, B = 0; w.forEach(([, v], k) => { const q = 1 - e[k]; A += q * q; B += q * (v - v1); }); if (A > 0) v0 = v1 + B / A; if (floor0 && v0 < 0) v0 = 0; }
      let sq = 0, m = 0; w.forEach(([, v], k) => { const d = Math.abs(v0 + (v1 - v0) * e[k] - v); sq += d * d; m = Math.max(m, d); });
      const r = Math.sqrt(sq / w.length); if (!best || r < best.r) best = { r, m, t0, t1, v0, name };
    }
    if (best && best.m <= tolV) { err = Math.max(err, best.m); if (best.t0 < s[0][0]) { keys[0] = { t: best.t0 / 1000, v: best.v0 }; early = true; } else put(best.t0 / 1000, best.v0); put(best.t1 / 1000, v1, best.name === "linear" ? undefined : best.name); return; }
    let idx = rec(i, j); for (let k = 1; k < idx.length - 1; ) { if (seg(idx[k - 1], idx[k + 1]).err <= tolV) idx.splice(k, 1); else k++; }
    put(s[i][0] / 1000, s[i][1]);
    for (let k = 1; k < idx.length; k++) { const r = seg(idx[k - 1], idx[k]); err = Math.max(err, r.err); put(s[idx[k]][0] / 1000, s[idx[k]][1], r.b ? nameOf(r.b) : undefined); }
  };
  let at = 0, prev: [number, number] | null = null;
  for (const r of [...still, null]) {
    const to = r ? r[0] : n; if (to > at) move(at, to, prev, r);
    if (r) { const v = mean(r[0], r[1]), last = keys[keys.length - 1]; if (at === 0 && r[0] === 0) keys[0].v = v; else if (s[r[1]][0] / 1000 > last.t && r[1] < n) put(s[r[1]][0] / 1000, last.v); at = r[1]; prev = r; }
  }
  const K = keys.filter((k, i) => !(i && i < keys.length - 1 && k.v === keys[i - 1].v && keys[i + 1].v === k.v));
  err = 0; for (const [ms, v] of s) { // honest error: the finished keys against every sample
    const t = ms / 1000; let q = K[0].v; const m = K.length - 1; if (t >= K[m].t) q = K[m].v; else if (t > K[0].t) { let k = 0; while (K[k + 1].t <= t) k++; const e = K[k].ease, x = (t - K[k].t) / (K[k + 1].t - K[k].t); q = K[k].v + (K[k + 1].v - K[k].v) * (e ? bezierAt(Array.isArray(e) ? e : EASE[e], x) : x); }
    err = Math.max(err, Math.abs(q - v)); }
  return { keys: K, err };
}
// ---- human pass: fewer keys, cleaner graphs ----
/** graph between two keys. First a plain eased graph (speed 0 at both keys, only the influence differs), then a free one */
function graph(s: P[], a: K, b: K, tolV = 0): { ease: any; err: number } {
  const dv = b.v - a.v, pts = s.filter(([t]) => t >= a.t * 1000 - 1e-6 && t <= b.t * 1000 + 1e-6).map(([t, v]) => [(t / 1000 - a.t) / (b.t - a.t), (v - a.v) / dv] as P);
  if (Math.abs(dv) < 1e-9 || !pts.length) return { ease: undefined, err: Math.max(0, ...s.filter(([t]) => t >= a.t * 1000 && t <= b.t * 1000).map(([, v]) => Math.abs(v - a.v))) };
  const err = (q: number[]) => Math.max(...pts.map(([x, y]) => Math.abs(bezierAt(q, x) - y))) * Math.abs(dv); let best = { ease: undefined as any, err: err([1 / 3, 1 / 3, 2 / 3, 2 / 3]) };
  const cand: number[][] = []; for (let o = 0; o <= 100; o += 10) for (let i = 0; i <= 100; i += 10) cand.push([o / 100, 0, 1 - i / 100, 1]);
  let e = { q: cand[0], err: Infinity }; for (const q of cand) { const r = err(q); if (r < e.err) e = { q, err: r }; }
  for (const o of [-5, 0, 5]) for (const i of [-5, 0, 5]) { const q = [Math.min(1, Math.max(0, +(e.q[0] + o / 100).toFixed(2))), 0, Math.min(1, Math.max(0, +(e.q[2] + i / 100).toFixed(2))), 1], r = err(q); if (r < e.err) e = { q, err: r }; }
  if (e.err < best.err * 0.9) best = { ease: nameOf(e.q), err: e.err };
  if (best.err <= tolV * 1.6) return best; // clean and close enough: easy to read in the Graph Editor
  const past = Math.max(...pts.map(([, y]) => Math.max(y - 1, -y))) * Math.abs(dv) > Math.max(tolV, 1e-6); // only bend past a key when the motion really does
  const free = fitBezier(pts, !past); if (free.err * Math.abs(dv) < best.err * 0.6) best = { ease: nameOf(free.b), err: free.err * Math.abs(dv) };
  return best;
}
function mergePauses(s: P[], r: { keys: K[]; err: number }, tolV: number) {
  const K = r.keys.map((k) => ({ ...k })), dt = (s[1][0] - s[0][0]) / 1000; let err = r.err;
  for (let i = 1; i + 2 < K.length; i++) {
    if (Math.abs(K[i].v - K[i + 1].v) > tolV) continue; let best: any = null; const v = (K[i].v + K[i + 1].v) / 2;
    for (let t = K[i].t; t <= K[i + 1].t + 1e-6; t += dt) { const m = { t, v }, A = graph(s, K[i - 1], m, tolV), B = graph(s, m, K[i + 2], tolV), e = Math.max(A.err, B.err); if (!best || e < best.e) best = { e, m, A, B }; }
    if (best && best.e <= Math.max(tolV, PAUSE * Math.abs(K[i + 2].v - K[i - 1].v || 1))) { K[i - 1].ease = best.A.ease; K.splice(i, 2, { ...best.m, ease: best.B.ease }); err = Math.max(err, best.e); merged++; }
  }
  return { keys: K, err };
}
/** drop keys that only mark standing still at the ends, then slide each key to the frame where a clean graph fits best */
function settle(s: P[], r: { keys: K[]; err: number }, tolV: number) {
  const K = r.keys.map((k) => ({ ...k })), dt = (s[1][0] - s[0][0]) / 1000, near = (a: K, b: K) => Math.abs(a.v - b.v) <= tolV * 0.7;
  const med = (q: P[]) => q.map((p) => p[1]).sort((x, y) => x - y)[q.length >> 1];
  if (K.length > 2 && near(K[0], K[1])) K.shift(); if (K.length > 2 && near(K[K.length - 1], K[K.length - 2])) { K.pop(); delete K[K.length - 1].ease; }
  if (K.length < 2) return r;
  const lead = s.filter(([t]) => t <= K[0].t * 1000 + 1e-6), tail = s.filter(([t]) => t >= K[K.length - 1].t * 1000 - 1e-6); if (lead.length > 3) K[0].v = med(lead); if (tail.length > 3) K[K.length - 1].v = med(tail);
  if (r.err <= tolV * 0.3 && K.length === r.keys.length) return r; // already an exact, named answer
  const cost = (i: number, k: K) => (i ? graph(s, K[i - 1], k, tolV).err : Math.max(0, ...s.filter(([t]) => t <= k.t * 1000).map(([, v]) => Math.abs(v - k.v)))) ** 2 + (i < K.length - 1 ? graph(s, k, K[i + 1], tolV).err : Math.max(0, ...s.filter(([t]) => t >= k.t * 1000).map(([, v]) => Math.abs(v - k.v)))) ** 2;
  for (let pass = 0; pass < 3; pass++) K.forEach((k, i) => { let b = { c: cost(i, k), t: k.t }; for (let d = -4; d <= 4; d++) { const t = k.t + d * dt; if (!d || t < s[0][0] / 1000 - 1e-6 || t > s[s.length - 1][0] / 1000 + 1e-6 || (i && t <= K[i - 1].t + 2 * dt) || (i < K.length - 1 && t >= K[i + 1].t - 2 * dt)) continue; const c = cost(i, { ...k, t }); if (c < b.c * 0.97) b = { c, t }; } k.t = b.t; });
  let err = 0; for (let i = 0; i + 1 < K.length; i++) { const g = graph(s, K[i], K[i + 1], tolV); K[i].ease = g.ease; err = Math.max(err, g.err); }
  return err <= Math.max(tolV, r.err) * 1.3 ? { keys: K, err } : r;
}
const PAUSE = 0.04; let merged = 0;
const busiest = (K: K[]) => { let run = 1, w = 1; for (let i = 1; i < K.length; i++) { run = Math.abs(K[i].v - K[i - 1].v) < 1e-6 ? 1 : run + 1; w = Math.max(w, run); } return w; };
function human(s: P[], tolV: number, floor0 = false) {
  const max = toNumber(a["max-keys"], 4); const go = (q: number) => settle(s, mergePauses(s, solve(s, q, floor0), q), q); let r = go(tolV), k = 1;
  while (busiest(r.keys) > max && k < 4) { k *= 1.4; early = false; merged = 0; r = go(tolV * k); }
  if (busiest(r.keys) > max) console.log(`note: still ${busiest(r.keys)} keys in one move. It is probably two moves, or the measurement jumps: look at the frames and use --from-ms / --to-ms`);
  return r;
}
function nameOf(b: number[]): any { let best = "", e = Infinity; for (const [n, q] of Object.entries(EASE)) { let m = 0; for (let x = 0.05; x < 1; x += 0.05) m = Math.max(m, Math.abs(bezierAt(q, x) - bezierAt(b, x))); if (m < e) { e = m; best = n; } } return e < 0.012 ? best : b.map((v) => +v.toFixed(3)); }
function tolOf(s: P[], p: string) { const r = Math.max(...s.map((q) => q[1])) - Math.min(...s.map((q) => q[1])); return Math.max((toNumber(a.tol, 1.5) / 100) * r, toNumber(a.noise, /opacity|scale/.test(p) ? 0.02 : 0.6)); }
const small = props.some((p) => /opacity|scale/.test(p)) && Math.abs(mul) < 10;
const tidy = (x: number) => (a.exact ? +x.toFixed(3) : small ? +x.toFixed(2) : Math.round(x) + 0); // editors type whole numbers
const show = (r: { keys: K[] }, vals?: (v: number) => number[]) => { let k = r.keys; if (k.every((q) => q.v === k[0].v)) k = [k[0]]; if (k.length > 1 && Math.abs(k[1].v - k[0].v) < 1e-9 + 0) k = k.slice(1); return { keys: k.map((q) => ({ t: +(q.t - origin).toFixed(4), v: vals ? vals(q.v).map((x) => tidy(x)) : tidy(q.v * mul + add), ...(q.ease ? { ease: q.ease } : {}) })) }; };
const inWords = (o: any) => o.keys.slice(0, -1).map((k: any, i: number) => { const b = Array.isArray(k.ease) ? k.ease : EASE[k.ease]; return `key ${i + 1} -> ${i + 2}: ${b ? `leaves at ${Math.round(b[0] * 100)}% influence, arrives at ${Math.round((1 - b[2]) * 100)}%` : "constant speed"}`; }).join("; ");
const print = (label: string, o: any, err: number, unit = "") => console.log(`${label}  (${o.keys.length} key${o.keys.length > 1 ? "s" : ""}, worst error ${err.toFixed(2)}${unit})\n  ${JSON.stringify(o)}${o.keys.length > 1 ? `\n  graph: ${inWords(o)}` : ""}${merged ? "\n  a pause was put into one key with a flat graph" : ""}`);
if (props.length === 2) {
  const [X, Y] = series, d = (s: P[]) => { let far = s[0]; for (const p of s) if (Math.abs(p[1] - s[0][1]) > Math.abs(far[1] - s[0][1])) far = p; return far[1] - s[0][1]; }; const dx = d(X), dy = d(Y), L = Math.hypot(dx, dy) || 1, ux = dx / L, uy = dy / L;
  const off = Math.max(...X.map((p, i) => Math.abs(-(p[1] - X[0][1]) * uy + (Y[i][1] - Y[0][1]) * ux))); const tol = Math.max(tolOf(X, props[0]), tolOf(Y, props[1]));
  if (off <= tol * 1.5) { const r = human(X.map((p, i) => [p[0], (p[1] - X[0][1]) * ux + (Y[i][1] - Y[0][1]) * uy]), tol); print("position", show(r, (v) => [(X[0][1] + v * ux) * mul + add, (Y[0][1] + v * uy) * mul + add]), r.err, " px"); if (early) console.log("note: it was already moving when it became visible; the first key is extrapolated"); process.exit(0); }
  console.log(`x and y do not move along one line (off by ${off.toFixed(1)} px): use separate "x" and "y"`);
}
props.forEach((p, i) => { const r = human(series[i], tolOf(series[i], p), /^(w|h|opacity|scale)$/.test(p)); print(p, show(r), r.err * Math.abs(mul)); });
if (early) console.log("note: it was already moving when it became visible; the first key is extrapolated");
