/*
 * Faux natif pour les aperçus et le développement dans un navigateur.
 * Jamais chargé sur la Kindle (index.html ne l'inclut que si PP_NATIVE est absent).
 */
(function (root) {
  var mem = {};
  var params = {};
  location.search.replace(/[?&]([^=&]+)=([^&]*)/g, function (_, k, v) { params[k] = decodeURIComponent(v); });
  // Prototype autonome : se place au même moment que les données d'exemple.
  if (!params.now && root.PP_PREVIEW_NOW) params.now = root.PP_PREVIEW_NOW;

  // Réponse brute Open-Meteo d'exemple (Paris, 25 et 26 novembre).
  function openMeteo() {
    var time = [], temp = [], rain = [], code = [];
    for (var d = 25; d <= 26; d++) for (var h = 0; h < 24; h++) {
      time.push("2026-11-" + d + "T" + (h < 10 ? "0" : "") + h + ":00");
      temp.push(d === 25 ? 4 + Math.round(5 * Math.sin(Math.PI * Math.max(0, h - 6) / 16)) : 3);
      rain.push(d === 25 && h >= 16 && h <= 20 ? 70 + (h - 16) * 3 : 10);
      code.push(d === 25 && h >= 16 && h <= 20 ? 61 : 3);
    }
    return {
      current: { temperature_2m: 7.4, weather_code: 3 },
      hourly: { time: time, temperature_2m: temp, precipitation_probability: rain, weather_code: code },
      daily: { time: ["2026-11-25", "2026-11-26"], temperature_2m_min: [4.2, 2.1], temperature_2m_max: [9.1, 8.4], weather_code: [61, 1] }
    };
  }

  var WEATHER = {
    city: "Paris",
    current: { temperature: 7.4, code: 3 },
    min: 4, max: 9,
    hourly: [
      { hour: 11, temp: 7, rain: 10, code: 3 }, { hour: 13, temp: 8, rain: 20, code: 3 },
      { hour: 15, temp: 9, rain: 40, code: 61 }, { hour: 17, temp: 8, rain: 70, code: 61 },
      { hour: 19, temp: 6, rain: 80, code: 63 }, { hour: 21, temp: 5, rain: 30, code: 3 }
    ],
    tomorrow: { min: 2, max: 8, code: 1 }
  };

  // Heure simulée des aperçus (?now=…), sinon l'heure réelle.
  function base() { return params.now ? new Date(params.now).getTime() : Date.now(); }

  var doneIds = {};
  function sample() {
    var d = JSON.parse(JSON.stringify(root.SAMPLE_WIDGET_DATA.data));
    d.homework = d.homework.filter(function (h) { if (doneIds[h.id]) { d.homeworkCounts.open--; if (h.overdue) d.homeworkCounts.overdue--; } return !doneIds[h.id]; });
    if (params.focus) d.focus = { running: true, label: "Droit", subject: "droit", startedAt: base() - Number(params.focus) * 60000 };
    return d;
  }

  root.PPMock = {
    params: params,
    handle: function (cmd, a, cb) {
      setTimeout(function () {
        switch (cmd) {
          case "http":
            if (params.offline) return cb("hors ligne");
            if (a.path && a.path.indexOf("/api/v1/widget") === 0) return cb(null, { status: 200, json: sample() });
            var m = a.path && a.path.match(/^\/api\/v1\/homework\/([^/]+)\/done$/);
            if (m) doneIds[decodeURIComponent(m[1])] = true;
            if (a.url && a.url.indexOf("open-meteo") > 0) return cb(null, { status: 200, json: openMeteo() });
            return cb(null, { status: 200, json: { ok: true, text: "OK" } });
          case "store.get":
            if (a.key === "cache" && !mem.cache) {
              // Aperçu hors ligne : dernières données d'hier soir.
              if (params.offline) return cb(null, { widget: sample(), weather: WEATHER, syncedAt: base() - 9.6 * 3600000 });
              return cb(null, null);
            }
            if (a.key === "queue" && params.offline && !mem.queue) return cb(null, [{ type: "homework.done", id: "h4", at: base() - 3600000 }]);
            return cb(null, mem[a.key] == null ? null : JSON.parse(mem[a.key]));
          case "store.set": mem[a.key] = JSON.stringify(a.value); return cb(null, true);
          case "device.status": return cb(null, { battery: 82, charging: false, wifi: !params.offline });
          case "config": return cb(null, root.PPMock.config);
          case "app.launch": return cb(null, { launched: a.id });
          default: return cb(null, true);
        }
      }, 0);
    },
    config: {
      apiBase: "https://planning-plus.example",
      lat: 48.85, lon: 2.35, city: "Paris",
      apps: [
        { id: "koreader", name: "KOReader", sub: "Lire", icon: "book" },
        { id: "ranki", name: "Anki", sub: "Réviser", icon: "cards" },
        { id: "library", name: "Bibliothèque", sub: "Kindle", icon: "library" },
        { id: "browser", name: "Navigateur", sub: "Web", icon: "globe" }
      ]
    }
  };
})(this);
