'use strict';

/* End-to-end smoke test, run inside the real app with `electron . --smoke`
   (see README > Verification). Exercises every tab and feature through the
   real IPC + renderer, headless. Kept out of main.js so the production
   window-creation code stays short; this module is only ever require()'d
   when --smoke is passed. */

const path = require('path');
const fs = require('fs');
const APP_ROOT = path.join(__dirname, '..');

function attach(win, deps) {
  const app = deps.app;
  const BrowserWindow = deps.BrowserWindow;

  win.webContents.on('console-message', (_e, lvl, msg) => {
    if (lvl >= 2) console.log('SMOKE-CONSOLE[' + lvl + '] ' + msg);
  });
  win.webContents.once('did-finish-load', async () => {
    try {
      await new Promise((r) => setTimeout(r, 2000));
      const probe = await win.webContents.executeJavaScript(
        'JSON.stringify({ hasPE: !!window.PE, tab: window.PE && window.PE.state && window.PE.state.ui.tab,' +
        ' views: window.PE && Object.keys(window.PE.views || {}),' +
        ' viewChildren: document.getElementById("view").children.length,' +
        ' tabsWired: document.querySelectorAll(".tab").length, errors: window.__errors })'
      );
      console.log('SMOKE-PROBE ' + probe);
      // exercise each tab
      for (const t of ['planning', 'common', 'scheduling', 'sources']) {
        await win.webContents.executeJavaScript('window.PE.setTab(' + JSON.stringify(t) + ')');
        await new Promise((r) => setTimeout(r, 250));
        const st = await win.webContents.executeJavaScript(
          'JSON.stringify({ tab: ' + JSON.stringify(t) + ', children: document.getElementById("view").children.length, errors: window.__errors.length })'
        );
        console.log('SMOKE-TAB ' + st);
      }
      // end-to-end: feed the sample calendars through the real IPC + views
      const rd = (f) => fs.readFileSync(path.join(APP_ROOT, 'samples', f), 'utf8');
      const e2e = {
        martin: rd('enseignant-martin.ics'),
        durand: rd('enseignant-durand.ics'),
        projet: rd('projet-encadrement.ics')
      };
      await win.webContents.executeJavaScript(`(async () => {
        const PE = window.PE;
        PE.state.range.from = '2026-09-01'; PE.state.range.to = '2027-01-31';
        const mk = (name, type, txt, i) => ({ id: PE.util.uid(), name, type,
          enabled: true, color: PE.util.color(i),
          feeds: [{ id: PE.util.uid(), url: '', pasted: txt, events: [], error: null, lastSync: null }],
          events: [], error: null, lastSync: null });
        PE.state.sources = [
          mk('Martin', 'teacher', ${JSON.stringify(e2e.martin)}, 0),
          mk('Durand', 'teacher', ${JSON.stringify(e2e.durand)}, 1),
          mk('Projet projet-encadrement', 'project', ${JSON.stringify(e2e.projet)}, 2)
        ];
        await PE.refreshAll();
      })()`);
      await new Promise((r) => setTimeout(r, 800));
      const e2eProbe = await win.webContents.executeJavaScript(
        'JSON.stringify({ evTotal: window.PE.enabledEvents().length,' +
        ' sessions: window.PE.sessions().length,' +
        ' srcErrors: window.PE.state.sources.map((s) => s.error).filter(Boolean) })'
      );
      console.log('SMOKE-E2E-LOAD ' + e2eProbe);
      await win.webContents.executeJavaScript('window.PE.setTab("scheduling")');
      await new Promise((r) => setTimeout(r, 300));
      const auto = await win.webContents.executeJavaScript(
        'document.querySelector("#o-run").click();' +
        'new Promise((res) => setTimeout(() => res(JSON.stringify({' +
        ' rows: document.querySelectorAll("table.grid:last-of-type tbody tr").length,' +
        ' unfilled: document.querySelectorAll("table.grid:last-of-type tbody tr.unfilled").length,' +
        ' choice: document.querySelectorAll("table.grid:last-of-type tbody tr.choice").length,' +
        ' load: window.PE.state.scheduling.lastResult && window.PE.state.scheduling.lastResult.load,' +
        ' errors: window.__errors.length })), 400))'
      );
      console.log('SMOKE-E2E-AUTO ' + auto);

      // per-project team: tick only Durand's checkbox via the UI, re-run, expect gaps
      const team = await win.webContents.executeJavaScript(`(() => {
        const PE = window.PE;
        const durand = PE.state.sources.find((s) => s.name === 'Durand');
        const cb = document.querySelector('.team-on[data-tid="' + durand.id + '"]');
        const before = { checkboxes: document.querySelectorAll('.team-on').length,
          wDisabledBefore: (document.querySelector('.team-w[data-tid="' + durand.id + '"]') || {}).disabled };
        cb.checked = true; cb.dispatchEvent(new Event('change'));
        return new Promise((res) => setTimeout(() => {
          document.querySelector('#o-run').click();
          setTimeout(() => {
            const lr = PE.state.scheduling.lastResult;
            const asg = Object.values(lr.assignments);
            res(JSON.stringify(Object.assign(before, {
              wEnabledAfter: !(document.querySelector('.team-w[data-tid="' + durand.id + '"]') || {}).disabled,
              onlyDurand: asg.every((a) => a.every((t) => t === durand.id)),
              unfilled: lr.unfilled.length,
              errors: window.__errors.length
            })));
          }, 400);
        }, 200));
      })()`);
      console.log('SMOKE-E2E-TEAM ' + team);

      // swap the proposed encadrant on the first still-filled row
      const swap = await win.webContents.executeJavaScript(`(() => {
        const PE = window.PE;
        PE.state.scheduling.teams = {};
        PE.rerender();
        document.querySelector('#o-run').click();
        return new Promise((res) => setTimeout(() => {
          const sel = document.querySelector('table.grid:last-of-type select.swap');
          if (!sel) return res(JSON.stringify({ found: false }));
          const before = sel.value;
          const alt = Array.from(sel.options).map((o) => o.value)
            .find((v) => v && v !== before && v !== '__rm__');
          let changed = false;
          if (alt) { sel.value = alt; sel.dispatchEvent(new Event('change')); changed = true; }
          setTimeout(() => res(JSON.stringify({ found: true, before, alt, changed, errors: window.__errors.length })), 300);
        }, 400));
      })()`);
      console.log('SMOKE-E2E-SWAP ' + swap);

      // repartition view switch: par projet / par encadrant
      const views = await win.webContents.executeJavaScript(`(async () => {
        const out = {};
        for (const v of ['project', 'teacher', 'session']) {
          const btn = document.querySelector('.viewbtn[data-view="' + v + '"]');
          btn.click();
          await new Promise((r) => setTimeout(r, 200));
          out[v] = { groups: document.querySelectorAll('.grp-head').length,
            tables: document.querySelectorAll('.panel table.grid').length,
            stored: window.PE.state.scheduling.view };
        }
        out.errors = window.__errors.length;
        return JSON.stringify(out);
      })()`);
      console.log('SMOKE-E2E-VIEWS ' + views);

      // per-project balance sheet (still on the scheduling tab)
      const bilan = await win.webContents.executeJavaScript(`(() => {
        const t = Array.from(document.querySelectorAll('h2')).find((h) => h.textContent.indexOf('Bilan par projet') !== -1);
        const table = t ? t.parentElement.querySelector('table.grid') : null;
        const rows = table ? Array.from(table.querySelectorAll('tbody tr'))
          .map((tr) => Array.from(tr.children).map((td) => td.textContent.replace(/\\s+/g, ' ').trim())) : null;
        return JSON.stringify({ hasBilan: !!t, rows: rows, errors: window.__errors.length });
      })()`);
      console.log('SMOKE-E2E-BILAN ' + bilan);

      // "Equilibre des encadrants par projet" : lignes seances/heures, live
      const balance = await win.webContents.executeJavaScript(`(async () => {
        const PE = window.PE;
        PE.state.scheduling.teams = {}; PE.state.scheduling.toMove = {};
        PE.state.scheduling.balanceMetric = 'hours'; PE.rerender();
        document.querySelector('#o-run').click(); await new Promise((r) => setTimeout(r, 400));
        const h = Array.from(document.querySelectorAll('h2')).find((x) => x.textContent.indexOf('Equilibre des encadrants') !== -1);
        const panel = h && h.closest('.panel');
        const rows = panel ? Array.from(panel.querySelectorAll('.bal-row')) : [];
        const texts = rows.map((r) => r.querySelector('.bal-fig').textContent.replace(/\\s+/g, ' ').trim());
        const hasBars = rows.every((r) => r.querySelector('.loadbar > span'));
        const figFormat = texts.length > 0 && texts.every((t) => /\\d+ séances? · [\\d.,]+ h/.test(t));
        // toggle -> seances, la 1re barre change de largeur
        const w0 = rows[0] && rows[0].querySelector('.loadbar > span').style.width;
        document.querySelector('.bal-metric-btn[data-metric="sessions"]').click();
        await new Promise((r) => setTimeout(r, 200));
        const stored = PE.state.scheduling.balanceMetric;
        // reaffecter apres un retrait -> le total d'heures d'un encadrant bouge
        const beforeSwap = (panel && panel.querySelector('.bal-row .bal-fig')) ? panel.querySelector('.bal-row .bal-fig').textContent : '';
        document.querySelector('.bal-metric-btn[data-metric="hours"]').click();
        await new Promise((r) => setTimeout(r, 200));
        return JSON.stringify({
          hasPanel: !!panel, nRows: rows.length, hasBars: hasBars, figFormat: figFormat,
          firstFig: texts[0] || '', metricStored: stored, w0: w0,
          errors: window.__errors.length
        });
      })()`);
      console.log('SMOKE-E2E-BALANCE ' + balance);

      // weight-driven distribution + "sans encadrant" weight column (fully-free team)
      const weights = await win.webContents.executeJavaScript(`(() => {
        const PE = window.PE;
        const proj = PE.state.sources.find((s) => s.type === 'project');
        const M = PE.state.sources.find((s) => s.name === 'Martin');
        const D = PE.state.sources.find((s) => s.name === 'Durand');
        // free both teachers so the weights actually drive the split
        M.feeds[0].pasted = 'BEGIN:VCALENDAR\\nVERSION:2.0\\nPRODID:-//x//EN\\nEND:VCALENDAR';
        D.feeds[0].pasted = M.feeds[0].pasted; M.events = []; D.events = [];
        PE.state.scheduling.teams = { [proj.id]: {
          [M.id]: { on: true, w: 3 }, [D.id]: { on: true, w: 1 }, __nosup__: { on: true, w: 2 }
        } };
        PE.rerender();
        const nosupCell = document.querySelector('.team-on[data-tid="__nosup__"]');
        document.querySelector('#o-run').click();
        return new Promise((res) => setTimeout(() => {
          const lr = PE.state.scheduling.lastResult;
          const asg = Object.values(lr.assignments);
          const m = asg.filter((a) => a[0] === M.id).length;
          const d = asg.filter((a) => a[0] === D.id).length;
          res(JSON.stringify({
            nosupColumn: !!nosupCell,
            nosupCount: (lr.noSup || []).length,
            unsupHours: lr.unsupHours && lr.unsupHours[proj.id],
            targetM: lr.target && Math.round(lr.target[M.id] || 0),
            targetD: lr.target && Math.round(lr.target[D.id] || 0),
            staffed: { M: m, D: d },
            mAboutTripleD: m >= d * 2 && m + d === 6,
            errors: window.__errors.length
          }));
        }, 500));
      })()`);
      console.log('SMOKE-E2E-WEIGHTS ' + weights);
      await win.webContents.executeJavaScript(`(async () => {
        const PE = window.PE;
        PE.state.scheduling.teams = {}; PE.state.scheduling.lastResult = null;
        const M = PE.state.sources.find((s) => s.name === 'Martin');
        const D = PE.state.sources.find((s) => s.name === 'Durand');
        M.feeds[0].pasted = ${JSON.stringify(e2e.martin)}; D.feeds[0].pasted = ${JSON.stringify(e2e.durand)};
        await PE.refreshAll();
      })()`);

      // partial supervision + explicit "sans encadrant"
      const nosup = await win.webContents.executeJavaScript(`(() => {
        const PE = window.PE;
        const proj = PE.state.sources.find((s) => s.type === 'project');
        proj.supervision = 'partial';
        proj.unsupHours = 8;
        PE.state.scheduling.view = 'session';
        PE.rerender();
        document.querySelector('#o-run').click();
        return new Promise((res) => setTimeout(() => {
          const lr = PE.state.scheduling.lastResult;
          const before = { autoNoSup: (lr.noSup || []).length, unfilled: lr.unfilled.length };
          const cb = document.querySelector('.nosup-cb');
          const sid = cb.dataset.sid;
          cb.checked = true; cb.dispatchEvent(new Event('change'));
          setTimeout(() => {
            res(JSON.stringify(Object.assign(before, {
              declaredSid: sid,
              nosupRows: document.querySelectorAll('table.grid tr.nosup').length,
              explicitStored: !!PE.state.scheduling.noSup[sid],
              errors: window.__errors.length
            })));
          }, 350);
        }, 400));
      })()`);
      console.log('SMOKE-E2E-NOSUP ' + nosup);

      // Repartition des seances : nom du jour, "a deplacer", projets visibles, filtre "difficiles"
      const repart = await win.webContents.executeJavaScript(`(async () => {
        const PE = window.PE;
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        const repPanel = () => Array.from(document.querySelectorAll('.panel'))
          .find((p) => (p.querySelector('h2') || {}).textContent && p.querySelector('h2').textContent.indexOf('Repartition des seances') !== -1);
        const repRows = () => repPanel() ? repPanel().querySelectorAll('table.grid tbody tr').length : -1;

        PE.state.scheduling.toMove = {}; PE.state.scheduling.visibleProjects = null;
        PE.state.scheduling.hardOnly = false; PE.state.scheduling.view = 'session';
        PE.state.scheduling.teams = {}; PE.state.scheduling.locked = {}; PE.state.scheduling.noSup = {};
        PE.state.scheduling.lastResult = null; PE.setTab('scheduling'); PE.rerender();
        document.querySelector('#o-run').click(); await wait(400);

        const firstDateCell = repPanel() && repPanel().querySelector('table.grid tbody tr td');
        const dayCell = firstDateCell ? firstDateCell.textContent.trim() : '';
        const rowsBefore = repRows();

        // "Seances" total du bilan par projet (colonne 2), avant / apres marquage
        const bilanSeances = () => {
          const h = Array.from(document.querySelectorAll('h2')).find((x) => x.textContent.indexOf('Bilan par projet') !== -1);
          const tb = h && h.parentElement.querySelector('table.grid tbody');
          if (!tb) return -1;
          return Array.from(tb.querySelectorAll('tr')).reduce((n, tr) => {
            if (/total/i.test(tr.textContent) && tr.style.fontWeight) return n; // ligne Total
            const c = tr.children[1];
            return n + (c ? (parseInt(c.textContent, 10) || 0) : 0);
          }, 0);
        };
        const bilanSeancesBefore = bilanSeances();
        const rowsInBilanSeance = (html) => {
          const m = html.split('Bilan par seance')[1];
          const seg = m ? m.split('</table>')[0] : '';
          return (seg.match(/<tr>/g) || []).length;
        };
        const repRowsBefore = rowsInBilanSeance(PE.views.scheduling._report());

        const moveBtn = repPanel() && repPanel().querySelector('.tomove-btn');
        const sid = moveBtn && moveBtn.dataset.sid;
        moveBtn && moveBtn.click(); await wait(200);
        const marked = !!(PE.state.scheduling.toMove && PE.state.scheduling.toMove[sid]);
        document.querySelector('#o-run').click(); await wait(400);   // re-run: toMove ignore par l'auto, mais reste visible dans les bilans
        const lr = PE.state.scheduling.lastResult;
        const bilanSeancesAfter = bilanSeances();
        // rapport PDF : la seance "a deplacer" reste listee dans "Bilan par seance"
        const repRowsAfter = rowsInBilanSeance(PE.views.scheduling._report());
        const reportHasADeplacer = PE.views.scheduling._report().indexOf('a deplacer') !== -1;

        const pv = repPanel() && repPanel().querySelector('.projvis-btn');
        const pid = pv && pv.dataset.pid;
        pv && pv.click(); await wait(200);
        const projHidden = Array.isArray(PE.state.scheduling.visibleProjects) &&
          PE.state.scheduling.visibleProjects.indexOf(pid) === -1;
        const rowsWhenHidden = repRows();
        document.querySelector('#projvis-all').click(); await wait(200);
        document.querySelector('#hardonly-tgl').click(); await wait(200);
        const hardRows = repRows();
        document.querySelector('#hardonly-tgl').click(); await wait(200); // back to all rows

        // comment / autre encadrant / validation par encadrant / encadrement valide
        const rows2 = repPanel().querySelectorAll('table.grid tbody tr');
        const rw = rows2[3] || rows2[0];
        const rsid = (rw.querySelector('.tomove-btn') || {}).dataset ? rw.querySelector('.tomove-btn').dataset.sid : null;
        const cta = rw.querySelector('.sess-comment');
        cta.value = 'a caler avec le vacataire'; cta.dispatchEvent(new Event('change')); await wait(150);
        const alt = rw.querySelector('.alt-sup');
        alt.value = 'M. Externe'; alt.dispatchEvent(new Event('change')); await wait(200);
        const rw2 = repPanel().querySelectorAll('table.grid tbody tr')[3];
        const lockBtn = rw2 && rw2.querySelector('.enc-lock');
        const lockTid = lockBtn && lockBtn.dataset.tid;
        lockBtn && lockBtn.click(); await wait(200);
        const rw3 = repPanel().querySelectorAll('table.grid tbody tr')[3];
        const valBtn = rw3 && rw3.querySelector('.validate-btn');
        valBtn && valBtn.click(); await wait(200);
        document.querySelector('#o-run').click(); await wait(400);
        const sc = PE.state.scheduling;

        return JSON.stringify({
          dayName: /^(lun|mar|mer|jeu|ven|sam|dim)\\.?\\s\\d\\d\\/\\d\\d\\/\\d{4} · S\\d/i.test(dayCell),
          dayCell: dayCell,
          moveBtn: !!moveBtn, marked: marked,
          moveExcluded: sid ? (lr.assignments[sid] || []).length === 0 : null,
          inToMove: sid ? (lr.toMove || []).indexOf(sid) !== -1 : null,
          projHidden: projHidden, rowsBefore: rowsBefore, rowsWhenHidden: rowsWhenHidden, hardRows: hardRows,
          bilanSeancesKept: bilanSeancesBefore === bilanSeancesAfter && bilanSeancesBefore > 0,
          reportBilanSeanceKept: repRowsBefore === repRowsAfter && repRowsBefore > 0,
          reportHasADeplacer: reportHasADeplacer,
          hardOnlyStored: PE.state.scheduling.hardOnly === false,
          commentStored: rsid ? sc.comment[rsid] === 'a caler avec le vacataire' : null,
          altStored: rsid ? sc.altSup[rsid] === 'M. Externe' : null,
          encLocked: rsid && lockTid ? (sc.locked[rsid] || []).indexOf(lockTid) !== -1 : null,
          validated: rsid ? sc.validated[rsid] === true : null,
          validatedFrozen: rsid ? JSON.stringify((PE.state.scheduling.lastResult.assignments[rsid] || []).sort()) === JSON.stringify((sc.locked[rsid] || []).slice().sort()) : null,
          errors: window.__errors.length
        });
      })()`);
      console.log('SMOKE-E2E-REPART ' + repart);

      // séance présente dans l'agenda de l'encadrant affecté -> nom surligné vert.
      // Il faut intitulés qui CORRESPONDENT (sous-ensemble de segments entre
      // tirets, ordre libre, casse ignorée, >= 2 en commun) + recouvrement horaire.
      const agenda = await win.webContents.executeJavaScript(`(async () => {
        const PE = window.PE;
        PE.state.scheduling.toMove = {}; PE.state.scheduling.validated = {};
        PE.state.scheduling.altSup = {}; PE.state.scheduling.locked = {};
        PE.setTab('scheduling'); PE.rerender();
        document.querySelector('#o-run').click(); await new Promise((r) => setTimeout(r, 400));
        const card = document.querySelector('#view');
        const sw = card.querySelector('table.grid tbody tr select.swap');
        if (!sw) return JSON.stringify({ found: false });
        const sid = sw.dataset.sid; const tid = sw.dataset.old;
        const sess = PE.sessions().find((x) => x.id === sid);
        const src = PE.state.sources.find((x) => x.id === tid);
        const isMatched = () => !!document.querySelector('#view select.swap[data-sid="' + sid + '"][data-old="' + tid + '"]').classList.contains('matched');
        const before = isMatched();
        const seg = String(sess.label).split(/[-–—]/).map((x) => x.trim()).filter(Boolean); // >= 3 segments
        // même créneau mais un seul segment -> pas de vert (il en faut >= 2)
        const ev0 = { start: sess.start, end: sess.end, summary: seg[0] };
        (src.events = src.events || []).push(ev0);
        PE.rerender(); await new Promise((r) => setTimeout(r, 200));
        const oneSegNoMatch = isMatched();
        // 2 segments dans le désordre mais décalé de 5 h -> pas de recouvrement -> pas de vert
        const shift = 5 * 3600000;
        src.events.push({
          start: new Date(+new Date(sess.start) + shift).toISOString(),
          end: new Date(+new Date(sess.end) + shift).toISOString(),
          summary: seg[2] + ' - ' + seg[0]
        });
        PE.rerender(); await new Promise((r) => setTimeout(r, 200));
        const titleOkNoOverlap = isMatched();
        // même créneau + sous-ensemble de segments dans le désordre / MAJUSCULES -> vert
        ev0.summary = (seg[2] + '  —  ' + seg[0]).toUpperCase();
        PE.rerender(); await new Promise((r) => setTimeout(r, 200));
        const card2 = document.querySelector('#view');
        const row = card2.querySelector('select.swap[data-sid="' + sid + '"][data-old="' + tid + '"]');
        const tr = row && row.closest('tr');
        return JSON.stringify({
          found: true, matchedBefore: before,
          oneSegNoMatch: oneSegNoMatch === false,
          titleOkNoOverlapNoMatch: titleOkNoOverlap === false,
          selMatched: !!(row && row.classList.contains('matched')),
          nameNote: !!(tr && /dans son agenda/.test(tr.textContent)),
          rowNotRed: !!(tr && !tr.classList.contains('unfilled')),
          statusAgenda: !!(tr && /agenda/.test(tr.lastElementChild.textContent)),
          errors: window.__errors.length
        });
      })()`);
      console.log('SMOKE-E2E-AGENDA ' + agenda);

      // séance présente dans l'agenda d'un encadrant -> affectée d'office (et verrouillée) ;
      // un retrait manuel est respecté ; le ré-ajout manuel rétablit l'affectation.
      const autoAff = await win.webContents.executeJavaScript(`(async () => {
        const PE = window.PE; const sch = PE.state.scheduling;
        sch.toMove = {}; sch.validated = {}; sch.noSup = {}; sch.altSup = {}; sch.locked = {}; sch.agendaOptOut = {};
        sch.lastResult = null;
        const sess = PE.sessions()[0];
        const tea = PE.sourcesOfType('teacher').filter((s) => s.enabled !== false);
        if (!sess || !tea.length) return JSON.stringify({ found: false });
        const src = tea[tea.length - 1]; const tid = src.id;
        const saved = src.events;
        src.events = [{ start: sess.start, end: sess.end, summary: sess.label }];
        const has = () => (PE.assignments()[sess.id] || []).indexOf(tid) !== -1;
        const isLocked = () => ((sch.locked[sess.id]) || []).indexOf(tid) !== -1;
        PE.setTab('scheduling'); PE.rerender(); await new Promise((r) => setTimeout(r, 250));
        const sel = () => document.querySelector('#view select.swap[data-sid="' + sess.id + '"][data-old="' + tid + '"]');
        const autoAssigned = has(); const autoLocked = isLocked();
        const green = !!(sel() && sel().classList.contains('matched'));
        // l'affectation automatique garde l'encadrant de l'agenda
        document.querySelector('#o-run').click(); await new Promise((r) => setTimeout(r, 300));
        const keptAfterRun = has();
        // retrait manuel -> n'est pas réaffecté
        sel().value = '__rm__'; sel().dispatchEvent(new Event('change')); await new Promise((r) => setTimeout(r, 250));
        const removedStays = !has();
        // ré-ajout manuel -> revient
        PE.sched.addTeacher(sess.id, tid); PE.save(); PE.rerender(); await new Promise((r) => setTimeout(r, 200));
        const readded = has() && isLocked();
        // séance en autonomie déclarée -> pas d'affectation d'office
        PE.sched.setAutonome(sess.id, true); PE.rerender(); await new Promise((r) => setTimeout(r, 200));
        const autonomyNoAuto = !has();
        PE.sched.setAutonome(sess.id, false);
        // autonomie héritée (sans retrait explicite) alors que l'agenda contient la séance -> l'agenda fait foi
        sch.agendaOptOut = {}; sch.noSup[sess.id] = true; sch.validated[sess.id] = true;
        PE.rerender(); await new Promise((r) => setTimeout(r, 200));
        const agendaOverridesAutonomy = has() && !sch.noSup[sess.id] && !sch.validated[sess.id];
        src.events = saved;
        sch.locked = {}; sch.noSup = {}; sch.validated = {}; sch.agendaOptOut = {}; sch.lastResult = null;
        PE.save(); PE.rerender(); await new Promise((r) => setTimeout(r, 150));
        document.querySelector('#o-run').click(); await new Promise((r) => setTimeout(r, 300)); // rétablit une affectation pour la suite
        return JSON.stringify({ found: true, autoAssigned: autoAssigned, autoLocked: autoLocked, green: green,
          keptAfterRun: keptAfterRun, removedStays: removedStays, readded: readded, autonomyNoAuto: autonomyNoAuto,
          agendaOverridesAutonomy: agendaOverridesAutonomy,
          errors: window.__errors.length });
      })()`);
      console.log('SMOKE-E2E-AUTOAFF ' + autoAff);

      // Périodes communes : seuls les agendas actifs sont proposés
      const commonActive = await win.webContents.executeJavaScript(`(async () => {
        const PE = window.PE;
        const first = PE.sortedSources()[0];
        if (!first) return JSON.stringify({ found: false });
        const was = first.enabled;
        PE.state.common.selected = [first.id];
        first.enabled = false;
        PE.setTab('common'); PE.rerender(); await new Promise((r) => setTimeout(r, 200));
        const ids = Array.from(document.querySelectorAll('#view .cm-src')).map((c) => c.value);
        const hidden = ids.indexOf(first.id) === -1;
        const pruned = PE.state.common.selected.indexOf(first.id) === -1;
        first.enabled = was;
        PE.rerender(); await new Promise((r) => setTimeout(r, 150));
        const ids2 = Array.from(document.querySelectorAll('#view .cm-src')).map((c) => c.value);
        return JSON.stringify({ found: true, hidden: hidden, pruned: pruned, backWhenEnabled: ids2.indexOf(first.id) !== -1 });
      })()`);
      console.log('SMOKE-E2E-COMMONACTIVE ' + commonActive);

      // onglet Calendrier (concept C) : grille + édition en ligne synchronisée avec Affectation
      const calendar = await win.webContents.executeJavaScript(`(async () => {
        const PE = window.PE; const sch = PE.state.scheduling;
        sch.toMove = {}; sch.validated = {}; sch.noSup = {}; sch.altSup = {}; sch.locked = {};
        sch.visibleProjects = null; PE.state.calendar = { hiddenWeeks: [], visibleTeachers: null };
        PE.setTab('calendar'); PE.rerender(); await new Promise((r) => setTimeout(r, 250));
        const card = document.getElementById('view');
        const cols0 = card.querySelectorAll('.cxw').length;
        const blocks = card.querySelectorAll('.cxblk').length;
        const firstBlk = card.querySelector('.cxblk');
        const blkText = firstBlk ? firstBlk.querySelector('.m').textContent : '';

        // filtre "par encadrant" : "aucun" puis un encadrant précis ne garde
        // que ses séances ; "tous" restaure tout.
        const teaBtns = Array.from(card.querySelectorAll('.tv-btn'));
        let teacherFilterOk = null, teacherFilterRestored = null;
        if (teaBtns.length) {
          document.querySelector('#cx-tea-none').click(); await new Promise((r) => setTimeout(r, 200));
          const pickTid = teaBtns[0].dataset.tid;
          document.querySelector('.tv-btn[data-tid="' + pickTid + '"]').click(); await new Promise((r) => setTimeout(r, 200));
          const blocksNow = Array.from(document.querySelectorAll('.cxblk')).filter((b) => !b.classList.contains('cx-tomove'));
          teacherFilterOk = blocksNow.length > 0 && blocksNow.every((b) => Array.from(b.querySelectorAll('.cx-enc-rm')).some((r) => r.dataset.tid === pickTid));
          document.querySelector('#cx-tea-all').click(); await new Promise((r) => setTimeout(r, 200));
          teacherFilterRestored = document.querySelectorAll('.cxblk').length === blocks;
        }

        // parité avec l'Affectation : la séance "agenda ✓" mise en place par
        // SMOKE-E2E-AGENDA doit apparaître ici aussi, en vert, jamais en indispo/manque.
        const matchedChip = card.querySelector('.cx-enc-chip.matched');
        const matchedBlk = matchedChip && matchedChip.closest('.cxblk');
        const agendaParity = !!matchedBlk && !matchedBlk.classList.contains('cx-danger')
          && /agenda/.test(matchedBlk.querySelector('.t').textContent);

        // édition : ajouter un encadrant via un select .cx-add qui a des options
        // (on évite le bloc déjà agenda-matché pour ne pas interférer avec lui)
        const sel = Array.from(card.querySelectorAll('.cx-add'))
          .find((s) => s.options.length > 1 && s.closest('.cxblk') !== matchedBlk);
        let sid = null, tid = null, inAssign = null, inLocked = null;
        if (sel) {
          sid = sel.dataset.sid; tid = sel.options[1].value;
          sel.value = tid; sel.dispatchEvent(new Event('change'));
          await new Promise((r) => setTimeout(r, 250));
          inAssign = (PE.assignments()[sid] || []).indexOf(tid) !== -1;
          inLocked = (sch.locked[sid] || []).indexOf(tid) !== -1;
        }
        // valider l'encadrement sur ce bloc
        let validated = null;
        // le défilement doit être conservé après une modification de case
        const gridEl = () => document.querySelector('.cxc-scroll');
        const viewEl = document.getElementById('view');
        if (gridEl()) { gridEl().scrollLeft = 150; gridEl().scrollTop = 40; }
        viewEl.scrollTop = 30;
        const sc0 = gridEl() ? [gridEl().scrollLeft, gridEl().scrollTop] : [0, 0];
        const vs0 = viewEl.scrollTop;
        const vb = sid && document.querySelector('.cx-valid[data-sid="' + sid + '"]');
        if (vb) { vb.click(); await new Promise((r) => setTimeout(r, 200)); validated = sch.validated[sid] === true; }
        const dayTitles = (function () { const hs = document.querySelectorAll('.cxh'); return hs.length > 0 && /^lundi \\d+ \\S+ \\d{4} — matin$/.test(hs[0].title) && /^vendredi .* — après-midi$/.test(hs[hs.length > 9 ? 9 : 0].title); })();
        const scrollKept = !!gridEl() && gridEl().scrollLeft === sc0[0] && gridEl().scrollTop === sc0[1] && viewEl.scrollTop === vs0;
        // rendre une AUTRE séance en autonomie
        let autoOk = null, autoSid = null;
        const ab = Array.from(document.querySelectorAll('.cx-auto')).find((b) => b.dataset.sid !== sid);
        if (ab) { autoSid = ab.dataset.sid; ab.click(); await new Promise((r) => setTimeout(r, 200)); autoOk = sch.noSup[autoSid] === true; }

        // parité "à déplacer" : marquée depuis le Calendrier, une séance doit
        // apparaître réduite (pas d'édition d'encadrant) ici, et repasser
        // normale ailleurs (Affectation) une fois réintégrée.
        const usedSids = { }; if (sid) usedSids[sid] = 1; if (autoSid) usedSids[autoSid] = 1;
        const tmBlk = Array.from(card.querySelectorAll('.cxblk')).find((b) => {
          const vbtn = b.querySelector('.cx-valid');
          return vbtn && !usedSids[vbtn.dataset.sid];
        });
        let tomoveSid = null, tomoveShowsReduced = null, tomoveToggleOk = null;
        if (tmBlk) {
          tomoveSid = tmBlk.querySelector('.cx-valid').dataset.sid;
          PE.sched.toggleToMove(tomoveSid); PE.rerender(); await new Promise((r) => setTimeout(r, 200));
          const tb = document.querySelector('.cxblk.cx-tomove');
          tomoveShowsReduced = !!tb && /à déplacer/.test(tb.textContent) && !tb.querySelector('.cx-add');
          const btn = document.querySelector('.cx-tomove-btn');
          if (btn) { btn.click(); await new Promise((r) => setTimeout(r, 200)); tomoveToggleOk = !sch.toMove[tomoveSid]; }
        }

        // masquer une semaine
        const hb = document.querySelector('.cxw-hide');
        let colsAfterHide = cols0;
        if (hb) { hb.click(); await new Promise((r) => setTimeout(r, 200)); colsAfterHide = document.querySelectorAll('.cxw').length; }

        // couleur d'un encadrant changée depuis l'onglet Agendas -> visible ici
        PE.setTab('sources'); PE.rerender(); await new Promise((r) => setTimeout(r, 200));
        const teacherSrc = PE.state.sources.find((x) => x.type === 'teacher');
        const colorInput = teacherSrc && document.querySelector('.src-card[data-id="' + teacherSrc.id + '"] .s-color');
        let colorChanged = null, colorPropagates = null;
        if (colorInput) {
          colorInput.value = '#123456';
          colorInput.dispatchEvent(new Event('change'));
          await new Promise((r) => setTimeout(r, 200));
          colorChanged = String(teacherSrc.color).toLowerCase() === '#123456';
          PE.setTab('calendar'); PE.rerender(); await new Promise((r) => setTimeout(r, 250));
          colorPropagates = !!document.querySelector('#view [style*="123456" i]');
        }

        // l'onglet Affectation voit-il les mêmes affectations ?
        PE.setTab('scheduling'); PE.rerender(); await new Promise((r) => setTimeout(r, 250));
        const schSees = sid ? (PE.assignments()[sid] || []).indexOf(tid) !== -1 : null;
        return JSON.stringify({
          cols: cols0, blocks: blocks, blkHasTime: /\\d\\d:\\d\\d[–-]\\d\\d:\\d\\d/.test(blkText),
          teacherFilterOk: teacherFilterOk, teacherFilterRestored: teacherFilterRestored,
          dayTitles: dayTitles,
          isoWeeks: [[2027,0,4,1],[2026,11,28,53],[2026,0,5,2],[2021,0,4,1],[2026,8,7,37]].every(function (a) { return PE.util.isoWeek(new Date(a[0], a[1], a[2])) === a[3]; }) && /· S1$/.test(PE.util.fmtDated(new Date(2027, 0, 4))),
          agendaParity: agendaParity,
          addWrites: inAssign === true && inLocked === true,
          validated: validated, scrollKept: scrollKept, scrollInfo: [sc0, vs0], autoOk: autoOk, autoDistinct: autoSid !== sid,
          tomoveShowsReduced: tomoveShowsReduced, tomoveToggleOk: tomoveToggleOk,
          weekHidden: colsAfterHide === cols0 - 1,
          colorChanged: colorChanged, colorPropagates: colorPropagates,
          affectationSyncs: schSees,
          errors: window.__errors.length
        });
      })()`);
      console.log('SMOKE-E2E-CALENDAR ' + calendar);

      // séance en autonomie VALIDÉE : compte comme couverte + validée ; Planning (liste) : totaux par agenda
      const autoValid = await win.webContents.executeJavaScript(`(async () => {
        const PE = window.PE;
        const sch = PE.state.scheduling;
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        const kpi = (label) => {
          const k = Array.from(document.querySelectorAll('.kpi .k')).find((x) => x.querySelector('span').textContent.trim() === label);
          return k ? parseInt(k.querySelector('b').textContent, 10) : null;
        };
        sch.toMove = {}; sch.validated = {}; sch.noSup = {}; sch.locked = {};
        PE.setTab('scheduling'); PE.rerender(); await wait(300);
        const sid = PE.sessions()[0].id;
        PE.sched.setAutonome(sid, true); PE.save(); PE.rerender(); await wait(250);
        const cov0 = kpi('couvertes'); const val0 = kpi('validees');
        const btn = document.querySelector('.validate-btn[data-sid="' + sid + '"][data-auto="1"]');
        if (btn) { btn.click(); await wait(250); }
        const cov1 = kpi('couvertes'); const val1 = kpi('validees');
        const row = document.querySelector('.validate-btn[data-sid="' + sid + '"]');
        const rowOk = !!row && row.classList.contains('primary') && /autonomie valid/.test(row.textContent)
          && !!document.querySelector('tr.nosup.validated');
        const kept = sch.noSup[sid] === true && sch.validated[sid] === true && (PE.assignments()[sid] || []).length === 0;
        // ré-ouvre l'autonomie -> la validation tombe
        PE.sched.setAutonome(sid, false); PE.save(); PE.rerender(); await wait(200);
        const dropped = !sch.validated[sid] && !sch.noSup[sid];

        // Planning (liste) : totaux par agenda cohérents avec l'affectation
        sch.noSup = {}; sch.validated = {};
        PE.state.planning.sources = null; PE.state.planning.type = 'all'; PE.state.planning.q = '';
        PE.setTab('planning'); PE.rerender(); await wait(300);
        const rows = Array.from(document.querySelectorAll('#view .panel table.grid tbody tr'));
        const a = PE.assignments();
        const T = PE.teacherModels();
        const nOf = (tid) => PE.sessions().filter((s) => (a[s.id] || []).indexOf(tid) !== -1 && !(sch.toMove || {})[s.id]).length;
        let teachersOk = true;
        T.forEach((t) => {
          const r = rows.find((x) => x.textContent.indexOf(t.name) !== -1);
          if (!r) { teachersOk = false; return; }
          const cells = r.querySelectorAll('td');
          if (parseInt(cells[2].textContent, 10) !== nOf(t.id)) teachersOk = false;
        });
        const projSrc = PE.sourcesOfType('project')[0];
        const prow = projSrc && rows.find((x) => x.textContent.indexOf(projSrc.name) !== -1);
        const projOk = !!prow && parseInt(prow.querySelectorAll('td')[2].textContent, 10) === PE.sessions().filter((s) => s.projectId === projSrc.id).length
          && /h/.test(prow.querySelectorAll('td')[3].textContent);
        return JSON.stringify({
          coveredPlusOne: cov1 === cov0 + 1, validatedPlusOne: val1 === (val0 || 0) + 1,
          rowOk: rowOk, kept: kept, dropped: dropped,
          planningHeader: /Totaux par agenda/.test(document.getElementById('view').textContent),
          teachersOk: teachersOk, projOk: projOk, rows: rows.length, 
          errors: window.__errors.length
        });
      })()`);
      console.log('SMOKE-E2E-AUTOVALID ' + autoValid);

      // Calendrier : « En autonomie » se coche / décoche comme un encadrant (couleurs, bandes)
      const calAuto = await win.webContents.executeJavaScript(`(async () => {
        const PE = window.PE;
        const sch = PE.state.scheduling;
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        sch.toMove = {}; sch.validated = {}; sch.noSup = {}; sch.locked = {};
        PE.state.calendar.visibleTeachers = null; PE.state.calendar.hiddenWeeks = [];
        sch.visibleProjects = null;
        const ids = PE.sessions().slice(0, 2).map((s) => s.id);
        ids.forEach((id) => PE.sched.setAutonome(id, true));
        // une séance à 2 encadrants -> 2 bandes de couleur ; une à 1 encadrant -> 1 bande
        const T2 = PE.teacherModels();
        const sid2 = PE.sessions()[2].id; const sid1 = PE.sessions()[3].id;
        PE.assignments()[sid2] = []; PE.assignments()[sid1] = [];
        PE.sched.addTeacher(sid2, T2[0].id); PE.sched.addTeacher(sid2, T2[1].id); PE.sched.addTeacher(sid1, T2[0].id);
        PE.setTab('calendar'); PE.rerender(); await wait(300);
        const blkOf = (sid) => { const b = document.querySelector('.cx-valid[data-sid="' + sid + '"]'); return b && b.closest('.cxblk'); };
        const b2 = blkOf(sid2); const b1 = blkOf(sid1); const ba = blkOf(ids[0]);
        const bandsOk = !!b2 && b2.querySelectorAll('.cx-bands span').length === 2 && /linear-gradient/.test(b2.getAttribute('style') || '')
          && !!b1 && b1.querySelectorAll('.cx-bands span').length === 1
          && !!ba && ba.classList.contains('cx-neutral') && !ba.querySelector('.cx-bands');
        const blocksAll = document.querySelectorAll('.cxblk').length;
        const nGrey = () => Array.from(document.querySelectorAll('.cxblk')).filter((b) => b.classList.contains('cx-neutral')).length;
        const greyAll = nGrey();
        const autoBtn = () => document.querySelector('.tv-btn[data-tid="__auto__"]');
        const label = autoBtn() ? autoBtn().textContent : '';
        const autoSelAll = !!autoBtn() && autoBtn().classList.contains('primary'); // coché par défaut, comme un encadrant
        // depuis « tous », un clic ISOLE l'encadrant : que ses séances, aucune en autonomie
        document.querySelector('.tv-btn[data-tid="' + T2[0].id + '"]').click(); await wait(250);
        const isoBlocks = Array.from(document.querySelectorAll('.cxblk'));
        const isolates = isoBlocks.length > 0 && nGrey() === 0
          && isoBlocks.every((b) => Array.from(b.querySelectorAll('.cx-enc-rm')).some((r) => r.dataset.tid === T2[0].id))
          && JSON.stringify(PE.state.calendar.visibleTeachers) === JSON.stringify([T2[0].id]);
        document.getElementById('cx-tea-all').click(); await wait(250);
        // Ctrl+clic sur « En autonomie » depuis « tous » = la décocher seulement -> les séances grises disparaissent
        autoBtn().dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true })); await wait(250);
        const blocksNoAuto = document.querySelectorAll('.cxblk').length;
        const noGrey = nGrey() === 0 && !autoBtn().classList.contains('primary');
        // aucun, puis « En autonomie » seule -> uniquement les séances en autonomie
        document.getElementById('cx-tea-none').click(); await wait(200);
        autoBtn().click(); await wait(250);
        const blocksOnlyAuto = document.querySelectorAll('.cxblk').length;
        const onlyAutoBlocks = Array.from(document.querySelectorAll('.cxblk')).every((b) => b.classList.contains('cx-neutral') && !b.querySelector('.cx-bands'));
        const stored = JSON.stringify(PE.state.calendar.visibleTeachers);
        // + un encadrant : ses séances s'ajoutent aux séances en autonomie
        document.querySelector('.tv-btn[data-tid="' + T2[0].id + '"]').click(); await wait(250);
        const blocksMix = document.querySelectorAll('.cxblk').length;
        // tout recocher -> retour à « tous »
        document.getElementById('cx-tea-all').click(); await wait(250);
        const blocksBack = document.querySelectorAll('.cxblk').length;
        // « Non affecté » : séances sans aucun encadrant et pas en autonomie (projet en
        // encadrement total -> elles « manquent »). On passe le projet en « total » le temps du test.
        const proj0 = PE.sourcesOfType('project')[0]; const supBefore = proj0.supervision;
        proj0.supervision = 'full'; PE.rerender(); await wait(250);
        const noneBtn = () => document.querySelector('.tv-btn[data-tid="__none__"]');
        const noneN = +((noneBtn().textContent.match(/\\((\\d+)/) || [])[1]);
        noneBtn().click(); await wait(250);
        const noneBlocks = Array.from(document.querySelectorAll('.cxblk'));
        const noneOk = noneN >= 1 && noneBlocks.length === noneN
          && noneBlocks.every((b) => !b.querySelector('.cx-enc-rm') && !b.classList.contains('cx-neutral'));
        document.getElementById('cx-tea-all').click(); await wait(250);
        // décochée seule (Ctrl+clic), « Non affecté » masque ces séances
        noneBtn().dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true })); await wait(250);
        const noneHidden = document.querySelectorAll('.cxblk').length === blocksAll - noneN;
        document.getElementById('cx-tea-all').click(); await wait(250);
        proj0.supervision = supBefore; PE.rerender(); await wait(200);
        // validée, une séance en autonomie garde la mise en page d'un bloc (pas d'inline-flex)
        PE.sched.toggleValidated(ids[0], true); PE.save(); PE.rerender(); await wait(250);
        const vb = blkOf(ids[0]);
        const validLayout = !!vb && vb.classList.contains('cx-autovalid') && getComputedStyle(vb).display !== 'inline-flex'
          && vb.getBoundingClientRect().width > 150;
        sch.noSup = {}; sch.validated = {};
        return JSON.stringify({
          labelHasCount: (+((label.match(/\\((\\d+)/) || [])[1])) === greyAll, blocksAll: blocksAll, greyAll: greyAll,
          bandsOk: bandsOk, autoSelAll: autoSelAll, isolates: isolates,
          autoToggle: noGrey && blocksNoAuto === blocksAll - greyAll,
          autoOnly: blocksOnlyAuto === greyAll && greyAll >= 2 && onlyAutoBlocks && stored === '["__auto__"]',
          autoMix: blocksMix > blocksOnlyAuto, noneOk: noneOk, noneHidden: noneHidden, restored: blocksBack === blocksAll, validLayout: validLayout,
          errors: window.__errors.length
        });
      })()`);
      console.log('SMOKE-E2E-CALAUTO ' + calAuto);

      // export de l'affichage Calendrier : tableau demi-journées x semaines (CSV + PDF)
      const calExport = await win.webContents.executeJavaScript(`(async () => {
        const PE = window.PE; const sch = PE.state.scheduling;
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        PE.state.calendar = { hiddenWeeks: [], visibleTeachers: null, filterV: 2 }; sch.visibleProjects = null;
        PE.setTab('calendar'); PE.rerender(); await wait(250);
        const nWeeks = document.querySelectorAll('.cxw').length;
        const hasBtns = !!document.querySelector('#cx-csv') && !!document.querySelector('#cx-pdf');
        const csv = PE.calendarExport.csv();
        const html = PE.calendarExport.html();
        const lines = csv.replace(/^\\uFEFF/, '').split('\\r\\n');
        const header = lines[0].split(';');
        const T = PE.teacherModels();
        const asg = PE.assignments();
        const sid = Object.keys(asg).find((k) => (asg[k] || []).length);
        const tname = sid && T.find((t) => t.id === asg[sid][0]).name;
        return JSON.stringify({
          hasBtns: hasBtns, nWeeks: nWeeks,
          csvHeader: header[0] === 'Demi-journée' && header.length === nWeeks + 1,
          csvRows: /lun\\. matin;/.test(csv) && /ven\\. après-midi;/.test(csv) && /(lun|mar|mer|jeu|ven)\\. \\d+ /.test(csv),
          csvHasEnc: !!tname && csv.indexOf(tname) !== -1,
          csvAuto: /autonomie/.test(csv),
          pdfTable: /<table>/.test(html) && /lun\\. matin/.test(html) && /class="d"/.test(html) && html.indexOf(tname) !== -1,
          pdfPages: (html.match(/<table>/g) || []).length === Math.ceil(nWeeks / 7),
          errors: window.__errors.length
        });
      })()`);
      console.log('SMOKE-E2E-CALEXPORT ' + calExport);

      // modifier l'équipe d'une séance retire « encadrement validé » ; les affectations sont
      // enregistrées (sauvegarde + export) et restaurées au rechargement
      const persist = await win.webContents.executeJavaScript(`(async () => {
        const PE = window.PE; const sch = PE.state.scheduling; const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        sch.toMove = {}; sch.noSup = {}; sch.validated = {}; sch.locked = {}; sch.agendaOptOut = {}; sch.lastResult = null;
        const T = PE.teacherModels(); const sess = PE.sessions();
        const sid = sess[1].id; const t1 = T[0].id; const t2 = T[T.length - 1].id;
        PE.sched.addTeacher(sid, t1); PE.sched.toggleValidated(sid, false);
        const validBefore = !!sch.validated[sid];
        PE.sched.addTeacher(sid, t2);
        const addUnvalidates = !sch.validated[sid];
        PE.sched.toggleValidated(sid, false);
        PE.sched.removeTeacher(sid, t2);
        const removeUnvalidates = !sch.validated[sid];
        // remplacement via le menu de l'Affectation
        PE.sched.addTeacher(sid, t2); PE.sched.toggleValidated(sid, false); PE.save();
        PE.setTab('scheduling'); PE.rerender(); await wait(250);
        const sel = document.querySelector('#view select.swap[data-sid="' + sid + '"][data-old="' + t2 + '"]');
        sel.value = '__rm__'; sel.dispatchEvent(new Event('change')); await wait(250);
        const swapUnvalidates = !sch.validated[sid];
        // sérialisation : toutes les affectations, validées ou non
        PE.sched.addTeacher(sid, t2);
        const sid2 = sess[2].id; PE.sched.addTeacher(sid2, t1); PE.sched.toggleValidated(sid2, false);
        const out = PE.serialize();
        const saved = out.scheduling.assignments || {};
        const serialOk = (saved[sid] || []).indexOf(t2) !== -1 && (saved[sid2] || []).indexOf(t1) !== -1;
        // restauration par migrate, même sans lastResult
        const copy = JSON.parse(JSON.stringify(out)); delete copy.scheduling.lastResult;
        const back = PE.migrate(copy);
        const restored = back.scheduling.lastResult && (back.scheduling.lastResult.assignments[sid] || []).indexOf(t2) !== -1
          && (back.scheduling.lastResult.assignments[sid2] || []).indexOf(t1) !== -1;
        sch.locked = {}; sch.validated = {}; sch.lastResult = null; PE.save(); PE.rerender(); await wait(150);
        return JSON.stringify({ validBefore: validBefore, addUnvalidates: addUnvalidates, removeUnvalidates: removeUnvalidates,
          swapUnvalidates: swapUnvalidates, serialOk: serialOk, restored: !!restored, errors: window.__errors.length });
      })()`);
      console.log('SMOKE-E2E-PERSIST ' + persist);

      // séance dans l'agenda d'un encadrant : « encadrement assuré », plus de « aucun encadrant disponible »
      const covered = await win.webContents.executeJavaScript(`(async () => {
        const PE = window.PE; const sch = PE.state.scheduling; const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        sch.toMove = {}; sch.noSup = {}; sch.validated = {}; sch.locked = {}; sch.agendaOptOut = {}; sch.lastResult = null;
        const sess = PE.sessions()[0];
        const src = PE.sourcesOfType('teacher').filter((x) => x.enabled !== false)[0];
        const saved = src.events;
        // l'agenda de l'encadrant contient la séance -> il est occupé (donc pas « disponible ») sur ce créneau
        src.events = [{ start: sess.start, end: sess.end, summary: sess.label }];
        PE.setTab('scheduling'); PE.rerender(); await wait(300);
        const row = Array.from(document.querySelectorAll('#view table.grid tbody tr')).find((tr) => tr.querySelector('select.swap[data-sid="' + sess.id + '"]'));
        const cell = row && row.querySelector('.dispo-cell');
        const affOk = !!cell && /encadrement assuré/.test(cell.textContent) && !/aucun encadrant eligible disponible/.test(cell.textContent);
        PE.setTab('calendar'); PE.rerender(); await wait(300);
        const blk = Array.from(document.querySelectorAll('.cxblk')).find((b) => b.querySelector('.cx-enc-rm[data-sid="' + sess.id + '"]'));
        const calOk = !!blk && /encadrement assuré/.test(blk.querySelector('.cx-disp').textContent)
          && !/aucun encadrant éligible disponible/.test(blk.querySelector('.cx-disp').textContent);
        const html = PE.views.scheduling._report();
        const pdfOk = /Encadrement assuré/.test(html);
        // sans l'agenda : le message habituel peut revenir (cas de contrôle)
        src.events = saved; sch.locked = {}; sch.lastResult = null; PE.save(); PE.rerender(); await wait(150);
        return JSON.stringify({ affOk: affOk, calOk: calOk, pdfOk: pdfOk, errors: window.__errors.length });
      })()`);
      console.log('SMOKE-E2E-COVERED ' + covered);

      // Planning : colonne « Heures projet » (événements dont l'intitulé contient « projet »)
      const projetHours = await win.webContents.executeJavaScript(`(async () => {
        const PE = window.PE; const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        const srcT = PE.sourcesOfType('teacher').filter((x) => x.enabled !== false)[0];
        const srcP = PE.sourcesOfType('project').filter((x) => x.enabled !== false)[0];
        const saveT = srcT.events, saveP = srcP.events;
        const d = PE.state.range.from;
        const mk = (h0, h1, label, allDay) => ({ start: d + 'T' + h0 + ':00', end: d + 'T' + h1 + ':00', summary: label, allDay: !!allDay });
        // enseignant : 2 h « Projet » + 1,5 h « PROJETS » (casse) + 3 h « Cours » + journée entière « Projet »
        srcT.events = [mk('08:00', '10:00', 'SAE - Projet_4h'), mk('10:00', '11:30', 'Suivi PROJETS'), mk('14:00', '17:00', 'Cours'), mk('00:00', '00:00', 'Projet', true)];
        srcP.events = [mk('08:00', '12:00', 'Projet tuteuré')];
        PE.setTab('planning'); PE.rerender(); await wait(300);
        const cell = (src) => { const c = document.querySelector('#view .pl-pj[data-src="' + src.id + '"]'); return c ? c.textContent.replace(/\\s+/g, ' ') : ''; };
        const t = cell(srcT), p = cell(srcP);
        const res = { t: t, p: p, okT: /3,5 h/.test(t) && /\\(2\\)/.test(t), okP: /4 h/.test(p) && /\\(1\\)/.test(p), errors: window.__errors.length };
        srcT.events = saveT; srcP.events = saveP; PE.save(); PE.rerender(); await wait(150);
        return JSON.stringify(res);
      })()`);
      console.log('SMOKE-E2E-PROJETHOURS ' + projetHours);

      // Affectation : bilan par projet = séances « marquées projet » uniquement
      const bilanProjet = await win.webContents.executeJavaScript(`(async () => {
        const PE = window.PE; const sch = PE.state.scheduling; const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        sch.toMove = {}; sch.noSup = {}; sch.validated = {}; sch.locked = {}; sch.agendaOptOut = {}; sch.lastResult = null;
        const srcP = PE.sourcesOfType('project').filter((x) => x.enabled !== false)[0];
        const saveP = srcP.events;
        const d = PE.state.range.from;
        const mk = (h0, h1, label) => ({ start: d + 'T' + h0 + ':00', end: d + 'T' + h1 + ':00', summary: label, uid: label });
        srcP.events = [mk('08:00', '12:00', 'Projet A'), mk('14:00', '16:00', 'PROJETS B'), mk('16:00', '18:00', 'Cours magistral')];
        PE.setTab('scheduling'); PE.rerender(); await wait(300);
        document.querySelector('#o-run').click(); await wait(400);
        const h = Array.from(document.querySelectorAll('h2')).find((x) => x.textContent.indexOf('Bilan par projet') !== -1);
        const heads = Array.from(h.parentElement.querySelectorAll('table.grid thead th')).map((x) => x.textContent.trim());
        const row = Array.from(h.parentElement.querySelectorAll('table.grid tbody tr')).find((tr) => tr.textContent.indexOf(srcP.name) !== -1);
        const cells = Array.from(row.children).map((td) => td.textContent.replace(/\\s+/g, ' ').trim());
        const res = { heads: heads.length, cells: cells.slice(1), errors: window.__errors.length };
        srcP.events = saveP; sch.lastResult = null; PE.save(); PE.rerender(); await wait(150);
        return JSON.stringify(res);
      })()`);
      console.log('SMOKE-E2E-BILANPROJET ' + bilanProjet);

      // Calendrier : en-tête fixe, barre horizontale permanente au-dessus des colonnes,
      // défilement vertical limité à la grille
      const calScroll = await win.webContents.executeJavaScript(`(async () => {
        const PE = window.PE; const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        PE.setTab('calendar'); PE.rerender(); await wait(300);
        const view = document.getElementById('view');
        const grid = document.getElementById('cx-grid'); const bar = document.getElementById('cx-hbar');
        if (!grid || !bar) return JSON.stringify({ found: false });
        const gr = grid.getBoundingClientRect(); const br = bar.getBoundingClientRect();
        const head = document.querySelector('#view .view-head').getBoundingClientRect();
        const barAbove = br.bottom <= gr.top + 3 && br.height > 8;
        const gridNoX = getComputedStyle(grid).overflowX === 'hidden' && getComputedStyle(grid).overflowY === 'auto';
        bar.scrollLeft = 180; await wait(150);
        const barDrivesGrid = grid.scrollLeft > 100 && Math.abs(grid.scrollLeft - bar.scrollLeft) < 2;
        grid.scrollLeft = 60; await wait(150);
        const gridDrivesBar = Math.abs(bar.scrollLeft - 60) < 2;
        grid.dispatchEvent(new WheelEvent('wheel', { deltaY: 100, shiftKey: true, cancelable: true, bubbles: true })); await wait(150);
        const shiftWheel = grid.scrollLeft > 100;
        grid.scrollTop = 80; await wait(100);
        const headStill = document.querySelector('#view .view-head').getBoundingClientRect().top === head.top;
        const hbarStill = bar.getBoundingClientRect().top === br.top;
        const viewFixed = view.scrollTop === 0 && view.classList.contains('view-cal');
        const stickyHdr = document.querySelector('.cxw-h').getBoundingClientRect().top <= gr.top + 3;
        const gridInside = gr.bottom <= view.getBoundingClientRect().bottom + 1;
        PE.setTab('scheduling'); PE.rerender(); await wait(150);
        const classGone = !document.getElementById('view').classList.contains('view-cal');
        PE.setTab('calendar'); PE.rerender(); await wait(150);
        return JSON.stringify({ found: true, barAbove: barAbove, gridNoX: gridNoX, barDrivesGrid: barDrivesGrid, gridDrivesBar: gridDrivesBar,
          shiftWheel: shiftWheel, headStill: headStill, hbarStill: hbarStill, viewFixed: viewFixed, stickyHdr: stickyHdr,
          gridInside: gridInside, classGone: classGone, errors: window.__errors.length });
      })()`);
      console.log('SMOKE-E2E-CALSCROLL ' + calScroll);

      await win.webContents.executeJavaScript('window.PE.setTab("common")');
      await new Promise((r) => setTimeout(r, 200));
      const common = await win.webContents.executeJavaScript(`(async () => {
        const PE = window.PE; const c = PE.state.common;
        c.selected = PE.state.sources.filter((s) => s.type === 'teacher').map((s) => s.id);
        c.mode = 'free'; c.work.ranges = [{ from: 8, to: 20 }]; c.work.durMin = 0; c.work.durMax = 0; PE.rerender(); await new Promise((r) => setTimeout(r, 150));
        // ajouter une 2e plage horaire
        document.querySelector('#cm-r-add').click(); await new Promise((r) => setTimeout(r, 150));
        const rangesAfterAdd = c.work.ranges.length;
        // regler 2 plages : 8-11 et 14-16.5
        const rows = document.querySelectorAll('.cm-range');
        rows[0].querySelector('.cm-r-from').value = '8'; rows[0].querySelector('.cm-r-from').dispatchEvent(new Event('change'));
        await new Promise((r) => setTimeout(r, 100));
        let rows2 = document.querySelectorAll('.cm-range');
        rows2[0].querySelector('.cm-r-to').value = '11'; rows2[0].querySelector('.cm-r-to').dispatchEvent(new Event('change'));
        await new Promise((r) => setTimeout(r, 100));
        rows2 = document.querySelectorAll('.cm-range');
        rows2[1].querySelector('.cm-r-from').value = '14'; rows2[1].querySelector('.cm-r-from').dispatchEvent(new Event('change'));
        await new Promise((r) => setTimeout(r, 100));
        rows2 = document.querySelectorAll('.cm-range');
        rows2[1].querySelector('.cm-r-to').value = '16.5'; rows2[1].querySelector('.cm-r-to').dispatchEvent(new Event('change'));
        await new Promise((r) => setTimeout(r, 100));
        // durée min 1 h
        const dmin = document.querySelector('#cm-dmin'); dmin.value = '1'; dmin.dispatchEvent(new Event('change'));
        await new Promise((r) => setTimeout(r, 100));
        document.querySelector('#cm-run').click(); await new Promise((r) => setTimeout(r, 200));
        const r = c.result;
        const spanOk = c.work.startH === 8 && c.work.endH === 16.5;
        const ivs = (r && r.intervals) || [];
        const withinRanges = ivs.every((iv) => {
          const h = new Date(iv.start).getHours() + new Date(iv.start).getMinutes() / 60;
          const he = new Date(iv.end).getHours() + new Date(iv.end).getMinutes() / 60;
          return (h >= 8 && he <= 11 + 1e-9) || (h >= 14 && he <= 16.5 + 1e-9);
        });
        const minOk = ivs.every((iv) => iv.end - iv.start >= 3600000 - 1e-6);
        // retirer la 2e plage -> revient à 1
        document.querySelectorAll('.cm-range')[1].querySelector('.cm-r-del').click();
        await new Promise((r) => setTimeout(r, 150));
        return JSON.stringify({
          hasResult: !!r, intervals: ivs.length,
          rangesAfterAdd: rangesAfterAdd, spanOk: spanOk,
          withinRanges: withinRanges, minOk: minOk,
          criteriaRanges: r && r.criteria && r.criteria.ranges.length,
          rangesAfterDel: c.work.ranges.length,
          errors: window.__errors.length
        });
      })()`);
      console.log('SMOKE-E2E-COMMON ' + common);

      const imp = await win.webContents.executeJavaScript(`(() => {
        const PE = window.PE;
        PE.setTab('sources');
        const proj = PE.state.sources.find((s) => s.type === 'project');
        proj.supervision = 'partial'; proj.supMode = 'percent'; proj.supPercent = 75;
        PE.rerender();
        const sel = document.querySelector('.src-card[data-id="' + proj.id + '"] .s-supmode');
        const pctIn = document.querySelector('.src-card[data-id="' + proj.id + '"] .s-pct');
        const target = PE.projectUnsupTarget(proj); // 8 sessions x 4h = 32h ; 75% -> 8h
        return JSON.stringify({
          dlBtn: !!document.querySelector('#dl-template'),
          impBtn: !!document.querySelector('#imp-xlsx'),
          apiDl: typeof window.api.downloadTemplate === 'function',
          apiImp: typeof window.api.importXlsx === 'function',
          modeSelect: !!sel, modeValue: sel && sel.value, pctInput: !!pctIn, pctValue: pctIn && pctIn.value,
          unsupTargetH: target,
          errors: window.__errors.length
        });
      })()`);
      console.log('SMOKE-E2E-IMPORT ' + imp);

      // multiple iCal feeds per encadrant, added/removed directly in the app
      const feeds = await win.webContents.executeJavaScript(`(() => {
        const PE = window.PE;
        const M = PE.state.sources.find((s) => s.name === 'Martin');
        const before = M.feeds.length;
        const card = () => document.querySelector('.src-card[data-id="' + M.id + '"]');
        card().querySelector('.f-add').click();
        const afterAdd = M.feeds.length;
        const rows = card().querySelectorAll('.feed-row');
        const urlInput = rows[rows.length - 1].querySelector('.f-url');
        urlInput.value = 'https://exemple.fr/martin-etab.ics';
        urlInput.dispatchEvent(new Event('change'));
        const savedUrl = M.feeds[1].url;
        const mergedEvents = PE.teacherModels().find((t) => t.id === M.id).events.length;
        const feedRows = card().querySelectorAll('.feed-row');
        const delBtn = feedRows[feedRows.length - 1].querySelector('.f-del');
        const hasDel = !!delBtn;
        if (delBtn) delBtn.click();
        const afterDel = M.feeds.length;
        return JSON.stringify({ before, afterAdd, savedUrl, mergedEvents, hasDel, afterDel, errors: window.__errors.length });
      })()`);
      console.log('SMOKE-E2E-FEEDS ' + feeds);
      try {
        // force a partially-available encadrant so the report shows supervision slots
        await win.webContents.executeJavaScript(`(async () => {
          const PE = window.PE;
          const D = PE.state.sources.find((s) => s.name === 'Durand');
          // Durand busy 13:00-15:00 on 25/09 -> partial cover of that 13-17 session
          D.feeds[0].pasted = 'BEGIN:VCALENDAR\\nVERSION:2.0\\nPRODID:-//x//EN\\nBEGIN:VEVENT\\nUID:pp1\\nDTSTAMP:20260101T000000Z\\nDTSTART;TZID=Europe/Paris:20260925T130000\\nDTEND;TZID=Europe/Paris:20260925T150000\\nSUMMARY:reunion\\nEND:VEVENT\\nEND:VCALENDAR';
          PE.state.scheduling.teams = {}; PE.state.scheduling.locked = {}; PE.state.scheduling.noSup = {};
          await PE.refreshAll();
          PE.setTab('scheduling');
        })()`);
        await new Promise((r) => setTimeout(r, 400));
        // pin Durand on the 25/09 session (he only covers 15:00-17:00)
        await win.webContents.executeJavaScript(`(() => {
          const PE = window.PE;
          const D = PE.state.sources.find((s) => s.name === 'Durand');
          const s = PE.sessions().find((x) => x.start.indexOf('2026-09-25') !== -1);
          PE.state.scheduling.locked[s.id] = [D.id];
          PE.state.scheduling.lastResult = null;
          PE.rerender();
          document.querySelector('#o-run').click();
        })()`);
        await new Promise((r) => setTimeout(r, 400));
        const html = await win.webContents.executeJavaScript('window.PE.views.scheduling._report()');
        const rw = new BrowserWindow({ show: false, width: 1123, height: 1500, webPreferences: { javascript: false } });
        const rt = path.join(app.getPath('temp'), 'projet-encadrement-smoke-report-' + Date.now() + '.html');
        fs.writeFileSync(rt, html, 'utf8');
        await rw.loadFile(rt);
        await new Promise((r) => setTimeout(r, 250));
        const rbuf = await rw.webContents.printToPDF(require('../lib/report-pdf').REPORT_PDF_OPTIONS);
        const rpng = await rw.webContents.capturePage();
        rw.destroy();
        try { fs.unlinkSync(rt); } catch (_) { /* ignore */ }
        const shotA = process.argv.find((a) => a.startsWith('--shot='));
        if (shotA) {
          try { fs.writeFileSync(shotA.slice(7).replace(/\.png$/, '') + '-report.png', rpng.toPNG()); } catch (_) { /* ignore */ }
          try { fs.writeFileSync(shotA.slice(7).replace(/\.png$/, '') + '-report.pdf', rbuf); } catch (_) { /* ignore */ }
        }
        console.log('SMOKE-E2E-PDF ' + JSON.stringify({
          htmlLen: html.length,
          hasEdite: /Edite le /.test(html),
          hasPerEncadrant: html.indexOf('Repartition par encadrant') !== -1,
          hasHeuresParProjet: /<th class="r">Heures<\/th>/.test(html),
          hasColours: html.indexOf('st-ok') !== -1 && html.indexOf('background: #2563eb') !== -1,
          hasSlots: /\d\d:\d\d.\d\d:\d\d/.test(html),
          hasBilanSeance: html.indexOf('Bilan par seance') !== -1 && html.indexOf('<th>Disponibilites</th>') !== -1,
          hasPageBreaks: (html.match(/class="tb pagebreak"/g) || []).length > 0,
          pdfBytes: rbuf.length, landscape: /MediaBox \[0 0 84\d/.test(rbuf.toString('latin1')),
          isPdf: rbuf.slice(0, 5).toString('latin1') === '%PDF-'
        }));
      } catch (e) {
        console.log('SMOKE-E2E-PDF FAIL ' + ((e && e.stack) || e));
      }
      try {
        const XL = require(path.join(APP_ROOT, 'lib', 'xlsx'));
        const b = await XL.buildTemplateBuffer();
        console.log('SMOKE-E2E-XLSX ' + JSON.stringify({ bytes: Buffer.from(b).length, pk: Buffer.from(b).slice(0, 2).toString('latin1') === 'PK' }));
      } catch (e) {
        console.log('SMOKE-E2E-XLSX FAIL ' + (e && e.message));
      }

      const assist = await win.webContents.executeJavaScript(`(() => {
        const PE = window.PE;
        // ensure a plain auto assignment so loads exist
        PE.state.scheduling.teams = {}; PE.state.scheduling.locked = {}; PE.state.scheduling.noSup = {};
        PE.state.scheduling.lastResult = null; PE.rerender();
        document.querySelector('#o-run') && document.querySelector('#o-run').click();
        const A = PE.views.assistant;
        const r1 = A._answer('seances ou Martin peut remplacer Durand');
        const r2 = A._answer('reequilibrer les heures entre Martin et Durand');
        const r3 = A._answer('creneaux libres communs de Martin et Durand');
        const r4 = A._answer('charge de Martin');
        const r5 = A._answer('qui est libre le 25/09 apres-midi');
        PE.setTab('assistant');
        const hasTab = !!document.querySelector('.tab[data-tab="assistant"]');
        const hasForm = !!document.querySelector('#as-form');
        return JSON.stringify({
          hasTab: hasTab, hasForm: hasForm,
          replace: /peut la remplacer|peut en reprendre|Remplacer|encadre aucune/.test(r1.html),
          balance: /rééquilibr|transfert|écart|Appliquer|rien à rééquilibrer/i.test(r2.html),
          common: /Créneaux libres communs|Aucun créneau/.test(r3.html),
          load: /Cible|Affecté/.test(r4.html),
          date: /Disponibilités le/.test(r5.html),
          errors: window.__errors.length
        });
      })()`);
      console.log('SMOKE-E2E-ASSISTANT ' + assist);

      // recurring half-day unavailability, added directly in the Agendas tab
      const indispo = await win.webContents.executeJavaScript(`(async () => {
        const PE = window.PE;
        PE.state.scheduling.teams = {}; PE.state.scheduling.locked = {};
        PE.state.scheduling.noSup = {}; PE.state.scheduling.lastResult = null;
        const D = PE.state.sources.find((s) => s.name === 'Durand');
        PE.setTab('sources'); PE.rerender();
        const cardOf = () => document.querySelector('.src-card[data-id="' + D.id + '"]');
        const hasBlock = !!cardOf().querySelector('.indispo-block');
        const setRow = (n, slot, deg) => {
          const row = cardOf().querySelectorAll('.indispo-row')[n];
          const s = (sel, v) => { const el = row.querySelector(sel); el.value = String(v); el.dispatchEvent(new Event('change')); };
          s('.id-slot', slot); s('.id-deg', deg);
        };
        // two non-contiguous half-days : lun. matin (slot 0) + ven. apres-midi
        // (slot 9). The sample sessions are all Friday afternoons -> slot 9.
        cardOf().querySelector('.id-add').click(); setRow(0, 0, 1);
        cardOf().querySelector('.id-add').click(); setRow(1, 9, 2);
        const stored = JSON.stringify(PE.state.scheduling.teachers[D.id].indispo);
        const rows = cardOf().querySelectorAll('.indispo-row').length;
        PE.setTab('scheduling');
        document.querySelector('#o-run').click();
        return new Promise((res) => setTimeout(() => {
          const lr = PE.state.scheduling.lastResult;
          const asg = Object.values(lr.assignments);
          res(JSON.stringify({
            hasBlock: hasBlock,
            stored: stored,
            rows: rows,
            durandStaffed: asg.filter((a) => a.indexOf(D.id) !== -1).length,
            errors: window.__errors.length
          }));
        }, 500));
      })()`);
      console.log('SMOKE-E2E-INDISPO ' + indispo);

      const shotArg = process.argv.find((a) => a.startsWith('--shot='));
      if (shotArg) {
        await win.webContents.executeJavaScript('window.PE.setTab("sources")');
        await new Promise((r) => setTimeout(r, 300));
        win.setContentSize(1440, 1200);
        await new Promise((r) => setTimeout(r, 300));
        const im = await win.webContents.capturePage();
        fs.writeFileSync(shotArg.slice(7).replace(/\.png$/, '') + '-indispo.png', im.toPNG());
        console.log('SMOKE-SHOT ' + shotArg.slice(7).replace(/\.png$/, '') + '-indispo.png');
      }
      if (shotArg) {
        await win.webContents.executeJavaScript(`(async () => {
          const PE = window.PE; const c = PE.state.common;
          c.selected = PE.state.sources.filter((s) => s.type === 'teacher').map((s) => s.id);
          c.mode = 'free';
          c.work.ranges = [{ from: 8, to: 11 }, { from: 14, to: 16.5 }];
          c.work.startH = 8; c.work.endH = 16.5; c.work.durMin = 1; c.work.durMax = 3;
          PE.setTab('common'); PE.rerender();
          await new Promise((r) => setTimeout(r, 150));
          document.querySelector('#cm-run').click();
          await new Promise((r) => setTimeout(r, 250));
        })()`);
        win.setContentSize(1440, 1100);
        await new Promise((r) => setTimeout(r, 300));
        const cm = await win.webContents.capturePage();
        fs.writeFileSync(shotArg.slice(7).replace(/\.png$/, '') + '-common.png', cm.toPNG());
        console.log('SMOKE-SHOT ' + shotArg.slice(7).replace(/\.png$/, '') + '-common.png');
      }
      if (shotArg) {
        await win.webContents.executeJavaScript(`(async () => {
          const PE = window.PE; const sch = PE.state.scheduling;
          sch.visibleProjects = null; PE.state.calendar = { hiddenWeeks: [] };
          sch.lastResult = null; PE.setTab('scheduling'); PE.rerender();
          document.querySelector('#o-run').click(); await new Promise((r) => setTimeout(r, 400));
          PE.setTab('calendar'); PE.rerender(); await new Promise((r) => setTimeout(r, 300));
          // masquer les semaines sans séance pour resserrer la capture
          const seen = {};
          Array.from(document.querySelectorAll('.cxw')).forEach((col) => {
            const k = (col.querySelector('.cxw-hide') || {}).dataset && col.querySelector('.cxw-hide').dataset.k;
            if (k && !col.querySelector('.cxblk')) (PE.state.calendar.hiddenWeeks = PE.state.calendar.hiddenWeeks || []).push(k);
          });
          PE.rerender(); await new Promise((r) => setTimeout(r, 250));
        })()`);
        win.setContentSize(1440, 1400);
        await new Promise((r) => setTimeout(r, 300));
        const cx = await win.webContents.capturePage();
        fs.writeFileSync(shotArg.slice(7).replace(/\.png$/, '') + '-calendar.png', cx.toPNG());
        console.log('SMOKE-SHOT ' + shotArg.slice(7).replace(/\.png$/, '') + '-calendar.png');
      }
      if (shotArg) {
        await win.webContents.executeJavaScript(`(async () => {
          const PE = window.PE;
          PE.state.scheduling.hardOnly = false; PE.state.scheduling.visibleProjects = null;
          PE.state.scheduling.view = 'session';
          PE.state.scheduling.teams = {}; PE.state.scheduling.locked = {}; PE.state.scheduling.noSup = {};
          const D = PE.state.sources.find((s) => s.name === 'Durand');
          if (D) PE.state.scheduling.teachers[D.id] = { preferred: [], maxHours: null, indispo: [] };
          const S3 = PE.sessions()[2]; if (S3) PE.state.scheduling.toMove = {}, PE.state.scheduling.toMove[S3.id] = true;
          PE.setTab('scheduling'); PE.rerender();
          document.querySelector('#o-run').click();
          await new Promise((r) => setTimeout(r, 400));
        })()`);
        win.setContentSize(1440, 2200);
        await new Promise((r) => setTimeout(r, 400));
        const sc = await win.webContents.capturePage();
        fs.writeFileSync(shotArg.slice(7).replace(/\.png$/, '') + '-repart.png', sc.toPNG());
        console.log('SMOKE-SHOT ' + shotArg.slice(7).replace(/\.png$/, '') + '-repart.png');
      }
      if (shotArg) {
        await win.webContents.executeJavaScript(`(() => {
          const PE = window.PE;
          const A = PE.views.assistant;
          PE.state.assistant.log = [];
          const ask = (q) => { PE.state.assistant.log.push({ role: 'user', text: q }); PE.state.assistant.log.push({ role: 'bot', html: A._answer(q).html }); };
          ask('seances ou Martin peut remplacer Durand');
          ask('reequilibrer les heures entre Martin et Durand');
          PE.setTab('assistant');
        })()`);
        await new Promise((r) => setTimeout(r, 500));
        win.setContentSize(1440, 1700);
        await new Promise((r) => setTimeout(r, 400));
        const img = await win.webContents.capturePage();
        fs.writeFileSync(shotArg.slice(7), img.toPNG());
        console.log('SMOKE-SHOT ' + shotArg.slice(7));
      }

      // "supprimer tous les encadrants" / "supprimer tous les projets" —
      // run last : leaves the app (and its real persisted project.json,
      // --smoke uses the same userData path) with an empty project once the
      // suite finishes, and every earlier test above still ran against the
      // full Martin/Durand/Projet projet-encadrement fixture.
      const wipe = await win.webContents.executeJavaScript(`(() => {
        window.confirm = () => true; // auto-accept the confirmation dialogs
        const PE = window.PE;
        PE.setTab('sources');
        PE.rerender();
        const before = { teachers: PE.sourcesOfType('teacher').length, projects: PE.sourcesOfType('project').length };
        document.querySelector('#del-all-teachers').click();
        const afterTeachers = { teachers: PE.sourcesOfType('teacher').length, teacherBtn: !!document.querySelector('#del-all-teachers') };
        document.querySelector('#del-all-projects').click();
        const afterProjects = { projects: PE.sourcesOfType('project').length, projectBtn: !!document.querySelector('#del-all-projects') };
        return JSON.stringify({
          before, afterTeachers, afterProjects,
          sourcesEmpty: PE.state.sources.length === 0,
          teamsEmpty: Object.keys(PE.state.scheduling.teams).length === 0,
          lockedEmpty: Object.keys(PE.state.scheduling.locked).length === 0,
          errors: window.__errors.length
        });
      })()`);
      console.log('SMOKE-E2E-WIPE ' + wipe);
      await new Promise((r) => setTimeout(r, 500)); // let the debounced PE.save() flush to disk

      const finalErrors = await win.webContents.executeJavaScript('JSON.stringify(window.__errors)');
      console.log('SMOKE-ERRORS ' + finalErrors);
      app.exit(finalErrors === '[]' ? 0 : 1);
    } catch (err) {
      console.log('SMOKE-FAIL ' + ((err && err.stack) || err));
      app.exit(2);
    }
  });
}

module.exports = { attach };
