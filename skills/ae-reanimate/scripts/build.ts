// scene.json -> a folder with build.jsx, a double-click launcher and the assets. Running it creates the .aep.
import { copyFileSync, existsSync, readFileSync, writeFileSync, chmodSync, mkdirSync, readdirSync } from "node:fs";
import { basename, extname, join } from "node:path";
import { spawnSync } from "node:child_process";
import { box, folder, full, HERE, options, seconds, toNumber } from "./kit.ts";
import { loadRuled } from "./rules.ts";

const HELP = `
build.ts: turn a scene.json into an After Effects project builder.

  bun build.ts --scene <scene.json> --out <folder> [options]

  --rules FILE|PRESET  rules to follow (default: rules.json beside the scene; presets: exact, editor, keyframes-only, simple)
  --name N             project and file name (default: the comp name)
  --reference FILE     add the reference video as a hidden guide layer at the bottom of the comp
  --ref-start T        time in the reference where the comp starts, default 0
  --ref-crop x,y,w,h   part of the reference frame the comp covers, in source pixels
  --ae PATH            AfterFX.exe, its folder, or the macOS .app; written into the launcher
  --stills N           PNG stills After Effects saves into check/ so the result can be verified, default 12 (0 = none)
  --auto               for builds you start yourself: no summary window, and build.jsx, the launchers, build-log.txt
                       and check/ go into <folder>/_build so the user finds only the .aep and its media
  --run                start After Effects now and wait for build-log.txt (only when it is installed on this machine)
  --check              only validate the scene

Writes <folder>/build.jsx, "Build <name>.bat" and ".command", assets/, reference/ (--run implies --auto).
Running the launcher (or File > Scripts > Run Script File > build.jsx) saves <folder>/<name>.aep and build-log.txt.
An existing .aep is never overwritten: the next one is <name>_v2.aep.
`;
const a = options(HELP, "scene"); if (!a.out && !a.check) { console.error("say where to build with --out <folder>"); process.exit(1); }
let c; try { c = loadRuled(full(a.scene), a.rules); } catch (e: any) { console.error(e.message); process.exit(1); }
for (const w of c.warnings) console.error("note:", w);
for (const s of c.assets) if (!existsSync(s.src)) { console.error(`asset "${s.id}" not found: ${s.src}`); process.exit(1); }
if (a.check) { console.log(`ok: ${c.comps.length} comp(s), ${c.comps.reduce((n, x) => n + x.layers.length, 0)} layers`); process.exit(0); }

