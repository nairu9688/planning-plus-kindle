#!/bin/sh
# Compile le binaire Planning+ pour Kindle (cible kindlehf, firmware 5.16.3 et plus), de zéro.
# 1. chaîne koxtoolchain « kindlehf » ;
# 2. sysroot : bibliothèques extraites d'un firmware Amazon public (sans montage, via debugfs/unsquashfs),
#    en-têtes GTK/GLib du Kindle SDK (KindleModding), en-têtes WebKit 1 / libsoup de Debian wheezy ;
# 3. valac → C, puis gcc ARM avec native/compat.h (GLib 2.29 de la Kindle).
# Outils requis : valac, curl, git, python3, debugfs (e2fsprogs), unsquashfs (squashfs-tools), dpkg-deb, zip.
set -e
ROOT=$(cd "$(dirname "$0")/.." && pwd)
W=${WORK:-$ROOT/.kindle-build}
mkdir -p "$W" && cd "$W"
TC=$W/x-tools/arm-kindlehf-linux-gnueabihf
SYS=$W/sysroot

[ -d "$TC" ] || { curl -fL -o kindlehf.tar.gz https://github.com/koreader/koxtoolchain/releases/download/2025.05/kindlehf.tar.gz; tar -xzf kindlehf.tar.gz; }
[ -d kindle-sdk ] || git clone -q --depth 1 https://github.com/KindleModding/kindle-sdk.git
[ -d KindleTool ] || git clone -q --depth 1 https://github.com/KindleModding/KindleTool.git

if [ ! -d "$SYS/usr/lib" ]; then
  [ -f fw.bin ] || curl -fL -o fw.bin https://s3.amazonaws.com/firmwaredownloads/update_kindle_all_new_paperwhite_v2_5.16.3.bin
  python3 -I "$ROOT/tools/kindle-fw-demunge.py" KindleTool/KindleTool/kindle_table.h fw.bin payload.tgz
  tar -xzf payload.tgz rootfs.img.gz && gunzip -f rootfs.img.gz
  mkdir -p "$SYS/usr" "$SYS/lib-fw"
  debugfs -R "rdump /usr/lib $SYS/usr" rootfs.img
  debugfs -R "rdump /lib $SYS/lib-fw" rootfs.img
  unsquashfs -f -d "$SYS/usr/lib/webkit-gtk" "$SYS/usr/lib/webkit-gtk.sqsh"
  mkdir -p debs/x "$SYS/usr/include" "$SYS/usr/lib/glib-2.0/include" "$SYS/usr/lib/gtk-2.0/include"
  for d in w/webkit/libwebkitgtk-dev_1.8.1-3.4_armhf.deb w/webkit/libjavascriptcoregtk-1.0-dev_1.8.1-3.4_armhf.deb libs/libsoup2.4/libsoup2.4-dev_2.38.1-3_armhf.deb; do
    curl -fsL -o debs/$(basename $d) http://archive.debian.org/debian/pool/main/$d
    dpkg-deb -x debs/$(basename $d) debs/x
  done
  cp -r kindle-sdk/patch/any/usr/include/* debs/x/usr/include/* "$SYS/usr/include/"
  cp kindle-sdk/patch/any/usr/lib/glib-2.0/include/glibconfig.h "$SYS/usr/lib/glib-2.0/include/"
  cp kindle-sdk/patch/any/usr/lib/gtk-2.0/include/gdkconfig.h "$SYS/usr/lib/gtk-2.0/include/"
fi

cd "$ROOT"
mkdir -p build
valac -C -d build --vapidir=native/vapi --pkg gtk+-2.0 --pkg webkit-1.0 --pkg libsoup-2.4 --pkg gio-2.0 --pkg posix --target-glib=2.28 native/planningplus.vala
I=$SYS/usr/include; L=$SYS/usr/lib; CC=$TC/bin/arm-kindlehf-linux-gnueabihf-gcc
$CC -O2 -w -include native/compat.h -o build/planningplus build/native/planningplus.c native/compat.c \
  -I$I/gtk-2.0 -I$L/gtk-2.0/include -I$I/glib-2.0 -I$L/glib-2.0/include -I$I/cairo -I$I/pango-1.0 -I$I/atk-1.0 \
  -I$I/gdk-pixbuf-2.0 -I$I/harfbuzz -I$I/freetype2 -I$I/libpng16 -I$I/pixman-1 -I$I/webkitgtk-1.0 -I$I/libsoup-2.4 -I$I/libxml2 -I$I \
  -L$L -L$L/webkit-gtk -L$SYS/lib-fw/lib -Wl,-rpath-link,$L -Wl,-rpath-link,$L/webkit-gtk -Wl,-rpath-link,$SYS/lib-fw/lib -Wl,--allow-shlib-undefined \
  -lwebkitgtk-1.0 -lsoup-2.4 -lgtk-x11-2.0 -lgdk-x11-2.0 -lgdk_pixbuf-2.0 -lgio-2.0 -lgobject-2.0 -lgthread-2.0 -lglib-2.0
cp build/planningplus kindle/extensions/planningplus/bin/planningplus
$TC/bin/arm-kindlehf-linux-gnueabihf-strip kindle/extensions/planningplus/bin/planningplus
echo "Binaire prêt : kindle/extensions/planningplus/bin/planningplus"
