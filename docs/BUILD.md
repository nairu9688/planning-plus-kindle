# Compilation

L'interface (`ui/`) ne se compile pas. Seule la coquille native (`native/planningplus.vala`) doit être compilée pour l'ARM de la Kindle.

## Ce qui est vérifié sans Kindle

`make check` traduit le Vala en C avec `valac`, en le vérifiant contre GTK2, WebKitGTK 1 (`native/vapi/webkit-1.0.vapi`), libsoup 2.4 et json-glib. Il lance aussi les tests JS et la vérification ES5. Ça ne garantit pas que le binaire tourne : il faut le compiler et le tester sur la Kindle.

## Chaîne de compilation

Même pile que RAnki (Vala, GTK2, WebKitGTK), donc même chaîne :

1. **koxtoolchain** (NiLuJe), cible `kindlehf` pour les Kindle récentes (firmware 5.16.3 et plus). Les anciennes Kindle en soft-float utilisent `kindlepw2`.
2. Un **sysroot** qui contient les bibliothèques de la Kindle (GTK2, WebKitGTK 1, libsoup, json-glib) : voir « Kindle SDK » sur kindlemodding.org (`kindle-dev/kindle-sdk`). La méthode la plus sûre est de s'inspirer du script de build de RAnki.
3. Puis :

```bash
make SYSROOT=/chemin/vers/le/sysroot
```

```bash
make package
```

## FBInk

Le service de veille peint l'image avec **FBInk** (NiLuJe). Mets le binaire `fbink` de l'architecture de ta Kindle dans `kindle/extensions/planningplus/bin/`. Il est ignoré par git ; `make package` prévient s'il manque.