const name = String(a.name && a.name !== true ? a.name : c.main), file = name.replace(/[^\p{L}\p{N} ._-]+/gu, "").trim().replace(/\s+/g, "_") || "scene";
const out = folder(full(a.out)), auto = Boolean(a.auto || a.run), kit = auto ? folder(join(out, "_build")) : out;
if (c.assets.length) { mkdirSync(join(out, "assets"), { recursive: true }); for (const s of c.assets) copyFileSync(s.src, join(out, "assets", s.file)); }
let reference: any = null;
if (a.reference && c.rules.reference === false) console.error("note: the rules leave the reference layer out");
if (a.reference && c.rules.reference !== false) {
  if (c.rules.speed && c.rules.speed !== 1) console.error("note: speed was changed, so the reference layer will not line up in time");
  const src = full(a.reference); mkdirSync(join(out, "reference"), { recursive: true });
  const f = "reference" + extname(src).toLowerCase(); if (join(out, "reference", f) !== src) copyFileSync(src, join(out, "reference", f));
  const cropped = box(a["ref-crop"]);
  reference = { file: f, start: seconds(a["ref-start"]), crop: cropped ? [cropped.x, cropped.y, cropped.w, cropped.h] : null };
  if (extname(src).toLowerCase() === ".webm") console.error("note: After Effects cannot import .webm; convert the reference to .mp4 first");
}
const main = c.comps.find((x) => x.name === c.main), N = toNumber(a.stills, 12);
const stills = Array.from({ length: N }, (_, i) => Math.round(((i + 0.5) / N) * main.duration * main.fps) / main.fps);
const data = { name, file, main: c.main, comps: c.comps, assets: c.assets.map((s) => ({ id: s.id, file: s.file })), controls: c.controls, reference, stills, project: c.rules.project || "new", rules: c.ruleLog, auto, tucked: auto };
// ExtendScript reads files in the system code page unless told otherwise, so keep the script pure ASCII
const json = JSON.stringify(data, (k, v) => (k === "fontFile" ? undefined : typeof v === "number" ? +v.toFixed(6) : v)).replace(/[\u007f-\uffff]/g, (ch) => "\\u" + ch.charCodeAt(0).toString(16).padStart(4, "0")).replace(/("layers":\[|\},)(\{"id")/g, "$1\n$2");
writeFileSync(join(kit, "build.jsx"), `// Built by ae-reanimate. Run in After Effects: File > Scripts > Run Script File...\nvar SCENE = ${json};\n` + readFileSync(join(HERE, "..", "assets", "runtime.jsx"), "utf8"));

let ae = a.ae && a.ae !== true ? String(a.ae).replace(/^"|"$/g, "") : "";
if (ae && !/AfterFX\.exe$/i.test(ae) && !/\.app\/?$/.test(ae)) ae = ae.replace(/[\\/]$/, "") + (/Support Files$/i.test(ae.replace(/[\\/]$/, "")) ? "\\AfterFX.exe" : "\\Support Files\\AfterFX.exe");
if (/["%\r\n]/.test(ae)) { console.error("--ae: that path has characters that are not allowed"); process.exit(1); }
const winAe = /\.exe$/i.test(ae) ? ae : "", macAe = /\.app\/?$/.test(ae) ? ae.replace(/\/$/, "") : "";
writeFileSync(join(kit, `Build ${file}.bat`), ["@echo off", "chcp 65001 >nul", `set "AE=${winAe}"`, 'if not exist "%AE%" for /d %%D in ("%ProgramFiles%\\Adobe\\Adobe After Effects *") do if exist "%%D\\Support Files\\AfterFX.exe" set "AE=%%D\\Support Files\\AfterFX.exe"', 'if not exist "%AE%" (echo After Effects was not found. In After Effects use File ^> Scripts ^> Run Script File and pick build.jsx. & pause & exit /b 1)', 'start "" "%AE%" -r "%~dp0build.jsx"', ""].join("\r\n"));
const cmd = join(kit, `Build ${file}.command`);
writeFileSync(cmd, `#!/bin/bash\nDIR="$(cd "$(dirname "$0")" && pwd)"\nAPP='${(macAe ? basename(macAe, ".app") : "").replace(/'/g, "")}'\n[ -z "$APP" ] && APP="$(basename "$(ls -d /Applications/Adobe\\ After\\ Effects*/Adobe\\ After\\ Effects*.app | sort | tail -1)" .app)"\nosascript -e "tell application \\"$APP\\" to activate" -e "tell application \\"$APP\\" to DoScriptFile \\"$DIR/build.jsx\\""\n`);
try { chmodSync(cmd, 0o755); } catch {}
console.log(`wrote ${join(kit, "build.jsx")} (${c.comps.reduce((n, x) => n + x.layers.length, 0)} layers)`);

if (a.run) {
  const log = join(kit, "build-log.txt");
  const { statSync } = await import("node:fs"); const t0 = existsSync(log) ? statSync(log).mtimeMs : 0;
  const env = { ...process.env, AE_REANIMATE_SILENT: "1" };
  if (process.platform === "win32") {
    let exe = winAe;
    if (!exe || !existsSync(exe)) { const root = join(process.env.ProgramFiles || "C:\\Program Files", "Adobe"); const found = existsSync(root) ? readdirSync(root).filter((d) => d.startsWith("Adobe After Effects")).sort().map((d) => join(root, d, "Support Files", "AfterFX.exe")).filter(existsSync) : []; exe = found.pop() || ""; }
    if (!exe) { console.error("After Effects not found: pass --ae"); process.exit(1); }
    Bun.spawn([exe, "-r", join(kit, "build.jsx")], { env, stdio: ["ignore", "ignore", "ignore"] }).unref();
  } else if (process.platform === "darwin") spawnSync("bash", [cmd], { stdio: "inherit", env });
  else { console.error("--run needs Windows or macOS with After Effects; copy the folder there and double-click the launcher"); process.exit(1); }
  for (let i = 0; i < 300; i++) { await Bun.sleep(1000); if (existsSync(log) && statSync(log).mtimeMs > t0) { console.log(readFileSync(log, "utf8")); process.exit(0); } }
  console.error("no build-log.txt after 5 minutes. Look at After Effects: it may be waiting on a dialog, or scripts may not be allowed to write files (Preferences > Scripting & Expressions)."); process.exit(1);
}
