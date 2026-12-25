import { test, expect } from "bun:test"; import { join } from "node:path"; import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs"; import { tmpdir } from "node:os"; import { spawnSync } from "node:child_process";
import { quirks } from "./es-quirks.ts"; import { applyRules, PRESETS } from "../skills/ae-reanimate/scripts/rules.ts"; import { runInMockAE } from "./mock-ae.mjs"; import { compile, svgToShapes, splitMonotonic, EASE, bezierAt } from "../skills/ae-reanimate/scripts/scene.ts";
const S = join(import.meta.dir, "../skills/ae-reanimate/scripts"), dir = mkdtempSync(join(tmpdir(), "aer-"));
const build = (scene: string, out: string, ...x: string[]) => { const r = spawnSync("bun", [join(S, "build.ts"), "--scene", scene, "--out", out, ...x], { encoding: "utf8" }); if (r.status) throw new Error(r.stderr); return join(out, "build.jsx"); };
const starter = join(S, "../examples/starter.scene.json"), all = join(import.meta.dir, "everything.scene.json");
for (const modern of [true, false]) test(`every feature builds (After Effects ${modern ? "2023+" : "older"})`, () => {
  const st = runInMockAE(build(all, join(dir, "all" + modern)), { modern }); console.log(st.log);
  expect(st.log).not.toContain("FAILED"); expect(st.log).toContain("1 warning(s)"); expect(st.log).toContain("MissingFont-Bold"); expect(st.log).toContain("worst error 0."); expect(st.saved).toEndWith("Every_thing.aep");
  const main = st.comps.find((c: any) => c.name === 'Every "thing"'); expect(main._l[0].name).toBe("CONTROLS"); const names = main._l.map((l: any) => l.name); expect(names.indexOf("words - clip")).toBe(names.indexOf("words") - 1);
});
test("starter: easing survives the trip into After Effects keyframes", () => { const st = runInMockAE(build(starter, join(dir, "st"))); const card = st.comps[0]._l.find((l: any) => l.name === "Card"), p = card.property("ADBE Transform Group").property("ADBE Position"); expect(p.numKeys).toBe(2); expect(p.valueAtTime(0.5)[1]).toBeCloseTo(370 - 180 * bezierAt(EASE.easeOutExpo, 1 / 3), 0); });
test("an existing project is never overwritten", () => { const st = runInMockAE(build(starter, join(dir, "st2")), { opts: { exists: ["Starter.aep"] } }); expect(st.saved).toEndWith("Starter_v2.aep"); });
test("the script is plain ES3 and ASCII", async () => { const s = readFileSync(build(all, join(dir, "es3")), "utf8"); expect(/[^\x00-\x7f]/.test(s)).toBe(false); const { parse } = await import("acorn"); parse(s, { ecmaVersion: 3 }); });
test("mistakes are reported with their location", () => { const b = { comp: { width: 10, height: 10, fps: 30, duration: 1 }, layers: [{ id: "a", type: "shape", postion: [0, 0], opacity: { keys: [{ t: 0, v: 0, ease: "bouncy" }, { t: 1, v: 100 }] }, shapes: [{ rect: { size: [1, 1] }, fill: "red" }] }] }; expect(() => compile(b)).toThrow(/did you mean "position"[\s\S]*unknown easing "bouncy"|unknown easing[\s\S]*position/); });
test("svg paths", () => { const c = svgToShapes("M0 0h10v10h-10z")[0]; expect(c.c).toBe(true); expect(c.v).toEqual([[0, 0], [10, 0], [10, 10], [0, 10]]); expect(svgToShapes("M10 0A10 10 0 1 1-10 0A10 10 0 1 1 10 0Z")[0].v.length).toBe(4); expect(svgToShapes("M0 0a5 5 0 0110 0")[0].v.at(-1)).toEqual([10, 0]); });
test("overshoot splits exactly at the peak", () => { const p = splitMonotonic(EASE.easeOutBack); expect(p.length).toBe(2); expect(p[0].y1).toBeGreaterThan(1.05); expect(bezierAt(EASE.easeOutBack, p[0].x1)).toBeCloseTo(p[0].y1, 3); });

