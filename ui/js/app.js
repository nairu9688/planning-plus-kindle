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
    note: null,
    ag: { mode: "3", offset: 0 },
    prefs: { sleepScreen: true, openOnWake: true, autostart: false, theme: "google", orientation: "landscape" }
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
      B.call("http", { method: "GET", path: "/api/v1/widget?days=7" }, function (e, res) {
        if (!e && res && res.status === 200) {
          S.data = res.json;
          S.sent = [];
          S.syncedAt = now();
          adoptServerFocus();
        }
        var c = S.config;
        B.call("http", { method: "GET", url: L.openMeteoUrl(c.lat || 48.80, c.lon || 2.13) }, function (we, wr) {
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
    return '<div class="it" data-hw="' + esc(h.id) + '"><div class="ck"><span class="ckb"></span></div><div class="tx">' + esc(compact ? short(h.title, 18) : h.title) + (compact ? "" : '<span class="s">' + esc(h.subject) + (h.estimatedMinutes ? " · " + L.minutesLabel(h.estimatedMinutes) : "") + "</span>") + "</div>" + rt + "</div>";
  }

  // ---------- Planning en blocs (accueil, agenda, veille) ----------
  var SHORT_NAMES = [[/^Maths.*/, "Maths"], [/^Mathématiques/, "Maths"], [/^Philosophie/, "Philo"], [/^Lettres.*/, "Lettres"], [/^Anglais.*/, "Anglais"], [/^Espagnol.*/, "Espagnol"], [/^Economie|^Économie/, "Éco"], [/^Management.*/, "Mgmt"], [/^Khôlle /, "Kh. "]];
  function tiny(name) {
    var n = String(name || "");
    for (var i = 0; i < SHORT_NAMES.length; i++) if (SHORT_NAMES[i][0].test(n)) n = n.replace(SHORT_NAMES[i][0], SHORT_NAMES[i][1]);
    return n;
  }
  function blockKind(e) { return e.kind === "kholle" ? " kh" : e.kind === "ds" ? " dsb" : !e.short ? " ses" : ""; }
  function sesName(e) { return e.kind === "maison" ? "Maison" : e.kind === "bibliotheque" ? "Biblio" : "Étude"; }
  function dayHead(day, idx, size) {
    if (size === "sm") return idx === 0 && day.label === "Aujourd'hui" ? "Auj." : idx <= 1 && day.label === "Demain" ? "Demain" : day.short;
    return day.label;
  }
  function badgesHtml(b) {
    if (!b) return "";
    var h = "";
    if (b.homework) h += '<span class="bdg">' + b.homework + "</span>";
    if (b.ds) h += '<span class="bdg-ds">DS</span>';
    return h;
  }

  /**
   * Planning en colonnes. o = { w, h, size: "sm" | "md" | "lg", nowLine, badges, range }
   * Les blocs sont placés en absolu : rien de plus fiable sur un vieux WebKit.
   */
  function schedule(list, o) {
    var t = now(), size = o.size, gw = size === "sm" ? 24 : 30, hh = size === "sm" ? 22 : size === "md" ? 30 : 34;
    var r = o.range || L.hourRange(list), bodyH = o.h - hh, px = bodyH / (r.h1 - r.h0), colW = (o.w - gw) / Math.max(1, list.length);
    var h = '<div class="sch sch-' + size + '" style="width:' + o.w + "px;height:" + o.h + 'px">';
    for (var c = 0; c < list.length; c++) {
      var day = list[c], b = o.badges && o.badges[day.date];
      h += '<div class="sch-dh' + (day.date === L.dayKey(t) ? " today" : "") + '" style="left:' + (gw + c * colW).toFixed(0) + "px;width:" + colW.toFixed(0) + "px;height:" + hh + 'px">' + esc(dayHead(day, c, size)) + badgesHtml(b) + "</div>";
    }
    var step = size === "sm" ? 4 : 2;
    for (var hr = r.h0; hr <= r.h1; hr += (hr === r.h0 && r.h0 % 2 ? 1 : step)) {
      h += '<div class="sch-hr" style="top:' + (hh + (hr - r.h0) * px).toFixed(0) + 'px;left:' + gw + 'px"><span>' + hr + "h</span></div>";
    }
    for (var k = 0; k < list.length; k++) {
      var items = (list[k].events || []).concat(list[k].sessions || []);
      for (var e = 0; e < items.length; e++) {
        var ev = items[e], st = Math.max(ev.startMin / 60, r.h0), en = Math.min(ev.endMin / 60, r.h1);
        if (en <= st) continue;
        var top = hh + (st - r.h0) * px, ht = (en - st) * px - 2, name = ev.short ? ev.short : "Session " + sesName(ev).toLowerCase();
        var txt = size === "sm" ? (ht < 11 ? "" : esc(tiny(ev.short || sesName(ev)))) : "<b>" + esc(size === "md" ? tiny(name) : name) + "</b>" + (ht > (size === "lg" ? 40 : 34) ? '<span class="tm">' + esc(ev.startLabel) + (ev.location && size === "lg" ? " · " + esc(ev.location) : "") + "</span>" : "");
        h += '<div class="sch-ev' + blockKind(ev) + '" style="left:' + (gw + k * colW + 2).toFixed(0) + "px;width:" + (colW - 4).toFixed(0) + "px;top:" + top.toFixed(0) + "px;height:" + Math.max(ht, 9).toFixed(0) + 'px">' + txt + "</div>";
      }
    }
    if (o.nowLine && list.length && list[0].date === L.dayKey(t)) {
      var dn = new Date(t), m = dn.getHours() + dn.getMinutes() / 60;
      if (m >= r.h0 && m <= r.h1) h += '<div class="sch-now" style="left:' + gw + "px;width:" + colW.toFixed(0) + "px;top:" + (hh + (m - r.h0) * px).toFixed(0) + 'px"></div>';
    }
    return h + "</div>";
  }

  /** Semaine à l'horizontale : une ligne par jour, les heures de gauche à droite. */
  function weekRows(list, o) {
    var t = now(), lw = 84, r = o.range || L.hourRange(list), rowH = Math.floor((o.h - 20) / Math.max(1, list.length));
    var px = (o.w - lw) / (r.h1 - r.h0);
    var h = '<div class="wk" style="width:' + o.w + "px;height:" + o.h + 'px">';
    for (var hr = r.h0; hr <= r.h1; hr += 2) h += '<div class="wk-hr" style="left:' + (lw + (hr - r.h0) * px).toFixed(0) + 'px"><span>' + hr + "h</span></div>";
    for (var i = 0; i < list.length; i++) {
      var day = list[i], y = 20 + i * rowH, b = o.badges && o.badges[day.date];
      h += '<div class="wk-row' + (day.date === L.dayKey(t) ? " today" : "") + '" data-agoff="' + i + '" style="top:' + y + "px;height:" + rowH + 'px"><div class="wk-d"><b>' + esc(day.short) + "</b>" + badgesHtml(b) + "</div></div>";
      var items = (day.events || []).concat(day.sessions || []);
      for (var e = 0; e < items.length; e++) {
        var ev = items[e], st = Math.max(ev.startMin / 60, r.h0), en = Math.min(ev.endMin / 60, r.h1);
        if (en <= st) continue;
        var wpx = (en - st) * px - 2;
        h += '<div class="wk-ev' + blockKind(ev) + '" style="left:' + (lw + (st - r.h0) * px).toFixed(0) + "px;width:" + wpx.toFixed(0) + "px;top:" + (y + 8) + "px;height:" + (rowH - 16) + 'px">' + (wpx > 26 ? esc(tiny(ev.short || sesName(ev))) : "") + "</div>";
      }
    }
    if (list.length && list[0].date === L.dayKey(t)) {
      var dn = new Date(t), m = dn.getHours() + dn.getMinutes() / 60;
      if (m >= r.h0 && m <= r.h1) h += '<div class="wk-now" style="left:' + (lw + (m - r.h0) * px).toFixed(0) + "px;top:20px;height:" + rowH + 'px"></div>';
    }
    return h + "</div>";
  }

  // ---------- Post-its ----------
  var NOTE_TONE = { yellow: "t1", blue: "t2", green: "t3", pink: "t4", purple: "t2", orange: "t1" };
  function postit(n, i, h) {
    return '<div class="pi ' + (NOTE_TONE[n.color] || "t1") + (i % 2 ? " tilt-r" : " tilt-l") + '" data-note="' + esc(n.id) + '" style="height:' + h + 'px">' + (n.pinned ? '<span class="pin"></span>' : "") + esc(short(n.content, 54)) + "</div>";
  }

  // ---------- Accueil ----------
  function homeView() {
    if (S.land) return homeLand();
    var d = view(), t = now();
    if (!d) return statusBar() + '<div class="page head"><div class="title-xl">Planning+</div><div class="sub">Première synchronisation… Active le wifi.</div></div>' + dock();
    var nn = L.nowNext(d.days, t);
    var wx = L.weatherLine(S.weather, new Date(t).getHours());
    var meta = [];
    if (d.week) meta.push("Semaine " + esc(d.week));
    if (d.streak) meta.push("série de " + d.streak + " j");
    if (wx) meta.push(wx);

    var h = statusBar() + '<div class="page"><div class="head head-home"><div class="eyebrow">' + L.greeting(t) + '</div><div class="title-home">' + longDate(t) + '</div><div class="sub">' + meta.join(" · ") + "</div></div>";

    // 1. Maintenant · ensuite · ce soir (le chrono prend la place de « maintenant »)
    h += '<div class="trio">';
    if (S.focus) {
      h += '<div class="c ink" data-go="running"><div class="eyebrow">Chrono · ' + esc(S.focus.label) + '</div><div class="t">' + L.timerLabel(t - S.focus.startedAt) + '</div><div class="m">' + esc(S.focus.description || "Session libre") + "</div></div>";
    } else if (nn.current) {
      h += '<div class="c" data-go="agenda"><div class="eyebrow">Maintenant</div><div class="t">' + esc(tiny(nn.current.short || "Session")) + '</div><div class="m">→ ' + hLabel(nn.current.endMin) + (nn.current.location ? " · " + esc(nn.current.location) : "") + '</div><div class="bar thin"><i style="width:' + Math.round(nn.progress * 100) + '%"></i></div></div>';
    } else {
      h += '<div class="c" data-go="agenda"><div class="eyebrow">Maintenant</div><div class="t">Libre</div><div class="m">' + (nn.next ? "jusqu'à " + hLabel(nn.next.startMin) : "rien de prévu") + "</div></div>";
    }
    h += '<div class="c" data-go="agenda"><div class="eyebrow">Ensuite' + (nn.next ? " · " + hLabel(nn.next.startMin) : "") + '</div><div class="t">' + (nn.next ? esc(tiny(nn.next.short || "Session " + sesName(nn.next).toLowerCase())) : "—") + '</div><div class="m">' + (nn.next && nn.next.location ? esc(nn.next.location) : "&nbsp;") + "</div></div>";
    var tn = d.tonight;
    if (tn) {
      var items = tn.items || [], done = 0, subs = [];
      for (var i = 0; i < items.length; i++) { if (items[i].done) done++; if (subs.indexOf(tiny(items[i].subject)) < 0) subs.push(tiny(items[i].subject)); }
      h += '<div class="c" data-go="soir"><div class="eyebrow">Ce soir · ' + esc(tn.startLabel) + '</div><div class="t">' + (subs.length ? esc(subs.slice(0, 2).join(" · ")) : tn.mode === "maison" ? "Maison" : "Étude") + '</div><div class="m">' + (items.length ? done + "/" + items.length + " fait" + (done > 1 ? "s" : "") + " ›" : "jusqu'à " + esc(tn.endLabel)) + "</div></div>";
    } else h += '<div class="c"><div class="eyebrow">Ce soir</div><div class="t">Libre</div><div class="m">pas de session</div></div>';
    h += "</div>";

    // 2. Échéances en une ligne : DS + khôlle
    var ds = L.heroExam(d), kh = (d.kholles || [])[0];
    h += '<div class="duo">';
    if (ds) {
      var ev = ds.countdown ? ds.countdown.evenings : L.daysUntil(ds.start, t);
      h += '<div class="c ink" data-go="echeances"><div class="n">' + ev + '<small>' + (ev > 1 ? "soirs" : "soir") + '</small></div><div class="x"><div class="eyebrow">DS · ' + esc(ds.dayLabel) + '</div><div class="t">' + esc(ds.short) + "</div>" + (ds.gauge != null ? '<div class="bar thin"><i style="width:' + Math.round(ds.gauge * 100) + '%"></i></div>' : "") + "</div></div>";
    }
    if (kh) {
      if (ds) h += '<div class="duo-gap"></div>';
      var kdl = L.daysUntil(kh.start, t);
      h += '<div class="c" data-go="echeances"><div class="n' + (kdl === 0 ? " n-time" : "") + '">' + (kdl === 0 ? esc(kh.time) : "J-" + kdl) + '</div><div class="x"><div class="eyebrow">Khôlle · ' + (kdl === 0 ? "aujourd'hui" : kdl === 1 ? "demain" : esc(kh.dayLabel)) + '</div><div class="t">' + esc(tiny(kh.subject)) + (kh.teacher ? " · " + esc(kh.teacher) : "") + "</div>" + (kh.questionsToReview ? '<div class="m"><b>' + plural(kh.questionsToReview, "question", "questions") + "</b> à revoir</div>" : kh.location ? '<div class="m">' + esc(kh.location) + "</div>" : "") + "</div></div>";
    }
    h += "</div>";

    // 3. Mini planning 3 jours
    var nd = S.big ? 2 : 3, pd = L.pageDays(d.days, t, 0, nd);
    h += '<div class="card mini-sch" data-go="agenda"><div class="card-h"><div class="eyebrow">' + nd + ' jours</div><div class="r">Agenda ›</div></div>' + schedule(pd.days, { w: 546, h: 196, size: "sm", nowLine: true, badges: L.dayBadges(d) }) + "</div>";

    // 4. Post-its + à rendre
    var notes = d.notes || [], hw = (d.homework || []).slice(0, 3);
    h += '<div class="cols"><div class="col" style="width:46%"><div class="pis">';
    if (notes.length) {
      for (var n = 0; n < notes.length && n < 2; n++) h += postit(notes[n], n, 66);
      if (notes.length > 2) h += '<div class="pi-more">+ ' + (notes.length - 2) + " post-it" + (notes.length > 3 ? "s" : "") + "</div>";
    } else h += '<div class="pi t1 tilt-l" style="height:66px">Aucun post-it. Ajoute-les depuis Planning+.</div>';
    h += '</div></div><div class="col"><div class="card line due"><div class="card-h"><div class="eyebrow">À rendre</div><div class="r" data-go="devoirs">' + (d.homeworkCounts ? d.homeworkCounts.open : hw.length) + ' ›</div></div><div class="list">';
    for (var j = 0; j < hw.length; j++) h += hwItem(hw[j], true);
    if (!hw.length) h += '<div class="muted" style="padding-top:6px">Rien à rendre.</div>';
    h += "</div></div></div></div>";

    return h + "</div>" + dock("home") + toastHtml();
  }
  function label(e) { return e.title || "Session"; }

  // ---------- Ce soir ----------
  function soirView() {
    var d = view(), tn = d && d.tonight;
    var h = statusBar() + '<div class="page">' + backHead("Ce soir", tn ? esc(tn.startLabel) + "–" + esc(tn.endLabel) : "");
    if (!tn) return h + '<div class="card"><div class="t">Pas de session ce soir.</div></div></div>' + dock() + toastHtml();
    var maison = tn.mode === "maison";
    h += '<div class="sec" style="margin-top:0">Où</div><div class="seg"><div class="' + (maison ? "" : "sel") + '" data-smode="' + esc(tn.id) + '">Étude</div><div class="' + (maison ? "sel" : "") + '" data-smode="' + esc(tn.id) + '">Maison</div></div>';
    h += '<div class="sec">Au programme</div><div class="card line"><div class="list big">';
    var first = null, items = tn.items || [];
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (!it.done && !first) first = it;
      h += '<div class="it' + (it.done ? " done" : "") + '" data-item="' + esc(it.id) + '"><div class="ck"><span class="ckb sq' + (it.done ? " on" : "") + '">' + (it.done ? "✓" : "") + '</span></div><div class="tx">' + esc(it.label) + '<span class="s">' + esc(it.subject) + '</span></div><div class="rt">' + it.minutes + " min</div></div>";
    }
    if (!items.length) h += '<div class="muted">Rien de planifié : lance une session libre.</div>';
    h += "</div></div>";
    if (tn.plannedMinutes) h += '<div class="muted" style="font-size:13px">' + L.minutesLabel(tn.plannedMinutes) + " prévues sur " + L.minutesLabel(tn.slotMinutes || tn.plannedMinutes) + " de créneau.</div>";
    h += "</div>";
    if (first) {
      var key = subjectKey(first.subject);
      h += '<div class="bottom" style="bottom:136px"><div class="cta" data-startitem="' + esc(key || "") + '" data-label="' + esc(first.label) + '">Commencer · ' + esc(short(first.label, 24)) + "</div></div>";
    }
    return h + dock() + toastHtml();
  }
  function subjectKey(name) { var s = subjects(); for (var i = 0; i < s.length; i++) if (s[i].name === name) return s[i].key; return null; }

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

  // ---------- Agenda : 3 jours avec flèches, ou 7 jours à l'horizontale ----------
  function agendaView() {
    var d = view(), t = now(), ag = S.ag;
    var badges = d ? L.dayBadges(d) : {};
    var seg = '<div class="seg seg-sm"><div class="' + (ag.mode === "3" ? "sel" : "") + '" data-agmode="3">3 j</div><div class="' + (ag.mode === "7" ? "sel" : "") + '" data-agmode="7">7 j</div></div>';
    var h = statusBar() + '<div class="page">' + backHead("Agenda", seg);
    if (!d) return h + "</div>" + dock("agenda");
    if (ag.mode === "7") {
      var wk = L.pageDays(d.days, t, 0, 7);
      h += '<div class="ag-nav"><div class="lbl">' + esc(wk.days.length ? wk.days[0].short + " – " + wk.days[wk.days.length - 1].short : "") + '</div><div class="muted hint">Touche un jour pour l\'ouvrir</div></div>';
      h += weekRows(wk.days, { w: S.land ? 764 : 570, h: S.land ? 370 : 540, badges: badges });
    } else {
      var pd = L.pageDays(d.days, t, ag.offset, 3);
      ag.offset = pd.offset;
      var first = pd.days[0], last = pd.days[pd.days.length - 1];
      h += '<div class="ag-nav"><div class="arrow' + (pd.hasPrev ? "" : " off") + '" data-agstep="-1">‹</div><div class="lbl">' + esc(first ? first.short + " – " + last.short : "") + '</div><div class="arrow' + (pd.hasNext ? "" : " off") + '" data-agstep="1">›</div></div>';
      h += schedule(pd.days, { w: S.land ? 764 : 570, h: S.land ? 370 : 540, size: "md", nowLine: true, badges: badges });
    }
    h += '<div class="ag-legend"><span class="lg kh"></span>Khôlle <span class="lg dsb"></span>DS <span class="lg ses"></span>Session <span class="bdg">2</span>Devoirs à rendre</div>';
    return h + "</div>" + dock("agenda") + toastHtml();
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
  function echeancesLand() {
    var d = view(), t = now();
    var ds = (d && d.ds) || [], kh = (d && d.kholles) || [];
    var h = statusBar() + '<div class="page">' + backHead("Échéances") + '<div class="ls-2col"><div class="ls-c">';
    h += '<div class="sec" style="margin-top:0">DS</div><div class="card line">';
    for (var i = 0; i < ds.length && i < 3; i++) {
      var x = ds[i], ev = x.countdown ? x.countdown.evenings : L.daysUntil(x.start, t);
      h += '<div class="ex"><div class="n"><b>' + ev + "</b><span>" + (ev > 1 ? "soirs" : "soir") + '</span></div><div><div class="t">' + esc(x.short) + '</div><div class="m">' + esc(x.dayLabel) + " · " + esc(x.time) + '</div></div><div class="g">' + (x.gauge != null ? Math.round(x.gauge * 100) + ' %<div class="bar"><i style="width:' + Math.round(x.gauge * 100) + '%"></i></div>' : '<span class="muted">—</span>') + "</div></div>";
    }
    h += '</div></div><div class="ls-c"><div class="sec" style="margin-top:0">Khôlles</div><div class="card line">';
    for (var k = 0; k < kh.length && k < 2; k++) {
      var y = kh[k], dl = L.daysUntil(y.start, t);
      h += '<div class="ex"><div class="n"><b>' + (dl === 0 ? "Auj." : "J-" + dl) + '</b></div><div><div class="t">' + esc(y.subject) + " · " + esc(y.teacher || "") + '</div><div class="m">' + esc(y.dayLabel) + " · " + esc(y.time) + '</div></div><div class="g">' + (y.questionsToReview ? '<span class="tag inv">' + y.questionsToReview + " À REVOIR</span>" : "") + "</div></div>";
    }
    h += "</div>";
    if (d && d.cb) h += '<div class="card ink" style="margin-top:10px"><div class="eyebrow">Concours blanc</div><div class="title-l" style="color:#fff;margin-top:2px;font-size:22px">' + esc(d.cb.name) + '</div><div class="muted" style="margin-top:2px">' + plural(d.cb.exams, "épreuve", "épreuves") + " · " + esc(d.cb.countdownText) + "</div></div>";
    return h + "</div></div></div>" + dock("echeances") + toastHtml();
  }

  function echeancesView() {
    if (S.land) return echeancesLand();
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
    if (S.land) return plusLand();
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
    h += '<div class="rw" data-orient="1"><div>Affichage paysage</div><div class="v"><span class="sw' + (S.land ? " on" : "") + '"><i></i></span></div></div>';
    h += '<div class="rw" data-refresh="1"><div>Nettoyer l\'écran (flash)</div><div class="v">›</div></div>';
    h += '<div class="rw" data-exit="1"><div>Revenir à l\'accueil Kindle</div><div class="v">›</div></div>';
    h += "</div></div>";
    return h + dock("plus") + toastHtml();
  }

  // ---------- Écran de veille ----------
  function sleepView() {
    var d = view(), t = now();
    if (!d) return '<div class="sleep"><div class="date">Planning+</div></div>';
    var off = L.sleepMode(t) === "soir" && new Date(t).getHours() >= 5 ? 1 : 0;
    if (S.land) return sleepLand(d, t, off);
    var dt = new Date(t), dayTs = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate() + off).getTime();
    var wx = S.weather, temp = "", wxl = "";
    if (wx) {
      if (off && wx.tomorrow) { temp = wx.tomorrow.max + "°"; wxl = wx.tomorrow.min + "° au matin · " + L.weatherLabel(wx.tomorrow.code); }
      else if (wx.current) { temp = Math.round(wx.current.temperature) + "°"; wxl = L.weatherLine(wx, dt.getHours()).replace(/^[^·]*· /, ""); }
    }

    // En-tête : date à gauche, météo à droite
    var h = '<div class="sleep"><div class="sl-top"><div><div class="kicker">' + (off ? "Demain" : "Aujourd'hui") + '</div><div class="date">' + longDate(dayTs) + "</div></div>" + (temp ? '<div class="sl-wx"><b>' + temp + "</b><span>" + esc(wxl) + "</span></div>" : "") + "</div>";

    // Bandeau fin : chrono en cours, sinon prochain DS
    if (S.focus) {
      h += '<div class="sl-band"><div><b>Session en cours · ' + esc(S.focus.label) + '</b> depuis ' + clock(S.focus.startedAt) + '</div><div class="r">' + L.timerLabel(t - S.focus.startedAt) + "</div></div>";
    } else {
      var ds = L.heroExam(d);
      if (ds) {
        var ev = ds.countdown ? ds.countdown.evenings : L.daysUntil(ds.start, t);
        h += '<div class="sl-band"><div><b>' + esc(ds.short) + "</b> dans " + plural(ev, "soir", "soirs") + " · " + esc(ds.dayLabel) + ", " + esc(ds.time) + '</div><div class="r">' + (ds.gauge != null ? "prépa " + Math.round(ds.gauge * 100) + " %" : "") + "</div></div>";
      }
    }

    // Planning 3 jours, le cœur de l'écran
    var pd = L.pageDays(d.days, t, off, 3);
    h += '<div class="sl-sch">' + schedule(pd.days, { w: 558, h: 404, size: "lg", nowLine: !off, badges: L.dayBadges(d), range: L.hourRange(pd.days) }) + "</div>";

    // Bas : à rendre + post-its
    var c = d.homeworkCounts || { open: 0, overdue: 0 };
    var soon = (d.homework || []).slice(0, 2);
    h += '<div class="sl-bottom"><div class="due-tile"><div class="k">À rendre</div><div class="v">' + c.open + (c.overdue ? '<small>' + c.overdue + " en retard</small>" : "") + "</div>";
    for (var i = 0; i < soon.length; i++) h += '<div class="s">' + esc(short(soon[i].title, 22)) + "</div>";
    h += "</div>";
    var notes = d.notes || [];
    for (var n = 0; n < notes.length && n < 2; n++) h += "<div>" + postit(notes[n], n, 112) + "</div>";
    h += "</div>";

    h += '<div class="sl-foot"><div>Planning+ · mis à jour ' + L.freshness(S.syncedAt, t).replace("à jour", "à " + clock(t)) + '</div><div class="r">Réveille la Kindle pour ouvrir</div></div></div>';
    return h;
  }

  /** Post-it agrandi : lu en grand, rangé seulement sur demande. */
  function noteSheet() {
    if (!S.note || !S.data) return "";
    var notes = S.data.notes || [], n = null;
    for (var i = 0; i < notes.length; i++) if (notes[i].id === S.note) n = notes[i];
    if (!n) { S.note = null; return ""; }
    return '<div class="note-veil" data-note-close="1"></div><div class="note-big"><div class="pi pi-big">' + (n.pinned ? '<span class="pin"></span>' : "") + esc(n.content) + '</div><div class="cols" style="margin-top:18px"><div class="col"><div class="cta-2" data-note-close="1">Fermer</div></div><div class="col"><div class="cta" data-note-done="' + esc(n.id) + '">Ranger</div></div></div></div>';
  }

  function toastHtml() { return S.toast ? '<div class="toast">' + esc(S.toast) + "</div>" : ""; }
  var toastTimer = null;
  function toast(msg) {
    S.toast = msg;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { S.toast = null; render(); }, 2500);
  }

  // ---------- Rendu et interactions ----------
  // ---------- Paysage : mises en page 824 × 618 (cadre tourné dans l'écran portrait) ----------
  // Le haut (barre d'état) est dans le flux ; le reste est positionné à partir de y = 30.
  function homeLand() {
    var d = view(), t = now();
    if (!d) return statusBar() + '<div class="page head"><div class="title-xl">Planning+</div><div class="sub">Première synchronisation… Active le wifi.</div></div>' + dock();
    var nn = L.nowNext(d.days, t), wx = L.weatherLine(S.weather, new Date(t).getHours());
    var meta = [];
    if (d.week) meta.push("Semaine " + esc(d.week));
    if (d.streak) meta.push("série de " + d.streak + " j");
    if (wx) meta.push(wx);

    var h = statusBar() + '<div class="ls">';
    h += '<div class="ls-head"><div class="eyebrow">' + L.greeting(t) + '</div><div class="ls-title">' + longDate(t) + '</div><div class="sub" style="font-size:14px;margin-top:2px">' + meta.join(" · ") + "</div></div>";

    // Bandeau : maintenant · ensuite · ce soir
    h += '<div class="trio ls-trio">';
    if (S.focus) h += '<div class="c ink" data-go="running"><div class="eyebrow">Chrono · ' + esc(S.focus.label) + '</div><div class="t">' + L.timerLabel(t - S.focus.startedAt) + '</div><div class="m">' + esc(S.focus.description || "Session libre") + "</div></div>";
    else if (nn.current) h += '<div class="c" data-go="agenda"><div class="eyebrow">Maintenant</div><div class="t">' + esc(tiny(nn.current.short || "Session")) + '</div><div class="m">→ ' + hLabel(nn.current.endMin) + (nn.current.location ? " · " + esc(nn.current.location) : "") + "</div></div>";
    else h += '<div class="c" data-go="agenda"><div class="eyebrow">Maintenant</div><div class="t">Libre</div><div class="m">' + (nn.next ? "jusqu'à " + hLabel(nn.next.startMin) : "rien de prévu") + "</div></div>";
    h += '<div class="c" data-go="agenda"><div class="eyebrow">Ensuite' + (nn.next ? " · " + hLabel(nn.next.startMin) : "") + '</div><div class="t">' + (nn.next ? esc(tiny(nn.next.short || "Session " + sesName(nn.next).toLowerCase())) : "—") + '</div><div class="m">' + (nn.next && nn.next.location ? esc(nn.next.location) : "&nbsp;") + "</div></div>";
    var tn = d.tonight;
    if (tn) {
      var items = tn.items || [], done = 0;
      for (var i = 0; i < items.length; i++) if (items[i].done) done++;
      h += '<div class="c" data-go="soir"><div class="eyebrow">Ce soir · ' + esc(tn.startLabel) + '</div><div class="t">' + (tn.mode === "maison" ? "Maison" : "Étude") + '</div><div class="m">' + (items.length ? done + "/" + items.length + " fait ›" : "jusqu'à " + esc(tn.endLabel)) + "</div></div>";
    } else h += '<div class="c"><div class="eyebrow">Ce soir</div><div class="t">Libre</div><div class="m">pas de session</div></div>';
    h += "</div>";

    // Colonne gauche : DS, khôlle, à rendre
    var ds = L.heroExam(d), kh = (d.kholles || [])[0], hw = (d.homework || []).slice(0, 2);
    if (ds) {
      var ev = ds.countdown ? ds.countdown.evenings : L.daysUntil(ds.start, t);
      h += '<div class="card ls-card ink" data-go="echeances" style="left:24px;top:166px;width:372px;height:70px">' +
        '<div class="ls-num">' + ev + "<small>" + (ev > 1 ? " soirs" : " soir") + '</small></div>' +
        '<div class="ls-txt"><div class="eyebrow">DS · ' + esc(ds.dayLabel) + '</div><div class="t">' + esc(ds.short) + "</div>" +
        (ds.gauge != null ? '<div class="bar thin"><i style="width:' + Math.round(ds.gauge * 100) + '%"></i></div>' : "") + "</div></div>";
    }
    if (kh) {
      var kdl = L.daysUntil(kh.start, t);
      h += '<div class="card ls-card" data-go="echeances" style="left:24px;top:248px;width:372px;height:70px">' +
        '<div class="ls-num">' + (kdl === 0 ? esc(kh.time) : "J-" + kdl) + '</div>' +
        '<div class="ls-txt"><div class="eyebrow">Khôlle · ' + (kdl === 0 ? "aujourd'hui" : kdl === 1 ? "demain" : esc(kh.dayLabel)) + '</div><div class="t">' + esc(tiny(kh.subject)) + (kh.teacher ? " · " + esc(kh.teacher) : "") + "</div>" +
        (kh.questionsToReview ? '<div class="m"><b>' + plural(kh.questionsToReview, "question", "questions") + "</b> à revoir</div>" : kh.location ? '<div class="m">' + esc(kh.location) + "</div>" : "") + "</div></div>";
    }
    h += '<div class="card line ls-card" style="left:24px;top:330px;width:372px;height:148px"><div class="card-h"><div class="eyebrow">À rendre</div><div class="r" data-go="devoirs">' + (d.homeworkCounts ? d.homeworkCounts.open : hw.length) + ' ›</div></div><div class="list">';
    for (var j = 0; j < hw.length; j++) h += hwItem(hw[j], true);
    if (!hw.length) h += '<div class="muted">Rien à rendre.</div>';
    h += "</div></div>";

    // Colonne droite : planning 3 jours, post-its
    var pd = L.pageDays(d.days, t, 0, 3);
    h += '<div class="card line ls-card mini-sch" data-go="agenda" style="left:412px;top:166px;width:388px;height:226px"><div class="card-h"><div class="eyebrow">3 jours</div><div class="r">Agenda ›</div></div>' +
      schedule(pd.days, { w: 364, h: 184, size: "sm", nowLine: true, badges: L.dayBadges(d), range: { h0: 8, h1: 20 } }) + "</div>";
    var notes = d.notes || [];
    if (notes.length) {
      h += '<div style="position:absolute;left:412px;top:406px;width:186px">' + postit(notes[0], 0, 80) + "</div>";
      if (notes.length > 1) h += '<div style="position:absolute;left:614px;top:406px;width:186px">' + postit(notes[1], 1, 80) + "</div>";
    } else h += '<div style="position:absolute;left:412px;top:406px;width:388px"><div class="pi t1" style="height:80px">Aucun post-it. Ajoute-les depuis Planning+.</div></div>';

    return h + "</div>" + dock("home") + toastHtml();
  }

  function sleepLand(d, t, off) {
    var dt = new Date(t), dayTs = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate() + off).getTime();
    var wx = S.weather, temp = "", wxl = "";
    if (wx) {
      if (off && wx.tomorrow) { temp = wx.tomorrow.max + "°"; wxl = wx.tomorrow.min + "° au matin · " + L.weatherLabel(wx.tomorrow.code); }
      else if (wx.current) { temp = Math.round(wx.current.temperature) + "°"; wxl = L.weatherLine(wx, dt.getHours()).replace(/^[^·]*· /, ""); }
    }
    var h = '<div class="sleep ls-sleep">';
    h += '<div class="ls-kick">' + (off ? "Demain" : "Aujourd'hui") + '</div><div class="ls-date">' + longDate(dayTs) + "</div>";
    if (temp) h += '<div class="ls-wx"><b>' + temp + "</b> " + esc(wxl) + "</div>";
    var pd = L.pageDays(d.days, t, off, 3);
    h += '<div class="ls-sch">' + schedule(pd.days, { w: 520, h: 430, size: "lg", nowLine: !off, badges: L.dayBadges(d), range: L.hourRange(pd.days) }) + "</div>";

    // Colonne droite : une seule boîte, les blocs s'empilent (pas de positions absolues par bloc)
    h += '<div class="ls-col">';
    if (S.focus) {
      h += '<div class="ls-band"><div class="l1">Session en cours</div><div class="l2">' + esc(S.focus.label) + '</div><div class="l3">' + L.timerLabel(t - S.focus.startedAt) + " · depuis " + clock(S.focus.startedAt) + "</div></div>";
    } else {
      var ds = L.heroExam(d);
      if (ds) {
        var ev = ds.countdown ? ds.countdown.evenings : L.daysUntil(ds.start, t);
        h += '<div class="ls-band"><div class="l1">' + (ev > 1 ? "soirs" : "soir") + ' avant</div><div class="ls-bn">' + ev + '</div><div class="l2">' + esc(ds.short) + '</div><div class="l3">' + esc(ds.dayLabel) + " · " + esc(ds.time) + (ds.gauge != null ? " · prépa " + Math.round(ds.gauge * 100) + " %" : "") + "</div></div>";
      }
    }
    var c = d.homeworkCounts || { open: 0, overdue: 0 }, soon = (d.homework || []).slice(0, 2);
    h += '<div class="due-tile ls-due"><div class="k">À rendre</div><div class="v">' + c.open + (c.overdue ? "<small>" + c.overdue + " en retard</small>" : "") + "</div>";
    for (var i = 0; i < soon.length; i++) h += '<div class="s">' + esc(short(soon[i].title, 24)) + "</div>";
    h += "</div>";
    var notes = d.notes || [];
    if (notes.length) h += postit(notes[0], 0, 96);
    if (notes.length > 1) h += postit(notes[1], 1, 96);
    h += "</div>";
    h += '<div class="ls-foot"><div>Planning+ · mis à jour à ' + clock(t) + '</div><div class="r">Réveille la Kindle pour ouvrir</div></div>';
    return h + "</div>";
  }

  function plusLand() {
    var apps = S.config.apps || [];
    var h = statusBar() + '<div class="page">' + backHead("Plus") + '<div class="ls-2col"><div class="ls-c">';
    h += '<div class="card" style="padding:12px 8px"><div class="apps">';
    for (var i = 0; i < apps.length; i++) h += '<div data-app="' + apps[i].id + '"><span class="app-ic' + (i === 0 ? " ink" : "") + '">' + I(apps[i].icon, 34) + '</span><span class="app-lb">' + esc(apps[i].name) + "</span></div>";
    h += '</div></div><div class="sec">Planning+</div><div class="card line rows">';
    h += '<div class="rw" data-sync="1"><div>Synchroniser</div><div class="v">' + L.freshness(S.syncedAt, now()) + " ›</div></div>";
    h += '<div class="rw"><div>En attente</div><div class="v">' + (S.queue.length ? S.queue.length : "aucune") + "</div></div>";
    h += '<div class="rw" data-go="echeances"><div>DS et khôlles</div><div class="v">›</div></div>';
    h += '</div></div><div class="ls-c">';
    function sw(key, txt) { return '<div class="rw" data-pref="' + key + '"><div>' + txt + '</div><div class="v"><span class="sw' + (S.prefs[key] ? " on" : "") + '"><i></i></span></div></div>'; }
    h += '<div class="sec" style="margin-top:0">Kindle</div><div class="card line rows">';
    h += sw("sleepScreen", "Écran de veille");
    h += sw("openOnWake", "Ouvrir au réveil");
    h += sw("autostart", "Ouvrir au démarrage");
    h += '<div class="rw" data-orient="1"><div>Affichage paysage</div><div class="v"><span class="sw on"><i></i></span></div></div>';
    h += '<div class="rw" data-refresh="1"><div>Nettoyer l\'écran</div><div class="v">›</div></div>';
    h += '<div class="rw" data-exit="1"><div>Accueil Kindle</div><div class="v">›</div></div>';
    h += "</div></div></div></div>";
    return h + dock("plus") + toastHtml();
  }

  var VIEWS = { home: homeView, session: sessionView, running: runningView, agenda: agendaView, soir: soirView, devoirs: devoirsView, echeances: echeancesView, plus: plusView, sleep: sleepView };

  function render() {
    var el = document.getElementById("app");
    el.innerHTML = '<div class="view theme-' + esc(S.prefs.theme || "google") + '">' + (VIEWS[S.view] || homeView)() + (S.view !== "sleep" ? noteSheet() : "") + "</div>";
  }

  function go(v) {
    S.view = v;
    if (v === "session") S.pick = { subject: null, what: null, mode: "chrono", minutes: 30 };
    if (v === "agenda") S.ag.offset = 0;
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
    if ((a = attr(t, "data-note-close"))) { S.note = null; return render(); }
    if ((a = attr(t, "data-note-done"))) { S.note = null; return act({ type: "note.done", id: a.v }, "Post-it rangé"); }
    if ((a = attr(t, "data-note"))) { S.note = a.v; return render(); }
    if ((a = attr(t, "data-agmode"))) { S.ag.mode = a.v; return render(); }
    if ((a = attr(t, "data-agstep"))) { S.ag.offset += Number(a.v); return render(); }
    if ((a = attr(t, "data-agoff"))) { S.ag.mode = "3"; S.ag.offset = Number(a.v); return render(); }
    if ((a = attr(t, "data-smode"))) {
      if (S.data && S.data.tonight) S.data.tonight.mode = S.data.tonight.mode === "maison" ? "etude" : "maison";
      return act({ type: "session.mode", id: a.v }, S.data && S.data.tonight && S.data.tonight.mode === "maison" ? "Ce soir : à la maison" : "Ce soir : en étude");
    }
    if ((a = attr(t, "data-startitem"))) {
      if (!a.v) return go("session");
      S.pick = { subject: a.v, what: a.el.getAttribute("data-label"), mode: "chrono", minutes: 30 };
      return startSession();
    }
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
    if ((a = attr(t, "data-orient"))) {
      S.prefs.orientation = S.prefs.orientation === "landscape" ? "portrait" : "landscape";
      B.call("store.set", { key: "prefs", value: S.prefs });
      scale();
      return render();
    }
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
  /** Relit cache, chrono, file et préférences écrits par l'écran principal. */
  function reload(done) {
    var left = 4;
    function one() { if (--left === 0) { scale(); if (done) done(); } }
    B.call("store.get", { key: "cache" }, function (e, c) { if (c) { S.data = c.widget; S.weather = c.weather; S.syncedAt = c.syncedAt; } one(); });
    B.call("store.get", { key: "focus" }, function (e, f) { S.focus = f || null; one(); });
    B.call("store.get", { key: "queue" }, function (e, q) { S.queue = q || []; one(); });
    B.call("store.get", { key: "prefs" }, function (e, pr) { if (pr) for (var k in pr) S.prefs[k] = pr[k]; one(); });
  }

  B.on("sleep", function () {
    // Page hors écran : relire les dernières données, dessiner la veille, puis la faire capturer.
    reload(function () {
      S.view = "sleep";
      render();
      setTimeout(function () { B.call("sleep.ready", {}); }, 400);
    });
  });
  B.on("network", function (up) { S.device.wifi = !!up; if (up) sync(); else render(); });

  function tick() {
    // Rafraîchissement à la minute : suffisant pour l'e-ink, économe en batterie.
    if (S.view !== "sleep" && !S.toast && !S.prompt) render();
    if (S.device.wifi && now() - (S.syncedAt || 0) > SYNC_EVERY) sync();
  }

  function scale() {
    var app = document.getElementById("app");
    var land = S.prefs.orientation === "landscape";
    S.land = land;
    var p = root.PPMock && root.PPMock.params;
    var VW = root.innerWidth || 600, VH = root.innerHeight || 800;
    if (root.PP_EMBED) { VW = app.parentNode.clientWidth || 600; VH = VW * 800 / 600; }
    if (root.PP_SLEEP_ONLY) { VW = 600; VH = 800; }
    S.big = VW <= 700 || !!(p && p.big);
    document.body.className = (S.big ? "big " : "") + (land ? "land" : "");
    if (land) {
      // Paysage : le cadre 824 × 618 est tourné de -90° dans l'écran portrait. Rien n'est perdu.
      var k = Math.min(VW / 618, VH / 824);
      document.body.style.zoom = "";
      // Le corps prend la taille de l'écran : sinon il prend la hauteur du cadre (618) et coupe le paysage.
      document.body.style.width = VW + "px";
      document.body.style.height = VH + "px";
      app.style.width = "824px";
      app.style.height = "618px";
      // Préfixes -webkit- : le WebKit de la Kindle (5.18) ignore la version sans préfixe.
      var tf = "translate(0px," + (824 * k).toFixed(2) + "px) rotate(-90deg) scale(" + k.toFixed(4) + ")";
      app.style.webkitTransformOrigin = "0 0";
      app.style.transformOrigin = "0 0";
      app.style.webkitTransform = tf;
      app.style.transform = tf;
      return;
    }
    app.style.transform = "";
    app.style.transformOrigin = "";
    app.style.webkitTransform = "";
    app.style.webkitTransformOrigin = "";
    document.body.style.width = "";
    document.body.style.height = "";
    app.style.width = "618px";
    if (root.PP_EMBED) { app.style.zoom = VW / 618; app.style.height = "824px"; return; }
    if (root.PP_SLEEP_ONLY) { document.body.style.zoom = 600 / 618; app.style.height = "824px"; return; }
    var z = VW / 618;
    document.body.style.zoom = z;
    app.style.height = Math.round(VH / z) + "px";
  }

  root.PPApp = {
    start: function () {
      var p0 = root.PPMock && root.PPMock.params;
      if (p0 && p0.orient) S.prefs.orientation = p0.orient;
      scale();
      if (root.PP_SLEEP_ONLY) {
        // Fenêtre hors écran du natif : uniquement l'écran de veille, sans réseau ni minuterie.
        S.view = "sleep";
        B.call("device.status", {}, function (e, st) { if (st) S.device = st; });
        reload(render);
        return;
      }
      document.getElementById("app").onclick = onTap;
      B.call("config", {}, function (e, cfg) { if (cfg) S.config = cfg; });
      B.call("device.status", {}, function (e, st) { if (st) S.device = st; });
      B.call("store.get", { key: "queue" }, function (e, q) { S.queue = q || []; });
      B.call("store.get", { key: "focus" }, function (e, f) { S.focus = f || null; });
      B.call("store.get", { key: "prefs" }, function (e, pr) { if (pr) for (var k in pr) S.prefs[k] = pr[k]; scale(); render(); });
      B.call("store.get", { key: "cache" }, function (e, c) {
        if (c) { S.data = c.widget; S.weather = c.weather; S.syncedAt = c.syncedAt; }
        var p = root.PPMock && root.PPMock.params;
        if (p && p.view) S.view = p.view;
        if (p && p.ag) S.ag.mode = p.ag;
        if (p && p.theme) S.prefs.theme = p.theme;
        if (p && p.note) S.note = p.note;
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
      S.ag = { mode: o.ag || "3", offset: 0 };
      if (o.theme) S.prefs.theme = o.theme;
      render();
    },
    setTheme: function (name) { S.prefs.theme = name; B.call("store.set", { key: "prefs", value: S.prefs }); render();
    }
  };
})(this);
