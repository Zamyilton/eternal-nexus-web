// Renders share.html into the link preview pictures:
//   apps/web/src/app/opengraph-image.jpg  (WhatsApp, Facebook, Instagram, LinkedIn…)
//   apps/web/src/app/twitter-image.jpg    (X)
// Needs Playwright with Chromium (Claude Code on the web has it):
//   node tools/share-image/render.mjs
// Kept under ~300 KB so WhatsApp shows the large preview.

import { createRequire } from "node:module";
import { copyFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
let playwright;
for (const from of [here, "/opt/node-tools/node_modules"]) {
  try {
    playwright = require(require.resolve("playwright", { paths: [from] }));
    break;
  } catch {}
}
if (!playwright) throw new Error("Playwright isn't installed here.");

const app = resolve(here, "../../apps/web/src/app");
const out = resolve(app, "opengraph-image.jpg");
const browser = await playwright.chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
await page.goto(pathToFileURL(resolve(here, "share.html")).href, { waitUntil: "networkidle" });
await page.evaluate(() => document.fonts.ready);
await page.screenshot({ path: out, type: "jpeg", quality: 88 });
await browser.close();
copyFileSync(out, resolve(app, "twitter-image.jpg"));
console.log(`wrote ${out} and twitter-image.jpg`);
