// Vérifie que le JS embarqué sur la Kindle est de l'ES5 pur (le WebKit de la Kindle est ancien).
// Les fichiers de ui/mock/ (aperçus navigateur) ne sont pas concernés.
import { parse } from "acorn";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

const dir = path.resolve(import.meta.dirname, "../ui/js");
let bad = 0;
for (const f of readdirSync(dir).filter((f) => f.endsWith(".js"))) {
  const src = readFileSync(path.join(dir, f), "utf8");
  try {
    parse(src, { ecmaVersion: 5, sourceType: "script" });
    // Méthodes ES2015+ absentes des vieux WebKit, que le parseur ES5 ne voit pas.
    const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    const apis = code.match(/\.(includes|startsWith|endsWith|find|findIndex|padStart|assign|fill)\(|\bPromise\b|\bfetch\(/g);
    if (apis) { bad++; console.error(`✗ ${f} : API récente ${[...new Set(apis)].join(" ")}`); }
    else console.log(`✓ ${f}`);
  } catch (e) {
    bad++;
    console.error(`✗ ${f} : ${e.message}`);
  }
}
process.exit(bad ? 1 : 0);
