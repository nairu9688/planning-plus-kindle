/*
 * Planning+ Kindle — coquille native.
 * Une fenêtre GTK2 plein écran avec un WebKitWebView qui affiche ui/index.html,
 * sur le modèle de RAnki (crazy-electron/ranki, même pile Vala + GTK2 + WebKitGTK 1).
 *
 * Contraintes du firmware Kindle (vérifiées sur le rootfs 5.16.3, cible kindlehf) :
 *   - GLib 2.29 : pas de GLib.Unix.signal_add (2.30) → signaux POSIX + drapeaux relevés par un Timeout ;
 *   - pas de json-glib : le natif ne lit jamais de JSON. Les arguments arrivent à plat dans l'URL,
 *     les réponses HTTP repartent en texte brut et c'est la page qui les lit.
 *
 * Pont JS → natif : la page charge « pp://commande?id=N&cle=valeur… » dans un iframe ;
 * on intercepte la navigation, on exécute la commande et on répond par
 * PPBridge.reply(N, {error, result}).  Natif → JS : PPBridge.emit("wake" | "sleep", …).
 *
 * Signaux envoyés par le service ppd.sh (événements lipc de la Kindle) :
 *   SIGUSR1 = réveil → retour sur l'accueil ;  SIGUSR2 = mise en veille → dessiner la veille et la capturer.
 */
using Gtk;
using GLib;

namespace PlanningPlus {

    const string APP_ID = "com.planningplus.kindle";
    const string DATA_DIR = "/mnt/us/planningplus";
    const string SLEEP_PNG = "/mnt/us/planningplus/sleep.png";
    const string[] STORE_KEYS = { "cache", "queue", "focus", "prefs" };

    // Drapeaux posés par les gestionnaires de signaux (rien d'autre n'y est autorisé).
    static int got_usr1 = 0;
    static int got_usr2 = 0;
    static int got_term = 0;

    public class App : Window {

        // Champs non privés : un champ privé ferait générer g_type_add_instance_private (GLib 2.38).
        internal WebKit.WebView web;            // écran visible
        internal WebKit.WebView sleepweb;       // écran de veille, dessiné hors écran
        internal Gtk.OffscreenWindow sleepwin;
        internal KeyFile cfg = new KeyFile ();
        internal string ext_dir;
        internal Soup.SessionSync http;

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
            http.user_agent = "PlanningPlusKindle/0.2";

            web = make_view (false);
            add (web);
            show_all ();

            // L'écran de veille est rendu dans une fenêtre hors écran (GTK 2.20) : au moment de la mise
            // en veille, l'écran d'Amazon recouvre déjà la fenêtre visible, dont la capture serait vide.
            sleepwin = new Gtk.OffscreenWindow ();
            // Taille de l'écran 600 × 800 (Kindle 10e gén.) : pas celle rapportée par GTK, plus large.
            sleepwin.set_size_request (600, 800);
            sleepwin.set_default_size (600, 800);
            sleepweb = make_view (true);
            sleepwin.add (sleepweb);
            sleepwin.show_all ();

            Posix.signal (Posix.SIGUSR1, (sig) => { got_usr1 = 1; });
            Posix.signal (Posix.SIGUSR2, (sig) => { got_usr2 = 1; });
            Posix.signal (Posix.SIGTERM, (sig) => { got_term = 1; });
            GLib.Timeout.add (150, () => {
                if (got_term == 1) { destroy (); return false; }
                if (got_usr1 == 1) { got_usr1 = 0; present (); emit (web, "wake"); }
                if (got_usr2 == 1) { got_usr2 = 0; emit (sleepweb, "sleep"); }
                return true;
            });
        }

        /** Une vue web reliée au pont ; sleep_only = page qui n'affiche que l'écran de veille. */
        private WebKit.WebView make_view (bool sleep_only) {
            var v = new WebKit.WebView ();
            var s = v.get_settings ();
            s.enable_file_access_from_file_uris = true;
            s.enable_universal_access_from_file_uris = true;
            s.enable_default_context_menu = false;
            s.enable_scripts = true;
            s.default_encoding = "utf-8";
            // Marque la page comme « native » avant tout script : bridge.js n'utilisera pas le faux natif.
            v.window_object_cleared.connect ((frame, ctx, obj) => {
                v.execute_script (sleep_only ? "window.PP_NATIVE = true; window.PP_SLEEP_ONLY = true;" : "window.PP_NATIVE = true;");
            });
            v.navigation_policy_decision_requested.connect ((frame, request, action, decision) => {
                var uri = request.get_uri ();
                if (uri != null && uri.has_prefix ("pp://")) {
                    decision.ignore ();
                    handle (v, uri);
                    return true;
                }
                return false;
            });
            v.load_uri ("file://" + Path.build_filename (ext_dir, "ui", "index.html"));
            return v;
        }

