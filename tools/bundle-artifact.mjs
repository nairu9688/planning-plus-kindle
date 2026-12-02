// Page d'aperçu en ligne (Artifact claude.ai) : le vrai code de ui/ dans un cadre de Kindle,
// avec des raccourcis vers chaque scène. Polices via Google Fonts (pas de .otf intégrés).
// Usage : node tools/bundle-artifact.mjs → dist/apercu-en-ligne.html
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const r = (p) => readFileSync(path.join(root, p), "utf8");

// CSS de l'appli, limité à #app pour ne pas toucher la page autour.
const appCss = (r("ui/css/app.css") + "\n" + r("ui/css/themes.css"))
  .replace(/@font-face[^\n]*\n/g, "")
  .replace(/"Newsreader Display"/g, '"Newsreader"')
  .replace(/^\* \{/m, ":where(#app, #app *) {")
  .replace(/^html, body \{[^\n]*\n/m, "")
  .replace(/^body \{[^\n]*\n/m, "")
  .replace(/^svg \{[^\n]*\n/m, "#app svg { display: inline-block; }\n")
  .replace(/"Inter Display", "Inter"/g, '"Inter Tight", "Inter"')
  .replace(/^#app \{/m, '#app { font-family: "Inter", system-ui, sans-serif; font-size: 15px; line-height: 1.3; color: #1c1c1e; -webkit-font-smoothing: antialiased; filter: grayscale(1);');

const js = ["ui/js/logic.js", "ui/js/icons.js", "ui/js/bridge.js", "ui/mock/sample-data.js", "ui/mock/mock.js", "ui/js/app.js"]
  .map(r).join("\n;\n").replace(/<\/script/g, "<\\/script");

const SCENES = [
  ["accueil", "Accueil", "Au réveil, 10h36", { now: "2026-11-25T10:36", view: "home" }],
  ["veille-jour", "Veille · journée", "Posée en journée", { now: "2026-11-25T10:36", view: "sleep" }],
  ["veille-soir", "Veille · soir", "Posée à 22h14 : demain", { now: "2026-11-25T22:14", view: "sleep" }],
  ["session", "Session libre", "Matière, précision, go", { now: "2026-11-25T20:02", view: "session" }],
  ["chrono", "Chrono", "47 min de droit", { now: "2026-11-25T20:49", view: "running", focus: 47 }],
  ["ce-soir", "Ce soir", "Étude ou maison, programme", { now: "2026-11-25T18:40", view: "soir" }],
  ["agenda", "Agenda", "3 jours, avec flèches", { now: "2026-11-25T10:36", view: "agenda" }],
  ["agenda-7", "Agenda · 7 jours", "La semaine à l'horizontale", { now: "2026-11-25T10:36", view: "agenda", ag: "7" }],
  ["devoirs", "Devoirs", "Un tap pour cocher", { now: "2026-11-25T10:36", view: "devoirs" }],
  ["echeances", "Échéances", "DS, khôlles, CB", { now: "2026-11-25T10:36", view: "echeances" }],
  ["plus", "Plus", "Applis et réglages", { now: "2026-11-25T10:36", view: "plus" }],
  ["hors-ligne", "Hors ligne", "Jeudi 7h48, sans wifi", { now: "2026-11-26T07:48", view: "home", offline: true }],
];

const page = `<title>Planning+ Kindle</title>
<meta name="claude:viewport-fit-sides" content="cover">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Inter+Tight:wght@700&family=Google+Sans:wght@400;500;700&family=Newsreader:ital,opsz,wght@0,6..72,400;0,6..72,600;1,6..72,500&family=JetBrains+Mono:wght@500;700&family=Caveat:wght@600&display=swap">
<style>
/* Mise en page : la Kindle à gauche, les scènes à droite (empilées sur téléphone). */
:root {
  --bg: #e8e8ec; --fg: #17171a; --muted: #5d5d66; --line: #cfcfd6; --chip: #ffffff; --chip-on: #17171a; --chip-on-fg: #ffffff;
  --bezel: #202024; --bezel-edge: #34343a;
  --font: "Inter", system-ui, -apple-system, "Segoe UI", sans-serif;
  --display: "Inter Tight", "Inter", system-ui, sans-serif;
}
@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) {
  --bg: #111114; --fg: #ececf1; --muted: #9a9aa6; --line: #2c2c33; --chip: #1c1c21; --chip-on: #ececf1; --chip-on-fg: #111114;
  --bezel: #2a2a30; --bezel-edge: #3a3a42; color-scheme: dark } }
:root[data-theme="dark"] {
  --bg: #111114; --fg: #ececf1; --muted: #9a9aa6; --line: #2c2c33; --chip: #1c1c21; --chip-on: #ececf1; --chip-on-fg: #111114;
  --bezel: #2a2a30; --bezel-edge: #3a3a42; color-scheme: dark }
body { background: var(--bg); color: var(--fg); font-family: var(--font); }
.pk-wrap { max-width: 1040px; margin: 0 auto; padding-block: 28px 40px; padding-left: max(16px, env(safe-area-inset-left, 0px)); padding-right: max(16px, env(safe-area-inset-right, 0px)); }
.pk-head h1 { font-family: var(--display); font-size: clamp(28px, 5vw, 40px); letter-spacing: -0.03em; margin: 0; text-wrap: balance; }
.pk-head p { color: var(--muted); font-size: 15px; line-height: 1.5; margin: 8px 0 0; max-width: 62ch; }
.pk-main { display: grid; grid-template-columns: minmax(0, 470px) minmax(0, 1fr); gap: 32px; margin-top: 28px; align-items: start; }
.pk-device { background: var(--bezel); border: 1px solid var(--bezel-edge); border-radius: 34px; padding: 22px 22px 54px; box-shadow: 0 18px 40px rgba(0,0,0,.18); }
.pk-screen { background: #fff; border-radius: 4px; overflow: hidden; }
.pk-side h2 { font-size: 12px; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; color: var(--muted); margin: 0 0 10px; }
.pk-scenes { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
.pk-styles { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
@media (max-width: 520px) { .pk-styles { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
.pk-scene { text-align: left; font: inherit; color: var(--fg); background: var(--chip); border: 1px solid var(--line); border-radius: 14px; padding: 11px 13px; cursor: pointer; }
.pk-scene b { display: block; font-size: 14px; font-weight: 600; }
.pk-scene span { display: block; font-size: 12px; color: var(--muted); margin-top: 2px; }
.pk-scene[aria-pressed="true"] { background: var(--chip-on); color: var(--chip-on-fg); border-color: var(--chip-on); }
.pk-scene[aria-pressed="true"] span { color: inherit; opacity: .7; }
.pk-scene:focus-visible { outline: 2px solid var(--fg); outline-offset: 2px; }
.pk-notes { margin-top: 22px; font-size: 14px; line-height: 1.55; color: var(--muted); }
.pk-notes ul { margin: 6px 0 0; padding-left: 18px; }
.pk-notes b { color: var(--fg); font-weight: 600; }
@media (max-width: 760px) { .pk-main { grid-template-columns: minmax(0, 1fr); } .pk-device { padding: 14px 14px 36px; border-radius: 26px; } }
${appCss}
</style>

<div class="pk-wrap">
  <header class="pk-head">
    <h1>Planning+ Kindle</h1>
    <p>Le vrai code de l'interface, avec les données d'exemple de la semaine du 23 novembre. Touche l'écran comme sur la Kindle : coche un devoir, lance une session, ouvre l'agenda.</p>
  </header>
  <div class="pk-main">
    <div class="pk-device"><div class="pk-screen"><div id="app"></div></div></div>
    <aside class="pk-side">
      <h2>Scènes</h2>
      <div class="pk-scenes" id="pk-scenes">
        ${SCENES.map(([id, t, s], i) => `<button class="pk-scene" type="button" id="scene-${id}" data-i="${i}" aria-pressed="${i === 0}"><b>${t}</b><span>${s}</span></button>`).join("\n        ")}
      </div>
      <h2 style="margin-top:22px">Style</h2>
      <div class="pk-styles" id="pk-styles">
        <button class="pk-scene" type="button" id="style-apple" data-theme="apple" aria-pressed="false"><b>A · Inter</b><span>premier style</span></button>
        <button class="pk-scene" type="button" id="style-google" data-theme="google" aria-pressed="true"><b>B · Google</b><span>style retenu</span></button>
        <button class="pk-scene" type="button" id="style-journal" data-theme="journal" aria-pressed="false"><b>C · Journal</b><span>Newsreader</span></button>
        <button class="pk-scene" type="button" id="style-mono" data-theme="mono" aria-pressed="false"><b>D · Mono</b><span>JetBrains Mono</span></button>
      </div>
      <div class="pk-notes">
        <p><b>Ce que tu vois</b> est rendu en niveaux de gris, à la taille d'une Paperwhite. Sur la Kindle, l'écran ne change qu'à la minute.</p>
        <ul>
          <li>Posée après 19h, la veille montre déjà demain.</li>
          <li>Sans wifi, l'heure et les comptes à rebours se recalculent, et les actions attendent le retour du réseau.</li>
          <li>Les icônes Lire et Anki ouvrent KOReader et RAnki sur l'appareil (ici, rien ne se lance).</li>
        </ul>
      </div>
    </aside>
  </div>
</div>

<script>window.PP_EMBED = true; window.PP_PREVIEW_NOW = "2026-11-25T10:36";</script>
<script>${js}</script>
<script>
(function () {
  var SCENES = ${JSON.stringify(SCENES.map((s) => s[3]))};
  var buttons = document.querySelectorAll("#pk-scenes .pk-scene");
  function pick(i) {
    PPApp.demo(SCENES[i]);
    for (var k = 0; k < buttons.length; k++) buttons[k].setAttribute("aria-pressed", String(k === i));
  }
  document.getElementById("pk-scenes").addEventListener("click", function (e) {
    var b = e.target.closest(".pk-scene");
    if (b && b.hasAttribute("data-i")) pick(Number(b.getAttribute("data-i")));
  });
  var styles = document.querySelectorAll("#pk-styles .pk-scene");
  document.getElementById("pk-styles").addEventListener("click", function (e) {
    var b = e.target.closest(".pk-scene");
    if (!b) return;
    PPApp.setTheme(b.getAttribute("data-theme"));
    for (var k = 0; k < styles.length; k++) styles[k].setAttribute("aria-pressed", String(styles[k] === b));
  });
  PPApp.start();
  setTimeout(function () { pick(0); }, 50);
  window.addEventListener("resize", function () { PPApp.scale(); });
})();
</script>
`;
mkdirSync(path.join(root, "dist"), { recursive: true });
writeFileSync(path.join(root, "dist/apercu-en-ligne.html"), page);
console.log(`dist/apercu-en-ligne.html (${Math.round(page.length / 1024)} Ko)`);
