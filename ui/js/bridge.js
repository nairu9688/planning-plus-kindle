/*
 * Pont JS ↔ natif.
 * Sur la Kindle, l'appli native (Vala + WebKitGTK) intercepte les navigations vers
 * « pp://commande?id=…&a=<json> », exécute la commande et répond par PPBridge.reply(id, json).
 * Dans un navigateur (aperçus, développement), un faux natif répond avec des données d'exemple.
 * ES5 uniquement.
 */
(function (root) {
  "use strict";
  var seq = 0, pending = {}, listeners = {};

  var Bridge = {
    isNative: !!root.PP_NATIVE,

    call: function (cmd, args, cb) {
      var id = ++seq;
      pending[id] = cb || function () {};
      if (Bridge.isNative) {
        // Arguments à plat (le natif ne lit pas de JSON) : objets et tableaux passent en texte JSON.
        var url = "pp://" + cmd + "?id=" + id, a = args || {};
        for (var k in a) {
          if (!a.hasOwnProperty(k) || a[k] == null) continue;
          var v = typeof a[k] === "object" ? JSON.stringify(a[k]) : String(a[k]);
          url += "&" + k + "=" + encodeURIComponent(v);
        }
        // Un iframe caché évite de « naviguer » la page elle-même sur les vieux WebKit.
        var f = document.createElement("iframe");
        f.style.display = "none";
        f.src = url;
        document.body.appendChild(f);
        setTimeout(function () { if (f.parentNode) f.parentNode.removeChild(f); }, 0);
      } else {
        root.PPMock.handle(cmd, args || {}, function (err, res) { Bridge.reply(id, { error: err || null, result: res }); });
      }
    },

    /** Appelé par le natif (ou le faux natif). */
    reply: function (id, payload) {
      var cb = pending[id];
      delete pending[id];
      if (typeof payload === "string") payload = JSON.parse(payload);
      var r = payload.result;
      // Réponse HTTP du natif : texte brut, lu ici.
      if (r && r.text != null && r.json === undefined) {
        try { r.json = JSON.parse(r.text); } catch (e) { r.json = null; }
      }
      if (cb) cb(payload.error || null, r);
    },

    on: function (name, fn) { (listeners[name] = listeners[name] || []).push(fn); },

    /** Appelé par le natif : « wake », « sleep », « network », « tick ». */
    emit: function (name, data) {
      var l = listeners[name] || [];
      for (var i = 0; i < l.length; i++) l[i](data);
    }
  };

  root.PPBridge = Bridge;
})(this);
