// Tests de la logique pure du launcher (node --test).
var test = require("node:test");
var assert = require("node:assert/strict");
var L = require("../ui/js/logic.js");

function at(y, mo, d, h, mi) { return new Date(y, mo - 1, d, h, mi || 0).getTime(); }

test("sleepMode : jour avant 19h, soir ensuite, nuit après minuit jusqu'à 5h", function () {
  assert.equal(L.sleepMode(at(2026, 11, 25, 10, 36)), "jour");
  assert.equal(L.sleepMode(at(2026, 11, 25, 18, 59)), "jour");
  assert.equal(L.sleepMode(at(2026, 11, 25, 19, 0)), "soir");
  assert.equal(L.sleepMode(at(2026, 11, 25, 23, 50)), "soir");
  assert.equal(L.sleepMode(at(2026, 11, 26, 2, 0)), "soir");
  assert.equal(L.sleepMode(at(2026, 11, 26, 5, 0)), "jour");
});

test("timerLabel : minutes seulement (pas de secondes en e-ink)", function () {
  assert.equal(L.timerLabel(0), "0 min");
  assert.equal(L.timerLabel(59 * 60000 + 59000), "59 min");
  assert.equal(L.timerLabel(60 * 60000), "1 h 00");
  assert.equal(L.timerLabel(95 * 60000), "1 h 35");
});

test("minutesLabel", function () {
  assert.equal(L.minutesLabel(0), "0 min");
  assert.equal(L.minutesLabel(45), "45 min");
  assert.equal(L.minutesLabel(120), "2 h");
  assert.equal(L.minutesLabel(230), "3 h 50");
});

test("freshness : à jour, minutes, heures, hier, date", function () {
  var now = at(2026, 11, 25, 10, 36);
  assert.equal(L.freshness(at(2026, 11, 25, 10, 34), now), "à jour");
  assert.equal(L.freshness(at(2026, 11, 25, 10, 6), now), "il y a 30 min");
  assert.equal(L.freshness(at(2026, 11, 25, 7, 10), now), "ce matin à 7:10");
  assert.equal(L.freshness(at(2026, 11, 24, 22, 14), now), "hier à 22:14");
  assert.equal(L.freshness(at(2026, 11, 20, 9, 5), now), "le 20/11 à 9:05");
  assert.equal(L.freshness(null, now), "jamais synchronisé");
});

test("heroExam : le DS le plus proche (les khôlles ont leur propre carte)", function () {
  var data = {
    ds: [{ id: "d1", daysLeft: 5 }, { id: "d2", daysLeft: 12 }],
    kholles: [{ id: "k1", daysLeft: 0 }, { id: "k2", daysLeft: 1 }],
  };
  assert.equal(L.heroExam(data).id, "d1");
  assert.equal(L.heroExam({ ds: [], kholles: [] }), null);
  assert.equal(L.heroExam({ ds: [{ id: "d9", daysLeft: 60 }], kholles: [] }), null, "rien au-delà de 45 jours");
});

test("file d'attente : cocher deux fois le même devoir s'annule", function () {
  var q = [];
  q = L.enqueue(q, { type: "homework.done", id: "h1" }, 1);
  q = L.enqueue(q, { type: "homework.undo", id: "h1" }, 2);
  assert.deepEqual(q, []);
});

test("file d'attente : garde l'ordre et l'horodatage", function () {
  var q = [];
  q = L.enqueue(q, { type: "focus.start", subject: "droit" }, 10);
  q = L.enqueue(q, { type: "homework.done", id: "h2" }, 20);
  q = L.enqueue(q, { type: "focus.stop" }, 30);
  assert.deepEqual(q.map(function (a) { return a.type; }), ["focus.start", "homework.done", "focus.stop"]);
  assert.equal(q[0].at, 10);
});

test("file d'attente : un chrono lancé puis arrêté hors ligne devient un ajout de minutes", function () {
  var q = [];
  q = L.enqueue(q, { type: "focus.start", subject: "droit", description: "Fiche" }, at(2026, 11, 25, 20, 0));
  q = L.enqueue(q, { type: "focus.stop" }, at(2026, 11, 25, 20, 47));
  assert.deepEqual(L.compact(q), [{ type: "focus.log", subject: "droit", description: "Fiche", minutes: 47, at: at(2026, 11, 25, 20, 47) }]);
});

test("applyOptimistic : un devoir coché disparaît et les compteurs suivent", function () {
  var data = { homework: [{ id: "h1", overdue: true }, { id: "h2", overdue: false }], homeworkCounts: { open: 2, overdue: 1 } };
  var out = L.applyOptimistic(data, [{ type: "homework.done", id: "h1" }]);
  assert.deepEqual(out.homework.map(function (h) { return h.id; }), ["h2"]);
  assert.equal(out.homeworkCounts.open, 1);
  assert.equal(out.homeworkCounts.overdue, 0);
  assert.equal(data.homework.length, 2, "ne modifie pas l'original");
});

