import { chromium, type Browser } from "playwright";
/** The browser that draws the preview: CHROMIUM_PATH if set, else the downloaded one, else Chrome or Edge from this computer. */
export async function launchBrowser(): Promise<Browser> {
  const tries = process.env.CHROMIUM_PATH ? [{ executablePath: process.env.CHROMIUM_PATH }] : [{}, { channel: "chrome" }, { channel: "msedge" }]; let problem: unknown;
  for (const t of tries) { try { return await chromium.launch(t); } catch (e) { problem ??= e; } }
  throw problem;
}
