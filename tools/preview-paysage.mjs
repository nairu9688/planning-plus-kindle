// Aperçus paysage tels que la Kindle les affiche : écran portrait 600 × 800, contenu tourné.
// Usage : node tools/preview-paysage.mjs → docs/previews/paysage-*.png
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";

const { chromium } = createRequire(import.meta.url)("playwright");
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = path.join(root, "docs/previews");
mkdirSync(out, { recursive: true });
const base = pathToFileURL(path.join(root, "ui/index.html")).href;
const SHOTS = [
  ["accueil", "now=2026-11-25T10:36"],
  ["veille", "now=2026-11-25T10:36&view=sleep"],
  ["agenda", "now=2026-11-25T10:36&view=agenda"],
  ["agenda-7", "now=2026-11-25T10:36&view=agenda&ag=7"],
  ["plus", "now=2026-11-25T10:36&view=plus"],
  ["echeances", "now=2026-11-25T10:36&view=echeances"],
  ["session", "now=2026-11-25T20:02&view=session&pick=droit&what=Fiche"],
  ["chrono", "now=2026-11-25T20:49&view=running&focus=47"],
  ["devoirs", "now=2026-11-25T10:36&view=devoirs"],
];
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 600, height: 800 }, deviceScaleFactor: 2, timezoneId: "Europe/Paris", locale: "fr-FR" });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
for (const [name, q] of SHOTS) {
  await page.goto(`${base}?${q}&orient=landscape`);
  await page.waitForTimeout(250);
  await page.addStyleTag({ content: "html{filter:grayscale(1)}" });
  await page.screenshot({ path: path.join(out, `paysage-${name}.png`) });
  const overflow = await page.evaluate(() => {
    const app = document.getElementById("app").getBoundingClientRect();
    return [...document.querySelectorAll("#app .view *")].filter((el) => {
      const r = el.getBoundingClientRect();
      return r.width && (r.right > app.right + 1 || r.bottom > app.bottom + 1 || r.left < app.left - 1 || r.top < app.top - 1);
    }).length;
  });
  console.log(`${name}${overflow ? `  ⚠ ${overflow} élément(s) hors cadre` : ""}`);
}
await browser.close();
if (errors.length) { console.error("Erreurs JS :", errors); process.exit(1); }
