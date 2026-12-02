# Spécification — Planning+ Kindle

Un seul utilisateur, une Kindle jailbreakée (SpiderCat, firmware 5.16.3 à 5.19.5), sans code PIN.

## Principes

1. **Deux visages.** En veille, un écran à consulter (ta journée). Au réveil, un poste de commande.
2. **Zéro clavier.** Chaque action courante se fait en un ou deux taps. Le texte est toujours facultatif.
3. **Hors ligne d'abord.** L'écran se dessine depuis le cache local. Le réseau sert à se mettre à jour, jamais à afficher.
4. **Planning+ est la source de vérité.** La Kindle lit `/api/v1/widget` et envoie des actions. Elle ne stocke rien d'autre que le cache et la file d'attente.
5. **Pensé pour l'e-ink.** Noir et blanc avec des gris, aucune animation, rafraîchissement à la minute, grandes zones tactiles (au moins 44 px).

## Écrans

| Écran | Contenu | Actions |
|---|---|---|
| **Accueil** | Date, salutation, semaine, série, météo utile. Une ligne « maintenant · ensuite · ce soir » (le chrono en cours prend la place de « maintenant »). Une ligne DS + khôlle. Mini-planning en blocs sur 3 jours avec pastilles. Post-its (écriture manuscrite) et à rendre. | Cocher un devoir, ranger un post-it, ouvrir ce soir, l'agenda, les échéances |
| **Ce soir** | Étude ou maison, programme de la session à cocher, minutes prévues. | Basculer étude ↔ maison (`sessions/:id/mode`), commencer la première tâche (chrono sur sa matière) |
| **Session libre** | 8 tuiles matières (monogramme, minutes de la semaine, mini-jauge d'objectif). Suggestion de la matière délaissée. Précisions en un tap (Exos, Fiche, Cours, Anki, Lecture, Prépa DS, Prépa khôlle, Annales) ou « Écrire… ». | « Lancer un chrono » ou « C'est déjà fait » (15 à 90 min) |
| **Chrono** | Plein écran : matière, précision, anneau, minutes, objectif de la semaine. | Terminer (minutes envoyées à Planning+), annuler sans compter |
| **Agenda** | « 3 j » : colonnes avec flèches ‹ › sur les 7 jours en cache. « 7 j » : la semaine à l'horizontale, une ligne par jour. Cours, khôlles (noir), DS (cadre épais), sessions (pointillés), heure actuelle, pastilles des devoirs à rendre et des DS. | Flèches, 3 j / 7 j, toucher un jour de la semaine l'ouvre en 3 j |
| **Devoirs** | Groupés : en retard, cette semaine, plus tard. | Cocher (cochés aussi dans Google Tasks par Planning+) |
| **Échéances** | DS (soirs restants, jauge), khôlles (J-x, questions à revoir), concours blanc. | — |
| **Plus** | Lanceur d'applis (KOReader, Anki/RAnki, bibliothèque Kindle, navigateur : configurable). Synchro, actions en attente. Réglages : écran de veille, ouvrir au réveil, ouvrir au démarrage, flash, retour à l'accueil Kindle. | — |
| **Veille** | Date et météo, bandeau fin (prochain DS, ou chrono en cours), **planning en blocs sur 3 jours** à partir d'aujourd'hui (ou de demain après 19h) avec pastilles, puis « À rendre » et deux post-its. Heure de mise à jour. | Réveiller ouvre l'accueil |

Les aperçus de tous les écrans sont dans [`previews/`](previews/).

## Règles métier (`ui/js/logic.js`, testées)

- `sleepMode` : « jour » de 5h à 19h, « soir » sinon (montre demain).
- `nowNext` et `daysUntil` : maintenant / ensuite et les comptes à rebours sont **recalculés sur la Kindle** à partir du cache. Hors ligne, l'écran reste juste. Les khôlles et DS passés sont masqués.
- File d'actions : `enqueue` (une action et son inverse s'annulent) et `compact` (un chrono lancé puis arrêté sans réseau devient un `focus/log` avec ses minutes). `applyOptimistic` affiche les actions en attente comme déjà faites.
- `toRequest` : correspondance action → route de l'API v1.
- Météo : `openMeteoUrl` et `parseOpenMeteo` (Open-Meteo, sans clé). `weatherLine` met en avant la pluie à venir plutôt que le ciel actuel.
- `freshness` : « à jour », « il y a 30 min », « hier à 22:14 »…

