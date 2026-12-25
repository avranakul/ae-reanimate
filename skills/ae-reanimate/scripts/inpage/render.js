// Draws a compiled scene on a canvas, with the same rules the After Effects runtime uses.
(function () {
  let S, comps, images = {}; const pool = [];
  const bez = (b, x) => { if (x <= 0) return 0; if (x >= 1) return 1; let lo = 0, hi = 1, u = x; for (let n = 0; n < 32; n++) { u = (lo + hi) / 2; const X = 3 * (1 - u) ** 2 * u * b[0] + 3 * (1 - u) * u * u * b[2] + u ** 3; if (X < x) lo = u; else hi = u; } return 3 * (1 - u) ** 2 * u * b[1] + 3 * (1 - u) * u * u * b[3] + u ** 3; };
  const mix = (a, b, y) => typeof a === "number" ? a + (b - a) * y : a.v ? { c: a.c, v: a.v.map((p, n) => mix(p, b.v[n], y)), i: a.i.map((p, n) => mix(p, b.i[n], y)), o: a.o.map((p, n) => mix(p, b.o[n], y)) } : a.map((v, n) => v + (b[n] - v) * y);
  function along(a, b, o, i, y) { // point at fraction y of a curved path's length
    o = o || [0, 0]; i = i || [0, 0]; const P = (u) => [0, 1].map((d) => (1 - u) ** 3 * a[d] + 3 * (1 - u) ** 2 * u * (a[d] + o[d]) + 3 * (1 - u) * u * u * (b[d] + i[d]) + u ** 3 * b[d]);
    const pts = [a]; let L = [0]; for (let n = 1; n <= 200; n++) { pts.push(P(n / 200)); L.push(L[n - 1] + Math.hypot(pts[n][0] - pts[n - 1][0], pts[n][1] - pts[n - 1][1])); }
    const w = y * L[200]; let k = L.findIndex((l) => l >= w); if (k < 1) return pts[k < 0 ? 200 : 0]; return mix(pts[k - 1], pts[k], (w - L[k - 1]) / (L[k] - L[k - 1] || 1));
  }
  function val(P, t) {
    if (!P) return undefined; if (!P.k) return P.v; const k = P.k, n = k.length, a = k[0].t, z = k[n - 1].t;
    if (P.loop && t > z) { const d = z - a, q = (t - a) / d, c = Math.floor(q + 1e-9); t = a + (q - c) * d; if (P.loop === "pingpong" && c % 2) t = z - (t - a); }
    if (t <= a + 1e-9) return k[0].v; if (t >= z - 1e-9) return k[n - 1].v;
    let j = 0; while (k[j + 1].t <= t + 1e-9) j++;
    const s = P.s[j], A = k[j], B = k[j + 1]; if (s[0] === "H") return A.v;
    let y = (t - A.t) / (B.t - A.t); if (s[0] === "B") y = bez(s.slice(1), y);
    return A.o || B.i ? along(A.v, B.v, A.o, B.i, y) : mix(A.v, B.v, y);
  }
  const css = (c, op = 100) => `rgba(${c.slice(0, 3).map((v) => Math.max(0, Math.min(255, v * 255)).toFixed(1)).join(",")},${Math.max(0, Math.min(1, (c[3] ?? 1) * op / 100))})`;
  const clampPct = (v) => Math.max(0, Math.min(100, v)) / 100;
  function canvas(w, h) { const c = pool.pop() || document.createElement("canvas"); c.width = w; c.height = h; const x = c.getContext("2d"); x.reset && x.reset(); return x; }
  const free = (x) => pool.push(x.canvas);
  const footage = (id) => images[id];
  function sizeOf(l) { if (l.type === "solid" || l.type === "adjustment") return l.size; if (l.type === "precomp") { const c = comps[l.comp]; return [c.width, c.height]; } if (l.type === "footage") { const m = footage(l.asset); return m ? [m.width, m.height] : [100, 100]; } return null; }
  function fontOf(T) { return `${T.italic ? "italic " : ""}${T.weight} ${T.size}px "${T.family}", sans-serif`; }
  function setFont(x, T) { x.font = fontOf(T); x.letterSpacing = `${T.tracking / 1000 * T.size}px`; x.textBaseline = "alphabetic"; x.textAlign = "left"; x.fontKerning = "normal"; }
  function content(T, t) {
    if (!T.counter) return T.content; const c = T.counter; const n = val(c.value, t).toFixed(c.decimals).split("."); if (c.separator) n[0] = n[0].replace(/\B(?=(\d{3})+(?!\d))/g, c.separator); return c.prefix + n.join(".") + c.suffix;
  }
  function layout(x, T, str) {
    setFont(x, T); const lead = T.leading || T.size * 1.2, sp = T.tracking / 1000 * T.size;
    return str.split("\r").map((s, n) => { const w = x.measureText(s).width - (s ? sp : 0); return { s, w, x: T.align === "center" ? -w / 2 : T.align === "right" ? -w : 0, y: n * lead }; });
  }
  function textBox(l, t) { const x = canvas(4, 4), T = l.text, ls = layout(x, T, content(T, t)); let b = [1e9, 1e9, -1e9, -1e9]; for (const q of ls) { const m = x.measureText(q.s); b = [Math.min(b[0], q.x - m.actualBoundingBoxLeft), Math.min(b[1], q.y - m.actualBoundingBoxAscent), Math.max(b[2], q.x + m.actualBoundingBoxRight), Math.max(b[3], q.y + m.actualBoundingBoxDescent)]; } free(x); return b; }
  function shapeBox(l, t) {
    let b = [1e9, 1e9, -1e9, -1e9]; const svg = "http://www.w3.org/2000/svg";
    for (const s of l.shapes) {
      let r; if (s.rect || s.ellipse) { const z = val((s.rect || s.ellipse).size, t); r = [-z[0] / 2, -z[1] / 2, z[0] / 2, z[1] / 2]; }
      else { const p = document.createElementNS(svg, "path"), g = document.createElementNS(svg, "svg"); p.setAttribute("d", s.paths.map((q) => pathD(val(q, t))).join("")); g.append(p); document.body.append(g); const q = p.getBBox(); g.remove(); r = [q.x, q.y, q.x + q.width, q.y + q.height]; }
      const w = s.stroke ? val(s.stroke.width, t) / 2 : 0, m = local(val(s.position, t), val(s.anchor, t), val(s.scale, t), val(s.rotation, t));
      for (const c of [[r[0] - w, r[1] - w], [r[2] + w, r[1] - w], [r[0] - w, r[3] + w], [r[2] + w, r[3] + w]]) { const p = m.transformPoint(new DOMPoint(...c)); b = [Math.min(b[0], p.x), Math.min(b[1], p.y), Math.max(b[2], p.x), Math.max(b[3], p.y)]; }
    } return b;
  }
  function anchor(l, t) {
    if (l.anchorCenter) { const b = l.type === "text" ? textBox(l, l.in) : l.type === "shape" ? shapeBox(l, l.in) : [0, 0, ...sizeOf(l)]; return [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]; }
    if (l.anchor) return val(l.anchor, t); const z = sizeOf(l); return z ? [z[0] / 2, z[1] / 2] : [0, 0];
  }
  const local = (p, a, s, r) => new DOMMatrix().translate(p[0], p[1]).rotate(r).scale(s[0] / 100, s[1] / 100).translate(-a[0], -a[1]);
  function matrix(c, l, t) {
    const p = l.x ? [val(l.x, t), val(l.y, t)] : val(l.position, t); let s = val(l.scale, t).slice(0, 2);
    if (l.rotationY) s[0] *= Math.cos(val(l.rotationY, t) * Math.PI / 180); if (l.rotationX) s[1] *= Math.cos(val(l.rotationX, t) * Math.PI / 180);
    const m = local(p, anchor(l, t), s, val(l.rotation, t)); return l.parent ? matrix(c, c.byId[l.parent], t).multiply(m) : m;
  }
  const f = (n) => +n.toFixed(3);
  function pathD(s) { let d = `M${f(s.v[0][0])} ${f(s.v[0][1])}`; const n = s.v.length; for (let k = 1; k <= (s.c ? n : n - 1); k++) { const a = k - 1, b = k % n; d += `C${f(s.v[a][0] + s.o[a][0])} ${f(s.v[a][1] + s.o[a][1])} ${f(s.v[b][0] + s.i[b][0])} ${f(s.v[b][1] + s.i[b][1])} ${f(s.v[b][0])} ${f(s.v[b][1])}`; } return d + (s.c ? "Z" : ""); }
  function rectD(w, h, r) { r = Math.max(0, Math.min(r, w / 2, h / 2)); const X = w / 2, Y = h / 2; if (w <= 0 || h <= 0) return ""; return `M${X} ${-Y + r}` + `L${X} ${Y - r}A${r} ${r} 0 0 1 ${X - r} ${Y}L${-X + r} ${Y}A${r} ${r} 0 0 1 ${-X} ${Y - r}L${-X} ${-Y + r}A${r} ${r} 0 0 1 ${-X + r} ${-Y}L${X - r} ${-Y}A${r} ${r} 0 0 1 ${X} ${-Y + r}Z`; }
  function drawShape(x, s, t) {
    x.save(); x.setTransform(x.getTransform().multiply(local(val(s.position, t), val(s.anchor, t), val(s.scale, t), val(s.rotation, t))));
    const go = clampPct(val(s.opacity, t)); let ds;
    if (s.rect) { const z = val(s.rect.size, t); ds = [rectD(z[0], z[1], val(s.rect.radius, t))]; }
    else if (s.ellipse) { const z = val(s.ellipse.size, t), a = Math.max(0, z[0] / 2), b = Math.max(0, z[1] / 2); ds = [a && b ? `M0 ${-b}A${a} ${b} 0 0 1 0 ${b}A${a} ${b} 0 0 1 0 ${-b}Z` : ""]; }
    else ds = s.paths.map((p) => pathD(val(p, t)));
    ds = ds.filter(Boolean); let trims = null;
    if (s.trim) { const a = val(s.trim.start, t) / 100, b = val(s.trim.end, t) / 100, o = val(s.trim.offset, t) / 360, lo = Math.min(a, b), hi = Math.max(a, b); if (hi - lo < 0.99999) trims = [lo + o, hi - lo]; }
    if (s.fill) {
      let d = ds.join(""); if (trims) d = ds.map((q) => cut(q, trims)).join("");
      if (d) { x.fillStyle = css(val(s.fill.color, t), val(s.fill.opacity, t)); x.globalAlpha *= go; x.fill(new Path2D(d), s.fill.evenOdd ? "evenodd" : "nonzero"); x.globalAlpha /= go || 1; }
    }
    if (s.stroke) {
      const k = s.stroke; x.strokeStyle = css(val(k.color, t), val(k.opacity, t) * go); x.lineWidth = val(k.width, t); x.lineCap = ["butt", "round", "square"][k.cap - 1]; x.lineJoin = ["miter", "round", "bevel"][k.join - 1]; x.miterLimit = 4;
      if (x.lineWidth > 0) for (const d of ds) { const q = trims ? cut(d, trims) : d; if (!q) continue; x.setLineDash(k.dash || []); x.lineDashOffset = k.dash ? val(k.dashOffset, t) : 0; x.stroke(new Path2D(q)); }
    }
    x.restore();
  }
  function cut(d, [start, len]) { // polyline of the trimmed part of a path
    if (len <= 1e-6) return ""; const p = document.createElementNS("http://www.w3.org/2000/svg", "path"); p.setAttribute("d", d); const L = p.getTotalLength(), closed = /Z$/.test(d); start = ((start % 1) + 1) % 1;
    const seg = (a, b) => { const n = Math.max(2, Math.ceil((b - a) * L / 1.5)); let q = ""; for (let i = 0; i <= n; i++) { const z = p.getPointAtLength((a + (b - a) * i / n) * L); q += `${i ? "L" : "M"}${f(z.x)} ${f(z.y)}`; } return q; };
    if (start + len <= 1 + 1e-9) return seg(start, Math.min(1, start + len)); const tail = seg(0, start + len - 1); return seg(start, 1) + (closed ? tail.replace(/^M/, "L") : tail);
  }
  function drawText(x, l, t) {
    const T = l.text, str = content(T, t), lines = layout(x, T, str); setFont(x, T);
    if (!T.reveals.length) { x.fillStyle = css(T.color); for (const q of lines) x.fillText(q.s, q.x, q.y); return; }
    const R = T.reveals.map((r) => ({ r, n: 0, total: 0 })), items = []; let word = -1, ch = -1, chN = -1;
    const fine = T.reveals.some((r) => r.unit <= 2 || r.from.tracking !== undefined) ? 1 : T.reveals.some((r) => r.unit === 3) ? 3 : 4;
    lines.forEach((q, li) => {
      const cs = [...q.s]; let pos = 0, inWord = false; const L = [];
      cs.forEach((c) => { const space = /\s/.test(c); ch++; if (!space) chN++; if (!space && !inWord) word++; inWord = !space; const at = q.s.length ? x.measureText(q.s.slice(0, pos)).width : 0; L.push({ c, space, x: q.x + at, w: 0, y: q.y, u: [ch, chN, word, li] }); pos += c.length; });
      L.forEach((g, n) => { g.w = (n + 1 < L.length ? L[n + 1].x : q.x + q.w) - g.x; });
      const by = (k) => { const m = new Map(); for (const g of L) { if (k === 2 && g.space) continue; const e = m.get(g.u[k]); if (e) { e[1] = g.x + g.w; } else m.set(g.u[k], [g.x, g.x + g.w]); } return m; };
      const boxes = [0, 1, 2, 3].map(by); for (const g of L) g.mid = g.u.map((u, k) => { const e = boxes[k].get(u); return e ? (e[0] + e[1]) / 2 : g.x; }); g_group(L, fine).forEach((g) => items.push(g));
    });
    const totals = [ch + 1, chN + 1, word + 1, lines.length]; const extra = new Map();
    for (const g of items) {
      if (!g.c.trim() && fine !== 1) continue; let dx = 0, dy = 0, op = 1, sx = 1, sy = 1, rot = 0, blur = 0, col = T.color, px = g.mid[0], tr = 0;
      for (const r of T.reveals) {
        const k = r.unit - 1, total = totals[k], i = r.reverse ? total - g.u[k] - 1 : g.u[k], e = t - r.start - i * r.stagger, p = r.duration > 0 ? Math.max(0, Math.min(1, e / r.duration)) : e >= -5e-4 ? 1 : 0, y = bez(r.ease, p), a = r.out ? y : 1 - y, F = r.from;
        if (F.position) { dx += F.position[0] * a; dy += F.position[1] * a; } if (F.opacity !== undefined) op *= Math.max(0, Math.min(1, 1 + (F.opacity / 100 - 1) * a)); if (F.scale) { sx *= 1 + (F.scale[0] / 100 - 1) * a; sy *= 1 + (F.scale[1] / 100 - 1) * a; } if (F.rotation) rot += F.rotation * a; if (F.blur) blur += F.blur * Math.max(0, a); if (F.color) col = mix(col, F.color, Math.max(0, Math.min(1, a))); if (F.tracking) tr += F.tracking / 1000 * T.size * a; px = g.mid[k];
      }
      const run = extra.get(g.y) || 0; extra.set(g.y, run + tr); g.d = { dx: dx + run, dy, op, sx, sy, rot, blur, col, px };
    }
    const m0 = x.getTransform();
    for (const g of items) { const d = g.d; if (!d || d.op <= 0) continue; const shift = -(extra.get(g.y) || 0) * (T.align === "center" ? .5 : T.align === "right" ? 1 : 0); x.save(); x.setTransform(m0.translate(d.dx + shift + d.px, g.y + d.dy).rotate(d.rot).scale(d.sx, d.sy).translate(-d.px, -g.y)); x.globalAlpha = d.op; if (d.blur > .05) x.filter = `blur(${d.blur}px)`; x.fillStyle = css(d.col); x.fillText(g.c, g.x, g.y); x.restore(); }
  }
  function g_group(L, fine) { if (fine === 1) return L; if (fine === 4) return L.length ? [{ ...L[0], c: L.map((g) => g.c).join("") }] : []; const out = []; for (const g of L) { const p = out[out.length - 1]; if (!g.space && p && p.u[2] === g.u[2] && !p.end) p.c += g.c; else if (g.space) { if (p) p.end = true; } else out.push({ ...g }); } return out; }

  function applyEffects(x, l, t, pad = 0) { // returns a context holding the processed picture
    for (const e of l.effects || []) {
      const w = x.canvas.width, h = x.canvas.height; let y = canvas(w, h);
      if (e.type === "blur") { y.filter = `blur(${val(e.radius, t)}px)`; y.drawImage(x.canvas, 0, 0); }
      else if (e.type === "shadow") { y.shadowColor = css(val(e.color, t), val(e.opacity, t)); y.shadowBlur = val(e.blur, t); y.shadowOffsetX = e.dx; y.shadowOffsetY = e.dy; y.drawImage(x.canvas, 0, 0); }
      else if (e.type === "gradient") { const a = val(e.from, t).map((v) => v + pad), b = val(e.to, t).map((v) => v + pad), r = Math.hypot(b[0] - a[0], b[1] - a[1]), g = e.radial ? y.createRadialGradient(a[0], a[1], 0, a[0], a[1], r) : y.createLinearGradient(a[0], a[1], b[0], b[1]); g.addColorStop(0, css(val(e.startColor, t))); g.addColorStop(1, css(val(e.endColor, t))); y.fillStyle = g; y.fillRect(0, 0, w, h); y.globalCompositeOperation = "destination-in"; y.drawImage(x.canvas, 0, 0); }
      else if (e.type === "fill") { y.fillStyle = css(val(e.color, t)); y.fillRect(0, 0, w, h); y.globalCompositeOperation = "destination-in"; y.drawImage(x.canvas, 0, 0); }
      else if (e.type === "glow") { y.drawImage(x.canvas, 0, 0); y.globalCompositeOperation = "lighter"; y.filter = `blur(${val(e.radius, t) * .3}px)`; y.drawImage(x.canvas, 0, 0); }
      else { free(y); continue; }
      free(x); x = y;
    } return x;
  }
  function maskPath(l, t) { return l.masks.map((m) => ({ m, d: new Path2D(pathD(val(m.path, t))) })); }
  function drawMasks(x, l, t, M) { // keep only what the masks show
    const w = x.canvas.width, h = x.canvas.height, k = canvas(w, h); if (l.masks[0].mode === "subtract") { k.fillStyle = "#fff"; k.fillRect(0, 0, w, h); }
    for (const { m, d } of maskPath(l, t)) { const q = canvas(w, h), fe = val(m.feather, t), ex = val(m.expansion, t); if (fe[0] > 0) q.filter = `blur(${fe[0] / 4}px)`; q.setTransform(M); q.fillStyle = q.strokeStyle = "#fff"; q.globalAlpha = clampPct(val(m.opacity, t)); q.fill(d); if (ex > 0) { q.lineWidth = ex * 2; q.lineJoin = "round"; q.stroke(d); } k.globalCompositeOperation = m.mode === "subtract" ? "destination-out" : m.mode === "intersect" ? "destination-in" : "source-over"; k.drawImage(q.canvas, 0, 0); free(q); }
    x.save(); x.resetTransform(); x.filter = "none"; x.globalAlpha = 1; x.globalCompositeOperation = "destination-in"; x.drawImage(k.canvas, 0, 0); x.restore(); free(k);
  }
  function renderLayer(c, l, t, below) { // full comp-size picture of one layer, transformed
    const M = matrix(c, l, t), z = sizeOf(l); let out = canvas(c.width, c.height);
    if (l.type === "shape" || l.type === "text") { // blurs reach past the frame, so draw on a larger canvas and crop at the end
      const pad = Math.min(400, Math.ceil(Math.max(0, ...(l.effects || []).map((e) => e.type === "blur" ? val(e.radius, t) * 3 : e.type === "shadow" ? val(e.blur, t) * 1.5 + Math.hypot(e.dx, e.dy) : e.type === "glow" ? val(e.radius, t) : 0))));
      const P = new DOMMatrix().translate(pad, pad).multiply(M); let big = pad ? canvas(c.width + pad * 2, c.height + pad * 2) : out; big.setTransform(P);
      if (l.type === "shape") for (const s of [...l.shapes].reverse()) drawShape(big, s, t); else drawText(big, l, t); big.resetTransform(); if (l.masks) drawMasks(big, l, t, P); big = applyEffects(big, l, t, pad);
      if (!pad) return big; out.drawImage(big.canvas, -pad, -pad); free(big); return out;
    }
    let src = canvas(Math.max(1, Math.round(z[0])), Math.max(1, Math.round(z[1])));
    if (l.type === "adjustment") { let a = canvas(c.width, c.height); a.drawImage(below, 0, 0); a = applyEffects(a, l, t); src.fillStyle = "#fff"; src.fillRect(0, 0, z[0], z[1]); if (l.masks) drawMasks(src, l, t, new DOMMatrix()); out.setTransform(M); out.drawImage(src.canvas, 0, 0); out.resetTransform(); out.globalCompositeOperation = "source-in"; out.drawImage(a.canvas, 0, 0); free(a); free(src); return out; }
    if (l.type === "solid") { src.fillStyle = css(l.color); src.fillRect(0, 0, z[0], z[1]); } else if (l.type === "footage") { const m = footage(l.asset); if (m) src.drawImage(m, 0, 0); else { src.fillStyle = "#f0f"; src.fillRect(0, 0, 100, 100); } } else if (l.type === "precomp") { const r = renderComp(comps[l.comp], t - l.start, false); src.drawImage(r.canvas, 0, 0); free(r); }
    if (l.masks) drawMasks(src, l, t, new DOMMatrix()); src = applyEffects(src, l, t);
    out.imageSmoothingQuality = "high"; out.setTransform(M); out.drawImage(src.canvas, 0, 0); out.resetTransform(); free(src); return out;
  }
  const BM = { normal: "source-over", add: "lighter", colorDodge: "color-dodge", colorBurn: "color-burn", hardLight: "hard-light", softLight: "soft-light" };
  function renderComp(c, t, withBg) {
    const x = canvas(c.width, c.height); if (withBg) { x.fillStyle = css(c.background); x.fillRect(0, 0, c.width, c.height); }
    for (let n = c.layers.length - 1; n >= 0; n--) {
      const l = c.layers[n]; if (l.hidden || l.guide || l.isMatte || l.type === "null" || t < l.in - 1e-6 || t >= l.out - 1e-6) continue; const op = clampPct(val(l.opacity, t)); if (op <= 0) continue;
      const r = renderLayer(c, l, t, x.canvas);
      if (l.matte) {
        const ml = c.byId[l.matte.layer]; let m = canvas(c.width, c.height); if (t >= ml.in - 1e-6 && t < ml.out - 1e-6) { const q = renderLayer(c, ml, t, x.canvas); m.globalAlpha = clampPct(val(ml.opacity, t)); m.drawImage(q.canvas, 0, 0); free(q); }
        if (/luma/.test(l.matte.mode)) { const d = m.getImageData(0, 0, c.width, c.height), p = d.data; for (let i = 0; i < p.length; i += 4) p[i + 3] = (.2126 * p[i] + .7152 * p[i + 1] + .0722 * p[i + 2]) * p[i + 3] / 255; m.globalAlpha = 1; m.putImageData(d, 0, 0); }
        r.globalCompositeOperation = /Inverted/.test(l.matte.mode) ? "destination-out" : "destination-in"; r.drawImage(m.canvas, 0, 0); free(m);
      }
      x.globalAlpha = op; x.globalCompositeOperation = BM[l.blend] || l.blend; x.drawImage(r.canvas, 0, 0); x.globalAlpha = 1; x.globalCompositeOperation = "source-over"; free(r);
    } return x;
  }
  async function need(c, t) { for (const l of c.layers) { if (t < l.in - 1e-6 || t >= l.out) continue; if (l.type === "precomp") await need(comps[l.comp], t - l.start); if (l.type === "footage") { const a = S.assets.find((q) => q.id === l.asset); if (a.kind === "video") { const n = Math.max(1, Math.min(a.frames, Math.round((t - l.start) * S.fps) + 1)); images[l.asset] = await load(`/v/${a.id}/${n}`); } } } }
  async function load(u) { const r = await fetch(u); if (!r.ok) return null; const b = await r.blob(); if (/svg/.test(b.type)) { const i = new Image(); i.src = u; await i.decode(); return i; } return createImageBitmap(b); }
  window.initScene = async (scene) => {
    S = scene; comps = Object.fromEntries(S.comps.map((c) => [c.name, c])); for (const c of S.comps) c.byId = Object.fromEntries(c.layers.map((l) => [l.id, l]));
    for (const a of S.assets) if (a.kind === "image") images[a.id] = await load(`/a/${a.id}`); const missing = new Set();
    for (const c of S.comps) for (const l of c.layers) if (l.text) { const T = l.text; if (T.fontFile) { const F = new FontFace(T.family, `url("/f/${encodeURIComponent(l.id)}/${encodeURIComponent(c.name)}")`, { weight: String(T.weight), style: T.italic ? "italic" : "normal" }); await F.load(); document.fonts.add(F); } else if (!installed(T.family)) missing.add(T.family); }
    return [...missing];
  };
  function installed(fam) { if (/^(sans-serif|serif|monospace|system-ui)$/.test(fam)) return true; const x = canvas(4, 4), s = "mmmmmwwwwwlliIW@0", w = (q) => { x.font = q; return x.measureText(s).width; }; const y = ["monospace", "serif"].some((b) => w(`72px "${fam}", ${b}`) !== w(`72px ${b}`)); free(x); return y; }
  window.renderAt = async (t, width) => { const c = comps[S.main]; await need(c, t); let x = renderComp(c, t, true); if (width && width !== c.width) { const y = canvas(width, Math.round(c.height * width / c.width)); y.imageSmoothingQuality = "high"; y.drawImage(x.canvas, 0, 0, y.canvas.width, y.canvas.height); free(x); x = y; } const u = x.canvas.toDataURL("image/png"); free(x); return u; };
})();