        // ---------- Pont ----------

        private void handle (WebKit.WebView v, string uri) {
            // pp://cmd?id=N&cle=valeur (valeurs encodées comme une URL)
            var rest = uri.substring (5);
            var q = rest.index_of ("?");
            var cmd = q < 0 ? rest : rest.substring (0, q);
            var a = new HashTable<string, string> (str_hash, str_equal);
            if (q >= 0) {
                foreach (var part in rest.substring (q + 1).split ("&")) {
                    var kv = part.split ("=", 2);
                    if (kv.length == 2) a.insert (kv[0], Uri.unescape_string (kv[1]) ?? "");
                }
            }
            dispatch (v, cmd, a.lookup ("id") ?? "0", a);
        }

        private void dispatch (WebKit.WebView v, string cmd, string id, HashTable<string, string> a) {
            try {
                switch (cmd) {
                    case "http":          do_http (v, id, a); break;
                    case "store.get":     reply (v, id, null, store_get (arg (a, "key"))); break;
                    case "store.set":     store_set (arg (a, "key"), arg (a, "value")); reply (v, id, null, "true"); break;
                    case "device.status": reply (v, id, null, device_status ()); break;
                    case "config":        reply (v, id, null, public_config ()); break;
                    case "app.launch":    launch (arg (a, "id")); reply (v, id, null, "true"); break;
                    case "app.exit":      reply (v, id, null, "true"); go_home (); break;
                    case "screen.refresh": sh ("fbink -q -s -f"); reply (v, id, null, "true"); break;
                    case "keyboard.show": lipc_set ("com.lab126.keyboard", "open", APP_ID + ":abc:1"); reply (v, id, null, "true"); break;
                    case "keyboard.hide": lipc_set ("com.lab126.keyboard", "close", APP_ID); reply (v, id, null, "true"); break;
                    case "sleep.ready":   snapshot (); reply (v, id, null, "true"); break;
                    case "autostart.set": sh (Path.build_filename (ext_dir, "bin", "autostart.sh") + (arg (a, "on") == "true" ? " on" : " off")); reply (v, id, null, "true"); break;
                    default:              reply (v, id, "commande inconnue : " + cmd, "null"); break;
                }
            } catch (Error e) {
                reply (v, id, e.message, "null");
            }
        }

        private static string arg (HashTable<string, string> a, string k) throws Error {
            var v = a.lookup (k);
            if (v == null) throw new IOError.INVALID_ARGUMENT ("argument manquant : " + k);
            return v;
        }

        /** error : message en clair (ou null) ; result_json : du JSON déjà valide. */
        internal void reply (WebKit.WebView v, string id, string? error, string result_json) {
            var err = error == null ? "null" : json_str (error);
            v.execute_script (@"PPBridge.reply($(int.parse (id)), {\"error\": $err, \"result\": $result_json});");
        }

        private void emit (WebKit.WebView v, string name) {
            v.execute_script (@"PPBridge.emit(\"$name\", null);");
        }

        // ---------- Réseau ----------

        /**
         * GET/POST vers l'API Planning+ (chemin relatif, jeton ajouté ici) ou vers la météo Open-Meteo.
         * Pas d'async Vala (GTask = GLib 2.36) : un fil classique, puis retour dans la boucle GTK par Idle.
         */
        private void do_http (WebKit.WebView v, string id, HashTable<string, string> a) throws Error {
            var method = a.lookup ("method") ?? "GET";
            string url;
            string? token = null;
            var u = a.lookup ("url");
            if (u != null) {
                if (!u.has_prefix ("https://api.open-meteo.com/")) throw new IOError.PERMISSION_DENIED ("hôte non autorisé");
                url = u;
            } else {
                var path = arg (a, "path");
                if (!path.has_prefix ("/api/v1/")) throw new IOError.PERMISSION_DENIED ("chemin non autorisé");
                url = cfg.get_string ("planningplus", "api_base").strip () + path;
                token = cfg.get_string ("planningplus", "token").strip ();
            }
            var job = new HttpJob (this, v, id, method, url, token, a.lookup ("body"));
            job.start ();
        }

        internal void http_done (HttpJob job) {
            if (job.status < 100) reply (job.view, job.id, "hors ligne", "null");
            else reply (job.view, job.id, null, @"{\"status\": $(job.status), \"text\": $(json_str (job.text))}");
        }

        // ---------- Stockage (hors ligne) ----------

