// Aperçus des écrans à la résolution d'une Kindle Paperwhite (1236 × 1648), en niveaux de gris e-ink.
// Usage : node tools/preview.mjs  →  docs/previews/*.png
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";

// Playwright est préinstallé globalement (NODE_PATH), sinon `npm i -D playwright`.
const { chromium } = createRequire(import.meta.url)("playwright");
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = path.join(root, "docs/previews");
mkdirSync(out, { recursive: true });
const base = pathToFileURL(path.join(root, "ui/index.html")).href;

// « Maintenant » des données d'exemple : mercredi 25 novembre 2026.
export const SHOTS = [
  { name: "01-accueil", q: "now=2026-11-25T10:36", title: "Accueil", desc: "Ce que tu vois en réveillant la Kindle : cours en cours et suivant, prochain DS, khôlle, ce soir, à rendre." },
  { name: "02-veille-jour", q: "now=2026-11-25T10:36&view=sleep", title: "Veille · journée", desc: "Écran de veille posé en journée : la suite de ta journée." },
  { name: "03-veille-soir", q: "now=2026-11-25T22:14&view=sleep", title: "Veille · soir", desc: "Posée le soir, la Kindle affiche déjà demain." },
  { name: "04-session-choix", q: "now=2026-11-25T20:02&view=session&pick=droit&what=Fiche", title: "Session libre", desc: "Une matière, une précision facultative en un tap, et c'est parti. Zéro clavier." },
  { name: "05-session-deja-fait", q: "now=2026-11-25T20:02&view=session&pick=maths&mode=done", title: "Session · déjà fait", desc: "Ajouter des minutes faites sans chrono." },
  { name: "06-chrono", q: "now=2026-11-25T20:49&view=running&focus=47", title: "Chrono", desc: "Plein écran, rafraîchi à la minute (e-ink)." },
  { name: "07-accueil-chrono", q: "now=2026-11-25T20:49&focus=47", title: "Accueil · chrono en cours", desc: "Le chrono reste visible partout." },
  { name: "13-ce-soir", q: "now=2026-11-25T18:40&view=soir", title: "Ce soir", desc: "Étude ou maison, programme à cocher, commencer la première tâche." },
  { name: "14-agenda-semaine", q: "now=2026-11-25T10:36&view=agenda&ag=7", title: "Agenda · 7 jours", desc: "La semaine à l'horizontale, pastilles des devoirs." },
  { name: "15-postit", q: "now=2026-11-25T10:36&note=n2", title: "Post-it agrandi", desc: "Toucher un post-it l'ouvre en grand ; Ranger seulement sur demande." },
  { name: "08-agenda", q: "now=2026-11-25T10:36&view=agenda", title: "Agenda 3 jours", desc: "Cours, khôlles et sessions, avec l'heure actuelle." },
  { name: "09-devoirs", q: "now=2026-11-25T10:36&view=devoirs", title: "Devoirs", desc: "Un tap pour cocher, synchronisé avec Google Tasks." },
  { name: "10-echeances", q: "now=2026-11-25T10:36&view=echeances", title: "Échéances", desc: "DS avec jauge de préparation, khôlles, concours blanc." },
  { name: "11-plus", q: "now=2026-11-25T10:36&view=plus", title: "Plus", desc: "Lanceur d'applis (KOReader, Anki…) et réglages." },
  { name: "12-hors-ligne", q: "now=2026-11-26T07:48&offline=1", title: "Hors ligne", desc: "Sans wifi : dernières données, recalculées à l'heure actuelle, actions mises en attente." },
];

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 618, height: 824 }, deviceScaleFactor: 2, timezoneId: "Europe/Paris", locale: "fr-FR" });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
for (const s of SHOTS) {
  await page.goto(`${base}?${s.q}`);
  await page.waitForTimeout(250);
  await page.addStyleTag({ content: "html{filter:grayscale(1)}" });
  await page.screenshot({ path: path.join(out, `${s.name}.png`) });
  const overflow = await page.evaluate(() => {
    const app = document.getElementById("app").getBoundingClientRect();
    return [...document.querySelectorAll("#app *")].filter((el) => {
      const r = el.getBoundingClientRect();
      return r.width && (r.right > app.right + 1 || r.bottom > app.bottom + 1);
    }).length;
  });
  console.log(`${s.name}.png${overflow ? `  ⚠ ${overflow} élément(s) débordent` : ""}`);
}
await browser.close();
if (errors.length) { console.error("Erreurs JS :", errors); process.exit(1); }
