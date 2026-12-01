#!/bin/sh
# Assemble dist/planningplus.zip : à dézipper à la racine de la Kindle (dossiers extensions/ et documents/).
set -e
cd "$(dirname "$0")/.."
EXT=kindle/extensions/planningplus
[ -x "$EXT/bin/planningplus" ] || { echo "Binaire absent : lance d'abord « make » (voir docs/BUILD.md)"; exit 1; }
[ -x "$EXT/bin/fbink" ] || echo "Attention : bin/fbink absent, l'écran de veille ne pourra pas être dessiné (voir docs/BUILD.md)"
STAGE=dist/stage
rm -rf "$STAGE"
mkdir -p "$STAGE/extensions" "$STAGE/documents"
cp -R "$EXT" "$STAGE/extensions/"
mkdir -p "$STAGE/extensions/planningplus/ui"
cp -R ui/index.html ui/css ui/js ui/fonts "$STAGE/extensions/planningplus/ui/"
rm -f "$STAGE/extensions/planningplus/config.ini"
cp kindle/documents/*.sh "$STAGE/documents/"
(cd "$STAGE" && zip -qr ../planningplus.zip .)
echo "dist/planningplus.zip prêt"
