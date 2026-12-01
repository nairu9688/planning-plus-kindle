// Prototype cliquable autonome (un seul fichier HTML, polices et scripts inclus) : dist/prototype.html
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const r = (p) => readFileSync(path.join(root, p), "utf8");
const font = (f) => `url(data:font/otf;base64,${readFileSync(path.join(root, "ui/fonts", f)).toString("base64")})`;
const css = r("ui/css/app.css").replace(/url\("\.\.\/fonts\/([^"]+)"\)/g, (_, f) => font(f));
const js = ["ui/js/logic.js", "ui/js/icons.js", "ui/js/bridge.js", "ui/mock/sample-data.js", "ui/mock/mock.js", "ui/js/app.js"].map(r).join("\n;\n");
const html = `<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Planning+ Kindle</title><style>${css}
html{filter:grayscale(1)}</style></head><body><div id="app"></div>
<script>window.PP_PREVIEW_NOW = "2026-11-25T10:36";</script>
<script>${js.replace(/<\/script/g, "<\\/script")}</script><script>PPApp.start();</script></body></html>`;
mkdirSync(path.join(root, "dist"), { recursive: true });
writeFileSync(path.join(root, "dist/prototype.html"), html);
console.log(`dist/prototype.html (${Math.round(html.length / 1024)} Ko)`);
