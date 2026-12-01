# Planning+ Kindle — construction.
# make check    : vérifie le Vala (typage) + tests JS + ES5, sans chaîne ARM.
# make          : compile le binaire ARM (chaîne koxtoolchain « kindlehf » + sysroot Kindle, voir docs/BUILD.md).
# make package  : produit dist/planningplus.zip à dézipper à la racine de la Kindle.

TARGET   ?= kindlehf
CROSS    ?= arm-$(TARGET)-linux-gnueabihf-
SYSROOT  ?= $(HOME)/x-tools/arm-$(TARGET)-linux-gnueabihf/arm-$(TARGET)-linux-gnueabihf/sysroot
PKGS     = gtk+-2.0 webkit-1.0 libsoup-2.4 json-glib-1.0 gio-2.0
VALAFLAGS = --vapidir=native/vapi $(addprefix --pkg ,$(PKGS)) --pkg posix --target-glib=2.30
EXT      = kindle/extensions/planningplus

all: $(EXT)/bin/planningplus

build/planningplus.c: native/planningplus.vala
	mkdir -p build
	valac -C -d build $(VALAFLAGS) $<

$(EXT)/bin/planningplus: build/planningplus.c
	$(CROSS)gcc -O2 -o $@ $< -w \
	  $$(PKG_CONFIG_SYSROOT_DIR=$(SYSROOT) PKG_CONFIG_LIBDIR=$(SYSROOT)/usr/lib/pkgconfig pkg-config --cflags --libs $(PKGS))
	$(CROSS)strip $@

check: build/planningplus.c
	npm test
	node tools/check-es5.mjs

package:
	sh tools/package.sh

clean:
	rm -rf build dist

.PHONY: all check package clean
