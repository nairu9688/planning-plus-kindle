/*
 * Planning+ Kindle — coquille native.
 * Une fenêtre GTK2 plein écran avec un WebKitWebView qui affiche ui/index.html,
 * sur le modèle de RAnki (crazy-electron/ranki, même pile Vala + GTK2 + WebKitGTK 1).
 *
 * Pont JS → natif : la page charge « pp://commande?id=N&a=<json> » dans un iframe ;
 * on intercepte la navigation, on exécute la commande et on répond par
 * PPBridge.reply(N, {error, result}).
 * Natif → JS : PPBridge.emit("wake" | "sleep" | "network", …).
 *
 * Signaux envoyés par le service ppd.sh (événements lipc de la Kindle) :
 *   SIGUSR1 = réveil (sortie de l'écran de veille) → retour sur l'accueil Planning+
 *   SIGUSR2 = mise en veille → dessiner l'écran de veille et l'enregistrer en PNG
 *
 * NON COMPILÉ À CE STADE : à construire avec la chaîne kindlehf (voir docs/BUILD.md)
 * et à valider sur l'appareil.
 */
using Gtk;
using GLib;

namespace PlanningPlus {

    const string APP_ID = "com.planningplus.kindle";
    const string DATA_DIR = "/mnt/us/planningplus";
    const string SLEEP_PNG = "/mnt/us/planningplus/sleep.png";
    const string[] STORE_KEYS = { "cache", "queue", "focus", "prefs" };

    public class App : Window {

        private WebKit.WebView web;
        private KeyFile cfg = new KeyFile ();
        private string ext_dir;
        private Soup.SessionSync http;

        public App (string ext_dir) throws Error {
            this.ext_dir = ext_dir;
            cfg.load_from_file (Path.build_filename (ext_dir, "config.ini"), KeyFileFlags.NONE);
            DirUtils.create_with_parents (DATA_DIR, 0755);

            // Convention du gestionnaire de fenêtres Kindle (cf. RAnki) : PC:N = plein écran, sans barre.
            title = @"L:A_N:application_ID:$(APP_ID)_O:U_PC:N";
            border_width = 0;
            set_default_size (get_screen ().get_width (), get_screen ().get_height ());

            http = new Soup.SessionSync ();
            http.timeout = 20;
            http.user_agent = "PlanningPlusKindle/0.1";

            web = new WebKit.WebView ();
            var s = web.get_settings ();
            s.enable_file_access_from_file_uris = true;
            s.enable_universal_access_from_file_uris = true;
            s.enable_default_context_menu = false;
            s.enable_scripts = true;
            s.default_encoding = "utf-8";

            // Marque la page comme « native » avant tout script : bridge.js n'utilisera pas le faux natif.
            web.window_object_cleared.connect ((frame, ctx, obj) => {
                web.execute_script ("window.PP_NATIVE = true;");
            });

            web.navigation_policy_decision_requested.connect ((frame, request, action, decision) => {
                var uri = request.get_uri ();
                if (uri != null && uri.has_prefix ("pp://")) {
                    decision.ignore ();
                    handle (uri);
                    return true;
                }
                return false;
            });

            add (web);
            web.load_uri ("file://" + Path.build_filename (ext_dir, "ui", "index.html"));
            show_all ();

            GLib.Unix.signal_add (Posix.SIGUSR1, () => { on_wake (); return true; });
            GLib.Unix.signal_add (Posix.SIGUSR2, () => { emit ("sleep", "null"); return true; });
            GLib.Unix.signal_add (Posix.SIGTERM, () => { destroy (); return false; });
        }

        // ---------- Pont ----------

        private void handle (string uri) {
            // pp://cmd?id=N&a=<json>
            var rest = uri.substring (5);
            var q = rest.index_of ("?");
            var cmd = q < 0 ? rest : rest.substring (0, q);
            string id = "0", args = "{}";
            if (q >= 0) {
                foreach (var part in rest.substring (q + 1).split ("&")) {
                    var kv = part.split ("=", 2);
                    if (kv.length != 2) continue;
                    if (kv[0] == "id") id = kv[1];
                    if (kv[0] == "a") args = Uri.unescape_string (kv[1]) ?? "{}";
                }
            }
            Json.Object a;
            try {
                var p = new Json.Parser ();
                p.load_from_data (args);
                a = p.get_root ().get_object ();
            } catch (Error e) {
                reply (id, "\"arguments invalides\"", "null");
                return;
            }
            dispatch.begin (cmd, id, a);
        }