## Design

Style « Apple en e-ink » : Inter (statique, non variable), titres Inter Display serrés, cartes `#f2f2f7` arrondies à 18 px, une carte noire « héros » par écran, filets `#d1d1d6`. Les sites de composants modernes (21st.dev, etc.) servent d'inspiration pour la mise en page, pas de code : ils reposent sur un CSS (flou, grid, animations, variables) que le WebKit de la Kindle ne gère pas.

Contraintes CSS/JS : pas de variables CSS, pas de grid ni de `gap`, uniquement `display: table` et `inline-block`. JavaScript ES5 (vérifié par `tools/check-es5.mjs`), pas de `fetch` ni de `Promise`.

## Styles

Quatre variantes, sur la même structure (`ui/css/themes.css`, réglage `prefs.theme`, `?theme=` dans les aperçus) :

| Style | Police | Idée |
|---|---|---|
| `apple` | Inter | Cartes grises arrondies, une carte noire par écran |
| `google` (**retenu, par défaut**) | Google Sans | Material : cartes tonales séparées, pilules, barre de navigation à indicateur |
| `journal` | Newsreader | Liseuse / presse : filets, aucun aplat, titres serif, fiches bristol |
| `mono` | JetBrains Mono | Bento technique : cadres épais, coins serrés, étiquettes en majuscules |

Les post-its utilisent Caveat (manuscrite), sauf en `mono`.

## Pont JS ↔ natif

| Commande | Effet |
|---|---|
| `http {method, path, body}` | API Planning+ (jeton ajouté côté natif, jamais visible de la page) |
| `http {url}` | URL publique, limitée à `api.open-meteo.com` |
| `store.get/set {key}` | `cache`, `queue`, `focus`, `prefs` → `/mnt/us/planningplus/*.json` (écriture atomique) |
| `device.status` | Batterie, charge, wifi (`lipc-get-prop`) |
| `config` | Ville, coordonnées, liste des applis (sans le jeton) |
| `app.launch {id}`, `app.exit` | Lance une appli de `config.ini`, ou revient à l'accueil Kindle |
| `keyboard.show/hide` | Clavier Kindle (`com.lab126.keyboard`, comme RAnki) |
| `sleep.ready` | La page a dessiné la veille : capture de la fenêtre en PNG |
| `screen.refresh`, `autostart.set` | Flash e-ink, démarrage auto on/off |

Natif → page : `wake`, `sleep`, `network`.

## Veille et réveil

`ppd.sh` écoute `lipc-wait-event -m com.lab126.powerd goingToScreenSaver,outOfScreenSaver` :

- **Mise en veille** : SIGUSR2 à l'appli, qui dessine l'écran de veille et le capture (`sleep.png`). Le service laisse ensuite Amazon afficher son écran, puis peint le nôtre par-dessus avec FBInk. Si l'appli n'est pas lancée, c'est la dernière capture qui est utilisée.
- **Réveil** : SIGUSR1, l'appli revient au premier plan sur l'accueil. Si elle n'est pas lancée, elle démarre.
- **Démarrage** : tâche upstart (`/etc/upstart/planningplus.conf`) activée par le fichier interrupteur `/mnt/us/PLANNINGPLUS_AUTOSTART`.
- **Arrêt d'urgence** : créer `/mnt/us/PLANNINGPLUS_STOP` par USB, puis redémarrer.

Limite connue : en veille profonde, la Kindle n'exécute plus rien. L'écran de veille garde donc l'état du moment où on l'a posée, et l'heure de mise à jour est affichée en bas.

## Plus tard

- Temps de lecture d'un PDF de cours dans KOReader, compté comme temps d'étude dans la matière (plugin KOReader qui appelle `focus/log`).
- Nombre de cartes Anki à revoir sur l'accueil, lu dans la collection RAnki (`/mnt/us/anki_data`) une fois son format vérifié.
- Réveil programmé (RTC) pour rafraîchir l'écran de veille le matin.
- Cocher les éléments de « Ce soir » : l'API v1 n'a pas encore de route. Pour l'instant le cochage n'est que local et il est effacé à la synchro suivante.
