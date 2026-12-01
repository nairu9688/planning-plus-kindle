/*
 * Planning+ Kindle — application (ES5, WebKit ancien).
 * Écrans : accueil, session libre (choix → chrono), agenda, devoirs, échéances, plus, veille.
 * Données : cache local (hors ligne) + file d'actions rejouée au retour du réseau.
 */
(function (root) {
  "use strict";
  var L = root.PPLogic, B = root.PPBridge, I = root.PPIcon;

  var JOURS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
  var MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
  var MONO = { maths: "Ma", eco: "Éc", droit: "Dr", management: "Mg", anglais: "En", espagnol: "Es", lettres: "Le", philo: "Ph" };
  var WHAT = ["Exos", "Fiche", "Cours", "Anki", "Lecture", "Prépa DS", "Prépa khôlle", "Annales"];
  var DONE_MIN = [15, 30, 45, 60, 90];
  var SYNC_EVERY = 15 * 60000;

  var S = {
    view: "home",
    data: null, weather: null, syncedAt: null,
    queue: [],
    sent: [],              // actions envoyées, encore appliquées jusqu'à la prochaine lecture du serveur
    focus: null,           // { subject, label, description, startedAt } chrono local
    pick: { subject: null, what: null, mode: "chrono", minutes: 30 },
    device: { battery: null, wifi: false },
    config: { apps: [] },
    toast: null,
    prompt: false,
    prefs: { sleepScreen: true, openOnWake: true, autostart: false }
  };

  // ---------- Utilitaires ----------
  function now() {
    var p = root.PPMock && root.PPMock.params;
    if (p && p.now) return new Date(p.now).getTime() + (Date.now() - BOOT);
    return Date.now();
  }
  var BOOT = Date.now();
  function esc(s) { return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
  function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
  function longDate(ts) { var d = new Date(ts); return cap(JOURS[d.getDay()]) + " " + d.getDate() + " " + MOIS[d.getMonth()]; }
  function clock(ts) { return L.hm(new Date(ts)); }
  function hLabel(min) { return Math.floor(min / 60) + "h" + L.pad(min % 60); }
  function plural(n, one, many) { return n + " " + (n > 1 ? many : one); }
  function subjects() { return (S.data && S.data.subjects) || []; }
  function subjectName(key) { var s = subjects(); for (var i = 0; i < s.length; i++) if (s[i].key === key) return s[i].name; return key; }
  /** Données à afficher : cache + actions en attente, sans ce qui est déjà passé (cache d'hier). */
  function view() {
    if (!S.data) return null;
    var d = L.applyOptimistic(S.data, S.queue.concat(S.sent)), t = now();
    function upcoming(e) { return new Date(e.start).getTime() + 60 * 60000 > t; }
    d.kholles = (d.kholles || []).filter(upcoming);
    d.ds = (d.ds || []).filter(upcoming);
    // « Ce soir » vient du serveur pour le jour de la synchro : un autre jour, on repart de l'agenda en cache.
    if (d.today && d.today !== L.dayKey(t)) {
      var day = L.dayFor(d.days, t, 0), ses = day && day.sessions && day.sessions[0];
      d.tonight = ses ? { startLabel: ses.startLabel, endLabel: ses.endLabel, items: [], stale: true } : null;
    }
    return d;
  }

  // ---------- Données ----------
  function save() {
    B.call("store.set", { key: "cache", value: { widget: S.data, weather: S.weather, syncedAt: S.syncedAt } });
    B.call("store.set", { key: "queue", value: S.queue });
    B.call("store.set", { key: "focus", value: S.focus });
  }

  function flush(done) {
    var q = L.compact(S.queue);
    if (!q.length) { S.queue = []; return done && done(); }
    var a = q[0];
    var req = L.toRequest(a);
    if (!req) { S.queue = q.slice(1); return flush(done); }
    B.call("http", req, function (err) {
      if (err) { S.queue = q; save(); return done && done(err); }
      var st = L.settle({ queue: q, sent: S.sent }, 0);
      S.queue = st.queue; S.sent = st.sent;
      save();
      flush(done);
    });
  }

  function sync(cb) {
    B.call("device.status", {}, function (e, st) { if (st) S.device = st; });
    flush(function (err) {
      if (err) { render(); return cb && cb(err); }
      B.call("http", { method: "GET", path: "/api/v1/widget?days=3" }, function (e, res) {
        if (!e && res && res.status === 200) {
          S.data = res.json;
          S.sent = [];
          S.syncedAt = now();
          adoptServerFocus();
        }
        var c = S.config;
        B.call("http", { method: "GET", url: L.openMeteoUrl(c.lat || 48.85, c.lon || 2.35) }, function (we, wr) {
          var w = !we && wr && wr.status === 200 ? L.parseOpenMeteo(wr.json, now()) : null;
          if (w) S.weather = w;
          save();
          render();
          if (cb) cb(e || null);
        });
      });
    });
  }

  /** Le chrono lancé ailleurs (iPhone, web) apparaît aussi sur la Kindle. */
  function adoptServerFocus() {
    var f = S.data && S.data.focus;
    if (f && f.running && !S.focus) S.focus = { subject: f.subject || null, label: f.label || "Focus", description: f.description || null, startedAt: f.startedAt ? new Date(f.startedAt).getTime() : now() };
    if (f && !f.running && S.focus && !hasQueued("focus.start")) S.focus = null;
  }
  function hasQueued(type) { for (var i = 0; i < S.queue.length; i++) if (S.queue[i].type === type) return true; return false; }

  function act(action, message) {
    S.queue = L.enqueue(S.queue, action, now());
    save();
    toast(message);
    render();
    // Envoi immédiat si le réseau est là, puis relecture du serveur pour confirmer.
    flush(function (err) { if (!err) sync(); else render(); });
  }

  // ---------- Morceaux d'interface ----------
  function statusBar() {
    var d = S.device, b = d.battery == null ? 100 : d.battery;
    var fr = L.freshness(S.syncedAt, now());
    var net = d.wifi ? '<span class="dot-on"></span>' + fr : '<span class="dot-off"></span>hors ligne' + (fr === "à jour" ? "" : " · " + fr.replace("ce matin à ", "").replace("aujourd'hui à ", ""));
    if (S.queue.length) net += " · " + S.queue.length + " en attente";
    return '<div class="status"><div class="row"><div class="l">' + clock(now()) + '</div><div class="c">' + net + '</div><div class="r">' + b + ' %<span class="batt"><i style="width:' + b + '%"></i></span></div></div></div>';
  }

  function focusBanner() {
    if (!S.focus) return "";
    return '<div class="banner" data-go="running"><div class="t">' + I("timer", 18).replace('stroke="#000"', 'stroke="#fff"') + ' &nbsp;' + esc(S.focus.label) + (S.focus.description ? " · " + esc(S.focus.description) : "") + '</div><div class="r">' + L.timerLabel(now() - S.focus.startedAt) + ' &nbsp; <span class="stop">Ouvrir</span></div></div>';
  }

  function dock(active) {
    var apps = S.config.apps || [];
    function find(id) { for (var i = 0; i < apps.length; i++) if (apps[i].id === id) return apps[i]; return null; }
    var items = [
      { k: "session", ic: "timer", lb: S.focus ? "Chrono" : "Session", main: true, go: S.focus ? "running" : "session" },
      { k: "agenda", ic: "calendar", lb: "Agenda", go: "agenda" },
      { k: "devoirs", ic: "check", lb: "Devoirs", go: "devoirs" }
    ];
    if (find("koreader")) items.push({ k: "kor", ic: "book", lb: "Lire", app: "koreader" });
    if (find("ranki")) items.push({ k: "anki", ic: "cards", lb: "Anki", app: "ranki" });
    items.push({ k: "plus", ic: "grid", lb: "Plus", go: "plus" });
    var h = '<div class="dock"><div class="row">';
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      h += '<div class="d' + (it.main ? " main" : "") + '"' + (it.go ? ' data-go="' + it.go + '"' : ' data-app="' + it.app + '"') + '><span class="ic">' + I(it.ic, 32) + '</span><span class="lb">' + it.lb + "</span></div>";
    }
    return h + "</div></div>";
  }

  function backHead(title, right) {
    return '<div class="head-back"><div class="back" data-go="home">‹</div><div class="title-l">' + title + '</div><div class="act">' + (right || "") + "</div></div>";
  }

  function short(s, n) { s = String(s || ""); return s.length > n ? s.slice(0, n - 1).replace(/\s+\S*$/, "") + "…" : s; }
  function hwItem(h, compact) {
    var due = compact && h.overdue ? "en retard" : h.dueLabel;
    var rt = h.overdue ? '<div class="rt warn">' + esc(due) + "</div>" : '<div class="rt">' + esc(due) + "</div>";
    return '<div class="it" data-hw="' + esc(h.id) + '"><div class="ck"><span class="ckb"></span></div><div class="tx">' + esc(compact ? short(h.title, 20) : h.title) + '<span class="s">' + esc(h.subject) + (compact ? "" : (h.estimatedMinutes ? " · " + L.minutesLabel(h.estimatedMinutes) : "")) + "</span></div>" + rt + "</div>";
  }

  // ---------- Accueil ----------
  function homeView() {
    var d = view(), t = now();
    if (!d) return statusBar() + '<div class="page head"><div class="title-xl">Planning+</div><div class="sub">Première synchronisation… Active le wifi.</div></div>' + dock();
    var nn = L.nowNext(d.days, t);
    var wx = L.weatherLine(S.weather, new Date(t).getHours());
    var meta = [];
    if (d.week) meta.push("Semaine " + esc(d.week));
    if (d.streak) meta.push("série de " + d.streak + " j");
    if (wx) meta.push(wx);

    var h = statusBar() + '<div class="page"><div class="head"><div class="eyebrow">' + L.greeting(t) + '</div><div class="title-xl">' + longDate(t) + '</div><div class="sub">' + meta.join(" · ") + "</div></div>";
    h += focusBanner();

    // Maintenant / ensuite
    if (nn.current || nn.next) {
      h += '<div class="card" data-go="agenda"><div class="now">';
      if (nn.current) {
        h += '<div><div class="eyebrow">Maintenant · jusqu\'à ' + hLabel(nn.current.endMin) + '</div><div class="t">' + esc(nn.current.short || label(nn.current)) + '</div><div class="m">' + esc(nn.current.location || "") + '</div><div class="bar"><i style="width:' + Math.round(nn.progress * 100) + '%"></i></div></div>';
      } else {
        h += '<div><div class="eyebrow">Maintenant</div><div class="t">Temps libre</div><div class="m">' + (nn.next ? "jusqu'à " + hLabel(nn.next.startMin) : "") + "</div></div>";
      }
      if (nn.next) h += '<div class="next"><div class="eyebrow">Ensuite · ' + hLabel(nn.next.startMin) + '</div><div class="t">' + esc(nn.next.short || label(nn.next)) + '</div><div class="m">' + esc(nn.next.location || "") + "</div></div>";
      h += "</div></div>";
    }

    // DS + khôlle
    var ds = L.heroExam(d), kh = (d.kholles || [])[0];
    h += '<div class="cols"><div class="col" style="width:56%">';
    if (ds) {
      var dl = L.daysUntil(ds.start, t);
      var ev = ds.countdown ? ds.countdown.evenings : dl;
      h += '<div class="card ink hero" data-go="echeances" style="height:204px"><div class="eyebrow">Prochain DS · ' + esc(ds.subject) + '</div><div style="margin-top:4px"><span class="big">' + ev + '</span><span class="unit">' + (ev > 1 ? "soirs" : "soir") + '</span></div><div class="name">' + esc(ds.short) + '</div><div class="when muted">' + esc(ds.dayLabel) + " · " + esc(ds.time) + (dl > 0 ? " · J-" + dl : "") + "</div>";
      if (ds.gauge != null) h += '<div class="gl"><div class="muted">Préparation</div><div class="r">' + Math.round(ds.gauge * 100) + ' %</div></div><div class="bar" style="margin-top:4px"><i style="width:' + Math.round(ds.gauge * 100) + '%"></i></div>';
      h += "</div>";
    }
    h += '</div><div class="col">';
    if (kh) {
      var kdl = L.daysUntil(kh.start, t);
      h += '<div class="card kh" data-go="echeances" style="height:204px"><div class="eyebrow">Khôlle</div><div class="t">' + esc(kh.subject) + '</div><div class="m">' + esc(kh.teacher || "") + '</div><div class="when">' + (kdl === 0 ? kh.time : kdl === 1 ? "Demain" : esc(kh.dayLabel)) + '</div><div class="m">' + (kdl === 0 ? "aujourd'hui" : esc(kh.time)) + (kh.location ? " · " + esc(kh.location) : "") + "</div>" + (kh.questionsToReview ? '<span class="pill solid">' + plural(kh.questionsToReview, "question à revoir", "questions à revoir") + "</span>" : kh.prep ? '<span class="pill">Prépa ' + esc(kh.prep) + "</span>" : "") + "</div>";
    }
    h += "</div></div>";

    // Ce soir + à rendre
    var tn = d.tonight;
    h += '<div class="cols" style="margin-top:12px"><div class="col" style="width:50%">';
    h += '<div class="card line" style="height:206px"><div class="card-h"><div class="eyebrow">Ce soir</div><div class="r">' + (tn ? esc(tn.startLabel) + "–" + esc(tn.endLabel) : "") + '</div></div><div class="list">';
    if (tn && tn.stale) h += '<div class="muted" style="padding-top:6px">Session prévue. Le détail arrive à la prochaine synchro.</div>';
    else if (tn && tn.items && tn.items.length) {
      for (var i = 0; i < tn.items.length && i < 3; i++) {
        var it = tn.items[i];
        h += '<div class="it' + (it.done ? " done" : "") + '" data-item="' + esc(it.id) + '"><div class="ck"><span class="ckb sq' + (it.done ? " on" : "") + '">' + (it.done ? "✓" : "") + '</span></div><div class="tx">' + esc(short(it.label, 20)) + '<span class="s">' + esc(it.subject) + " · " + it.minutes + " min</span></div></div>";
      }
    } else h += '<div class="muted" style="padding-top:6px">Pas de session prévue.</div>';
    h += "</div></div></div>";
    var hw = (d.homework || []).slice(0, 3);
    h += '<div class="col"><div class="card line" style="height:206px"><div class="card-h"><div class="eyebrow">À rendre</div><div class="r" data-go="devoirs">' + (d.homeworkCounts ? d.homeworkCounts.open : hw.length) + ' ›</div></div><div class="list">';
    for (var j = 0; j < hw.length; j++) h += hwItem(hw[j], true);
    if (!hw.length) h += '<div class="muted" style="padding-top:6px">Rien à rendre.</div>';
    h += "</div></div></div></div>";

    return h + "</div>" + dock("home") + toastHtml();
  }
  function label(e) { return e.title || "Session"; }

  // ---------- Session libre ----------
  function sessionView() {
    var d = view(), p = S.pick;
    var bySub = {};
    var ws = (d && d.weekWork && d.weekWork.bySubject) || [];
    for (var i = 0; i < ws.length; i++) bySub[ws[i].name] = ws[i];
    var subs = subjects();
    var h = statusBar() + '<div class="page">' + backHead("Session libre") + '<div class="sec" style="margin-top:0">Matière</div><div class="subj">';
    for (var r = 0; r < subs.length; r += 4) {
      h += '<div class="r">';
      for (var c = r; c < r + 4; c++) {
        var s = subs[c];
        if (!s) { h += '<div class="s"></div>'; continue; }
        var w = bySub[s.name], m = w ? w.minutes : 0, g = w && w.goal ? Math.min(1, m / w.goal) : 0;
        h += '<div class="s"><div class="tile' + (p.subject === s.key ? " sel" : "") + '" data-subj="' + s.key + '"><div class="mono">' + (MONO[s.key] || s.name.slice(0, 2)) + "</div>" + (w && w.goal ? '<div class="mini"><i style="width:' + Math.round(g * 100) + '%"></i></div>' : "") + '<div class="nm">' + esc(s.name.replace("Mathématiques", "Maths").replace("Philosophie", "Philo")) + '</div><div class="wk">' + (m ? L.minutesLabel(m) + " cette sem." : "pas encore") + "</div></div></div>";
      }
      h += "</div>";
    }
    h += "</div>";
    var ng = (d && d.neglected) || [];
    if (ng.length && !p.subject) {
      var n0 = ng[0], key = null;
      for (var z = 0; z < subs.length; z++) if (subs[z].name === n0.name) key = subs[z].key;
      if (key) h += '<div class="card line" data-subj="' + key + '" style="margin-top:2px;margin-bottom:0"><div class="eyebrow">Suggestion</div><div style="font-size:16px;font-weight:700;margin-top:3px">' + esc(n0.name) + (n0.days ? " : rien depuis " + n0.days + " jours" : " : pas encore travaillé") + '</div><div class="muted" style="font-size:13px;margin-top:2px">Touche pour la choisir.</div></div>';
    }
    h += '<div class="sec">Quoi ? <span class="muted">facultatif</span></div><div class="chips">';
    for (var k = 0; k < WHAT.length; k++) h += '<span class="chip' + (p.what === WHAT[k] ? " sel" : "") + '" data-what="' + WHAT[k] + '">' + WHAT[k] + "</span>";
    var custom = p.what && WHAT.indexOf(p.what) < 0;
    h += '<span class="chip' + (custom ? " sel" : "") + '" data-kbd="1">' + (custom ? esc(short(p.what, 24)) : "＋ Écrire…") + "</span></div>";
    h += '<div class="sec">Comment</div><div class="seg"><div class="' + (p.mode === "chrono" ? "sel" : "") + '" data-mode="chrono">Lancer un chrono</div><div class="' + (p.mode === "done" ? "sel" : "") + '" data-mode="done">C\'est déjà fait</div></div>';
    if (p.mode === "done") {
      h += '<div class="chips" style="margin-top:10px">';
      for (var x = 0; x < DONE_MIN.length; x++) h += '<span class="chip' + (p.minutes === DONE_MIN[x] ? " sel" : "") + '" data-min="' + DONE_MIN[x] + '">' + L.minutesLabel(DONE_MIN[x]) + "</span>";
      h += "</div>";
    }
    var ok = !!p.subject;
    var lbl = !ok ? "Choisis une matière" : p.mode === "chrono" ? "Lancer · " + esc(subjectName(p.subject)) : "Ajouter " + L.minutesLabel(p.minutes) + " · " + esc(subjectName(p.subject));
    h += '</div><div class="bottom"><div class="cta' + (ok ? "" : " off") + '" data-start="1">' + lbl + "</div></div>";
    if (S.prompt) h += '<div class="sheet"><div class="eyebrow">Précision · facultatif</div><input id="pp-input" class="field" maxlength="60" placeholder="ex. chapitre 4, arrêt Blanco…"><div class="cols" style="margin-top:12px"><div class="col"><div class="cta-2" data-prompt-cancel="1">Annuler</div></div><div class="col"><div class="cta" data-prompt-ok="1" style="padding:14px 0;font-size:16px">OK</div></div></div></div>';
    return h + toastHtml();
  }

  function runningView() {
    var f = S.focus;
    if (!f) return homeView();
    var ms = now() - f.startedAt, min = Math.floor(ms / 60000);
    var frac = (min % 60) / 60, R = 138, C = 2 * Math.PI * R;
    var ring = '<svg width="300" height="300" viewBox="0 0 300 300"><circle cx="150" cy="150" r="' + R + '" fill="none" stroke="#e5e5ea" stroke-width="14"/><circle cx="150" cy="150" r="' + R + '" fill="none" stroke="#000" stroke-width="14" stroke-linecap="round" stroke-dasharray="' + (C * frac).toFixed(1) + " " + C.toFixed(1) + '" transform="rotate(-90 150 150)"/></svg>';
    var big = min < 60 ? String(min) : Math.floor(min / 60) + ":" + L.pad(min % 60);
    var d = view(), goal = "";
    var ws = (d && d.weekWork && d.weekWork.bySubject) || [];
    for (var i = 0; i < ws.length; i++) if (ws[i].name === f.label && ws[i].goal) goal = '<div class="goal">Semaine : ' + L.minutesLabel(ws[i].minutes + min) + " / " + L.minutesLabel(ws[i].goal) + "</div>";
    var h = statusBar() + '<div class="page">' + backHead("", "") + '<div class="run" style="padding-top:20px"><div class="subject">' + esc(f.label) + '</div><div class="what">' + esc(f.description || "Session libre") + '</div><div class="ring">' + ring + '<div class="in"><div class="v">' + big + '</div><div class="u">' + (min < 60 ? "minutes" : "heures") + '</div></div></div><div class="since">Commencée à ' + clock(f.startedAt) + " · s'affiche à la minute</div>" + goal + "</div></div>";
    h += '<div class="bottom"><div class="cta" data-stop="1">Terminer · ' + L.minutesLabel(min) + '</div><div style="height:10px"></div><div class="cta-2" data-cancel="1">Annuler sans compter</div></div>';
    return h + toastHtml();
  }

  // ---------- Agenda (3 jours) ----------
  function agendaView() {
    var d = view(), t = now();
    var days = (d && d.days) || [];
    var start = L.dayKey(t), list = [];
    for (var i = 0; i < days.length && list.length < 3; i++) if (days[i].date >= start) list.push(days[i]);
    var H0 = 8, H1 = 23, PX = 560 / (H1 - H0), colW = 536 / 3;
    var h = statusBar() + '<div class="page">' + backHead("Agenda") + '<div class="agenda"><div class="ag-h">';
    for (var c = 0; c < list.length; c++) h += '<div class="' + (c === 0 ? "today" : "") + '">' + esc(list[c].label) + ' <span class="muted">' + esc(c === 0 ? "" : "") + "</span></div>";
    h += '</div><div class="ag-b">';
    for (var hr = H0; hr <= H1; hr += 2) h += '<div class="ag-hr" style="top:' + ((hr - H0) * PX) + 'px"><span>' + hr + "h</span></div>";
    for (var k = 0; k < list.length; k++) {
      h += '<div class="ag-col" style="left:' + (34 + k * colW) + "px;width:" + colW + 'px">';
      var evs = list[k].events || [];
      for (var e = 0; e < evs.length; e++) {
        var ev = evs[e], top = (ev.startMin / 60 - H0) * PX, ht = (ev.endMin - ev.startMin) / 60 * PX - 3;
        h += '<div class="ev' + (ev.kind === "kholle" ? " kh" : "") + '" style="top:' + top.toFixed(0) + "px;height:" + ht.toFixed(0) + 'px"><b>' + esc(ev.short) + "</b>" + (ht > 34 ? esc(ev.startLabel) + (ev.location ? " · " + esc(ev.location) : "") : "") + "</div>";
      }
      var ss = list[k].sessions || [];
      for (var s = 0; s < ss.length; s++) {
        var se = ss[s], st = Math.max(se.startMin / 60, H0), en = Math.min(se.endMin / 60, H1);
        if (en <= st) continue;
        h += '<div class="ev ses" style="top:' + ((st - H0) * PX).toFixed(0) + "px;height:" + ((en - st) * PX - 3).toFixed(0) + 'px"><b>Session ' + esc(se.kind === "maison" ? "maison" : se.kind === "bibliotheque" ? "biblio" : "étude") + "</b>" + esc(se.startLabel) + "–" + esc(se.endLabel) + "</div>";
      }
      if (k === 0) {
        var dn = new Date(t), m = dn.getHours() + dn.getMinutes() / 60;
        if (m >= H0 && m <= H1) h += '<div class="ag-now" style="left:0;right:0;top:' + ((m - H0) * PX).toFixed(0) + 'px"></div>';
      }
      h += "</div>";
    }
    h += "</div></div></div>";
    return h + dock("agenda") + toastHtml();
  }

  // ---------- Devoirs ----------
  function devoirsView() {
    var d = view();
    var hw = (d && d.homework) || [];
    var groups = [["En retard", []], ["Cette semaine", []], ["Plus tard", []]];
    for (var i = 0; i < hw.length; i++) {
      var x = hw[i], dl = L.daysUntil(x.due, now());
      (x.overdue ? groups[0][1] : dl <= 7 ? groups[1][1] : groups[2][1]).push(x);
    }
    var c = d && d.homeworkCounts;
    var h = statusBar() + '<div class="page">' + backHead("Devoirs", c ? plural(c.open, "à faire", "à faire") : "");
    for (var g = 0; g < groups.length; g++) {
      if (!groups[g][1].length) continue;
      h += '<div class="sec">' + groups[g][0] + '</div><div class="card line"><div class="list">';
      for (var j = 0; j < groups[g][1].length; j++) h += hwItem(groups[g][1][j], false);
      h += "</div></div>";
    }
    if (!hw.length) h += '<div class="card"><div class="t">Tout est rendu.</div></div>';
    h += '<div class="muted" style="font-size:12px;margin-top:4px">Touche le rond pour cocher : c\'est aussi coché dans Google Tasks.</div>';
    return h + "</div>" + dock("devoirs") + toastHtml();
  }

  // ---------- Échéances ----------
  function echeancesView() {
    var d = view(), t = now();
    var h = statusBar() + '<div class="page">' + backHead("Échéances") + '<div class="sec" style="margin-top:0">DS</div><div class="card line">';
    var ds = (d && d.ds) || [];
    for (var i = 0; i < ds.length && i < 3; i++) {
      var x = ds[i], ev = x.countdown ? x.countdown.evenings : L.daysUntil(x.start, t);
      h += '<div class="ex"><div class="n"><b>' + ev + "</b><span>" + (ev > 1 ? "soirs" : "soir") + '</span></div><div><div class="t">' + esc(x.short) + '</div><div class="m">' + esc(x.dayLabel) + " · " + esc(x.time) + " · " + esc(x.countdownText) + '</div></div><div class="g">' + (x.gauge != null ? Math.round(x.gauge * 100) + ' %<div class="bar"><i style="width:' + Math.round(x.gauge * 100) + '%"></i></div>' : '<span class="muted">—</span>') + "</div></div>";
    }
    h += '</div><div class="sec">Khôlles</div><div class="card line">';
    var kh = (d && d.kholles) || [];
    for (var k = 0; k < kh.length && k < 2; k++) {
      var y = kh[k], dl = L.daysUntil(y.start, t);
      h += '<div class="ex"><div class="n"><b>' + (dl === 0 ? "Auj." : "J-" + dl) + '</b></div><div><div class="t">' + esc(y.subject) + " · " + esc(y.teacher || "") + '</div><div class="m">' + esc(y.dayLabel) + " · " + esc(y.time) + (y.location ? " · " + esc(y.location) : "") + '</div></div><div class="g">' + (y.questionsToReview ? '<span class="tag inv">' + y.questionsToReview + " À REVOIR</span>" : "") + "</div></div>";
    }
    h += "</div>";
    if (d && d.cb) h += '<div class="card ink" style="margin-top:4px"><div class="eyebrow">Concours blanc</div><div class="title-l" style="color:#fff;margin-top:4px">' + esc(d.cb.name) + '</div><div class="muted" style="margin-top:2px">' + plural(d.cb.exams, "épreuve", "épreuves") + " · " + esc(d.cb.countdownText) + "</div></div>";
    return h + "</div>" + dock("echeances") + toastHtml();
  }

  // ---------- Plus ----------
  function plusView() {
    var apps = S.config.apps || [];
    var h = statusBar() + '<div class="page">' + backHead("Plus") + '<div class="card" style="padding:18px 8px"><div class="apps">';
    for (var i = 0; i < apps.length; i++) h += '<div data-app="' + apps[i].id + '"><span class="app-ic' + (i === 0 ? " ink" : "") + '">' + I(apps[i].icon, 40) + '</span><span class="app-lb">' + esc(apps[i].name) + '</span><span class="app-sb">' + esc(apps[i].sub || "") + "</span></div>";
    h += '</div></div><div class="sec">Planning+</div><div class="card line rows">';
    h += '<div class="rw" data-sync="1"><div>Synchroniser maintenant</div><div class="v">' + L.freshness(S.syncedAt, now()) + " ›</div></div>";
    h += '<div class="rw"><div>Actions en attente</div><div class="v">' + (S.queue.length ? S.queue.length + " · envoyées au retour du wifi" : "aucune") + "</div></div>";
    h += '<div class="rw" data-go="echeances"><div>DS, khôlles et concours blanc</div><div class="v">›</div></div>';
    h += '</div><div class="sec">Kindle</div><div class="card line rows">';
    function sw(key, txt) { return '<div class="rw" data-pref="' + key + '"><div>' + txt + '</div><div class="v"><span class="sw' + (S.prefs[key] ? " on" : "") + '"><i></i></span></div></div>'; }
    h += sw("sleepScreen", "Écran de veille Planning+");
    h += sw("openOnWake", "Ouvrir au réveil");
    h += sw("autostart", "Ouvrir au démarrage");
    h += '<div class="rw" data-refresh="1"><div>Nettoyer l\'écran (flash)</div><div class="v">›</div></div>';
    h += '<div class="rw" data-exit="1"><div>Revenir à l\'accueil Kindle</div><div class="v">›</div></div>';
    h += "</div></div>";
    return h + dock("plus") + toastHtml();
  }

  // ---------- Écran de veille ----------
  function sleepView() {
    var d = view(), t = now();
    if (!d) return '<div class="sleep"><div class="date">Planning+</div></div>';
    var mode = L.sleepMode(t);
    var off = mode === "soir" && new Date(t).getHours() >= 5 ? 1 : 0;
    var dayTs = new Date(new Date(t).getFullYear(), new Date(t).getMonth(), new Date(t).getDate() + off).getTime();
    var day = L.dayFor(d.days, t, off);
    var wx = S.weather;
    var wxl = off && wx && wx.tomorrow ? Math.round(wx.tomorrow.min) + "° → " + Math.round(wx.tomorrow.max) + "° · " + L.weatherLabel(wx.tomorrow.code) : L.weatherLine(wx, new Date(t).getHours());

    var h = '<div class="sleep"><div class="kicker">' + (off ? "Demain" : "Aujourd'hui") + '</div><div class="date">' + longDate(dayTs) + "</div>" + (wxl ? '<div class="wx">' + esc(wxl) + "</div>" : "");

    if (S.focus) {
      h += '<div class="sl-hero"><div class="n">' + Math.floor((t - S.focus.startedAt) / 60000) + '</div><div><div class="l1">Session en cours</div><div class="l2">' + esc(S.focus.label) + '</div><div class="l3">min depuis ' + clock(S.focus.startedAt) + " · touche pour reprendre</div></div></div>";
    } else {
      var ds = L.heroExam(d);
      if (ds) {
        var ev = ds.countdown ? ds.countdown.evenings : L.daysUntil(ds.start, t);
        h += '<div class="sl-hero"><div class="n">' + ev + '</div><div><div class="l1">' + (ev > 1 ? "soirs" : "soir") + ' avant</div><div class="l2">' + esc(ds.short) + '</div><div class="l3">' + esc(ds.dayLabel) + " · " + esc(ds.time) + (ds.gauge != null ? " · prépa " + Math.round(ds.gauge * 100) + " %" : "") + "</div></div></div>";
      }
    }

    // Programme du jour (ou de demain)
    var m = off ? -1 : new Date(t).getHours() * 60 + new Date(t).getMinutes();
    var items = day ? (day.events || []).concat(day.sessions || []) : [];
    items.sort(function (a, b) { return a.startMin - b.startMin; });
    var shown = 0;
    h += '<div class="tl">';
    for (var i = 0; i < items.length && shown < 5; i++) {
      var e = items[i];
      if (e.endMin <= m) continue;
      var isSes = !e.short;
      h += '<div class="it' + (e.kind === "kholle" ? " kh" : "") + (isSes ? " ses" : "") + '"><div class="h">' + esc(e.startLabel) + '</div><div class="x">' + (isSes ? "Session " + (e.kind === "maison" ? "maison" : "d'étude") : esc(e.short)) + "<span>" + (e.location ? esc(e.location) : isSes ? "jusqu'à " + esc(e.endLabel) : "") + "</span></div></div>";
      shown++;
    }
    if (!shown) h += '<div class="it"><div class="x">' + (off ? "Rien de prévu demain." : "Plus rien aujourd'hui.") + "</div></div>";
    h += "</div>";

    // Trois indicateurs
    var c = d.homeworkCounts || { open: 0, overdue: 0 };
    var kh = (d.kholles || [])[0], kdl = kh ? L.daysUntil(kh.start, t) : null;
    var ww = d.weekWork;
    h += '<div class="sl-mini"><div><div class="b"><div class="k">À rendre</div><div class="v">' + c.open + '</div><div class="s">' + (c.overdue ? c.overdue + " en retard" : "à jour") + "</div></div></div>";
    h += '<div><div class="b"><div class="k">Khôlle</div><div class="v">' + (kh ? (kdl === 0 ? kh.time : kdl === 1 ? "Demain" : "J-" + kdl) : "—") + '</div><div class="s">' + (kh ? esc(kh.subject) : "aucune") + "</div></div></div>";
    h += '<div><div class="b"><div class="k">Semaine</div><div class="v">' + (ww ? L.minutesLabel(ww.realMinutes).replace(" ", "") : "—") + '</div><div class="s">' + (ww ? "sur " + L.minutesLabel(ww.plannedMinutes) + " prévues" : "") + "</div></div></div></div>";

    // Bas d'écran : ce soir (journée) ou à préparer pour demain (soir), puis un post-it.
    var low = [];
    if (!off && d.tonight && d.tonight.items && d.tonight.items.length) {
      h += '<div class="sl-sec">Ce soir · ' + esc(d.tonight.startLabel) + "–" + esc(d.tonight.endLabel) + "</div>";
      low = d.tonight.items.slice(0, 3).map(function (it) { return (it.done ? "✓ " : "") + it.label + " · " + it.subject; });
    } else if (off) {
      var tom = (d.homework || []).filter(function (x) { return L.daysUntil(x.due, t) <= 1; });
      h += '<div class="sl-sec">' + (tom.length ? "Pour demain" : "Pense à") + "</div>";
      low = tom.length ? tom.slice(0, 3).map(function (x) { return x.title + " · " + x.subject + (x.overdue ? " · en retard" : ""); }) : [];
    }
    var note = (d.notes || [])[0];
    if (!low.length && note) { if (!off) h += '<div class="sl-sec">Post-it</div>'; low = [note.content]; }
    else if (note && low.length < 3) low.push("Post-it : " + note.content);
    low = low.slice(0, shown >= 5 ? 2 : 3);
    h += '<div class="sl-low">';
    for (var q = 0; q < low.length; q++) h += "<div>" + esc(low[q]) + "</div>";
    h += "</div>";

    h += '<div class="sl-foot"><div>Planning+ · mis à jour ' + L.freshness(S.syncedAt, t).replace("à jour", "à " + clock(t)) + '</div><div class="r">Réveille la Kindle pour ouvrir</div></div></div>';
    return h;
  }

  function toastHtml() { return S.toast ? '<div class="toast">' + esc(S.toast) + "</div>" : ""; }
  var toastTimer = null;
  function toast(msg) {
    S.toast = msg;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { S.toast = null; render(); }, 2500);
  }

  // ---------- Rendu et interactions ----------
  var VIEWS = { home: homeView, session: sessionView, running: runningView, agenda: agendaView, devoirs: devoirsView, echeances: echeancesView, plus: plusView, sleep: sleepView };

  function render() {
    var el = document.getElementById("app");
    el.innerHTML = '<div class="view">' + (VIEWS[S.view] || homeView)() + "</div>";
  }

  function go(v) {
    S.view = v;
    if (v === "session") S.pick = { subject: null, what: null, mode: "chrono", minutes: 30 };
    render();
  }

  function attr(el, name) {
    while (el && el !== document) {
      if (el.getAttribute && el.getAttribute(name) != null) return { el: el, v: el.getAttribute(name) };
      el = el.parentNode;
    }
    return null;
  }

  function onTap(ev) {
    var t = ev.target, a;
    if (S.view === "sleep") return go("home");
    if ((a = attr(t, "data-hw"))) return act({ type: "homework.done", id: a.v }, "Devoir coché ✓");
    if ((a = attr(t, "data-item"))) return act({ type: "item.toggle", id: a.v }, "Session mise à jour");
    if ((a = attr(t, "data-subj"))) { S.pick.subject = a.v; return render(); }
    if ((a = attr(t, "data-what"))) { S.pick.what = S.pick.what === a.v ? null : a.v; return render(); }
    if ((a = attr(t, "data-mode"))) { S.pick.mode = a.v; return render(); }
    if ((a = attr(t, "data-min"))) { S.pick.minutes = Number(a.v); return render(); }
    if ((a = attr(t, "data-kbd"))) { S.prompt = true; render(); var inp = document.getElementById("pp-input"); if (inp) inp.focus(); return B.call("keyboard.show", {}); }
    if ((a = attr(t, "data-prompt-ok"))) { var v = document.getElementById("pp-input").value.replace(/^\s+|\s+$/g, ""); S.prompt = false; if (v) S.pick.what = v; B.call("keyboard.hide", {}); return render(); }
    if ((a = attr(t, "data-prompt-cancel"))) { S.prompt = false; B.call("keyboard.hide", {}); return render(); }
    if ((a = attr(t, "data-start"))) return startSession();
    if ((a = attr(t, "data-stop"))) return stopSession(false);
    if ((a = attr(t, "data-cancel"))) return stopSession(true);
    if ((a = attr(t, "data-app"))) { toast("Ouverture…"); render(); return B.call("app.launch", { id: a.v }); }
    if ((a = attr(t, "data-sync"))) { toast("Synchronisation…"); render(); return sync(function (e) { toast(e ? "Hors ligne : réessaie plus tard" : "À jour ✓"); render(); }); }
    if ((a = attr(t, "data-refresh"))) return B.call("screen.refresh", {});
    if ((a = attr(t, "data-pref"))) {
      S.prefs[a.v] = !S.prefs[a.v];
      B.call("store.set", { key: "prefs", value: S.prefs });
      if (a.v === "autostart") B.call("autostart.set", { on: S.prefs.autostart });
      return render();
    }
    if ((a = attr(t, "data-exit"))) return B.call("app.exit", {});
    if ((a = attr(t, "data-go"))) return go(a.v);
  }

  function startSession() {
    var p = S.pick;
    if (!p.subject) return;
    var name = subjectName(p.subject);
    if (p.mode === "done") {
      act({ type: "focus.log", subject: p.subject, minutes: p.minutes, description: p.what }, L.minutesLabel(p.minutes) + " de " + name + " ajoutées");
      return go("home");
    }
    S.focus = { subject: p.subject, label: name, description: p.what, startedAt: now() };
    act({ type: "focus.start", subject: p.subject, description: p.what }, "Chrono lancé · " + name);
    go("running");
  }

  function stopSession(cancel) {
    var f = S.focus;
    if (!f) return go("home");
    var min = Math.floor((now() - f.startedAt) / 60000);
    S.focus = null;
    if (cancel) {
      // Annuler : si le départ n'est pas encore parti, on l'enlève ; sinon on arrête (le serveur compte).
      var kept = S.queue.filter(function (a) { return a.type !== "focus.start"; });
      if (kept.length !== S.queue.length) { S.queue = kept; save(); toast("Session annulée"); }
      else act({ type: "focus.stop" }, "Session arrêtée");
    } else {
      act({ type: "focus.stop" }, L.minutesLabel(min) + " de " + f.label + " ajoutées");
    }
    go("home");
  }

  // ---------- Événements Kindle ----------
  B.on("wake", function () { if (S.view === "sleep") S.view = "home"; render(); if (now() - (S.syncedAt || 0) > 60000) sync(); });
  B.on("sleep", function () {
    // Le natif demande l'écran de veille : on le dessine, puis on prévient qu'il est prêt.
    S.view = "sleep";
    render();
    setTimeout(function () { B.call("sleep.ready", {}); }, 300);
  });
  B.on("network", function (up) { S.device.wifi = !!up; if (up) sync(); else render(); });

  function tick() {
    // Rafraîchissement à la minute : suffisant pour l'e-ink, économe en batterie.
    if (S.view !== "sleep" && !S.toast && !S.prompt) render();
    if (S.device.wifi && now() - (S.syncedAt || 0) > SYNC_EVERY) sync();
  }

  function scale() {
    var app = document.getElementById("app");
    if (root.PP_EMBED) {
      // Intégré dans une page (aperçu en ligne) : on met à l'échelle le cadre, pas la page.
      app.style.zoom = app.parentNode.clientWidth / 618;
      app.style.height = "824px";
      return;
    }
    var w = root.innerWidth || 618, z = w / 618;
    document.body.style.zoom = z;
    document.getElementById("app").style.height = Math.round((root.innerHeight || 824) / z) + "px";
  }

  root.PPApp = {
    start: function () {
      scale();
      document.getElementById("app").onclick = onTap;
      B.call("config", {}, function (e, cfg) { if (cfg) S.config = cfg; });
      B.call("device.status", {}, function (e, st) { if (st) S.device = st; });
      B.call("store.get", { key: "queue" }, function (e, q) { S.queue = q || []; });
      B.call("store.get", { key: "focus" }, function (e, f) { S.focus = f || null; });
      B.call("store.get", { key: "prefs" }, function (e, pr) { if (pr) for (var k in pr) S.prefs[k] = pr[k]; });
      B.call("store.get", { key: "cache" }, function (e, c) {
        if (c) { S.data = c.widget; S.weather = c.weather; S.syncedAt = c.syncedAt; }
        var p = root.PPMock && root.PPMock.params;
        if (p && p.view) S.view = p.view;
        if (p && p.pick) { S.pick.subject = p.pick; S.pick.what = p.what || null; S.pick.mode = p.mode || "chrono"; }
        render();
        if (!(p && p.offline)) sync(function () { if (p && p.view) { S.view = p.view; render(); } });
      });
      setInterval(tick, 60000);
    },
    state: S, render: render, go: go, scale: scale,
    /** Aperçus : se placer à un moment donné, avec ou sans réseau / chrono. */
    demo: function (o) {
      var p = root.PPMock && root.PPMock.params;
      if (p) { p.now = o.now; BOOT = Date.now(); }
      S.focus = o.focus ? { subject: "droit", label: "Droit", description: "Fiche", startedAt: now() - o.focus * 60000 } : null;
      S.device.wifi = !o.offline;
      if (o.offline) { S.syncedAt = now() - 9.6 * 3600000; } else { S.syncedAt = now(); }
      S.prompt = false;
      S.pick = { subject: o.pick || null, what: o.what || null, mode: o.mode || "chrono", minutes: 30 };
      S.view = o.view || "home";
      render();
    }
  };
})(this);
