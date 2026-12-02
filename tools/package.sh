#!/bin/sh
# Assemble dist/planningplus.zip : à dézipper à la racine de la Kindle (dossiers extensions/ et documents/).
set -e
cd "$(dirname "$0")/.."
EXT=kindle/extensions/planningplus
[ -x "$EXT/bin/planningplus" ] || { echo "Binaire absent : lance d'abord « make » (voir docs/BUILD.md)"; exit 1; }
[ -x "$EXT/bin/fbink" ] || echo "Info : bin/fbink absent, le service utilisera celui de KOReader ou eips"
STAGE=dist/stage
rm -rf "$STAGE"
mkdir -p "$STAGE/extensions" "$STAGE/documents"
cp -R "$EXT" "$STAGE/extensions/"
mkdir -p "$STAGE/extensions/planningplus/ui"
cp -R ui/index.html ui/css ui/js ui/fonts "$STAGE/extensions/planningplus/ui/"
# config.ini prérempli (Versailles, URL Planning+) : seul le jeton reste à saisir.
# Pour une mise à jour, ne pas recopier ce fichier sur la Kindle (il écraserait le jeton).
rm -f "$STAGE/extensions/planningplus/config.ini"
cp "$EXT/config.ini.example" "$STAGE/extensions/planningplus/config.ini"
cp kindle/documents/*.sh "$STAGE/documents/"
(cd "$STAGE" && zip -qr ../planningplus.zip .)
echo "dist/planningplus.zip prêt"
