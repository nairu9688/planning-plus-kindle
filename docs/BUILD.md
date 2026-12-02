# Compilation

L'interface (`ui/`) ne se compile pas. Seule la coquille native (`native/planningplus.vala`) doit être compilée pour l'ARM de la Kindle.

```bash
sh tools/build-kindle.sh
```

```bash
sh tools/package.sh
```

Le premier script fait tout, de zéro, dans `.kindle-build/` (ignoré par git) :

1. **Chaîne de compilation** : koxtoolchain `kindlehf` (KOReader), pour les Kindle en firmware 5.16.3 et plus.
2. **Sysroot** : les bibliothèques sont extraites d'un firmware Amazon public (5.16.3, Paperwhite), sans montage :
   - décodage de l'enveloppe `SP01` / `FB03` par `tools/kindle-fw-demunge.py` (table `gtop` de KindleTool) ;
   - `debugfs rdump` pour `/usr/lib` et `/lib` ;
   - `unsquashfs` pour `webkit-gtk.sqsh`, où la Kindle range WebKit.
   Les en-têtes GTK2 et GLib viennent du Kindle SDK (KindleModding), ceux de WebKit 1 et libsoup de Debian wheezy.
3. **Compilation** : `valac` génère le C, puis gcc ARM le compile avec `native/compat.h` et `native/compat.c`.

Le second produit `dist/planningplus.zip`, à dézipper à la racine de la Kindle.

## Ce que le firmware impose

Constaté sur le rootfs 5.16.3 :

| Bibliothèque | Version Kindle | Conséquence |
|---|---|---|
| GLib | 2.29.18 | Pas d'`async` Vala (GTask, 2.36), pas de `GLib.Unix.signal_add` (2.30), pas de champs privés dans les classes (2.38) ; `g_key_file_unref` fourni par `compat.c` |
| json-glib | absente | Le natif ne lit jamais de JSON : arguments à plat, réponses HTTP en texte lu par la page |
| WebKitGTK | 1.0 (`libwebkitgtk-1.0.so.0.7.2`) | API WebKit 1 uniquement |
| libsoup | 2.4 (`.so.1.4.0`) | `SessionSync` |
| GTK | 2.20 | — |
| glibc | 2.20 | Le binaire demande GLIBC 2.4 au maximum |

Vérification faite après compilation : chaque symbole importé par le binaire existe dans ces bibliothèques. Il ne manque que les symboles facultatifs habituels (`__gmon_start__`, `_ITM_*`).

## Écran de veille

Le service peint l'image avec FBInk : `bin/fbink` s'il est présent, sinon celui de KOReader (`/mnt/us/koreader/fbink`), sinon `eips`, fourni par la Kindle.
