(function () {
  'use strict';
  const PE = window.PE;
  const U = PE.util;
  const S = PE.scheduler;

  const fmtH = (h) => (Math.round(h * 10) / 10).toLocaleString('fr-FR', { maximumFractionDigits: 1 }) + ' h';
  const MONTHS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
  const AUTO_ID = '__auto__'; // pseudo-encadrant « en autonomie » dans le filtre Encadrants
  const NONE_ID = '__none__'; // pseudo-encadrant « non affecté » (aucun encadrant, pas en autonomie)
  const SLOTLBL = ['lun. matin', 'lun. après-midi', 'mar. matin', 'mar. après-midi', 'mer. matin', 'mer. après-midi',
    'jeu. matin', 'jeu. après-midi', 'ven. matin', 'ven. après-midi'];

  function isoWeek(d) {
    const t = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    t.setDate(t.getDate() + 3 - ((t.getDay() + 6) % 7)); // Thursday of this week
    const w1 = new Date(t.getFullYear(), 0, 4);
    const n = 1 + Math.round(((t - w1) / 86400000 - 3 + ((w1.getDay() + 6) % 7)) / 7);
    return { n: n, y: t.getFullYear(), key: t.getFullYear() + '-' + String(n).padStart(2, '0') };
  }
  function mondayOf(d) {
    const m = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    m.setDate(m.getDate() - ((m.getDay() + 6) % 7));
    return m;
  }
  function weekLabel(monday) {
    const fri = new Date(monday); fri.setDate(fri.getDate() + 4);
    const sameM = monday.getMonth() === fri.getMonth();
    return monday.getDate() + (sameM ? '' : ' ' + MONTHS[monday.getMonth()]) + '–' + fri.getDate() + ' ' + MONTHS[fri.getMonth()];
  }
  /* demi-journée « principale » d'une séance (index 0..9, lun. matin → ven. a-m),
     = celle où elle passe le plus de temps ; -1 si hors lun.–ven. */
  function primarySlot(start, end) {
    const a = +new Date(start);
    const b = +new Date(end);
    const cur = new Date(a); cur.setHours(0, 0, 0, 0);
    let best = -1;
    let bestOv = 0;
    let guard = 0;
    while (cur.getTime() < b && guard++ < 40) {
      const dow = cur.getDay();
      if (dow >= 1 && dow <= 5) {
        const d0 = cur.getTime();
        const noon = d0 + 12 * 3600000;
        const d1 = d0 + 24 * 3600000;
        const amOv = Math.max(0, Math.min(b, noon) - Math.max(a, d0));
        const pmOv = Math.max(0, Math.min(b, d1) - Math.max(a, noon));
        if (amOv > bestOv) { bestOv = amOv; best = (dow - 1) * 2; }
        if (pmOv > bestOv) { bestOv = pmOv; best = (dow - 1) * 2 + 1; }
      }
      cur.setTime(cur.getTime() + 24 * 3600000);
      cur.setHours(0, 0, 0, 0);
    }
    return best;
  }

  function render(root) {
    const sch = PE.state.scheduling;
    const o = sch.options;
    const cal = PE.state.calendar || (PE.state.calendar = { hiddenWeeks: [], visibleTeachers: null });
    const T = PE.teacherModels();
    const byT = {}; T.forEach((t) => { byT[t.id] = t; });
    const projects = PE.sourcesOfType('project').filter((s) => s.enabled !== false);

    const allSessions = PE.sessions();
    const assignments = PE.assignments();
    Object.keys(assignments).forEach((k) => { if (!allSessions.find((s) => s.id === k)) delete assignments[k]; });

    // portée = comme la Répartition (projets visibles), + un filtre par
    // encadrant en plus : ne garder que les séances où l'un des encadrants
    // cochés est affecté -> « calendrier d'un encadrant » (ou de plusieurs).
    const vp = Array.isArray(sch.visibleProjects) ? sch.visibleProjects : null;
    let visProjects = vp ? projects.filter((p) => vp.indexOf(p.id) !== -1) : projects.slice();
    if (vp && vp.length && !visProjects.length && projects.length) visProjects = projects.slice();
    const visIds = {}; visProjects.forEach((p) => { visIds[p.id] = 1; });

    const vt = Array.isArray(cal.visibleTeachers) ? cal.visibleTeachers : null;
    const visTea = {}; if (vt) vt.forEach((id) => { visTea[id] = 1; });
    const ev = S.evaluate(allSessions, T, PE.schedOptions(), assignments);

    // « En autonomie » se coche comme un encadrant (pseudo-encadrant AUTO_ID) :
    // une séance en autonomie (déclarée ou implicite) s'affiche si cette case est cochée.
    const autoSet = {}; (ev.noSup || []).forEach((id) => { autoSet[id] = 1; });
    // « Non affecté » : séance sans aucun encadrant affecté (ni « autre encadrant »),
    // qui n'est pas en autonomie -> encadrement à faire / non validé.
    const isUnassigned = (s) => !autoSet[s.id] && !(assignments[s.id] || []).length
      && !String((sch.altSup || {})[s.id] || '').trim();
    const nNone = allSessions.filter((s) => visIds[s.projectId] && isUnassigned(s)).length;
    const nAuto = allSessions.filter((s) => visIds[s.projectId] && autoSet[s.id]).length;
    const nAutoValid = allSessions.filter((s) => visIds[s.projectId] && autoSet[s.id] && (sch.validated || {})[s.id]).length;
    const sessions = allSessions.filter((s) => visIds[s.projectId]
      && (!vt || (assignments[s.id] || []).some((tid) => visTea[tid]) || (autoSet[s.id] && visTea[AUTO_ID]) || (isUnassigned(s) && visTea[NONE_ID])));

    const busyMap = {}; T.forEach((t) => { busyMap[t.id] = S.teacherBusy(t.events, o.allDayBusy); });
    const ivsMap = {}; T.forEach((t) => { ivsMap[t.id] = []; });
    allSessions.forEach((s) => (assignments[s.id] || []).forEach((tid) => {
      if (ivsMap[tid]) ivsMap[tid].push({ start: +new Date(s.start), end: +new Date(s.end), sid: s.id });
    }));
    const covFor = (tid, s) => {
      const sMs = { start: +new Date(s.start), end: +new Date(s.end) };
      return S.coverage(busyMap[tid] || [], (ivsMap[tid] || []).filter((iv) => iv.sid !== s.id), sMs);
    };
    const idgOf = (tid, s) => S.indispoDegree((byT[tid] && byT[tid].indispo) || [], s);
    function reasonFor(tid, s) {
      const sS = +new Date(s.start);
      const sE = +new Date(s.end);
      const clash = (ivsMap[tid] || []).find((iv) => iv.sid !== s.id && iv.start < sE && iv.end > sS);
      if (clash) {
        const cs = allSessions.find((x) => x.id === clash.sid);
        return cs ? 'occupé : ' + cs.project + ' — ' + cs.label + ' ' + U.fmtRange(cs.start, cs.end)
          : 'occupé sur une autre séance';
      }
      if (idgOf(tid, s) === 2) return 'indisponible récurrent (demi-journée)';
      const tm = byT[tid];
      const evc = tm && (tm.events || []).find((e) => {
        if (e.allDay && !o.allDayBusy) return false;
        return +new Date(e.start) < sE && +new Date(e.end) > sS;
      });
      return evc ? 'agenda : ' + (evc.summary || 'occupé') + (evc.allDay ? ' (journée entière)' : ' ' + U.fmtRange(evc.start, evc.end)) : '';
    }

    // encadrants affectes dont l'agenda contient deja cette seance (meme regle
    // que l'Affectation, PE.teacherHasSessionInAgenda) : ils ne comptent pas
    // comme un conflit, pour que les deux vues s'accordent.
    function matchedTeachersOf(s) {
      const set = {};
      (assignments[s.id] || []).forEach((tid) => { if (PE.teacherHasSessionInAgenda(byT[tid], s)) set[tid] = 1; });
      return set;
    }

    function statusOf(s, matched) {
      const auto = (ev.noSup || []).indexOf(s.id) !== -1;
      if ((sch.validated || {})[s.id]) return { t: auto ? 'autonomie validée' : 'validé', c: 'ok' };
      if (auto) return { t: 'en autonomie', c: 'neutral' };
      const arr = assignments[s.id] || [];
      const alt = String((sch.altSup || {})[s.id] || '').trim();
      const missing = Math.max(0, o.minPerSession - arr.length - (alt ? 1 : 0));
      if (missing) return { t: 'manque ' + missing, c: 'danger' };
      const indispoEff = (ev.indispo[s.id] || []).filter((tid) => !matched[tid]);
      if (indispoEff.length) return { t: 'indispo', c: 'danger' };
      if ((ev.outOfTeam[s.id] || []).length) return { t: 'hors équipe', c: 'warn' };
      if ((ev.partial[s.id] || []).length) return { t: 'partiel', c: 'warn' };
      if ((ev.availFull[s.id] || 0) >= 2) return { t: (ev.availFull[s.id]) + ' dispos', c: 'accent' };
      return { t: 'ok', c: 'plain' };
    }

    // semaines de la plage analysée
    const weeks = [];
    const seen = {};
    const to = new Date(PE.state.range.to + 'T23:59:59');
    const cur = mondayOf(new Date(PE.state.range.from + 'T00:00:00'));
    let guard = 0;
    while (cur <= to && guard++ < 400) {
      const w = isoWeek(cur);
      if (!seen[w.key]) { seen[w.key] = 1; weeks.push({ key: w.key, n: w.n, monday: new Date(cur), label: weekLabel(cur) }); }
      cur.setDate(cur.getDate() + 7);
    }
    const hidden = {}; (cal.hiddenWeeks || []).forEach((k) => { hidden[k] = 1; });
    const visWeeks = weeks.filter((w) => !hidden[w.key]);

    // rangement séance -> case[weekKey][slot]
    const cell = {};
    let offGrid = 0;
    sessions.forEach((s) => {
      const sl = primarySlot(s.start, s.end);
      if (sl < 0) { offGrid++; return; }
      const wk = isoWeek(new Date(s.start)).key;
      (cell[wk] = cell[wk] || {});
      (cell[wk][sl] = cell[wk][sl] || []).push(s);
    });

    function addOptions(s) {
      const arr = assignments[s.id] || [];
      return T.filter((t) => PE.isEligible(s.projectId, t.id) && arr.indexOf(t.id) === -1).map((t) => {
        const c = covFor(t.id, s);
        const idg = idgOf(t.id, s);
        let tag = '';
        if (idg === 2) tag = ' — indispo (récurrent)';
        else if (c.frac <= 1e-9) tag = ' — indispo';
        else if (c.frac < 1 - 1e-9) tag = ' — ' + fmtH(c.freeMs / 3600000) + ' seulement';
        if (idg === 1) tag += ' — à éviter';
        return `<option value="${t.id}">${U.esc(t.name)}${tag}</option>`;
      }).join('');
    }

    function tomoveBlockHTML(s) {
      const comment = String((sch.comment || {})[s.id] || '');
      return `<div class="cxblk cx-tomove">
        <div class="t" title="${U.esc(s.project + ' — ' + s.label)}"><span class="cx-strike">${U.esc(s.label)}</span> <span class="badge warn">à déplacer</span></div>
        <div class="m">${U.esc(s.location || 'salle ?')} · ${U.fmtRange(s.start, s.end)}</div>
        <div class="m muted" style="font-style:italic">mise de côté — non prise en compte par l'affectation automatique${comment ? ' · 💬 ' + U.esc(comment) : ''}</div>
        <div class="cx-ctrls">
          <button type="button" class="small cx-tomove-btn primary" data-sid="${s.id}" title="réintégrer cette séance dans l'affectation automatique">✓ à déplacer</button>
        </div>
      </div>`;
    }

    function blockHTML(s) {
      if ((sch.toMove || {})[s.id]) return tomoveBlockHTML(s);

      const matched = matchedTeachersOf(s);
      const anyMatched = Object.keys(matched).length > 0;
      const st = statusOf(s, matched);
      const arr = assignments[s.id] || [];
      const alt = String((sch.altSup || {})[s.id] || '').trim();
      const comment = String((sch.comment || {})[s.id] || '');
      const isValid = !!(sch.validated || {})[s.id];
      const isAuto = !!(sch.noSup || {})[s.id];
      const isAutoEff = (ev.noSup || []).indexOf(s.id) !== -1; // déclarée ou implicite (projet en encadrement partiel)

      const list = ev.availList[s.id] || [];
      const shown = {}; list.forEach((x) => { shown[x.tid] = 1; });
      const avail = list.map((x) => {
        const col = byT[x.tid] ? byT[x.tid].color : '#999';
        const why = x.full ? '' : reasonFor(x.tid, s);
        return `<span class="cx-av ${x.full ? '' : 'part'}"${why ? ' title="' + U.esc(why) + '"' : ''}>`
          + `<span class="dot" style="background:${col}"></span>${U.esc(x.name)} ${fmtH(x.hours)}${x.full ? '' : ' ⚠'}${x.soft ? ' (à éviter)' : ''}</span>`;
      }).join('');
      const blocked = T.filter((t) => PE.isEligible(s.projectId, t.id) && !shown[t.id] && arr.indexOf(t.id) === -1)
        .map((t) => ({ t: t, why: reasonFor(t.id, s) })).filter((b) => b.why).slice(0, 6)
        .map((b) => `<span class="cx-av bad" title="${U.esc(b.why)}"><span class="dot" style="background:${b.t.color}"></span>${U.esc(b.t.name)}</span>`).join('');

      const indispo = ev.indispo[s.id] || [];
      const partial = ev.partial[s.id] || [];
      const encChips = arr.map((tid) => {
        const t = byT[tid];
        const col = t ? t.color : '#999';
        const nm = t ? t.name : tid;
        const isM = !!matched[tid];
        const cls = isM ? 'matched' : (indispo.indexOf(tid) !== -1 ? 'bad' : (partial.indexOf(tid) !== -1 ? 'partial' : ''));
        const note = isM ? 'cette séance figure déjà dans l\'agenda de ' + nm
          : reasonFor(tid, s) || 'disponible toute la séance';
        return `<span class="cx-enc-chip ${cls}" style="border-color:${col};background:${col}22" title="${U.esc(note)}"><span class="dot" style="background:${col}"></span>${U.esc(nm)}${isM ? ' <span class="cx-agenda-ok">✓ agenda</span>' : ''}`
          + `<button type="button" class="cx-enc-rm" data-sid="${s.id}" data-tid="${tid}" title="retirer">&times;</button></span>`;
      }).join('') + (alt ? `<span class="cx-enc-chip alt"><span class="dot" style="background:#94a3b8"></span>${U.esc(alt)} <span class="muted">(hors liste)</span></span>` : '');

      const coveredNames = arr.filter((tid) => matched[tid]).map((tid) => (byT[tid] ? byT[tid].name : tid));
      const coveredTxt = coveredNames.length
        ? '<span class="cx-agenda-ok">✓ encadrement assuré : ' + U.esc(coveredNames.join(' + ')) + ' (dans son agenda)</span> ' : '';
      const pc = (PE.sourcesOfType('project').find((p) => p.id === s.projectId) || {}).color || '#999';
      const marks = anyMatched ? '<span class="badge ok" title="séance présente dans l\'agenda de l\'encadrant affecté">agenda&nbsp;✓</span> ' : '';
      const badgeCls = st.c === 'ok' ? 'ok' : st.c === 'danger' ? 'danger' : st.c === 'warn' ? 'warn' : '';
      // couleurs de la séance = celles des encadrants affectés : la largeur de la
      // case est partagée en bandes égales (une par encadrant) ; en autonomie : gris.
      const bandCols = arr.map((tid) => (byT[tid] ? byT[tid].color : '#999'));
      if (alt) bandCols.push('#94a3b8');
      const bands = isAutoEff || !bandCols.length ? ''
        : '<div class="cx-bands" title="' + U.esc(arr.map((tid) => (byT[tid] ? byT[tid].name : tid)).concat(alt ? [alt] : []).join(' + ')) + '">'
          + bandCols.map((c) => '<span style="background:' + c + '"></span>').join('') + '</div>';
      const n = bandCols.length;
      const tint = isAutoEff || !n ? ''
        : ' style="background:linear-gradient(to right,' + bandCols.map((c, i) => c + '38 ' + (i * 100 / n) + '% ' + ((i + 1) * 100 / n) + '%').join(',') + ')"';
      const cls = isAutoEff ? 'cx-neutral' + (isValid ? ' cx-autovalid' : '') : 'cx-' + st.c;
      return `<div class="cxblk ${cls}"${tint}>${bands}
        <div class="t" title="${U.esc(s.project + ' — ' + s.label)}"><span class="dot" style="background:${pc}"></span>${U.esc(s.label)} ${marks}<span class="badge ${badgeCls}">${st.t}</span></div>
        <div class="m">${U.esc(s.location || 'salle ?')} · ${U.fmtRange(s.start, s.end)}${comment ? ' · 💬 ' + U.esc(comment) : ''}</div>
        <div class="cx-disp">${coveredTxt}${avail || (coveredTxt ? '' : '<span class="muted">aucun encadrant éligible disponible</span>')}${blocked ? ' <span class="muted">— indispo :</span> ' + blocked : ''}</div>
        <div class="cx-enc">${encChips || '<span class="muted">—</span>'}
          <select class="cx-add" data-sid="${s.id}"><option value="">+ encadrant…</option>${addOptions(s)}</select></div>
        <div class="cx-ctrls">
          <button type="button" class="small cx-valid ${isValid ? 'primary' : ''}" data-sid="${s.id}" data-auto="${isAutoEff ? '1' : '0'}" title="${isAutoEff ? 'valider l\'autonomie : la séance est figée et compte comme couverte dans les décomptes' : 'verrouiller l\'encadrement : les encadrants ne bougent plus, même après un recalcul ou un rafraîchissement'}">${isValid ? (isAutoEff ? '✓ autonomie validée' : '✓ validé') : (isAutoEff ? 'valider l\'autonomie' : 'valider')}</button>
          <button type="button" class="small cx-auto ${isAuto ? 'primary' : ''}" data-sid="${s.id}" title="séance en autonomie : les étudiants travaillent seuls, aucun encadrant placé">${isAuto ? '✓ en autonomie' : 'en autonomie'}</button>
        </div>
      </div>`;
    }

    // date complète de la demi-journée, affichée au survol de la ligne
    function slotTitle(w, si) {
      const d = new Date(w.monday); d.setDate(d.getDate() + Math.floor(si / 2));
      const txt = d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
      return U.esc(txt + (si % 2 ? ' — après-midi' : ' — matin'));
    }

    function gridHTML() {
      // barre de défilement horizontale PERMANENTE au-dessus des colonnes (cx-hbar, synchronisée
      // avec la grille) ; seul le défilement vertical se fait dans la grille.
      return '<div class="cx-body"><div class="cx-hbar" id="cx-hbar" title="défilement horizontal (semaines)"><div></div></div>'
        + '<div class="cxc-scroll" id="cx-grid" data-keep-scroll="cal-grid"><div class="cxc">' + visWeeks.map((w) => {
        const col = cell[w.key] || {};
        return `<div class="cxw">
          <div class="cxw-h"><span><b>S${w.n}</b> ${w.label}</span>
            <button type="button" class="cxw-hide" data-k="${w.key}" title="masquer cette semaine">&times;</button></div>
          ${SLOTLBL.map((lb, si) => `<div class="cxh" title="${slotTitle(w, si)}">
            <div class="cxh-lab">${lb}</div>
            <div class="cxh-cells">${(col[si] || []).map(blockHTML).join('')}</div>
          </div>`).join('')}
        </div>`;
      }).join('') + '</div></div></div>';
    }

    root.innerHTML = `
      <div class="view-head">
        <h1>Calendrier</h1>
        <span class="sub">Une ligne par demi-journée (lun.–ven.) &middot; une colonne par semaine &middot; filtrable par projet et par encadrant &middot; d'après l'affectation courante</span>
        <span class="spacer" style="flex:1"></span>
        <button id="cx-csv" title="exporter l'affichage courant (filtres projets / encadrants / semaines) : une ligne par demi-journée, une colonne par semaine">Exporter CSV</button>
        <button id="cx-pdf" title="exporter l'affichage courant en tableau PDF (A4 paysage)">Exporter PDF</button>
      </div>
      <div class="panel">
        <div class="row wrap-tight" style="margin-bottom:6px">
          ${projects.length ? `<span class="muted">Projets :</span>
            ${projects.map((p) => `<button class="small projvis-btn ${visIds[p.id] ? 'primary' : ''}" data-pid="${p.id}"><span class="dot" style="background:${p.color}"></span> ${U.esc(p.name)}</button>`).join('')}
            <button class="small" id="cx-proj-all">tous</button>` : ''}
          <span class="spacer" style="flex:1"></span>
          ${weeks.length ? `<details class="cx-weeks"><summary>Semaines affichées (${visWeeks.length}/${weeks.length})</summary>
            <div class="cx-weeks-list">
              <button class="small" id="cx-wk-all">tout afficher</button>
              ${weeks.map((w) => `<label><input type="checkbox" class="cx-wk" data-k="${w.key}" ${hidden[w.key] ? '' : 'checked'} /> S${w.n} <span class="muted">${w.label}</span></label>`).join('')}
            </div></details>` : ''}
        </div>
        ${T.length || nAuto || nNone ? `<div class="row wrap-tight" style="margin-bottom:8px">
          <span class="muted">Encadrants :</span>
          ${T.map((t) => `<button class="small tv-btn ${!vt || visTea[t.id] ? 'primary' : ''}" data-tid="${t.id}" title="${!vt ? 'ne voir que le calendrier de ' : 'afficher / masquer le calendrier de '}${U.esc(t.name)}${!vt ? ' (Ctrl+clic : le masquer seulement)' : ''}"><span class="dot" style="background:${t.color}"></span> ${U.esc(t.name)}</button>`).join('')}
          <button class="small tv-btn ${!vt || visTea[AUTO_ID] ? 'primary' : ''}" data-tid="${AUTO_ID}" title="afficher / masquer les séances en autonomie (sans encadrant)${nAutoValid ? ' — dont ' + nAutoValid + ' validée' + (nAutoValid > 1 ? 's' : '') : ''}"><span class="dot" style="background:#94a3b8"></span> En autonomie (${nAuto})</button>
          <button class="small tv-btn ${!vt || visTea[NONE_ID] ? 'primary' : ''}" data-tid="${NONE_ID}" title="afficher / masquer les séances sans encadrant affecté (encadrement à faire)"><span class="dot" style="background:transparent;border:1.5px dashed var(--muted)"></span> Non affecté (${nNone})</button>
          <button class="small" id="cx-tea-all">tous</button>
          <button class="small" id="cx-tea-none">aucun</button>
        </div>` : ''}
        <p class="muted" style="margin:0 0 8px">
          <b>Couleur</b> = encadrant(s) affecté(s) (case partagée en bandes s'il y en a plusieurs) &nbsp;
          <span class="swatch" style="background:rgba(148,163,184,.55)"></span> en autonomie &nbsp;&middot;&nbsp;
          <b>Bord gauche</b> = statut :
          <span class="swatch" style="background:var(--ok)"></span> validé / agenda ✓
          <span class="swatch" style="background:var(--danger)"></span> manque / indispo
          <span class="swatch" style="background:var(--warn)"></span> partiel / hors équipe / à déplacer
          <span class="swatch" style="background:var(--accent)"></span> plusieurs encadrants dispos
        </p>
        ${!projects.length ? '<p class="muted">Ajoutez un agenda « projet ».</p>'
        : !sessions.length ? '<p class="muted">Aucune séance pour les projets / encadrants cochés.</p>'
          : !visWeeks.length ? '<p class="muted">Toutes les semaines sont masquées.</p>' : ''}
        ${offGrid ? `<p class="muted" style="margin:0">${offGrid} séance(s) hors lun.–ven. non affichée(s) ici.</p>` : ''}
      </div>
      ${projects.length && sessions.length && visWeeks.length ? gridHTML() : ''}`;

    wire(root);
    wireScroll(root);

    /* ---- export de l'affichage sous forme de tableau ----
       lignes = demi-journées, colonnes = semaines affichées, case = date + encadrant(s)
       ou « autonomie » (séances filtrées comme à l'écran). */
    const dayShort = ['lun.', 'mar.', 'mer.', 'jeu.', 'ven.'];
    const multiProj = new Set(sessions.map((s) => s.projectId)).size > 1;
    function exportModel() {
      return SLOTLBL.map((lb, si) => ({
        label: lb,
        cells: visWeeks.map((w) => {
          const d = new Date(w.monday); d.setDate(d.getDate() + Math.floor(si / 2));
          const items = ((cell[w.key] || {})[si] || []).map((s) => {
            const arr = assignments[s.id] || [];
            const alt = String((sch.altSup || {})[s.id] || '').trim();
            const who = arr.map((tid) => ({ name: byT[tid] ? byT[tid].name : tid, color: byT[tid] ? byT[tid].color : '#999' }));
            if (alt) who.push({ name: alt, color: '#94a3b8' });
            let kind = 'enc';
            if ((sch.toMove || {})[s.id]) kind = 'move';
            else if ((ev.noSup || []).indexOf(s.id) !== -1) kind = 'auto';
            else if (!who.length) kind = 'none';
            return { project: multiProj ? s.project : '', who: who, kind: kind, validated: !!(sch.validated || {})[s.id] };
          });
          return { date: d, items: items };
        })
      }));
    }
    const dateTxt = (d) => dayShort[d.getDay() - 1] + ' ' + d.getDate() + ' ' + MONTHS[d.getMonth()];
    const itemTxt = (it) => {
      const what = it.kind === 'auto' ? 'autonomie' : it.kind === 'move' ? 'à déplacer'
        : it.kind === 'none' ? 'non affecté' : it.who.map((x) => x.name).join(' + ');
      return (it.project ? it.project + ' : ' : '') + what;
    };
    function csvText() {
      const rows = exportModel().map((r) => [r.label].concat(r.cells.map((c) =>
        [dateTxt(c.date)].concat(c.items.map(itemTxt)).join('\n'))));
      return PE.exp.toCSV(['Demi-journée'].concat(visWeeks.map((w) => 'S' + w.n + ' (' + w.label + ')')), rows);
    }
    // exposé pour les tests e2e (window.api est figé par contextBridge)
    PE.calendarExport = { csv: csvText, html: () => exportHtml(exportModel()) };
    const csvBtn = root.querySelector('#cx-csv');
    if (csvBtn) csvBtn.addEventListener('click', async () => {
      if (!visWeeks.length) { PE.toast('Aucune semaine à exporter', 'err'); return; }
      const r = await window.api.saveText({ defaultName: 'calendrier-encadrement.csv', content: csvText() });
      if (r && r.ok) PE.toast('CSV enregistré', 'ok');
    });
    const pdfBtn = root.querySelector('#cx-pdf');
    if (pdfBtn) pdfBtn.addEventListener('click', async () => {
      if (!visWeeks.length) { PE.toast('Aucune semaine à exporter', 'err'); return; }
      const r = await window.api.savePdf({ html: exportHtml(exportModel()), defaultName: 'calendrier-encadrement.pdf' });
      if (r && r.ok) PE.toast('PDF enregistré', 'ok');
      else if (r && r.error) PE.toast(r.error, 'err');
    });
    // tableau HTML (PDF) : au plus PER_PAGE semaines par tableau pour rester lisible en A4 paysage
    function exportHtml(rows) {
      const PER_PAGE = 7;
      const esc = U.esc;
      const projNames = projects.filter((p) => visIds[p.id]).map((p) => p.name).join(', ');
      const filt = vt ? 'encadrants : ' + T.filter((t) => visTea[t.id]).map((t) => t.name)
        .concat(visTea[AUTO_ID] ? ['en autonomie'] : [], visTea[NONE_ID] ? ['non affecté'] : []).join(', ') : 'tous les encadrants';
      const itemHtml = (it) => {
        const dots = it.who.map((x) => '<span class="dot" style="background:' + x.color + '"></span>').join('');
        const what = it.kind === 'auto' ? '<i>autonomie</i>' : it.kind === 'move' ? '<i>à déplacer</i>'
          : it.kind === 'none' ? '<i>non affecté</i>' : it.who.map((x) => esc(x.name)).join(' + ');
        return '<div class="it ' + it.kind + '">' + dots + (it.project ? '<span class="pj">' + esc(it.project) + ' :</span> ' : '') + what
          + (it.validated ? ' <b class="v">✓</b>' : '') + '</div>';
      };
      const tables = [];
      for (let i = 0; i < visWeeks.length; i += PER_PAGE) {
        const ws = visWeeks.slice(i, i + PER_PAGE);
        tables.push('<table><thead><tr><th class="lab"></th>' + ws.map((w) => '<th>S' + w.n + '<br><span>' + esc(w.label) + '</span></th>').join('')
          + '</tr></thead><tbody>' + rows.map((r, ri) => '<tr class="' + (ri % 2 ? 'pm' : 'am') + '"><th class="lab">' + esc(r.label) + '</th>'
            + r.cells.slice(i, i + PER_PAGE).map((c) => '<td><div class="d">' + esc(dateTxt(c.date)) + '</div>' + c.items.map(itemHtml).join('') + '</td>').join('')
            + '</tr>').join('') + '</tbody></table>');
      }
      return '<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Calendrier d\'encadrement</title><style>'
        + '@page{size:A4 landscape;margin:10mm 10mm 14mm}'
        + 'body{font-family:"Segoe UI",Arial,sans-serif;color:#111827;font-size:9px;margin:0}'
        + 'h1{font-size:15px;margin:0 0 2px}p.sub{margin:0 0 8px;color:#6b7280;font-size:9px}'
        + 'table{width:100%;border-collapse:collapse;table-layout:fixed;page-break-after:always;margin-bottom:6px}table:last-of-type{page-break-after:auto}'
        + 'th,td{border:1px solid #cbd5e1;padding:3px 4px;vertical-align:top;text-align:left}'
        + 'thead th{background:#e8f0fe;font-size:10px;text-align:center}thead th span{font-weight:400;color:#475569;font-size:8px}'
        + 'th.lab{width:62px;background:#f1f5f9;font-size:9px;white-space:nowrap}'
        + 'tr.pm td{background:#fafbfc}td{height:46px}'
        + '.d{font-size:8px;color:#64748b;margin-bottom:2px;font-weight:600}'
        + '.it{margin:1px 0;line-height:1.25}.it .pj{color:#6b7280}.it.auto,.it.none,.it.move{color:#64748b}.it.none{color:#b91c1c}'
        + '.dot{display:inline-block;width:7px;height:7px;border-radius:50%;margin-right:2px;vertical-align:middle}.v{color:#15803d}'
        + '</style></head><body><h1>Calendrier d\'encadrement</h1><p class="sub">Projets : ' + esc(projNames || '—') + ' &middot; ' + esc(filt)
        + ' &middot; ' + visWeeks.length + ' semaine(s) &middot; édité le ' + new Date().toLocaleDateString('fr-FR') + '</p>'
        + tables.join('') + '</body></html>';
    }
  }

  /* Barre horizontale du haut <-> défilement horizontal de la grille. La grille est en
     overflow-x:hidden (pas de barre en bas) : la molette horizontale / Maj+molette sont
     relayées vers la barre. */
  function wireScroll(root) {
    const grid = root.querySelector('#cx-grid');
    const bar = root.querySelector('#cx-hbar');
    if (!grid || !bar) return;
    const spacer = bar.firstElementChild;
    const fit = () => {
      // largeur utile = contenu de la grille (+ l'écart dû à la barre verticale de la grille)
      spacer.style.width = (grid.scrollWidth + Math.max(0, bar.clientWidth - grid.clientWidth)) + 'px';
      if (bar.scrollLeft !== grid.scrollLeft) bar.scrollLeft = grid.scrollLeft;
    };
    bar.addEventListener('scroll', () => { if (grid.scrollLeft !== bar.scrollLeft) grid.scrollLeft = bar.scrollLeft; });
    grid.addEventListener('scroll', () => { if (bar.scrollLeft !== grid.scrollLeft) bar.scrollLeft = grid.scrollLeft; });
    grid.addEventListener('wheel', (e) => {
      if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
        bar.scrollLeft += (e.deltaX || e.deltaY);
        e.preventDefault();
      }
    }, { passive: false });
    fit();
    requestAnimationFrame(fit); // après la restauration du défilement par PE.rerender
    if (typeof ResizeObserver !== 'undefined') new ResizeObserver(fit).observe(grid);
  }

  function wire(root) {
    const sch = PE.state.scheduling;
    const cal = PE.state.calendar || (PE.state.calendar = { hiddenWeeks: [], visibleTeachers: null });
    const done = () => { PE.save(); PE.rerender(); };

    root.querySelectorAll('.projvis-btn').forEach((b) => b.addEventListener('click', () => {
      const pid = b.dataset.pid;
      const allIds = PE.sourcesOfType('project').map((p) => p.id);
      let vis = Array.isArray(sch.visibleProjects) ? sch.visibleProjects.slice() : allIds.slice();
      const i = vis.indexOf(pid);
      if (i === -1) vis.push(pid); else vis.splice(i, 1);
      sch.visibleProjects = (vis.length === allIds.length && allIds.every((x) => vis.indexOf(x) !== -1)) ? null : vis;
      done();
    }));
    const pa = root.querySelector('#cx-proj-all');
    if (pa) pa.addEventListener('click', () => { sch.visibleProjects = null; done(); });

    // Depuis « tous », un clic ISOLE l'encadrant (ou « En autonomie ») : on ne voit
    // que lui. Ensuite chaque clic ajoute / retire un encadrant. Ctrl/Maj/Cmd + clic
    // depuis « tous » décoche seulement celui-ci (tous les autres restent).
    root.querySelectorAll('.tv-btn').forEach((b) => b.addEventListener('click', (e) => {
      const tid = b.dataset.tid;
      const allIds = PE.teacherModels().map((t) => t.id).concat(AUTO_ID, NONE_ID);
      let vis;
      if (!Array.isArray(cal.visibleTeachers)) {
        vis = (e.ctrlKey || e.shiftKey || e.metaKey) ? allIds.filter((x) => x !== tid) : [tid];
      } else {
        vis = cal.visibleTeachers.slice();
        const i = vis.indexOf(tid);
        if (i === -1) vis.push(tid); else vis.splice(i, 1);
      }
      cal.visibleTeachers = (vis.length === allIds.length && allIds.every((x) => vis.indexOf(x) !== -1)) ? null : vis;
      done();
    }));
    const ta = root.querySelector('#cx-tea-all');
    if (ta) ta.addEventListener('click', () => { cal.visibleTeachers = null; done(); });
    const tn = root.querySelector('#cx-tea-none');
    if (tn) tn.addEventListener('click', () => { cal.visibleTeachers = []; done(); });

    const toggleWeek = (k, hide) => {
      cal.hiddenWeeks = cal.hiddenWeeks || [];
      const i = cal.hiddenWeeks.indexOf(k);
      if (hide && i === -1) cal.hiddenWeeks.push(k);
      if (!hide && i !== -1) cal.hiddenWeeks.splice(i, 1);
    };
    root.querySelectorAll('.cx-wk').forEach((cb) => cb.addEventListener('change', () => { toggleWeek(cb.dataset.k, !cb.checked); done(); }));
    root.querySelectorAll('.cxw-hide').forEach((b) => b.addEventListener('click', () => { toggleWeek(b.dataset.k, true); done(); }));
    const wa = root.querySelector('#cx-wk-all');
    if (wa) wa.addEventListener('click', () => { cal.hiddenWeeks = []; done(); });

    root.querySelectorAll('.cx-add').forEach((sel) => sel.addEventListener('change', () => {
      if (!sel.value) return;
      PE.sched.addTeacher(sel.dataset.sid, sel.value);
      done();
    }));
    root.querySelectorAll('.cx-enc-rm').forEach((b) => b.addEventListener('click', () => {
      PE.sched.removeTeacher(b.dataset.sid, b.dataset.tid);
      done();
    }));
    root.querySelectorAll('.cx-valid').forEach((b) => b.addEventListener('click', () => {
      PE.sched.toggleValidated(b.dataset.sid, b.dataset.auto === '1');
      done();
    }));
    root.querySelectorAll('.cx-auto').forEach((b) => b.addEventListener('click', () => {
      const sid = b.dataset.sid;
      PE.sched.setAutonome(sid, !(sch.noSup || {})[sid]);
      done();
    }));
    root.querySelectorAll('.cx-tomove-btn').forEach((b) => b.addEventListener('click', () => {
      PE.sched.toggleToMove(b.dataset.sid);
      done();
    }));
  }

  PE.views.calendar = { render: render };
})();
