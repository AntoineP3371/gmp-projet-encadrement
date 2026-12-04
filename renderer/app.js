/* Store, helpers, tab navigation. Views register into PE.views. */
(function () {
  'use strict';
  window.PE = window.PE || {};
  const PE = window.PE;
  PE.views = {};

  /* ---------------- utilities ---------------- */
  const PALETTE = ['#2563eb', '#dc2626', '#16a34a', '#d97706', '#7c3aed', '#0891b2',
    '#db2777', '#65a30d', '#ea580c', '#4f46e5', '#0d9488', '#9333ea'];

  const dayFmt = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const timeFmt = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' });
  const shortFmt = new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' });
  const dowFmt = new Intl.DateTimeFormat('fr-FR', { weekday: 'short' });

  PE.util = {
    uid() { return 's-' + Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4); },
    esc(s) {
      return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => (
        { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
      ));
    },
    color(i) { return PALETTE[i % PALETTE.length]; },
    fmtDay(d) { return dayFmt.format(d instanceof Date ? d : new Date(d)); },
    fmtTime(d) { return timeFmt.format(d instanceof Date ? d : new Date(d)); },
    fmtShort(d) { return shortFmt.format(d instanceof Date ? d : new Date(d)); },
    fmtDow(d) { return dowFmt.format(d instanceof Date ? d : new Date(d)); },
    isoWeek(d) {
      const t = new Date(d instanceof Date ? d.getTime() : +new Date(d));
      t.setHours(0, 0, 0, 0);
      t.setDate(t.getDate() + 3 - ((t.getDay() + 6) % 7)); // jeudi de la semaine ISO
      // la semaine 1 est celle qui contient le 4 janvier (norme ISO 8601)
      const jan4 = new Date(t.getFullYear(), 0, 4);
      return 1 + Math.round(((t - jan4) / 86400000 - 3 + ((jan4.getDay() + 6) % 7)) / 7);
    },
    fmtDated(d) { return PE.util.fmtDow(d) + ' ' + PE.util.fmtShort(d) + ' · S' + PE.util.isoWeek(d); },
    fmtRange(a, b) { return PE.util.fmtTime(a) + '–' + PE.util.fmtTime(b); },
    hours(a, b) { return (+new Date(b) - +new Date(a)) / 3600000; },
    monthKey(d) {
      d = d instanceof Date ? d : new Date(d);
      return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
    },
    monthLabel(mk) {
      const [y, m] = mk.split('-').map(Number);
      return new Intl.DateTimeFormat('fr-FR', { month: 'short', year: 'numeric' })
        .format(new Date(y, m - 1, 1));
    },
    dayKey(d) {
      d = d instanceof Date ? d : new Date(d);
      return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    }
  };

  /* ---------------- state ---------------- */
  function defaultRange() {
    const now = new Date();
    const from = new Date(now.getFullYear(), now.getMonth(), 1);
    const to = new Date(now.getFullYear(), now.getMonth() + 9, 0);
    return { from: PE.util.dayKey(from), to: PE.util.dayKey(to) };
  }

  PE.DEFAULT_STATE = function () {
    return {
      version: 1,
      range: defaultRange(),
      sources: [],
      scheduling: {
        options: {
          targetPerSession: 1,
          minPerSession: 1,
          sessionHours: 4,
          sessionMaxH: 12,
          prefWeight: 1,
          respectMaxHours: false,
          allDayBusy: true
        },
        teachers: {},         // sourceId -> { preferred: [{from,to}], maxHours: number|null, indispo: [] }
        teams: {},            // projectSourceId -> { teacherSourceId: {on,w} }  (aucune coche = tous eligibles)
        locked: {},           // sessionId -> [sourceId]
        noSup: {},            // sessionId -> true  (seance declaree "sans encadrant")
        toMove: {},           // sessionId -> true  (seance "a deplacer" : ignoree par l'affectation auto)
        validated: {},        // sessionId -> true  (encadrement fige : encadrants verrouilles, non touches par l'auto ni un rafraichissement)
        altSup: {},           // sessionId -> "nom"  (encadrant hors liste, saisi a la main)
        agendaOptOut: {},     // sessionId -> [teacherId]  (encadrant retiré à la main alors que la séance est dans son agenda : ne pas le réaffecter)
        comment: {},          // sessionId -> "texte libre"
        visibleProjects: null,// null = tous ; sinon [projectId] affiches dans "Repartition des seances"
        hardOnly: false,      // n'afficher que les seances sans encadrant pleinement disponible
        balanceMetric: 'hours', // 'hours' | 'sessions' -- longueur des barres du bloc "Equilibre par projet"
        view: 'session',      // 'session' | 'project' | 'teacher' -- vue de la repartition
        lastResult: null      // { assignments, unfilled, conflicts, load } cached for display
      },
      common: {
        selected: [],         // sourceId[]
        mode: 'free',          // 'free' | 'busy'
        // ranges = plages horaires quotidiennes (une ou plusieurs) ; startH/endH
        // sont l'enveloppe globale, gardee a jour pour les autres vues.
        work: { days: [1, 2, 3, 4, 5], startH: 8, endH: 20, ranges: [{ from: 8, to: 20 }], durMin: 0, durMax: 0 },
        result: null
      },
      planning: { sources: null, type: 'all', q: '' },
      calendar: { hiddenWeeks: [], visibleTeachers: null, filterV: 2 }, // onglet Calendrier :
                          // hiddenWeeks = cles ISO "AAAA-SS" masquees ;
                          // visibleTeachers = null (tous) ou [encadrantId] (calendrier filtre par encadrant)
      assistant: { log: [] },
      ui: { tab: 'sources' }
    };
  };

  PE.migrate = function (data) {
    data = data || {};
    const s = PE.DEFAULT_STATE();

    if (data.version != null) s.version = data.version;
    if (Array.isArray(data.sources)) s.sources = data.sources;
    s.sources.forEach((src) => PE.normalizeSource(src));
    if (data.range && typeof data.range === 'object') s.range = Object.assign(s.range, data.range);

    const dsch = data.scheduling || {};
    s.scheduling.options = Object.assign(s.scheduling.options, dsch.options || {});
    ['bufferMin', 'tolMin', 'balanceWeight'].forEach((k) => { delete s.scheduling.options[k]; });
    if (dsch.teachers && typeof dsch.teachers === 'object') s.scheduling.teachers = dsch.teachers;
    if (dsch.locked && typeof dsch.locked === 'object') s.scheduling.locked = dsch.locked;
    if (dsch.noSup && typeof dsch.noSup === 'object') s.scheduling.noSup = dsch.noSup;
    if (dsch.toMove && typeof dsch.toMove === 'object') s.scheduling.toMove = dsch.toMove;
    if (dsch.validated && typeof dsch.validated === 'object') s.scheduling.validated = dsch.validated;
    if (dsch.altSup && typeof dsch.altSup === 'object') s.scheduling.altSup = dsch.altSup;
    if (dsch.agendaOptOut && typeof dsch.agendaOptOut === 'object') s.scheduling.agendaOptOut = dsch.agendaOptOut;
    if (dsch.comment && typeof dsch.comment === 'object') s.scheduling.comment = dsch.comment;
    if (Array.isArray(dsch.visibleProjects)) s.scheduling.visibleProjects = dsch.visibleProjects;
    s.scheduling.hardOnly = !!dsch.hardOnly;
    s.scheduling.balanceMetric = dsch.balanceMetric === 'sessions' ? 'sessions' : 'hours';
    if (['session', 'project', 'teacher'].indexOf(dsch.view) !== -1) s.scheduling.view = dsch.view;
    if (dsch.lastResult) s.scheduling.lastResult = dsch.lastResult;
    // affectations enregistrées à part (export / sauvegarde) : restaurées si le résultat détaillé manque
    if (dsch.assignments && typeof dsch.assignments === 'object' && !Array.isArray(dsch.assignments)) {
      if (!s.scheduling.lastResult || !s.scheduling.lastResult.assignments) {
        s.scheduling.lastResult = Object.assign({}, s.scheduling.lastResult, { assignments: dsch.assignments });
      }
    }
    s.scheduling.teams = (dsch.teams && typeof dsch.teams === 'object' && !Array.isArray(dsch.teams)) ? dsch.teams : {};
    // teams cell = { on: bool, w: number }. Accept the older forms too :
    //   [tid, ...]            (array of members)
    //   { tid: weightNumber } (weight, 0 = not a member)
    Object.keys(s.scheduling.teams).forEach((pid) => {
      const v = s.scheduling.teams[pid];
      const m = {};
      if (Array.isArray(v)) {
        v.forEach((tid) => { m[tid] = { on: true, w: 1 }; });
      } else if (v && typeof v === 'object') {
        Object.keys(v).forEach((tid) => {
          const c = v[tid];
          if (typeof c === 'number') m[tid] = { on: c > 0, w: c > 0 ? c : 1 };
          else if (c && typeof c === 'object') {
            m[tid] = { on: !!c.on, w: (c.w == null || isNaN(+c.w)) ? 1 : +c.w };
          }
        });
      }
      s.scheduling.teams[pid] = m;
    });

    const dc = data.common || {};
    s.common = Object.assign(s.common, dc);
    s.common.work = Object.assign(PE.DEFAULT_STATE().common.work, dc.work || {});
    (function () {
      const w = s.common.work;
      if (Array.isArray(w.ranges) && w.ranges.length) {
        w.ranges = w.ranges
          .map((r) => ({ from: Math.max(0, +r.from || 0), to: Math.min(24, +r.to || 0) }))
          .filter((r) => r.to > r.from);
      } else {
        w.ranges = [];
      }
      if (!w.ranges.length) w.ranges = [{ from: +w.startH || 8, to: +w.endH || 20 }];
      w.durMin = Math.max(0, +w.durMin || 0);
      w.durMax = Math.max(0, +w.durMax || 0);
      w.startH = Math.min.apply(null, w.ranges.map((r) => r.from));
      w.endH = Math.max.apply(null, w.ranges.map((r) => r.to));
    })();
    s.planning = Object.assign(s.planning, data.planning || {});
    if (data.calendar && Array.isArray(data.calendar.hiddenWeeks)) {
      s.calendar.hiddenWeeks = data.calendar.hiddenWeeks.filter((k) => typeof k === 'string');
    }
    // filtre Encadrants : le format a changé (pseudo-boutons « En autonomie » / « Non affecté ») ;
    // un ancien filtre enregistré est abandonné -> toutes les séances s'affichent.
    if (data.calendar && data.calendar.filterV === 2 && Array.isArray(data.calendar.visibleTeachers)) {
      s.calendar.visibleTeachers = data.calendar.visibleTeachers.filter((k) => typeof k === 'string');
    }
    if (data.assistant && Array.isArray(data.assistant.log)) s.assistant.log = data.assistant.log.slice(-24);
    s.ui = Object.assign(s.ui, data.ui || {});
    return s;
  };

  PE.state = PE.DEFAULT_STATE();

  /* Sauvegarde / export du projet : l'état complet, avec en plus `scheduling.assignments`
     = TOUTES les affectations courantes (séance -> encadrants), validées ou non. */
  PE.serialize = function () {
    const out = JSON.parse(JSON.stringify(PE.state));
    const asg = PE.state && PE.state.scheduling && PE.state.scheduling.lastResult && PE.state.scheduling.lastResult.assignments;
    if (asg) out.scheduling.assignments = JSON.parse(JSON.stringify(asg));
    return out;
  };

  let saveTimer = null;
  let savePending = false;
  PE.save = function () {
    clearTimeout(saveTimer);
    savePending = true;
    saveTimer = setTimeout(() => { savePending = false; window.api.saveProject(PE.serialize()); }, 350);
  };
  // fermeture de la fenêtre avec un changement pas encore écrit : on l'enregistre tout de suite (synchrone)
  if (typeof window.addEventListener === 'function') window.addEventListener('beforeunload', () => {
    if (savePending && window.api.saveProjectSync) {
      clearTimeout(saveTimer); savePending = false;
      try { window.api.saveProjectSync(PE.serialize()); } catch (_) { /* ignore */ }
    }
  });

  /* ---------------- derived data ---------------- */
  /* Alphabetical by name (accent- and case-insensitive, natural number
     order). Every list of encadrants / projets in the app is displayed
     through sourcesOfType / sortedSources, so ordering lives here rather
     than in each view. `PE.state.sources` itself keeps insertion order. */
  PE.byName = function (a, b) {
    return String((a && a.name) || '').localeCompare(
      String((b && b.name) || ''), 'fr', { sensitivity: 'base', numeric: true });
  };
  PE.sourcesOfType = function (type) {
    return PE.state.sources.filter((s) => s.type === type).sort(PE.byName);
  };
  PE.sortedSources = function () {
    return PE.state.sources.slice().sort(PE.byName);
  };

  /* Remove every source of a given type ("teacher" or "project") and clean
     up everything in scheduling state that could reference their id :
     per-teacher settings, team-matrix cells (as a teacher column or, for a
     removed project, the whole project row), locked picks pointing at a
     removed teacher or at a session that no longer exists once its project
     is gone, and stray "sans encadrant" flags on those same sessions. The
     cached lastResult is dropped so the next render/run recomputes cleanly
     from this now-consistent state. Returns how many sources were removed. */
  PE.removeAllOfType = function (type) {
    const targets = PE.sourcesOfType(type);
    if (!targets.length) return 0;
    const ids = new Set(targets.map((s) => s.id));
    PE.state.sources = PE.state.sources.filter((s) => !ids.has(s.id));

    const sch = PE.state.scheduling;
    ids.forEach((id) => { delete sch.teachers[id]; delete sch.teams[id]; });
    Object.keys(sch.teams).forEach((pid) => {
      const team = sch.teams[pid];
      ids.forEach((id) => { delete team[id]; });
    });

    const validSessionIds = new Set(PE.sessions().map((s) => s.id));
    Object.keys(sch.locked).forEach((sid) => {
      if (!validSessionIds.has(sid)) { delete sch.locked[sid]; return; }
      sch.locked[sid] = (sch.locked[sid] || []).filter((tid) => !ids.has(tid));
      if (!sch.locked[sid].length) delete sch.locked[sid];
    });
    ['noSup', 'toMove', 'validated', 'altSup', 'agendaOptOut', 'comment'].forEach((k) => {
      Object.keys(sch[k] || {}).forEach((sid) => { if (!validSessionIds.has(sid)) delete sch[k][sid]; });
    });
    if (Array.isArray(sch.visibleProjects)) {
      sch.visibleProjects = sch.visibleProjects.filter((pid) => !ids.has(pid));
    }
    sch.lastResult = null;
    return ids.size;
  };

  /* Each source (encadrant or projet) can now carry several iCal feeds
     (ex. agenda personnel + agenda etablissement) : `src.feeds` = [{ id,
     url, pasted, events, error, lastSync }]. `normalizeSource` migrates the
     old single url/pasted/events shape into a one-feed array (called from
     `migrate`, so it runs once on load for every persisted source), and
     `recomputeSourceEvents` keeps `src.events`/`error`/`lastSync` in sync as
     the merge of every feed — every other view still just reads
     `src.events`, unaware feeds even exist. */
  PE.normalizeSource = function (src) {
    if (!Array.isArray(src.feeds) || !src.feeds.length) {
      src.feeds = [{
        id: PE.util.uid(),
        url: src.url || '',
        pasted: src.pasted || '',
        events: Array.isArray(src.events) ? src.events : [],
        error: src.error || null,
        lastSync: src.lastSync || null
      }];
    }
    src.feeds.forEach((f) => {
      if (!f.id) f.id = PE.util.uid();
      if (!Array.isArray(f.events)) f.events = [];
    });
    delete src.url;
    delete src.pasted;
    PE.recomputeSourceEvents(src);
    return src;
  };

  PE.recomputeSourceEvents = function (src) {
    const all = [];
    (src.feeds || []).forEach((f) => { (f.events || []).forEach((e) => all.push(e)); });
    src.events = all;
    const errs = (src.feeds || []).filter((f) => f.error).map((f) => f.error);
    src.error = errs.length ? errs.join(' · ') : null;
    let last = null;
    (src.feeds || []).forEach((f) => { if (f.lastSync && (!last || f.lastSync > last)) last = f.lastSync; });
    src.lastSync = last;
    return src;
  };

  PE.enabledEvents = function () {
    const out = [];
    PE.state.sources.forEach((src, i) => {
      if (src.enabled === false) return;
      (src.events || []).forEach((e) => {
        out.push({
          sourceId: src.id, sourceName: src.name, type: src.type,
          color: src.color || PE.util.color(i),
          summary: e.summary, location: e.location, allDay: e.allDay,
          start: e.start, end: e.end
        });
      });
    });
    out.sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));
    return out;
  };

  /* Total (non all-day) session hours currently loaded for a project source. */
  PE.projectHours = function (src) {
    return (src && src.events || []).filter((e) => !e.allDay)
      .reduce((a, e) => a + PE.util.hours(e.start, e.end), 0);
  };

  /* Target unsupervised hours for a project source. Two ways to express it :
       - supMode 'percent' : supPercent % of the hours are supervised
         -> unsupervised = H x (1 - supPercent/100)
       - supMode 'hours' (default) : heures totales - heures encadrees, else
         the legacy `unsupHours` field.
     Only meaningful for a partially-supervised project. A "sans encadrant"
     weight in the team matrix still overrides this (handled in the scheduler). */
  PE.projectUnsupTarget = function (src) {
    if (!src || src.supervision !== 'partial') return 0;
    if (src.supMode === 'percent') {
      const H = PE.projectHours(src);
      const pct = Math.max(0, Math.min(100, src.supPercent == null ? 100 : +src.supPercent));
      return Math.round(H * (1 - pct / 100) * 100) / 100;
    }
    if (src.totalHours != null && src.supervisedHours != null) {
      return Math.max(0, Math.round((+src.totalHours - +src.supervisedHours) * 100) / 100);
    }
    return +src.unsupHours || 0;
  };

  /* Un intitulé est « marqué projet » s'il contient le mot « projet » (casse et accents ignorés ;
     « Projet_4h », « projets » comptent). */
  PE.isProjetText = function (t) {
    return String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().indexOf('projet') !== -1;
  };

  /* Project sessions = every event coming from a project calendar, except
     all-day items and blocks longer than `sessionMaxH` h (Pronote emits school
     holidays / multi-day markers as ordinary timed events — those are not
     sessions). */
  PE.sessions = function () {
    const list = [];
    const maxH = (+PE.state.scheduling.options.sessionMaxH) || 12;
    PE.sourcesOfType('project').forEach((src) => {
      if (src.enabled === false) return;
      const supervision = src.supervision === 'partial' ? 'partial' : 'full';
      const unsupTarget = PE.projectUnsupTarget(src);
      (src.events || []).forEach((e) => {
        if (e.allDay) return;
        const hrs = Math.round(PE.util.hours(e.start, e.end) * 100) / 100;
        if (hrs <= 0 || hrs > maxH + 1e-9) return;
        const id = src.id + '::' + e.start + '::' + (e.uid || e.summary || '');
        list.push({
          id, projectId: src.id, project: src.name,
          label: e.summary || '(seance)', location: e.location || '',
          start: e.start, end: e.end,
          hours: hrs,
          supervision: supervision,
          unsupTarget: unsupTarget
        });
      });
    });
    list.sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));
    return list;
  };

  /* indispo entry = { slot: 0..9, degree: 1|2 } — one weekly half-day
     (0 = lun. matin, 1 = lun. apres-midi, ... 9 = ven. apres-midi). An
     encadrant can list several, non-contiguous, each with its own level.
     Older saves used a { from, to, degree } range : expand it to one entry
     per covered slot (keeping the highest degree when slots collide). */
  function normIndispo(list) {
    const bySlot = {};
    (Array.isArray(list) ? list : []).forEach((e) => {
      const deg = +(e && e.degree);
      if (deg !== 1 && deg !== 2) return;
      let slots;
      if (e.slot != null && !isNaN(+e.slot)) {
        slots = [Math.max(0, Math.min(9, Math.round(+e.slot)))];
      } else if (e.from != null && e.to != null) {
        const lo = Math.max(0, Math.min(9, Math.round(+e.from)));
        const hi = Math.max(0, Math.min(9, Math.round(+e.to)));
        slots = [];
        for (let s = Math.min(lo, hi); s <= Math.max(lo, hi); s++) slots.push(s);
      } else {
        return;
      }
      slots.forEach((s) => { bySlot[s] = Math.max(bySlot[s] || 0, deg); });
    });
    return Object.keys(bySlot).map((s) => ({ slot: +s, degree: bySlot[s] }))
      .sort((a, b) => a.slot - b.slot);
  }

  PE.teacherEntry = function (sourceId) {
    const t = PE.state.scheduling.teachers;
    if (!t[sourceId]) t[sourceId] = { preferred: [], maxHours: null, indispo: [] };
    if (!Array.isArray(t[sourceId].preferred)) t[sourceId].preferred = [];
    const ind = t[sourceId].indispo;
    if (!Array.isArray(ind)) t[sourceId].indispo = [];
    else if (ind.some((e) => e && e.slot == null && e.from != null)) t[sourceId].indispo = normIndispo(ind);
    return t[sourceId];
  };

  /* Scheduling helpers shared by the Affectation and Assistant views. */
  PE.teacherModels = function () {
    return PE.sourcesOfType('teacher')
      .filter((s) => s.enabled !== false)
      .map((s) => {
        const e = PE.teacherEntry(s.id);
        return { id: s.id, name: s.name, color: s.color, events: s.events || [], preferred: e.preferred, maxHours: e.maxHours, indispo: e.indispo };
      });
  };

  PE.schedOptions = function (extra) {
    const sch = PE.state.scheduling;
    return Object.assign({}, sch.options, {
      teams: sch.teams, noSup: sch.noSup || {}, toMove: sch.toMove || {},
      validated: sch.validated || {}, altSup: sch.altSup || {}
    }, extra || {});
  };

  /* Live assignment map (created from the locked picks if no run yet). */
  PE.assignments = function () {
    const sch = PE.state.scheduling;
    if (!sch.lastResult || !sch.lastResult.assignments) {
      const a = {};
      Object.keys(sch.locked || {}).forEach((k) => { a[k] = (sch.locked[k] || []).slice(); });
      sch.lastResult = Object.assign({}, sch.lastResult, { assignments: a });
    }
    return sch.lastResult.assignments;
  };

  /* Deux intitules "correspondent" quand, decoupes sur les tirets, les segments
     du plus court sont TOUS presents dans l'autre — quel que soit leur ordre,
     casse et espaces superflus ignores, et a condition d'en partager au moins
     deux. Cote projet le libelle est souvent plus riche (salle, enseignants
     ajoutes en fin) que la version qui figure dans l'agenda de l'enseignant.
     Ex. "S3:4 - P4 - SAE 2A - Projet_4h - M. X, M. Y" correspond a
     "SAE 2A - Projet_4h - S3:4 - P4". Partage par l'Affectation et le
     Calendrier pour que les deux vues s'accordent sur qui est "dans son agenda". */
  const DASHES = /[-‐‑‒–—―−]/;
  function labelSegs(str) {
    const set = new Set();
    String(str || '').split(DASHES).forEach((x) => {
      const k = x.trim().replace(/\s+/g, ' ').toLowerCase();
      if (k) set.add(k);
    });
    return set;
  }
  PE.labelsCorrespond = function (a, b) {
    const A = labelSegs(a);
    const B = labelSegs(b);
    const small = A.size <= B.size ? A : B;
    const big = A.size <= B.size ? B : A;
    if (small.size < 2) return false;
    for (const x of small) if (!big.has(x)) return false;
    return true;
  };

  /* La seance de projet figure-t-elle telle quelle dans l'agenda de l'encadrant ?
     Il faut a la fois le MEME INTITULE (memes segments entre tirets, ordre libre)
     ET un recouvrement horaire des deux evenements. Cas typique : le meme cours
     est publie sur le calendrier du projet ET sur celui de l'enseignant. */
  PE.teacherHasSessionInAgenda = function (t, s) {
    if (!t || !t.events || !t.events.length) return false;
    const sS = +new Date(s.start);
    const sE = +new Date(s.end);
    return t.events.some((e) => {
      if (!e || e.allDay) return false;
      const eS = +new Date(e.start);
      const eE = +new Date(e.end);
      if (!(eS < sE && eE > sS)) return false;        // recouvrement horaire
      return PE.labelsCorrespond(s.label, e.summary);  // intitules qui correspondent
    });
  };

  /* Shared scheduling mutations — used by both the Affectation tab and the
     Calendrier tab so an edit in one shows up in the other. */
  PE.sched = {
    lock(sid, tid) {
      const L = PE.state.scheduling.locked;
      L[sid] = L[sid] || [];
      if (L[sid].indexOf(tid) === -1) L[sid].push(tid);
    },
    unlock(sid, tid) {
      const L = PE.state.scheduling.locked;
      if (L[sid]) L[sid] = L[sid].filter((x) => x !== tid);
    },
    setAutonome(sid, on) {
      const sch = PE.state.scheduling;
      sch.noSup = sch.noSup || {};
      if (on) {
        PE.sched.optOutAgenda(sid);
        sch.noSup[sid] = true;
        if (sch.locked[sid]) delete sch.locked[sid];
        if (sch.validated) delete sch.validated[sid];
        const a = PE.assignments();
        a[sid] = [];
      } else {
        delete sch.noSup[sid];
        // la validation portait sur l'autonomie : elle tombe avec elle
        if (sch.validated) delete sch.validated[sid];
      }
    },
    /* Toute modification de l'équipe d'une séance (ajout, retrait, remplacement) retire la
       coche « encadrement validé » : il faut la revalider. */
    unvalidate(sid) {
      const v = PE.state.scheduling.validated;
      if (v) delete v[sid];
    },
    addTeacher(sid, tid) {
      const sch = PE.state.scheduling;
      PE.sched.unvalidate(sid);
      PE.sched.clearOptOut(sid, tid);
      if (sch.noSup && sch.noSup[sid]) {
        delete sch.noSup[sid];
        if (sch.validated) delete sch.validated[sid]; // autonomie validée -> n'est plus valable
      }
      const a = PE.assignments();
      a[sid] = a[sid] || [];
      if (a[sid].indexOf(tid) === -1) a[sid].push(tid);
      PE.sched.lock(sid, tid);
    },
    removeTeacher(sid, tid) {
      const a = PE.assignments();
      if (a[sid]) a[sid] = a[sid].filter((x) => x !== tid);
      PE.sched.unlock(sid, tid);
      PE.sched.optOut(sid, tid);
      PE.sched.unvalidate(sid);
    },
    /* Retrait volontaire d'un encadrant : s'il figure dans son agenda, on ne le
       réaffecte pas automatiquement (voir PE.applyAgendaMatches). */
    optOut(sid, tid) {
      const sch = PE.state.scheduling;
      sch.agendaOptOut = sch.agendaOptOut || {};
      const l = sch.agendaOptOut[sid] = sch.agendaOptOut[sid] || [];
      if (l.indexOf(tid) === -1) l.push(tid);
    },
    clearOptOut(sid, tid) {
      const o = PE.state.scheduling.agendaOptOut;
      if (!o || !o[sid]) return;
      o[sid] = o[sid].filter((x) => x !== tid);
      if (!o[sid].length) delete o[sid];
    },
    /* valide / dé-valide une séance. `autonomous` : la séance est en autonomie
       (déclarée, ou implicite sur un projet en encadrement partiel) -> on la
       déclare explicitement en autonomie et on la fige ; sinon on verrouille
       ses encadrants. Dans les deux cas elle compte comme traitée. */
    toggleValidated(sid, autonomous) {
      const sch = PE.state.scheduling;
      sch.validated = sch.validated || {};
      if (sch.validated[sid]) { delete sch.validated[sid]; return false; }
      if (autonomous) {
        PE.sched.optOutAgenda(sid);
        sch.noSup = sch.noSup || {};
        sch.noSup[sid] = true;
        if (sch.locked[sid]) delete sch.locked[sid];
        PE.assignments()[sid] = [];
        sch.validated[sid] = true;
        return true;
      }
      sch.validated[sid] = true;
      const a = PE.assignments();
      (a[sid] || []).forEach((tid) => PE.sched.lock(sid, tid));
      return true;
    },
    toggleToMove(sid) {
      const sch = PE.state.scheduling;
      sch.toMove = sch.toMove || {};
      if (sch.toMove[sid]) { delete sch.toMove[sid]; return false; }
      sch.toMove[sid] = true;
      return true;
    }
  };

  /* Affectation automatique « agenda » : une séance de projet qui figure dans
     l'agenda d'un encadrant (même intitulé + recouvrement horaire) lui est
     affectée d'office et verrouillée (affichée en vert « ✓ dans son agenda »).
     Ignorées : séances « à déplacer », en autonomie (déclarée) ou validées, et
     les couples retirés à la main (agendaOptOut). Idempotent ; renvoie true si
     l'affectation a changé (l'appelant sauvegarde alors). */
  PE.applyAgendaMatches = function () {
    const sch = PE.state.scheduling;
    const T = PE.teacherModels().filter((t) => t.events && t.events.length);
    if (!T.length) return false;
    const a = PE.assignments();
    const toMove = sch.toMove || {};
    const opt = sch.agendaOptOut || {};
    let changed = false;
    PE.sessions().forEach((s) => {
      if (toMove[s.id]) return;
      T.forEach((t) => {
        if ((opt[s.id] || []).indexOf(t.id) !== -1) return;
        if (!PE.teacherHasSessionInAgenda(t, s)) return;
        const cur = a[s.id] || [];
        const locked = ((sch.locked || {})[s.id] || []).indexOf(t.id) !== -1;
        if (cur.indexOf(t.id) !== -1 && locked && !(sch.noSup || {})[s.id]) return;
        // l'agenda de l'encadrant fait foi : la séance n'est plus « en autonomie »
        // (une autonomie validée tombe avec ; un encadrement validé est conservé).
        // ajout automatique (pas une modification de l'utilisateur) : un encadrement validé le reste
        const wasValid = !!(sch.validated || {})[s.id] && !(sch.noSup || {})[s.id];
        PE.sched.addTeacher(s.id, t.id);
        if (wasValid) sch.validated[s.id] = true;
        changed = true;
      });
    });
    return changed;
  };

  /* Choix volontaire « en autonomie » : aucun encadrant dont l'agenda contient la
     séance ne doit être réaffecté d'office. */
  PE.sched.optOutAgenda = function (sid) {
    const s = PE.sessions().find((x) => x.id === sid);
    if (!s) return;
    PE.teacherModels().forEach((t) => { if (PE.teacherHasSessionInAgenda(t, s)) PE.sched.optOut(sid, t.id); });
  };

  /* Team = { teacherId: { on: bool, w: number } } for a project.
     No teacher checked ("on") on a project => every teacher eligible, weight 1. */
  PE.projectTeam = function (projectId) {
    const teams = PE.state.scheduling.teams;
    if (!teams[projectId] || typeof teams[projectId] !== 'object' || Array.isArray(teams[projectId])) {
      teams[projectId] = {};
    }
    return teams[projectId];
  };

  PE.teamCell = function (projectId, teacherId) {
    const team = PE.projectTeam(projectId);
    if (!team[teacherId] || typeof team[teacherId] !== 'object') team[teacherId] = { on: false, w: 1 };
    if (team[teacherId].w == null || isNaN(+team[teacherId].w)) team[teacherId].w = 1;
    return team[teacherId];
  };

  PE.NOSUP_KEY = '__nosup__';

  PE.teamDefined = function (projectId) {
    const t = PE.state.scheduling.teams[projectId];
    return !!t && Object.keys(t).some((k) => k !== PE.NOSUP_KEY && t[k] && t[k].on === true);
  };

  PE.isEligible = function (projectId, teacherId) {
    if (!PE.teamDefined(projectId)) return true;
    const c = PE.state.scheduling.teams[projectId][teacherId];
    return !!(c && c.on === true);
  };

  PE.projectWeight = function (projectId, teacherId) {
    if (!PE.teamDefined(projectId)) return 1;
    const c = PE.state.scheduling.teams[projectId][teacherId];
    return (c && c.on) ? ((c.w == null || isNaN(+c.w)) ? 1 : +c.w) : 0;
  };

  /* ---------------- toast ---------------- */
  let toastTimer = null;
  PE.toast = function (msg, kind) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.className = kind ? kind : '';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.className = 'hidden'; }, 3200);
  };

  /* ---------------- rendering ---------------- */
  let lastRenderedTab = null;
  PE.rerender = function () {
    const c = document.getElementById('view');
    const tab = PE.state.ui.tab;
    // Même onglet : on garde la position de défilement (page + conteneurs [data-keep-scroll]),
    // pour ne pas revenir au début après une modification sur place.
    const keep = (tab === lastRenderedTab)
      ? { top: c.scrollTop, left: c.scrollLeft,
          inner: Array.from(c.querySelectorAll('[data-keep-scroll]')).map((el) => [el.dataset.keepScroll, el.scrollTop, el.scrollLeft]) }
      : null;
    c.classList.toggle('view-cal', tab === 'calendar'); // Calendrier : en-tête fixe, défilement dans la grille
    c.innerHTML = '';
    document.querySelectorAll('.tab').forEach((b) => {
      b.classList.toggle('active', b.dataset.tab === tab);
    });
    const view = PE.views[tab] || PE.views.sources;
    // séances présentes dans l'agenda d'un encadrant -> affectées d'office (toutes vues)
    if (['scheduling', 'calendar', 'planning', 'assistant'].indexOf(tab) !== -1 && PE.applyAgendaMatches()) PE.save();
    view.render(c);
    lastRenderedTab = tab;
    if (keep) {
      keep.inner.forEach(([id, t, l]) => {
        const el = c.querySelector('[data-keep-scroll="' + id + '"]');
        if (el) { el.scrollTop = t; el.scrollLeft = l; }
      });
      c.scrollTop = keep.top; c.scrollLeft = keep.left;
    }
  };

  PE.setTab = function (tab) {
    PE.state.ui.tab = tab;
    PE.save();
    PE.rerender();
  };

  /* ---------------- iCal loading ---------------- */
  async function loadFeed(f, range) {
    const res = await window.api.loadIcal({
      url: f.url, text: f.pasted || '',
      rangeStart: range.from, rangeEnd: range.to + 'T23:59:59'
    });
    if (res.ok) { f.events = res.events; f.error = null; f.lastSync = new Date().toISOString(); }
    else { f.error = res.error; }
  }

  PE.refreshSource = async function (id) {
    const src = PE.state.sources.find((s) => s.id === id);
    if (!src) return;
    PE.normalizeSource(src);
    const feeds = src.feeds.filter((f) => f.url || f.pasted);
    if (!feeds.length) { PE.recomputeSourceEvents(src); PE.save(); PE.rerender(); return; }
    src.loading = true;
    PE.rerender();
    await Promise.all(feeds.map((f) => loadFeed(f, PE.state.range)));
    src.loading = false;
    PE.recomputeSourceEvents(src);
    PE.save();
    PE.rerender();
  };

  PE.refreshAll = async function () {
    PE.state.sources.forEach((s) => PE.normalizeSource(s));
    const targets = PE.state.sources.filter((s) => s.enabled !== false && s.feeds.some((f) => f.url || f.pasted));
    if (!targets.length) { PE.toast('Aucun agenda a charger'); return; }
    PE.toast('Chargement de ' + targets.length + ' agenda(s)…');
    for (const s of targets) {
      s.loading = true;
    }
    PE.rerender();
    await Promise.all(targets.map(async (src) => {
      const feeds = src.feeds.filter((f) => f.url || f.pasted);
      await Promise.all(feeds.map((f) => loadFeed(f, PE.state.range)));
      src.loading = false;
      PE.recomputeSourceEvents(src);
    }));
    PE.applyAgendaMatches();
    PE.save();
    PE.rerender();
    const bad = targets.filter((s) => s.error).length;
    PE.toast(bad ? (bad + ' agenda(s) en erreur') : 'Agendas a jour', bad ? 'err' : 'ok');
  };

  /* ---------------- top bar ---------------- */
  PE.wireTopBar = function () {
    document.querySelectorAll('.tab').forEach((b) => {
      b.addEventListener('click', () => PE.setTab(b.dataset.tab));
    });
    const rf = document.getElementById('range-from');
    const rt = document.getElementById('range-to');
    rf.value = PE.state.range.from;
    rt.value = PE.state.range.to;
    rf.addEventListener('change', () => { PE.state.range.from = rf.value; PE.save(); });
    rt.addEventListener('change', () => { PE.state.range.to = rt.value; PE.save(); });

    document.getElementById('btn-refresh').addEventListener('click', PE.refreshAll);

    document.getElementById('btn-export-proj').addEventListener('click', async () => {
      const r = await window.api.exportProject(PE.serialize());
      if (r.ok) PE.toast('Projet exporte', 'ok');
    });
    document.getElementById('btn-import-proj').addEventListener('click', async () => {
      const r = await window.api.importProject();
      if (r.ok && r.data) {
        PE.state = PE.migrate(r.data);
        document.getElementById('range-from').value = PE.state.range.from;
        document.getElementById('range-to').value = PE.state.range.to;
        PE.save();
        PE.rerender();
        PE.toast('Projet importe', 'ok');
      }
    });
  };

  PE.boot = async function () {
    const r = await window.api.loadProject();
    if (r.ok && r.data) PE.state = PE.migrate(r.data);
    PE.wireTopBar();
    PE.rerender();
  };
})();