test("toRequest : traduit une action en appel de l'API Planning+", function () {
  assert.deepEqual(L.toRequest({ type: "homework.done", id: "h1" }), { method: "POST", path: "/api/v1/homework/h1/done", body: null });
  assert.deepEqual(L.toRequest({ type: "focus.start", subject: "droit", description: "Anki" }), { method: "POST", path: "/api/v1/focus/start", body: { subject: "droit", description: "Anki" } });
  assert.deepEqual(L.toRequest({ type: "focus.stop" }), { method: "POST", path: "/api/v1/focus/stop", body: null });
  assert.deepEqual(L.toRequest({ type: "focus.log", subject: "maths", minutes: 30, description: null }), { method: "POST", path: "/api/v1/focus/log", body: { subject: "maths", minutes: 30, description: null } });
  assert.deepEqual(L.toRequest({ type: "session.mode", id: "s1" }), { method: "POST", path: "/api/v1/sessions/s1/mode", body: null });
  assert.deepEqual(L.toRequest({ type: "note.done", id: "n1" }), { method: "POST", path: "/api/v1/notes/n1/done", body: null });
});

test("weatherLine : résumé utile (pluie à prévoir)", function () {
  var w = { current: { temperature: 7.4, code: 3 }, hourly: [{ hour: 11, rain: 0 }, { hour: 17, rain: 70 }, { hour: 18, rain: 80 }], min: 4, max: 9 };
  assert.equal(L.weatherLine(w, 10), "7° · pluie vers 17h");
  var sec = { current: { temperature: 12, code: 0 }, hourly: [{ hour: 15, rain: 10 }], min: 8, max: 14 };
  assert.equal(L.weatherLine(sec, 10), "12° · ensoleillé");
  assert.equal(L.weatherLine(null, 10), "");
});

test("dayPart : bonjour / bon après-midi / bonsoir", function () {
  assert.equal(L.greeting(at(2026, 11, 25, 7, 0)), "Bonjour");
  assert.equal(L.greeting(at(2026, 11, 25, 14, 0)), "Bon après-midi");
  assert.equal(L.greeting(at(2026, 11, 25, 20, 0)), "Bonsoir");
});

test("dayKey : date locale AAAA-MM-JJ", function () {
  assert.equal(L.dayKey(at(2026, 11, 5, 23, 59)), "2026-11-05");
});

test("daysUntil : jours calendaires jusqu'à une date (hors ligne, recalculé localement)", function () {
  var now = at(2026, 11, 25, 22, 0);
  assert.equal(L.daysUntil("2026-11-30T07:00:00.000Z", now), 5);
  assert.equal(L.daysUntil("2026-11-26T07:00:00.000Z", now), 1);
  assert.equal(L.daysUntil("2026-11-25T16:30:00.000Z", now), 0);
});

test("nowNext : cours en cours et suivant, recalculés depuis le cache", function () {
  var days = [{ date: "2026-11-25", events: [
    { id: "a", startMin: 480, endMin: 590 },
    { id: "b", startMin: 605, endMin: 715 },
    { id: "c", startMin: 780, endMin: 890 },
  ], sessions: [{ id: "s", startMin: 1200, endMin: 1310 }] }];
  var r = L.nowNext(days, at(2026, 11, 25, 10, 36));
  assert.equal(r.current.id, "b");
  assert.equal(r.next.id, "c");
  assert.equal(Math.round(r.progress * 100), 28);
  var midi = L.nowNext(days, at(2026, 11, 25, 12, 30));
  assert.equal(midi.current, null);
  assert.equal(midi.next.id, "c");
  var soir = L.nowNext(days, at(2026, 11, 25, 19, 0));
  assert.equal(soir.next.id, "s", "la session du soir compte comme « ensuite »");
  assert.equal(L.nowNext(days, at(2026, 11, 26, 9, 0)).current, null, "autre jour : rien");
});

test("dayFor : retrouve aujourd'hui ou demain dans le cache", function () {
  var days = [{ date: "2026-11-25" }, { date: "2026-11-26" }];
  assert.equal(L.dayFor(days, at(2026, 11, 25, 23, 0), 1).date, "2026-11-26");
  assert.equal(L.dayFor(days, at(2026, 11, 26, 8, 0), 0).date, "2026-11-26");
  assert.equal(L.dayFor(days, at(2026, 11, 28, 8, 0), 0), null);
});

