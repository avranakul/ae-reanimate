// Run once. Installs what the tools need and checks that it works, on Windows, macOS and Linux.
// To keep it off C:, first set PLAYWRIGHT_BROWSERS_PATH and BUN_INSTALL_CACHE_DIR to folders on another drive.
import { existsSync } from "node:fs";
import path from "node:path";
const bun = (...args: string[]) => Bun.spawnSync([process.execPath, ...args], { cwd: import.meta.dir, stdout: "inherit", stderr: "inherit" }).exitCode === 0;
if (!existsSync(path.join(import.meta.dir, "node_modules/pngjs")) && !bun("install") && !bun("install", "--ignore-scripts")) { console.error("The packages could not be installed. Is there an internet connection?"); process.exit(1); }
const { ffmpegFile } = await import("./kit.ts"); console.log("video tool:", ffmpegFile());
const { launchBrowser } = await import("./browser.ts"), works = async () => { try { await (await launchBrowser()).close(); return true; } catch { return false; } };
if (!(await works())) { console.log("Downloading a browser for the preview, about 150 MB"); bun("x", "playwright", "install", "chromium"); if (!(await works())) { console.error("The preview browser does not start. Install Google Chrome, or set CHROMIUM_PATH."); process.exit(1); } }
console.log("preview browser: ok\nReady."); process.exit(0);
