# Planning+ Kindle

Launcher Planning+ pour Kindle jailbreakée : écran de veille dashboard, accueil poste de commande, session libre, hors ligne.
Spécification : [`docs/SPEC.md`](docs/SPEC.md). À valider sur l'appareil : [`docs/VALIDATION.md`](docs/VALIDATION.md).

## Règles
- Interface en français, ton direct, sentence case.
- `ui/js/` est exécuté par le **WebKit ancien de la Kindle** : ES5 strict (pas de let/const, flèches, Promise, fetch, template strings). `npm run check:es5` le vérifie.
- CSS : pas de variables, grid, gap, animations ni flou. Uniquement `display: table` et `inline-block`. Niveaux de gris.
- Toute règle métier va dans `ui/js/logic.js` avec ses tests (`test/`) **écrits avant**.
- Le jeton Planning+ reste côté natif (`config.ini`) : la page ne le voit jamais.
- Planning+ est la source de vérité : la Kindle lit `/api/v1/widget` et envoie des actions.
- Après un changement d'interface : `npm run preview` et regarder `docs/previews/`.

## Commandes
- `npm test` — tests
- `make check` — typage Vala + tests + ES5
- `npm run preview` — aperçus PNG
- `node tools/bundle-prototype.mjs` — prototype cliquable en un fichier (`dist/prototype.html`)