test("parseOpenMeteo : réponse Open-Meteo → météo compacte (toutes les 2 h, à partir de maintenant)", function () {
  var raw = {
    current: { temperature_2m: 7.4, weather_code: 3 },
    hourly: {
      time: ["2026-11-25T09:00", "2026-11-25T10:00", "2026-11-25T11:00", "2026-11-25T13:00", "2026-11-25T17:00", "2026-11-26T08:00"],
      temperature_2m: [6, 7, 7.5, 8, 8, 3],
      precipitation_probability: [0, 5, 10, 20, 70, 0],
      weather_code: [3, 3, 3, 3, 61, 1],
    },
    daily: { time: ["2026-11-25", "2026-11-26"], temperature_2m_min: [4.2, 2.1], temperature_2m_max: [9.1, 8.4], weather_code: [61, 1] },
  };
  var w = L.parseOpenMeteo(raw, at(2026, 11, 25, 10, 36));
  assert.deepEqual(w.current, { temperature: 7.4, code: 3 });
  assert.equal(w.min, 4);
  assert.equal(w.max, 9);
  assert.deepEqual(w.tomorrow, { min: 2, max: 8, code: 1 });
  assert.deepEqual(w.hourly.map(function (h) { return h.hour; }), [11, 13, 17], "heures d'aujourd'hui à venir seulement");
  assert.equal(w.hourly[2].rain, 70);
  assert.equal(L.parseOpenMeteo(null, 0), null);
});

test("openMeteoUrl", function () {
  var u = L.openMeteoUrl(48.85, 2.35);
  assert.ok(u.indexOf("https://api.open-meteo.com/v1/forecast?latitude=48.85&longitude=2.35") === 0);
  assert.ok(u.indexOf("timezone=Europe%2FParis") > 0);
});

test("settle : une action envoyée reste appliquée jusqu'à la prochaine lecture du serveur", function () {
  var st = { queue: [{ type: "homework.done", id: "h1", at: 1 }], sent: [] };
  st = L.settle(st, 0);
  assert.deepEqual(st.queue, []);
  assert.deepEqual(st.sent.map(function (a) { return a.id; }), ["h1"]);
  var data = { homework: [{ id: "h1" }, { id: "h2" }], homeworkCounts: { open: 2, overdue: 0 } };
  assert.deepEqual(L.applyOptimistic(data, st.queue.concat(st.sent)).homework.map(function (h) { return h.id; }), ["h2"]);
});

test("dayBadges : devoirs à rendre, DS et khôlles par jour", function () {
  var b = L.dayBadges({
    homework: [{ due: "2026-11-26T07:00:00.000Z" }, { due: "2026-11-26T16:00:00.000Z" }, { due: "2026-11-24T07:00:00.000Z", overdue: true }, { due: null }],
    ds: [{ start: "2026-11-30T07:00:00.000Z", short: "DS Philo N°2" }],
    kholles: [{ start: "2026-11-26T16:10:00.000Z" }],
  });
  assert.equal(b["2026-11-26"].homework, 2);
  assert.equal(b["2026-11-26"].kholle, 1);
  assert.equal(b["2026-11-30"].ds, "DS Philo N°2");
  assert.equal(b["2026-11-24"].homework, 1);
});

test("pageDays : fenêtre de N jours à partir d'aujourd'hui + décalage, bornée au cache", function () {
  var days = ["2026-11-25", "2026-11-26", "2026-11-27", "2026-11-28", "2026-11-29", "2026-11-30", "2026-12-01"].map(function (d) { return { date: d }; });
  var now = at(2026, 11, 25, 10, 0);
  var p = L.pageDays(days, now, 0, 3);
  assert.deepEqual(p.days.map(function (d) { return d.date; }), ["2026-11-25", "2026-11-26", "2026-11-27"]);
  assert.equal(p.hasPrev, false);
  assert.equal(p.hasNext, true);
  var last = L.pageDays(days, now, 4, 3);
  assert.deepEqual(last.days.map(function (d) { return d.date; }), ["2026-11-29", "2026-11-30", "2026-12-01"]);
  assert.equal(last.hasNext, false);
  assert.equal(L.pageDays(days, now, 9, 3).offset, 4, "décalage ramené dans les bornes");
  assert.equal(L.pageDays(days, at(2026, 11, 26, 8, 0), 0, 3).days[0].date, "2026-11-26", "les jours passés du cache sont ignorés");
});

test("hourRange : plage horaire qui couvre les blocs, au moins 8h–20h, à l'heure pleine", function () {
  var days = [{ events: [{ startMin: 480, endMin: 590 }], sessions: [{ startMin: 1200, endMin: 1310 }] }, { events: [{ startMin: 450, endMin: 500 }] }];
  assert.deepEqual(L.hourRange(days), { h0: 7, h1: 22 });
  assert.deepEqual(L.hourRange([{ events: [{ startMin: 600, endMin: 660 }] }]), { h0: 8, h1: 20 });
  assert.deepEqual(L.hourRange([]), { h0: 8, h1: 20 });
});