const json = (p: string) => JSON.parse(readFileSync(p, "utf8")), rules = (name: string, r: any) => { const p = join(dir, name + ".json"); writeFileSync(p, JSON.stringify(r)); return p; };
test("nothing After Effects' script engine misreads", () => { expect(quirks(readFileSync(build(all, join(dir, "q")), "utf8"))).toEqual([]); });
test("rule: no expressions leaves only keyframes", () => {
  const st = runInMockAE(build(all, join(dir, "noex"), "--rules", rules("noex", { expressions: "none" }))); console.log(st.log); expect(st.log).not.toContain("FAILED"); expect(st.log).toContain("worst error 0.");
  const seen: string[] = []; const go = (g: any) => { if (g._x) seen.push(g.matchName + ": " + g._x); for (const c of g._c || []) go(c); }; for (const c of st.comps) for (const l of c._l) l._g.forEach(go); expect(seen.length).toBe(1); expect(seen[0]).toContain("Counter"); // only the number display
  const main = st.comps.find((c: any) => c.name.startsWith("Every")), spin = main._l.find((l: any) => l.name === "spin").property("ADBE Transform Group").property("ADBE Rotate Z"); expect(spin.valueAtTime(1.25)).toBeCloseTo(45, 1); expect(spin.valueAtTime(2.6)).toBeCloseTo(18, 1);
  const w = main._l.find((l: any) => l.name === "words").property("ADBE Text Properties").property("ADBE Text Animators"); expect(w.numProperties).toBe(4 + 18);
});
test("rule: build into the open project", () => { const st = runInMockAE(build(starter, join(dir, "cur"), "--rules", rules("cur", { project: "current" })), { opts: { open: ["Starter"] } }); expect(st.made).toBe(0); expect(st.saved).toBe(null); expect(st.comps[0].name).toBe("Starter 2"); expect(st.log).toContain("not saved yet"); expect(st.log).not.toContain("FAILED"); });
test("rules: speed, colour, font, easing, overshoot, only, controls", () => {
  const { scene } = applyRules(json(starter), { speed: 2, colors: { "#FFD23F": "#0055ff", "#ff5a36": "#112233" }, fonts: { "*": "Arial-BoldMT" }, overshoot: "off", only: ["card", "dot", "title", "bar"] });
  const L = Object.fromEntries(scene.layers.map((l: any) => [l.id, l])); expect(scene.comp.duration).toBe(1.1); expect(L.card.position.keys[1].t).toBeCloseTo(0.55); expect(L.bar.shapes[0].fill).toBe("#0055ff"); expect(scene.controls[0].value).toBe("#112233"); expect(L.title.text.font).toBe("Arial-BoldMT"); expect(L.title.text.family).toBe("Arial"); expect(L.dot.scale.keys[0].ease).toEqual([0.34, 1, 0.64, 1]); expect(L.title.text.reveals[0].stagger).toBeCloseTo(0.025);
  expect(applyRules(json(starter), { easing: "easy-ease" }).scene.layers[3].position.keys[0].ease).toBe("easy-ease");
  expect(applyRules(json(starter), { only: ["card"] }).scene.layers.length).toBe(1);
  const two = json(starter); two.layers[1].shapes[0].fill = "#35d0ba"; const r = applyRules(two, { autoControls: true }).scene; expect(r.controls.length).toBe(2); expect(r.layers[2].shapes[0].fill).toEqual({ link: r.controls[1].name });
});
test("rules that cannot be kept stop the build", () => { expect(() => applyRules(json(starter), { colors: { "#123456": "#fff" } })).toThrow(/not used/); expect(() => applyRules(json(starter), { maxLayers: 2 })).toThrow(/limit is 2/); expect(() => applyRules(json(all), { skip: ["rig"] })).toThrow(/needed by "pill"/); expect(() => build(starter, join(dir, "bad"), "--rules", rules("bad", { sped: 2 }))).toThrow(/unknown rule/); });
for (const p of Object.keys(PRESETS)) test(`preset ${p} builds`, () => { const st = runInMockAE(build(starter, join(dir, p), "--rules", p)); expect(st.log).not.toContain("FAILED"); expect(st.log).toContain("0 warning(s)"); });

test("a pause with a squeeze is three keys and the graph", () => {
  const st = runInMockAE(build(join(S, "../examples/pause-squeeze.scene.json"), join(dir, "ps"))); expect(st.log).not.toContain("FAILED"); const T = st.comps[0]._l[0].property("ADBE Transform Group"), p = T.property("ADBE Position"), q = T.property("ADBE Scale");
  expect(p.numKeys).toBe(3); expect(q.numKeys).toBe(3); expect(q._k[1].t).toBeCloseTo(p._k[1].t, 5); expect(p._k[1].i[0].speed).toBeCloseTo(0, 3); expect(p._k[1].i[0].influence).toBeCloseTo(90, 3); expect(p._k[1].o[0].influence).toBeCloseTo(100, 3);
});
test("letters use one range selector with two keys when they can", () => { const s = json(starter); Object.assign(s.layers[0].text.reveals[0], { stagger: 0.1, duration: 0.4 }); const f = join(dir, "range.json"); writeFileSync(f, JSON.stringify(s)); const st = runInMockAE(build(f, join(dir, "range"))); expect(st.log).toContain("0 warning(s)"); const A = st.comps[0]._l.find((l: any) => l.name === "Title").property("ADBE Text Properties").property("ADBE Text Animators"); expect(A.numProperties).toBe(1); expect(A.property(1).property("ADBE Text Selectors").property(1).property("ADBE Text Percent Offset").numKeys).toBe(2); });
test("a key on every frame is refused", () => { const s = json(starter); s.layers[3].position = { keys: Array.from({ length: 20 }, (_, i) => ({ t: i / 30, v: [i * i, 0] })) }; expect(() => applyRules(s, {})).toThrow(/an editor would use 4 or fewer/); });
test("only video files", () => { for (const f of ["https://youtu.be/x", "a.gif", "a.html"]) { const r = spawnSync("bun", [join(S, "extract.ts"), "--video", f], { encoding: "utf8" }); expect(r.status).toBe(1); } });

test("--auto leaves a clean folder: the .aep on top, scripts and reports in _build, no pop-up", () => {
  const out = join(dir, "auto"); build(starter, out, "--auto"); const st = runInMockAE(join(out, "_build", "build.jsx"));
  expect(st.saved).toBe(join(out, "Starter.aep")); expect(st.alerts).toEqual([]); expect(st.stills.every((s: string) => s.startsWith(join(out, "_build", "check")))).toBe(true);
  expect(readdirSync(out)).toEqual(["_build"]);
});