        private string store_path (string key) throws Error {
            if (!(key in STORE_KEYS)) throw new IOError.INVALID_ARGUMENT ("clé inconnue");
            return Path.build_filename (DATA_DIR, key + ".json");
        }

        /** Le fichier contient du JSON écrit par la page : renvoyé tel quel. */
        private string store_get (string key) throws Error {
            string data;
            var path = store_path (key);
            if (!FileUtils.test (path, FileTest.EXISTS)) return "null";
            FileUtils.get_contents (path, out data);
            data = data.strip ();
            return data.length > 0 ? data : "null";
        }

        private void store_set (string key, string json) throws Error {
            var path = store_path (key);
            // Écriture atomique : un fichier temporaire puis renommage (coupure de batterie).
            FileUtils.set_contents (path + ".tmp", json);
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
            var sb = new StringBuilder ("{");
            sb.append (@"\"lat\": $(num (cfg.get_double ("planningplus", "lat"))), ");
            sb.append (@"\"lon\": $(num (cfg.get_double ("planningplus", "lon"))), ");
            sb.append (@"\"city\": $(json_str (cfg.get_string ("planningplus", "city"))), ");
            sb.append ("\"apps\": [");
            if (cfg.has_group ("apps")) {
                bool first = true;
                foreach (var k in cfg.get_keys ("apps")) {
                    // nom | sous-titre | icône | commande
                    var f = cfg.get_string ("apps", k).split ("|");
                    if (f.length < 4) continue;
                    if (!first) sb.append (", ");
                    first = false;
                    sb.append (@"{\"id\": $(json_str (k)), \"name\": $(json_str (f[0].strip ())), \"sub\": $(json_str (f[1].strip ())), \"icon\": $(json_str (f[2].strip ()))}");
                }
            }
            sb.append ("]}");
            return sb.str;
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

        /** Capture la fenêtre hors écran (l'écran de veille vient d'y être dessiné) en PNG pour ppd.sh. */
        private void snapshot () {
            var pb0 = sleepwin.get_pixbuf ();
            if (pb0 == null) { warning ("capture veille : image vide"); return; }
            var pb = pb0.scale_simple (600, 800, Gdk.InterpType.BILINEAR);
            if (pb == null) return;
            try {
                GrayPng.save (pb, SLEEP_PNG + ".tmp");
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

        private static string num (double d) {
            // Point décimal quelle que soit la locale.
            var buf = new char[double.DTOSTR_BUF_SIZE];
            return d.to_str (buf);
        }

        /** Chaîne → littéral JSON (guillemets, antislash, caractères de contrôle). */
        public static string json_str (string s) {
            var sb = new StringBuilder ("\"");
            unowned uint8[] bytes = s.data;
            for (int i = 0; i < bytes.length; i++) {
                uint8 c = bytes[i];
                if (c == '"') sb.append ("\\\"");
                else if (c == '\\') sb.append ("\\\\");
                else if (c == '\n') sb.append ("\\n");
                else if (c == '\r') sb.append ("\\r");
                else if (c == '\t') sb.append ("\\t");
                else if (c < 0x20) sb.append_printf ("\\u%04x", c);
                else sb.append_c ((char) c);
            }
            sb.append ("\"");
            return sb.str;
        }
    }

    /**
     * PNG 8 bits en niveaux de gris, sans compression (blocs « stored ») : seul format que eips
     * affiche correctement sur la Kindle. Pas de dépendance à zlib.
     */
    public class GrayPng : GLib.Object {
        static uint32[] table = null;

        static uint32 crc (uint8[] b, int start, int len) {
            if (table == null) {
                table = new uint32[256];
                for (uint32 n = 0; n < 256; n++) {
                    uint32 c = n;
                    for (int k = 0; k < 8; k++)
                        c = ((c & 1) != 0) ? (0xEDB88320U ^ (c >> 1)) : (c >> 1);
                    table[n] = c;
                }
            }
            uint32 c = 0xFFFFFFFFU;
            for (int i = start; i < start + len; i++)
                c = table[(c ^ b[i]) & 0xFF] ^ (c >> 8);
            return c ^ 0xFFFFFFFFU;
        }

        static void put32 (uint8[] b, int pos, uint32 v) {
            b[pos] = (uint8) (v >> 24);
            b[pos + 1] = (uint8) (v >> 16);
            b[pos + 2] = (uint8) (v >> 8);
            b[pos + 3] = (uint8) v;
        }

        public static void save (Gdk.Pixbuf pb, string path) throws Error {
            int w = pb.get_width ();
            int h = pb.get_height ();
            int rs = pb.get_rowstride ();
            int nch = pb.get_n_channels ();
            unowned uint8[] px = pb.get_pixels ();

            // Données brutes : un octet de filtre (0) puis une ligne de gris.
            int raw_len = h * (w + 1);
            var raw = new uint8[raw_len];
            for (int y = 0; y < h; y++) {
                int o = y * (w + 1);
                raw[o] = 0;
                for (int x = 0; x < w; x++) {
                    int q = y * rs + x * nch;
                    raw[o + 1 + x] = (uint8) ((px[q] * 30 + px[q + 1] * 59 + px[q + 2] * 11) / 100);
                }
            }

            // Flux zlib en blocs stored, puis Adler-32.
            int nblocks = (raw_len + 65534) / 65535;
            int z_len = 2 + raw_len + 5 * nblocks + 4;
            var z = new uint8[z_len];
            z[0] = 0x78;
            z[1] = 0x01;
            int zp = 2;
            int rp = 0;
            while (rp < raw_len) {
                int n = int.min (65535, raw_len - rp);
                bool last = rp + n >= raw_len;
                z[zp++] = last ? 1 : 0;
                z[zp++] = (uint8) (n & 0xFF);
                z[zp++] = (uint8) ((n >> 8) & 0xFF);
                z[zp++] = (uint8) (~n & 0xFF);
                z[zp++] = (uint8) ((~n >> 8) & 0xFF);
                for (int i = 0; i < n; i++) z[zp++] = raw[rp + i];
                rp += n;
            }
            uint32 a = 1;
            uint32 b2 = 0;
            for (int i = 0; i < raw_len; i++) {
                a = (a + raw[i]) % 65521;
                b2 = (b2 + a) % 65521;
            }
            put32 (z, zp, (b2 << 16) | a);

            // Fichier PNG : signature, IHDR, IDAT, IEND.
            int total = 8 + 25 + (12 + z_len) + 12;
            var png = new uint8[total];
            uint8[] sig = { 137, 80, 78, 71, 13, 10, 26, 10 };
            for (int i = 0; i < 8; i++) png[i] = sig[i];

            int p = 8;
            put32 (png, p, 13);
            png[p + 4] = 'I'; png[p + 5] = 'H'; png[p + 6] = 'D'; png[p + 7] = 'R';
            put32 (png, p + 8, (uint32) w);
            put32 (png, p + 12, (uint32) h);
            png[p + 16] = 8;   // profondeur
            png[p + 17] = 0;   // niveaux de gris
            png[p + 18] = 0;
            png[p + 19] = 0;
            png[p + 20] = 0;
            put32 (png, p + 21, crc (png, p + 4, 17));
            p += 25;

            put32 (png, p, (uint32) z_len);
            png[p + 4] = 'I'; png[p + 5] = 'D'; png[p + 6] = 'A'; png[p + 7] = 'T';
            for (int i = 0; i < z_len; i++) png[p + 8 + i] = z[i];
            put32 (png, p + 8 + z_len, crc (png, p + 4, 4 + z_len));
            p += 12 + z_len;

            put32 (png, p, 0);
            png[p + 4] = 'I'; png[p + 5] = 'E'; png[p + 6] = 'N'; png[p + 7] = 'D';
            put32 (png, p + 8, crc (png, p + 4, 4));

            var f = FileStream.open (path, "wb");
            if (f == null) throw new IOError.FAILED ("ouverture impossible : " + path);
            f.write (png);
        }
    }

    /** Une requête HTTP exécutée dans un fil (g_thread_create, disponible en GLib 2.29). */
    public class HttpJob : GLib.Object {
        public App app;
        public WebKit.WebView view;
        public string id;
        public string method;
        public string url;
        public string? token;
        public string? body;
        public uint status = 0;
        public string text = "";

        public HttpJob (App app, WebKit.WebView view, string id, string method, string url, string? token, string? body) {
            this.app = app; this.view = view; this.id = id; this.method = method; this.url = url; this.token = token; this.body = body;
        }

        public void start () {
            this.ref ();    // gardé en vie jusqu'au retour dans la boucle GTK
            try {
                Thread.create<void*> (run, false);
            } catch (ThreadError e) {
                text = e.message;
                finish ();
            }
        }

        private void* run () {
            var msg = new Soup.Message (method, url);
            if (token != null) msg.request_headers.append ("Authorization", "Bearer " + token);
            if (body != null) msg.set_request ("application/json", Soup.MemoryUse.COPY, body.data);
            status = app.http.send_message (msg);
            var buf = msg.response_body.flatten ();
            text = buf.length > 0 ? (string) buf.data : "";
            GLib.Idle.add (() => { finish (); return false; });
            return null;
        }

        private void finish () {
            app.http_done (this);
            this.unref ();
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
