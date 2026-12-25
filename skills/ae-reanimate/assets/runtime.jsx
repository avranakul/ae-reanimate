/* ae-reanimate runtime: builds native, editable After Effects layers from the SCENE object above.
   ExtendScript (ES3). Every property is addressed by match name, so it works in any UI language. */
(function () {
    var LOG = [], WARN = [], STAT = { layers: 0, props: 0, keys: 0, eased: 0, worst: 0 };
    var here = new File($.fileName).parent, root = SCENE.tucked ? here.parent : here, /* the script and its reports may sit in _build, the project beside it */ compItems = {}, assetItems = {}, solidsMade = 0;
    function warn(m) { WARN.push(m); }
    function attempt(what, fn) { try { return fn(); } catch (e) { warn(what + ": " + e.toString()); return null; } }
    function q(s) { return '"' + String(s).replace(/\\/g, "\\\\").replace(/"/g, '\\"') + '"'; }

    // ---- values ----------------------------------------------------------------------------------------
    function toShape(o) { var s = new Shape(); s.vertices = o.v; s.inTangents = o.i; s.outTangents = o.o; s.closed = o.c; return s; }
    function fit(prop, v) { // give each property the number of components it expects
        var t = prop.propertyValueType;
        if (t === PropertyValueType.SHAPE) { return toShape(v); }
        if (!(v instanceof Array)) { return v; }
        if (t === PropertyValueType.OneD) { return v[0]; }
        if (t === PropertyValueType.TwoD || t === PropertyValueType.TwoD_SPATIAL) { return [v[0], v[1]]; }
        if (t === PropertyValueType.ThreeD || t === PropertyValueType.ThreeD_SPATIAL) {
            return [v[0], v[1], (v.length > 2) ? v[2] : (prop.matchName === "ADBE Scale" || prop.matchName === "ADBE Text Scale 3D" ? 100 : 0)];
        }
        return v;
    }
    function isSpatial(prop) { return prop.propertyValueType === PropertyValueType.TwoD_SPATIAL || prop.propertyValueType === PropertyValueType.ThreeD_SPATIAL; }
    function easeDims(prop) { return prop.propertyValueType === PropertyValueType.TwoD ? 2 : (prop.propertyValueType === PropertyValueType.ThreeD ? 3 : 1); }
    function bez(b, x) {
        var lo = 0, hi = 1, u = x, n, X;
        for (n = 0; n < 40; n++) { u = (lo + hi) / 2; X = 3 * (1 - u) * (1 - u) * u * b[0] + 3 * (1 - u) * u * u * b[2] + u * u * u; if (X < x) { lo = u; } else { hi = u; } }
        return 3 * (1 - u) * (1 - u) * u * b[1] + 3 * (1 - u) * u * u * b[3] + u * u * u;
    }
    function dist(a, b) { var s = 0, i, n = Math.min(a.length, 3); for (i = 0; i < n; i++) { s += (b[i] - a[i]) * (b[i] - a[i]); } return Math.sqrt(s); }
    function pathLength(a, b, o, i) { // arc length of a curved motion path
        var n, u, w, prev = a, cur, L = 0, d;
        if (!o && !i) { return dist(a, b); }
        o = o || [0, 0]; i = i || [0, 0]; prev = [a[0], a[1]];
        for (n = 1; n <= 200; n++) {
            u = n / 200; w = 1 - u; cur = [];
            for (d = 0; d < 2; d++) { cur[d] = w * w * w * a[d] + 3 * w * w * u * (a[d] + o[d]) + 3 * w * u * u * (b[d] + i[d]) + u * u * u * b[d]; }
            L += dist(prev, cur); prev = cur;
        }
        return L;
    }

    // Signed change of each eased dimension over a segment, in the unit After Effects measures speed in
    function deltas(prop, a, b, ka, kb) {
        var n = easeDims(prop), out = [], i;
        if (prop.propertyValueType === PropertyValueType.SHAPE) { return [1]; }
        if (isSpatial(prop)) { return [pathLength(a, b, ka.o, kb.i)]; }
        if (prop.propertyValueType === PropertyValueType.COLOR) { return [dist(a, b)]; }
        if (n === 1) { return [(b instanceof Array ? b[0] : b) - (a instanceof Array ? a[0] : a)]; }
        for (i = 0; i < n; i++) { out.push(b[i] - a[i]); }
        return out;
    }
    function clampInf(v) { return Math.max(0.1, Math.min(100, v)); }
    function setEases(prop, P, vals, mult) {
        var n = P.k.length, dims = easeDims(prop), k, d, s, inE, outE, D, dt, x, lin = KeyframeInterpolationType.LINEAR, bz = KeyframeInterpolationType.BEZIER, ho = KeyframeInterpolationType.HOLD, tin, tout;
        for (k = 0; k < n; k++) {
            inE = []; outE = []; tin = lin; tout = lin;
            for (d = 0; d < dims; d++) { inE.push(new KeyframeEase(0, 16.666)); outE.push(new KeyframeEase(0, 16.666)); }
            if (k > 0) {
                s = P.s[k - 1]; if (s[0] === "B") {
                    tin = bz; D = deltas(prop, vals[k - 1], vals[k], P.k[k - 1], P.k[k]); dt = P.k[k].t - P.k[k - 1].t; x = clampInf((1 - s[3]) * 100);
                    for (d = 0; d < dims; d++) { inE[d] = new KeyframeEase(mult * (1 - s[4]) / (x / 100) * D[d] / dt, x); }
                }
            }
            if (k < n - 1) {
                s = P.s[k]; if (s[0] === "H") { tout = ho; }
                if (s[0] === "B") {
                    tout = bz; D = deltas(prop, vals[k], vals[k + 1], P.k[k], P.k[k + 1]); dt = P.k[k + 1].t - P.k[k].t; x = clampInf(s[1] * 100);
                    for (d = 0; d < dims; d++) { outE[d] = new KeyframeEase(mult * s[2] / (x / 100) * D[d] / dt, x); }
                }
            }
            if (tin === bz || tout === bz) { prop.setTemporalContinuousAtKey(k + 1, false); prop.setTemporalAutoBezierAtKey(k + 1, false); prop.setTemporalEaseAtKey(k + 1, inE, outE); }
            prop.setInterpolationTypeAtKey(k + 1, tin, tout);
        }
    }
    function flat(v) { // any value -> list of numbers, so values can be compared
        var out = [], i;
        if (typeof v === "number") { return [v]; }
        if (v.vertices) { for (i = 0; i < v.vertices.length; i++) { out.push(v.vertices[i][0], v.vertices[i][1]); } return out; }
        for (i = 0; i < v.length; i++) { out.push(v[i]); }
        return out;
    }
    // Ask After Effects what the finished curve evaluates to and compare it with the easing that was asked for
    function measure(prop, P, vals) {
        var worst = 0, k, f, a, b, t, want, got, i, span, e;
        for (k = 0; k < P.s.length; k++) {
            if (P.s[k][0] !== "B" || P.k[k].o || P.k[k + 1].i) { continue; }
            a = flat(vals[k]); b = flat(vals[k + 1]); span = 0;
            for (i = 0; i < a.length; i++) { span = Math.max(span, Math.abs(b[i] - a[i])); }
            if (span < 1e-6) { continue; }
            for (f = 1; f < 8; f++) {
                t = P.k[k].t + (P.k[k + 1].t - P.k[k].t) * f / 8; got = flat(prop.valueAtTime(t, true)); want = bez([P.s[k][1], P.s[k][2], P.s[k][3], P.s[k][4]], f / 8);
                for (i = 0; i < a.length; i++) {
                    e = a[i] + (b[i] - a[i]) * want;
                    if (prop.hasMax && prop.maxValue !== undefined && e > prop.maxValue) { continue; }
                    if (prop.hasMin && prop.minValue !== undefined && e < prop.minValue) { continue; }
                    worst = Math.max(worst, Math.abs(got[i] - e) / span);
                }
            }
        }
        return worst;
    }
    // Put one compiled property (value, keys, link, loop, expression) on one After Effects property
    function apply(prop, P, what, fps, conv) {
        var k, vals = [], times = [], err, best, mults, m, e2, z;
        if (!P) { return; }
        if (!prop) { warn(what + ": property not found in this After Effects version"); return; }
        STAT.props++;
        if (P.link) { prop.expression = 'comp(' + q(compItems[SCENE.main].name) + ').layer("CONTROLS").effect(' + q(P.link) + ')(1)'; return; }
        if (!P.k) { if (P.v !== undefined) { prop.setValue(fit(prop, conv ? conv(P.v) : P.v)); } }
        else {
            for (k = 0; k < P.k.length; k++) { vals.push(fit(prop, conv ? conv(P.k[k].v) : P.k[k].v)); times.push(P.k[k].t); }
            for (k = 0; k < times.length; k++) { prop.setValueAtTime(times[k], vals[k]); }
            STAT.keys += times.length;
            if (isSpatial(prop)) {
                z = prop.propertyValueType === PropertyValueType.ThreeD_SPATIAL;
                for (k = 1; k <= times.length; k++) { // without this After Effects invents curved paths
                    var ti = P.k[k - 1].i || [0, 0], to = P.k[k - 1].o || [0, 0];
                    prop.setSpatialAutoBezierAtKey(k, false); prop.setSpatialContinuousAtKey(k, false);
                    prop.setSpatialTangentsAtKey(k, z ? [ti[0], ti[1], 0] : [ti[0], ti[1]], z ? [to[0], to[1], 0] : [to[0], to[1]]);
                    try { prop.setRovingAtKey(k, false); } catch (e0) {}
                }
            }
            setEases(prop, P, vals, 1);
            err = measure(prop, P, vals); STAT.eased++;
            if (err > 0.02 && (prop.propertyValueType === PropertyValueType.COLOR || prop.propertyValueType === PropertyValueType.SHAPE)) {
                // colour and path speeds are reported in different units between versions: keep whichever matches
                mults = [255, 100, 1 / 255, 0.01]; best = 1;
                for (m = 0; m < mults.length; m++) { setEases(prop, P, vals, mults[m]); e2 = measure(prop, P, vals); if (e2 < err) { err = e2; best = mults[m]; } }
                setEases(prop, P, vals, best);
            }
if (err > 0.03) { warn(what + ": the graph differs from the reference by " + Math.round(err * 100) + "%; adjust it in the Graph Editor"); } // never fall back to a key on every frame
            STAT.worst = Math.max(STAT.worst, err);
        }
        if (P.loop) { prop.expression = 'loopOut("' + P.loop + '")'; }
        if (P.expr) { attempt(what + " expression", function () { prop.expression = P.expr; }); }
    }

    // ---- layers ----------------------------------------------------------------------------------------
    function buildShape(layer, s, what, fps) {
        var root = function () { return layer.property("ADBE Root Vectors Group"); };
        root().addProperty("ADBE Vector Group"); var gi = root().numProperties; root().property(gi).name = s.name;
        var inner = function () { return root().property(gi).property("ADBE Vectors Group"); };
        function add(match) { inner().addProperty(match); return inner().property(inner().numProperties); } // re-fetch: adding invalidates old references
        var p, i, d, dg, names;
        if (s.rect) { p = add("ADBE Vector Shape - Rect"); apply(p.property("ADBE Vector Rect Size"), s.rect.size, what + " size", fps); apply(p.property("ADBE Vector Rect Roundness"), s.rect.radius, what + " radius", fps); }
        if (s.ellipse) { p = add("ADBE Vector Shape - Ellipse"); apply(p.property("ADBE Vector Ellipse Size"), s.ellipse.size, what + " size", fps); }
        if (s.paths) { for (i = 0; i < s.paths.length; i++) { p = add("ADBE Vector Shape - Group"); apply(p.property("ADBE Vector Shape"), s.paths[i], what + " path", fps); } }
        if (s.trim) { p = add("ADBE Vector Filter - Trim"); apply(p.property("ADBE Vector Trim Start"), s.trim.start, what + " trim start", fps); apply(p.property("ADBE Vector Trim End"), s.trim.end, what + " trim end", fps); apply(p.property("ADBE Vector Trim Offset"), s.trim.offset, what + " trim offset", fps); }
        if (s.stroke) {
            p = add("ADBE Vector Graphic - Stroke");
            apply(p.property("ADBE Vector Stroke Color"), s.stroke.color, what + " stroke colour", fps); apply(p.property("ADBE Vector Stroke Opacity"), s.stroke.opacity, what + " stroke opacity", fps); apply(p.property("ADBE Vector Stroke Width"), s.stroke.width, what + " stroke width", fps);
            p.property("ADBE Vector Stroke Line Cap").setValue(s.stroke.cap); p.property("ADBE Vector Stroke Line Join").setValue(s.stroke.join);
            if (s.stroke.dash) {
                names = ["Dash 1", "Gap 1", "Dash 2", "Gap 2", "Dash 3", "Gap 3"];
                for (i = 0; i < s.stroke.dash.length; i++) { dg = inner().property(inner().numProperties).property("ADBE Vector Stroke Dashes"); d = dg.addProperty("ADBE Vector Stroke " + names[i]); d.setValue(s.stroke.dash[i]); }
                dg = inner().property(inner().numProperties).property("ADBE Vector Stroke Dashes"); d = dg.addProperty("ADBE Vector Stroke Offset"); apply(d, s.stroke.dashOffset, what + " dash offset", fps);
            }
        }
        if (s.fill) { p = add("ADBE Vector Graphic - Fill"); apply(p.property("ADBE Vector Fill Color"), s.fill.color, what + " fill", fps); apply(p.property("ADBE Vector Fill Opacity"), s.fill.opacity, what + " fill opacity", fps); if (s.fill.evenOdd) { p.property("ADBE Vector Fill Rule").setValue(2); } }
        var T = root().property(gi).property("ADBE Vector Transform Group");
        apply(T.property("ADBE Vector Anchor"), s.anchor, what + " anchor", fps); apply(T.property("ADBE Vector Position"), s.position, what + " position", fps); apply(T.property("ADBE Vector Scale"), s.scale, what + " scale", fps);
        apply(T.property("ADBE Vector Rotation"), s.rotation, what + " rotation", fps); apply(T.property("ADBE Vector Group Opacity"), s.opacity, what + " opacity", fps);
    }
    function slider(layer, name, value) { var e = layer.property("ADBE Effect Parade").addProperty("ADBE Slider Control"); e.name = name; layer.property("ADBE Effect Parade").property(name).property("ADBE Slider Control-0001").setValue(value); }
    function styleText(layer, t, what) {
        var sp = layer.property("ADBE Text Properties").property("ADBE Text Document"), d = sp.value, f;
        try { d.resetCharStyle(); } catch (e1) {} try { d.resetParagraphStyle(); } catch (e2) {}
        d.fontSize = t.size; d.applyFill = true; d.fillColor = [t.color[0], t.color[1], t.color[2]]; d.applyStroke = false; d.tracking = t.tracking;
        d.justification = t.align === "center" ? ParagraphJustification.CENTER_JUSTIFY : (t.align === "right" ? ParagraphJustification.RIGHT_JUSTIFY : ParagraphJustification.LEFT_JUSTIFY);
        if (t.leading) { try { d.autoLeading = false; } catch (e3) {} attempt(what + " leading", function () { d.leading = t.leading; }); }
        if (t.font) { d.font = t.font; }
        sp.setValue(d);
        if (t.font) {
            f = null; try { f = [].concat(app.fonts.getFontsByPostScriptName(t.font)); } catch (e4) {}
            if (f) { for (var fi = f.length - 1; fi >= 0; fi--) { if (f[fi].isSubstitute) { f.splice(fi, 1); } } } // a stand-in for a missing font is not the font
            if ((f && f.length === 0) || (!f && sp.value.font !== t.font)) { warn(what + ': font "' + t.font + '" is not installed; install it, or pick another in the Character panel'); }
        }
    }
    function buildText(layer, t, what, fps) {
        var i, r, an, props, sel, set, f, n, amount, x, d, u, count, addAnimator;
        styleText(layer, t, what);
        if (t.counter) {
            slider(layer, "Counter", 0); apply(layer.property("ADBE Effect Parade").property("Counter").property("ADBE Slider Control-0001"), t.counter.value, what + " counter", fps);
            x = 'var n = effect("Counter")(1).value.toFixed(' + t.counter.decimals + ').split(".");\n';
            if (t.counter.separator) { x += 'n[0] = n[0].replace(/\\B(?=(\\d{3})+(?!\\d))/g, ' + q(t.counter.separator) + ');\n'; }
            x += q(t.counter.prefix) + ' + n.join(".") + ' + q(t.counter.suffix) + ';';
            layer.property("ADBE Text Properties").property("ADBE Text Document").expression = x;
        }
        for (i = 0; i < t.reveals.length; i++) {
            r = t.reveals[i]; f = r.from; n = r.name;
            addAnimator = function (label) {
                layer.property("ADBE Text Properties").property("ADBE Text Animators").addProperty("ADBE Text Animator").name = label;
                count = layer.property("ADBE Text Properties").property("ADBE Text Animators").numProperties;
                if (f.position) { set("ADBE Text Position 3D", f.position); }
                if (f.scale) { set("ADBE Text Scale 3D", f.scale); }
                if (f.rotation !== undefined) { set("ADBE Text Rotation", f.rotation); }
                if (f.opacity !== undefined) { set("ADBE Text Opacity", f.opacity); }
                if (f.blur !== undefined) { set("ADBE Text Blur", [f.blur / 0.3, f.blur / 0.3]); }
                if (f.color) { set("ADBE Text Fill Color", f.color); }
                if (f.tracking !== undefined) { set("ADBE Text Tracking Amount", f.tracking); }
            };
            an = function () { return layer.property("ADBE Text Properties").property("ADBE Text Animators").property(count); };
            props = function () { return an().property("ADBE Text Animator Properties"); };
            set = function (match, v) { attempt(what + " " + match, function () { var p = props().addProperty(match); p.setValue(fit(p, v)); }); };
            attempt(what + " anchor grouping", function () { layer.property("ADBE Text Properties").property("ADBE Text More Options").property("ADBE Text Anchor Point Option").setValue(r.unit === 3 ? 2 : (r.unit === 4 ? 3 : 1)); });
            if (r.range) { // the way an editor does it: one animator, Offset with two keys
                addAnimator(n); an().property("ADBE Text Selectors").addProperty("ADBE Text Selector");
                sel = function () { return an().property("ADBE Text Selectors").property(1); };
                sel().property("ADBE Text Range Advanced").property("ADBE Text Range Type2").setValue(r.unit);
                sel().property("ADBE Text Range Advanced").property("ADBE Text Range Shape").setValue(r.range.shape);
                attempt(what + " selector easing", function () { sel().property("ADBE Text Range Advanced").property("ADBE Text Levels Max Ease").setValue(r.range.high); sel().property("ADBE Text Range Advanced").property("ADBE Text Levels Min Ease").setValue(r.range.low); });
                sel().property("ADBE Text Percent End").setValue(r.range.width);
                apply(sel().property("ADBE Text Percent Offset"), r.range.offset, what + " " + n + " offset", fps);
                continue;
            }
            if (r.units) { // overlapping letters or words: one animator each, with two keys
                for (u = 0; u < r.units.length; u++) {
                    addAnimator(n + " " + (u + 1)); an().property("ADBE Text Selectors").addProperty("ADBE Text Selector");
                    sel = function () { return an().property("ADBE Text Selectors").property(1); };
                    sel().property("ADBE Text Range Advanced").property("ADBE Text Range Units").setValue(2);
                    sel().property("ADBE Text Range Advanced").property("ADBE Text Range Type2").setValue(r.unit);
                    sel().property("ADBE Text Index End").setValue(u + 1); sel().property("ADBE Text Index Start").setValue(u);
                    apply(sel().property("ADBE Text Range Advanced").property("ADBE Text Selector Max Amount"), r.units[u], what + " " + n + " " + (u + 1), fps);
                }
                continue;
            }
            slider(layer, n + " Start", r.start); slider(layer, n + " Stagger", r.stagger); slider(layer, n + " Duration", r.duration);
            addAnimator(n);
            an().property("ADBE Text Selectors").addProperty("ADBE Text Expressible Selector"); sel = an().property("ADBE Text Selectors").property(1);
            attempt(what + " based on", function () { sel.property("ADBE Text Range Type2").setValue(r.unit); });
            amount = sel.property("ADBE Text Expressible Amount");
            amount.expression = '// Timing lives in the ' + n + ' sliders (Effect Controls)\n' +
                'var start = effect(' + q(n + " Start") + ')(1), gap = effect(' + q(n + " Stagger") + ')(1), dur = effect(' + q(n + " Duration") + ')(1);\n' +
                'var i = ' + (r.reverse ? 'textTotal - textIndex' : 'textIndex - 1') + ', x = dur > 0 ? (time - start - i * gap) / dur : (time - start - i * gap >= -0.0005 ? 1 : 0);\n' +
                'x = Math.min(1, Math.max(0, x));\nvar b = [' + r.ease.join(", ") + ']; // cubic-bezier easing\n' +
                'var lo = 0, hi = 1, u = x;\nfor (var n = 0; n < 24; n++) { u = (lo + hi) / 2; if (3*(1-u)*(1-u)*u*b[0] + 3*(1-u)*u*u*b[2] + u*u*u < x) { lo = u; } else { hi = u; } }\n' +
                'var y = x <= 0 ? 0 : x >= 1 ? 1 : 3*(1-u)*(1-u)*u*b[1] + 3*(1-u)*u*u*b[3] + u*u*u;\nvar a = ' + (r.out ? 'y' : '(1 - y)') + ' * 100;\n[a, a, a]';
        }
    }
    var BLEND = { normal: "NORMAL", multiply: "MULTIPLY", screen: "SCREEN", overlay: "OVERLAY", darken: "DARKEN", lighten: "LIGHTEN", colorDodge: "COLOR_DODGE", colorBurn: "COLOR_BURN", hardLight: "HARD_LIGHT", softLight: "SOFT_LIGHT", difference: "DIFFERENCE", exclusion: "EXCLUSION", add: "ADD", hue: "HUE", saturation: "SATURATION", color: "COLOR", luminosity: "LUMINOSITY" };
    var MATTE = { alpha: "ALPHA", alphaInverted: "ALPHA_INVERTED", luma: "LUMA", lumaInverted: "LUMA_INVERTED" };

    function createLayer(comp, c, l) {
        var L, src;
        if (l.type === "shape") { L = comp.layers.addShape(); }
        else if (l.type === "text") { L = comp.layers.addText(l.text.content); }
        else if (l.type === "null") { L = comp.layers.addNull(c.duration); }
        else if (l.type === "solid" || l.type === "adjustment") { L = comp.layers.addSolid([l.color[0], l.color[1], l.color[2]], l.name, Math.round(l.size[0]), Math.round(l.size[1]), 1, c.duration); solidsMade++; if (l.type === "adjustment") { L.adjustmentLayer = true; } }
        else if (l.type === "precomp") { L = comp.layers.add(compItems[l.comp]); }
        else { src = assetItems[l.asset]; if (!src) { warn(l.name + ": its file could not be imported, a placeholder solid was used"); L = comp.layers.addSolid([1, 0, 1], l.name, 100, 100, 1, c.duration); } else { L = comp.layers.add(src); } }
        L.name = l.name; STAT.layers++;
        return L;
    }
    function fillLayer(L, c, l) {
        var fps = c.fps, i, what = c.name + " / " + l.name, T, r, e, k, m, mg;
        L.startTime = l.start || 0;
        attempt(what + " in/out", function () { L.inPoint = l["in"]; L.outPoint = l.out; });
        if (l.threeD) { L.threeDLayer = true; }
        if (l.type === "text") { buildText(L, l.text, what, fps); }
        if (l.shapes) { for (i = 0; i < l.shapes.length; i++) { buildShape(L, l.shapes[i], what + " / " + l.shapes[i].name, fps); } }
        T = L.property("ADBE Transform Group");
        if (l.anchorCenter) { attempt(what + " centre anchor", function () { r = L.sourceRectAtTime(Math.max(l["in"], 0), false); T.property("ADBE Anchor Point").setValue(l.threeD ? [r.left + r.width / 2, r.top + r.height / 2, 0] : [r.left + r.width / 2, r.top + r.height / 2]); }); }
        else if (l.anchor) { apply(T.property("ADBE Anchor Point"), l.anchor, what + " anchor", fps); }
        else if (l.type === "null") { T.property("ADBE Anchor Point").setValue([0, 0]); }
        if (l.x) {
            T.property("ADBE Position").dimensionsSeparated = true;
            apply(T.property("ADBE Position_0"), l.x, what + " x", fps); apply(T.property("ADBE Position_1"), l.y, what + " y", fps); if (l.z) { apply(T.property("ADBE Position_2"), l.z, what + " z", fps); }
        } else if (l.position.sep) {
            T.property("ADBE Position").dimensionsSeparated = true;
            apply(T.property("ADBE Position_0"), l.position, what + " x", fps, function (v) { return v[0]; }); apply(T.property("ADBE Position_1"), l.position, what + " y", fps, function (v) { return v[1]; });
        } else { apply(T.property("ADBE Position"), l.position, what + " position", fps); }
        apply(T.property("ADBE Scale"), l.scale, what + " scale", fps); apply(T.property("ADBE Rotate Z"), l.rotation, what + " rotation", fps); apply(T.property("ADBE Opacity"), l.opacity, what + " opacity", fps);
        if (l.rotationX) { apply(T.property("ADBE Rotate X"), l.rotationX, what + " rotationX", fps); } if (l.rotationY) { apply(T.property("ADBE Rotate Y"), l.rotationY, what + " rotationY", fps); }
        if (l.masks) {
            for (i = 0; i < l.masks.length; i++) {
                m = l.masks[i]; mg = L.property("ADBE Mask Parade").addProperty("ADBE Mask Atom"); mg.name = m.name; mg = L.property("ADBE Mask Parade").property(i + 1);
                mg.maskMode = m.mode === "subtract" ? MaskMode.SUBTRACT : (m.mode === "intersect" ? MaskMode.INTERSECT : MaskMode.ADD);
                apply(mg.property("ADBE Mask Shape"), m.path, what + " mask", fps); apply(mg.property("ADBE Mask Feather"), m.feather, what + " mask feather", fps); apply(mg.property("ADBE Mask Opacity"), m.opacity, what + " mask opacity", fps); apply(mg.property("ADBE Mask Offset"), m.expansion, what + " mask expansion", fps);
            }
        }
        if (l.effects) {
            for (i = 0; i < l.effects.length; i++) {
                e = l.effects[i];
                attempt(what + " effect " + e.type, function () {
                    var fx = L.property("ADBE Effect Parade").addProperty(e.match), idx = L.property("ADBE Effect Parade").numProperties; if (e.name) { fx.name = e.name; }
                    for (k in e.props) { if (e.props.hasOwnProperty(k)) { apply(L.property("ADBE Effect Parade").property(idx).property(k), e.props[k], what + " " + e.type, fps); } }
                });
            }
        }
        if (l.blend !== "normal") { L.blendingMode = BlendingMode[BLEND[l.blend]]; }
        if (l.motionBlur) { L.motionBlur = true; } if (l.guide) { L.guideLayer = true; } if (l.hidden) { L.enabled = false; }
        if (l.label) { L.label = l.label; } if (l.comment) { L.comment = l.comment; }
    }

    function freeName(name) { // comps are found by name in expressions, so never share one with the open project
        var i, n = 1, taken = true, tryName = name;
        while (taken) { taken = false; for (i = 1; i <= app.project.numItems; i++) { if ((app.project.item(i) instanceof CompItem) && (app.project.item(i).name === tryName)) { taken = true; } } if (taken) { n++; tryName = name + " " + n; } }
        return tryName;
    }
    function newComp(c, folder) {
        var comp = app.project.items.addComp(freeName(c.name), c.width, c.height, 1, c.duration, c.fps);
        comp.parentFolder = folder; comp.bgColor = [c.background[0], c.background[1], c.background[2]]; comp.motionBlur = c.motionBlur; compItems[c.name] = comp;
        return comp;
    }
    function buildComp(c) {
        var comp = compItems[c.name], map = {}, i, l, L, m, mk;
        for (i = c.layers.length - 1; i >= 0; i--) { map[c.layers[i].id] = createLayer(comp, c, c.layers[i]); } // last first: each new layer goes on top
        for (i = 0; i < c.layers.length; i++) { l = c.layers[i]; if (l.parent) { L = map[l.id]; try { L.setParentWithJump(map[l.parent]); } catch (e) { L.parent = map[l.parent]; } } } // before any keys are set
        for (i = 0; i < c.layers.length; i++) { l = c.layers[i]; $.writeln("building " + l.name); fillLayer(map[l.id], c, l); }
        for (i = 0; i < c.layers.length; i++) {
            l = c.layers[i]; if (!l.matte) { continue; } L = map[l.id]; m = map[l.matte.layer]; mk = TrackMatteType[MATTE[l.matte.mode]];
            if (typeof L.setTrackMatte === "function") { L.setTrackMatte(m, mk); m.enabled = false; }
            else { m.moveBefore(L); L.trackMatteType = mk; } // before 2023 a matte has to sit directly above its layer
        }
        for (i = 0; i < c.markers.length; i++) { attempt("marker", (function (k) { return function () { comp.markerProperty.setValueAtTime(k.t, new MarkerValue(k.name)); }; }(c.markers[i]))); }
        return comp;
    }
    function buildControls(comp) {
        var L, i, c, fx, name, match;
        if (!SCENE.controls.length) { return null; }
        L = comp.layers.addNull(comp.duration); L.name = "CONTROLS"; L.label = 2; L.enabled = false; L.comment = "Change a colour or value here and every linked layer follows";
        for (i = 0; i < SCENE.controls.length; i++) {
            c = SCENE.controls[i]; match = c.type === "slider" ? "ADBE Slider Control" : "ADBE Color Control";
            fx = L.property("ADBE Effect Parade").addProperty(match); fx.name = c.name; L.property("ADBE Effect Parade").property(c.name).property(match + "-0001").setValue(c.value);
        }
        return L;
    }
    function addReference(comp) {
        var R = SCENE.reference, item, L, s, T; if (!R) { return; }
        attempt("reference layer", function () {
            var f = new File(root.fsName + "/reference/" + R.file); if (!f.exists) { throw new Error("missing " + f.fsName); }
            item = app.project.importFile(new ImportOptions(f)); item.parentFolder = assetsFolder; L = comp.layers.add(item); L.moveToEnd(); L.name = "REFERENCE (turn on to compare)"; L.guideLayer = true; L.enabled = false; try { L.audioEnabled = false; } catch (e) {}
            L.startTime = -R.start; if (!R.crop) { R.crop = [0, 0, item.width, item.height]; }
            s = comp.width / R.crop[2] * 100; T = L.property("ADBE Transform Group"); T.property("ADBE Anchor Point").setValue([R.crop[0], R.crop[1], 0]); T.property("ADBE Position").setValue([0, 0, 0]); T.property("ADBE Scale").setValue([s, s, 100]); L.locked = true;
        });
    }

    // ---- run -------------------------------------------------------------------------------------------
    var silent = SCENE.auto === true || $.getenv("AE_REANIMATE_SILENT") === "1", project, folder, assetsFolder, preFolder, i, out, n, mainComp, base, fatal = null, text, ctl;
    var current = SCENE.project === "current";
    project = current ? app.project : app.newProject(); // After Effects itself asks about unsaved work here
    if (!project) { alert("ae-reanimate: cancelled, nothing was built."); return; }
    app.beginUndoGroup("ae-reanimate");
    try {
        if (!current) { try { app.project.expressionEngine = "javascript-1.0"; } catch (e0) {} }
        folder = app.project.items.addFolder(SCENE.name); assetsFolder = app.project.items.addFolder("Assets"); assetsFolder.parentFolder = folder;
        for (i = 0; i < SCENE.assets.length; i++) {
            attempt("import " + SCENE.assets[i].file, (function (a) { return function () { var f = new File(root.fsName + "/assets/" + a.file); if (!f.exists) { throw new Error("file is missing"); } var it = app.project.importFile(new ImportOptions(f)); it.parentFolder = assetsFolder; assetItems[a.id] = it; }; }(SCENE.assets[i])));
        }
        if (SCENE.comps.length > 1) { preFolder = app.project.items.addFolder("Precomps"); preFolder.parentFolder = folder; }
        for (i = 0; i < SCENE.comps.length; i++) { newComp(SCENE.comps[i], SCENE.comps[i].name === SCENE.main ? folder : preFolder); }
        mainComp = compItems[SCENE.main]; ctl = buildControls(mainComp); // first, because linked properties point at it
        for (i = 0; i < SCENE.comps.length; i++) { buildComp(SCENE.comps[i]); }
        if (ctl) { ctl.moveToBeginning(); }
        addReference(mainComp);
        if (current) { LOG.push("Added to the open project as \"" + mainComp.name + "\". It is not saved yet: save it yourself, or undo once to remove it."); }
        else {
        base = root.fsName + "/" + SCENE.file; out = new File(base + ".aep"); n = 2; while (out.exists) { out = new File(base + "_v" + n + ".aep"); n++; } // never overwrite an edited project
        app.project.save(out); LOG.push("Saved: " + out.fsName);
        }
        attempt("open comp", function () { mainComp.openInViewer(); });
        if (SCENE.stills && SCENE.stills.length) {
            attempt("check stills", function () { var depth = app.project.bitsPerChannel; app.project.bitsPerChannel = 8; /* stills from a 32-bit project come out ten times too dark */ var d = new Folder(here.fsName + "/check"); if (!d.exists) { d.create(); } for (i = 0; i < SCENE.stills.length; i++) { mainComp.saveFrameToPng(SCENE.stills[i], new File(d.fsName + "/t_" + ("000000" + Math.round(SCENE.stills[i] * 1000)).slice(-6) + ".png")); }  app.project.bitsPerChannel = depth; });
        }
        if (!current) { app.project.save(out); } // the stills touched the project: save again, or the next build stops at "save changes?"
    } catch (err) { fatal = err; }
    app.endUndoGroup();
    LOG.push("After Effects " + app.version); LOG.push(STAT.layers + " layers, " + STAT.props + " properties, " + STAT.keys + " keyframes");
    LOG.push("Easing check: " + STAT.eased + " animated properties, worst error " + Math.round(STAT.worst * 1000) / 10 + "%");
    for (i = 0; i < SCENE.rules.length; i++) { LOG.push("Rule: " + SCENE.rules[i]); }
    if (fatal) { LOG.push("FAILED: " + fatal.toString() + (fatal.line ? " (line " + fatal.line + ")" : "")); }
    LOG.push(WARN.length + " warning(s)"); for (i = 0; i < WARN.length; i++) { LOG.push("- " + WARN[i]); }
    text = LOG.join("\n");
    try { var lf = new File(here.fsName + "/build-log.txt"); lf.encoding = "UTF-8"; if (lf.open("w")) { lf.write(text); lf.close(); } } catch (e9) {}
    $.writeln(text);
    if (!silent) { alert("ae-reanimate\n\n" + text); }
}());
