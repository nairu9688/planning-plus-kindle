# À valider sur la Kindle, dans l'ordre

Tout ce qui suit a été écrit sans appareil. Chaque étape lève une hypothèse. Si l'une échoue, le plan B est indiqué.

| # | Hypothèse | Comment vérifier | Plan B |
|---|---|---|---|
| 1 | Le binaire Vala/GTK2/WebKit1 se lance, comme RAnki | `launch.sh` par SSH, puis lire `app.log` | Reprendre le script de build de RAnki tel quel |
| 2 | Le WebKit affiche correctement `ui/` : SVG en ligne, `border-radius`, `@font-face` .otf, `zoom` | Comparer à `docs/previews/` | Icônes en PNG, polices en .ttf, mise à l'échelle par `font-size` |
| 3 | Le pont `pp://` fonctionne (navigation dans un iframe interceptée) | La synchro remplit l'accueil | Passer par `document.title` (signal `title-changed`) |
| 4 | Les taps arrivent comme des `click` | Cocher un devoir | Écouter `touchend` / `mousedown` |
| 5 | Le clavier Kindle s'ouvre pour « Écrire… » | Session libre → Écrire… | Saisie par tuiles uniquement (déjà suffisante) |
| 6 | `lipc-wait-event -m` reçoit `goingToScreenSaver` / `outOfScreenSaver` | `ppd.log` | Boucle `lipc-wait-event` sans `-m`, ou s'appuyer sur kindle-custom-screensaver |
| 7 | Le PNG peint par FBInk reste affiché pendant la veille (Amazon ne repeint pas par-dessus) | Mettre en veille, attendre 1 min | S'appuyer sur [kindle-custom-screensaver](https://github.com/chengandre/kindle-custom-screensaver) : déposer `sleep.png` dans `/mnt/us/screensavers/` |
| 8 | `present()` ramène la fenêtre au premier plan au réveil | Réveiller depuis KOReader puis depuis l'accueil Kindle | Relancer la fenêtre (tuer et relancer), ou passer par `appmgrd` |
| 9 | La tâche upstart démarre Planning+ au boot | Redémarrer | Démarrage manuel via le scriptlet |
| 10 | Commandes des applis (`config.ini`) : KOReader, RAnki, bibliothèque, navigateur | Plus → chaque icône | Corriger les chemins dans `config.ini` |

Pour chaque problème, envoie-moi `ppd.log`, `app.log` et une photo de l'écran : je corrige à partir de là.