        private async void dispatch (string cmd, string id, Json.Object a) {
            try {
                switch (cmd) {
                    case "http":         reply (id, "null", yield do_http (a)); break;
                    case "store.get":    reply (id, "null", store_get (a.get_string_member ("key"))); break;
                    case "store.set":    store_set (a.get_string_member ("key"), a.get_member ("value")); reply (id, "null", "true"); break;
                    case "device.status": reply (id, "null", device_status ()); break;
                    case "config":       reply (id, "null", public_config ()); break;
                    case "app.launch":   launch (a.get_string_member ("id")); reply (id, "null", "true"); break;
                    case "app.exit":     reply (id, "null", "true"); go_home (); break;
                    case "screen.refresh": sh ("fbink -q -s -f"); reply (id, "null", "true"); break;
                    case "keyboard.show": lipc_set ("com.lab126.keyboard", "open", APP_ID + ":abc:1"); reply (id, "null", "true"); break;
                    case "keyboard.hide": lipc_set ("com.lab126.keyboard", "close", APP_ID); reply (id, "null", "true"); break;
                    case "sleep.ready":  snapshot (); reply (id, "null", "true"); break;
                    case "autostart.set": sh (Path.build_filename (ext_dir, "bin", "autostart.sh") + (a.get_boolean_member ("on") ? " on" : " off")); reply (id, "null", "true"); break;
                    default:             reply (id, "\"commande inconnue : " + cmd + "\"", "null"); break;
                }
            } catch (Error e) {
                reply (id, json_string (e.message), "null");
            }
        }

        private void reply (string id, string error_json, string result_json) {
            web.execute_script (@"PPBridge.reply($id, {\"error\": $error_json, \"result\": $result_json});");
        }

        private void emit (string name, string data_json) {
            web.execute_script (@"PPBridge.emit(\"$name\", $data_json);");
        }

        // ---------- Réseau ----------

        /** GET/POST vers l'API Planning+ (chemin relatif, jeton ajouté ici) ou vers une URL publique (météo). */
        private async string do_http (Json.Object a) throws Error {
            var method = a.has_member ("method") ? a.get_string_member ("method") : "GET";
            string url;
            bool planning = false;
            if (a.has_member ("url")) {
                url = a.get_string_member ("url");
                if (!url.has_prefix ("https://api.open-meteo.com/")) throw new IOError.PERMISSION_DENIED ("hôte non autorisé");
            } else {
                url = cfg.get_string ("planningplus", "api_base").chomp () + a.get_string_member ("path");
                planning = true;
            }
            string? body = null;
            if (a.has_member ("body") && !a.get_null_member ("body")) {
                var gen = new Json.Generator ();
                gen.set_root (a.get_member ("body"));
                body = gen.to_data (null);
            }
            var token = planning ? cfg.get_string ("planningplus", "token").chomp () : null;

            uint status = 0;
            string text = "";
            // Requête bloquante dans un fil, pour ne pas figer l'interface.
            SourceFunc cb = do_http.callback;
            new Thread<void*> ("http", () => {
                var msg = new Soup.Message (method, url);
                if (token != null) msg.request_headers.append ("Authorization", "Bearer " + token);
                if (body != null) msg.set_request ("application/json", Soup.MemoryUse.COPY, body.data);
                status = http.send_message (msg);
                text = (string) msg.response_body.flatten ().data;
                GLib.Idle.add ((owned) cb);
                return null;
            });
            yield;
            if (status < 100) throw new IOError.NETWORK_UNREACHABLE ("hors ligne");
            var json = text.strip ().length > 0 && (text.strip ()[0] == '{' || text.strip ()[0] == '[') ? text : "null";
            return @"{\"status\": $status, \"json\": $json}";
        }

        // ---------- Stockage (hors ligne) ----------

        private string store_path (string key) throws Error {
            if (!(key in STORE_KEYS)) throw new IOError.INVALID_ARGUMENT ("clé inconnue");
            return Path.build_filename (DATA_DIR, key + ".json");
        }

        private string store_get (string key) throws Error {
            string data;
            var path = store_path (key);
            if (!FileUtils.test (path, FileTest.EXISTS)) return "null";
            FileUtils.get_contents (path, out data);
            return data.strip ().length > 0 ? data : "null";
        }

        private void store_set (string key, Json.Node value) throws Error {
            var gen = new Json.Generator ();
            gen.set_root (value);
            var path = store_path (key);
            // Écriture atomique : un fichier temporaire puis renommage (coupure de batterie).
            FileUtils.set_contents (path + ".tmp", gen.to_data (null));
            FileUtils.rename (path + ".tmp", path);
        }

