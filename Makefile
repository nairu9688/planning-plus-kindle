# Planning+ Kindle — construction.
# make check    : vérifie le Vala (typage) + tests JS + ES5, sans chaîne ARM.
# make          : compile le binaire ARM de zéro (tools/build-kindle.sh, voir docs/BUILD.md).
# make package  : produit dist/planningplus.zip à dézipper à la racine de la Kindle.

PKGS     = gtk+-2.0 webkit-1.0 libsoup-2.4 gio-2.0
VALAFLAGS = --vapidir=native/vapi $(addprefix --pkg ,$(PKGS)) --pkg posix --target-glib=2.28
EXT      = kindle/extensions/planningplus

all: $(EXT)/bin/planningplus

build/native/planningplus.c: native/planningplus.vala
	mkdir -p build
	valac -C -d build $(VALAFLAGS) $<

$(EXT)/bin/planningplus: native/planningplus.vala native/compat.c native/compat.h
	sh tools/build-kindle.sh

check: build/native/planningplus.c
	npm test
	node tools/check-es5.mjs

package:
	sh tools/package.sh

clean:
	rm -rf build dist

.PHONY: all check package clean
