# Planning+ Kindle

Le launcher Planning+ pour une Kindle jailbreakée.

- **En veille**, l'écran affiche ta journée : prochain DS, cours restants, khôlle, devoirs. Posée le soir, la Kindle montre déjà demain.
- **Au réveil**, tu arrives directement sur un vrai poste de commande. Tu peux lancer une session libre en deux taps, cocher un devoir, voir l'agenda ou ouvrir KOReader et Anki.
- **Hors ligne**, tout continue de marcher. L'appli affiche les dernières données, recalculées à l'heure actuelle, et les actions partent au retour du wifi.

![Accueil](docs/previews/01-accueil.png)

## Comment c'est construit

| Couche | Rôle | Techno |
|---|---|---|
| `ui/` | Interface : écrans, logique, cache, file d'actions | HTML/CSS/JS **ES5** (le WebKit de la Kindle est ancien) |
| `native/` | Fenêtre plein écran, réseau, stockage, capture de l'écran de veille, lancement d'applis | Vala + GTK2 + WebKitGTK 1, sur le modèle de [RAnki](https://github.com/crazy-electron/ranki) |
| `kindle/` | Extension KUAL, service veille/réveil (`lipc`), démarrage auto (upstart), scriptlet | Shell |

Planning+ (le site) reste la source de vérité. La Kindle utilise l'API existante (`/api/v1/widget`, `focus/start|stop|log`, `homework/:id/done`…) avec un token API. Rien n'a été ajouté côté serveur.

## Commandes

| Commande | Effet |
|---|---|
| `npm test` | Tests de la logique pure (`ui/js/logic.js`) |
| `npm run preview` | Aperçus PNG de tous les écrans, résolution Paperwhite, niveaux de gris (`docs/previews/`) |
| `make check` | Typage Vala, tests et vérification ES5 |
| `make` puis `make package` | Binaire ARM et `dist/planningplus.zip` (chaîne Kindle requise, voir [BUILD](docs/BUILD.md)) |

On peut aussi ouvrir `ui/index.html` dans un navigateur. Un faux natif sert alors des données d'exemple. Paramètres possibles : `?now=2026-11-25T10:36&view=sleep`, `&offline=1`, `&focus=47`.

## Documentation

- [SPEC](docs/SPEC.md) : fonctions, écrans, règles de design e-ink
- [INSTALL](docs/INSTALL.md) : installation sur la Kindle, une fois jailbreakée
- [BUILD](docs/BUILD.md) : compilation pour ARM
- [VALIDATION](docs/VALIDATION.md) : ce qui reste à vérifier sur l'appareil, dans l'ordre

Polices Inter, Caveat, Google Sans, Newsreader et JetBrains Mono (SIL Open Font License 1.1, versions statiques allégées en latin). La liaison `native/vapi/webkit-1.0.vapi` vient du projet Vala (LGPL 2.1).
