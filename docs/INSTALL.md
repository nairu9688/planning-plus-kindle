# Installation sur la Kindle

Prérequis : Kindle jailbreakée avec SpiderCat, mises à jour bloquées, KUAL installé.

## 1. Préparer la Kindle

1. Installe **KUAL** et **KOReader** (`;kpm install koreader` dans la barre de recherche).
2. Installe **RAnki** : dézippe `ranki.zip` dans `/mnt/us/extensions` (voir le README de RAnki).
3. Installe un accès **SSH ou USBNetwork**, indispensable pour déboguer (journaux, relance, copie de fichiers).
4. Sur le site Planning+ : Réglages → Tokens API → crée un token « Kindle ».

## 2. Copier Planning+

1. Branche la Kindle en USB et dézippe `planningplus.zip` **à la racine**. Ça crée `extensions/planningplus/` et `documents/Planning+.sh`.
2. Copie `extensions/planningplus/config.ini.example` en `config.ini` et remplis : `api_base`, `token`, la ville et ses coordonnées, et les chemins des applis (vérifie celui de RAnki).
3. Éjecte la Kindle.

## 3. Premier lancement

1. Ouvre **Planning+** depuis la bibliothèque (le scriptlet) ou depuis KUAL → Planning+ → Ouvrir.
2. Active le wifi : la première synchro remplit le cache.
3. KUAL → Planning+ → **Service veille + réveil : démarrer**. Mets la Kindle en veille : l'écran de veille Planning+ doit s'afficher. Réveille-la : tu dois revenir sur l'accueil.

## 4. Démarrage automatique (facultatif)

Quand tout marche : KUAL → Planning+ → **Démarrage auto : activer**, ou l'interrupteur dans Planning+ → Plus.
Cette étape copie une tâche dans `/etc/upstart` (partition système). Pour la couper sans rien casser, supprime `/mnt/us/PLANNINGPLUS_AUTOSTART` par USB.

## En cas de problème

- Journaux : `/mnt/us/planningplus/ppd.log` et `app.log` (ou KUAL → Planning+ → Journal).
- Tout couper : crée un fichier vide `/mnt/us/PLANNINGPLUS_STOP` par USB, puis redémarre (appui long sur le bouton).
- Revenir à l'accueil Kindle : Planning+ → Plus → Revenir à l'accueil Kindle.
