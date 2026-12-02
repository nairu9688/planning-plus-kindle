/*
 * raise-window : ramène au premier plan la fenêtre d'une appli (titre contenant un motif).
 * Sert à RAnki, lancé depuis la bibliothèque : sa fenêtre reste sous celle de la bibliothèque.
 * libX11 est chargée à l'exécution (dlopen) : pas besoin des bibliothèques X au moment de la compilation.
 * Usage : raise-window [motif]   (par défaut « application_ID:ranki »)
 */
#include <dlfcn.h>
#include <stdlib.h>
#include <stdio.h>
#include <string.h>
#include <unistd.h>

typedef void Display;
typedef unsigned long Window;
typedef Display *(*OpenF)(const char *);
typedef Window (*RootF)(Display *);
typedef int (*QueryTreeF)(Display *, Window, Window *, Window *, Window **, unsigned int *);
typedef int (*FetchNameF)(Display *, Window, char **);
typedef int (*RaiseF)(Display *, Window);
typedef int (*FlushF)(Display *);
typedef int (*FreeF)(void *);
typedef int (*CloseF)(Display *);

int main(int argc, char **argv) {
    const char *needle = argc > 1 ? argv[1] : "application_ID:ranki";
    void *h = dlopen("libX11.so.6", RTLD_NOW);
    if (!h) { fprintf(stderr, "libX11 introuvable\n"); return 1; }
    OpenF xopen = dlsym(h, "XOpenDisplay");
    RootF xroot = dlsym(h, "XDefaultRootWindow");
    QueryTreeF xquery = dlsym(h, "XQueryTree");
    FetchNameF xname = dlsym(h, "XFetchName");
    RaiseF xraise = dlsym(h, "XRaiseWindow");
    FlushF xflush = dlsym(h, "XFlush");
    FreeF xfree = dlsym(h, "XFree");
    CloseF xclose = dlsym(h, "XCloseDisplay");
    if (!xopen || !xroot || !xquery || !xname || !xraise || !xflush) { fprintf(stderr, "symboles X manquants\n"); return 1; }

    int raised = 0;
    for (int tries = 0; tries < 10 && !raised; tries++) {
        Display *dpy = xopen(getenv("DISPLAY") ? getenv("DISPLAY") : ":0");
        if (!dpy) { sleep(1); continue; }
        Window root = xroot(dpy), r, p, *kids = NULL;
        unsigned int n = 0;
        if (xquery(dpy, root, &r, &p, &kids, &n) && kids) {
            /* Les enfants sont listés du bas vers le haut : on prend le dernier qui correspond. */
            Window found = 0;
            for (unsigned int i = 0; i < n; i++) {
                char *name = NULL;
                if (xname(dpy, kids[i], &name) && name) {
                    if (strstr(name, needle)) found = kids[i];
                    if (xfree) xfree(name);
                }
            }
            if (found) { xraise(dpy, found); xflush(dpy); raised = 1; }
            if (xfree) xfree(kids);
        }
        if (xclose) xclose(dpy);
        if (!raised) sleep(1);
    }
    printf(raised ? "fenêtre ramenée\n" : "fenêtre introuvable\n");
    return raised ? 0 : 1;
}
