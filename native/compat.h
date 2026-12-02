/* Injecté avant le code généré par Vala (gcc -include) : adapte le C moderne aux en-têtes GLib 2.29 de la Kindle. */
#include <glib.h>
#include <glib-object.h>
#ifndef G_DEFINE_AUTOPTR_CLEANUP_FUNC
#define G_DEFINE_AUTOPTR_CLEANUP_FUNC(TypeName, func)
#endif
void g_key_file_unref (GKeyFile *key_file);
