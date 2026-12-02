/*
 * Logique pure du launcher Planning+ Kindle.
 * ES5 strict : le WebKit de la Kindle est ancien (pas de let/const, flèches, Promise, fetch).
 * Chargé tel quel dans la page (window.PPLogic) et par les tests Node (module.exports).
 * L'heure utilisée est l'heure locale de la Kindle, réglée sur Paris.
 */
(function (root) {
  "use strict";

  function pad(n) { return n < 10 ? "0" + n : "" + n; }
  function hm(d) { return d.getHours() + ":" + pad(d.getMinutes()); }
  function sameDay(a, b) { return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate(); }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  /** Écran de veille : « jour » montre aujourd'hui, « soir » (19h–5h) montre demain. */
  function sleepMode(now) {
    var h = new Date(now).getHours();
    return h >= 19 || h < 5 ? "soir" : "jour";
  }

  function greeting(now) {
    var h = new Date(now).getHours();
    if (h >= 18 || h < 5) return "Bonsoir";
    if (h >= 13) return "Bon après-midi";
    return "Bonjour";
  }

  function minutesLabel(m) {
    m = Math.max(0, Math.round(m));
    if (m < 60) return m + " min";
    var h = Math.floor(m / 60), r = m % 60;
    return r === 0 ? h + " h" : h + " h " + pad(r);
  }

  /** Chrono à la minute : l'e-ink ne se rafraîchit pas à la seconde. */
  function timerLabel(ms) {
    var m = Math.floor(Math.max(0, ms) / 60000);
    if (m < 60) return m + " min";
    return Math.floor(m / 60) + " h " + pad(m % 60);
  }

  function freshness(ts, now) {
    if (!ts) return "jamais synchronisé";
    var d = new Date(ts), n = new Date(now), diff = (now - ts) / 60000;
    if (diff < 5) return "à jour";
    if (sameDay(d, n)) {
      if (diff < 60) return "il y a " + Math.round(diff) + " min";
      return (d.getHours() < 12 ? "ce matin à " : "aujourd'hui à ") + hm(d);
    }
    var y = new Date(n.getFullYear(), n.getMonth(), n.getDate() - 1);
    if (sameDay(d, y)) return "hier à " + hm(d);
    return "le " + pad(d.getDate()) + "/" + pad(d.getMonth() + 1) + " à " + hm(d);
  }

  /** Le DS mis en avant : le plus proche, dans les 45 jours. Les khôlles ont leur carte. */
  function heroExam(data) {
    var all = data.ds || [];
    var best = null;
    for (var i = 0; i < all.length; i++) {
      var e = all[i];
      if (e.daysLeft == null || e.daysLeft > 45) continue;
      if (!best || e.daysLeft < best.daysLeft) best = e;
    }
    return best;
  }

  var OPPOSITE = { "homework.done": "homework.undo", "homework.undo": "homework.done" };

  /** Ajoute une action à la file hors ligne ; une action et son inverse s'annulent. */
  function enqueue(queue, action, at) {
    var q = queue.slice();
    var opp = OPPOSITE[action.type];
    if (opp) {
      for (var i = q.length - 1; i >= 0; i--) {
        if (q[i].type === opp && q[i].id === action.id) { q.splice(i, 1); return q; }
      }
    }
    var a = clone(action);
    a.at = at;
    q.push(a);
    return q;
  }

  /** Un chrono lancé et arrêté sans réseau devient un simple « minutes faites ». */
  function compact(queue) {
    var out = [];
    for (var i = 0; i < queue.length; i++) {
      var a = queue[i];
      if (a.type === "focus.stop") {
        for (var j = out.length - 1; j >= 0; j--) {
          if (out[j].type === "focus.start") {
            var s = out[j];
            out.splice(j, 1, { type: "focus.log", subject: s.subject, description: s.description == null ? null : s.description, minutes: Math.round((a.at - s.at) / 60000), at: a.at });
            a = null;
            break;
          }
        }
      }
      if (a) out.push(a);
    }
    return out;
  }

  /** L'action n°i de la file est partie : elle passe dans « sent » (encore appliquée à l'écran). */
  function settle(st, i) {
    var q = st.queue.slice(), a = q.splice(i, 1)[0];
    return { queue: q, sent: (st.sent || []).concat(a ? [a] : []) };
  }

  /** Données affichées = dernières données serveur + actions pas encore envoyées. */
  function applyOptimistic(data, queue) {
    var d = clone(data);
    for (var i = 0; i < queue.length; i++) {
      var a = queue[i];
      if (a.type === "homework.done" && d.homework) {
        var kept = [];
        for (var k = 0; k < d.homework.length; k++) {
          var h = d.homework[k];
          if (h.id === a.id) {
            if (d.homeworkCounts) {
              d.homeworkCounts.open = Math.max(0, (d.homeworkCounts.open || 0) - 1);
              if (h.overdue) d.homeworkCounts.overdue = Math.max(0, (d.homeworkCounts.overdue || 0) - 1);
            }
          } else kept.push(h);
        }
        d.homework = kept;
      }
      if (a.type === "note.done" && d.notes) {
        d.notes = d.notes.filter(function (n) { return n.id !== a.id; });
      }
      if (a.type === "item.toggle" && d.tonight && d.tonight.items) {
        d.tonight.items.forEach(function (it) { if (it.id === a.id) it.done = !it.done; });
      }
    }
    return d;
  }

  function toRequest(a) {
    var e = encodeURIComponent;
    switch (a.type) {
      case "homework.done": return { method: "POST", path: "/api/v1/homework/" + e(a.id) + "/done", body: null };
      case "note.done": return { method: "POST", path: "/api/v1/notes/" + e(a.id) + "/done", body: null };
      case "session.mode": return { method: "POST", path: "/api/v1/sessions/" + e(a.id) + "/mode", body: null };
      case "focus.start": return { method: "POST", path: "/api/v1/focus/start", body: { subject: a.subject, description: a.description == null ? null : a.description } };
      case "focus.stop": return { method: "POST", path: "/api/v1/focus/stop", body: null };
      case "focus.log": return { method: "POST", path: "/api/v1/focus/log", body: { subject: a.subject, minutes: a.minutes, description: a.description == null ? null : a.description } };
      case "sync": return { method: "POST", path: "/api/v1/sync", body: null };
      default: return null;
    }
  }

  // Codes météo WMO (Open-Meteo).
  function weatherLabel(code) {
    if (code === 0) return "ensoleillé";
    if (code <= 2) return "éclaircies";
    if (code === 3) return "couvert";
    if (code === 45 || code === 48) return "brouillard";
    if (code >= 51 && code <= 67) return "pluie";
    if (code >= 71 && code <= 77) return "neige";
    if (code >= 80 && code <= 82) return "averses";
    if (code >= 95) return "orage";
    return "";
  }

  /** Une ligne qui dit quoi faire : la pluie à venir passe avant le ciel actuel. */
  function weatherLine(w, nowHour) {
    if (!w || !w.current) return "";
    var t = Math.round(w.current.temperature) + "°";
    var hours = w.hourly || [];
    for (var i = 0; i < hours.length; i++) {
      if (hours[i].hour > nowHour && hours[i].rain >= 50) return t + " · pluie vers " + hours[i].hour + "h";
    }
    var l = weatherLabel(w.current.code);
    return l ? t + " · " + l : t;
  }

  function dayKey(ts) {
    var d = new Date(ts);
    return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  }

  /** Jours calendaires entre aujourd'hui et la date (heure locale). */
  function daysUntil(iso, now) {
    var t = new Date(iso), n = new Date(now);
    var a = new Date(t.getFullYear(), t.getMonth(), t.getDate()).getTime();
    var b = new Date(n.getFullYear(), n.getMonth(), n.getDate()).getTime();
    return Math.round((a - b) / 86400000);
  }

  /** Le jour du cache correspondant à aujourd'hui + offset, ou null. */
  function dayFor(days, now, offset) {
    var n = new Date(now);
    var key = dayKey(new Date(n.getFullYear(), n.getMonth(), n.getDate() + (offset || 0)).getTime());
    for (var i = 0; i < (days || []).length; i++) if (days[i].date === key) return days[i];
    return null;
  }

  /** Cours en cours / suivant (la session du soir compte), recalculés depuis le cache. */
  function nowNext(days, now) {
    var day = dayFor(days, now, 0);
    var out = { current: null, next: null, progress: 0 };
    if (!day) return out;
    var d = new Date(now), m = d.getHours() * 60 + d.getMinutes();
    var all = (day.events || []).concat(day.sessions || []).slice().sort(function (a, b) { return a.startMin - b.startMin; });
    for (var i = 0; i < all.length; i++) {
      var e = all[i];
      if (!out.current && e.startMin <= m && m < e.endMin) {
        out.current = e;
        out.progress = (m - e.startMin) / (e.endMin - e.startMin);
      } else if (!out.next && e.startMin > m) {
        out.next = e;
      }
    }
    return out;
  }

  function openMeteoUrl(lat, lon) {
    return "https://api.open-meteo.com/v1/forecast?latitude=" + lat + "&longitude=" + lon +
      "&current=temperature_2m,weather_code&hourly=temperature_2m,precipitation_probability,weather_code" +
      "&daily=temperature_2m_min,temperature_2m_max,weather_code&forecast_days=2&timezone=Europe%2FParis";
  }

  /** Réponse Open-Meteo → { current, min, max, tomorrow, hourly[{hour,temp,rain,code}] } (heures d'aujourd'hui à venir). */
  function parseOpenMeteo(raw, now) {
    if (!raw || !raw.current) return null;
    var today = dayKey(now), h = new Date(now).getHours(), hr = raw.hourly || {}, dl = raw.daily || {};
    var hourly = [];
    for (var i = 0; i < (hr.time || []).length; i++) {
      var t = hr.time[i], hour = Number(t.slice(11, 13));
      if (t.slice(0, 10) !== today || hour <= h) continue;
      hourly.push({ hour: hour, temp: hr.temperature_2m[i], rain: hr.precipitation_probability[i], code: hr.weather_code[i] });
    }
    function day(k) { return { min: Math.round(dl.temperature_2m_min[k]), max: Math.round(dl.temperature_2m_max[k]), code: dl.weather_code[k] }; }
    var d0 = dl.time ? day(0) : { min: null, max: null };
    return {
      current: { temperature: raw.current.temperature_2m, code: raw.current.weather_code },
      min: d0.min, max: d0.max,
      tomorrow: dl.time && dl.time.length > 1 ? day(1) : null,
      hourly: hourly
    };
  }

  /** Pastilles par jour (clé AAAA-MM-JJ) : devoirs à rendre, khôlles, DS. */
  function dayBadges(data) {
    var out = {};
    function slot(iso) {
      var k = dayKey(new Date(iso).getTime());
      return out[k] || (out[k] = { homework: 0, kholle: 0, ds: null });
    }
    (data.homework || []).forEach(function (h) { if (h.due) slot(h.due).homework++; });
    (data.kholles || []).forEach(function (k) { if (k.start) slot(k.start).kholle++; });
    (data.ds || []).forEach(function (d) { if (d.start) slot(d.start).ds = d.short || d.title || "DS"; });
    return out;
  }

  /** Fenêtre de « count » jours à partir d'aujourd'hui + offset, bornée aux jours en cache. */
  function pageDays(days, now, offset, count) {
    var today = dayKey(now), list = [];
    for (var i = 0; i < (days || []).length; i++) if (days[i].date >= today) list.push(days[i]);
    var max = Math.max(0, list.length - count);
    var o = Math.max(0, Math.min(offset || 0, max));
    return { days: list.slice(o, o + count), offset: o, hasPrev: o > 0, hasNext: o < max };
  }

  /** Plage horaire d'un planning : couvre tous les blocs, au moins 8h–20h, heures pleines. */
  function hourRange(days) {
    var h0 = 8, h1 = 20;
    (days || []).forEach(function (d) {
      (d.events || []).concat(d.sessions || []).forEach(function (e) {
        h0 = Math.min(h0, Math.floor(e.startMin / 60));
        h1 = Math.max(h1, Math.ceil(e.endMin / 60));
      });
    });
    return { h0: h0, h1: Math.min(24, h1) };
  }

  var api = {
    dayBadges: dayBadges, pageDays: pageDays, hourRange: hourRange,
    openMeteoUrl: openMeteoUrl, parseOpenMeteo: parseOpenMeteo,
    dayKey: dayKey, daysUntil: daysUntil, dayFor: dayFor, nowNext: nowNext,
    sleepMode: sleepMode, greeting: greeting, minutesLabel: minutesLabel, timerLabel: timerLabel,
    freshness: freshness, heroExam: heroExam, enqueue: enqueue, compact: compact,
    applyOptimistic: applyOptimistic, settle: settle, toRequest: toRequest, weatherLabel: weatherLabel, weatherLine: weatherLine,
    pad: pad, hm: hm,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.PPLogic = api;
})(this);