        // ---------- Appareil ----------

        private string device_status () {
            var batt = sh_out ("lipc-get-prop com.lab126.powerd battLevel").strip ();
            var charging = sh_out ("lipc-get-prop com.lab126.powerd isCharging").strip () == "1";
            var wifi = sh_out ("lipc-get-prop com.lab126.wifid cmState").strip () == "CONNECTED";
            return @"{\"battery\": $(int.parse (batt)), \"charging\": $charging, \"wifi\": $wifi}";
        }

        /** Ce que la page a le droit de voir de la config (jamais le jeton). */
        private string public_config () throws Error {
            var b = new Json.Builder ();
            b.begin_object ();
            b.set_member_name ("lat").add_double_value (cfg.get_double ("planningplus", "lat"));
            b.set_member_name ("lon").add_double_value (cfg.get_double ("planningplus", "lon"));
            b.set_member_name ("city").add_string_value (cfg.get_string ("planningplus", "city"));
            b.set_member_name ("apps").begin_array ();
            if (cfg.has_group ("apps")) {
                foreach (var k in cfg.get_keys ("apps")) {
                    // nom | sous-titre | icône | commande
                    var f = cfg.get_string ("apps", k).split ("|");
                    if (f.length < 4) continue;
                    b.begin_object ();
                    b.set_member_name ("id").add_string_value (k);
                    b.set_member_name ("name").add_string_value (f[0].strip ());
                    b.set_member_name ("sub").add_string_value (f[1].strip ());
                    b.set_member_name ("icon").add_string_value (f[2].strip ());
                    b.end_object ();
                }
            }
            b.end_array ();
            b.end_object ();
            var g = new Json.Generator ();
            g.set_root (b.get_root ());
            return g.to_data (null);
        }

        private void launch (string id) throws Error {
            var f = cfg.get_string ("apps", id).split ("|");
            if (f.length < 4) throw new IOError.NOT_FOUND ("appli inconnue");
            Process.spawn_command_line_async ("/bin/sh -c " + Shell.quote (f[3].strip ()));
        }

        private void go_home () {
            sh ("lipc-set-prop com.lab126.appmgrd start app://com.lab126.booklet.home");
            destroy ();
        }

        private void on_wake () {
            present ();
            emit ("wake", "null");
        }

        /** Capture la fenêtre (écran de veille déjà dessiné par la page) en PNG pour ppd.sh. */
        private void snapshot () {
            var w = get_window ();
            if (w == null) return;
            int width, height;
            w.get_size (out width, out height);
            var pb = Gdk.pixbuf_get_from_drawable (null, w, null, 0, 0, 0, 0, width, height);
            try {
                pb.save (SLEEP_PNG + ".tmp", "png");
                FileUtils.rename (SLEEP_PNG + ".tmp", SLEEP_PNG);
            } catch (Error e) {
                warning ("capture veille : %s", e.message);
            }
        }

        // ---------- Utilitaires ----------

        private static void sh (string cmd) {
            try { Process.spawn_command_line_async ("/bin/sh -c " + Shell.quote (cmd)); } catch (Error e) { warning (e.message); }
        }

        private static string sh_out (string cmd) {
            string out_s = "";
            try { Process.spawn_command_line_sync ("/bin/sh -c " + Shell.quote (cmd), out out_s); } catch (Error e) { }
            return out_s ?? "";
        }

        private static void lipc_set (string service, string prop, string val) {
            sh ("lipc-set-prop " + service + " " + prop + " " + Shell.quote (val));
        }

        private static string json_string (string s) {
            var n = new Json.Node (Json.NodeType.VALUE);
            n.set_string (s);
            var g = new Json.Generator ();
            g.set_root (n);
            return g.to_data (null);
        }
    }

    public static int main (string[] args) {
        Gtk.init (ref args);
        string exe;
        try { exe = FileUtils.read_link ("/proc/self/exe"); } catch (Error e) { exe = args[0]; }
        // bin/planningplus → dossier de l'extension
        var ext_dir = Path.get_dirname (Path.get_dirname (exe));

        try {
            var app = new App (ext_dir);
            app.destroy.connect (Gtk.main_quit);
            FileUtils.set_contents ("/tmp/planningplus.pid", "%d".printf ((int) Posix.getpid ()));
        } catch (Error e) {
            printerr ("Planning+ : %s\n", e.message);
            return 1;
        }
        Gtk.main ();
        FileUtils.remove ("/tmp/planningplus.pid");
        return 0;
    }
}
