// A strict stand-in for the parts of After Effects the runtime uses. It knows the real match names, value types and
// keyframe maths (speed/influence), throws on anything else, and invalidates references the way After Effects does.
import vm from "node:vm"; import { readFileSync, existsSync } from "node:fs"; import { dirname, join, basename } from "node:path";
const PVT = Object.fromEntries("NO_VALUE ThreeD_SPATIAL ThreeD TwoD_SPATIAL TwoD OneD COLOR CUSTOM_VALUE MARKER LAYER_INDEX MASK_INDEX SHAPE TEXT_DOCUMENT".split(" ").map((k, i) => [k, 6412 + i]));
const KIT = { LINEAR: 1, BEZIER: 2, HOLD: 3 }, COLOR_SPEED = 255;
export function runInMockAE(jsx, { modern = true, opts = {} } = {}) {
  const src = readFileSync(jsx, "utf8"); const state = { saved: null, alerts: [], files: {}, stills: [], comps: [] };
  const assert = (c, m) => { if (!c) throw new Error("After Effects error: " + m); };
  class KeyframeEase { constructor(s, i) { assert(Number.isFinite(s), "speed " + s); assert(i >= 0.1 && i <= 100, "influence out of range " + i); this.speed = s; this.influence = i; } }
  class Shape { constructor() { this.vertices = []; this.inTangents = []; this.outTangents = []; this.closed = true; } }
  const solve = (x1, y1, x2, y2, x) => { let lo = 0, hi = 1, u = x; for (let n = 0; n < 50; n++) { u = (lo + hi) / 2; const X = 3 * (1 - u) ** 2 * u * x1 + 3 * (1 - u) * u * u * x2 + u ** 3; X < x ? lo = u : hi = u; } return 3 * (1 - u) ** 2 * u * y1 + 3 * (1 - u) * u * u * y2 + u ** 3; };
  class Prop {
    constructor(match, type, value, o = {}) { Object.assign(this, { matchName: match, propertyValueType: PVT[type], _v: value, _k: [], name: match, hasMin: o.min !== undefined, hasMax: o.max !== undefined, minValue: o.min, maxValue: o.max, _x: "" }); }
    _ok() { let p = this; while (p) { assert(!p._dead, `Object is invalid (${this.matchName})`); p = p._parent; } assert(!this._hidden, `cannot use hidden property ${this.matchName}`); }
    _chk(v) {
      const T = this.propertyValueType, n = { [PVT.OneD]: 0, [PVT.TwoD]: 2, [PVT.TwoD_SPATIAL]: 2, [PVT.ThreeD]: 3, [PVT.ThreeD_SPATIAL]: 3 }[T];
      if (n === 0) assert(typeof v === "number" && Number.isFinite(v), `${this.matchName} wants a number, got ${JSON.stringify(v)}`); else if (n) assert(v && v.length === n && [...v].every(Number.isFinite), `${this.matchName} wants ${n} numbers, got ${JSON.stringify(v)}`);
      else if (T === PVT.COLOR) assert(v.length === 3 || v.length === 4, `${this.matchName} wants a colour`); else if (T === PVT.SHAPE) assert(v instanceof Shape && v.vertices.length === v.inTangents.length && v.vertices.length === v.outTangents.length, "bad Shape");
      if (n === 0 && this.hasMin && v < this.minValue - 1e-6 || n === 0 && this.hasMax && v > this.maxValue + 1e-6) assert(false, `${this.matchName}: ${v} is out of range`);
    }
    get value() { this._ok(); return this._v; } get numKeys() { return this._k.length; }
    setValue(v) { this._ok(); assert(!this._k.length, "setValue on a keyframed property " + this.matchName); this._chk(v); this._v = v; }
    setValueAtTime(t, v) { this._ok(); this._chk(v); const e = this._k.find((k) => Math.abs(k.t - t) < 1e-6); if (e) { e.v = v; return; } this._k.push({ t, v, i: null, o: null, ti: 1, to: 1, auto: true }); this._k.sort((a, b) => a.t - b.t); }
    _key(n) { this._ok(); assert(n >= 1 && n <= this._k.length, "no key " + n); return this._k[n - 1]; }
    _sp() { assert([PVT.TwoD_SPATIAL, PVT.ThreeD_SPATIAL].includes(this.propertyValueType), this.matchName + " is not spatial"); }
    setSpatialAutoBezierAtKey(n, b) { this._sp(); this._key(n).auto = b; } setSpatialContinuousAtKey(n) { this._sp(); this._key(n); } setRovingAtKey(n) { this._sp(); }
    setSpatialTangentsAtKey(n, i, o) { this._sp(); const d = this.propertyValueType === PVT.TwoD_SPATIAL ? 2 : 3; assert(i.length === d && o.length === d, "tangent size"); Object.assign(this._key(n), { st: i, so: o }); }
    setTemporalContinuousAtKey(n) { this._key(n); } setTemporalAutoBezierAtKey(n) { this._key(n); }
    setTemporalEaseAtKey(n, i, o) { const d = { [PVT.TwoD]: 2, [PVT.ThreeD]: 3 }[this.propertyValueType] ?? 1; assert(i.length === d && o.length === d, `${this.matchName} wants ${d} eases`); if (this._isSp()) for (const e of [...i, ...o]) assert(e.speed >= -1e-9, "spatial speed cannot be negative"); Object.assign(this._key(n), { i: [...i], o: [...o], ti: KIT.BEZIER, to: KIT.BEZIER }); }
    setInterpolationTypeAtKey(n, i, o) { const k = this._key(n); k.ti = i; k.to = o ?? i; }
    _isSp() { return [PVT.TwoD_SPATIAL, PVT.ThreeD_SPATIAL].includes(this.propertyValueType); }
    valueAtTime(t) {
      this._ok(); const K = this._k; if (!K.length) return this._v; if (t <= K[0].t) return K[0].v; if (t >= K.at(-1).t) return K.at(-1).v; let j = 0; while (K[j + 1].t <= t) j++; const a = K[j], b = K[j + 1], dt = b.t - a.t, x = (t - a.t) / dt; if (a.to === KIT.HOLD) return a.v;
      const y = (d, total) => { if (a.to === KIT.LINEAR && b.ti === KIT.LINEAR || !total) return x; const s1 = a.to === KIT.LINEAR ? total / dt : a.o[d].speed, i1 = a.to === KIT.LINEAR ? 1 / 3 : a.o[d].influence / 100, s2 = b.ti === KIT.LINEAR ? total / dt : b.i[d].speed, i2 = b.ti === KIT.LINEAR ? 1 / 3 : b.i[d].influence / 100; return solve(i1, s1 * i1 * dt / total, 1 - i2, 1 - s2 * i2 * dt / total, x); };
      const mix = (p, q, w) => p + (q - p) * w; if (typeof a.v === "number") return mix(a.v, b.v, y(0, b.v - a.v)); if (a.v instanceof Shape) { const w = y(0, 1), s = new Shape(); s.vertices = a.v.vertices.map((p, n) => p.map((q, d) => mix(q, b.v.vertices[n][d], w))); return s; }
      const D = Math.hypot(...[...a.v].slice(0, 3).map((p, n) => b.v[n] - p)); if (this._isSp()) { const w = y(0, D); return [...a.v].map((p, n) => mix(p, b.v[n], w)); } if (this.propertyValueType === PVT.COLOR) { const w = y(0, D * COLOR_SPEED); return [...a.v].map((p, n) => mix(p, b.v[n], w)); }
      return [...a.v].map((p, n) => mix(p, b.v[n], y(n, b.v[n] - p)));
    }
    set expression(s) { this._ok(); try { new vm.Script("(function(){" + s.replace(/\[a, a, a\]$/, "return [a,a,a]") + "})"); } catch (e) { assert(false, "expression: " + e.message); } const m = s.match(/comp\(("(?:[^"\\]|\\.)+")\)\.layer\(("[^"]+")\)\.effect\(("[^"]+")\)/)?.map((q, i) => (i ? JSON.parse(q) : q)); if (m) { const c = state.comps.find((c) => c.name === m[1]); assert(c && c._l.find((l) => l.name === m[2])?.fx._c.find((f) => f.name === m[3]), "expression points at something missing: " + s); } this._x = s; } get expression() { return this._x; }
    get canSetExpression() { return true; }
  }
  // ---- property tree, by match name
  const P = (t, v, o) => ({ t, v, o }), pct = P("OneD", 100, { min: 0, max: 100 }), white = [1, 1, 1, 1];
  const TREE = {
    "ADBE Vector Shape - Rect": { "ADBE Vector Shape Direction": P("OneD", 1), "ADBE Vector Rect Size": P("TwoD", [100, 100]), "ADBE Vector Rect Position": P("TwoD_SPATIAL", [0, 0]), "ADBE Vector Rect Roundness": P("OneD", 0, { min: 0 }) },
    "ADBE Vector Shape - Ellipse": { "ADBE Vector Ellipse Size": P("TwoD", [100, 100]), "ADBE Vector Ellipse Position": P("TwoD_SPATIAL", [0, 0]) }, "ADBE Vector Shape - Group": { "ADBE Vector Shape": P("SHAPE", null) },
    "ADBE Vector Filter - Trim": { "ADBE Vector Trim Start": P("OneD", 0, { min: 0, max: 100 }), "ADBE Vector Trim End": pct, "ADBE Vector Trim Offset": P("OneD", 0) },
    "ADBE Vector Graphic - Stroke": { "ADBE Vector Stroke Color": P("COLOR", white), "ADBE Vector Stroke Opacity": pct, "ADBE Vector Stroke Width": P("OneD", 2, { min: 0 }), "ADBE Vector Stroke Line Cap": P("OneD", 1, { min: 1, max: 3 }), "ADBE Vector Stroke Line Join": P("OneD", 1, { min: 1, max: 3 }), "ADBE Vector Stroke Dashes": Object.fromEntries(["Dash 1", "Gap 1", "Dash 2", "Gap 2", "Dash 3", "Gap 3", "Offset"].map((n) => ["ADBE Vector Stroke " + n, { add: 1, ...P("OneD", 0) }])) },
    "ADBE Vector Graphic - Fill": { "ADBE Vector Fill Color": P("COLOR", white), "ADBE Vector Fill Opacity": pct, "ADBE Vector Fill Rule": P("OneD", 1, { min: 1, max: 2 }) },
    "ADBE Vector Group": { "ADBE Vectors Group": "indexed", "ADBE Vector Transform Group": { "ADBE Vector Anchor": P("TwoD_SPATIAL", [0, 0]), "ADBE Vector Position": P("TwoD_SPATIAL", [0, 0]), "ADBE Vector Scale": P("TwoD", [100, 100]), "ADBE Vector Skew": P("OneD", 0), "ADBE Vector Rotation": P("OneD", 0), "ADBE Vector Group Opacity": pct } },
    "ADBE Text Animator": { "ADBE Text Selectors": "indexed", "ADBE Text Animator Properties": { "ADBE Text Position 3D": { add: 1, ...P("ThreeD_SPATIAL", [0, 0, 0]) }, "ADBE Text Scale 3D": { add: 1, ...P("ThreeD", [100, 100, 100]) }, "ADBE Text Rotation": { add: 1, ...P("OneD", 0) }, "ADBE Text Opacity": { add: 1, ...pct }, "ADBE Text Blur": { add: 1, ...P("TwoD", [0, 0]) }, "ADBE Text Fill Color": { add: 1, ...P("COLOR", white) }, "ADBE Text Tracking Amount": { add: 1, ...P("OneD", 0) } } },
    "ADBE Text Expressible Selector": { "ADBE Text Range Type2": P("OneD", 1, { min: 1, max: 4 }), "ADBE Text Expressible Amount": P("ThreeD", [100, 100, 100]) },
    "ADBE Text Selector": { "ADBE Text Percent Start": P("OneD", 0), "ADBE Text Percent End": P("OneD", 100, { min: 0, max: 100 }), "ADBE Text Percent Offset": P("OneD", 0, { min: -100, max: 100 }), "ADBE Text Index Start": P("OneD", 0, { min: 0 }), "ADBE Text Index End": P("OneD", 10, { min: 0 }), "ADBE Text Range Advanced": { "ADBE Text Range Units": P("OneD", 1, { min: 1, max: 2 }), "ADBE Text Range Type2": P("OneD", 1, { min: 1, max: 4 }), "ADBE Text Range Shape": P("OneD", 1, { min: 1, max: 6 }), "ADBE Text Levels Max Ease": P("OneD", 0, { min: -100, max: 100 }), "ADBE Text Levels Min Ease": P("OneD", 0, { min: -100, max: 100 }), "ADBE Text Selector Max Amount": P("OneD", 100, { min: -100, max: 100 }) } },
    "ADBE Mask Atom": { "ADBE Mask Shape": P("SHAPE", null), "ADBE Mask Feather": P("TwoD", [0, 0]), "ADBE Mask Opacity": pct, "ADBE Mask Offset": P("OneD", 0) },
    "ADBE Slider Control": { "ADBE Slider Control-0001": P("OneD", 0) }, "ADBE Color Control": { "ADBE Color Control-0001": P("COLOR", white) },
    "ADBE Gaussian Blur 2": { "ADBE Gaussian Blur 2-0001": P("OneD", 0, { min: 0 }), "ADBE Gaussian Blur 2-0002": P("OneD", 1), "ADBE Gaussian Blur 2-0003": P("OneD", 0) }, "ADBE Fill": { "ADBE Fill-0002": P("COLOR", white) },
    "ADBE Drop Shadow": { "ADBE Drop Shadow-0001": P("COLOR", white), "ADBE Drop Shadow-0002": P("OneD", 127.5, { min: 0, max: 255 }), "ADBE Drop Shadow-0003": P("OneD", 135), "ADBE Drop Shadow-0004": P("OneD", 5), "ADBE Drop Shadow-0005": P("OneD", 0) },
    "ADBE Ramp": { "ADBE Ramp-0001": P("TwoD_SPATIAL", [0, 0]), "ADBE Ramp-0002": P("COLOR", white), "ADBE Ramp-0003": P("TwoD_SPATIAL", [0, 0]), "ADBE Ramp-0004": P("COLOR", white), "ADBE Ramp-0005": P("OneD", 1, { min: 1, max: 2 }) },
    "ADBE Glo2": { "ADBE Glo2-0002": P("OneD", 60), "ADBE Glo2-0003": P("OneD", 10), "ADBE Glo2-0004": P("OneD", 1) }, "ADBE Motion Blur": { "ADBE Motion Blur-0001": P("OneD", 0), "ADBE Motion Blur-0002": P("OneD", 0) },
  };
  const ALLOW = { "ADBE Root Vectors Group": /^ADBE Vector /, "ADBE Vectors Group": /^ADBE Vector /, "ADBE Text Animators": /^ADBE Text Animator$/, "ADBE Text Selectors": /^ADBE Text (Expressible )?Selector$/, "ADBE Mask Parade": /^ADBE Mask Atom$/, "ADBE Effect Parade": /./ };
  class Group {
    constructor(match, def) { this.matchName = match; this.name = match; this._c = []; this._def = def; if (def && def !== "indexed") for (const [k, d] of Object.entries(def)) { if (d.add) continue; const c = d.t ? new Prop(k, d.t, d.v, d.o) : new Group(k, d); c._parent = this; this._c.push(c); } }
    get numProperties() { return this._c.length; }
    property(k) { Prop.prototype._ok.call(this); return (typeof k === "number" ? this._c[k - 1] : this._c.find((c) => c.matchName === k || c.name === k)) ?? null; }
    addProperty(m) {
      Prop.prototype._ok.call(this); let c;
      if (this._def === "indexed") { assert(ALLOW[this.matchName]?.test(m) && TREE[m], `cannot add ${m} to ${this.matchName}`); // siblings' old references die
        this._c = this._c.map((o) => { const n = Object.assign(Object.create(Object.getPrototypeOf(o)), o); n._c = o._c; for (const q of n._c) q._parent = n; o._dead = true; return n; }); c = new Group(m, TREE[m]); }
      else { const d = this._def[m]; assert(d?.add, `cannot add ${m} to ${this.matchName}`); c = new Prop(m, d.t, d.v, d.o); }
      c._parent = this; this._c.push(c); return c;
    }
  }
  class Layer {
    constructor(comp, name, kind) { this._comp = comp; this.name = name; this.kind = kind; this.enabled = true; this.inPoint = 0; this.outPoint = comp.duration; this.threeD = false; const g = (m, d) => { const q = new Group(m, d); return q; };
      const a0 = kind === "shape" || kind === "text" || kind === "null" ? [0, 0, 0] : [50, 50, 0], T = g("ADBE Transform Group", {}); const add = (m, t, v, o) => { const p = new Prop(m, t, v, o); p._parent = T; T._c.push(p); return p; };
      add("ADBE Anchor Point", "ThreeD_SPATIAL", a0); const pos = add("ADBE Position", "ThreeD_SPATIAL", [comp.width / 2, comp.height / 2, 0]); const s = [0, 1, 2].map((d) => { const p = add("ADBE Position_" + d, "OneD", 0); p._hidden = true; return p; });
      Object.defineProperty(pos, "dimensionsSeparated", { set(v) { pos._hidden = v; s.forEach((p) => p._hidden = !v); } });
      add("ADBE Scale", "ThreeD", [100, 100, 100]); add("ADBE Rotate Z", "OneD", 0); add("ADBE Rotate X", "OneD", 0); add("ADBE Rotate Y", "OneD", 0); add("ADBE Opacity", "OneD", 100, { min: 0, max: 100 });
      // 2D layers accept two-part values in scripting
      for (const m of ["ADBE Anchor Point", "ADBE Position"]) { const p = T._c.find((q) => q.matchName === m), sv = p.setValue; p.setValue = function (v) { sv.call(this, v.length === 2 ? [...v, 0] : v); }; }
      this._g = [T, this.fx = g("ADBE Effect Parade", "indexed"), g("ADBE Mask Parade", "indexed")]; if (kind === "shape") this._g.push(g("ADBE Root Vectors Group", "indexed"));
      if (kind === "text") { const X = g("ADBE Text Properties", {}), d = new Prop("ADBE Text Document", "TEXT_DOCUMENT", { font: "X", fontSize: 12, resetCharStyle() {}, resetParagraphStyle() {} }); d._parent = X; const M = new Group("ADBE Text More Options", { "ADBE Text Anchor Point Option": P("OneD", 1, { min: 1, max: 4 }) }); X._c.push(d, new Group("ADBE Text Animators", "indexed"), M); this._g.push(X); }
      if (modern) this.setTrackMatte = (l, t) => { assert(l instanceof Layer && l !== this, "matte"); this.matte = [l, t]; }; }
    property(m) { return this._g.find((g) => g.matchName === m) ?? null; }
    setParentWithJump(p) { assert(p instanceof Layer && p._comp === this._comp, "parent"); assert(!this._g[0]._c.some((q) => q.numKeys), "parented after keys"); this.parent = p; }
    sourceRectAtTime() { return { left: 0, top: -20, width: 100, height: 20 }; } _mv(i) { const L = this._comp._l; L.splice(L.indexOf(this), 1); L.splice(i(), 0, this); } moveBefore(o) { this._mv(() => this._comp._l.indexOf(o)); } moveToBeginning() { this._mv(() => 0); } moveToEnd() { this._mv(() => this._comp._l.length); }
  }
  class Comp { constructor(n, w, h, d, f) { assert(w === Math.round(w) && h === Math.round(h) && f > 0 && d > 0, "comp settings"); Object.assign(this, { name: n, width: w, height: h, duration: d, frameRate: f, _l: [], markers: [] }); const add = (k, n) => { const l = new Layer(this, n, k); this._l.unshift(l); return l; };
      this.layers = { addShape: () => add("shape", "Shape"), addText: (t) => add("text", t), addNull: () => add("null", "Null"), addSolid: (c, n, w, h, p, d) => { assert(c.length === 3 && w > 0 && h > 0, "solid"); return add("solid", n); }, add: (i) => { assert(i, "no item"); return add("av", i.name); } }; this.markerProperty = { setValueAtTime: (t, m) => this.markers.push([t, m]) }; }
    openInViewer() {} saveFrameToPng(t, f) { state.stills.push(f.fsName); } }
  class File { constructor(p) { this.fsName = String(p); } get exists() { return existsSync(this.fsName) || !!state.files[this.fsName] || (opts.exists || []).includes(basename(this.fsName)); } get parent() { return new Folder(dirname(this.fsName)); } open() { return true; } write(s) { state.files[this.fsName] = s; } close() {} } class Folder extends File { create() { return true; } }
  const list = (opts.open || []).map((n) => new Comp(n, 10, 10, 1, 30)); state.made = 0;
  const items = { addComp: (n, w, h, p, d, f) => { const c = new Comp(n, w, h, d, f); state.comps.push(c); list.push(c); return c; }, addFolder: (n) => { const f = { name: n }; list.push(f); return f; } };
  const project = { bitsPerChannel: 32, items, get numItems() { return list.length; }, item: (i) => { assert(list[i - 1], "item"); return list[i - 1]; }, importFile: (o) => ({ name: basename(o.f.fsName), width: 1920, height: 1080 }), save: (f) => { state.saved = f.fsName; } };
  const enumOf = (s) => Object.fromEntries(s.split(" ").map((k, i) => [k, i + 1]));
  const ctx = { app: { version: "test", project, newProject: () => { state.made++; return project; }, beginUndoGroup() {}, endUndoGroup() {}, fonts: { getFontsByPostScriptName: (n) => (/Missing/.test(n) ? [{ isSubstitute: true }] : [{ isSubstitute: false }]) } }, $: { fileName: jsx, getenv: () => null, writeln() {} }, File, Folder, Shape, KeyframeEase, CompItem: Comp, ImportOptions: class { constructor(f) { this.f = f; } }, MarkerValue: class { constructor(c) { this.comment = c; } }, PropertyValueType: PVT, KeyframeInterpolationType: KIT, alert: (m) => state.alerts.push(m), ParagraphJustification: enumOf("LEFT_JUSTIFY CENTER_JUSTIFY RIGHT_JUSTIFY"), BlendingMode: enumOf("NORMAL MULTIPLY SCREEN OVERLAY DARKEN LIGHTEN COLOR_DODGE COLOR_BURN HARD_LIGHT SOFT_LIGHT DIFFERENCE EXCLUSION ADD HUE SATURATION COLOR LUMINOSITY"), TrackMatteType: enumOf("ALPHA ALPHA_INVERTED LUMA LUMA_INVERTED"), MaskMode: enumOf("ADD SUBTRACT INTERSECT") };
  vm.createContext(ctx); vm.runInContext("Array.prototype.at=undefined;", ctx); vm.runInContext(src, ctx, { filename: jsx }); state.log = state.alerts.at(-1); return state;
}
