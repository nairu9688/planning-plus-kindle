/*
 * Compatibilité GLib 2.29 (firmware Kindle) : fonctions plus récentes que le code généré par
 * Vala peut appeler. Si la GLib de la Kindle les fournit, elles ne sont jamais atteintes
 * (même nom, l'exécutable est prioritaire : le comportement reste équivalent).
 */
#include <glib.h>

void g_key_file_unref (GKeyFile *key_file) { if (key_file) g_key_file_free (key_file); }
